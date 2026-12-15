class AppConfigData {
  const AppConfigData({
    required this.minSupportedAppVersion,
    required this.currentAppVersion,
    required this.maintenanceMessage,
    required this.supportedLanguages,
    required this.privacyVersion,
    required this.termsVersion,
  });

  final String minSupportedAppVersion;
  final String currentAppVersion;
  final String maintenanceMessage;
  final List<String> supportedLanguages;
  final String privacyVersion;
  final String termsVersion;

  factory AppConfigData.fromJson(Map<String, dynamic> json) {
    final rawMaintenance = (json['maintenanceMessage'] ?? '').toString().trim();
    final maintenance = const {'none', 'null', 'false', 'off'}
            .contains(rawMaintenance.toLowerCase())
        ? ''
        : rawMaintenance;
    return AppConfigData(
      minSupportedAppVersion: (json['minSupportedAppVersion'] ?? '1.0.0').toString(),
      currentAppVersion: (json['currentAppVersion'] ?? '1.0.0').toString(),
      maintenanceMessage: maintenance,
      supportedLanguages: (json['supportedLanguages'] as List<dynamic>? ?? ['en', 'sw'])
          .map((e) => e.toString())
          .toList(),
      privacyVersion: (json['privacyVersion'] ?? '2026-04-01').toString(),
      termsVersion: (json['termsVersion'] ?? '2026-04-01').toString(),
    );
  }
}

class UserProfile {
  const UserProfile({
    required this.id,
    required this.name,
    required this.email,
    required this.phone,
    required this.role,
    required this.status,
    required this.mustChangePassword,
    this.preferredLanguage,
    this.defaultBudgetKes,
  });

  final String id;
  final String name;
  final String email;
  final String phone;
  final String role;
  final String status;
  final bool mustChangePassword;
  final String? preferredLanguage;
  final double? defaultBudgetKes;

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    return UserProfile(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      role: (json['role'] ?? 'shopper').toString(),
      status: (json['status'] ?? 'active').toString(),
      mustChangePassword: json['mustChangePassword'] == true,
      preferredLanguage: json['preferredLanguage']?.toString(),
      defaultBudgetKes: (json['defaultBudgetKes'] as num?)?.toDouble(),
    );
  }
}

class AuthResult {
  const AuthResult({
    required this.token,
    required this.user,
  });

  final String token;
  final UserProfile user;
}

class Supermarket {
  const Supermarket({
    required this.id,
    required this.name,
    required this.code,
    required this.city,
    required this.currency,
    required this.status,
  });

  final String id;
  final String name;
  final String code;
  final String city;
  final String currency;
  final String status;

  factory Supermarket.fromJson(Map<String, dynamic> json) {
    return Supermarket(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      code: (json['code'] ?? '').toString(),
      city: (json['city'] ?? '').toString(),
      currency: (json['currency'] ?? 'KES').toString(),
      status: (json['status'] ?? 'active').toString(),
    );
  }
}

class Branch {
  const Branch({
    required this.id,
    required this.supermarketId,
    required this.name,
    required this.city,
    required this.address,
    this.latitude,
    this.longitude,
    this.distanceKm,
    required this.isActive,
  });

  final String id;
  final String supermarketId;
  final String name;
  final String city;
  final String address;
  final double? latitude;
  final double? longitude;
  final double? distanceKm;
  final bool isActive;

  factory Branch.fromJson(Map<String, dynamic> json) {
    return Branch(
      id: (json['id'] ?? '').toString(),
      supermarketId: (json['supermarketId'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      city: (json['city'] ?? '').toString(),
      address: (json['address'] ?? '').toString(),
      latitude: (json['latitude'] as num?)?.toDouble(),
      longitude: (json['longitude'] as num?)?.toDouble(),
      distanceKm: (json['distanceKm'] as num?)?.toDouble(),
      isActive: json['isActive'] != false,
    );
  }
}

class PromotionBadge {
  const PromotionBadge({
    required this.id,
    required this.title,
    required this.discountType,
    required this.value,
  });

  final String id;
  final String title;
  final String discountType;
  final double value;

  factory PromotionBadge.fromJson(Map<String, dynamic> json) {
    final val = (json['value'] as num?)?.toDouble() ??
        (json['discountPercent'] as num?)?.toDouble() ??
        (json['fixedPrice'] as num?)?.toDouble() ??
        (json['bundlePrice'] as num?)?.toDouble() ??
        0;
    return PromotionBadge(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? json['label'] ?? json['name'] ?? 'Offer').toString(),
      discountType: (json['discountType'] ?? json['type'] ?? '').toString(),
      value: val,
    );
  }
}

class BranchProduct {
  const BranchProduct({
    required this.id,
    required this.barcode,
    required this.name,
    required this.category,
    required this.effectivePrice,
    required this.finalPrice,
    required this.aisle,
    required this.shelf,
    required this.isFavourite,
    this.activePromotion,
  });

  final String id;
  final String barcode;
  final String name;
  final String category;
  final double effectivePrice;
  final double finalPrice;
  final String aisle;
  final String shelf;
  final bool isFavourite;
  final PromotionBadge? activePromotion;

  factory BranchProduct.fromJson(Map<String, dynamic> json) {
    final eff = (json['effectivePrice'] as num?)?.toDouble() ??
        (json['basePrice'] as num?)?.toDouble() ??
        0;
    final fin = (json['finalPrice'] as num?)?.toDouble() ?? eff;
    final promoJson = json['activePromotion'];
    return BranchProduct(
      id: (json['id'] ?? '').toString(),
      barcode: (json['barcode'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      category: (json['category'] ?? '').toString(),
      effectivePrice: eff,
      finalPrice: fin,
      aisle: (json['aisle'] ?? '').toString(),
      shelf: (json['shelf'] ?? '').toString(),
      isFavourite: json['isFavourite'] == true,
      activePromotion: promoJson is Map<String, dynamic>
          ? PromotionBadge.fromJson(promoJson)
          : null,
    );
  }
}

class BranchPriceComparison {
  const BranchPriceComparison({
    required this.branchId,
    required this.branchName,
    required this.city,
    required this.branchPrice,
    required this.finalPrice,
    required this.isCurrentBranch,
  });

  final String branchId;
  final String branchName;
  final String city;
  final double branchPrice;
  final double finalPrice;
  final bool isCurrentBranch;

  factory BranchPriceComparison.fromJson(Map<String, dynamic> json) {
    return BranchPriceComparison(
      branchId: (json['branchId'] ?? '').toString(),
      branchName: (json['branchName'] ?? '').toString(),
      city: (json['city'] ?? '').toString(),
      branchPrice: (json['branchPrice'] as num?)?.toDouble() ?? 0,
      finalPrice: (json['finalPrice'] as num?)?.toDouble() ?? 0,
      isCurrentBranch: json['isCurrentBranch'] == true,
    );
  }
}

class PriceCheckResult {
  const PriceCheckResult({
    required this.product,
    required this.branchPrice,
    required this.finalPrice,
    required this.compareBranches,
  });

  final BranchProduct product;
  final double branchPrice;
  final double finalPrice;
  final List<BranchPriceComparison> compareBranches;

  factory PriceCheckResult.fromJson(Map<String, dynamic> json) {
    final prodJson = (json['product'] as Map<String, dynamic>?) ?? <String, dynamic>{};
    final topPromo = json['activePromotion'];
    final enrichedProdJson = (prodJson['activePromotion'] == null && topPromo is Map<String, dynamic>)
        ? <String, dynamic>{...prodJson, 'activePromotion': topPromo}
        : prodJson;
    final comps = (json['compareBranches'] as List<dynamic>? ?? <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(BranchPriceComparison.fromJson)
        .toList();
    return PriceCheckResult(
      product: BranchProduct.fromJson(enrichedProdJson),
      branchPrice: (json['branchPrice'] as num?)?.toDouble() ??
          (json['effectivePrice'] as num?)?.toDouble() ??
          0,
      finalPrice: (json['finalPrice'] as num?)?.toDouble() ?? 0,
      compareBranches: comps,
    );
  }
}

class CartItem {
  const CartItem({
    required this.id,
    required this.productId,
    required this.barcode,
    required this.name,
    required this.quantity,
    required this.lockedPrice,
    required this.discount,
    required this.effectiveTotal,
    this.aisleShelf,
    this.addedByName,
    this.isOwnItem = true,
  });

  final String id;
  final String productId;
  final String barcode;
  final String name;
  final int quantity;
  final double lockedPrice;
  final double discount;
  final double effectiveTotal;
  final String? aisleShelf;
  final String? addedByName;
  final bool isOwnItem;

  factory CartItem.fromJson(Map<String, dynamic> json) {
    return CartItem(
      id: (json['id'] ?? '').toString(),
      productId: (json['productId'] ?? '').toString(),
      barcode: (json['barcode'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      quantity: (json['quantity'] as num?)?.toInt() ?? 1,
      lockedPrice: (json['lockedPrice'] as num?)?.toDouble() ?? 0,
      discount: (json['discount'] as num?)?.toDouble() ?? 0,
      effectiveTotal: (json['effectiveTotal'] as num?)?.toDouble() ?? 0,
      aisleShelf: json['aisleShelf']?.toString(),
      addedByName: json['addedByName']?.toString(),
      isOwnItem: json['canModify'] != false,
    );
  }
}

class BudgetSummary {
  const BudgetSummary({
    required this.limit,
    required this.spent,
    required this.remaining,
    required this.percentUsed,
    required this.status,
  });

  final double limit;
  final double spent;
  final double remaining;
  final double percentUsed;
  final String status; // 'ok', 'near', 'over'

  factory BudgetSummary.fromJson(Map<String, dynamic> json) {
    return BudgetSummary(
      limit: (json['limit'] as num?)?.toDouble() ?? 0,
      spent: (json['spent'] as num?)?.toDouble() ?? 0,
      remaining: (json['remaining'] as num?)?.toDouble() ?? 0,
      percentUsed: (json['percentUsed'] as num?)?.toDouble() ?? 0,
      status: (json['status'] ?? 'ok').toString(),
    );
  }
}

class Cart {
  const Cart({
    required this.id,
    required this.shortCode,
    required this.branchId,
    required this.status,
    required this.items,
    required this.subtotal,
    required this.promoDiscountTotal,
    required this.couponDiscountKes,
    required this.couponBonusPoints,
    this.appliedCouponCode,
    required this.totalDiscount,
    required this.finalTotal,
    this.budgetLimit,
    this.budgetSummary,
    this.shareInviteCode,
    this.isSharedMember = false,
  });

  final String id;
  final String shortCode;
  final String branchId;
  final String status;
  final List<CartItem> items;
  final double subtotal;
  final double promoDiscountTotal;
  final double couponDiscountKes;
  final int couponBonusPoints;
  final String? appliedCouponCode;
  final double totalDiscount;
  final double finalTotal;
  final double? budgetLimit;
  final BudgetSummary? budgetSummary;
  final String? shareInviteCode;
  final bool isSharedMember;

  int get totalItemCount => items.fold<int>(0, (sum, i) => sum + i.quantity);

  factory Cart.fromJson(Map<String, dynamic> json) {
    final itemsJson = (json['items'] as List<dynamic>? ?? <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(CartItem.fromJson)
        .toList();
    final budgetJson = json['budgetSummary'];
    return Cart(
      id: (json['id'] ?? '').toString(),
      shortCode: (json['shortCode'] ?? '').toString(),
      branchId: (json['branchId'] ?? '').toString(),
      status: (json['status'] ?? 'active').toString(),
      items: itemsJson,
      subtotal: (json['subtotal'] as num?)?.toDouble() ?? 0,
      promoDiscountTotal: (json['promoDiscountTotal'] as num?)?.toDouble() ?? 0,
      couponDiscountKes: (json['couponDiscountKes'] as num?)?.toDouble() ?? 0,
      couponBonusPoints: (json['couponBonusPoints'] as num?)?.toInt() ?? 0,
      appliedCouponCode: json['appliedCouponCode']?.toString(),
      totalDiscount: (json['totalDiscount'] as num?)?.toDouble() ?? 0,
      finalTotal: (json['finalTotal'] as num?)?.toDouble() ?? 0,
      budgetLimit: (json['budgetLimit'] as num?)?.toDouble(),
      budgetSummary: budgetJson is Map<String, dynamic>
          ? BudgetSummary.fromJson(budgetJson)
          : null,
      shareInviteCode:
          json['sharedInviteCode']?.toString() ?? json['shareInviteCode']?.toString(),
      isSharedMember: json['isSharedMember'] == true,
    );
  }
}

class CartFinishSummary {
  const CartFinishSummary({
    required this.itemCount,
    required this.finalTotal,
    required this.estimatedPoints,
    required this.noPaymentInApp,
  });

  final int itemCount;
  final double finalTotal;
  final int estimatedPoints;
  final bool noPaymentInApp;

  factory CartFinishSummary.fromJson(Map<String, dynamic> json) {
    return CartFinishSummary(
      itemCount: (json['itemCount'] as num?)?.toInt() ?? 0,
      finalTotal: (json['finalTotal'] as num?)?.toDouble() ?? 0,
      estimatedPoints: (json['estimatedPoints'] as num?)?.toInt() ??
          (json['loyaltyEarnedOnCart'] as num?)?.toInt() ??
          0,
      noPaymentInApp: json['noPaymentInApp'] != false,
    );
  }
}

class CartFinishResult {
  const CartFinishResult({
    required this.cart,
    required this.summary,
  });

  final Cart cart;
  final CartFinishSummary summary;

  factory CartFinishResult.fromJson(Map<String, dynamic> json) {
    return CartFinishResult(
      cart: Cart.fromJson((json['cart'] as Map<String, dynamic>?) ?? <String, dynamic>{}),
      summary: CartFinishSummary.fromJson(
        (json['summary'] as Map<String, dynamic>?) ?? <String, dynamic>{},
      ),
    );
  }
}

class CouponOffer {
  const CouponOffer({
    required this.id,
    required this.code,
    required this.description,
    required this.discountType,
    required this.value,
    this.minSpendKes,
    this.expiresAt,
    this.titleEn,
    this.titleSw,
  });

  final String id;
  final String code;
  final String description;
  final String discountType;
  final double value;
  final double? minSpendKes;
  final String? expiresAt;
  final String? titleEn;
  final String? titleSw;

  String localizedTitle(String languageCode) {
    if (languageCode == 'sw' && titleSw != null && titleSw!.isNotEmpty) {
      return titleSw!;
    }
    if (titleEn != null && titleEn!.isNotEmpty) {
      return titleEn!;
    }
    return description;
  }

  factory CouponOffer.fromJson(Map<String, dynamic> json) {
    final en = json['titleEn']?.toString();
    final sw = json['titleSw']?.toString();
    return CouponOffer(
      id: (json['id'] ?? '').toString(),
      code: (json['code'] ?? '').toString(),
      description: (json['description'] ?? json['title'] ?? en ?? sw ?? '').toString(),
      discountType: (json['discountType'] ?? json['type'] ?? '').toString(),
      value: (json['value'] as num?)?.toDouble() ?? 0,
      minSpendKes: (json['minSpendKes'] as num?)?.toDouble() ??
          (json['minCartTotalKes'] as num?)?.toDouble(),
      expiresAt: (json['expiresAt'] ?? json['endDate'])?.toString(),
      titleEn: en,
      titleSw: sw,
    );
  }
}

class ShoppingListItem {
  const ShoppingListItem({
    required this.id,
    required this.name,
    this.barcode,
    this.aisle,
    this.quantity = 1,
    this.checked = false,
  });

  final String id;
  final String name;
  final String? barcode;
  final String? aisle;
  final int quantity;
  final bool checked;

  ShoppingListItem copyWith({bool? checked, int? quantity}) {
    return ShoppingListItem(
      id: id,
      name: name,
      barcode: barcode,
      aisle: aisle,
      quantity: quantity ?? this.quantity,
      checked: checked ?? this.checked,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'productName': name,
        if (barcode != null) 'barcode': barcode,
        if (aisle != null) 'aisle': aisle,
        'quantity': quantity,
        'completed': checked,
      };

  factory ShoppingListItem.fromJson(Map<String, dynamic> json) {
    return ShoppingListItem(
      id: (json['id'] ?? '').toString(),
      name: (json['productName'] ?? json['name'] ?? '').toString(),
      barcode: json['barcode']?.toString(),
      aisle: json['aisle']?.toString(),
      quantity: (json['quantity'] as num?)?.toInt() ?? 1,
      checked: (json['completed'] ?? json['checked']) == true,
    );
  }
}

class ShoppingListModel {
  const ShoppingListModel({
    required this.id,
    required this.title,
    this.shareCode,
    required this.items,
  });

  final String id;
  final String title;
  final String? shareCode;
  final List<ShoppingListItem> items;

  factory ShoppingListModel.fromJson(Map<String, dynamic> json) {
    final itemsJson = (json['items'] as List<dynamic>? ?? <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(ShoppingListItem.fromJson)
        .toList();
    return ShoppingListModel(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? 'Shopping List').toString(),
      shareCode: json['shareCode']?.toString(),
      items: itemsJson,
    );
  }
}

class ReceiptRecord {
  const ReceiptRecord({
    required this.cartId,
    required this.shortCode,
    required this.branchName,
    required this.finalTotal,
    required this.itemCount,
    required this.createdAt,
  });

  final String cartId;
  final String shortCode;
  final String branchName;
  final double finalTotal;
  final int itemCount;
  final String createdAt;

  factory ReceiptRecord.fromJson(Map<String, dynamic> json) {
    return ReceiptRecord(
      cartId: (json['cartId'] ?? json['id'] ?? '').toString(),
      shortCode: (json['shortCode'] ?? '').toString(),
      branchName: (json['branchName'] ?? 'Branch').toString(),
      finalTotal: (json['finalTotal'] as num?)?.toDouble() ?? 0,
      itemCount: (json['itemCount'] as num?)?.toInt() ?? 0,
      createdAt: (json['createdAt'] ?? json['verifiedAt'] ?? '').toString(),
    );
  }
}

class LoyaltyTransaction {
  const LoyaltyTransaction({
    required this.id,
    required this.points,
    required this.reason,
    required this.createdAt,
  });

  final String id;
  final int points;
  final String reason;
  final String createdAt;

  factory LoyaltyTransaction.fromJson(Map<String, dynamic> json) {
    final supermarketName = json['supermarketName']?.toString();
    final shortCode = json['shortCode']?.toString();
    final fallbackStoreLabel = supermarketName != null && supermarketName.isNotEmpty
        ? '$supermarketName${shortCode != null && shortCode.isNotEmpty ? ' • $shortCode' : ''}'
        : null;
    final rawReason = json['reason']?.toString() ?? json['description']?.toString();
    return LoyaltyTransaction(
      id: (json['id'] ?? '').toString(),
      points: (json['points'] as num?)?.toInt() ??
          (json['delta'] as num?)?.toInt() ??
          (json['pointsEarned'] as num?)?.toInt() ??
          (json['amount'] as num?)?.toInt() ??
          0,
      reason: (rawReason != null && rawReason.isNotEmpty)
          ? rawReason
          : (fallbackStoreLabel ?? 'Points activity'),
      createdAt: (json['createdAt'] ?? '').toString(),
    );
  }
}

class LoyaltySummary {
  const LoyaltySummary({
    required this.totalPoints,
    required this.tier,
    required this.history,
  });

  final int totalPoints;
  final String tier;
  final List<LoyaltyTransaction> history;

  factory LoyaltySummary.fromJson(Map<String, dynamic> json) {
    final list = (json['history'] as List<dynamic>? ??
            json['ledger'] as List<dynamic>? ??
            <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(LoyaltyTransaction.fromJson)
        .toList();
    return LoyaltySummary(
      totalPoints: (json['totalPoints'] as num?)?.toInt() ?? 0,
      tier: (json['tier'] ?? 'bronze').toString(),
      history: list,
    );
  }
}

class RewardItem {
  const RewardItem({
    required this.id,
    required this.title,
    required this.description,
    required this.pointsCost,
    required this.available,
    required this.requiresSize,
    this.sizes = const [],
    this.colors = const [],
    this.stockBySize = const {},
  });

  final String id;
  final String title;
  final String description;
  final int pointsCost;
  final bool available;
  final bool requiresSize;
  final List<String> sizes;
  final List<String> colors;
  final Map<String, int> stockBySize;

  List<String> get inStockSizes {
    if (stockBySize.isEmpty) return sizes;
    return sizes.where((s) => (stockBySize[s] ?? 0) > 0).toList();
  }

  factory RewardItem.fromJson(Map<String, dynamic> json) {
    final parsedSizes = (json['sizes'] as List<dynamic>? ?? <dynamic>[])
        .map((e) => e.toString())
        .where((e) => e.isNotEmpty)
        .toList();
    final parsedColors = (json['colors'] as List<dynamic>? ?? <dynamic>[])
        .map((e) => e.toString())
        .where((e) => e.isNotEmpty)
        .toList();
    final stockMap = <String, int>{};
    final rawStock = json['stockBySize'];
    if (rawStock is Map) {
      rawStock.forEach((key, value) {
        if (key != null && value is num) {
          stockMap[key.toString()] = value.toInt();
        }
      });
    }
    final statusOk = json['status'] == null || json['status'] == 'active';
    final hasStock = stockMap.isEmpty || stockMap.values.any((qty) => qty > 0);
    return RewardItem(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? json['name'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      pointsCost: (json['pointsCost'] as num?)?.toInt() ?? 0,
      available: (json['available'] != false) && statusOk && hasStock,
      requiresSize: json['requiresSize'] == true || parsedSizes.isNotEmpty,
      sizes: parsedSizes,
      colors: parsedColors,
      stockBySize: stockMap,
    );
  }
}
