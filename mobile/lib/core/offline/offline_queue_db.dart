import 'dart:math';

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

String generateSyncBatchId() {
  final rand = Random.secure().nextInt(0xFFFFFFFF).toRadixString(16).padLeft(8, '0');
  return 'batch_${DateTime.now().microsecondsSinceEpoch}_$rand';
}

class QueuedScanAction {
  const QueuedScanAction({
    this.id,
    required this.branchId,
    this.cartId,
    required this.barcode,
    required this.quantity,
    required this.createdAt,
    this.batchId,
  });

  final int? id;
  final String branchId;
  final String? cartId;
  final String barcode;
  final int quantity;
  final String createdAt;
  final String? batchId;

  QueuedScanAction copyWith({
    int? id,
    String? branchId,
    String? cartId,
    String? barcode,
    int? quantity,
    String? createdAt,
    String? batchId,
  }) {
    return QueuedScanAction(
      id: id ?? this.id,
      branchId: branchId ?? this.branchId,
      cartId: cartId ?? this.cartId,
      barcode: barcode ?? this.barcode,
      quantity: quantity ?? this.quantity,
      createdAt: createdAt ?? this.createdAt,
      batchId: batchId ?? this.batchId,
    );
  }

  Map<String, Object?> toMap() => {
        if (id != null) 'id': id,
        'branch_id': branchId,
        'cart_id': cartId,
        'barcode': barcode,
        'quantity': quantity,
        'created_at': createdAt,
        'batch_id': batchId,
      };

  factory QueuedScanAction.fromMap(Map<String, Object?> map) {
    final rawBatchId = map['batch_id']?.toString();
    return QueuedScanAction(
      id: map['id'] as int?,
      branchId: (map['branch_id'] ?? '').toString(),
      cartId: map['cart_id']?.toString(),
      barcode: (map['barcode'] ?? '').toString(),
      quantity: (map['quantity'] as num?)?.toInt() ?? 1,
      createdAt: (map['created_at'] ?? '').toString(),
      batchId: rawBatchId != null && rawBatchId.isNotEmpty ? rawBatchId : null,
    );
  }
}

class OfflineSyncBatch {
  const OfflineSyncBatch({
    required this.batchId,
    required this.items,
  });

  final String batchId;
  final List<QueuedScanAction> items;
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
  Future<List<OfflineSyncBatch>> prepareSyncBatches(String branchId);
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
      version: 2,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE offline_scan_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            branch_id TEXT NOT NULL,
            cart_id TEXT,
            barcode TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            batch_id TEXT
          )
        ''');
      },
      onUpgrade: (db, oldVersion, newVersion) async {
        if (oldVersion < 2) {
          await db.execute('ALTER TABLE offline_scan_queue ADD COLUMN batch_id TEXT');
        }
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
        where: 'branch_id = ? AND barcode = ? AND (batch_id IS NULL OR batch_id = "")',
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
          'batch_id': null,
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
  Future<List<OfflineSyncBatch>> prepareSyncBatches(String branchId) async {
    final db = await _getDb();
    final pending = await getPendingActions(branchId);
    if (pending.isEmpty) return const [];

    final groupedExisting = <String, List<QueuedScanAction>>{};
    final unbatched = <QueuedScanAction>[];

    for (final action in pending) {
      final existingId = action.batchId?.trim();
      if (existingId != null && existingId.isNotEmpty) {
        groupedExisting.putIfAbsent(existingId, () => []).add(action);
      } else {
        unbatched.add(action);
      }
    }

    final batches = <OfflineSyncBatch>[
      for (final entry in groupedExisting.entries)
        OfflineSyncBatch(batchId: entry.key, items: entry.value),
    ];

    if (unbatched.isNotEmpty) {
      final newBatchId = generateSyncBatchId();
      final unbatchedIds = unbatched.map((e) => e.id).whereType<int>().toList();
      if (unbatchedIds.isNotEmpty) {
        final placeholders = List.filled(unbatchedIds.length, '?').join(',');
        await db.rawUpdate(
          'UPDATE offline_scan_queue SET batch_id = ? WHERE id IN ($placeholders)',
          [newBatchId, ...unbatchedIds],
        );
      }
      batches.add(
        OfflineSyncBatch(
          batchId: newBatchId,
          items: unbatched.map((e) => e.copyWith(batchId: newBatchId)).toList(),
        ),
      );
    }

    return batches;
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
    final idx = _items.indexWhere(
      (e) =>
          e.branchId == branchId &&
          e.barcode == barcode &&
          (e.batchId == null || e.batchId!.isEmpty),
    );
    if (idx >= 0) {
      final old = _items[idx];
      _items[idx] = old.copyWith(
        cartId: cartId ?? old.cartId,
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
  Future<List<OfflineSyncBatch>> prepareSyncBatches(String branchId) async {
    final pending = await getPendingActions(branchId);
    if (pending.isEmpty) return const [];

    final groupedExisting = <String, List<QueuedScanAction>>{};
    final unbatched = <QueuedScanAction>[];

    for (final action in pending) {
      final existingId = action.batchId?.trim();
      if (existingId != null && existingId.isNotEmpty) {
        groupedExisting.putIfAbsent(existingId, () => []).add(action);
      } else {
        unbatched.add(action);
      }
    }

    final batches = <OfflineSyncBatch>[
      for (final entry in groupedExisting.entries)
        OfflineSyncBatch(batchId: entry.key, items: entry.value),
    ];

    if (unbatched.isNotEmpty) {
      final newBatchId = generateSyncBatchId();
      final stamped = <QueuedScanAction>[];
      for (var i = 0; i < _items.length; i++) {
        final item = _items[i];
        if (item.branchId == branchId && (item.batchId == null || item.batchId!.isEmpty)) {
          final updated = item.copyWith(batchId: newBatchId);
          _items[i] = updated;
          stamped.add(updated);
        }
      }
      batches.add(OfflineSyncBatch(batchId: newBatchId, items: stamped));
    }

    return batches;
  }

  @override
  Future<void> clearActions(List<int> ids) async {
    _items.removeWhere((e) => e.id != null && ids.contains(e.id));
  }

  @override
  Future<void> clearBranchQueue(String branchId) async {
    _items.removeWhere((e) => e.branchId == branchId);
  }
}
