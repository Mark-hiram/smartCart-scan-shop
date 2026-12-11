import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

class QueuedScanAction {
  const QueuedScanAction({
    this.id,
    required this.branchId,
    this.cartId,
    required this.barcode,
    required this.quantity,
    required this.createdAt,
  });

  final int? id;
  final String branchId;
  final String? cartId;
  final String barcode;
  final int quantity;
  final String createdAt;

  Map<String, Object?> toMap() => {
        if (id != null) 'id': id,
        'branch_id': branchId,
        'cart_id': cartId,
        'barcode': barcode,
        'quantity': quantity,
        'created_at': createdAt,
      };

  factory QueuedScanAction.fromMap(Map<String, Object?> map) {
    return QueuedScanAction(
      id: map['id'] as int?,
      branchId: (map['branch_id'] ?? '').toString(),
      cartId: map['cart_id']?.toString(),
      barcode: (map['barcode'] ?? '').toString(),
      quantity: (map['quantity'] as num?)?.toInt() ?? 1,
      createdAt: (map['created_at'] ?? '').toString(),
    );
  }
}

/// Abstract queue store so both sqflite persistence and pure-Dart unit tests work seamlessly.
abstract class OfflineQueueStore {
  Future<void> enqueueScan({
    required String branchId,
    String? cartId,
    required String barcode,
    int quantity = 1,
  });

  Future<List<QueuedScanAction>> getPendingActions(String branchId);
  Future<int> getPendingCount(String branchId);
  Future<void> clearActions(List<int> ids);
  Future<void> clearBranchQueue(String branchId);
}

class SqfliteOfflineQueueStore implements OfflineQueueStore {
  SqfliteOfflineQueueStore({Database? database}) : _db = database;

  Database? _db;

  Future<Database> _getDb() async {
    if (_db != null) return _db!;
    final dbDir = await getDatabasesPath();
    final dbPath = p.join(dbDir, 'smart_cart_offline.db');
    _db = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE offline_scan_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            branch_id TEXT NOT NULL,
            cart_id TEXT,
            barcode TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            created_at TEXT NOT NULL
          )
        ''');
      },
    );
    return _db!;
  }

  @override
  Future<void> enqueueScan({
    required String branchId,
    String? cartId,
    required String barcode,
    int quantity = 1,
  }) async {
    final db = await _getDb();
    final cleanQty = quantity < 1 ? 1 : quantity;
    await db.transaction((txn) async {
      final existing = await txn.query(
        'offline_scan_queue',
        where: 'branch_id = ? AND barcode = ?',
        whereArgs: [branchId, barcode],
        limit: 1,
      );
      if (existing.isNotEmpty) {
        final current = QueuedScanAction.fromMap(existing.first);
        await txn.update(
          'offline_scan_queue',
          {
            'quantity': current.quantity + cleanQty,
            'cart_id': cartId ?? current.cartId,
            'created_at': DateTime.now().toUtc().toIso8601String(),
          },
          where: 'id = ?',
          whereArgs: [current.id],
        );
      } else {
        await txn.insert('offline_scan_queue', {
          'branch_id': branchId,
          'cart_id': cartId,
          'barcode': barcode,
          'quantity': cleanQty,
          'created_at': DateTime.now().toUtc().toIso8601String(),
        });
      }
    });
  }

  @override
  Future<List<QueuedScanAction>> getPendingActions(String branchId) async {
    final db = await _getDb();
    final rows = await db.query(
      'offline_scan_queue',
      where: 'branch_id = ?',
      whereArgs: [branchId],
      orderBy: 'id ASC',
    );
    return rows.map(QueuedScanAction.fromMap).toList();
  }

  @override
  Future<int> getPendingCount(String branchId) async {
    final actions = await getPendingActions(branchId);
    return actions.fold<int>(0, (sum, item) => sum + item.quantity);
  }

  @override
  Future<void> clearActions(List<int> ids) async {
    if (ids.isEmpty) return;
    final db = await _getDb();
    final placeholders = List.filled(ids.length, '?').join(',');
    await db.delete(
      'offline_scan_queue',
      where: 'id IN ($placeholders)',
      whereArgs: ids,
    );
  }

  @override
  Future<void> clearBranchQueue(String branchId) async {
    final db = await _getDb();
    await db.delete(
      'offline_scan_queue',
      where: 'branch_id = ?',
      whereArgs: [branchId],
    );
  }
}

/// Pure-Dart in-memory queue useful for unit tests and widget tests.
class InMemoryOfflineQueueStore implements OfflineQueueStore {
  final List<QueuedScanAction> _items = [];
  int _nextId = 1;

  @override
  Future<void> enqueueScan({
    required String branchId,
    String? cartId,
    required String barcode,
    int quantity = 1,
  }) async {
    final cleanQty = quantity < 1 ? 1 : quantity;
    final idx = _items.indexWhere((e) => e.branchId == branchId && e.barcode == barcode);
    if (idx >= 0) {
      final old = _items[idx];
      _items[idx] = QueuedScanAction(
        id: old.id,
        branchId: old.branchId,
        cartId: cartId ?? old.cartId,
        barcode: old.barcode,
        quantity: old.quantity + cleanQty,
        createdAt: DateTime.now().toUtc().toIso8601String(),
      );
    } else {
      _items.add(
        QueuedScanAction(
          id: _nextId++,
          branchId: branchId,
          cartId: cartId,
          barcode: barcode,
          quantity: cleanQty,
          createdAt: DateTime.now().toUtc().toIso8601String(),
        ),
      );
    }
  }

  @override
  Future<List<QueuedScanAction>> getPendingActions(String branchId) async =>
      _items.where((e) => e.branchId == branchId).toList();

  @override
  Future<int> getPendingCount(String branchId) async => _items
      .where((e) => e.branchId == branchId)
      .fold<int>(0, (sum, e) => sum + e.quantity);

  @override
  Future<void> clearActions(List<int> ids) async {
    _items.removeWhere((e) => e.id != null && ids.contains(e.id));
  }

  @override
  Future<void> clearBranchQueue(String branchId) async {
    _items.removeWhere((e) => e.branchId == branchId);
  }
}
