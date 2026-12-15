import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:smart_cart/core/config/app_config.dart';
import 'package:smart_cart/core/network/smart_cart_api_client.dart';
import 'package:smart_cart/core/offline/offline_queue_db.dart';
import 'package:smart_cart/core/storage/secure_token_storage.dart';
import 'package:smart_cart/models/models.dart';

class FakeTokenStorage implements TokenStorage {
  String? token;
  final Map<String, String> prefs = {};

  @override
  Future<void> clearToken() async => token = null;

  @override
  Future<String> getOrCreateDeviceId() async => 'test-device-01';

  @override
  Future<String?> readPreference(String key) async => prefs[key];

  @override
  Future<String?> readToken() async => token;

  @override
  Future<void> writePreference(String key, String value) async => prefs[key] = value;

  @override
  Future<void> writeToken(String newToken) async => token = newToken;
}

class StubHttpAdapter implements HttpClientAdapter {
  StubHttpAdapter(this.handler);

  final Future<ResponseBody> Function(RequestOptions options) handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) =>
      handler(options);

  @override
  void close({bool force = false}) {}
}

void main() {
  group('AppConfig security guards', () {
    test('rejects cleartext HTTP for non-localhost endpoints', () {
      expect(
        () => AppConfig.resolveSafeBaseUrl('http://smart-scan-cart.onrender.com'),
        throwsStateError,
      );
      expect(
        AppConfig.resolveSafeBaseUrl('https://smart-scan-cart.onrender.com/'),
        'https://smart-scan-cart.onrender.com',
      );
    });

    test('validates semantic minimum version check', () {
      expect(AppConfig.isVersionSupported('1.0.0', '1.0.0'), isTrue);
      expect(AppConfig.isVersionSupported('1.2.0', '1.0.5'), isTrue);
      expect(AppConfig.isVersionSupported('1.0.0', '1.1.0'), isFalse);
    });
  });

  group('SmartCartApiClient', () {
    test('signIn attaches shopper portal, saves token, and injects Authorization Bearer header', () async {
      final storage = FakeTokenStorage();
      String? seenAuthHeader;

      final dio = Dio(BaseOptions(baseUrl: 'https://smart-scan-cart.onrender.com/api/v1'));
      dio.httpClientAdapter = StubHttpAdapter((options) async {
        seenAuthHeader = options.headers['Authorization']?.toString();
        if (options.path == '/auth/login') {
          return ResponseBody.fromString(
            jsonEncode({
              'token': 'mob_testtoken_123456',
              'user': {
                'id': 'usr_1',
                'name': 'Wanjiku',
                'email': 'wanjiku@example.com',
                'phone': '+254712345678',
                'role': 'shopper',
                'status': 'active',
                'mustChangePassword': false,
              },
            }),
            200,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }
        return ResponseBody.fromString(
          jsonEncode({
            'id': 'cart_1',
            'shortCode': 'SC-1001',
            'branchId': 'br_1',
            'status': 'active',
            'items': [],
            'subtotal': 150,
            'promoDiscountTotal': 0,
            'couponDiscountKes': 0,
            'couponBonusPoints': 0,
            'totalDiscount': 0,
            'finalTotal': 150,
          }),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });

      final client = SmartCartApiClient(tokenStorage: storage, dio: dio);
      final auth = await client.signIn(identifier: 'wanjiku@example.com', password: 'Secret!123');
      expect(auth.token, 'mob_testtoken_123456');
      expect(await storage.readToken(), 'mob_testtoken_123456');

      final cart = await client.getCart(branchId: 'br_1');
      expect(seenAuthHeader, 'Bearer mob_testtoken_123456');
      expect(cart?.finalTotal, 150);
    });

    test('401 on authenticated route clears stored token and invokes onSessionExpired', () async {
      final storage = FakeTokenStorage()..token = 'mob_expired_token';
      var expiredCalled = false;

      final dio = Dio(BaseOptions(baseUrl: 'https://smart-scan-cart.onrender.com/api/v1'));
      dio.httpClientAdapter = StubHttpAdapter((options) async {
        return ResponseBody.fromString(
          jsonEncode({'error': 'Unauthorized'}),
          401,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });

      final client = SmartCartApiClient(
        tokenStorage: storage,
        dio: dio,
        onSessionExpired: () => expiredCalled = true,
      );

      await expectLater(client.getCart(branchId: 'br_1'), throwsA(isA<ApiException>()));
      expect(expiredCalled, isTrue);
      expect(await storage.readToken(), isNull);
    });

    test('parses real backend JSON schemas and sends syncMode=append on offline delta sync', () async {
      final storage = FakeTokenStorage()..token = 'mob_contract_test';
      Map<String, dynamic>? capturedSyncPayload;

      final dio = Dio(BaseOptions(baseUrl: 'https://smart-scan-cart.onrender.com/api/v1'));
      dio.httpClientAdapter = StubHttpAdapter((options) async {
        if (options.path == '/shopper/cart/sync') {
          capturedSyncPayload = options.data as Map<String, dynamic>?;
          return ResponseBody.fromString(
            jsonEncode({
              'id': 'cart_1',
              'shortCode': 'SC-2001',
              'branchId': 'br_1',
              'status': 'active',
              'sharedInviteCode': 'FAM-ABCD',
              'items': [],
              'subtotal': 290,
              'promoDiscountTotal': 0,
              'couponDiscountKes': 0,
              'couponBonusPoints': 0,
              'totalDiscount': 0,
              'finalTotal': 290,
            }),
            200,
            headers: {
              Headers.contentTypeHeader: [Headers.jsonContentType],
            },
          );
        }
        return ResponseBody.fromString(
          jsonEncode({
            'minSupportedAppVersion': '1.0.0',
            'currentAppVersion': '1.0.0',
            'maintenanceMessage': 'none',
            'supportedLanguages': ['en', 'sw'],
            'privacyVersion': '2026-04-01',
            'termsVersion': '2026-04-01',
          }),
          200,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      });

      final client = SmartCartApiClient(tokenStorage: storage, dio: dio);
      final cfg = await client.getAppConfig();
      expect(cfg.maintenanceMessage, '');

      final syncedCart = await client.syncOfflineCart(
        branchId: 'br_1',
        cartId: 'cart_1',
        items: const [
          QueuedScanAction(
            branchId: 'br_1',
            cartId: 'cart_1',
            barcode: '6161100001014',
            quantity: 1,
            createdAt: '2026-12-12T10:00:00Z',
          ),
        ],
      );
      expect(capturedSyncPayload?['syncMode'], 'append');
      expect((capturedSyncPayload?['batchId'] ?? '').toString(), isNotEmpty);
      expect(syncedCart.shareInviteCode, 'FAM-ABCD');

      final finishSummary = CartFinishSummary.fromJson({
        'itemCount': 2,
        'finalTotal': 290,
        'loyaltyEarnedOnCart': 15,
      });
      expect(finishSummary.estimatedPoints, 15);

      final coupon = CouponOffer.fromJson({
        'id': 'cp_1',
        'code': 'BREAD10',
        'titleEn': '10% off bread',
        'titleSw': 'Punguzo 10% mkate',
        'type': 'percent_cart',
        'value': 10,
        'minCartTotalKes': 200,
        'endDate': '2026-12-31T23:59:59Z',
      });
      expect(coupon.description, '10% off bread');
      expect(coupon.localizedTitle('sw'), 'Punguzo 10% mkate');
      expect(coupon.discountType, 'percent_cart');
      expect(coupon.minSpendKes, 200);

      final reward = RewardItem.fromJson({
        'id': 'rw_1',
        'name': 'Smart Cart Tote',
        'description': 'Heavy canvas',
        'pointsCost': 100,
        'status': 'active',
        'sizes': ['Standard'],
        'colors': ['Navy'],
        'stockBySize': {'Standard': 5},
      });
      expect(reward.title, 'Smart Cart Tote');
      expect(reward.available, isTrue);
      expect(reward.inStockSizes, ['Standard']);

      final listItem = ShoppingListItem.fromJson({
        'id': 'li_1',
        'productName': 'Sugar 2kg',
        'quantity': 1,
        'completed': true,
      });
      expect(listItem.name, 'Sugar 2kg');
      expect(listItem.checked, isTrue);
      expect(listItem.toJson()['productName'], 'Sugar 2kg');
      expect(listItem.toJson()['completed'], isTrue);

      final loyalty = LoyaltySummary.fromJson({
        'totalPoints': 45,
        'tier': 'bronze',
        'history': [
          {'id': 'lt_1', 'pointsEarned': 20, 'supermarketName': 'Savanna Mart', 'shortCode': 'SC-101'}
        ],
      });
      expect(loyalty.history.first.points, 20);
      expect(loyalty.history.first.reason, 'Savanna Mart • SC-101');
    });

    test('offline queue batches reuse identical batchId across retries until cleared', () async {
      final queue = InMemoryOfflineQueueStore();
      await queue.enqueueScan(branchId: 'br_1', barcode: '6161100001014', quantity: 2);

      final attempt1Batches = await queue.prepareSyncBatches('br_1');
      expect(attempt1Batches.length, 1);
      final firstBatchId = attempt1Batches.first.batchId;
      expect(firstBatchId, isNotEmpty);

      // Simulate retry after network/server failure without clearing
      final retryBatches = await queue.prepareSyncBatches('br_1');
      expect(retryBatches.length, 1);
      expect(retryBatches.first.batchId, firstBatchId);

      // Once cleared, a new offline scan starts a new batchId
      final clearedIds = retryBatches.first.items.map((e) => e.id).whereType<int>().toList();
      await queue.clearActions(clearedIds);
      await queue.enqueueScan(branchId: 'br_1', barcode: '6161100001014', quantity: 1);

      final nextBatches = await queue.prepareSyncBatches('br_1');
      expect(nextBatches.length, 1);
      expect(nextBatches.first.batchId, isNot(firstBatchId));
    });
  });
}
