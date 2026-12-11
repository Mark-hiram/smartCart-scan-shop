import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/auth/auth_screens.dart';
import '../features/cart/cart_screen.dart';
import '../features/checkout/checkout_screens.dart';
import '../features/deals/deals_screen.dart';
import '../features/lists/shopping_list_screen.dart';
import '../features/rewards/rewards_screen.dart';
import '../features/scan/price_check_screen.dart';
import '../features/scan/scan_screen.dart';
import '../features/settings/settings_screen.dart';
import '../features/stores/store_picker_screen.dart';
import '../features/welcome/welcome_screen.dart';
import '../providers/app_providers.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final auth = ref.watch(authStateProvider);
  final shopping = ref.watch(shoppingProvider);
  final blockedByVersion = ref.watch(appVersionBlockedProvider);
  final cfg = ref.watch(appConfigProvider).valueOrNull;

  return GoRouter(
    initialLocation: '/welcome',
    redirect: (context, state) {
      final loc = state.matchedLocation;

      if (blockedByVersion || (cfg != null && cfg.maintenanceMessage.isNotEmpty)) {
        return loc == '/gate' ? null : '/gate';
      }

      if (!auth.isInitialized) return null;

      if (auth.biometricLocked) {
        return loc == '/biometric-lock' ? null : '/biometric-lock';
      }

      const publicRoutes = {'/welcome', '/sign-in', '/sign-up', '/forgot-password'};
      if (!auth.isAuthenticated) {
        return publicRoutes.contains(loc) ? null : '/welcome';
      }

      if (publicRoutes.contains(loc) || loc == '/biometric-lock' || loc == '/gate') {
        return shopping.selectedBranch == null ? '/stores' : '/scan';
      }

      if (shopping.selectedBranch == null && loc != '/stores' && loc != '/settings' && loc != '/rewards') {
        return '/stores';
      }

      return null;
    },
    routes: [
      GoRoute(path: '/gate', builder: (_, __) => const AppGateScreen()),
      GoRoute(path: '/welcome', builder: (_, __) => const WelcomeScreen()),
      GoRoute(path: '/sign-in', builder: (_, __) => const SignInScreen()),
      GoRoute(path: '/sign-up', builder: (_, __) => const SignUpScreen()),
      GoRoute(path: '/forgot-password', builder: (_, __) => const ForgotPasswordScreen()),
      GoRoute(path: '/biometric-lock', builder: (_, __) => const BiometricLockScreen()),
      GoRoute(path: '/stores', builder: (_, __) => const StorePickerScreen()),
      GoRoute(path: '/price-check', builder: (_, state) {
        final barcode = state.uri.queryParameters['barcode'];
        return PriceCheckScreen(initialBarcode: barcode);
      }),
      GoRoute(path: '/checkout-code', builder: (_, __) => const CheckoutCodeScreen()),
      GoRoute(path: '/goodbye', builder: (_, __) => const GoodbyeScreen()),
      ShellRoute(
        builder: (context, state, child) => ShopperShellScaffold(
          location: state.matchedLocation,
          child: child,
        ),
        routes: [
          GoRoute(path: '/scan', builder: (_, __) => const ScanScreen()),
          GoRoute(path: '/cart', builder: (_, __) => const CartScreen()),
          GoRoute(path: '/lists', builder: (_, __) => const ShoppingListScreen()),
          GoRoute(path: '/deals', builder: (_, __) => const DealsScreen()),
          GoRoute(path: '/rewards', builder: (_, __) => const RewardsScreen()),
          GoRoute(path: '/settings', builder: (_, __) => const SettingsScreen()),
        ],
      ),
    ],
  );
});

class ShopperShellScaffold extends ConsumerWidget {
  const ShopperShellScaffold({
    super.key,
    required this.location,
    required this.child,
  });

  final String location;
  final Widget child;

  static const _routes = ['/scan', '/cart', '/lists', '/deals', '/rewards', '/settings'];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(settingsProvider).strings;
    final cartCount = (ref.watch(shoppingProvider).cart?.totalItemCount ?? 0) +
        ref.watch(shoppingProvider).pendingOfflineCount;
    final idx = _routes.indexOf(location).clamp(0, _routes.length - 1);

    return Scaffold(
      body: child,
      bottomNavigationBar: NavigationBar(
        selectedIndex: idx,
        onDestinationSelected: (newIdx) => context.go(_routes[newIdx]),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.qr_code_scanner_rounded),
            label: s.tabScan,
          ),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: cartCount > 0,
              label: Text('$cartCount'),
              child: const Icon(Icons.shopping_cart_outlined),
            ),
            label: s.tabCart,
          ),
          NavigationDestination(
            icon: const Icon(Icons.checklist_rounded),
            label: s.tabList,
          ),
          NavigationDestination(
            icon: const Icon(Icons.local_offer_outlined),
            label: s.tabDeals,
          ),
          NavigationDestination(
            icon: const Icon(Icons.stars_outlined),
            label: s.tabRewards,
          ),
          NavigationDestination(
            icon: const Icon(Icons.settings_outlined),
            label: s.tabSettings,
          ),
        ],
      ),
    );
  }
}
