import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:smart_cart/core/network/smart_cart_api_client.dart';
import 'package:smart_cart/core/offline/offline_queue_db.dart';
import 'package:smart_cart/core/storage/secure_token_storage.dart';
import 'package:smart_cart/features/cart/cart_screen.dart';
import 'package:smart_cart/features/scan/scan_screen.dart';
import 'package:smart_cart/models/models.dart';
import 'package:smart_cart/providers/app_providers.dart';

class _TestTokenStorage implements TokenStorage {
  @override
  Future<void> clearToken() async {}

  @override
  Future<String> getOrCreateDeviceId() async => 'widget-test-dev';

  @override
  Future<String?> readPreference(String key) async => null;

  @override
  Future<String?> readToken() async => 'mob_widget_test';

  @override
  Future<void> writePreference(String key, String value) async {}

  @override
  Future<void> writeToken(String token) async {}
}

class _TestShoppingNotifier extends ShoppingNotifier {
  _TestShoppingNotifier(ShoppingState initial)
      : super(
          SmartCartApiClient(tokenStorage: _TestTokenStorage()),
          InMemoryOfflineQueueStore(),
          listenConnectivity: false,
        ) {
    state = initial;
  }
}

void main() {
  testWidgets('ScanScreen renders offline estimated banner and server running total', (tester) async {
    const initialState = ShoppingState(
      selectedSupermarket: Supermarket(
        id: 'sm_1',
        name: 'Savanna Mart',
        code: 'SAV',
        city: 'Nairobi',
        currency: 'KES',
        status: 'active',
      ),
      selectedBranch: Branch(
        id: 'br_1',
        supermarketId: 'sm_1',
        name: 'Westlands',
        city: 'Nairobi',
        address: 'Woodvale Grove',
        isActive: true,
      ),
      isOffline: true,
      pendingOfflineCount: 2,
      pendingOfflineActions: [
        QueuedScanAction(
          id: 1,
          branchId: 'br_1',
          cartId: 'cart_1',
          barcode: '6161100002028',
          quantity: 2,
          createdAt: '2026-12-11T12:00:00Z',
        ),
      ],
      cart: Cart(
        id: 'cart_1',
        shortCode: 'SC-4420',
        branchId: 'br_1',
        status: 'active',
        items: [
          CartItem(
            id: 'ci_1',
            productId: 'prod_1',
            barcode: '6161100001014',
            name: 'Fresh Milk 1L',
            quantity: 1,
            lockedPrice: 150,
            discount: 0,
            effectiveTotal: 150,
          ),
        ],
        subtotal: 150,
        promoDiscountTotal: 0,
        couponDiscountKes: 0,
        couponBonusPoints: 0,
        totalDiscount: 0,
        finalTotal: 150,
        budgetLimit: 200,
        budgetSummary: BudgetSummary(
          limit: 200,
          spent: 150,
          remaining: 50,
          percentUsed: 75,
          status: 'near',
        ),
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          tokenStorageProvider.overrideWithValue(_TestTokenStorage()),
          offlineQueueProvider.overrideWithValue(InMemoryOfflineQueueStore()),
          shoppingProvider.overrideWith((_) => _TestShoppingNotifier(initialState)),
        ],
        child: const MaterialApp(
          home: ScanScreen(enableCameraScanner: false),
        ),
      ),
    );

    expect(find.textContaining('estimated until synced'), findsWidgets);
    expect(find.textContaining('Queued offline · Auto-syncs online'), findsOneWidget);
    expect(find.text('KES 150.00'), findsOneWidget);
    expect(find.text('Near budget'), findsOneWidget);
  });

  testWidgets('CartScreen shows server total, coupon till disclaimer, and offline badge', (tester) async {
    const initialState = ShoppingState(
      selectedBranch: Branch(
        id: 'br_1',
        supermarketId: 'sm_1',
        name: 'Westlands',
        city: 'Nairobi',
        address: 'Woodvale Grove',
        isActive: true,
      ),
      pendingOfflineCount: 1,
      pendingOfflineActions: [
        QueuedScanAction(
          id: 2,
          branchId: 'br_1',
          cartId: 'cart_1',
          barcode: '6161100001014',
          quantity: 1,
          createdAt: '2026-12-11T12:05:00Z',
        ),
      ],
      cart: Cart(
        id: 'cart_1',
        shortCode: 'SC-4420',
        branchId: 'br_1',
        status: 'active',
        items: [
          CartItem(
            id: 'ci_1',
            productId: 'prod_1',
            barcode: '6161100001014',
            name: 'Fresh Milk 1L',
            quantity: 2,
            lockedPrice: 150,
            discount: 0,
            effectiveTotal: 300,
          ),
        ],
        subtotal: 300,
        promoDiscountTotal: 0,
        couponDiscountKes: 30,
        couponBonusPoints: 0,
        appliedCouponCode: 'SAVE10',
        totalDiscount: 30,
        finalTotal: 270,
        budgetLimit: 250,
        budgetSummary: BudgetSummary(
          limit: 250,
          spent: 270,
          remaining: -20,
          percentUsed: 108,
          status: 'over',
        ),
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          tokenStorageProvider.overrideWithValue(_TestTokenStorage()),
          offlineQueueProvider.overrideWithValue(InMemoryOfflineQueueStore()),
          shoppingProvider.overrideWith((_) => _TestShoppingNotifier(initialState)),
        ],
        child: const MaterialApp(home: CartScreen()),
      ),
    );

    expect(find.text('Fresh Milk 1L'), findsOneWidget);
    expect(find.text('KES 270.00'), findsOneWidget);
    expect(find.textContaining('Queued offline · Auto-syncs online'), findsOneWidget);
    expect(find.textContaining('Coupons are applied by the cashier at the till.'), findsOneWidget);
    expect(find.textContaining('No payment is taken in this app.'), findsOneWidget);
    expect(find.textContaining('Over budget'), findsOneWidget);
  });
}
