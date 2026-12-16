// Copyright (c) 2026 SmartCart Owner. All rights reserved.

export type UserRole = 'admin' | 'owner' | 'staff' | 'shopper';
export type PortalType = 'shopper' | 'staff' | 'management';

export interface StaffPermissions {
  viewStock: boolean;
  editStock: boolean;
  viewPrices: boolean;
  editPrices: boolean;
  managePromotions: boolean;
  verifyCarts: boolean;
  viewReports: boolean;
}

export type StaffPreset = 'cashier' | 'stock_clerk' | 'branch_manager' | 'custom';

export const STAFF_PRESETS: Record<Exclude<StaffPreset, 'custom'>, StaffPermissions> = {
  cashier: {
    viewStock: false,
    editStock: false,
    viewPrices: true,
    editPrices: false,
    managePromotions: false,
    verifyCarts: true,
    viewReports: false,
  },
  stock_clerk: {
    viewStock: true,
    editStock: true,
    viewPrices: true,
    editPrices: false,
    managePromotions: false,
    verifyCarts: false,
    viewReports: false,
  },
  branch_manager: {
    viewStock: true,
    editStock: true,
    viewPrices: true,
    editPrices: true,
    managePromotions: true,
    verifyCarts: true,
    viewReports: true,
  },
};

export interface WebAuthnCredentialRecord {
  credentialId: string;
  publicKeySpkiBase64: string;
  alg: number;
  counter: number;
  deviceLabel?: string;
  transports?: string[];
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface VoiceUnlockProfileRecord {
  phraseHash: string;
  phraseSalt: string;
  language: 'en' | 'sw';
  updatedAt: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  supermarketId?: string;
  branchId?: string;
  permissions?: StaffPermissions;
  status: 'active' | 'suspended';
  failedAttempts: number;
  lockedUntil?: number | null;
  mustChangePassword?: boolean;
  tempPasswordExpiresAt?: number | null;
  tempPasswordConsumed?: boolean;
  isPermanentAdmin?: boolean;
  defaultBudgetKes?: number | null;
  acceptedTermsAt?: string | null;
  acceptedTermsVersion?: string | null;
  acceptedPrivacyAt?: string | null;
  acceptedPrivacyVersion?: string | null;
  hasFingerprintUnlock?: boolean;
  hasVoiceUnlock?: boolean;
  sessionVersion?: number;
  createdAt: string;
}

export type BusinessType = 'sole_proprietor' | 'partnership' | 'limited_company' | 'other';
export type ApplicantRole = 'owner' | 'director' | 'manager';
export type LocationSource = 'device' | 'manual';
export type ApplicationDocType =
  | 'business_registration'
  | 'single_business_permit'
  | 'kra_pin_certificate';

export interface ApplicationDocumentMeta {
  id: string;
  type: ApplicationDocType;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  storedFilename?: string;
  uploadedAt: string;
}

export interface VerificationChecklist {
  businessRegistrationSeen: boolean;
  kraPinSeen: boolean;
  permitSeen: boolean;
  phoneCalled: boolean;
  emailConfirmed: boolean;
  locationChecked: boolean;
}

export interface DuplicateWarning {
  field: 'registrationNumber' | 'kraPin' | 'email' | 'phone' | 'nationalId' | 'location';
  message: string;
  matchedSupermarketId: string;
  matchedSupermarketName: string;
}

export interface Supermarket {
  id: string;
  name: string;
  code: string;
  contactEmail: string;
  contactPhone: string;
  status: 'active' | 'suspended' | 'pending' | 'needs_info' | 'rejected';
  city?: string;
  notes?: string;
  firstBranchName?: string;
  initialProductCount?: number;
  applicationDate?: string;
  logo?: string;
  currency: string;
  acceptedTermsAt?: string | null;
  acceptedTermsVersion?: string | null;
  acceptedPrivacyAt?: string | null;
  acceptedPrivacyVersion?: string | null;
  registeredBusinessName?: string;
  businessType?: BusinessType;
  registrationNumber?: string;
  registrationNumberMasked?: string | null;
  kraPin?: string;
  kraPinMasked?: string | null;
  permitNumber?: string;
  permitNumberMasked?: string | null;
  yearStarted?: number;
  branchCount?: number;
  headOfficeAddress?: string;
  ownerName?: string;
  applicantRole?: ApplicantRole;
  nationalIdLast4?: string | null;
  nationalIdMasked?: string | null;
  nationalIdHash?: string | null;
  nationalIdEncrypted?: string | null;
  streetAddress?: string;
  latitude?: number | null;
  longitude?: number | null;
  locationAccuracyM?: number | null;
  locationSource?: LocationSource | null;
  locationCapturedAt?: string | null;
  locationVerified?: boolean;
  locationFlagOutsideKenya?: boolean;
  locationFlagDuplicate?: boolean;
  applicationDocuments?: ApplicationDocumentMeta[];
  documentCount?: number;
  emailVerified?: boolean;
  emailConfirmationProviderConfigured?: boolean;
  emailConfirmTokenHash?: string | null;
  emailConfirmTokenExpiresAt?: string | null;
  emailConfirmedAt?: string | null;
  phoneVerificationStatus?: 'not_verified' | 'verified';
  phoneVerifiedAt?: string | null;
  declarationAcceptedAt?: string | null;
  verificationChecklist?: VerificationChecklist;
  needsInfoMessage?: string | null;
  rejectionReason?: string | null;
  rejectedAt?: string | null;
  overrideReason?: string | null;
  adminNotes?: string | null;
  sensitiveDataPurgedAt?: string | null;
  duplicateFlagCount?: number;
  randomCartAuditEnabled?: boolean;
  randomCartAuditPercent?: number;
  createdAt: string;
}

export interface AdminSupermarketDetail extends Supermarket {
  duplicateWarnings: DuplicateWarning[];
  branches: Branch[];
}

export interface AiUsageRecord {
  id: string;
  userId: string;
  userRole: UserRole;
  endpoint: '/api/ai/chat' | '/api/ai/maps-grounding';
  language: 'en' | 'sw';
  hasCoords: boolean;
  createdAt: number;
}

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface BranchOpeningHoursEntry {
  open: string;
  close: string;
  closed?: boolean;
}

export type BranchOpeningHours = Partial<Record<WeekdayKey, BranchOpeningHoursEntry>>;

export interface BranchHolidayClosure {
  date: string;
  label?: string;
}

export interface Branch {
  id: string;
  supermarketId: string;
  name: string;
  code: string;
  address: string;
  streetAddress?: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  locationAccuracyM?: number | null;
  locationSource?: LocationSource | null;
  locationCapturedAt?: string | null;
  locationVerified?: boolean;
  phone: string;
  isActive: boolean;
  distanceKm?: number;
  openingHours?: BranchOpeningHours;
  holidayClosures?: BranchHolidayClosure[];
  services?: string[];
  noticeEn?: string;
  noticeSw?: string;
  infoUpdatedAt?: string | null;
}

export type BarcodeFormat = 'EAN_13' | 'EAN_8' | 'UPC_A' | 'UPC_E' | 'CODE_128';

export interface Product {
  id: string;
  supermarketId: string;
  barcode: string;
  barcodeFormat: BarcodeFormat;
  name: string;
  nameSwahili?: string;
  brand?: string;
  category: string;
  basePrice: number;
  aisle: string; // e.g. "3" or "Aisle 3"
  shelf: string; // e.g. "B" or "Shelf B"
  aisleShelf: string; // e.g. "Aisle 3, Shelf B"
  lowStockThreshold: number;
  unit: string;
  imageUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BranchProduct {
  id: string;
  branchId: string;
  productId: string;
  priceOverride: number | null;
  stock: number;
  lowStockThresholdOverride: number | null;
  aisleOverride?: string | null;
  shelfOverride?: string | null;
}

export interface EnrichedProduct extends Product {
  branchPrice: number;
  effectivePrice: number;
  stock: number;
  isLowStock: boolean;
  activePromotion?: Promotion | null;
  isFavourite?: boolean;
}

export interface PriceCheckProductInfo {
  id: string;
  supermarketId: string;
  barcode: string;
  barcodeFormat: BarcodeFormat;
  name: string;
  nameSwahili?: string;
  brand?: string;
  category: string;
  basePrice: number;
  unit: string;
  aisle: string;
  shelf: string;
  aisleShelf: string;
  imageUrl?: string;
}

export interface PriceCheckBranchCompareItem {
  branchId: string;
  branchName: string;
  city: string;
  branchPrice: number;
  finalPrice: number;
  activePromotion: Promotion | null;
  isCurrentBranch: boolean;
}

export interface PriceCheckResponse {
  product: PriceCheckProductInfo;
  branchPrice: number;
  effectivePrice: number;
  finalPrice: number;
  activePromotion: Promotion | null;
  compareBranches: PriceCheckBranchCompareItem[];
}

export type PromotionType = 'percent_off' | 'fixed_price' | 'bundle';

export interface Promotion {
  id: string;
  supermarketId: string;
  branchId: string | null; // null means all branches
  name: string;
  nameSwahili?: string;
  type: PromotionType;
  discountPercent?: number; // e.g. 15 for 15% off
  fixedPrice?: number; // e.g. 150
  bundleQuantity?: number; // e.g. 3
  bundlePrice?: number; // e.g. 500
  productBarcodes: string[];
  startDate: string; // ISO
  endDate: string; // ISO
  isActive: boolean;
}

export type CouponType = 'percent_cart' | 'fixed_kes_cart' | 'bonus_points' | 'percent_product';
export type CouponStatus = 'active' | 'paused';

export interface Coupon {
  id: string;
  supermarketId: string;
  supermarketName?: string;
  branchIds: string[] | null; // null or empty means all branches of this supermarket
  code: string; // A-Z, 0-9, 4-16 chars
  titleEn: string;
  titleSw: string;
  type: CouponType;
  value: number; // % off (1-100), KES off (>0), or bonus loyalty points (>0)
  targetProductId?: string | null;
  targetBarcode?: string | null;
  minCartTotalKes: number;
  startDate: string;
  endDate: string;
  maxTotalUses: number | null;
  maxUsesPerShopper: number | null;
  status: CouponStatus;
  hiddenCodeOnly: boolean;
  usedCount: number;
  totalSavingKes: number;
  totalBonusPointsGiven: number;
  redemptionsByShopper?: Record<string, number>;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicBranchCoupon {
  id: string;
  code: string;
  titleEn: string;
  titleSw: string;
  type: CouponType;
  value: number;
  targetBarcode?: string | null;
  minCartTotalKes: number;
  endDate: string;
}

export interface SharedCartMember {
  userId: string;
  displayName: string; // First name or nickname only
  role: 'owner' | 'member';
  joinedAt: string;
}

export interface SharedCartNotice {
  id: string;
  type: 'joined' | 'left' | 'ended';
  displayName: string;
  createdAt: string;
}

export interface CartItem {
  id: string;
  productId: string;
  barcode: string;
  name: string;
  category: string;
  aisle: string;
  shelf: string;
  aisleShelf: string;
  quantity: number;
  lockedPrice: number; // locked at scan time
  originalBasePrice: number;
  discount: number;
  effectiveTotal: number;
  promoId?: string;
  promoName?: string;
  scannedAt: string;
  verifiedByCashier?: boolean;
  addedByUserId?: string;
  addedByName?: string;
}

export type CartStatus = 'active' | 'locked' | 'verified' | 'flagged' | 'completed' | 'cancelled';

export interface LoyaltySettings {
  pointsPerKesAmount: number;
  bonusPointsPerVerifiedCart: number;
  minCartValueKes: number;
  dailyCapPoints: number;
  monthlyCapPoints: number;
  maxOpenRedemptionsPerShopper: number;
  pointsExpiryEnabled: boolean;
  pointsExpiryDays: number;
  tierThresholds: {
    silver: number;
    gold: number;
  };
  tierBonuses: {
    bronze: number;
    silver: number;
    gold: number;
  };
}

export type LoyaltyLedgerEntryType =
  | 'earn'
  | 'redemption_reserve'
  | 'redemption_refund'
  | 'reversal'
  | 'adjustment'
  | 'expiry';

export interface LoyaltyLedgerEntry {
  id: string;
  userId: string;
  type: LoyaltyLedgerEntryType;
  amount: number;
  balanceAfter: number;
  reason: string;
  cartId?: string | null;
  cartShortCode?: string | null;
  redemptionId?: string | null;
  supermarketId?: string | null;
  supermarketName?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  amountSpent?: number | null;
  createdByUserId?: string | null;
  createdAt: string;
}

export interface LoyaltyTransaction {
  id: string;
  ownerKey: string;
  userId?: string | null;
  supermarketId: string;
  supermarketName: string;
  branchId: string;
  branchName: string;
  cartId: string;
  cartShortCode: string;
  amountSpent: number;
  pointsEarned: number;
  createdAt: string;
}

export interface LoyaltyPointsSummary {
  totalPoints: number;
  storedBalance: number;
  ledgerBalance: number;
  lifetimePoints: number;
  earnedToday: number;
  earnedThisMonth: number;
  tier: 'Bronze' | 'Silver' | 'Gold';
  nextTier: 'Silver' | 'Gold' | null;
  pointsToNextTier: number;
  tierBonusPerCart: number;
  earnRateKes: number;
  bonusPointsPerVerifiedCart: number;
  minCartValueKes: number;
  dailyCapPoints: number;
  monthlyCapPoints: number;
  maxOpenRedemptionsPerShopper: number;
  isFrozen?: boolean;
  bySupermarket: Array<{
    supermarketId: string;
    supermarketName: string;
    points: number;
    completedCheckouts: number;
  }>;
  history: LoyaltyTransaction[];
  ledger: LoyaltyLedgerEntry[];
}

export type RewardStatus = 'active' | 'hidden';

export interface RewardItem {
  id: string;
  name: string;
  nameSw?: string;
  description: string;
  descriptionSw?: string;
  imageUrl: string;
  pointsCost: number;
  unitCostKes: number;
  colors: string[];
  sizes: string[];
  stockBySize: Record<string, number>;
  status: RewardStatus;
  createdAt: string;
  updatedAt: string;
}

export type RedemptionStatus =
  | 'requested'
  | 'approved'
  | 'ready'
  | 'dispatched'
  | 'completed'
  | 'cancelled';

export type FulfillmentMethod = 'collection' | 'delivery';

export interface RewardRedemptionOrder {
  id: string;
  referenceCode: string;
  shopperId: string;
  shopperName: string;
  shopperEmail: string;
  rewardId: string;
  rewardName: string;
  rewardImageUrl: string;
  pointsCost: number;
  unitCostKes: number;
  size: string;
  color: string;
  fulfillmentMethod: FulfillmentMethod;
  branchId?: string | null;
  branchName?: string | null;
  supermarketName?: string | null;
  contactPhone: string;
  deliveryAddress?: string | null;
  status: RedemptionStatus;
  rejectionReason?: string | null;
  stockDecreased?: boolean;
  pointsRefunded?: boolean;
  notificationMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export type BudgetAlertLevel = 'none' | 'normal' | 'near' | 'over';

export interface CartBudgetSummary {
  limit: number | null;
  spent: number;
  remaining: number | null;
  overBy: number;
  percent: number | null;
  level: BudgetAlertLevel;
}

export interface Cart {
  id: string;
  shortCode: string; // e.g. "SC-8429"
  shopperId: string;
  shopperName: string;
  shopperPhone: string;
  supermarketId: string;
  branchId: string;
  status: CartStatus;
  items: CartItem[];
  subtotal: number;
  promoDiscountTotal?: number;
  totalDiscount: number;
  finalTotal: number;
  appliedCouponCode?: string | null;
  couponId?: string | null;
  couponTitleEn?: string | null;
  couponTitleSw?: string | null;
  couponType?: CouponType | null;
  couponDiscountKes?: number;
  couponBonusPoints?: number;
  couponRedemptionApplied?: boolean;
  couponRedemptionReversed?: boolean;
  budgetLimit?: number | null;
  budgetSummary?: CartBudgetSummary;
  loyaltyPointsEarned?: number;
  loyaltyEvaluated?: boolean;
  isOfflineCreated?: boolean;
  syncedAt?: string;
  appliedSyncBatchIds?: string[];
  verifiedByStaffId?: string;
  verifiedAt?: string;
  finishedAt?: string;
  mismatchNotes?: string;
  sharedInviteCode?: string | null;
  sharedInviteExpiresAt?: string | null;
  sharedInviteRevokedAt?: string | null;
  sharedMembers?: SharedCartMember[];
  sharedNotices?: SharedCartNotice[];
  sharedEndedAt?: string | null;
  isSharedCart?: boolean;
  isCartOwner?: boolean;
  auditDrawCompleted?: boolean;
  auditSelected?: boolean;
  auditResult?: 'matches' | 'missing' | 'extra' | null;
  auditMissingCount?: number | null;
  auditExtraCount?: number | null;
  auditNote?: string | null;
  auditRecordedAt?: string | null;
  auditRecordedByStaffId?: string | null;
  auditRecordedByStaffName?: string | null;
  loyaltyHoldStatus?: 'none' | 'held' | 'released' | null;
  loyaltyHeldPoints?: number | null;
  loyaltyReleasedAt?: string | null;
  loyaltyReleasedByUserId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoodbyeSummaryData {
  cartId: string;
  shortCode: string;
  status: CartStatus;
  itemCount: number;
  lineItemCount: number;
  subtotal: number;
  promoDiscountTotal?: number;
  totalDiscount: number;
  finalTotal: number;
  appliedCouponCode?: string | null;
  couponDiscountKes?: number;
  couponBonusPoints?: number;
  branchId?: string;
  branchName?: string;
  supermarketName?: string;
  loyaltyEarnedOnCart: number | null;
  loyaltyBalance: number | null;
  loyaltyHoldStatus?: 'none' | 'held' | 'released' | null;
  items?: Array<{
    id: string;
    name: string;
    quantity: number;
    lockedPrice: number;
    effectiveTotal: number;
  }>;
  finishedAt?: string;
  pendingOfflineFinish?: boolean;
  signedOutAfterShopping?: boolean;
  source?: 'finish_button' | 'sign_out';
  isSharedCart?: boolean;
  memberItemBreakdown?: Array<{ userId: string; name: string; itemCount: number }>;
}

export interface TransactionReceipt extends Cart {
  supermarketName: string;
  branchName: string;
  branchAddress?: string;
  branchCity?: string;
  verifiedByName?: string;
  itemCount: number;
  noPaymentInApp?: boolean;
}

export interface CartReceiptData {
  cartId: string;
  shortCode: string;
  status: CartStatus;
  storeName: string;
  branchName: string;
  branchAddress?: string;
  branchCity?: string;
  dateIso: string;
  items: Array<{
    name: string;
    quantity: number;
    unitPriceKes: number;
    lineTotalKes: number;
  }>;
  subtotalKes: number;
  promoDiscountKes: number;
  couponCode?: string | null;
  couponDiscountKes: number;
  finalTotalKes: number;
  loyaltyPointsEarned: number;
  loyaltyHoldStatus?: 'none' | 'held' | 'released' | null;
  noPaymentInApp: true;
  receiptDisclaimer: string;
}

export interface OwnerCartAuditReport {
  settings: {
    randomCartAuditEnabled: boolean;
    randomCartAuditPercent: number;
  };
  kpis: {
    cartsAudited: number;
    matchesCount: number;
    missingCount: number;
    extraCount: number;
    mismatchCount: number;
    matchRatePct: number;
    heldLoyaltyCount: number;
  };
  perBranch: Array<{
    branchId: string;
    branchName: string;
    auditedCount: number;
    matchCount: number;
    missingCount: number;
    extraCount: number;
    mismatchCount: number;
    matchRatePct: number;
  }>;
  perCashier: Array<{
    staffId: string;
    cashierName: string;
    branchId: string;
    branchName: string;
    auditedCount: number;
    matchCount: number;
    missingCount: number;
    extraCount: number;
    mismatchCount: number;
  }>;
  trendOverTime: Array<{
    date: string;
    auditedCount: number;
    matchCount: number;
    mismatchCount: number;
  }>;
  recentAudits: Array<{
    cartId: string;
    shortCode: string;
    branchId: string;
    branchName: string;
    status: CartStatus;
    auditResult: 'matches' | 'missing' | 'extra';
    missingCount: number | null;
    extraCount: number | null;
    note: string;
    auditedAt: string;
    cashierName: string;
    loyaltyHoldStatus: 'none' | 'held' | 'released';
    loyaltyHeldPoints: number;
  }>;
}

export interface AdminCartAuditSummary {
  totalAuditedCarts: number;
  totalMatches: number;
  totalMissingMismatches: number;
  totalExtraMismatches: number;
  totalMismatches: number;
  matchRatePct: number;
  heldLoyaltyCount: number;
  enabledSupermarketsCount: number;
}

export interface AuditLog {
  id: string;
  supermarketId?: string | null;
  branchId?: string | null;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  entityType:
    | 'product'
    | 'price'
    | 'stock'
    | 'staff'
    | 'supermarket'
    | 'branch'
    | 'promotion'
    | 'coupon'
    | 'issue'
    | 'cart'
    | 'user'
    | 'loyalty'
    | 'reward'
    | 'redemption';
  entityId: string;
  details: string;
  timestamp: string;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  targetSupermarketId: string | null; // null for all
  priority: 'normal' | 'urgent';
  expiryDate?: string | null;
  readByUserIds?: string[];
  createdAt: string;
  authorName: string;
}

export type SupportCategory =
  | 'password_reset'
  | 'scanner'
  | 'pricing'
  | 'stock'
  | 'cashier'
  | 'app_issue'
  | 'feedback'
  | 'other';

export type SupportTicketStatus =
  | 'open'
  | 'verified'
  | 'completed'
  | 'rejected'
  | 'in_progress'
  | 'resolved';

export interface PasswordResetRequestDetails {
  requestedIdentifier: string;
  requestedFullName: string;
  note?: string;
  portalRequested: PortalType;
  matchedAccount: boolean;
  matchedUserId?: string | null;
  matchedRole?: Exclude<UserRole, 'admin'> | null;
  matchedSupermarketId?: string | null;
  matchedSupermarketName?: string | null;
  maskedEmail?: string | null;
  maskedPhone?: string | null;
  identityHintPointsBalance?: number | null;
  identityHintLastPurchase?: string | null;
  identityChecked?: {
    phoneConfirmed: boolean;
    lastPurchaseOrPointsConfirmed: boolean;
    verifiedByUserId?: string;
    verifiedByName?: string;
    verifiedAt?: string;
  } | null;
  tempPasswordExpiresAt?: number | null;
  rejectionReason?: string | null;
  resolvedByUserId?: string | null;
  resolvedByName?: string | null;
  resolvedAt?: string | null;
}

export type FeedbackCategory = 'bug' | 'idea' | 'praise' | 'other';

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userPhone: string;
  userRole?: UserRole;
  supermarketId?: string | null;
  category: SupportCategory;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  reply?: string;
  rating?: number;
  feedbackCategory?: FeedbackCategory;
  isRead?: boolean;
  readAt?: string | null;
  passwordResetDetails?: PasswordResetRequestDetails;
  createdAt: string;
  updatedAt: string;
}

export interface ShoppingListItem {
  id: string;
  barcode?: string;
  productName: string;
  category?: string;
  quantity: number;
  completed: boolean;
  aisle?: string;
  shelf?: string;
  estimatedPrice?: number;
  note?: string;
}

export interface ShoppingList {
  id: string;
  userId: string;
  userName?: string;
  ownerName?: string;
  collaboratorIds?: string[];
  branchId?: string;
  sourceType?: 'blank' | 'previous_purchase' | 'product_history' | 'past_cart';
  sourceCartId?: string;
  title: string;
  shareCode: string;
  canEdit: boolean;
  items: ShoppingListItem[];
  createdAt: string;
  updatedAt?: string;
}

export interface ProductHistoryEntry {
  barcode: string;
  productId: string;
  name: string;
  category: string;
  aisle: string;
  shelf: string;
  lastPurchasedAt: string;
  purchaseCount: number;
  totalQuantityPurchased: number;
  lastPrice: number;
  currentBranchPrice: number;
}

export type AnalyticsRange = 'today' | '7d' | '30d' | '90d' | 'year';

export interface ScanTelemetryEvent {
  createdAt: string;
  branchId: string;
  supermarketId: string;
  success: boolean;
}

export interface SecurityTelemetryEvent {
  createdAt: string;
  type: 'login_failure' | 'lockout';
  portal: PortalType | 'admin';
}

export interface AnalyticsKpiMetric {
  value: number;
  previous: number;
  changePct: number | null;
  sparkline: number[];
}

export interface AdminAnalyticsPayload {
  meta: {
    range: AnalyticsRange;
    supermarketId: string | null;
    branchId: string | null;
    startIso: string;
    endIso: string;
  };
  filterOptions: {
    supermarkets: Array<{
      id: string;
      name: string;
      status: Supermarket['status'];
    }>;
    branches: Array<{
      id: string;
      supermarketId: string;
      name: string;
      isActive: boolean;
    }>;
  };
  kpis: {
    activeShoppers: AnalyticsKpiMetric;
    newSignups: AnalyticsKpiMetric;
    cartsStarted: AnalyticsKpiMetric;
    cartsFinished: AnalyticsKpiMetric;
    itemsScanned: AnalyticsKpiMetric;
    averageCartValueKes: AnalyticsKpiMetric;
    loyaltyPointsIssued: AnalyticsKpiMetric;
    loyaltyPointsRedeemed: AnalyticsKpiMetric;
    scanSuccessRatePct: AnalyticsKpiMetric & {
      successes: number;
      failures: number;
    };
    securityEventsCount: AnalyticsKpiMetric & {
      failures: number;
      lockouts: number;
    };
  };
  organizationCounts: {
    supermarkets: {
      total: number;
      active: number;
      pending: number;
      suspended: number;
      rejected: number;
    };
    branches: {
      total: number;
      active: number;
      inactive: number;
    };
  };
  supermarketStatusSeries: Array<{
    status: 'active' | 'pending' | 'suspended';
    label: string;
    count: number;
  }>;
  cartCompletionSeries: Array<{
    key: 'finished' | 'in_progress';
    label: string;
    count: number;
  }>;
  activityOverTime: Array<{
    bucketKey: string;
    label: string;
    signups: number;
    cartsStarted: number;
    cartsFinished: number;
    itemsScanned: number;
    avgCartValueKes: number;
  }>;
  topSupermarketsByCarts: Array<{
    supermarketName: string;
    cartsStarted: number;
    cartsFinished: number;
    itemsScanned: number;
    avgCartValueKes: number;
    totalCartValueKes: number;
  }>;
  busiestHours: Array<{
    hour: number;
    label: string;
    cartsCount: number;
  }>;
  busiestDays: Array<{
    dayIndex: number;
    dayName: string;
    shortDay: string;
    cartsCount: number;
  }>;
  activityHeatmap: Array<{
    dayIndex: number;
    dayName: string;
    shortDay: string;
    hours: Array<{
      hour: number;
      count: number;
    }>;
  }>;
  mostScannedProducts: Array<{
    productName: string;
    unitsScanned: number;
    cartAppearances: number;
  }>;
  scanOutcomes: {
    successes: number;
    failures: number;
    overTime: Array<{
      bucketKey: string;
      label: string;
      successes: number;
      failures: number;
    }>;
  };
  loyaltyOverTime: Array<{
    bucketKey: string;
    label: string;
    issued: number;
    redeemed: number;
  }>;
  rewardsRedeemedByItem: Array<{
    rewardName: string;
    redemptionsCount: number;
    pointsRedeemed: number;
  }>;
  supportSummary: {
    passwordResetRequests: {
      total: number;
      open: number;
      closed: number;
    };
    supportTickets: {
      total: number;
      open: number;
      closed: number;
    };
  };
  securitySummary: {
    totalFailures: number;
    totalLockouts: number;
    currentlyLockedAccounts: number;
    byPortal: Array<{
      portal: string;
      failures: number;
      lockouts: number;
    }>;
    perDay: Array<{
      date: string;
      label: string;
      failures: number;
      lockouts: number;
    }>;
  };
}

export interface OwnerAnalyticsBranchMetric {
  branchId: string;
  branchName: string;
  isActive: boolean;
  cartsStarted: number;
  cartsFinished: number;
  itemsScanned: number;
  avgCartValueKes: number;
  totalCartValueKes: number;
}

export interface OwnerAnalyticsPayload {
  meta: {
    range: AnalyticsRange;
    supermarketId: string;
    supermarketName: string;
    branchId: string | null;
    startIso: string;
    endIso: string;
  };
  filterOptions: {
    branches: Array<{
      id: string;
      name: string;
      isActive: boolean;
    }>;
  };
  kpis: {
    cartsStarted: AnalyticsKpiMetric;
    cartsFinished: AnalyticsKpiMetric;
    itemsScanned: AnalyticsKpiMetric;
    averageCartValueKes: AnalyticsKpiMetric;
    loyaltyPointsIssued: AnalyticsKpiMetric;
    loyaltyPointsRedeemed: AnalyticsKpiMetric;
    scanSuccessRatePct: AnalyticsKpiMetric & {
      successes: number;
      failures: number;
    };
  };
  cartCompletionSeries: Array<{
    key: 'finished' | 'in_progress';
    label: string;
    count: number;
  }>;
  activityOverTime: Array<{
    bucketKey: string;
    label: string;
    cartsStarted: number;
    cartsFinished: number;
    itemsScanned: number;
    avgCartValueKes: number;
  }>;
  branchComparison: OwnerAnalyticsBranchMetric[];
  busiestHours: Array<{
    hour: number;
    label: string;
    cartsCount: number;
  }>;
  busiestDays: Array<{
    dayIndex: number;
    dayName: string;
    shortDay: string;
    cartsCount: number;
  }>;
  activityHeatmap: Array<{
    dayIndex: number;
    dayName: string;
    shortDay: string;
    hours: Array<{
      hour: number;
      count: number;
    }>;
  }>;
  mostScannedProducts: Array<{
    productName: string;
    unitsScanned: number;
    cartAppearances: number;
  }>;
  scanOutcomes: {
    successes: number;
    failures: number;
    overTime: Array<{
      bucketKey: string;
      label: string;
      successes: number;
      failures: number;
    }>;
  };
  loyaltyOverTime: Array<{
    bucketKey: string;
    label: string;
    issued: number;
    redeemed: number;
  }>;
}

export interface RecentScanItem {
  barcode: string;
  name: string;
  price: number;
  category?: string;
  aisle?: string;
  scannedAt: string;
}

export interface ShopperSearchProduct {
  id: string;
  supermarketId?: string;
  barcode: string;
  barcodeFormat?: BarcodeFormat;
  name: string;
  nameSwahili?: string;
  brand?: string;
  category: string;
  aisle: string;
  shelf: string;
  aisleShelf: string;
  unit: string;
  branchPrice?: number;
  effectivePrice: number;
  finalPrice: number;
  promoSaving?: number;
  activePromotion: Promotion | null;
  imageUrl?: string;
}

export interface BuyAgainItemStatus {
  barcode: string;
  name?: string;
  productName?: string;
  quantity: number;
  available: boolean;
  status: 'available' | 'not available';
  currentPrice?: number;
  finalPrice?: number;
  aisle?: string;
  shelf?: string;
  category?: string;
}

export interface BuyAgainResponse {
  success: boolean;
  sourceCartId?: string;
  branchId: string;
  branchName?: string;
  availableItems: BuyAgainItemStatus[];
  unavailableItems: BuyAgainItemStatus[];
  shoppingList?: ShoppingList | null;
  createdList?: ShoppingList | null;
}

export type ProductIssueType =
  | 'unmatched_scan'
  | 'missing_barcode_report'
  | 'zero_price'
  | 'price_change'
  | 'cashier_flag'
  | 'low_stock';

export interface ProductIssueNote {
  text: string;
  reportedAt: string;
}

export interface ProductIssueRecord {
  id: string;
  supermarketId: string;
  branchId: string;
  branchName?: string;
  barcode: string;
  productId?: string | null;
  productName?: string;
  issueType: ProductIssueType;
  detail: string;
  details?: string;
  notes?: ProductIssueNote[];
  occurrenceCount: number;
  firstSeenAt?: string;
  lastSeenAt: string;
  dismissedAt?: string | null;
  dismissedByUserId?: string | null;
  resolvedAt?: string | null;
  resolvedByUserId?: string | null;
  resolutionStatus?: 'resolved' | 'dismissed' | 'already_added';
}

export interface ProductIssueAlert {
  id: string;
  supermarketId: string;
  branchId: string;
  branchName: string;
  barcode: string;
  productId?: string | null;
  productName?: string;
  issueType: ProductIssueType;
  detail: string;
  notes?: ProductIssueNote[];
  occurrenceCount: number;
  lastSeenAt: string;
  currentPrice?: number | null;
  currentStock?: number | null;
  resolutionStatus?: 'resolved' | 'dismissed' | 'already_added';
}

export interface CsvImportPreviewRow {
  row: number;
  barcode: string;
  barcodeFormat: BarcodeFormat;
  name: string;
  brand?: string;
  category: string;
  basePrice: number;
  aisle: string;
  shelf: string;
  branchPrice: number | null;
  stock: number;
  threshold: number;
}

export interface CsvImportPreviewError {
  row: number;
  barcode?: string;
  field?: string;
  message: string;
}

export interface CsvImportPreviewResponse {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  validRows: CsvImportPreviewRow[];
  invalidRows: CsvImportPreviewError[];
  errorReportCsv: string;
}

export interface BackupMetadata {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  reason?: string;
}

export interface SystemHealthReport {
  uptimeSeconds: number;
  appVersion: string;
  nodeVersion: string;
  dbSizeBytes: number;
  freeDiskBytes: number | null;
  isDbWritable: boolean;
  inMemoryOnly?: boolean;
  isPersistentStorageLikely: boolean;
  isPersistentDiskPath?: boolean;
  isProductionMode?: boolean;
  storageStatusLabel?: string;
  storageWarning: string | null;
  lastBackupAt: string | null;
  lastBackupStatus: 'ok' | 'success' | 'failed' | 'disabled' | 'never';
  backupsEnabled?: boolean;
  lastBackupMessage: string | null;
  backupCount: number;
  backupKeepCount: number;
  backupIntervalHours: number;
  errorsLast24h: number;
  emailUsageToday: number;
  emailDailyCap: number;
  aiUsageToday: number;
  aiDailyCap: number;
  activeSessionsCount: number;
}

export interface FeedbackSubmitPayload {
  rating: number;
  category: FeedbackCategory;
  note: string;
}

export interface PushTokenRecord {
  id: string;
  userId: string;
  deviceId: string;
  platform: 'android' | 'ios';
  token: string;
  createdAt: string;
  updatedAt: string;
  revokedAt?: string | null;
}

export interface MobileAppConfig {
  minSupportedAppVersion: string;
  currentAppVersion: string;
  maintenanceMessage: string;
  supportedLanguages: ('en' | 'sw')[];
  privacyVersion: string;
  termsVersion: string;
  noPaymentInApp: boolean;
}


