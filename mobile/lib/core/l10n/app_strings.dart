enum AppLanguage { en, sw }

class AppStrings {
  AppStrings._(this.lang);

  final AppLanguage lang;

  static AppStrings of(String code) =>
      code.toLowerCase() == 'sw' ? AppStrings._(AppLanguage.sw) : AppStrings._(AppLanguage.en);

  bool get isSw => lang == AppLanguage.sw;

  String get appTitle => 'Smart Cart';
  String get tagline => isSw ? 'Changanua. Jua. Nunua kwa akili.' : 'Scan. Know. Shop smart.';
  String get getStarted => isSw ? 'Anza' : 'Get started';
  String get signIn => isSw ? 'Ingia' : 'Sign in';
  String get signUp => isSw ? 'Fungua Akaunti' : 'Create account';
  String get forgotPassword => isSw ? 'Umesahau nenosiri?' : 'Forgot password?';
  String get scanBarcodes => isSw ? 'Changanua misimbo pau' : 'Scan barcodes';
  String get seeRunningTotal => isSw ? 'Ona jumla yako moja kwa moja' : 'See your running total';
  String get earnLoyaltyPoints => isSw ? 'Pata pointi za uaminifu' : 'Earn loyalty points';
  String get welcomeHeadline => isSw
      ? 'Ununuzi nadhifu wa duka kubwa Kenya'
      : 'Smart supermarket self-scanning in Kenya';
  String get welcomeSubtitle => isSw
      ? 'Changanua bidhaa unapoongeza kwenye toroli, dhibiti bajeti yako kwa KES, kisha lipa kwa keshia kaunta.'
      : 'Scan items as you shop, track your KES total live, and check out smoothly with the cashier at the till.';

  String get noPaymentNotice => isSw
      ? 'Hakuna malipo ndani ya programu. Malipo yote hufanywa kwa keshia kaunta.'
      : 'No payment is taken in this app. You pay the cashier at the till.';

  String get couponTillNotice => isSw
      ? 'Kuponi hutumiwa na keshia kaunta. Smart Cart haichukui malipo.'
      : 'Coupons are applied by the cashier at the till. Smart Cart does not take payment.';

  String get maintenanceTitle => isSw ? 'Matengenezo Yanaendelea' : 'Scheduled Maintenance';
  String get updateRequiredTitle => isSw ? 'Sasisha Programu' : 'Update Required';
  String get updateRequiredBody => isSw
      ? 'Toleo jipya la Smart Cart linahitajika ili kuendelea. Tafadhali sasisha kupitia Google Play au App Store.'
      : 'Please update Smart Cart to the latest version to continue shopping safely.';

  String get selectStoreTitle => isSw ? 'Chagua Duka na Tawi' : 'Choose Supermarket & Branch';
  String get findNearestBranch => isSw ? 'Tafuta tawi lililo karibu' : 'Find nearest branch';
  String get locationDisclosure => isSw
      ? 'Mahali pako hutumika tu unapobonyeza kitufe hiki kupanga matawi kwa umbali.'
      : 'Location is used only when you tap Find nearest branch to sort stores by distance.';

  String get tabScan => isSw ? 'Changanua' : 'Scan';
  String get tabCart => isSw ? 'Toroli' : 'Cart';
  String get tabList => isSw ? 'Orodha' : 'Lists';
  String get tabDeals => isSw ? 'Ofa' : 'Deals';
  String get tabRewards => isSw ? 'Pointi' : 'Rewards';
  String get tabSettings => isSw ? 'Mipangilio' : 'Settings';

  String get manualBarcode => isSw ? 'Andika msimbo pau' : 'Enter barcode manually';
  String get searchProducts => isSw ? 'Tafuta bidhaa kwa jina...' : 'Search items by name...';
  String get torchToggle => isSw ? 'Washa/zima tochi' : 'Toggle torch';
  String get missingItemTitle => isSw ? 'Hatuna bidhaa hii bado' : "We don't have this item yet";
  String get tellTheShop => isSw ? 'Arifu duka' : 'Tell the shop';
  String get optionalNote => isSw ? 'Maelezo mafupi (hiari, herufi 200)' : 'Optional short note (max 200 chars)';

  String get offlineBanner => isSw
      ? 'Huna mtandao — vitu vilivyochanganuliwa vimehifadhiwa na ni makadirio hadi visawazishwe.'
      : 'Offline mode — queued items are estimated until synced.';
  String get estimatedUntilSynced => isSw ? 'makadirio hadi isawazishwe' : 'estimated until synced';
  String get pendingOfflineSyncBadge => isSw
      ? 'Imepangwa nje ya mtandao · Itasawazishwa mtandaoni'
      : 'Queued offline · Auto-syncs online';
  String get pendingOfflineScansTitle => isSw
      ? 'Bidhaa Zinazosubiri Mtandao'
      : 'Pending Offline Scans';
  String get syncNow => isSw ? 'Sawazisha sasa' : 'Sync now';

  String get budgetOk => isSw ? 'Ndani ya bajeti' : 'Within budget';
  String get budgetNear => isSw ? 'Karibu na bajeti' : 'Near budget';
  String get budgetOver => isSw ? 'Umepita bajeti' : 'Over budget';
  String get setBudget => isSw ? 'Weka bajeti (KES)' : 'Set trip budget (KES)';

  String get priceCheck => isSw ? 'Angalia Bei na Matawi' : 'Price Check & Branch Compare';
  String get applyCoupon => isSw ? 'Tumia kuponi' : 'Apply coupon';
  String get sharedFamilyCart => isSw ? 'Toroli ya Pamoja ya Familia' : 'Shared Family Cart';
  String get finishShopping => isSw ? 'Maliza Ununuzi' : 'Finish shopping';

  String get showCodeToCashier => isSw
      ? 'Onyesha msimbo huu kwa keshia kaunta kukamilisha malipo yako'
      : 'Show this code to the cashier at the till to complete payment';
  String get goodbyeTitle => isSw ? 'Asante kwa kununua nasi!' : 'Thank you for shopping with us!';

  String get languageLabel => isSw ? 'Lugha (Kiingereza / Kiswahili)' : 'Language (English / Swahili)';
  String get textScaleLabel => isSw ? 'Ukubwa wa maandishi' : 'Text size';
  String get highContrastLabel => isSw ? 'Hali ya utofauti mkubwa' : 'High contrast mode';
  String get biometricUnlockLabel => isSw ? 'Fungua kwa alama ya kidole / uso' : 'Biometric unlock';
  String get downloadMyData => isSw ? 'Pakua data yangu (JSON)' : 'Download my data';
  String get deleteMyAccount => isSw ? 'Futa akaunti yangu' : 'Delete my account';
  String get signOut => isSw ? 'Toka' : 'Sign out';

  String get acceptLegalPrefix => isSw ? 'Ninakubali ' : 'I have read and accept the ';
  String get termsOfUse => isSw ? 'Masharti ya Matumizi' : 'Terms of Use';
  String get privacyNotice => isSw ? 'Ilani ya Faragha' : 'Privacy Notice';
}
