import 'package:dio/dio.dart';

import '../../models/models.dart';
import '../config/app_config.dart';
import '../offline/offline_queue_db.dart';
import '../storage/secure_token_storage.dart';

class ApiException implements Exception {
  ApiException(this.statusCode, this.message);

  final int? statusCode;
  final String message;

  @override
  String toString() => message;
}

class SmartCartApiClient {
  SmartCartApiClient({
    required TokenStorage tokenStorage,
    String? baseUrl,
    Dio? dio,
    void Function()? onSessionExpired,
  })  : _tokenStorage = tokenStorage,
        _onSessionExpired = onSessionExpired {
    final safeBaseUrl = AppConfig.resolveSafeBaseUrl(baseUrl);
    _dio = dio ??
        Dio(
          BaseOptions(
            baseUrl: '$safeBaseUrl/api/v1',
            connectTimeout: const Duration(seconds: 12),
            receiveTimeout: const Duration(seconds: 15),
            headers: const {
              'Accept': 'application/json',
              'Content-Type': 'application/json',
            },
          ),
        );

    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await _tokenStorage.readToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          final status = err.response?.statusCode;
          final path = err.requestOptions.path;
          final isAuthAttempt = path.endsWith('/auth/login') ||
              path.endsWith('/auth/register') ||
              path.endsWith('/auth/forgot-password') ||
              path.endsWith('/auth/reset-password') ||
              path.endsWith('/shopper/account/delete') ||
              path.endsWith('/shopper/account');

          if (status == 401 && !isAuthAttempt) {
            await _tokenStorage.clearToken();
            _onSessionExpired?.call();
          }
          handler.next(err);
        },
      ),
    );
  }

  final TokenStorage _tokenStorage;
  final void Function()? _onSessionExpired;
  late final Dio _dio;

  ApiException _mapError(Object err) {
    if (err is DioException) {
      final status = err.response?.statusCode;
      final data = err.response?.data;
      if (data is Map && data['error'] != null) {
        return ApiException(status, data['error'].toString());
      }
      if (status == 429) {
        return ApiException(429, 'Too many requests. Please wait a moment and try again.');
      }
      if (err.type == DioExceptionType.connectionError ||
          err.type == DioExceptionType.connectionTimeout ||
          err.type == DioExceptionType.receiveTimeout) {
        return ApiException(null, 'Network unreachable. Working offline until reconnected.');
      }
      return ApiException(status, err.message ?? 'Request failed.');
    }
    return ApiException(null, 'Unexpected error occurred.');
  }

  Future<AppConfigData> getAppConfig() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('/app-config');
      return AppConfigData.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<AuthResult> signIn({
    required String identifier,
    required String password,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/auth/login',
        data: {
          'identifier': identifier.trim(),
          'password': password,
          'portal': 'shopper',
        },
      );
      final data = res.data ?? <String, dynamic>{};
      final token = (data['token'] ?? '').toString();
      final user = UserProfile.fromJson(
        (data['user'] as Map<String, dynamic>?) ?? <String, dynamic>{},
      );
      if (token.isEmpty || user.role != 'shopper') {
        throw ApiException(403, 'Shopper account required for Smart Cart mobile.');
      }
      await _tokenStorage.writeToken(token);
      return AuthResult(token: token, user: user);
    } catch (e) {
      if (e is ApiException) rethrow;
      throw _mapError(e);
    }
  }

  Future<AuthResult> register({
    required String name,
    required String email,
    required String phone,
    required String password,
    required bool acceptedTerms,
    required bool acceptedPrivacy,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/auth/register',
        data: {
          'name': name.trim(),
          'email': email.trim(),
          'phone': phone.trim(),
          'password': password,
          'acceptedTerms': acceptedTerms,
          'acceptedPrivacy': acceptedPrivacy,
        },
      );
      final data = res.data ?? <String, dynamic>{};
      final token = (data['token'] ?? '').toString();
      final user = UserProfile.fromJson(
        (data['user'] as Map<String, dynamic>?) ?? <String, dynamic>{},
      );
      if (token.isEmpty) {
        throw ApiException(500, 'Registration did not issue a valid session.');
      }
      await _tokenStorage.writeToken(token);
      return AuthResult(token: token, user: user);
    } catch (e) {
      if (e is ApiException) rethrow;
      throw _mapError(e);
    }
  }

  Future<UserProfile> getMe() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('/auth/me');
      final data = res.data ?? <String, dynamic>{};
      return UserProfile.fromJson(
        (data['user'] as Map<String, dynamic>?) ?? <String, dynamic>{},
      );
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<void> signOut() async {
    final deviceId = await _tokenStorage.getOrCreateDeviceId();
    try {
      await _dio.post<Map<String, dynamic>>('/auth/logout', data: {'deviceId': deviceId});
    } catch (_) {
      // Clear local credentials even if offline
    } finally {
      await _tokenStorage.clearToken();
    }
  }

  Future<String> requestAdminPasswordReset({
    required String identifier,
    required String fullName,
    String? note,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/auth/password-reset-request',
        data: {
          'identifier': identifier.trim(),
          'fullName': fullName.trim(),
          'note': note?.trim() ?? '',
          'portal': 'shopper',
        },
      );
      return (res.data?['message'] ?? 'Request received.').toString();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<String> sendPasswordOtp({required String identifier, required String language}) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/auth/forgot-password',
        data: {'identifier': identifier.trim(), 'language': language},
      );
      return (res.data?['message'] ?? 'Recovery code sent.').toString();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<String> resetPasswordWithOtp({
    required String identifier,
    required String code,
    required String newPassword,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/auth/reset-password',
        data: {
          'identifier': identifier.trim(),
          'code': code.trim(),
          'newPassword': newPassword,
        },
      );
      return (res.data?['message'] ?? 'Password updated.').toString();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<Supermarket>> getSupermarkets() async {
    try {
      final res = await _dio.get<List<dynamic>>('/supermarkets');
      return (res.data ?? <dynamic>[])
          .whereType<Map<String, dynamic>>()
          .map(Supermarket.fromJson)
          .toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<Branch>> getBranches({String? supermarketId, double? lat, double? lng}) async {
    try {
      final res = await _dio.get<List<dynamic>>(
        '/branches',
        queryParameters: {
          if (supermarketId != null && supermarketId.isNotEmpty) 'supermarketId': supermarketId,
          if (lat != null) 'lat': lat,
          if (lng != null) 'lng': lng,
        },
      );
      return (res.data ?? <dynamic>[])
          .whereType<Map<String, dynamic>>()
          .map(Branch.fromJson)
          .toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<void> selectBranch(String branchId) async {
    try {
      await _dio.post<Map<String, dynamic>>('/shopper/select-branch', data: {'branchId': branchId});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<BranchProduct>> getBranchProducts(String branchId) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('/shopper/branch-products/$branchId');
      final list = res.data?['products'] as List<dynamic>? ?? <dynamic>[];
      return list.whereType<Map<String, dynamic>>().map(BranchProduct.fromJson).toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<BranchProduct>> searchProducts({required String branchId, required String query}) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '/shopper/search',
        queryParameters: {'branchId': branchId, 'q': query.trim()},
      );
      final list = res.data?['products'] as List<dynamic>? ?? <dynamic>[];
      return list.whereType<Map<String, dynamic>>().map(BranchProduct.fromJson).toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<PriceCheckResult> priceCheck({required String branchId, required String barcode}) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/price-check',
        data: {'branchId': branchId, 'barcode': barcode.trim()},
      );
      return PriceCheckResult.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<void> reportMissingBarcode({required String barcode, String? note}) async {
    try {
      await _dio.post<Map<String, dynamic>>(
        '/shopper/missing-barcode-report',
        data: {
          'barcode': barcode.trim(),
          if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
        },
      );
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Cart?> getCart({String? branchId, String? cartId}) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '/shopper/cart',
        queryParameters: {
          if (branchId != null) 'branchId': branchId,
          if (cartId != null) 'cartId': cartId,
        },
      );
      final data = res.data;
      if (data == null || data.isEmpty || data['id'] == null) return null;
      return Cart.fromJson(data);
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Cart> addToCart({
    required String branchId,
    required String barcode,
    int quantity = 1,
    String? cartId,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/cart/add',
        data: {
          'branchId': branchId,
          'barcode': barcode.trim(),
          'quantity': quantity,
          if (cartId != null) 'cartId': cartId,
        },
      );
      return Cart.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Cart> updateCartQuantity({
    required String cartId,
    required String itemId,
    required int quantity,
  }) async {
    try {
      final res = await _dio.put<Map<String, dynamic>>(
        '/shopper/cart/quantity',
        data: {
          'cartId': cartId,
          'itemId': itemId,
          'quantity': quantity,
        },
      );
      return Cart.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Cart> setBudget({required String cartId, required double budgetLimit}) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/cart/budget',
        data: {'cartId': cartId, 'budgetLimit': budgetLimit},
      );
      return Cart.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<CouponOffer>> getBranchCoupons(String branchId) async {
    try {
      final res = await _dio.get<List<dynamic>>(
        '/shopper/coupons',
        queryParameters: {'branchId': branchId},
      );
      return (res.data ?? <dynamic>[])
          .whereType<Map<String, dynamic>>()
          .map(CouponOffer.fromJson)
          .toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Cart> applyCoupon({required String cartId, required String code}) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/cart/coupon',
        data: {'cartId': cartId, 'code': code.trim()},
      );
      return Cart.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Cart> removeCoupon({required String cartId}) async {
    try {
      final res = await _dio.delete<Map<String, dynamic>>(
        '/shopper/cart/coupon',
        queryParameters: {'cartId': cartId},
      );
      return Cart.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Cart> syncOfflineCart({
    required String branchId,
    String? cartId,
    required List<QueuedScanAction> items,
    String? batchId,
  }) async {
    final resolvedBatchId = (batchId != null && batchId.trim().isNotEmpty)
        ? batchId.trim()
        : items.map((e) => e.batchId).whereType<String>().firstWhere(
              (id) => id.trim().isNotEmpty,
              orElse: generateSyncBatchId,
            );
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/cart/sync',
        data: {
          'branchId': branchId,
          if (cartId != null) 'cartId': cartId,
          'syncMode': 'append',
          'batchId': resolvedBatchId,
          'items': items
              .map((e) => {'barcode': e.barcode, 'quantity': e.quantity})
              .toList(),
        },
      );
      return Cart.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<String> createSharedCartInvite(String cartId) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>('/shopper/cart/$cartId/share');
      return (res.data?['inviteCode'] ?? '').toString();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Cart> joinSharedCart(String inviteCode) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/cart/join',
        data: {'inviteCode': inviteCode.trim()},
      );
      final cartMap = (res.data?['cart'] as Map<String, dynamic>?) ?? <String, dynamic>{};
      return Cart.fromJson(cartMap);
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<CartFinishResult> finishCart(String cartId) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/cart/finish',
        data: {'cartId': cartId},
      );
      return CartFinishResult.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<ShoppingListModel>> getShoppingLists() async {
    try {
      final res = await _dio.get<List<dynamic>>('/shopper/shopping-lists');
      return (res.data ?? <dynamic>[])
          .whereType<Map<String, dynamic>>()
          .map(ShoppingListModel.fromJson)
          .toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<ShoppingListModel> createShoppingList({
    required String title,
    String? branchId,
    required List<ShoppingListItem> items,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/shopping-lists',
        data: {
          'title': title.trim(),
          if (branchId != null) 'branchId': branchId,
          'items': items.map((e) => e.toJson()).toList(),
        },
      );
      return ShoppingListModel.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<ShoppingListModel> updateShoppingList(ShoppingListModel list) async {
    try {
      final res = await _dio.put<Map<String, dynamic>>(
        '/shopper/shopping-lists/${list.id}',
        data: {
          'title': list.title,
          'items': list.items.map((e) => e.toJson()).toList(),
        },
      );
      return ShoppingListModel.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<BranchProduct>> getFavourites({String? branchId}) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '/shopper/favourites',
        queryParameters: {if (branchId != null) 'branchId': branchId},
      );
      final list = res.data?['products'] as List<dynamic>? ?? <dynamic>[];
      return list.whereType<Map<String, dynamic>>().map(BranchProduct.fromJson).toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<bool> toggleFavourite(String barcode) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/favourites/toggle',
        data: {'barcode': barcode.trim()},
      );
      return res.data?['isFavourite'] == true;
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<ReceiptRecord>> getReceipts() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('/shopper/receipts');
      final list = res.data?['receipts'] as List<dynamic>? ?? <dynamic>[];
      return list.whereType<Map<String, dynamic>>().map(ReceiptRecord.fromJson).toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<ShoppingListModel> buyAgain({required String cartId, required String branchId}) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/shopper/receipts/$cartId/buy-again',
        data: {'branchId': branchId},
      );
      final listMap = (res.data?['shoppingList'] as Map<String, dynamic>?) ?? <String, dynamic>{};
      return ShoppingListModel.fromJson(listMap);
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<LoyaltySummary> getLoyaltyPoints() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('/shopper/loyalty-points');
      return LoyaltySummary.fromJson(res.data ?? <String, dynamic>{});
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<List<RewardItem>> getRewards() async {
    try {
      final res = await _dio.get<List<dynamic>>('/rewards');
      return (res.data ?? <dynamic>[])
          .whereType<Map<String, dynamic>>()
          .map(RewardItem.fromJson)
          .toList();
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<void> redeemReward({
    required String rewardId,
    required String branchId,
    required String contactPhone,
    String? size,
    String? color,
  }) async {
    try {
      await _dio.post<Map<String, dynamic>>(
        '/shopper/rewards/redeem',
        data: {
          'rewardId': rewardId,
          'branchId': branchId,
          'fulfillmentMethod': 'collection',
          'contactPhone': contactPhone.trim(),
          if (size != null && size.isNotEmpty) 'size': size,
          if (color != null && color.isNotEmpty) 'color': color,
        },
      );
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<Map<String, dynamic>> exportMyData() async {
    try {
      final res = await _dio.get<Map<String, dynamic>>('/shopper/account/export');
      return res.data ?? <String, dynamic>{};
    } catch (e) {
      throw _mapError(e);
    }
  }

  Future<void> deleteMyAccount({required String password}) async {
    try {
      await _dio.delete<Map<String, dynamic>>(
        '/shopper/account',
        data: {'password': password},
      );
      await _tokenStorage.clearToken();
    } catch (e) {
      throw _mapError(e);
    }
  }
}
