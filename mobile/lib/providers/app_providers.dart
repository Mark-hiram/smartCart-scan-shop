import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:local_auth/local_auth.dart';

import '../core/config/app_config.dart';
import '../core/l10n/app_strings.dart';
import '../core/network/smart_cart_api_client.dart';
import '../core/offline/offline_queue_db.dart';
import '../core/storage/secure_token_storage.dart';
import '../models/models.dart';

final tokenStorageProvider = Provider<TokenStorage>((ref) => SecureTokenStorage());

final offlineQueueProvider = Provider<OfflineQueueStore>((ref) => SqfliteOfflineQueueStore());

final apiClientProvider = Provider<SmartCartApiClient>((ref) {
  final storage = ref.watch(tokenStorageProvider);
  return SmartCartApiClient(
    tokenStorage: storage,
    onSessionExpired: () {
      ref.read(authStateProvider.notifier).forceSignOut();
    },
  );
});

// ---------------------------------------------------------------------------
// Accessibility, Language & Biometric Settings
// ---------------------------------------------------------------------------
class SettingsState {
  const SettingsState({
    this.languageCode = 'en',
    this.textScale = 1.0,
    this.highContrast = false,
    this.darkMode = false,
    this.biometricEnabled = false,
  });

  final String languageCode;
  final double textScale;
  final bool highContrast;
  final bool darkMode;
  final bool biometricEnabled;

  AppStrings get strings => AppStrings.of(languageCode);

  SettingsState copyWith({
    String? languageCode,
    double? textScale,
    bool? highContrast,
    bool? darkMode,
    bool? biometricEnabled,
  }) {
    return SettingsState(
      languageCode: languageCode ?? this.languageCode,
      textScale: textScale ?? this.textScale,
      highContrast: highContrast ?? this.highContrast,
      darkMode: darkMode ?? this.darkMode,
      biometricEnabled: biometricEnabled ?? this.biometricEnabled,
    );
  }
}

class SettingsNotifier extends StateNotifier<SettingsState> {
  SettingsNotifier(this._storage) : super(const SettingsState()) {
    _load();
  }

  final TokenStorage _storage;

  Future<void> _load() async {
    final lang = await _storage.readPreference('lang');
    final scaleStr = await _storage.readPreference('textScale');
    final hc = await _storage.readPreference('highContrast');
    final dark = await _storage.readPreference('darkMode');
    final bio = await _storage.readPreference('biometric');
    state = state.copyWith(
      languageCode: lang ?? 'en',
      textScale: (double.tryParse(scaleStr ?? '1.0') ?? 1.0).clamp(0.85, 1.5),
      highContrast: hc == 'true',
      darkMode: dark == 'true',
      biometricEnabled: bio == 'true',
    );
  }

  Future<void> setLanguage(String code) async {
    state = state.copyWith(languageCode: code == 'sw' ? 'sw' : 'en');
    await _storage.writePreference('lang', state.languageCode);
  }

  Future<void> setTextScale(double scale) async {
    final clamped = scale.clamp(0.85, 1.5);
    state = state.copyWith(textScale: clamped);
    await _storage.writePreference('textScale', clamped.toStringAsFixed(2));
  }

  Future<void> setHighContrast(bool enabled) async {
    state = state.copyWith(highContrast: enabled);
    await _storage.writePreference('highContrast', enabled ? 'true' : 'false');
  }

  Future<void> setDarkMode(bool enabled) async {
    state = state.copyWith(darkMode: enabled);
    await _storage.writePreference('darkMode', enabled ? 'true' : 'false');
  }

  Future<bool> setBiometricEnabled(bool enabled) async {
    if (enabled) {
      final auth = LocalAuthentication();
      final supported = await auth.isDeviceSupported();
      final canCheck = await auth.canCheckBiometrics;
      if (!supported && !canCheck) {
        return false;
      }
      final didAuth = await auth.authenticate(
        localizedReason: 'Confirm biometrics to protect Smart Cart unlock',
        options: const AuthenticationOptions(biometricOnly: true, stickyAuth: true),
      );
      if (!didAuth) return false;
    }
    state = state.copyWith(biometricEnabled: enabled);
    await _storage.writePreference('biometric', enabled ? 'true' : 'false');
    return true;
  }
}

final settingsProvider = StateNotifierProvider<SettingsNotifier, SettingsState>(
  (ref) => SettingsNotifier(ref.watch(tokenStorageProvider)),
);

// ---------------------------------------------------------------------------
// App Config (Version gate & Maintenance)
// ---------------------------------------------------------------------------
final appConfigProvider = FutureProvider<AppConfigData?>((ref) async {
  try {
    return await ref.watch(apiClientProvider).getAppConfig();
  } catch (_) {
    return null;
  }
});

final appVersionBlockedProvider = Provider<bool>((ref) {
  final cfg = ref.watch(appConfigProvider).valueOrNull;
  if (cfg == null) return false;
  return !AppConfig.isVersionSupported(AppConfig.currentAppVersion, cfg.minSupportedAppVersion);
});

// ---------------------------------------------------------------------------
// Auth & Session State
// ---------------------------------------------------------------------------
class AuthState {
  const AuthState({
    this.isInitialized = false,
    this.user,
    this.biometricLocked = false,
    this.sessionExpiredNotice = false,
  });

  final bool isInitialized;
  final UserProfile? user;
  final bool biometricLocked;
  final bool sessionExpiredNotice;

  bool get isAuthenticated => user != null;

  AuthState copyWith({
    bool? isInitialized,
    UserProfile? user,
    bool clearUser = false,
    bool? biometricLocked,
    bool? sessionExpiredNotice,
  }) {
    return AuthState(
      isInitialized: isInitialized ?? this.isInitialized,
      user: clearUser ? null : (user ?? this.user),
      biometricLocked: biometricLocked ?? this.biometricLocked,
      sessionExpiredNotice: sessionExpiredNotice ?? this.sessionExpiredNotice,
    );
  }
}

class AuthNotifier extends StateNotifier<AuthState> {
  AuthNotifier(this._api, this._storage) : super(const AuthState()) {
    restoreSession();
  }

  final SmartCartApiClient _api;
  final TokenStorage _storage;

  Future<void> restoreSession() async {
    final token = await _storage.readToken();
    if (token == null || token.isEmpty) {
      state = state.copyWith(isInitialized: true, clearUser: true, biometricLocked: false);
      return;
    }
    final bioPref = await _storage.readPreference('biometric');
    try {
      final me = await _api.getMe();
      state = state.copyWith(
        isInitialized: true,
        user: me,
        biometricLocked: bioPref == 'true',
        sessionExpiredNotice: false,
      );
    } on ApiException catch (e) {
      if (e.statusCode == 401) {
        await _storage.clearToken();
        state = state.copyWith(isInitialized: true, clearUser: true, biometricLocked: false);
      } else {
        state = state.copyWith(isInitialized: true, biometricLocked: bioPref == 'true');
      }
    }
  }

  Future<void> signIn(String identifier, String password) async {
    final res = await _api.signIn(identifier: identifier, password: password);
    state = AuthState(
      isInitialized: true,
      user: res.user,
      biometricLocked: false,
      sessionExpiredNotice: false,
    );
  }

  Future<void> register({
    required String name,
    required String email,
    required String phone,
    required String password,
    required bool acceptedTerms,
    required bool acceptedPrivacy,
  }) async {
    final res = await _api.register(
      name: name,
      email: email,
      phone: phone,
      password: password,
      acceptedTerms: acceptedTerms,
      acceptedPrivacy: acceptedPrivacy,
    );
    state = AuthState(
      isInitialized: true,
      user: res.user,
      biometricLocked: false,
      sessionExpiredNotice: false,
    );
  }

  Future<bool> unlockWithBiometrics() async {
    final auth = LocalAuthentication();
    final ok = await auth.authenticate(
      localizedReason: 'Unlock your Smart Cart account',
      options: const AuthenticationOptions(biometricOnly: true, stickyAuth: true),
    );
    if (ok) {
      state = state.copyWith(biometricLocked: false);
    }
    return ok;
  }

  Future<void> signOut() async {
    await _api.signOut();
    state = const AuthState(isInitialized: true, user: null, biometricLocked: false);
  }

  void forceSignOut() {
    state = const AuthState(
      isInitialized: true,
      user: null,
      biometricLocked: false,
      sessionExpiredNotice: true,
    );
  }
}

final authStateProvider = StateNotifierProvider<AuthNotifier, AuthState>(
  (ref) => AuthNotifier(ref.watch(apiClientProvider), ref.watch(tokenStorageProvider)),
);

// ---------------------------------------------------------------------------
// Store / Branch & Cart State with Offline Sync
// ---------------------------------------------------------------------------
class ShoppingState {
  const ShoppingState({
    this.selectedSupermarket,
    this.selectedBranch,
    this.cart,
    this.pendingOfflineCount = 0,
    this.pendingOfflineActions = const [],
    this.isOffline = false,
    this.isSyncing = false,
    this.lastFinishResult,
    this.lastScannedName,
  });

  final Supermarket? selectedSupermarket;
  final Branch? selectedBranch;
  final Cart? cart;
  final int pendingOfflineCount;
  final List<QueuedScanAction> pendingOfflineActions;
  final bool isOffline;
  final bool isSyncing;
  final CartFinishResult? lastFinishResult;
  final String? lastScannedName;

  bool get hasPendingOffline => pendingOfflineCount > 0 || pendingOfflineActions.isNotEmpty;

  ShoppingState copyWith({
    Supermarket? selectedSupermarket,
    Branch? selectedBranch,
    Cart? cart,
    bool clearCart = false,
    int? pendingOfflineCount,
    List<QueuedScanAction>? pendingOfflineActions,
    bool? isOffline,
    bool? isSyncing,
    CartFinishResult? lastFinishResult,
    bool clearFinishResult = false,
    String? lastScannedName,
  }) {
    return ShoppingState(
      selectedSupermarket: selectedSupermarket ?? this.selectedSupermarket,
      selectedBranch: selectedBranch ?? this.selectedBranch,
      cart: clearCart ? null : (cart ?? this.cart),
      pendingOfflineCount: pendingOfflineCount ?? this.pendingOfflineCount,
      pendingOfflineActions: pendingOfflineActions ?? this.pendingOfflineActions,
      isOffline: isOffline ?? this.isOffline,
      isSyncing: isSyncing ?? this.isSyncing,
      lastFinishResult: clearFinishResult ? null : (lastFinishResult ?? this.lastFinishResult),
      lastScannedName: lastScannedName ?? this.lastScannedName,
    );
  }
}

class ShoppingNotifier extends StateNotifier<ShoppingState> {
  ShoppingNotifier(this._api, this._queue, {bool listenConnectivity = true})
      : super(const ShoppingState()) {
    if (listenConnectivity) {
      _sub = Connectivity().onConnectivityChanged.listen((results) {
        final offline = results.every((r) => r == ConnectivityResult.none);
        state = state.copyWith(isOffline: offline);
        if (!offline && state.selectedBranch != null && state.pendingOfflineCount > 0) {
          syncOfflineQueue();
        }
      });
    }
  }

  final SmartCartApiClient _api;
  final OfflineQueueStore _queue;
  StreamSubscription<List<ConnectivityResult>>? _sub;

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  Future<void> selectBranch(Supermarket? supermarket, Branch branch) async {
    await _api.selectBranch(branch.id);
    final actions = await _queue.getPendingActions(branch.id);
    final pending = actions.fold<int>(0, (sum, item) => sum + item.quantity);
    Cart? cart;
    try {
      cart = await _api.getCart(branchId: branch.id);
    } catch (_) {
      cart = null;
    }
    state = state.copyWith(
      selectedSupermarket: supermarket,
      selectedBranch: branch,
      cart: cart,
      pendingOfflineCount: pending,
      pendingOfflineActions: actions,
      clearFinishResult: true,
    );
  }

  Future<void> refreshCart() async {
    final branch = state.selectedBranch;
    if (branch == null) return;
    final cart = await _api.getCart(branchId: branch.id, cartId: state.cart?.id);
    final actions = await _queue.getPendingActions(branch.id);
    final pending = actions.fold<int>(0, (sum, item) => sum + item.quantity);
    state = state.copyWith(
      cart: cart,
      pendingOfflineCount: pending,
      pendingOfflineActions: actions,
      isOffline: false,
    );
  }

  /// Attempts live server scan/add; if unreachable, queues locally in sqflite
  /// without ever estimating or computing authoritative prices on device.
  Future<({bool queuedOffline, bool notFound})> scanAndAddBarcode(String barcode, {int quantity = 1}) async {
    final branch = state.selectedBranch;
    if (branch == null) {
      throw ApiException(400, 'Please select a branch first.');
    }
    try {
      final updated = await _api.addToCart(
        branchId: branch.id,
        barcode: barcode,
        quantity: quantity,
        cartId: state.cart?.id,
      );
      String? itemName;
      for (final item in updated.items) {
        if (item.barcode == barcode) {
          itemName = item.name;
        }
      }
      state = state.copyWith(
        cart: updated,
        isOffline: false,
        lastScannedName: itemName,
      );
      return (queuedOffline: false, notFound: false);
    } on ApiException catch (e) {
      if (e.statusCode == 404) {
        return (queuedOffline: false, notFound: true);
      }
      if (e.statusCode == null) {
        await _queue.enqueueScan(
          branchId: branch.id,
          cartId: state.cart?.id,
          barcode: barcode,
          quantity: quantity,
        );
        final actions = await _queue.getPendingActions(branch.id);
        final pending = actions.fold<int>(0, (sum, item) => sum + item.quantity);
        state = state.copyWith(
          isOffline: true,
          pendingOfflineCount: pending,
          pendingOfflineActions: actions,
        );
        return (queuedOffline: true, notFound: false);
      }
      rethrow;
    }
  }

  Future<void> syncOfflineQueue() async {
    final branch = state.selectedBranch;
    if (branch == null || state.isSyncing) return;
    final batches = await _queue.prepareSyncBatches(branch.id);
    if (batches.isEmpty) {
      state = state.copyWith(
        pendingOfflineCount: 0,
        pendingOfflineActions: const [],
        isOffline: false,
      );
      return;
    }
    state = state.copyWith(isSyncing: true);
    var activeCart = state.cart;
    try {
      for (final batch in batches) {
        final syncedCart = await _api.syncOfflineCart(
          branchId: branch.id,
          cartId: activeCart?.id,
          items: batch.items,
          batchId: batch.batchId,
        );
        activeCart = syncedCart;
        final ids = batch.items.map((e) => e.id).whereType<int>().toList();
        await _queue.clearActions(ids);
      }
      state = state.copyWith(
        cart: activeCart,
        pendingOfflineCount: 0,
        pendingOfflineActions: const [],
        isOffline: false,
        isSyncing: false,
      );
    } catch (_) {
      final remaining = await _queue.getPendingActions(branch.id);
      final pendingCount = remaining.fold<int>(0, (sum, item) => sum + item.quantity);
      state = state.copyWith(
        cart: activeCart,
        pendingOfflineCount: pendingCount,
        pendingOfflineActions: remaining,
        isSyncing: false,
      );
    }
  }

  Future<void> updateItemQuantity(String itemId, int quantity) async {
    final cartId = state.cart?.id;
    if (cartId == null) return;
    final updated = await _api.updateCartQuantity(cartId: cartId, itemId: itemId, quantity: quantity);
    state = state.copyWith(cart: updated);
  }

  Future<void> setBudget(double limitKes) async {
    final cartId = state.cart?.id;
    if (cartId == null) return;
    final updated = await _api.setBudget(cartId: cartId, budgetLimit: limitKes);
    state = state.copyWith(cart: updated);
  }

  Future<void> applyCoupon(String code) async {
    final cartId = state.cart?.id;
    if (cartId == null) return;
    final updated = await _api.applyCoupon(cartId: cartId, code: code);
    state = state.copyWith(cart: updated);
  }

  Future<void> removeCoupon() async {
    final cartId = state.cart?.id;
    if (cartId == null) return;
    final updated = await _api.removeCoupon(cartId: cartId);
    state = state.copyWith(cart: updated);
  }

  Future<String?> shareCart() async {
    final cartId = state.cart?.id;
    if (cartId == null) return null;
    final code = await _api.createSharedCartInvite(cartId);
    await refreshCart();
    return code;
  }

  Future<void> joinSharedCart(String inviteCode) async {
    final joined = await _api.joinSharedCart(inviteCode);
    state = state.copyWith(cart: joined);
  }

  Future<CartFinishResult> finishCart() async {
    if (state.pendingOfflineCount > 0) {
      await syncOfflineQueue();
    }
    if (state.pendingOfflineCount > 0) {
      throw ApiException(null, 'Offline scans must sync before finishing your cart.');
    }
    final cartId = state.cart?.id;
    if (cartId == null) {
      throw ApiException(400, 'Your cart is empty.');
    }
    final result = await _api.finishCart(cartId);
    state = state.copyWith(cart: result.cart, lastFinishResult: result);
    return result;
  }

  void startNewTrip() {
    state = state.copyWith(clearCart: true, clearFinishResult: true);
  }
}

final shoppingProvider = StateNotifierProvider<ShoppingNotifier, ShoppingState>(
  (ref) => ShoppingNotifier(ref.watch(apiClientProvider), ref.watch(offlineQueueProvider)),
);
