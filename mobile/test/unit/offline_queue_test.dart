import 'package:flutter_test/flutter_test.dart';
import 'package:smart_cart/core/offline/offline_queue_db.dart';

void main() {
  group('InMemoryOfflineQueueStore', () {
    test('queues scans and merges duplicate barcodes for the same branch', () async {
      final queue = InMemoryOfflineQueueStore();

      await queue.enqueueScan(branchId: 'br_1', cartId: 'cart_1', barcode: '6161100001014', quantity: 1);
      await queue.enqueueScan(branchId: 'br_1', cartId: 'cart_1', barcode: '6161100001014', quantity: 2);
      await queue.enqueueScan(branchId: 'br_1', cartId: 'cart_1', barcode: '6161100002028', quantity: 1);

      final pending = await queue.getPendingActions('br_1');
      expect(pending.length, 2);
      expect(pending.first.quantity, 3);
      expect(await queue.getPendingCount('br_1'), 4);
    });

    test('isolates branches and removes synced action IDs cleanly', () async {
      final queue = InMemoryOfflineQueueStore();

      await queue.enqueueScan(branchId: 'br_1', barcode: '6161100001014', quantity: 2);
      await queue.enqueueScan(branchId: 'br_2', barcode: '6161100002028', quantity: 1);

      final br1Pending = await queue.getPendingActions('br_1');
      expect(br1Pending.length, 1);

      final ids = br1Pending.map((e) => e.id).whereType<int>().toList();
      await queue.clearActions(ids);

      expect(await queue.getPendingCount('br_1'), 0);
      expect(await queue.getPendingCount('br_2'), 1);
    });
  });
}
