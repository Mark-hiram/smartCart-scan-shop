// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { ManualBarcodeModal } from '../components/ManualBarcodeModal';
import { PriceCheckModal } from '../components/PriceCheckModal';
import { CartCodeModal } from '../components/CartCodeModal';
import { BudgetAlert } from '../components/BudgetAlert';
import { LoyaltyPointsModal } from '../components/LoyaltyPointsModal';
import { BatteryStatus } from '../components/BatteryStatus';
import { ShopperTab, BottomNav } from '../components/BottomNav';
import { VoiceCartControl, VoiceCommandExecutionResult } from '../components/VoiceCartControl';
import { CartSummaryCardModal } from '../components/CartSummaryCardModal';
import { EmptyCartIllustration, EmptySearchIllustration } from '../components/Illustrations';
import { PortalBackgroundImage } from '../components/PortalBackgroundImage';
import { ShopperRewardsView } from '../components/ShopperRewardsView';
import { RecentScans, PendingOfflineScanSummary } from '../components/RecentScans';
import { ShopperAccountModal } from '../components/ShopperAccountModal';
import { StoreInfoModal } from '../components/StoreInfoModal';
import { ParsedVoiceCommand } from '../utils/voiceCommands';
import { triggerPriceCheckHaptic, triggerScanSuccessHaptic } from '../utils/haptics';
import {
  OfflineQueueOperation,
  enqueueOfflineOperation,
  enqueueBarcodeScan,
  getOfflineQueue,
  clearOfflineQueueForBranch,
  saveOfflineCartSnapshot,
  loadOfflineCartSnapshot,
  saveOfflineBranchProducts,
  loadOfflineBranchProductsWithMeta,
  saveOfflineShoppingLists,
  loadOfflineShoppingLists,
  saveOfflineFinishedReceipts,
  loadOfflineFinishedReceipts,
  upsertOfflineFinishedReceipt,
  isNetworkOfflineError,
  isRetryableHttpStatus,
  fetchWithTimeout,
  syncOfflineQueue,
  registerOfflineAutoSync,
  generateSyncBatchId,
} from '../utils/offlineQueue';
import {
  computeBudgetSummary,
  doesProductMatchListItem,
  formatAisleDisplayLabel,
  groupAndOrderShoppingListItems,
} from '../utils/shoppingHelpers';
import {
  buildShoppingListShareText,
  buildCartShareText,
  buildWhatsAppShareUrl,
  shareTextViaWebShare,
} from '../utils/shareUtils';
import {
  downloadReceiptPdfFile,
  receiptFromTransactionReceipt,
} from '../utils/receiptPdf';
import QRCode from 'qrcode';
import {
  EnrichedProduct,
  Cart,
  TransactionReceipt,
  CartItem,
  Product,
  Promotion,
  PublicBranchCoupon,
  ShoppingList,
  ShoppingListItem,
  LoyaltyPointsSummary,
  ProductHistoryEntry,
  GoodbyeSummaryData,
  PriceCheckProductInfo,
  PriceCheckBranchCompareItem,
  BudgetAlertLevel,
  RecentScanItem,
  ShopperSearchProduct,
  BuyAgainResponse,
  CartReceiptData,
} from '../types';
import {
  ShoppingBag,
  Trash2,
  Plus,
  Minus,
  AlertTriangle,
  QrCode,
  Tag,
  Ticket,
  CheckCircle,
  Clock,
  ListChecks,
  Share2,
  Sparkles,
  Store,
  WifiOff,
  Heart,
  RotateCcw,
  ArrowUpDown,
  Copy,
  ExternalLink,
  MapPin,
  Check,
  RefreshCw,
  Users,
  UserPlus,
  LogOut,
  History,
  Lock,
  Unlock,
  X,
  ReceiptText,
  Search,
  ChevronDown,
  ChevronUp,
  UserCheck,
  Award,
  ArrowLeft,
  ShieldAlert,
  FileDown,
} from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface ShopperViewProps {
  onOpenStoreModal: () => void;
  onRequestSignIn?: () => void;
  onOpenPrivacy?: () => void;
  onOpenTerms?: () => void;
  initialTab?: ShopperTab;
  requestedTabNonce?: { tab: ShopperTab; nonce: number } | null;
  newCartNonce?: number;
  onShowGoodbye?: (summary: GoodbyeSummaryData) => void;
  onOfflineFinishSynced?: (summary: GoodbyeSummaryData) => void;
  onShopperActivityChange?: (info: { cart: Cart | null; lastClosedCartId: string | null }) => void;
  onOpenUnlockModal?: () => void;
}

export const ShopperView: React.FC<ShopperViewProps> = ({
  onOpenStoreModal,
  onRequestSignIn,
  onOpenPrivacy,
  onOpenTerms,
  initialTab = 'scan',
  requestedTabNonce,
  newCartNonce = 0,
  onShowGoodbye,
  onOfflineFinishSynced,
  onShopperActivityChange,
  onOpenUnlockModal,
}) => {
  const { branch, supermarket, user, token, setBranch } = useAuth();
  const { t, language } = useTranslation();

  const [activeTab, setActiveTab] = useState<ShopperTab>(initialTab);
  const [products, setProducts] = useState<EnrichedProduct[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [favourites, setFavourites] = useState<string[]>([]);

  // Modals & Sheets
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [isPriceCheckModalOpen, setIsPriceCheckModalOpen] = useState(false);
  const [isCartCodeModalOpen, setIsCartCodeModalOpen] = useState(false);
  const [summaryCardCart, setSummaryCardCart] = useState<Cart | null>(null);
  const [isLoyaltyModalOpen, setIsLoyaltyModalOpen] = useState(false);
  const [loyaltySummary, setLoyaltySummary] = useState<LoyaltyPointsSummary | null>(null);
  const [showFinishConfirmModal, setShowFinishConfirmModal] = useState(false);
  const [isFinishingCart, setIsFinishingCart] = useState(false);
  const [lastClosedCartId, setLastClosedCartId] = useState<string | null>(null);
  const [priceCheckData, setPriceCheckData] = useState<{
    product: PriceCheckProductInfo;
    branchPrice: number;
    finalPrice: number;
    promotion: Promotion | null;
    compareBranches: PriceCheckBranchCompareItem[];
  } | null>(null);
  const [recentScans, setRecentScans] = useState<RecentScanItem[]>([]);
  const [isAccountPrivacyOpen, setIsAccountPrivacyOpen] = useState(false);
  const [isStoreInfoModalOpen, setIsStoreInfoModalOpen] = useState(false);

  // Budget limit & default budget state
  const [budgetInput, setBudgetInput] = useState<string>('');
  const [defaultBudgetKes, setDefaultBudgetKes] = useState<number | null>(null);
  const [budgetToastWarning, setBudgetToastWarning] = useState<{
    level: 'near' | 'over';
    title: string;
    detail: string;
  } | null>(null);
  const prevBudgetKeyRef = useRef<string | null>(null);
  const warnedBudgetLevelsRef = useRef<{ near: boolean; over: boolean }>({ near: false, over: false });

  // Shopper history, receipts & lists
  const [history, setHistory] = useState<Cart[]>([]);
  const [receipts, setReceipts] = useState<TransactionReceipt[]>([]);
  const [isLoadingReceipts, setIsLoadingReceipts] = useState(false);
  const [usingOfflineReceiptsCache, setUsingOfflineReceiptsCache] = useState(false);
  const [receiptIncludeCartCodeMap, setReceiptIncludeCartCodeMap] = useState<Record<string, boolean>>({});
  const [whatsAppListFallbackHref, setWhatsAppListFallbackHref] = useState<string | null>(null);
  const [whatsAppReceiptFallbackMap, setWhatsAppReceiptFallbackMap] = useState<Record<string, string>>({});
  const [downloadingReceiptId, setDownloadingReceiptId] = useState<string | null>(null);
  const [receiptPdfMessageMap, setReceiptPdfMessageMap] = useState<Record<string, string>>({});
  const [receiptSearch, setReceiptSearch] = useState('');
  const [expandedReceiptIds, setExpandedReceiptIds] = useState<Record<string, boolean>>({});
  const [productHistory, setProductHistory] = useState<ProductHistoryEntry[]>([]);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [selectedList, setSelectedList] = useState<ShoppingList | null>(null);
  const [newListTitle, setNewListTitle] = useState('');
  const [newListCanEdit, setNewListCanEdit] = useState(true);
  const [showCreateListModal, setShowCreateListModal] = useState(false);
  const [createListMode, setCreateListMode] = useState<'previous_purchase' | 'product_history' | 'blank'>('previous_purchase');
  const [selectedSourceCartId, setSelectedSourceCartId] = useState('');
  const [selectedHistoryBarcodes, setSelectedHistoryBarcodes] = useState<string[]>([]);
  const [historySearchFilter, setHistorySearchFilter] = useState('');
  const [quickHistorySelection, setQuickHistorySelection] = useState<string[]>([]);
  const [isCreatingList, setIsCreatingList] = useState(false);
  const [showImportHistoryModal, setShowImportHistoryModal] = useState(false);
  const [importHistoryBarcodes, setImportHistoryBarcodes] = useState<string[]>([]);
  const [joinShareCode, setJoinShareCode] = useState('');
  const [confirmDeleteListId, setConfirmDeleteListId] = useState<string | null>(null);
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [searchItemForList, setSearchItemForList] = useState('');
  const [listSortByAisle, setListSortByAisle] = useState(true);
  const [autoTickNotice, setAutoTickNotice] = useState<string | null>(null);
  const [reAddSuccessMsg, setReAddSuccessMsg] = useState<string | null>(null);
  const [copyShareSuccess, setCopyShareSuccess] = useState<string | null>(null);
  const [buyAgainUnavailable, setBuyAgainUnavailable] = useState<string[]>([]);
  const [isBuyingAgainId, setIsBuyingAgainId] = useState<string | null>(null);

  // Debounced Product Search by Name
  const [nameSearchQuery, setNameSearchQuery] = useState('');
  const [nameSearchResults, setNameSearchResults] = useState<ShopperSearchProduct[]>([]);
  const [isSearchingByName, setIsSearchingByName] = useState(false);
  const [nameSearchError, setNameSearchError] = useState<string | null>(null);

  // Lists Subtab: 'lists' | 'favourites'
  const [listsSubTab, setListsSubTab] = useState<'lists' | 'favourites'>('lists');

  // Offline detection & IndexedDB state queue sync
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [isSyncingCart, setIsSyncingCart] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [scanErrorNotice, setScanErrorNotice] = useState<string | null>(null);
  const [queuedOps, setQueuedOps] = useState<OfflineQueueOperation[]>([]);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'queued' | 'syncing' | 'synced' | 'error'>('idle');
  const [syncProgress, setSyncProgress] = useState<{ completed: number; total: number } | null>(null);
  const cartRef = useRef<Cart | null>(null);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const legacySyncBatchRef = useRef<{ key: string; batchId: string } | null>(null);

  // Missing-barcode report state
  const [missingReportBarcode, setMissingReportBarcode] = useState<string | null>(null);
  const [missingReportNote, setMissingReportNote] = useState('');
  const [missingReportSubmitting, setMissingReportSubmitting] = useState(false);
  const [missingReportSentMsg, setMissingReportSentMsg] = useState<string | null>(null);
  const [missingReportError, setMissingReportError] = useState<string | null>(null);

  // Coupons & promo codes state
  const [branchCoupons, setBranchCoupons] = useState<PublicBranchCoupon[]>([]);
  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [isCouponScannerOpen, setIsCouponScannerOpen] = useState(false);

  // Shared Family Cart state
  const [showSharedCartModal, setShowSharedCartModal] = useState(false);
  const [sharedInviteInput, setSharedInviteInput] = useState('');
  const [sharedCartQrDataUrl, setSharedCartQrDataUrl] = useState<string | null>(null);
  const [sharedCartError, setSharedCartError] = useState<string | null>(null);
  const [sharedCartBusy, setSharedCartBusy] = useState(false);
  const [copyInviteFeedback, setCopyInviteFeedback] = useState<string | null>(null);
  const [pendingUrlInviteCode, setPendingUrlInviteCode] = useState<string | null>(null);
  const [confirmClearCart, setConfirmClearCart] = useState(false);
  const [confirmEndSharing, setConfirmEndSharing] = useState(false);

  useBodyScrollLock(
    showCreateListModal ||
      (showImportHistoryModal && Boolean(selectedList)) ||
      showFinishConfirmModal ||
      isAccountPrivacyOpen ||
      showSharedCartModal ||
      isCouponScannerOpen
  );

  useEffect(() => {
    cartRef.current = cart;
    onShopperActivityChange?.({ cart, lastClosedCartId });
  }, [cart, lastClosedCartId]);

  useEffect(() => {
    setWhatsAppListFallbackHref(null);
  }, [selectedList?.id]);

  const showScanError = (msg: string) => {
    setScanErrorNotice(msg);
    setTimeout(() => setScanErrorNotice(null), 4000);
  };

  // Fetch branch products catalogue (with IndexedDB caching + version/updated_at check)
  const loadBranchProducts = async () => {
    if (!branch) return;
    const cached = await loadOfflineBranchProductsWithMeta(branch.id);
    if (cached && cached.products.length > 0) {
      setProducts((prev) => (prev.length === 0 ? cached.products : prev));
    }
    if (!navigator.onLine) return;

    try {
      const res = await fetch(`/api/shopper/branch-products/${branch.id}`);
      if (res.ok) {
        const data = await res.json();
        const nextProducts: EnrichedProduct[] = data.products || [];
        setProducts(nextProducts);
        const unchanged =
          cached &&
          data.catalogVersion &&
          cached.catalogVersion === data.catalogVersion &&
          cached.products.length === nextProducts.length;
        if (!unchanged) {
          await saveOfflineBranchProducts(branch.id, nextProducts, {
            catalogVersion: data.catalogVersion,
            catalogUpdatedAt: data.catalogUpdatedAt,
          });
        }
      } else if (cached?.products) {
        setProducts(cached.products);
      }
    } catch {
      if (cached?.products) setProducts(cached.products);
    }
  };

  // Helper to ensure guest carts and lists are uniquely keyed by random ID in localStorage, sent via x-guest-id
  const getGuestId = (): string => {
    try {
      let gid = localStorage.getItem('smartcart_guest_id');
      if (!gid) {
        gid = 'g_' + Math.random().toString(36).substring(2, 10) + Date.now().toString(36);
        localStorage.setItem('smartcart_guest_id', gid);
      }
      return gid;
    } catch {
      return 'g_temp_' + Date.now().toString(36);
    }
  };

  const currentCallerId = user?.id || `guest_${getGuestId()}`;

  const recentScansStorageKey = branch
    ? `smartcart_recent_scans_${branch.id}_${currentCallerId}`
    : null;

  useEffect(() => {
    if (!recentScansStorageKey) {
      setRecentScans([]);
      return;
    }
    try {
      const saved = localStorage.getItem(recentScansStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setRecentScans(parsed.slice(0, 5));
          return;
        }
      }
    } catch {}
    setRecentScans([]);
  }, [recentScansStorageKey]);

  const recordRecentScan = useCallback(
    (barcode: string, name: string, price: number) => {
      if (!barcode || !name || !Number.isFinite(price)) return;
      setRecentScans((prev) => {
        const next: RecentScanItem[] = [
          {
            barcode,
            name,
            price,
            scannedAt: new Date().toISOString(),
          },
          ...prev.filter((item) => item.barcode !== barcode),
        ].slice(0, 5);
        if (recentScansStorageKey) {
          try {
            localStorage.setItem(recentScansStorageKey, JSON.stringify(next));
          } catch {}
        }
        return next;
      });
    },
    [recentScansStorageKey]
  );

  const clearRecentScans = useCallback(() => {
    setRecentScans([]);
    if (recentScansStorageKey) {
      try {
        localStorage.removeItem(recentScansStorageKey);
      } catch {}
    }
  }, [recentScansStorageKey]);

  const getGuestHeaders = (): Record<string, string> => {
    const gid = getGuestId();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-guest-id': gid,
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  };

  // Fetch or initialize cart (hydrating IndexedDB snapshot & respecting queued offline mutations)
  const loadCart = async (specificCartId?: string) => {
    if (!branch) return;
    const snapshot = await loadOfflineCartSnapshot(branch.id, currentCallerId);
    const pending = await getOfflineQueue(branch.id, currentCallerId);
    setQueuedOps(pending);
    if (pending.length > 0 && !syncInFlightRef.current) {
      setSyncStatus('queued');
    }

    if (snapshot && (!cartRef.current || pending.length > 0 || !navigator.onLine)) {
      setCart(snapshot);
      if (snapshot.budgetLimit) {
        setBudgetInput(snapshot.budgetLimit.toString());
      }
    }

    // Do not clobber local cart with server state while offline mutations are queued
    if (!navigator.onLine || pending.length > 0) {
      return;
    }

    try {
      const query = specificCartId
        ? `/api/shopper/cart?branchId=${branch.id}&cartId=${encodeURIComponent(specificCartId)}`
        : `/api/shopper/cart?branchId=${branch.id}`;
      const res = await fetch(query, {
        headers: getGuestHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setCart(data);
        if (data?.budgetLimit) {
          setBudgetInput(data.budgetLimit.toString());
        }
        if (data) {
          await saveOfflineCartSnapshot(branch.id, currentCallerId, data);
        }
      }
    } catch {
      if (snapshot) setCart(snapshot);
    }
  };

  // Load favourites (normalizes server { barcodes, products } vs array of barcodes)
  const loadFavourites = async () => {
    try {
      try {
        const saved = localStorage.getItem(`shopper_favourites_${user?.id || 'guest'}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setFavourites(parsed);
          } else if (Array.isArray(parsed?.barcodes)) {
            setFavourites(parsed.barcodes);
          }
        }
      } catch {}

      if (token && navigator.onLine) {
        const res = await fetch('/api/shopper/favourites', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          const normalizedBarcodes: string[] = Array.isArray(data)
            ? data
            : Array.isArray(data?.barcodes)
            ? data.barcodes
            : [];
          setFavourites(normalizedBarcodes);
          try {
            localStorage.setItem(
              `shopper_favourites_${user?.id || 'guest'}`,
              JSON.stringify(normalizedBarcodes)
            );
          } catch {}
        }
      }
    } catch {}
  };

  // Load active public coupons for selected branch (excludes hiddenCodeOnly)
  const loadBranchCoupons = async () => {
    if (!branch || !navigator.onLine) {
      if (!branch) setBranchCoupons([]);
      return;
    }
    try {
      const res = await fetch(`/api/shopper/coupons?branchId=${encodeURIComponent(branch.id)}`);
      if (res.ok) {
        const data: PublicBranchCoupon[] = await res.json();
        setBranchCoupons(Array.isArray(data) ? data : []);
      }
    } catch {}
  };

  // Load shopper loyalty points balance & history
  const loadLoyaltyPoints = async () => {
    try {
      const res = await fetch('/api/shopper/loyalty-points', {
        headers: getGuestHeaders(),
      });
      if (res.ok) {
        const data: LoyaltyPointsSummary = await res.json();
        setLoyaltySummary(data);
      }
    } catch (e) {}
  };

  // Toggle Favourite (tracks barcode cleanly and syncs with server)
  const handleToggleFavourite = async (productId: string, barcode: string) => {
    const key = barcode || productId;
    const isFav = favourites.includes(key) || favourites.includes(productId);
    const updated = isFav
      ? favourites.filter((id) => id !== key && id !== productId)
      : Array.from(new Set([...favourites, key]));
    setFavourites(updated);
    try {
      localStorage.setItem(`shopper_favourites_${user?.id || 'guest'}`, JSON.stringify(updated));
    } catch {}

    if (token) {
      try {
        const res = await fetch('/api/shopper/favourites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ productId, barcode: key }),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.favourites)) {
            setFavourites(data.favourites);
            try {
              localStorage.setItem(
                `shopper_favourites_${user?.id || 'guest'}`,
                JSON.stringify(data.favourites)
              );
            } catch {}
          }
        }
      } catch {}
    }
  };

  // Load saved default budget from server (signed-in shoppers) or localStorage fallback
  const loadDefaultBudget = async () => {
    try {
      const savedLocal = localStorage.getItem(`smartcart_default_budget_${currentCallerId}`);
      if (savedLocal) {
        const parsed = Number(savedLocal);
        if (Number.isFinite(parsed) && parsed > 0) {
          setDefaultBudgetKes(parsed);
        }
      } else if (typeof user?.defaultBudgetKes === 'number' && user.defaultBudgetKes > 0) {
        setDefaultBudgetKes(user.defaultBudgetKes);
      }
    } catch {
      if (typeof user?.defaultBudgetKes === 'number' && user.defaultBudgetKes > 0) {
        setDefaultBudgetKes(user.defaultBudgetKes);
      }
    }

    if (user?.role === 'shopper' && token && navigator.onLine) {
      try {
        const res = await fetch('/api/shopper/default-budget', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          const serverDefault =
            typeof data?.defaultBudgetKes === 'number' && data.defaultBudgetKes > 0
              ? data.defaultBudgetKes
              : null;
          setDefaultBudgetKes(serverDefault);
          try {
            if (serverDefault) {
              localStorage.setItem(
                `smartcart_default_budget_${currentCallerId}`,
                String(serverDefault)
              );
            } else {
              localStorage.removeItem(`smartcart_default_budget_${currentCallerId}`);
            }
          } catch {}
        }
      } catch {}
    }
  };

  // Load shopping lists (owned + joined shared lists, with offline IndexedDB cache support)
  const loadShoppingLists = async () => {
    const cached = await loadOfflineShoppingLists(currentCallerId);
    const pendingListOps = branch
      ? (await getOfflineQueue(branch.id, currentCallerId)).some(
          (op) => op.action === 'list_create' || op.action === 'list_update'
        )
      : false;

    if (cached && cached.length > 0 && (!navigator.onLine || pendingListOps || shoppingLists.length === 0)) {
      setShoppingLists(cached);
      setSelectedList((prev) => {
        if (prev) {
          const refreshed = cached.find((l) => l.id === prev.id);
          if (refreshed) return refreshed;
        }
        return cached[0] || null;
      });
    }

    if (!navigator.onLine || pendingListOps) {
      return;
    }

    try {
      const res = await fetch('/api/shopper/shopping-lists', {
        headers: getGuestHeaders(),
      });
      if (res.ok) {
        const data: ShoppingList[] = await res.json();
        setShoppingLists(data);
        await saveOfflineShoppingLists(currentCallerId, data);
        setSelectedList((prev) => {
          if (prev) {
            const refreshed = data.find((l) => l.id === prev.id);
            if (refreshed) return refreshed;
          }
          return data.length > 0 ? data[0] : null;
        });
      }
    } catch {
      if (cached) {
        setShoppingLists(cached);
      }
    }
  };

  // Fetch completed/verified transaction receipts for logged-in shopper (with offline device cache)
  const loadReceipts = async () => {
    const cached = await loadOfflineFinishedReceipts(currentCallerId);
    if (!user || !token) {
      setReceipts([]);
      setUsingOfflineReceiptsCache(false);
      return;
    }
    if (cached && cached.length > 0) {
      setReceipts((prev) => (prev.length === 0 ? cached : prev));
    }
    if (!navigator.onLine) {
      if (cached) {
        setReceipts(cached);
        setUsingOfflineReceiptsCache(true);
      }
      return;
    }
    setIsLoadingReceipts(true);
    try {
      const res = await fetch('/api/shopper/receipts', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const serverList = Array.isArray(data?.receipts) ? (data.receipts as TransactionReceipt[]) : [];
        // Merge any locked offline-finished carts waiting to sync so receipts remain available on device
        const pendingLocal = (cached || []).filter(
          (c) => c.status === 'locked' && !serverList.some((s) => s.id === c.id)
        );
        const merged = [...pendingLocal, ...serverList];
        setReceipts(merged);
        setUsingOfflineReceiptsCache(false);
        await saveOfflineFinishedReceipts(currentCallerId, merged);
      }
    } catch {
      if (cached) {
        setReceipts(cached);
        setUsingOfflineReceiptsCache(true);
      }
    } finally {
      setIsLoadingReceipts(false);
    }
  };

  // Fetch shopper past purchases (supports both signed-in and guest shoppers)
  const loadHistory = async () => {
    try {
      const res = await fetch('/api/shopper/past-purchases', {
        headers: getGuestHeaders(),
      });
      if (res.ok) {
        const data: Cart[] = await res.json();
        setHistory(data);
        if (data.length > 0) {
          setSelectedSourceCartId((prev) => prev || data[0].id);
        }
      }
    } catch (e) {}
  };

  // Fetch aggregated unique product history across completed/verified purchases
  const loadProductHistory = async () => {
    try {
      const query = branch?.id ? `?branchId=${encodeURIComponent(branch.id)}` : '';
      const res = await fetch(`/api/shopper/product-history${query}`, {
        headers: getGuestHeaders(),
      });
      if (res.ok) {
        const data: ProductHistoryEntry[] = await res.json();
        setProductHistory(Array.isArray(data) ? data : []);
      }
    } catch (e) {}
  };

  // Flush IndexedDB scan queue sequentially to server when connectivity returns
  const syncOfflineCartToServer = useCallback(async () => {
    if (!branch) return;
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const activeBranchId = branch.id;
    const callerIdSnapshot = currentCallerId;

    const runSync = async () => {
      const queue = await getOfflineQueue(activeBranchId, callerIdSnapshot);
      setQueuedOps(queue);

      if (queue.length === 0) {
        // Legacy offline snapshot sync fallback if needed
        const snapshot = await loadOfflineCartSnapshot(activeBranchId, callerIdSnapshot);
        if (!snapshot || !snapshot.isOfflineCreated || !snapshot.items || snapshot.items.length === 0) {
          return;
        }
        setIsSyncingCart(true);
        setSyncStatus('syncing');
        setSyncProgress({ completed: 0, total: 1 });
        const snapshotKey = `${activeBranchId}::${snapshot.id}::${snapshot.updatedAt || ''}`;
        if (!legacySyncBatchRef.current || legacySyncBatchRef.current.key !== snapshotKey) {
          legacySyncBatchRef.current = { key: snapshotKey, batchId: generateSyncBatchId() };
        }
        const legacyBatchId = legacySyncBatchRef.current.batchId;
        try {
          const res = await fetchWithTimeout(
            '/api/shopper/cart/sync',
            {
              method: 'POST',
              headers: getGuestHeaders(),
              body: JSON.stringify({
                branchId: activeBranchId,
                cartId: snapshot.id,
                batchId: legacyBatchId,
                items: snapshot.items,
                budgetLimit: snapshot.budgetLimit,
              }),
            },
            8000
          );
          if (res.ok) {
            legacySyncBatchRef.current = null;
            const synced = await res.json();
            setCart(synced);
            await saveOfflineCartSnapshot(activeBranchId, callerIdSnapshot, synced);
            setSyncProgress({ completed: 1, total: 1 });
            setSyncStatus('synced');
            setSyncNotice(t.cartSyncSuccess);
            setTimeout(() => {
              setSyncNotice(null);
              setSyncStatus((prev) => (prev === 'synced' ? 'idle' : prev));
            }, 4000);
          } else {
            setSyncStatus(isRetryableHttpStatus(res.status) && !navigator.onLine ? 'queued' : 'error');
          }
        } catch (err) {
          setSyncStatus(!navigator.onLine || isNetworkOfflineError(err) ? 'queued' : 'error');
        } finally {
          setIsSyncingCart(false);
          setSyncProgress(null);
        }
        return;
      }

      setIsSyncingCart(true);
      setSyncStatus('syncing');
      setSyncProgress({ completed: 0, total: queue.length });

      try {
        const result = await syncOfflineQueue({
          branchId: activeBranchId,
          callerId: callerIdSnapshot,
          getHeaders: getGuestHeaders,
          initialCart: cartRef.current,
          timeoutMs: 8000,
          onProgress: (progress) => setSyncProgress(progress),
          onQueueChanged: (remaining) => setQueuedOps(remaining),
          onCartUpdated: (updatedCart) => setCart(updatedCart),
          onCartFinished: (closedCart, summary) => {
            setLastClosedCartId(closedCart.id);
            setCart(null);
            void upsertOfflineFinishedReceipt(callerIdSnapshot, {
              ...closedCart,
              supermarketName: summary?.supermarketName || supermarket?.name || 'Supermarket',
              branchName: summary?.branchName || branch?.name || 'Branch',
              itemCount:
                summary?.itemCount ??
                closedCart.items.reduce((s, it) => s + (it.quantity || 1), 0),
            });
            if (summary && onOfflineFinishSynced) {
              onOfflineFinishSynced(summary);
            }
          },
          onListMutationSynced: () => {
            void loadShoppingLists();
          },
        });

        setQueuedOps(result.remaining);

        if (result.remaining.length === 0) {
          if (result.workingCart && !result.finishedCartSummary) {
            setCart(result.workingCart);
            await saveOfflineCartSnapshot(activeBranchId, callerIdSnapshot, result.workingCart);
          } else if (!result.finishedCartSummary) {
            await loadCart();
          }
          setSyncStatus('synced');
          setSyncNotice(t.cartSyncSuccess);
          setTimeout(() => {
            setSyncNotice(null);
            setSyncStatus((prev) => (prev === 'synced' ? 'idle' : prev));
          }, 4000);
        } else {
          setSyncStatus(!navigator.onLine || result.connectivityLost ? 'queued' : 'error');
        }
      } catch (err) {
        console.warn('Offline queue sync interrupted:', err);
        const remaining = await getOfflineQueue(activeBranchId, callerIdSnapshot);
        setQueuedOps(remaining);
        setSyncStatus(!navigator.onLine || isNetworkOfflineError(err) ? 'queued' : 'error');
      } finally {
        setIsSyncingCart(false);
        setSyncProgress(null);
      }
    };

    const promise = runSync().finally(() => {
      syncInFlightRef.current = null;
    });
    syncInFlightRef.current = promise;
    return promise;
  }, [branch?.id, currentCallerId, token, t.cartSyncSuccess]);

  // Offline / Online listeners, unstable-network backoff retries & auto-sync when connectivity returns
  useEffect(() => {
    if (!branch) {
      const handleOnline = () => setIsOffline(false);
      const handleOffline = () => setIsOffline(true);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }

    return registerOfflineAutoSync({
      branchId: branch.id,
      callerId: currentCallerId,
      onConnectivityChange: (online) => {
        setIsOffline(!online);
      },
      onSyncNeeded: () => syncOfflineCartToServer(),
    });
  }, [branch?.id, currentCallerId, syncOfflineCartToServer]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (requestedTabNonce?.tab) {
      setActiveTab(requestedTabNonce.tab);
    }
  }, [requestedTabNonce?.nonce]);

  const startFreshActiveCart = useCallback(async () => {
    if (!branch) return;
    setLastClosedCartId(null);
    if (!navigator.onLine || isOffline) {
      const freshLocal: Cart = {
        id: `offline-cart-${Date.now()}`,
        shortCode: `OFF-${Math.floor(1000 + Math.random() * 9000)}`,
        shopperId: currentCallerId,
        shopperName: user?.name || 'Shopper',
        shopperPhone: user?.phone || '',
        supermarketId: branch.supermarketId,
        branchId: branch.id,
        status: 'active',
        items: [],
        subtotal: 0,
        totalDiscount: 0,
        finalTotal: 0,
        budgetLimit: defaultBudgetKes,
        budgetSummary: computeBudgetSummary(0, defaultBudgetKes),
        isOfflineCreated: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setCart(freshLocal);
      await saveOfflineCartSnapshot(branch.id, currentCallerId, freshLocal);
      setActiveTab('scan');
      return;
    }

    try {
      const res = await fetch('/api/shopper/cart/new', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify({ branchId: branch.id }),
      });
      if (res.ok) {
        const freshCart: Cart = await res.json();
        setCart(freshCart);
        await saveOfflineCartSnapshot(branch.id, currentCallerId, freshCart);
        setActiveTab('scan');
      } else {
        await loadCart();
        setActiveTab('scan');
      }
    } catch {
      await loadCart();
      setActiveTab('scan');
    }
  }, [branch?.id, currentCallerId, user?.name, user?.phone, isOffline, token, defaultBudgetKes]);

  useEffect(() => {
    if (newCartNonce > 0) {
      void startFreshActiveCart();
    }
  }, [newCartNonce]);

  useEffect(() => {
    void loadDefaultBudget();
    if (user && token) {
      loadReceipts();
      loadHistory();
      loadProductHistory();
    } else {
      setReceipts([]);
    }
  }, [user?.id, token]);

  useEffect(() => {
    if (!branch) {
      setBranchCoupons([]);
      return;
    }
    let cancelled = false;

    const bootstrapBranchState = async () => {
      if (navigator.onLine) {
        void fetch('/api/shopper/select-branch', {
          method: 'POST',
          headers: getGuestHeaders(),
          body: JSON.stringify({ branchId: branch.id }),
        }).catch(() => {});
      }
      await loadBranchProducts();
      const pending = await getOfflineQueue(branch.id, currentCallerId);
      if (cancelled) return;
      setQueuedOps(pending);

      if (pending.length > 0 && navigator.onLine) {
        const snapshot = await loadOfflineCartSnapshot(branch.id, currentCallerId);
        if (!cancelled && snapshot) {
          setCart(snapshot);
        }
        await syncOfflineCartToServer();
      } else {
        await loadCart();
      }

      if (!cancelled) {
        void loadBranchCoupons();
        loadDefaultBudget();
        loadFavourites();
        loadShoppingLists();
        loadHistory();
        loadProductHistory();
        loadLoyaltyPoints();
      }
    };

    void bootstrapBranchState();
    return () => {
      cancelled = true;
    };
  }, [branch?.id, user?.id, token]);

  useEffect(() => {
    if (activeTab === 'history') {
      loadReceipts();
      loadHistory();
      loadProductHistory();
    } else if (activeTab === 'lists') {
      loadShoppingLists();
      loadFavourites();
      loadHistory();
      loadProductHistory();
    } else if (activeTab === 'rewards') {
      loadLoyaltyPoints();
    }
  }, [activeTab]);

  // Auto-open shared list when navigating with #list=LIST-XXXX
  useEffect(() => {
    const checkHashForSharedList = () => {
      const match = window.location.hash.match(/^#list=([A-Za-z0-9-]+)/);
      if (match && match[1]) {
        const code = match[1].toUpperCase();
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        handleJoinSharedList(code);
      }
    };
    checkHashForSharedList();
    window.addEventListener('hashchange', checkHashForSharedList);
    return () => window.removeEventListener('hashchange', checkHashForSharedList);
  }, [user?.id, token]);

  // Parse ?cartInvite=FAM-XXXXXX URL query param once on mount
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawInvite = params.get('cartInvite');
      if (rawInvite && rawInvite.trim()) {
        const code = rawInvite.trim().toUpperCase();
        params.delete('cartInvite');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState(null, '', nextUrl);
        setPendingUrlInviteCode(code);
        setSharedInviteInput(code);
      }
    } catch {}
  }, []);

  // Generate QR code data URL when an active shared cart invite exists
  useEffect(() => {
    let cancelled = false;
    if (!cart?.sharedInviteCode) {
      setSharedCartQrDataUrl(null);
      return;
    }
    const shareUrl = `${window.location.origin}/?cartInvite=${encodeURIComponent(cart.sharedInviteCode)}`;
    QRCode.toDataURL(shareUrl, { width: 220, margin: 1 })
      .then((url) => {
        if (!cancelled) setSharedCartQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setSharedCartQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [cart?.sharedInviteCode]);

  // Short-polling (~3.5s) while actively collaborating in a Shared Family Cart
  useEffect(() => {
    if (
      !branch ||
      !cart ||
      cart.status !== 'active' ||
      isOffline ||
      !navigator.onLine ||
      queuedOps.length > 0 ||
      user?.role !== 'shopper' ||
      !token
    ) {
      return;
    }
    const isCollaborative = Boolean(
      cart.isSharedCart ||
        cart.sharedInviteCode ||
        (cart.sharedMembers && cart.sharedMembers.length > 1)
    );
    if (!isCollaborative) return;

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadCart(cart.id);
    }, 3500);
    return () => window.clearInterval(intervalId);
  }, [
    branch?.id,
    cart?.id,
    cart?.status,
    cart?.isSharedCart,
    cart?.sharedInviteCode,
    cart?.sharedMembers?.length,
    isOffline,
    queuedOps.length,
    user?.role,
    token,
  ]);

  // Helper: auto-tick matching shopping list items whenever a product is scanned/added to cart
  const autoTickMatchingListItems = async (
    barcode: string,
    productName: string,
    enqueueOfflineListUpdates: boolean
  ) => {
    if (!shoppingLists.length) return;
    const matchedItemNames: string[] = [];
    const updatedListsToQueue: ShoppingList[] = [];

    const nextLists = shoppingLists.map((list) => {
      const canModify = list.userId === currentCallerId || list.canEdit;
      if (!canModify) return list;
      let changed = false;
      const nextItems = list.items.map((it) => {
        if (!it.completed && doesProductMatchListItem(it, { barcode, name: productName })) {
          changed = true;
          matchedItemNames.push(it.productName);
          return { ...it, completed: true };
        }
        return it;
      });
      if (!changed) return list;
      const updatedList: ShoppingList = {
        ...list,
        items: nextItems,
        updatedAt: new Date().toISOString(),
      };
      updatedListsToQueue.push(updatedList);
      return updatedList;
    });

    if (updatedListsToQueue.length === 0) return;

    setShoppingLists(nextLists);
    if (selectedList) {
      const refreshedSelected = nextLists.find((l) => l.id === selectedList.id);
      if (refreshedSelected) setSelectedList(refreshedSelected);
    }
    await saveOfflineShoppingLists(currentCallerId, nextLists);

    if (enqueueOfflineListUpdates && branch) {
      for (const ul of updatedListsToQueue) {
        await enqueueOfflineOperation({
          branchId: branch.id,
          callerId: currentCallerId,
          action: 'list_update',
          listId: ul.id,
          listItems: ul.items,
        });
      }
      setQueuedOps(await getOfflineQueue(branch.id, currentCallerId));
      setSyncStatus('queued');
    }

    const previewNames = Array.from(new Set(matchedItemNames)).slice(0, 2).join(', ');
    setAutoTickNotice(`${t.autoTickedListNotice} ${previewNames}`);
    setTimeout(() => setAutoTickNotice(null), 3500);
  };

  // Local helper: apply offline scanned/voice item to local cart snapshot & IndexedDB queue
  const queueOfflineProductAdd = async (
    product: EnrichedProduct,
    quantityToAdd: number
  ): Promise<Cart> => {
    const activeBranch = branch!;
    const resolvedBudget =
      cartRef.current?.budgetLimit ??
      (budgetInput ? parseFloat(budgetInput) : defaultBudgetKes);

    const baseCart: Cart = cartRef.current
      ? { ...cartRef.current, items: cartRef.current.items.map((it) => ({ ...it })) }
      : {
          id: `offline-cart-${Date.now()}`,
          shortCode: `OFF-${Math.floor(1000 + Math.random() * 9000)}`,
          shopperId: currentCallerId,
          shopperName: user?.name || 'Shopper',
          shopperPhone: user?.phone || '',
          supermarketId: activeBranch.supermarketId,
          branchId: activeBranch.id,
          status: 'active',
          items: [],
          subtotal: 0,
          totalDiscount: 0,
          finalTotal: 0,
          budgetLimit: resolvedBudget,
          isOfflineCreated: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    const existingItem = baseCart.items.find((i) => i.barcode === product.barcode);
    if (existingItem) {
      existingItem.quantity += quantityToAdd;
      existingItem.effectiveTotal = existingItem.quantity * existingItem.lockedPrice;
    } else {
      baseCart.items.push({
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: product.id,
        barcode: product.barcode,
        name: product.name,
        category: product.category,
        aisle: product.aisle || '',
        shelf: product.shelf || '',
        aisleShelf: product.aisleShelf,
        quantity: quantityToAdd,
        lockedPrice: product.effectivePrice,
        originalBasePrice: product.basePrice,
        discount: Math.max(0, product.basePrice - product.effectivePrice),
        effectiveTotal: product.effectivePrice * quantityToAdd,
        promoName: product.activePromotion?.name,
        scannedAt: new Date().toISOString(),
      });
    }

    let subtotal = 0;
    let finalTotal = 0;
    for (const it of baseCart.items) {
      subtotal += it.originalBasePrice * it.quantity;
      finalTotal += it.effectiveTotal;
    }
    baseCart.subtotal = subtotal;
    baseCart.finalTotal = finalTotal;
    baseCart.totalDiscount = Math.max(0, subtotal - finalTotal);
    baseCart.budgetSummary = computeBudgetSummary(finalTotal, baseCart.budgetLimit);
    baseCart.isOfflineCreated = true;
    baseCart.updatedAt = new Date().toISOString();

    setCart(baseCart);
    await saveOfflineCartSnapshot(activeBranch.id, currentCallerId, baseCart);
    await enqueueBarcodeScan({
      branchId: activeBranch.id,
      callerId: currentCallerId,
      cartId: baseCart.id.startsWith('offline-cart-') ? undefined : baseCart.id,
      barcode: product.barcode,
      productName: product.name,
      quantity: quantityToAdd,
    });
    const nextQueue = await getOfflineQueue(activeBranch.id, currentCallerId);
    setQueuedOps(nextQueue);
    setSyncStatus('queued');
    recordRecentScan(product.barcode, product.name, product.effectivePrice);
    await autoTickMatchingListItems(product.barcode, product.name, true);
    triggerScanSuccessHaptic();
    return baseCart;
  };

  // Dedicated Add-to-Cart action by barcode (works online & queues in IndexedDB when offline/unstable)
  const addBarcodeToCart = async (barcode: string, quantity = 1) => {
    if (!branch) {
      onOpenStoreModal();
      return;
    }

    const localProd = products.find((p) => p.barcode === barcode);

    if (isOffline || !navigator.onLine || queuedOps.length > 0) {
      if (!localProd) {
        await enqueueBarcodeScan({
          branchId: branch.id,
          callerId: currentCallerId,
          cartId: cart?.id && !cart.id.startsWith('offline-cart-') ? cart.id : undefined,
          barcode,
          quantity,
        });
        setQueuedOps(await getOfflineQueue(branch.id, currentCallerId));
        setSyncStatus('queued');
        triggerScanSuccessHaptic();
        return;
      }
      await queueOfflineProductAdd(localProd, quantity);
      return;
    }

    try {
      const res = await fetchWithTimeout(
        '/api/shopper/cart/add',
        {
          method: 'POST',
          headers: getGuestHeaders(),
          body: JSON.stringify({ branchId: branch.id, barcode, quantity, cartId: cart?.id }),
        },
        7000
      );

      if (isRetryableHttpStatus(res.status)) {
        if (localProd) {
          await queueOfflineProductAdd(localProd, quantity);
        } else {
          await enqueueBarcodeScan({
            branchId: branch.id,
            callerId: currentCallerId,
            cartId: cart?.id && !cart.id.startsWith('offline-cart-') ? cart.id : undefined,
            barcode,
            quantity,
          });
          setQueuedOps(await getOfflineQueue(branch.id, currentCallerId));
          setSyncStatus('queued');
          triggerScanSuccessHaptic();
        }
        return;
      }

      const updatedCart = await res.json();
      if (res.ok) {
        setMissingReportBarcode(null);
        setMissingReportSentMsg(null);
        setMissingReportError(null);
        setCart(updatedCart);
        await saveOfflineCartSnapshot(branch.id, currentCallerId, updatedCart);
        const matchedCartItem = updatedCart?.items?.find((it: CartItem) => it.barcode === barcode);
        const resolvedName = localProd?.name || matchedCartItem?.name || barcode;
        const resolvedPrice =
          typeof matchedCartItem?.lockedPrice === 'number'
            ? matchedCartItem.lockedPrice
            : localProd?.effectivePrice ?? 0;
        recordRecentScan(barcode, resolvedName, resolvedPrice);
        await autoTickMatchingListItems(barcode, resolvedName, false);
        triggerScanSuccessHaptic();
      } else {
        if (res.status === 404) {
          setMissingReportBarcode(barcode);
          setMissingReportNote('');
          setMissingReportSentMsg(null);
          setMissingReportError(null);
        }
        showScanError(updatedCart.error || t.noProductFound);
      }
    } catch (err: any) {
      if (isNetworkOfflineError(err)) {
        if (!navigator.onLine) setIsOffline(true);
        if (localProd) {
          await queueOfflineProductAdd(localProd, quantity);
        } else {
          await enqueueBarcodeScan({
            branchId: branch.id,
            callerId: currentCallerId,
            cartId: cart?.id && !cart.id.startsWith('offline-cart-') ? cart.id : undefined,
            barcode,
            quantity,
          });
          setQueuedOps(await getOfflineQueue(branch.id, currentCallerId));
          setSyncStatus('queued');
          triggerScanSuccessHaptic();
        }
      } else {
        showScanError(err?.message || t.noProductFound);
      }
    }
  };

  // Price-check & branch-compare lookup (strictly signed-in shopper only, never adds to cart)
  const runPriceCheckLookup = async (barcode: string) => {
    if (!branch) {
      onOpenStoreModal();
      return;
    }

    if (!user || user.role !== 'shopper' || !token) {
      showScanError(t.priceCheckSignInRequired);
      return;
    }

    const localProd = products.find((p) => p.barcode === barcode);

    if (!isOffline && navigator.onLine) {
      try {
        const res = await fetch('/api/shopper/price-check', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ branchId: branch.id, barcode }),
        });
        const data = await res.json();
        if (res.ok) {
          setMissingReportBarcode(null);
          setMissingReportSentMsg(null);
          setMissingReportError(null);
          setPriceCheckData({
            product: data.product,
            branchPrice: data.branchPrice,
            finalPrice: data.finalPrice,
            promotion: data.activePromotion || null,
            compareBranches: Array.isArray(data.compareBranches) ? data.compareBranches : [],
          });
          recordRecentScan(data.product.barcode, data.product.name, data.finalPrice);
          setIsPriceCheckModalOpen(true);
          triggerPriceCheckHaptic();
          return;
        } else {
          if (res.status === 404) {
            setMissingReportBarcode(barcode);
            setMissingReportNote('');
            setMissingReportSentMsg(null);
            setMissingReportError(null);
          }
          showScanError(data?.error || t.noProductFound);
          return;
        }
      } catch {
        // Fallback to cached local catalog if offline
      }
    }

    if (localProd) {
      const strippedProduct: PriceCheckProductInfo = {
        id: localProd.id,
        supermarketId: localProd.supermarketId,
        barcode: localProd.barcode,
        barcodeFormat: localProd.barcodeFormat,
        name: localProd.name,
        unit: localProd.unit,
        basePrice: localProd.basePrice,
        category: localProd.category,
        aisle: localProd.aisle,
        shelf: localProd.shelf,
        aisleShelf: localProd.aisleShelf,
      };
      setPriceCheckData({
        product: strippedProduct,
        branchPrice: localProd.branchPrice ?? localProd.effectivePrice,
        finalPrice: localProd.effectivePrice,
        promotion: localProd.activePromotion || null,
        compareBranches: [],
      });
      recordRecentScan(localProd.barcode, localProd.name, localProd.effectivePrice);
      setIsPriceCheckModalOpen(true);
      triggerPriceCheckHaptic();
      return;
    }

    showScanError(t.noProductFound);
  };

  // Handle scanned barcode (Routes to Price Check vs Cart Add seamlessly online & offline)
  const handleBarcodeScanned = async (barcode: string) => {
    if (!branch) {
      onOpenStoreModal();
      return;
    }

    if (activeTab === 'price_check') {
      await runPriceCheckLookup(barcode);
      return;
    }

    await addBarcodeToCart(barcode, 1);
  };

  // Handle Web Speech API voice commands (e.g. "Add milk to cart", "Add 2 bread")
  const handleVoiceCommand = async (
    command: ParsedVoiceCommand,
    matchedProduct: EnrichedProduct | null
  ): Promise<VoiceCommandExecutionResult> => {
    if (!branch) {
      onOpenStoreModal();
      return { ok: false, message: t.selectBranch };
    }

    if (!matchedProduct) {
      return {
        ok: false,
        message: `${t.voiceNotFoundPrefix} "${command.itemQuery}"`,
      };
    }

    if (command.action === 'price_check') {
      if (!user || user.role !== 'shopper' || !token) {
        return { ok: false, message: t.priceCheckSignInRequired };
      }
      await runPriceCheckLookup(matchedProduct.barcode);
      return {
        ok: true,
        message: `${matchedProduct.name} — KES ${matchedProduct.effectivePrice.toLocaleString()}`,
      };
    }

    if (command.action === 'remove') {
      const existingItem = cart?.items.find(
        (i) => i.barcode === matchedProduct.barcode || i.productId === matchedProduct.id
      );
      if (!existingItem) {
        return {
          ok: false,
          message: `${matchedProduct.name} ${t.voiceNotInCart}`,
        };
      }
      const nextQty = Math.max(0, existingItem.quantity - command.quantity);
      const removedQty = Math.min(command.quantity, existingItem.quantity);
      await handleUpdateQuantity(existingItem.id, nextQty);
      triggerScanSuccessHaptic();
      return {
        ok: true,
        message: `${t.voiceRemovedPrefix} ${removedQty} × ${matchedProduct.name} ${t.voiceFromCartSuffix}`,
      };
    }

    if (isOffline || !navigator.onLine || queuedOps.length > 0) {
      await queueOfflineProductAdd(matchedProduct, command.quantity);
      return {
        ok: true,
        message: `${t.voiceAddedPrefix} ${command.quantity} × ${matchedProduct.name} ${t.voiceToCartSuffix}`,
      };
    }

    try {
      const res = await fetchWithTimeout(
        '/api/shopper/cart/add',
        {
          method: 'POST',
          headers: getGuestHeaders(),
          body: JSON.stringify({
            branchId: branch.id,
            barcode: matchedProduct.barcode,
            quantity: command.quantity,
            cartId: cart?.id,
          }),
        },
        7000
      );
      if (isRetryableHttpStatus(res.status)) {
        await queueOfflineProductAdd(matchedProduct, command.quantity);
        return {
          ok: true,
          message: `${t.voiceAddedPrefix} ${command.quantity} × ${matchedProduct.name} ${t.voiceToCartSuffix}`,
        };
      }
      const updatedCart = await res.json();
      if (res.ok) {
        setCart(updatedCart);
        await saveOfflineCartSnapshot(branch.id, currentCallerId, updatedCart);
        recordRecentScan(
          matchedProduct.barcode,
          matchedProduct.name,
          matchedProduct.effectivePrice
        );
        await autoTickMatchingListItems(matchedProduct.barcode, matchedProduct.name, false);
        triggerScanSuccessHaptic();
        return {
          ok: true,
          message: `${t.voiceAddedPrefix} ${command.quantity} × ${matchedProduct.name} ${t.voiceToCartSuffix}`,
        };
      }
      return { ok: false, message: updatedCart.error || t.noProductFound };
    } catch (err: any) {
      if (isNetworkOfflineError(err)) {
        if (!navigator.onLine) setIsOffline(true);
        await queueOfflineProductAdd(matchedProduct, command.quantity);
        return {
          ok: true,
          message: `${t.voiceAddedPrefix} ${command.quantity} × ${matchedProduct.name} ${t.voiceToCartSuffix}`,
        };
      }
      return { ok: false, message: err?.message || 'Error adding item to cart' };
    }
  };

  // Helper: offline quantity mutation persisted to IndexedDB queue & snapshot
  const applyOfflineQuantityUpdate = async (
    currentCart: Cart,
    itemId: string,
    newQty: number
  ) => {
    const targetItem = currentCart.items.find((it) => it.id === itemId);
    const updatedItems = currentCart.items
      .map((it) => {
        if (it.id === itemId) {
          return {
            ...it,
            quantity: newQty,
            effectiveTotal: newQty * it.lockedPrice,
          };
        }
        return it;
      })
      .filter((it) => it.quantity > 0);

    let subtotal = 0;
    let finalTotal = 0;
    for (const it of updatedItems) {
      subtotal += it.originalBasePrice * it.quantity;
      finalTotal += it.effectiveTotal;
    }
    const updatedCart: Cart = {
      ...currentCart,
      items: updatedItems,
      subtotal,
      finalTotal,
      totalDiscount: Math.max(0, subtotal - finalTotal),
      isOfflineCreated: true,
      updatedAt: new Date().toISOString(),
    };
    const branchKey = branch?.id || currentCart.branchId;
    setCart(updatedCart);
    await saveOfflineCartSnapshot(branchKey, currentCallerId, updatedCart);
    await enqueueOfflineOperation({
      branchId: branchKey,
      callerId: currentCallerId,
      cartId: currentCart.id.startsWith('offline-cart-') ? undefined : currentCart.id,
      action: 'update_qty',
      itemId,
      barcode: targetItem?.barcode,
      productName: targetItem?.name,
      quantity: newQty,
    });
    const nextQueue = await getOfflineQueue(branchKey, currentCallerId);
    setQueuedOps(nextQueue);
    setSyncStatus('queued');
  };

  // Quantity adjustments (Online or queued in IndexedDB when offline; enforces item ownership in shared carts)
  const handleUpdateQuantity = async (itemId: string, newQty: number) => {
    if (!cart) return;
    const targetItem = cart.items.find((it) => it.id === itemId);
    if (
      cart.isSharedCart &&
      targetItem &&
      (targetItem.addedByUserId || cart.shopperId) !== currentCallerId
    ) {
      showScanError(t.sharedCartOwnItemsOnlyHint);
      return;
    }

    if (isOffline || !navigator.onLine || queuedOps.length > 0) {
      await applyOfflineQuantityUpdate(cart, itemId, newQty);
      return;
    }

    try {
      const res = await fetchWithTimeout(
        '/api/shopper/cart/quantity',
        {
          method: 'PUT',
          headers: getGuestHeaders(),
          body: JSON.stringify({ cartId: cart.id, itemId, quantity: newQty }),
        },
        7000
      );
      if (isRetryableHttpStatus(res.status)) {
        await applyOfflineQuantityUpdate(cart, itemId, newQty);
        return;
      }
      if (res.ok) {
        const updated = await res.json();
        setCart(updated);
        const branchKey = branch?.id || cart.branchId;
        await saveOfflineCartSnapshot(branchKey, currentCallerId, updated);
      } else {
        const errData = await res.json().catch(() => ({}));
        if (errData?.error) showScanError(errData.error);
      }
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        if (!navigator.onLine) setIsOffline(true);
        await applyOfflineQuantityUpdate(cart, itemId, newQty);
      }
    }
  };

  const isCartOwner =
    !cart ||
    (cart.isCartOwner !== undefined ? cart.isCartOwner : cart.shopperId === currentCallerId);

  // Update budget limit & optional saved default budget via BudgetAlert
  const handleUpdateBudgetLimit = async (limit: number | null, saveAsDefault = false) => {
    if (cart && !isCartOwner) {
      showScanError(t.sharedCartOwnItemsOnlyHint);
      return;
    }
    if (saveAsDefault) {
      setDefaultBudgetKes(limit);
      try {
        if (limit && limit > 0) {
          localStorage.setItem(`smartcart_default_budget_${currentCallerId}`, String(limit));
        } else {
          localStorage.removeItem(`smartcart_default_budget_${currentCallerId}`);
        }
      } catch {}

      if (user?.role === 'shopper' && token && navigator.onLine) {
        try {
          await fetch('/api/shopper/default-budget', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ defaultBudgetKes: limit }),
          });
        } catch {}
      }
    }

    if (!cart) return;
    const branchKey = branch?.id || cart.branchId;
    const updatedCart: Cart = {
      ...cart,
      budgetLimit: limit,
      budgetSummary: computeBudgetSummary(cart.finalTotal, limit),
    };
    setCart(updatedCart);
    await saveOfflineCartSnapshot(branchKey, currentCallerId, updatedCart);

    const queueBudget = async () => {
      await enqueueOfflineOperation({
        branchId: branchKey,
        callerId: currentCallerId,
        cartId: cart.id.startsWith('offline-cart-') ? undefined : cart.id,
        action: 'set_budget',
        budgetLimit: limit,
      });
      setQueuedOps(await getOfflineQueue(branchKey, currentCallerId));
      setSyncStatus('queued');
    };

    if (isOffline || !navigator.onLine || queuedOps.length > 0) {
      await queueBudget();
      return;
    }

    try {
      const res = await fetch('/api/shopper/cart/budget', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify({ cartId: cart.id, budgetLimit: limit }),
      });
      if (res.ok) {
        const serverCart: Cart = await res.json();
        setCart(serverCart);
        await saveOfflineCartSnapshot(branchKey, currentCallerId, serverCart);
      }
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        setIsOffline(true);
        await queueBudget();
      }
    }
  };

  // Show till QR code modal (keeps current code accessible without leaving cart)
  const handleShowTillQr = async () => {
    if (!cart || cart.items.length === 0) return;
    setIsCartCodeModalOpen(true);
  };

  // Finish shopping -> close cart on server (or queue offline) and open Goodbye screen
  const handleConfirmFinishShopping = async () => {
    if (!cart || cart.items.length === 0 || isFinishingCart || !isCartOwner) return;
    const branchKey = branch?.id || cart.branchId;
    setIsFinishingCart(true);

    const buildOfflineSummary = (): GoodbyeSummaryData => {
      const itemCount = cart.items.reduce((sum, it) => sum + (it.quantity || 1), 0);
      const earned =
        typeof cart.loyaltyPointsEarned === 'number' && cart.loyaltyPointsEarned > 0
          ? cart.loyaltyPointsEarned
          : null;
      const balance =
        user?.role === 'shopper' && loyaltySummary
          ? loyaltySummary.totalPoints
          : null;
      return {
        cartId: cart.id,
        shortCode: cart.shortCode,
        status: 'locked',
        itemCount,
        lineItemCount: cart.items.length,
        subtotal: cart.subtotal,
        totalDiscount: cart.totalDiscount,
        finalTotal: cart.finalTotal,
        appliedCouponCode: cart.appliedCouponCode || null,
        couponDiscountKes: cart.couponDiscountKes || 0,
        couponBonusPoints: cart.couponBonusPoints || 0,
        branchId: branchKey,
        branchName: branch?.name || '',
        supermarketName: supermarket?.name || '',
        loyaltyEarnedOnCart: earned,
        loyaltyBalance: balance,
        pendingOfflineFinish: true,
        source: 'finish_button',
        isSharedCart: Boolean(cart.isSharedCart),
      };
    };

    const finishOffline = async () => {
      const closedSnapshot = { ...cart, status: 'locked' as const, finishedAt: new Date().toISOString() };
      await saveOfflineCartSnapshot(branchKey, currentCallerId, closedSnapshot);
      const localItemCount = closedSnapshot.items.reduce((s, it) => s + (it.quantity || 1), 0);
      await upsertOfflineFinishedReceipt(currentCallerId, {
        ...closedSnapshot,
        supermarketName: supermarket?.name || 'Supermarket',
        branchName: branch?.name || 'Branch',
        itemCount: localItemCount,
      });
      const existingQueue = await getOfflineQueue(branchKey, currentCallerId);
      const alreadyQueuedFinish = existingQueue.some((op) => op.action === 'finish_cart');
      if (!alreadyQueuedFinish) {
        await enqueueOfflineOperation({
          branchId: branchKey,
          callerId: currentCallerId,
          cartId: cart.id.startsWith('offline-cart-') ? undefined : cart.id,
          action: 'finish_cart',
        });
      }
      setQueuedOps(await getOfflineQueue(branchKey, currentCallerId));
      setSyncStatus('queued');
      setLastClosedCartId(cart.id);
      setCart(null);
      setShowFinishConfirmModal(false);
      setIsFinishingCart(false);
      onShowGoodbye?.(buildOfflineSummary());
    };

    if (isOffline || !navigator.onLine || queuedOps.length > 0) {
      await finishOffline();
      return;
    }

    try {
      const res = await fetch('/api/shopper/cart/finish', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify({ cartId: cart.id }),
      });
      const data = await res.json();
      if (res.ok && data?.summary) {
        const closedCart: Cart = data.cart;
        setLastClosedCartId(closedCart.id);
        setCart(null);
        await saveOfflineCartSnapshot(branchKey, currentCallerId, closedCart);
        await upsertOfflineFinishedReceipt(currentCallerId, {
          ...closedCart,
          supermarketName: data.summary.supermarketName || supermarket?.name || 'Supermarket',
          branchName: data.summary.branchName || branch?.name || 'Branch',
          itemCount:
            data.summary.itemCount ??
            closedCart.items.reduce((s, it) => s + (it.quantity || 1), 0),
        });
        void loadLoyaltyPoints();
        void loadHistory();
        if (user && token) {
          void loadReceipts();
        }
        setShowFinishConfirmModal(false);
        setIsFinishingCart(false);
        onShowGoodbye?.({
          ...data.summary,
          pendingOfflineFinish: false,
          source: 'finish_button',
        });
      } else {
        setShowFinishConfirmModal(false);
        setIsFinishingCart(false);
        showScanError(data?.error || 'Could not finish cart right now.');
      }
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        setIsOffline(true);
        await finishOffline();
      } else {
        setShowFinishConfirmModal(false);
        setIsFinishingCart(false);
        showScanError('Could not finish cart. Please try again.');
      }
    }
  };

  // Empty cart (owner only)
  const handleClearCart = async () => {
    if (!cart || !isCartOwner) return;
    setConfirmClearCart(false);
    const branchKey = branch?.id || cart.branchId;

    const clearLocally = async () => {
      const emptyCart: Cart = {
        ...cart,
        items: [],
        subtotal: 0,
        totalDiscount: 0,
        finalTotal: 0,
      };
      setCart(emptyCart);
      await saveOfflineCartSnapshot(branchKey, currentCallerId, emptyCart);
      await clearOfflineQueueForBranch(branchKey, currentCallerId);
      if (!cart.id.startsWith('offline-cart-')) {
        await enqueueOfflineOperation({
          branchId: branchKey,
          callerId: currentCallerId,
          cartId: cart.id,
          action: 'clear_cart',
        });
      }
      const nextQueue = await getOfflineQueue(branchKey, currentCallerId);
      setQueuedOps(nextQueue);
      setSyncStatus(nextQueue.length > 0 ? 'queued' : 'idle');
    };

    if (isOffline || !navigator.onLine || queuedOps.length > 0) {
      await clearLocally();
      return;
    }

    try {
      const res = await fetch(`/api/shopper/cart/${cart.id}`, {
        method: 'DELETE',
        headers: getGuestHeaders(),
      });
      if (res.ok) {
        const emptied = await res.json();
        setCart(emptied);
        await saveOfflineCartSnapshot(branchKey, currentCallerId, emptied);
        await clearOfflineQueueForBranch(branchKey, currentCallerId);
        setQueuedOps([]);
      }
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        setIsOffline(true);
        await clearLocally();
      }
    }
  };

  // Feature 1: Missing-Barcode Report submission
  const handleSubmitMissingBarcode = async () => {
    if (!branch || !missingReportBarcode || missingReportSubmitting) return;
    setMissingReportSubmitting(true);
    setMissingReportError(null);
    try {
      const res = await fetch('/api/shopper/missing-barcode-report', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify({
          barcode: missingReportBarcode,
          branchId: branch.id,
          note: missingReportNote.trim().slice(0, 200),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMissingReportError(data?.error || 'Could not report missing item.');
        return;
      }
      setMissingReportSentMsg(t.tellTheShopSentMsg);
      setMissingReportBarcode(null);
      setMissingReportNote('');
      setTimeout(() => setMissingReportSentMsg(null), 5000);
    } catch {
      setMissingReportError('Network error while sending report.');
    } finally {
      setMissingReportSubmitting(false);
    }
  };

  // Feature 2: Coupon apply & remove handlers
  const handleApplyCoupon = async (codeOverride?: string, switchToCart = false) => {
    if (!branch || isApplyingCoupon) return;
    const code = (codeOverride ?? couponInput).trim().toUpperCase();
    if (!code) {
      setCouponError(t.couponGenericError);
      return;
    }
    setIsApplyingCoupon(true);
    setCouponError(null);
    try {
      const res = await fetch('/api/shopper/cart/coupon', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify({
          cartId: cart?.id && !cart.id.startsWith('offline-cart-') ? cart.id : undefined,
          branchId: branch.id,
          code,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCouponError(res.status === 429 && data?.error ? data.error : t.couponGenericError);
        return;
      }
      setCart(data);
      await saveOfflineCartSnapshot(branch.id, currentCallerId, data);
      setCouponInput('');
      setCouponError(null);
      setIsCouponScannerOpen(false);
      if (switchToCart) setActiveTab('cart');
    } catch {
      setCouponError(t.couponGenericError);
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const handleRemoveCoupon = async () => {
    if (!cart || !branch || isApplyingCoupon) return;
    setIsApplyingCoupon(true);
    setCouponError(null);
    try {
      const res = await fetch('/api/shopper/cart/coupon', {
        method: 'DELETE',
        headers: getGuestHeaders(),
        body: JSON.stringify({ cartId: cart.id }),
      });
      const data = await res.json();
      if (res.ok) {
        setCart(data);
        await saveOfflineCartSnapshot(branch.id, currentCallerId, data);
      }
    } catch {} finally {
      setIsApplyingCoupon(false);
    }
  };

  // Feature 3: Shared Family Cart handlers
  const handleCreateSharedCartInvite = async () => {
    if (!branch) return;
    if (!user || user.role !== 'shopper' || !token) {
      setSharedCartError(t.sharedCartSignInRequired);
      return;
    }
    setSharedCartBusy(true);
    setSharedCartError(null);
    try {
      let targetCartId = cart?.id && !cart.id.startsWith('offline-cart-') ? cart.id : '';
      if (!targetCartId) {
        const initRes = await fetch(`/api/shopper/cart?branchId=${encodeURIComponent(branch.id)}`, {
          headers: getGuestHeaders(),
        });
        if (initRes.ok) {
          const initialized = await initRes.json();
          if (initialized?.id) {
            targetCartId = initialized.id;
            setCart(initialized);
          }
        }
      }
      if (!targetCartId) {
        setSharedCartError('Could not initialize cart for sharing.');
        return;
      }
      const res = await fetch(`/api/shopper/cart/${targetCartId}/share`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setSharedCartError(data?.error || 'Could not create invite.');
        return;
      }
      if (data.cart) {
        setCart(data.cart);
        await saveOfflineCartSnapshot(branch.id, currentCallerId, data.cart);
      }
    } catch {
      setSharedCartError('Network error creating shared cart invite.');
    } finally {
      setSharedCartBusy(false);
    }
  };

  const handleRevokeOrEndSharing = async (endSharing: boolean) => {
    if (!cart || !token) return;
    setConfirmEndSharing(false);
    setSharedCartBusy(true);
    setSharedCartError(null);
    try {
      const res = await fetch(`/api/shopper/cart/${cart.id}/share`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ endSharing }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSharedCartError(data?.error || 'Could not update sharing.');
        return;
      }
      if (data.cart) {
        setCart(data.cart);
        if (branch) await saveOfflineCartSnapshot(branch.id, currentCallerId, data.cart);
      }
    } catch {
      setSharedCartError('Network error updating sharing.');
    } finally {
      setSharedCartBusy(false);
    }
  };

  const handleJoinSharedCart = async (codeOverride?: string) => {
    if (!user || user.role !== 'shopper' || !token) {
      setSharedCartError(t.sharedCartSignInRequired);
      return;
    }
    const inviteCode = (codeOverride ?? sharedInviteInput).trim().toUpperCase();
    if (!inviteCode) {
      setSharedCartError(t.sharedCartJoinPlaceholder);
      return;
    }
    setSharedCartBusy(true);
    setSharedCartError(null);
    try {
      const res = await fetch('/api/shopper/cart/join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ inviteCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSharedCartError(data?.error || 'Could not join shared cart.');
        return;
      }
      if (data.branch) {
        setBranch(data.branch);
      }
      if (data.cart) {
        setCart(data.cart);
        const branchKey = data.branch?.id || data.cart.branchId || branch?.id;
        if (branchKey) await saveOfflineCartSnapshot(branchKey, currentCallerId, data.cart);
      }
      setSharedInviteInput('');
      setShowSharedCartModal(false);
      setActiveTab('cart');
    } catch {
      setSharedCartError('Network error joining shared cart.');
    } finally {
      setSharedCartBusy(false);
    }
  };

  const handleLeaveSharedCart = async () => {
    if (!cart || !token || isCartOwner) return;
    setSharedCartBusy(true);
    setSharedCartError(null);
    try {
      const res = await fetch(`/api/shopper/cart/${cart.id}/leave`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setSharedCartError(data?.error || 'Could not leave shared cart.');
        return;
      }
      setCart(null);
      setShowSharedCartModal(false);
      await loadCart();
    } catch {
      setSharedCartError('Network error leaving shared cart.');
    } finally {
      setSharedCartBusy(false);
    }
  };

  // Auto-join pending URL invite when signed in as shopper (or prompt sign-in if guest)
  useEffect(() => {
    if (!pendingUrlInviteCode) return;
    if (user?.role === 'shopper' && token) {
      const code = pendingUrlInviteCode;
      setPendingUrlInviteCode(null);
      void handleJoinSharedCart(code);
    } else if (!user) {
      setShowSharedCartModal(true);
    }
  }, [pendingUrlInviteCode, user?.id, user?.role, token]);

  // Phase 2: Re-add past cart items
  const handleReAddPastCart = async (pastCartId: string) => {
    if (!branch) return;
    try {
      const res = await fetch('/api/shopper/cart/re-add', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify({ targetBranchId: branch.id, pastCartId }),
      });
      if (res.ok) {
        const data = await res.json();
        const nextCart = data.cart || data;
        setCart(nextCart);
        await saveOfflineCartSnapshot(branch.id, currentCallerId, nextCart);
        setReAddSuccessMsg(t.reAddSuccess);
        setActiveTab('cart');
        setTimeout(() => setReAddSuccessMsg(null), 4000);
      }
    } catch (e) {}
  };

  // Buy Again from past receipt -> creates shopping list using live branch prices & marks unavailable items
  const handleBuyAgainFromReceipt = async (receipt: TransactionReceipt) => {
    if (!token || !user || user.role !== 'shopper') return;
    const targetBranchId = branch?.id || receipt.branchId;
    if (!targetBranchId) return;
    setIsBuyingAgainId(receipt.id);
    setListError(null);
    setBuyAgainUnavailable([]);
    try {
      const res = await fetch(`/api/shopper/receipts/${receipt.id}/buy-again`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ branchId: targetBranchId }),
      });
      const data: BuyAgainResponse & { error?: string } = await res.json();
      if (!res.ok) {
        showScanError(data?.error || 'Could not create shopping list from receipt.');
        return;
      }
      const created = data.shoppingList || data.createdList;
      if (created) {
        const nextLists = [created, ...shoppingLists.filter((l) => l.id !== created.id)];
        setShoppingLists(nextLists);
        setSelectedList(created);
        await saveOfflineShoppingLists(currentCallerId, nextLists);
      }
      const skippedNames = (data.unavailableItems || []).map((u) => u.name || u.productName || u.barcode);
      setBuyAgainUnavailable(skippedNames);
      setListNotice(t.buyAgainSuccessNotice);
      setActiveTab('lists');
      setListsSubTab('lists');
      setTimeout(() => setListNotice(null), 5000);
    } catch {
      showScanError('Could not create shopping list while offline.');
    } finally {
      setIsBuyingAgainId(null);
    }
  };

  // Debounced branch product search by name / brand (signed-in shoppers only, max 20 results, no stock/cost)
  useEffect(() => {
    const trimmed = nameSearchQuery.trim();
    if (!branch?.id || !trimmed) {
      setNameSearchResults([]);
      setNameSearchError(null);
      setIsSearchingByName(false);
      return;
    }
    if (!user || user.role !== 'shopper' || !token) {
      setNameSearchResults([]);
      setIsSearchingByName(false);
      return;
    }

    let cancelled = false;
    setIsSearchingByName(true);
    setNameSearchError(null);

    const timer = setTimeout(async () => {
      if (isOffline || !navigator.onLine) {
        const needle = trimmed.toLowerCase();
        const localMatches: ShopperSearchProduct[] = products
          .filter(
            (p) =>
              p.name.toLowerCase().includes(needle) ||
              (p.brand || '').toLowerCase().includes(needle)
          )
          .slice(0, 20)
          .map((p) => ({
            id: p.id,
            supermarketId: p.supermarketId,
            barcode: p.barcode,
            barcodeFormat: p.barcodeFormat,
            name: p.name,
            brand: p.brand,
            unit: p.unit,
            category: p.category,
            aisle: p.aisle,
            shelf: p.shelf,
            aisleShelf: p.aisleShelf,
            branchPrice: p.branchPrice ?? p.effectivePrice,
            effectivePrice: p.effectivePrice,
            finalPrice: p.effectivePrice,
            activePromotion: p.activePromotion || null,
            promoSaving: Math.max(0, (p.branchPrice ?? p.basePrice) - p.effectivePrice),
          }));
        if (!cancelled) {
          setNameSearchResults(localMatches);
          setIsSearchingByName(false);
        }
        return;
      }

      try {
        const res = await fetch(
          `/api/shopper/search?branchId=${encodeURIComponent(branch.id)}&q=${encodeURIComponent(trimmed)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await res.json();
        if (cancelled) return;
        if (res.ok) {
          setNameSearchResults(Array.isArray(data?.results) ? data.results.slice(0, 20) : []);
          setNameSearchError(null);
        } else {
          setNameSearchError(data?.error || 'Search unavailable.');
          setNameSearchResults([]);
        }
      } catch {
        if (!cancelled) {
          setNameSearchError('Search unavailable.');
        }
      } finally {
        if (!cancelled) {
          setIsSearchingByName(false);
        }
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [nameSearchQuery, branch?.id, user?.id, user?.role, token, isOffline, products]);

  // Join shared shopping list by share code
  const handleJoinSharedList = async (explicitCode?: string) => {
    const codeToJoin = (explicitCode ?? joinShareCode).trim().toUpperCase();
    if (!codeToJoin) return;
    setListError(null);
    setListNotice(null);
    try {
      const res = await fetch('/api/shopper/shopping-lists/join', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify({ shareCode: codeToJoin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setListError(data.error || 'Shared shopping list not found.');
        return;
      }
      setShoppingLists((prev) => {
        const exists = prev.some((l) => l.id === data.id);
        return exists ? prev.map((l) => (l.id === data.id ? data : l)) : [data, ...prev];
      });
      setSelectedList(data);
      setJoinShareCode('');
      setActiveTab('lists');
      setListsSubTab('lists');
      setListNotice(t.joinedSharedListSuccess);
      setTimeout(() => setListNotice(null), 4000);
    } catch (e: any) {
      setListError(e.message || 'Failed to open shared list.');
    }
  };

  // Open Create List Modal with fresh history & optional preselection
  const openCreateListModal = (
    preferredMode?: 'previous_purchase' | 'product_history' | 'blank',
    preselectedCartId?: string,
    preselectedBarcodes?: string[],
    suggestedTitle?: string
  ) => {
    loadHistory();
    loadProductHistory();
    setListError(null);
    setHistorySearchFilter('');

    const resolvedMode =
      preferredMode ||
      (history.length > 0
        ? 'previous_purchase'
        : productHistory.length > 0
        ? 'product_history'
        : 'blank');

    setCreateListMode(resolvedMode);
    setSelectedSourceCartId(preselectedCartId || history[0]?.id || '');
    setSelectedHistoryBarcodes(preselectedBarcodes || []);
    setNewListTitle(suggestedTitle || '');
    setNewListCanEdit(true);
    setShowCreateListModal(true);
  };

  // Create new shopping list (blank, from previous purchase, or from product history; works offline too)
  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    setListError(null);

    if (createListMode === 'previous_purchase' && !selectedSourceCartId) {
      setListError(t.selectPastPurchase);
      return;
    }
    if (createListMode === 'product_history' && selectedHistoryBarcodes.length === 0) {
      setListError(t.selectHistoryProducts);
      return;
    }
    if (createListMode === 'blank' && !newListTitle.trim()) {
      setListError(t.listName);
      return;
    }

    const createLocallyOffline = async () => {
      const resolvedTitle =
        newListTitle.trim() ||
        (createListMode === 'previous_purchase' ? 'Restock List' : 'My Shopping List');
      const nowIso = new Date().toISOString();
      const offlineItems: ShoppingListItem[] =
        createListMode === 'product_history'
          ? selectedHistoryBarcodes.map((bc) => {
              const entry = productHistory.find((p) => p.barcode === bc);
              return {
                id: `li-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                barcode: bc,
                productName: entry?.name || bc,
                quantity: 1,
                completed: false,
                aisle: entry?.aisle || '',
                shelf: entry?.shelf || '',
                estimatedPrice: entry?.currentBranchPrice || 0,
              };
            })
          : [];

      const offlineList: ShoppingList = {
        id: `offline-list-${Date.now()}`,
        userId: currentCallerId,
        title: resolvedTitle,
        shareCode: `OFF-${Math.floor(1000 + Math.random() * 9000)}`,
        canEdit: newListCanEdit,
        collaboratorIds: [],
        sourceType: createListMode,
        items: offlineItems,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const nextLists = [offlineList, ...shoppingLists];
      setShoppingLists(nextLists);
      setSelectedList(offlineList);
      await saveOfflineShoppingLists(currentCallerId, nextLists);
      if (branch) {
        await enqueueOfflineOperation({
          branchId: branch.id,
          callerId: currentCallerId,
          action: 'list_create',
          listId: offlineList.id,
          listTitle: resolvedTitle,
          listCanEdit: newListCanEdit,
          listItems: offlineItems,
        });
        setQueuedOps(await getOfflineQueue(branch.id, currentCallerId));
        setSyncStatus('queued');
      }
      setNewListTitle('');
      setSelectedHistoryBarcodes([]);
      setQuickHistorySelection([]);
      setShowCreateListModal(false);
      setActiveTab('lists');
      setListsSubTab('lists');
    };

    if (isOffline || !navigator.onLine) {
      await createLocallyOffline();
      return;
    }

    setIsCreatingList(true);
    try {
      const payload: Record<string, any> = {
        title: newListTitle.trim(),
        canEdit: newListCanEdit,
        branchId: branch?.id,
        sourceType: createListMode,
      };
      if (createListMode === 'previous_purchase') {
        payload.sourceCartId = selectedSourceCartId;
      } else if (createListMode === 'product_history') {
        payload.selectedBarcodes = selectedHistoryBarcodes;
      } else {
        payload.items = [];
      }

      const res = await fetch('/api/shopper/shopping-lists', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify(payload),
      });
      const created = await res.json();
      if (!res.ok) {
        setListError(created.error || 'Could not create list.');
        return;
      }

      const nextLists = [created, ...shoppingLists];
      setShoppingLists(nextLists);
      await saveOfflineShoppingLists(currentCallerId, nextLists);
      setSelectedList(created);
      setNewListTitle('');
      setSelectedHistoryBarcodes([]);
      setQuickHistorySelection([]);
      setShowCreateListModal(false);
      setActiveTab('lists');
      setListsSubTab('lists');
    } catch (e: any) {
      if (isNetworkOfflineError(e)) {
        setIsOffline(true);
        await createLocallyOffline();
      } else {
        setListError(e.message || 'Could not create list.');
      }
    } finally {
      setIsCreatingList(false);
    }
  };

  // Persist list updates (handles offline IndexedDB queue + online owner/collaborator permissions)
  const persistSelectedListUpdate = async (
    listId: string,
    payload: { items?: ShoppingListItem[]; canEdit?: boolean; title?: string }
  ) => {
    setListError(null);
    const applyOfflineListMutation = async () => {
      if (!branch) return;
      await enqueueOfflineOperation({
        branchId: branch.id,
        callerId: currentCallerId,
        action: 'list_update',
        listId,
        listItems: payload.items,
        listCanEdit: payload.canEdit,
        listTitle: payload.title,
      });
      setQueuedOps(await getOfflineQueue(branch.id, currentCallerId));
      setSyncStatus('queued');
    };

    if (isOffline || !navigator.onLine || listId.startsWith('offline-list-')) {
      await applyOfflineListMutation();
      return;
    }

    try {
      const res = await fetch(`/api/shopper/shopping-lists/${listId}`, {
        method: 'PUT',
        headers: getGuestHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setListError(data.error || 'You do not have permission to update this list.');
        await loadShoppingLists();
        return;
      }
      setSelectedList(data);
      const nextLists = shoppingLists.map((l) => (l.id === data.id ? data : l));
      setShoppingLists(nextLists);
      await saveOfflineShoppingLists(currentCallerId, nextLists);
    } catch (e) {
      if (isNetworkOfflineError(e)) {
        setIsOffline(true);
        await applyOfflineListMutation();
      }
    }
  };

  // Add store product to shopping list
  const handleAddItemToCurrentList = async (product: EnrichedProduct) => {
    if (!selectedList) return;
    const isOwner = selectedList.userId === currentCallerId;
    if (!isOwner && !selectedList.canEdit) {
      setListError(t.viewOnlyList);
      return;
    }
    const existing = selectedList.items.find(
      (it) => (it.barcode && it.barcode === product.barcode) || doesProductMatchListItem(it, product)
    );
    const updatedItems: ShoppingListItem[] = existing
      ? selectedList.items.map((it) =>
          it.id === existing.id ? { ...it, quantity: it.quantity + 1 } : it
        )
      : [
          ...selectedList.items,
          {
            id: `li-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            barcode: product.barcode,
            productName: product.name,
            category: product.category,
            quantity: 1,
            completed: false,
            aisle: product.aisle || '',
            shelf: product.shelf || '',
            estimatedPrice: product.effectivePrice,
          },
        ];

    const updatedList = { ...selectedList, items: updatedItems };
    const nextLists = shoppingLists.map((l) => (l.id === updatedList.id ? updatedList : l));
    setSelectedList(updatedList);
    setShoppingLists(nextLists);
    await saveOfflineShoppingLists(currentCallerId, nextLists);
    await persistSelectedListUpdate(selectedList.id, { items: updatedItems });
  };

  // Add typed free-text item (or matching store product) to active shopping list
  const handleAddTypedItemToList = async (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed || !selectedList) return;
    const isOwner = selectedList.userId === currentCallerId;
    if (!isOwner && !selectedList.canEdit) {
      setListError(t.viewOnlyList);
      return;
    }

    const matchedStoreProduct =
      products.find((p) => p.barcode === trimmed) ||
      products.find((p) => p.name.toLowerCase() === trimmed.toLowerCase()) ||
      products.find((p) => doesProductMatchListItem({ barcode: '', productName: trimmed }, p));

    if (matchedStoreProduct && matchedStoreProduct.name.toLowerCase() === trimmed.toLowerCase()) {
      await handleAddItemToCurrentList(matchedStoreProduct);
      setSearchItemForList('');
      return;
    }

    const existingTyped = selectedList.items.find(
      (it) => it.productName.toLowerCase() === trimmed.toLowerCase()
    );
    const updatedItems: ShoppingListItem[] = existingTyped
      ? selectedList.items.map((it) =>
          it.id === existingTyped.id ? { ...it, quantity: it.quantity + 1 } : it
        )
      : [
          ...selectedList.items,
          {
            id: `li-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            barcode: '',
            productName: trimmed,
            category: matchedStoreProduct?.category || '',
            quantity: 1,
            completed: false,
            aisle: matchedStoreProduct?.aisle || '',
            shelf: matchedStoreProduct?.shelf || '',
            estimatedPrice: matchedStoreProduct?.effectivePrice || 0,
          },
        ];

    const updatedList = { ...selectedList, items: updatedItems };
    const nextLists = shoppingLists.map((l) => (l.id === updatedList.id ? updatedList : l));
    setSelectedList(updatedList);
    setShoppingLists(nextLists);
    setSearchItemForList('');
    await saveOfflineShoppingLists(currentCallerId, nextLists);
    await persistSelectedListUpdate(selectedList.id, { items: updatedItems });
  };

  // Add item inspected in PriceCheckModal directly to active list (or create a list if none exists)
  const handleAddPriceCheckProductToList = async (
    item: PriceCheckProductInfo,
    resolvedFinalPrice: number
  ) => {
    const editableTarget =
      selectedList && (selectedList.userId === currentCallerId || selectedList.canEdit)
        ? selectedList
        : shoppingLists.find((l) => l.userId === currentCallerId || l.canEdit) || null;

    if (editableTarget) {
      const existing = editableTarget.items.find((it) => it.barcode && it.barcode === item.barcode);
      const updatedItems: ShoppingListItem[] = existing
        ? editableTarget.items.map((it) =>
            it.id === existing.id ? { ...it, quantity: it.quantity + 1 } : it
          )
        : [
            ...editableTarget.items,
            {
              id: `li-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
              barcode: item.barcode,
              productName: item.name,
              category: item.category,
              quantity: 1,
              completed: false,
              aisle: item.aisle || '',
              shelf: item.shelf || '',
              estimatedPrice: resolvedFinalPrice,
            },
          ];

      const updatedList = { ...editableTarget, items: updatedItems };
      const nextLists = shoppingLists.map((l) => (l.id === updatedList.id ? updatedList : l));
      setSelectedList(updatedList);
      setShoppingLists(nextLists);
      await saveOfflineShoppingLists(currentCallerId, nextLists);
      await persistSelectedListUpdate(editableTarget.id, { items: updatedItems });
      setAutoTickNotice(`${t.addedToListNotice} ${item.name}`);
      setTimeout(() => setAutoTickNotice(null), 3500);
      return;
    }

    // Create a fresh list with this item
    const newItem: ShoppingListItem = {
      id: `li-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      barcode: item.barcode,
      productName: item.name,
      category: item.category,
      quantity: 1,
      completed: false,
      aisle: item.aisle || '',
      shelf: item.shelf || '',
      estimatedPrice: resolvedFinalPrice,
    };

    if (!isOffline && navigator.onLine) {
      try {
        const res = await fetch('/api/shopper/shopping-lists', {
          method: 'POST',
          headers: getGuestHeaders(),
          body: JSON.stringify({
            title: 'My Shopping List',
            canEdit: true,
            branchId: branch?.id,
            sourceType: 'blank',
            items: [newItem],
          }),
        });
        if (res.ok) {
          const created: ShoppingList = await res.json();
          const nextLists = [created, ...shoppingLists];
          setShoppingLists(nextLists);
          setSelectedList(created);
          await saveOfflineShoppingLists(currentCallerId, nextLists);
          setAutoTickNotice(`${t.addedToListNotice} ${item.name}`);
          setTimeout(() => setAutoTickNotice(null), 3500);
          return;
        }
      } catch {}
    }

    const nowIso = new Date().toISOString();
    const offlineList: ShoppingList = {
      id: `offline-list-${Date.now()}`,
      userId: currentCallerId,
      title: 'My Shopping List',
      shareCode: `OFF-${Math.floor(1000 + Math.random() * 9000)}`,
      canEdit: true,
      collaboratorIds: [],
      sourceType: 'blank',
      items: [newItem],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const nextLists = [offlineList, ...shoppingLists];
    setShoppingLists(nextLists);
    setSelectedList(offlineList);
    await saveOfflineShoppingLists(currentCallerId, nextLists);
    if (branch) {
      await enqueueOfflineOperation({
        branchId: branch.id,
        callerId: currentCallerId,
        action: 'list_create',
        listId: offlineList.id,
        listTitle: offlineList.title,
        listCanEdit: true,
        listItems: [newItem],
      });
      setQueuedOps(await getOfflineQueue(branch.id, currentCallerId));
      setSyncStatus('queued');
    }
    setAutoTickNotice(`${t.addedToListNotice} ${item.name}`);
    setTimeout(() => setAutoTickNotice(null), 3500);
  };

  // Toggle item completion in shopping list
  const handleToggleListItemDone = async (itemId: string) => {
    if (!selectedList) return;
    const isOwner = selectedList.userId === currentCallerId;
    if (!isOwner && !selectedList.canEdit) {
      setListError(t.viewOnlyList);
      return;
    }
    const updatedItems = selectedList.items.map((it) =>
      it.id === itemId ? { ...it, completed: !it.completed } : it
    );
    const updatedList = { ...selectedList, items: updatedItems };
    const nextLists = shoppingLists.map((l) => (l.id === updatedList.id ? updatedList : l));
    setSelectedList(updatedList);
    setShoppingLists(nextLists);
    await saveOfflineShoppingLists(currentCallerId, nextLists);
    await persistSelectedListUpdate(selectedList.id, { items: updatedItems });
  };

  // Adjust item quantity or remove item from shopping list
  const handleUpdateListItemQuantity = async (itemId: string, nextQty: number) => {
    if (!selectedList) return;
    const isOwner = selectedList.userId === currentCallerId;
    if (!isOwner && !selectedList.canEdit) {
      setListError(t.viewOnlyList);
      return;
    }
    const updatedItems =
      nextQty <= 0
        ? selectedList.items.filter((it) => it.id !== itemId)
        : selectedList.items.map((it) => (it.id === itemId ? { ...it, quantity: nextQty } : it));
    const updatedList = { ...selectedList, items: updatedItems };
    const nextLists = shoppingLists.map((l) => (l.id === updatedList.id ? updatedList : l));
    setSelectedList(updatedList);
    setShoppingLists(nextLists);
    await saveOfflineShoppingLists(currentCallerId, nextLists);
    await persistSelectedListUpdate(selectedList.id, { items: updatedItems });
  };

  // Toggle collaborative editing permission (owner only)
  const handleToggleListCanEdit = async () => {
    if (!selectedList || selectedList.userId !== currentCallerId) return;
    await persistSelectedListUpdate(selectedList.id, { canEdit: !selectedList.canEdit });
  };

  // Delete shopping list (owner only)
  const handleDeleteList = async (listId: string) => {
    setListError(null);
    if (listId.startsWith('offline-list-')) {
      const remaining = shoppingLists.filter((l) => l.id !== listId);
      setConfirmDeleteListId(null);
      setShoppingLists(remaining);
      setSelectedList(remaining.length > 0 ? remaining[0] : null);
      await saveOfflineShoppingLists(currentCallerId, remaining);
      return;
    }
    try {
      const res = await fetch(`/api/shopper/shopping-lists/${listId}`, {
        method: 'DELETE',
        headers: getGuestHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        setListError(data.error || 'Could not delete list.');
        return;
      }
      setConfirmDeleteListId(null);
      setShoppingLists((prev) => {
        const remaining = prev.filter((l) => l.id !== listId);
        setSelectedList(remaining.length > 0 ? remaining[0] : null);
        void saveOfflineShoppingLists(currentCallerId, remaining);
        return remaining;
      });
    } catch (e) {}
  };

  // Import selected product history items into current active shared list
  const handleImportHistoryIntoList = async () => {
    if (!selectedList || importHistoryBarcodes.length === 0) return;
    const updatedItems = [...selectedList.items];
    for (const bc of importHistoryBarcodes) {
      const entry = productHistory.find((p) => p.barcode === bc);
      if (!entry) continue;
      const existingIdx = updatedItems.findIndex((it) => it.barcode === bc);
      if (existingIdx !== -1) {
        updatedItems[existingIdx] = {
          ...updatedItems[existingIdx],
          quantity: updatedItems[existingIdx].quantity + 1,
        };
      } else {
        updatedItems.push({
          id: `li-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          barcode: entry.barcode,
          productName: entry.name,
          quantity: 1,
          completed: false,
          aisle: entry.aisle || '',
          shelf: entry.shelf || '',
          estimatedPrice: entry.currentBranchPrice,
        });
      }
    }
    setShowImportHistoryModal(false);
    setImportHistoryBarcodes([]);
    await persistSelectedListUpdate(selectedList.id, { items: updatedItems });
  };

  // Phase 2: Turn shopping list into active cart
  const handleConvertListToCart = async (listId: string) => {
    if (!branch) return;
    setListError(null);
    try {
      const res = await fetch('/api/shopper/shopping-lists/convert-to-cart', {
        method: 'POST',
        headers: getGuestHeaders(),
        body: JSON.stringify({ listId, branchId: branch.id }),
      });
      const data = await res.json();
      if (res.ok) {
        const nextCart = data.cart || data;
        setCart(nextCart);
        await saveOfflineCartSnapshot(branch.id, currentCallerId, nextCart);
        setActiveTab('cart');
      } else {
        setListError(data.error || 'Could not convert list to cart.');
      }
    } catch (e) {}
  };

  // Group & sort list items by aisle -> category -> Other
  const groupedListSections = useMemo(() => {
    if (!selectedList) return [];
    if (!listSortByAisle) {
      return [{ groupLabel: '', items: selectedList.items }];
    }
    return groupAndOrderShoppingListItems(selectedList.items, products, t.otherAisleGroup);
  }, [selectedList, listSortByAisle, products, t.otherAisleGroup]);

  // Expected total for selected shopping list
  const listExpectedTotal = useMemo(() => {
    if (!selectedList) return 0;
    return selectedList.items.reduce((sum, item) => sum + (item.estimatedPrice || 0) * item.quantity, 0);
  }, [selectedList]);

  // Unticked list items for finish reminder & found progress count
  const selectedListProgress = useMemo(() => {
    if (!selectedList || selectedList.items.length === 0) {
      return { found: 0, total: 0, unticked: [] as ShoppingListItem[] };
    }
    const unticked = selectedList.items.filter((it) => !it.completed);
    return {
      found: selectedList.items.length - unticked.length,
      total: selectedList.items.length,
      unticked,
    };
  }, [selectedList]);

  // Server-consistent Budget Summary + One-time 80% / >100% Non-blocking Warnings
  const cartBudgetSummary = useMemo(
    () =>
      cart?.budgetSummary ??
      computeBudgetSummary(cart?.finalTotal || 0, cart?.budgetLimit),
    [cart?.budgetSummary, cart?.finalTotal, cart?.budgetLimit]
  );

  useEffect(() => {
    if (!cart || !cart.budgetLimit || cart.budgetLimit <= 0) {
      prevBudgetKeyRef.current = null;
      warnedBudgetLevelsRef.current = { near: false, over: false };
      setBudgetToastWarning(null);
      return;
    }

    const budgetKey = `${cart.id}:${cart.budgetLimit}`;
    if (prevBudgetKeyRef.current !== budgetKey) {
      prevBudgetKeyRef.current = budgetKey;
      warnedBudgetLevelsRef.current = {
        near: cartBudgetSummary.level === 'near' || cartBudgetSummary.level === 'over',
        over: cartBudgetSummary.level === 'over',
      };
      return;
    }

    if (cartBudgetSummary.level === 'over' && !warnedBudgetLevelsRef.current.over) {
      warnedBudgetLevelsRef.current.near = true;
      warnedBudgetLevelsRef.current.over = true;
      setBudgetToastWarning({
        level: 'over',
        title: `${t.budgetWarning100Title} (+KES ${cartBudgetSummary.overBy.toLocaleString()})`,
        detail: t.budgetNonBlockingHint,
      });
    } else if (cartBudgetSummary.level === 'near' && !warnedBudgetLevelsRef.current.near) {
      warnedBudgetLevelsRef.current.near = true;
      setBudgetToastWarning({
        level: 'near',
        title: `${t.budgetWarning80Title} (KES ${(cartBudgetSummary.remaining ?? 0).toLocaleString()} ${t.budgetRemaining})`,
        detail: t.budgetNonBlockingHint,
      });
    }
  }, [
    cart?.id,
    cart?.budgetLimit,
    cartBudgetSummary.level,
    cartBudgetSummary.overBy,
    cartBudgetSummary.remaining,
    t.budgetWarning80Title,
    t.budgetWarning100Title,
    t.budgetRemaining,
    t.budgetNonBlockingHint,
  ]);

  // Total items in cart
  const totalItemCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) || 0;

  // Favourite products list (matches saved barcodes or product IDs)
  const favouriteProducts = useMemo(() => {
    return products.filter((p) => favourites.includes(p.barcode) || favourites.includes(p.id));
  }, [products, favourites]);

  // Branch deals strictly scoped to selected branch products with activePromotion
  const branchDeals = useMemo(() => {
    return products.filter((p) => Boolean(p.activePromotion)).slice(0, 6);
  }, [products]);

  // Add all favourite items for this branch into active shopping list (or create one)
  const handleAddFavouritesToList = async () => {
    if (favouriteProducts.length === 0) {
      setListsSubTab('favourites');
      return;
    }

    const favItemsToAdd: ShoppingListItem[] = favouriteProducts.map((p) => ({
      id: `li-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      barcode: p.barcode,
      productName: p.name,
      category: p.category,
      quantity: 1,
      completed: false,
      aisle: p.aisle || '',
      shelf: p.shelf || '',
      estimatedPrice: p.effectivePrice,
    }));

    const editableTarget =
      selectedList && (selectedList.userId === currentCallerId || selectedList.canEdit)
        ? selectedList
        : shoppingLists.find((l) => l.userId === currentCallerId || l.canEdit) || null;

    if (editableTarget) {
      const mergedItems = [...editableTarget.items];
      for (const fi of favItemsToAdd) {
        const existingIdx = mergedItems.findIndex(
          (it) => (it.barcode && it.barcode === fi.barcode) || it.productName.toLowerCase() === fi.productName.toLowerCase()
        );
        if (existingIdx === -1) {
          mergedItems.push(fi);
        }
      }
      const updatedList = { ...editableTarget, items: mergedItems };
      const nextLists = shoppingLists.map((l) => (l.id === updatedList.id ? updatedList : l));
      setSelectedList(updatedList);
      setShoppingLists(nextLists);
      await saveOfflineShoppingLists(currentCallerId, nextLists);
      await persistSelectedListUpdate(editableTarget.id, { items: mergedItems });
      setListsSubTab('lists');
      setListNotice(`${t.addedFavouriteToListNotice} (${favItemsToAdd.length})`);
      setTimeout(() => setListNotice(null), 4000);
      return;
    }

    // Create a fresh list with favourite items
    if (!isOffline && navigator.onLine) {
      try {
        const res = await fetch('/api/shopper/shopping-lists', {
          method: 'POST',
          headers: getGuestHeaders(),
          body: JSON.stringify({
            title: t.favourites,
            canEdit: true,
            branchId: branch?.id,
            sourceType: 'blank',
            items: favItemsToAdd,
          }),
        });
        if (res.ok) {
          const created: ShoppingList = await res.json();
          const nextLists = [created, ...shoppingLists];
          setShoppingLists(nextLists);
          setSelectedList(created);
          await saveOfflineShoppingLists(currentCallerId, nextLists);
          setListsSubTab('lists');
          setListNotice(`${t.addedFavouriteToListNotice} (${favItemsToAdd.length})`);
          setTimeout(() => setListNotice(null), 4000);
          return;
        }
      } catch {}
    }

    const nowIso = new Date().toISOString();
    const offlineList: ShoppingList = {
      id: `offline-list-${Date.now()}`,
      userId: currentCallerId,
      title: t.favourites,
      shareCode: `OFF-${Math.floor(1000 + Math.random() * 9000)}`,
      canEdit: true,
      collaboratorIds: [],
      sourceType: 'blank',
      items: favItemsToAdd,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const nextLists = [offlineList, ...shoppingLists];
    setShoppingLists(nextLists);
    setSelectedList(offlineList);
    await saveOfflineShoppingLists(currentCallerId, nextLists);
    if (branch) {
      await enqueueOfflineOperation({
        branchId: branch.id,
        callerId: currentCallerId,
        action: 'list_create',
        listId: offlineList.id,
        listTitle: offlineList.title,
        listCanEdit: true,
        listItems: favItemsToAdd,
      });
      setQueuedOps(await getOfflineQueue(branch.id, currentCallerId));
      setSyncStatus('queued');
    }
    setListsSubTab('lists');
    setListNotice(`${t.addedFavouriteToListNotice} (${favItemsToAdd.length})`);
    setTimeout(() => setListNotice(null), 4000);
  };

  const {
    pendingQueuedByBarcode,
    pendingQueuedItemIds,
    pendingUnlistedCartScans,
    pendingUnlistedRecentScans,
  } = useMemo(() => {
    const byBarcode: Record<string, number> = {};
    const nameByBarcode: Record<string, string> = {};
    const itemIds = new Set<string>();

    for (const op of queuedOps) {
      if (op.action === 'scan_add' && op.barcode) {
        byBarcode[op.barcode] = (byBarcode[op.barcode] || 0) + Math.max(1, op.quantity || 1);
        if (op.productName && !nameByBarcode[op.barcode]) {
          nameByBarcode[op.barcode] = op.productName;
        }
      } else if (op.action === 'update_qty') {
        if (op.itemId) itemIds.add(op.itemId);
        if (op.barcode && !byBarcode[op.barcode]) {
          byBarcode[op.barcode] = 1;
        }
      }
    }

    const allSummaries: PendingOfflineScanSummary[] = Object.entries(byBarcode).map(
      ([barcode, quantity]) => ({
        barcode,
        productName: nameByBarcode[barcode],
        quantity,
      })
    );

    const cartBarcodes = new Set((cart?.items || []).map((it) => it.barcode));
    const recentBarcodes = new Set(recentScans.slice(0, 5).map((r) => r.barcode));

    return {
      pendingQueuedByBarcode: byBarcode,
      pendingQueuedItemIds: itemIds,
      pendingUnlistedCartScans: allSummaries.filter((s) => !cartBarcodes.has(s.barcode)),
      pendingUnlistedRecentScans: allSummaries.filter((s) => !recentBarcodes.has(s.barcode)),
    };
  }, [queuedOps, cart?.items, recentScans]);

  const hasOfflinePendingChanges = Boolean(
    isOffline || queuedOps.length > 0 || (cart && cart.isOfflineCreated)
  );

  return (
    <div className="pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))] pt-3 max-w-xl mx-auto px-4">
      {/* Unified Offline Mode & Sync Status Banner (non-blocking — scanning stays active) */}
      {(isOffline || isSyncingCart || syncStatus !== 'idle' || queuedOps.length > 0) && (
        <div
          role="status"
          aria-live="polite"
          className={`mb-3 p-3 rounded-2xl text-xs font-semibold shadow-sm border ${
            syncStatus === 'error'
              ? 'bg-rose-600 border-rose-700 text-white'
              : isOffline
              ? 'bg-amber-500 border-amber-600 text-slate-950'
              : isSyncingCart || syncStatus === 'syncing'
              ? 'bg-sky-600 border-sky-700 text-white'
              : queuedOps.length > 0
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : 'bg-emerald-600 border-emerald-700 text-white'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {isOffline ? (
                <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : isSyncingCart || syncStatus === 'syncing' ? (
                <RefreshCw className="w-4 h-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : syncStatus === 'error' ? (
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : queuedOps.length > 0 ? (
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="leading-snug">
                {isOffline
                  ? t.offlineBannerFull
                  : isSyncingCart || syncStatus === 'syncing'
                  ? t.syncingQueuedItems
                  : syncStatus === 'error'
                  ? t.syncStatusFailedRetry
                  : queuedOps.length > 0
                  ? t.syncStatusWaiting.replace('{n}', String(queuedOps.length))
                  : t.syncStatusSynced}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {isOffline && queuedOps.length > 0 && (
                <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-lg bg-slate-950/15">
                  {t.syncStatusWaiting.replace('{n}', String(queuedOps.length))}
                </span>
              )}
              {(isSyncingCart || syncStatus === 'syncing') && syncProgress && (
                <span className="text-[11px] font-mono tabular-nums bg-sky-700/80 px-2 py-0.5 rounded-md">
                  {syncProgress.completed}/{syncProgress.total}
                </span>
              )}
              {!isOffline && !isSyncingCart && syncStatus !== 'syncing' && (queuedOps.length > 0 || syncStatus === 'error') && (
                <button
                  type="button"
                  onClick={() => void syncOfflineCartToServer()}
                  aria-label={t.syncStatusFailedRetry}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition"
                >
                  {syncStatus === 'error' ? t.syncStatusFailedRetry : t.retrySyncBtn}
                </button>
              )}
            </div>
          </div>

          {syncProgress && syncProgress.total > 0 && (isSyncingCart || syncStatus === 'syncing') && (
            <div className="mt-2 h-1.5 w-full rounded-full bg-sky-800/70 overflow-hidden">
              <div
                className="h-full bg-white transition-all duration-200 motion-reduce:transition-none"
                style={{
                  width: `${Math.min(100, Math.max(15, Math.round((syncProgress.completed / syncProgress.total) * 100)))}%`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Non-blocking Scan Error Notice */}
      {scanErrorNotice && (
        <div className="mb-3 p-3 rounded-2xl bg-rose-600 text-white text-xs font-semibold flex items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{scanErrorNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setScanErrorNotice(null)}
            className="p-1 hover:bg-rose-700 rounded-lg"
            aria-label="Close alert"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Missing-Barcode Confirmation Banner */}
      {missingReportSentMsg && (
        <div
          role="status"
          className="mb-3 p-3 rounded-2xl bg-emerald-600 text-white text-xs font-semibold flex items-center justify-between gap-2 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{missingReportSentMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setMissingReportSentMsg(null)}
            aria-label={t.closeLabel}
            className="p-1 rounded-lg hover:bg-emerald-700"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Missing-Barcode Prompt ("We don't have this item yet" -> Tell the shop) */}
      {branch && missingReportBarcode && (
        <div className="mb-3 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-2.5 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold text-amber-950 dark:text-amber-100">
                {t.missingItemTitle}
              </p>
              <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                {t.missingItemBarcodeLabel}:{' '}
                <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900 text-slate-900 dark:text-white">
                  {missingReportBarcode}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setMissingReportBarcode(null);
                setMissingReportNote('');
                setMissingReportError(null);
              }}
              aria-label={t.closeLabel}
              className="p-1.5 rounded-xl text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <input
            type="text"
            maxLength={200}
            value={missingReportNote}
            onChange={(e) => setMissingReportNote(e.target.value)}
            placeholder={t.tellTheShopNotePlaceholder}
            aria-label={t.tellTheShopNotePlaceholder}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-emerald-500"
          />

          {missingReportError && (
            <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
              {missingReportError}
            </p>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono text-amber-800/80 dark:text-amber-300/80">
              {missingReportNote.length}/200
            </span>
            <button
              type="button"
              disabled={missingReportSubmitting}
              onClick={() => void handleSubmitMissingBarcode()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold transition shadow-xs"
            >
              {t.tellTheShopBtn}
            </button>
          </div>
        </div>
      )}

      {/* Sync Notification Banner */}
      {syncNotice && (
        <div className="mb-3 p-3 rounded-2xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-2 shadow-sm animate-in fade-in">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{syncNotice}</span>
        </div>
      )}

      {/* Re-add Notification */}
      {reAddSuccessMsg && (
        <div className="mb-3 p-3 rounded-2xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-2 shadow-sm animate-in fade-in motion-reduce:animate-none">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{reAddSuccessMsg}</span>
        </div>
      )}

      {/* Auto-tick / List Addition Toast */}
      {autoTickNotice && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 p-3 rounded-2xl bg-emerald-700 text-white text-xs font-semibold flex items-center justify-between gap-2 shadow-sm animate-in fade-in motion-reduce:animate-none"
        >
          <div className="flex items-center gap-2 min-w-0">
            <ListChecks className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{autoTickNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setAutoTickNotice(null)}
            aria-label={t.closeLabel}
            className="p-1 rounded-lg hover:bg-emerald-800 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* One-Time Non-Blocking Budget Threshold Warning (80% Near / >100% Over) */}
      {budgetToastWarning && (
        <div
          role="alert"
          className={`mb-3 p-3 rounded-2xl text-xs font-semibold flex items-start justify-between gap-2 shadow-sm animate-in fade-in motion-reduce:animate-none ${
            budgetToastWarning.level === 'over'
              ? 'bg-rose-600 text-white'
              : 'bg-amber-500 text-slate-950'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {budgetToastWarning.level === 'over' ? (
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="font-bold leading-snug">{budgetToastWarning.title}</p>
              <p className="text-[11px] opacity-90">{budgetToastWarning.detail}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBudgetToastWarning(null)}
            aria-label={t.closeLabel}
            className="p-1 rounded-lg hover:bg-black/10 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Store Prompt Banner if no branch selected (except while viewing Past Receipts or Rewards) */}
      {!branch && activeTab !== 'history' && activeTab !== 'rewards' && (
        <div className="space-y-3 mb-4">
          {activeTab !== 'scan' && (
            <div>
              <button
                type="button"
                onClick={() => setActiveTab('scan')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition shadow-xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t.backLabel}</span>
              </button>
            </div>
          )}
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md overflow-hidden">
          <div className="portal-banner-surface relative overflow-hidden p-5 text-center text-white">
            <PortalBackgroundImage portal="shopper" variant="banner" priority />
            <div className="relative z-10">
              <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 text-white flex items-center justify-center mx-auto mb-2.5">
                <Store className="w-6 h-6" />
              </div>
              <h2 className="text-base font-extrabold text-white">
                {t.selectSupermarket} &amp; {t.selectBranch}
              </h2>
              <p className="text-xs text-emerald-100 mt-1 max-w-xs mx-auto">
                Choose your supermarket chain and branch to view local prices and start scanning items.
              </p>
            </div>
          </div>
          <div className="p-4 bg-white dark:bg-slate-900">
            <button
              onClick={onOpenStoreModal}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition shadow-sm"
            >
              {t.nearestBranch}
            </button>
          </div>
          </div>
        </div>
      )}

      {/* Shopper Active Store Hero Banner */}
      {branch && activeTab !== 'history' && activeTab !== 'rewards' && (
        <div className="portal-banner-surface relative overflow-hidden rounded-3xl p-4 sm:p-5 shadow-md mb-4 flex flex-wrap items-center justify-between gap-3">
          <PortalBackgroundImage portal="shopper" variant="banner" priority />
          <div className="relative z-10 min-w-0 flex-1">
            <span className="text-[11px] font-semibold text-emerald-100 uppercase tracking-wider block">
              {t.activeStore}
            </span>
            <h2 className="text-base sm:text-lg font-extrabold text-white truncate">
              {branch.name}
            </h2>
            <p className="text-[11px] text-emerald-50/90 truncate">
              {branch.streetAddress ? `${branch.streetAddress}, ${branch.city}` : `${branch.address}, ${branch.city}`}
            </p>
          </div>
          <div className="relative z-10 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsStoreInfoModalOpen(true)}
              aria-label={`${t.storeInfoBtn} — ${branch.name}`}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t.storeInfoBtn}</span>
            </button>
            <button
              type="button"
              onClick={onOpenStoreModal}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold shrink-0 transition"
            >
              {t.changeBranch}
            </button>
          </div>
        </div>
      )}

      {/* BudgetAlert component displaying server-computed total against configurable & default budget limit */}
      {branch && (
        <div className="mb-3">
          <BudgetAlert
            cartTotal={cart?.finalTotal || 0}
            budgetLimit={cart?.budgetLimit}
            defaultBudget={defaultBudgetKes}
            onUpdateBudget={handleUpdateBudgetLimit}
            currency="KES"
            readOnly={!isCartOwner}
          />
        </div>
      )}

      {/* Compact Active List Progress Pill while shopping */}
      {branch && selectedList && selectedListProgress.total > 0 && activeTab !== 'lists' && activeTab !== 'history' && activeTab !== 'rewards' && (
        <button
          type="button"
          onClick={() => {
            setActiveTab('lists');
            setListsSubTab('lists');
          }}
          className="w-full mb-3 px-3.5 py-2 rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/80 dark:bg-emerald-950/30 flex items-center justify-between gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 hover:border-emerald-400 transition"
        >
          <span className="flex items-center gap-2 truncate">
            <ListChecks className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="truncate">{selectedList.title}</span>
          </span>
          <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 font-bold tabular-nums shrink-0">
            {t.listItemsFoundProgress
              .replace('{found}', String(selectedListProgress.found))
              .replace('{total}', String(selectedListProgress.total))}
          </span>
        </button>
      )}

      {/* Loyalty Points Summary Banner */}
      {branch && (() => {
        const totalPts = loyaltySummary?.totalPoints ?? 0;
        const storePts =
          loyaltySummary?.bySupermarket.find((s) => s.supermarketId === branch.supermarketId)?.points ?? 0;
        const tierName =
          loyaltySummary?.tier === 'Gold'
            ? t.loyaltyTierGold
            : loyaltySummary?.tier === 'Silver'
            ? t.loyaltyTierSilver
            : t.loyaltyTierBronze;

        return (
          <button
            type="button"
            onClick={() => {
              void loadLoyaltyPoints();
              setIsLoyaltyModalOpen(true);
            }}
            className="w-full mb-4 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-400 transition flex items-center justify-between gap-2 text-left shadow-xs"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Award className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {t.loyaltyPointsTitle} · {tierName}
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono truncate">
                  {totalPts.toLocaleString()} {t.loyaltyPointsUnit}
                  {storePts > 0 ? ` (${storePts.toLocaleString()} @ ${branch.name})` : ''}
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold shrink-0">
              {t.loyaltyViewDetailsBtn}
            </span>
          </button>
        );
      })()}

      {/* Signed-in Shopper Account & Privacy (KDPA Data Export & Account Deletion) */}
      {user?.role === 'shopper' && (
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={() => setIsAccountPrivacyOpen(true)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-400 inline-flex items-center gap-1.5 shadow-xs transition"
          >
            <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>{t.accountPrivacyBtn}</span>
          </button>
        </div>
      )}

      {/* TAB 1: SCAN VIEW */}
      {branch && activeTab === 'scan' && (
        <div className="space-y-4">
          <BarcodeScanner
            onScan={handleBarcodeScanned}
            isPriceCheckMode={false}
            onTogglePriceCheckMode={() => setActiveTab('price_check')}
            onOpenManualInput={() => setIsManualModalOpen(true)}
            sampleBarcodes={products.map((p) => ({
              name: p.name,
              barcode: p.barcode,
              price: p.effectivePrice,
            }))}
          />

          <VoiceCartControl
            products={products}
            language={language}
            onExecuteCommand={handleVoiceCommand}
          />

          <RecentScans
            items={recentScans}
            onAddToCart={(bc) => void addBarcodeToCart(bc, 1)}
            onPriceCheck={(bc) => void runPriceCheckLookup(bc)}
            onClear={clearRecentScans}
            pendingQueuedBarcodes={pendingQueuedByBarcode}
            pendingUnlistedScans={pendingUnlistedRecentScans}
          />

          {/* Product Search by Name ("Can't scan? Search by name") */}
          <section
            aria-label={t.searchByNameLabel}
            className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="shopper-name-search-input"
                className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5"
              >
                <Search className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>{t.searchByNameLabel}</span>
              </label>
              {nameSearchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => setNameSearchQuery('')}
                  aria-label={t.clearBtn}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1"
                >
                  {t.clearBtn}
                </button>
              )}
            </div>

            {!user || user.role !== 'shopper' || !token ? (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {t.searchByNameSignInRequired}
                </p>
                {onRequestSignIn && (
                  <button
                    type="button"
                    onClick={onRequestSignIn}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shrink-0 transition"
                  >
                    {t.receiptSignInBtn}
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" aria-hidden="true" />
                  <input
                    id="shopper-name-search-input"
                    type="search"
                    value={nameSearchQuery}
                    onChange={(e) => setNameSearchQuery(e.target.value)}
                    placeholder={t.searchByNamePlaceholder}
                    aria-label={t.searchByNameLabel}
                    className="w-full min-h-[44px] pl-10 pr-3 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-emerald-500"
                  />
                </div>

                {isSearchingByName && (
                  <p className="text-xs text-slate-500">{t.searchLoading}</p>
                )}

                {nameSearchError && (
                  <p className="text-xs text-rose-600 font-semibold">{nameSearchError}</p>
                )}

                {!isSearchingByName && nameSearchQuery.trim() && !nameSearchError && nameSearchResults.length === 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.searchNoMatches}</p>
                )}

                {nameSearchResults.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t.searchResultsLimitedHint.replace('{n}', String(nameSearchResults.length))}
                    </p>
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {nameSearchResults.map((item) => {
                        const isFav = favourites.includes(item.barcode) || favourites.includes(item.id);
                        const saving =
                          item.promoSaving ??
                          Math.max(0, (item.branchPrice ?? item.effectivePrice) - (item.finalPrice ?? item.effectivePrice));
                        return (
                          <div
                            key={item.id}
                            className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {item.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {item.brand ? `${item.brand} · ` : ''}
                                {formatAisleDisplayLabel(item.aisle) || item.category || t.otherAisleGroup}
                                {item.shelf ? ` · ${t.shelfWord} ${item.shelf}` : ''}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                <span className="text-xs font-extrabold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  KES {(item.finalPrice ?? item.effectivePrice).toLocaleString()}
                                </span>
                                {item.activePromotion && saving > 0 && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                                    <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                                    {t.promoSavingBadge.replace('{n}', saving.toLocaleString())}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleToggleFavourite(item.id, item.barcode)}
                                aria-label={isFav ? t.removeFromFavourites : t.addToFavourites}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                              >
                                <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-500' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => void addBarcodeToCart(item.barcode, 1)}
                                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shrink-0"
                              >
                                {t.addToCart}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Deals in this Branch (Strictly selected branch promotions only) */}
          <section
            aria-label={t.dealsInThisBranchTitle}
            className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                <span>{t.dealsInThisBranchTitle}</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                {branch.name}
              </span>
            </div>

            {branchDeals.length === 0 && branchCoupons.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.noDealsInBranch}</p>
            ) : (
              <div className="space-y-3">
                {branchDeals.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {branchDeals.map((deal) => {
                      const original = deal.branchPrice ?? deal.basePrice;
                      const saving = Math.max(0, original - deal.effectivePrice);
                      return (
                        <div
                          key={deal.id}
                          className="p-3 rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 flex flex-col justify-between gap-2"
                        >
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">
                              <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                              {deal.activePromotion?.name || t.specialOfferWord}
                            </span>
                            <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                              {deal.name}
                            </p>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <div>
                              <div className="flex items-baseline gap-1.5">
                                <span className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  KES {deal.effectivePrice.toLocaleString()}
                                </span>
                                {saving > 0 && (
                                  <span className="text-[10px] line-through text-slate-400 font-mono tabular-nums">
                                    KES {original.toLocaleString()}
                                  </span>
                                )}
                              </div>
                              {saving > 0 && (
                                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                  {t.promoSavingBadge.replace('{n}', saving.toLocaleString())}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => void addBarcodeToCart(deal.barcode, 1)}
                              aria-label={`${t.addToCart}: ${deal.name}`}
                              className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-bold shrink-0 transition"
                            >
                              {t.addToCart}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {branchCoupons.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Ticket className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span>{t.couponsSectionTitle}</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {branchCoupons.map((cp) => {
                        const title = language === 'sw' ? (cp.titleSw || cp.titleEn) : cp.titleEn;
                        const isApplied = cart?.appliedCouponCode === cp.code;
                        const rewardSummary =
                          cp.type === 'percent_cart' || cp.type === 'percent_product'
                            ? `${cp.value}% OFF`
                            : cp.type === 'fixed_kes_cart'
                            ? `KES ${cp.value.toLocaleString()} OFF`
                            : `+${cp.value} ${t.loyaltyPointsUnit}`;
                        return (
                          <div
                            key={cp.id}
                            className="p-3 rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] font-extrabold px-2 py-0.5 rounded bg-emerald-700 text-white">
                                  {cp.code}
                                </span>
                                <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                                  {rewardSummary}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate mt-1">
                                {title}
                              </p>
                              {cp.minCartTotalKes > 0 && (
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  {t.couponMinCartLabel}: KES {cp.minCartTotalKes.toLocaleString()}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={isApplyingCoupon || isApplied}
                              onClick={() => void handleApplyCoupon(cp.code, true)}
                              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition ${
                                isApplied
                                  ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 cursor-default'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              {isApplied ? t.couponAppliedLabel : t.applyCouponBtn}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Quick Mini Running Total Bar with Budget Threshold Colors & Non-Color Labels */}
          {cart && cart.items.length > 0 && (() => {
            const isOver = cartBudgetSummary.level === 'over';
            const isNear = cartBudgetSummary.level === 'near';
            const hasCap = cartBudgetSummary.level !== 'none' && cartBudgetSummary.limit !== null;
            return (
              <div
                role="button"
                tabIndex={0}
                onClick={() => setActiveTab('cart')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveTab('cart');
                  }
                }}
                aria-label={`${t.yourCart}: ${totalItemCount} ${t.itemsCount}, KES ${cart.finalTotal.toLocaleString()}`}
                className={`min-h-[56px] p-3.5 rounded-2xl flex items-center justify-between gap-3 cursor-pointer active:scale-98 transition shadow-lg ${
                  isOver
                    ? 'bg-rose-950 text-white border border-rose-500/60 shadow-rose-900/20'
                    : isNear
                    ? 'bg-amber-950 text-white border border-amber-400/60 shadow-amber-900/20'
                    : 'bg-slate-900 dark:bg-slate-800 text-white shadow-slate-900/10'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isOver ? 'bg-rose-600' : isNear ? 'bg-amber-500 text-slate-950' : 'bg-emerald-600'
                    }`}
                  >
                    {isOver ? (
                      <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    ) : isNear ? (
                      <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <ShoppingBag className="w-4 h-4 text-white" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">
                      {totalItemCount} {t.itemsCount} {t.inCartSuffix}
                    </p>
                    <p
                      className={`text-[10px] font-semibold truncate ${
                        isOver
                          ? 'text-rose-200'
                          : isNear
                          ? 'text-amber-200'
                          : 'text-slate-300'
                      }`}
                    >
                      {hasCap
                        ? isOver
                          ? `${t.overBudgetByPrefix} KES ${cartBudgetSummary.overBy.toLocaleString()}`
                          : isNear
                          ? `${t.nearBudgetLabel} · KES ${(cartBudgetSummary.remaining ?? 0).toLocaleString()} ${t.budgetRemaining}`
                          : `KES ${(cartBudgetSummary.remaining ?? 0).toLocaleString()} ${t.budgetRemaining}`
                        : t.tapToReviewCart}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-xs text-slate-300">{t.runningTotal}</p>
                  <p
                    className={`text-base font-black tabular-nums ${
                      isOver ? 'text-rose-300' : isNear ? 'text-amber-300' : 'text-emerald-400'
                    }`}
                  >
                    KES {cart.finalTotal.toLocaleString()}
                  </p>
                  {hasOfflinePendingChanges && (
                    <p className="text-[10px] text-amber-300 font-semibold">
                      ({t.estimatedUntilSynced})
                    </p>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 2: CART VIEW */}
      {branch && activeTab === 'cart' && (
        <div className="space-y-4 animate-in fade-in duration-150 motion-reduce:animate-none">
          {/* Header Summary */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab('scan')}
                aria-label={t.backLabel}
                className="min-h-[44px] inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.backLabel}</span>
              </button>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">
                {t.yourCart}
              </h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSharedCartError(null);
                  setShowSharedCartModal(true);
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0"
              >
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.shopTogetherBtn}</span>
                {cart?.sharedMembers && cart.sharedMembers.length > 1 && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-mono">
                    {cart.sharedMembers.length}
                  </span>
                )}
              </button>
              {(isSyncingCart || queuedOps.length > 0 || (cart && cart.isOfflineCreated)) && (
                <button
                  type="button"
                  onClick={() => void syncOfflineCartToServer()}
                  disabled={isSyncingCart || isOffline}
                  className="min-h-[44px] px-2.5 text-xs text-sky-600 dark:text-sky-400 font-semibold flex items-center gap-1 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCart ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{isSyncingCart ? t.syncingCartStatus : t.syncCartNow}</span>
                </button>
              )}
              {isCartOwner && cart && cart.items.length > 0 && (
                confirmClearCart ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleClearCart()}
                      className="min-h-[44px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.clearCart}?</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearCart(false)}
                      className="min-h-[44px] px-2 text-xs text-slate-600 dark:text-slate-300 font-semibold"
                    >
                      {t.cancel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearCart(true)}
                    className="min-h-[44px] px-2.5 text-xs text-rose-600 hover:text-rose-700 font-semibold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.clearCart}</span>
                  </button>
                )
              )}
            </div>
          </div>

          {/* Active Shared Family Cart Banner */}
          {cart && (cart.isSharedCart || cart.sharedInviteCode || (cart.sharedMembers && cart.sharedMembers.length > 1)) && (
            <div className="p-3.5 rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {t.sharedCartTitle}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold">
                    {t.sharedCartLiveSyncBadge}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSharedCartError(null);
                    setShowSharedCartModal(true);
                  }}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
                >
                  {cart.sharedInviteCode || t.shopTogetherBtn}
                </button>
              </div>

              {cart.sharedMembers && cart.sharedMembers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {cart.sharedMembers.map((m) => (
                    <span
                      key={m.userId}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <span>{m.displayName}</span>
                      {m.role === 'owner' && (
                        <span className="text-[9px] uppercase font-bold text-emerald-600 dark:text-emerald-400">
                          {t.sharedCartOwnerTag}
                        </span>
                      )}
                      {m.userId === currentCallerId && (
                        <span className="text-[9px] font-bold text-slate-400">
                          ({t.sharedCartYouTag})
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              )}

              {cart.sharedNotices && cart.sharedNotices.length > 0 && (
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-medium">
                  {(cart.sharedNotices[0].type === 'joined'
                    ? t.sharedCartJoinedNotice
                    : cart.sharedNotices[0].type === 'left'
                    ? t.sharedCartLeftNotice
                    : t.sharedCartEndedNotice
                  ).replace('{name}', cart.sharedNotices[0].displayName)}
                </p>
              )}

              {!isCartOwner && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {t.sharedCartOwnItemsOnlyHint} · {t.sharedCartPointsOwnerOnlyHint}
                </p>
              )}
            </div>
          )}

          <VoiceCartControl
            products={products}
            language={language}
            onExecuteCommand={handleVoiceCommand}
          />

          {/* Cart Item List with discrete Aisle and Shelf Badges & Promo Savings */}
          {cart && cart.items.length > 0 ? (
            <div className="space-y-2.5">
              {cart.items.map((item) => {
                const isFav = favourites.includes(item.barcode) || favourites.includes(item.productId);
                const totalItemSaving = Math.max(
                  0,
                  (item.originalBasePrice - item.lockedPrice) * item.quantity
                );
                const canModifyItem =
                  !cart.isSharedCart || (item.addedByUserId || cart.shopperId) === currentCallerId;
                const queuedQty = pendingQueuedByBarcode[item.barcode] || 0;
                const isPendingOfflineSync =
                  queuedQty > 0 || pendingQueuedItemIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-start justify-between">
                      <div className="pr-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                          {item.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 mt-1">
                          <span className="font-mono tabular-nums">{item.barcode}</span>
                          <span>·</span>
                          <span className="flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300">
                            <MapPin className="w-3 h-3 text-slate-400" aria-hidden="true" />
                            {formatAisleDisplayLabel(item.aisle) || item.category || t.otherAisleGroup}
                            {item.shelf ? ` · ${t.shelfWord} ${item.shelf}` : ''}
                          </span>
                          {(cart.isSharedCart || item.addedByName) && item.addedByName && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 font-semibold">
                              {t.sharedCartAddedBy} {item.addedByName}
                            </span>
                          )}
                        </div>
                        {isPendingOfflineSync && (
                          <div className="mt-1.5">
                            <span
                              data-testid="cart-item-pending-offline-badge"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[10px] font-bold"
                            >
                              <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>
                                {t.pendingOfflineSyncBadge}
                                {queuedQty > 0
                                  ? ` (${t.pendingOfflineQtyTag.replace('{n}', String(queuedQty))})`
                                  : ''}
                              </span>
                            </span>
                          </div>
                        )}
                        {(item.promoName || totalItemSaving > 0) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {item.promoName && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded">
                                <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                                {item.promoName}
                              </span>
                            )}
                            {totalItemSaving > 0 && (
                              <span className="inline-block text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/50 px-1.5 py-0.5 rounded">
                                {t.promoSavingBadge.replace('{n}', totalItemSaving.toLocaleString())}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                          KES {item.effectiveTotal.toLocaleString()}
                        </p>
                        <p className="text-[10px] text-slate-400 tabular-nums">
                          KES {item.lockedPrice}
                        </p>
                      </div>
                    </div>

                    {/* Quantity Stepper, Favourite & Delete (>= 44px touch targets) */}
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] text-slate-400 italic">
                        {canModifyItem ? t.priceLockedAtScan : t.sharedCartOwnItemsOnlyHint}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleFavourite(item.productId, item.barcode)}
                          aria-label={isFav ? t.removeFromFavourites : t.addToFavourites}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl transition"
                        >
                          <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-500' : ''}`} />
                        </button>

                        {canModifyItem ? (
                          <>
                            <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800">
                              <button
                                type="button"
                                onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                                aria-label={`Decrease quantity for ${item.name}`}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-600 hover:text-slate-900 dark:text-slate-300"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-8 text-center text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                                aria-label={`Increase quantity for ${item.name}`}
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-600 hover:text-slate-900 dark:text-slate-300"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleUpdateQuantity(item.id, 0)}
                              aria-label={`${t.delete} ${item.name}`}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-rose-600 transition rounded-xl"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <span className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold font-mono text-slate-600 dark:text-slate-300">
                            × {item.quantity}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Coupon & Promo Code Entry Box */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="shopper-coupon-code-input"
                    className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5"
                  >
                    <Ticket className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>{t.couponCodeLabel}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsCouponScannerOpen(true)}
                    className="min-h-[36px] px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                  >
                    <QrCode className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span>{t.scanCouponBtn}</span>
                  </button>
                </div>

                {cart.appliedCouponCode ? (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-emerald-900 dark:text-emerald-100">
                        {t.couponAppliedLabel}:{' '}
                        <span className="font-mono">{cart.appliedCouponCode}</span>
                      </p>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                        {(cart.couponDiscountKes || 0) > 0 && `- KES ${(cart.couponDiscountKes || 0).toLocaleString()} `}
                        {(cart.couponBonusPoints || 0) > 0 && `+${cart.couponBonusPoints} ${t.loyaltyPointsUnit}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isApplyingCoupon}
                      onClick={() => void handleRemoveCoupon()}
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold shrink-0"
                    >
                      {t.removeCouponBtn}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      id="shopper-coupon-code-input"
                      type="text"
                      maxLength={16}
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder={t.couponCodePlaceholder}
                      className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono font-bold uppercase text-slate-900 dark:text-white focus:outline-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={isApplyingCoupon}
                      onClick={() => void handleApplyCoupon()}
                      className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shrink-0 transition"
                    >
                      {t.applyCouponBtn}
                    </button>
                  </div>
                )}

                {couponError && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    {couponError}
                  </p>
                )}

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t.couponTillNotice}
                </p>
              </div>

              {/* Running Total Card & Finish Button */}
              <div className="p-4 rounded-3xl bg-slate-900 text-white shadow-xl space-y-3 mt-4">
                <div className="space-y-1.5 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>{t.subtotal}</span>
                    <span className="font-mono tabular-nums">KES {cart.subtotal.toLocaleString()}</span>
                  </div>
                  {(cart.promoDiscountTotal ?? cart.totalDiscount) > 0 && (
                    <div className="flex justify-between text-emerald-400 font-semibold">
                      <span>{t.promoSavings}</span>
                      <span className="font-mono tabular-nums">
                        - KES {(cart.promoDiscountTotal ?? (cart.totalDiscount - (cart.couponDiscountKes || 0))).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {cart.appliedCouponCode && (cart.couponDiscountKes || 0) > 0 && (
                    <div className="flex justify-between text-emerald-400 font-semibold">
                      <span>{t.couponAppliedLabel} ({cart.appliedCouponCode})</span>
                      <span className="font-mono tabular-nums">- KES {(cart.couponDiscountKes || 0).toLocaleString()}</span>
                    </div>
                  )}
                  {cart.appliedCouponCode && (cart.couponBonusPoints || 0) > 0 && (
                    <div className="flex justify-between text-amber-300 font-semibold">
                      <span>{t.couponBonusPointsLine}</span>
                      <span className="font-mono tabular-nums">+{cart.couponBonusPoints} {t.loyaltyPointsUnit}</span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between gap-2 text-base font-black text-white pt-2 border-t border-slate-800">
                    <div>
                      <span>{t.finalPayable}</span>
                      {hasOfflinePendingChanges && (
                        <span className="block text-[10px] font-semibold text-amber-300">
                          ({t.estimatedUntilSynced})
                        </span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-emerald-400">
                      KES {cart.finalTotal.toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="text-[10px] text-slate-400 text-center leading-relaxed space-y-1">
                  <p>{t.checkoutNotice}</p>
                  <p className="text-slate-300">{t.neutralTillPendingMsg}</p>
                  <p className="text-emerald-300/90">{t.couponTillNotice}</p>
                </div>

                <div className="space-y-2">
                  {isCartOwner ? (
                    <button
                      type="button"
                      onClick={() => setShowFinishConfirmModal(true)}
                      className="w-full min-h-[48px] rounded-2xl bg-emerald-500 hover:bg-emerald-600 active:scale-98 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-emerald-500/20"
                    >
                      <CheckCircle className="w-4 h-4" aria-hidden="true" />
                      <span>{t.finishShoppingBtn}</span>
                    </button>
                  ) : (
                    <div className="p-3 rounded-2xl bg-slate-800/80 border border-slate-700 text-center space-y-2">
                      <p className="text-[11px] text-slate-300">
                        {t.sharedCartPointsOwnerOnlyHint}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleLeaveSharedCart()}
                        className="w-full min-h-[44px] rounded-xl border border-rose-500/40 text-rose-300 hover:bg-rose-950/40 font-semibold text-xs flex items-center justify-center gap-1.5"
                      >
                        <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t.sharedCartLeaveBtn}</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleShowTillQr}
                    className="w-full min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-xs flex items-center justify-center gap-2 border border-slate-700 transition"
                  >
                    <QrCode className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>{t.showTillQrBtn}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : pendingUnlistedCartScans.length > 0 ? (
            <div className="space-y-2.5">
              <p className="text-xs font-extrabold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t.pendingOfflineScansSectionTitle}</span>
              </p>
              {pendingUnlistedCartScans.map((pending) => (
                <div
                  key={`cart-pending-only-${pending.barcode}`}
                  data-testid="cart-item-pending-offline-badge"
                  className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 shadow-xs space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {pending.productName || pending.barcode}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {pending.barcode} · ×{pending.quantity}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[10px] font-bold shrink-0">
                      <WifiOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{t.pendingOfflineSyncBadge}</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-900 dark:text-amber-200">
                    {t.pendingOfflineWaitingCatalogNote}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
              <EmptyCartIllustration className="w-32 h-24" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t.emptyCartTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                {t.emptyCartDesc}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('scan')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs transition"
                >
                  {t.startScanningBtn}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSharedCartError(null);
                    setShowSharedCartModal(true);
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold text-xs inline-flex items-center gap-1.5 transition"
                >
                  <UserPlus className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  <span>{t.sharedCartJoinBtn}</span>
                </button>
              </div>
            </div>
          )}

          {cart && cart.items.length > 0 && pendingUnlistedCartScans.length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-xs font-extrabold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t.pendingOfflineScansSectionTitle}</span>
              </p>
              {pendingUnlistedCartScans.map((pending) => (
                <div
                  key={`cart-pending-extra-${pending.barcode}`}
                  data-testid="cart-item-pending-offline-badge"
                  className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 shadow-xs space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {pending.productName || pending.barcode}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {pending.barcode} · ×{pending.quantity}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[10px] font-bold shrink-0">
                      <WifiOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{t.pendingOfflineSyncBadge}</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-900 dark:text-amber-200">
                    {t.pendingOfflineWaitingCatalogNote}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PRICE CHECK & COMPARE VIEW (Signed-in Shopper Only) */}
      {branch && activeTab === 'price_check' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setActiveTab('scan')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition shadow-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t.backLabel}</span>
            </button>
          </div>
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center gap-3">
            <Tag className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                {t.priceCheckMode}
              </p>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                {t.priceCheckDesc}
              </p>
            </div>
          </div>

          {!user || user.role !== 'shopper' || !token ? (
            <div className="p-7 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
              <EmptySearchIllustration className="w-28 h-20" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t.priceCheckMode}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                {t.priceCheckSignInRequired}
              </p>
              {onRequestSignIn && (
                <button
                  type="button"
                  onClick={onRequestSignIn}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-sm"
                >
                  {t.receiptSignInBtn}
                </button>
              )}
            </div>
          ) : (
            <>
              <BarcodeScanner
                onScan={handleBarcodeScanned}
                isPriceCheckMode={true}
                onTogglePriceCheckMode={() => setActiveTab('scan')}
                onOpenManualInput={() => setIsManualModalOpen(true)}
                sampleBarcodes={products.map((p) => ({
                  name: p.name,
                  barcode: p.barcode,
                  price: p.effectivePrice,
                }))}
              />

              <RecentScans
                items={recentScans}
                onAddToCart={(bc) => void addBarcodeToCart(bc, 1)}
                onPriceCheck={(bc) => void runPriceCheckLookup(bc)}
                onClear={clearRecentScans}
                pendingQueuedBarcodes={pendingQueuedByBarcode}
                pendingUnlistedScans={pendingUnlistedRecentScans}
              />
            </>
          )}
        </div>
      )}

      {/* TAB 4: SHOPPING LISTS & FAVOURITES (PHASE 2) */}
      {branch && activeTab === 'lists' && (
        <div className="space-y-4">
          <div>
            <button
              type="button"
              onClick={() => setActiveTab('scan')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition shadow-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t.backLabel}</span>
            </button>
          </div>
          {/* Subtabs: Lists vs Favourites */}
          <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
            <button
              onClick={() => setListsSubTab('lists')}
              className={`flex-1 py-2 text-xs font-bold rounded-xl transition ${
                listsSubTab === 'lists'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {t.shoppingLists}
            </button>
            <button
              onClick={() => setListsSubTab('favourites')}
              className={`flex-1 py-2 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 ${
                listsSubTab === 'favourites'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500" />
              <span>{t.favourites} ({favourites.length})</span>
            </button>
          </div>

          {/* Subtab Content: Favourites */}
          {listsSubTab === 'favourites' && (
            <div className="space-y-3">
              {favouriteProducts.length > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleAddFavouritesToList()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shadow-xs"
                  >
                    <ListChecks className="w-4 h-4" aria-hidden="true" />
                    <span>{t.addFavouritesToListBtn}</span>
                  </button>
                </div>
              )}

              {favouriteProducts.length > 0 ? (
                favouriteProducts.map((p) => (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {p.name}
                      </p>
                      <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                        <span className="font-mono">{p.barcode}</span>
                        <span>·</span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {t.aisleWord} {p.aisle || '—'} · {t.shelfWord} {p.shelf || '—'}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-emerald-600 mt-1 tabular-nums">
                        KES {p.effectivePrice.toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleFavourite(p.id, p.barcode)}
                        aria-label={t.removeFromFavourites}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center text-rose-500 hover:bg-rose-50 rounded-xl"
                      >
                        <Heart className="w-4 h-4 fill-rose-500" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBarcodeScanned(p.barcode)}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition"
                      >
                        {t.addToCart}
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <Heart className="w-10 h-10 text-slate-300 mx-auto" />
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">{t.noFavouritesYet}</h4>
                  <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                    {t.noFavouritesDesc}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Subtab Content: Shopping Lists */}
          {listsSubTab === 'lists' && (
            <div className="space-y-4">
              {/* Join Shared List by Code */}
              <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{t.joinSharedList}</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinShareCode}
                    onChange={(e) => setJoinShareCode(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleJoinSharedList();
                      }
                    }}
                    placeholder={t.enterShareCode}
                    className="flex-1 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono uppercase focus:outline-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleJoinSharedList()}
                    disabled={!joinShareCode.trim()}
                    className="px-3.5 h-9 rounded-xl bg-slate-900 dark:bg-slate-700 disabled:opacity-40 text-white text-xs font-semibold hover:bg-slate-800 transition shrink-0"
                  >
                    {t.joinListBtn}
                  </button>
                </div>
              </div>

              {listNotice && (
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{listNotice}</span>
                </div>
              )}

              {buyAgainUnavailable.length > 0 && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                      {t.buyAgainUnavailableNotice}
                    </span>
                    <button
                      type="button"
                      onClick={() => setBuyAgainUnavailable([])}
                      aria-label={t.closeLabel}
                      className="p-1 rounded-lg hover:bg-amber-200/40"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <ul className="list-disc pl-5 text-[11px] space-y-0.5">
                    {buyAgainUnavailable.map((name, i) => (
                      <li key={i}>
                        {name} — <span className="font-semibold italic">{t.buyAgainNotAvailable}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {listError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{listError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setListError(null)}
                    aria-label={t.closeLabel}
                    className="p-0.5 text-rose-500 hover:text-rose-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Selector + Create New List */}
              <div className="flex items-center justify-between gap-2">
                {shoppingLists.length > 0 ? (
                  <select
                    value={selectedList?.id || ''}
                    onChange={(e) => {
                      const found = shoppingLists.find((l) => l.id === e.target.value);
                      if (found) {
                        setSelectedList(found);
                        setConfirmDeleteListId(null);
                        setListError(null);
                      }
                    }}
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    {shoppingLists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title} ({l.items.length} items) · {l.shareCode}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs text-slate-500 font-medium">{t.shoppingLists}</span>
                )}

                <button
                  type="button"
                  onClick={() => openCreateListModal()}
                  className="py-2.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.createList}</span>
                </button>
              </div>

              {selectedList ? (() => {
                const isOwner = selectedList.userId === currentCallerId;
                const canUserEdit = isOwner || selectedList.canEdit;
                const collabCount = selectedList.collaboratorIds?.length || 0;

                return (
                  <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
                    {/* List Header & Share code */}
                    <div className="space-y-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {selectedList.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                            <span className="font-mono text-slate-500">
                              {t.shareCode}: <strong className="text-emerald-600">{selectedList.shareCode}</strong>
                            </span>
                            {selectedList.sourceType === 'previous_purchase' && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold">
                                {t.createFromPastPurchase}
                              </span>
                            )}
                            {selectedList.sourceType === 'product_history' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-semibold">
                                {t.createFromProductHistory}
                              </span>
                            )}
                            <span
                              className={`px-1.5 py-0.5 rounded font-semibold flex items-center gap-1 ${
                                selectedList.canEdit
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {selectedList.canEdit ? (
                                <Unlock className="w-2.5 h-2.5" />
                              ) : (
                                <Lock className="w-2.5 h-2.5" />
                              )}
                              {selectedList.canEdit ? t.editableSharedList : t.viewOnlyList}
                            </span>
                            {collabCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-1">
                                <Users className="w-2.5 h-2.5" />
                                +{collabCount}
                              </span>
                            )}
                          </div>
                        </div>

                        {isOwner && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={handleToggleListCanEdit}
                              title={selectedList.canEdit ? t.editableSharedList : t.viewOnlyList}
                              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              {selectedList.canEdit ? (
                                <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Lock className="w-3.5 h-3.5 text-amber-600" />
                              )}
                            </button>
                            {confirmDeleteListId === selectedList.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteList(selectedList.id)}
                                  className="px-2 py-1.5 rounded-xl bg-rose-600 text-white text-[10px] font-bold"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteListId(null)}
                                  className="p-1.5 rounded-xl border border-slate-200 text-slate-500 text-[10px]"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteListId(selectedList.id)}
                                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 hover:border-rose-200"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="py-1 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold tabular-nums">
                          {t.listItemsFoundProgress
                            .replace('{found}', String(selectedListProgress.found))
                            .replace('{total}', String(selectedListProgress.total))}
                        </span>

                        <button
                          type="button"
                          onClick={async () => {
                            const text = buildShoppingListShareText(selectedList, t.shoppingLists);
                            const outcome = await shareTextViaWebShare(selectedList.title, text);
                            if (outcome === 'fallback') {
                              setWhatsAppListFallbackHref(buildWhatsAppShareUrl(text));
                            }
                          }}
                          className="min-h-[44px] py-1.5 px-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 text-xs flex items-center gap-1.5 font-semibold"
                        >
                          <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t.shareWhatsAppBtn}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const url = `${window.location.origin}/#list=${selectedList.shareCode}`;
                            navigator.clipboard?.writeText(url);
                            setCopyShareSuccess(t.linkCopied);
                            setTimeout(() => setCopyShareSuccess(null), 3000);
                          }}
                          className="min-h-[44px] py-1.5 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs flex items-center gap-1 font-semibold"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t.shareLink}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setListSortByAisle(!listSortByAisle)}
                          className={`min-h-[44px] py-1.5 px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 border transition ${
                            listSortByAisle
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                          title="Group and sort items by aisle or category"
                        >
                          <ArrowUpDown className="w-3.5 h-3.5" />
                          <span>{t.sortByAisle}</span>
                        </button>

                        {canUserEdit && productHistory.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              loadProductHistory();
                              setImportHistoryBarcodes([]);
                              setShowImportHistoryModal(true);
                            }}
                            className="min-h-[44px] py-1.5 px-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>{t.importFromHistory}</span>
                          </button>
                        )}

                        {favouriteProducts.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleAddFavouritesToList()}
                            className="min-h-[44px] py-1.5 px-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-1"
                          >
                            <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                            <span>{t.addFavouritesToListBtn}</span>
                          </button>
                        )}
                      </div>

                      {whatsAppListFallbackHref && (
                        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="text-emerald-800 dark:text-emerald-200 font-medium">
                            {t.shareListPrivacyHint}
                          </span>
                          <a
                            href={whatsAppListFallbackHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => setWhatsAppListFallbackHref(null)}
                            className="min-h-[44px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{t.shareWhatsAppBtn}</span>
                          </a>
                        </div>
                      )}
                    </div>

                    {copyShareSuccess && (
                      <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{copyShareSuccess}</span>
                      </div>
                    )}

                    {/* Add typed item OR pick from branch products (editable lists only) */}
                    {canUserEdit ? (
                      <div className="space-y-2">
                        <label
                          htmlFor="add-list-item-input"
                          className="text-xs font-bold text-slate-700 dark:text-slate-300"
                        >
                          {t.addItemToList}
                        </label>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleAddTypedItemToList(searchItemForList);
                          }}
                          className="flex gap-2"
                        >
                          <input
                            id="add-list-item-input"
                            type="text"
                            value={searchItemForList}
                            onChange={(e) => setSearchItemForList(e.target.value)}
                            placeholder={t.typeOrSearchItemPlaceholder}
                            className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-emerald-500"
                          />
                          <button
                            type="submit"
                            disabled={!searchItemForList.trim()}
                            className="px-3.5 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold shrink-0 transition"
                          >
                            {t.addTypedItemBtn}
                          </button>
                        </form>

                        {searchItemForList.trim() && (
                          <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
                            {products
                              .filter(
                                (p) =>
                                  p.name.toLowerCase().includes(searchItemForList.toLowerCase()) ||
                                  p.barcode.includes(searchItemForList.trim())
                              )
                              .slice(0, 6)
                              .map((p) => (
                                <button
                                  type="button"
                                  key={p.id}
                                  onClick={() => {
                                    void handleAddItemToCurrentList(p);
                                    setSearchItemForList('');
                                  }}
                                  className="w-full p-2.5 flex items-center justify-between text-xs hover:bg-slate-50 dark:hover:bg-slate-800 text-left"
                                >
                                  <div>
                                    <p className="font-semibold text-slate-900 dark:text-white">{p.name}</p>
                                    <p className="text-[10px] text-slate-400">
                                      {formatAisleDisplayLabel(p.aisle) || p.category || t.otherAisleGroup}
                                      {p.shelf ? ` · Shelf ${p.shelf}` : ''}
                                    </p>
                                  </div>
                                  <span className="font-mono text-emerald-600 font-bold">
                                    KES {p.effectivePrice}
                                  </span>
                                </button>
                              ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{t.viewOnlyList}</span>
                      </div>
                    )}

                    {/* Checkable items grouped by Aisle / Category / Other */}
                    <div className="space-y-3">
                      {selectedList.items.length === 0 ? (
                        <div className="p-6 text-center rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-400">
                          {t.typeOrSearchItemPlaceholder}
                        </div>
                      ) : (
                        groupedListSections.map((group) => (
                          <div key={group.groupLabel || 'all-items'} className="space-y-1.5">
                            {group.groupLabel && (
                              <div className="flex items-center justify-between px-1">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-emerald-600 shrink-0" aria-hidden="true" />
                                  <span>{group.groupLabel}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 tabular-nums">
                                  {group.items.filter((i) => i.completed).length}/{group.items.length}
                                </span>
                              </div>
                            )}

                            {group.items.map((it) => {
                              const aisleText = formatAisleDisplayLabel(it.aisle);
                              return (
                                <div
                                  key={it.id}
                                  className={`p-3 rounded-2xl border transition flex items-center justify-between gap-2 ${
                                    it.completed
                                      ? 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 opacity-65'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-xs'
                                  }`}
                                >
                                  <div
                                    onClick={() => void handleToggleListItemDone(it.id)}
                                    className={`flex items-center gap-2.5 min-w-0 flex-1 ${
                                      canUserEdit ? 'cursor-pointer' : ''
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={it.completed}
                                      onChange={() => {}}
                                      aria-label={it.productName}
                                      className="w-4 h-4 rounded text-emerald-600 pointer-events-none shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <p
                                        className={`text-xs font-bold truncate ${
                                          it.completed
                                            ? 'line-through text-slate-400'
                                            : 'text-slate-900 dark:text-white'
                                        }`}
                                      >
                                        {it.productName}
                                      </p>
                                      {(aisleText || it.shelf || it.category) && (
                                        <p className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5 font-medium truncate">
                                          <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                                          <span>
                                            {aisleText || it.category}
                                            {it.shelf ? ` · Shelf ${it.shelf}` : ''}
                                          </span>
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    {canUserEdit ? (
                                      <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden bg-slate-50 dark:bg-slate-800">
                                        <button
                                          type="button"
                                          onClick={() => void handleUpdateListItemQuantity(it.id, it.quantity - 1)}
                                          className="w-6 h-6 flex items-center justify-center text-slate-600 dark:text-slate-300"
                                        >
                                          <Minus className="w-3 h-3" />
                                        </button>
                                        <span className="w-6 text-center text-[11px] font-bold font-mono tabular-nums">
                                          {it.quantity}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => void handleUpdateListItemQuantity(it.id, it.quantity + 1)}
                                          className="w-6 h-6 flex items-center justify-center text-slate-600 dark:text-slate-300"
                                        >
                                          <Plus className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] font-mono font-semibold text-slate-500">
                                        x{it.quantity}
                                      </span>
                                    )}

                                    {(it.estimatedPrice || 0) > 0 && (
                                      <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-300 min-w-[58px] text-right tabular-nums">
                                        KES {((it.estimatedPrice || 0) * it.quantity).toLocaleString()}
                                      </span>
                                    )}

                                    {canUserEdit && (
                                      <button
                                        type="button"
                                        onClick={() => void handleUpdateListItemQuantity(it.id, 0)}
                                        className="p-1 text-slate-400 hover:text-rose-600"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ))
                      )}
                    </div>

                    {/* Convert List to Cart Banner */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] text-slate-400 uppercase tracking-wider">{t.expectedTotal}</p>
                        <p className="text-base font-black text-emerald-600 tabular-nums">
                          KES {listExpectedTotal.toLocaleString()}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleConvertListToCart(selectedList.id)}
                        disabled={selectedList.items.length === 0}
                        className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition active:scale-95"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        <span>{t.convertListToCart}</span>
                      </button>
                    </div>
                  </div>
                );
              })() : (
                <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
                  <ListChecks className="w-10 h-10 text-emerald-500 mx-auto" />
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">{t.shoppingLists}</h4>
                    <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                      {t.createFromPastPurchase} · {t.createFromProductHistory} · {t.joinSharedList}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCreateListModal()}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.createList}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: PAST RECEIPTS & HISTORY VIEW (Accessible to logged-in shoppers even before branch picker) */}
      {activeTab === 'history' && (
        <div className="space-y-5">
          <div>
            <button
              type="button"
              onClick={() => setActiveTab('scan')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition shadow-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t.backLabel}</span>
            </button>
          </div>
          <div className="portal-banner-surface relative overflow-hidden p-5 rounded-3xl shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <PortalBackgroundImage portal="shopper" variant="banner" />
            <div className="relative z-10">
              <div className="flex items-center gap-2">
                <ReceiptText className="w-5 h-5 text-emerald-200" />
                <h2 className="text-lg font-extrabold text-white">
                  {t.pastReceiptsTitle}
                </h2>
              </div>
              <p className="text-xs text-emerald-100 mt-0.5">
                {t.pastReceiptsSubtitle}
              </p>
            </div>
            {user && (history.length > 0 || receipts.length > 0) && (
              <button
                type="button"
                onClick={() => openCreateListModal('previous_purchase', (receipts[0] || history[0])?.id)}
                className="relative z-10 self-start sm:self-auto py-2 px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5 transition"
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>{t.createList}</span>
              </button>
            )}
          </div>

          {!user ? (
            <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
              <EmptySearchIllustration className="w-28 h-20" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t.pastReceiptsTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                {t.receiptsSignInRequired}
              </p>
              {onRequestSignIn && (
                <button
                  type="button"
                  onClick={onRequestSignIn}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-sm"
                >
                  {t.receiptSignInBtn}
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Search Past Receipts */}
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    value={receiptSearch}
                    onChange={(e) => setReceiptSearch(e.target.value)}
                    placeholder={t.receiptSearchPlaceholder}
                    className="w-full h-10 pl-10 pr-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-emerald-500 shadow-xs"
                  />
                </div>
                {usingOfflineReceiptsCache && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5 px-1">
                    <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t.receiptOfflineSavedBadge}</span>
                  </p>
                )}
              </div>

              {/* Completed Transaction Summaries */}
              <div className="space-y-3">
                {isLoadingReceipts && receipts.length === 0 ? (
                  <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    {t.loadingReceipts}
                  </div>
                ) : (() => {
                  const q = receiptSearch.trim().toLowerCase();
                  const filteredReceipts = receipts.filter((r) => {
                    if (!q) return true;
                    return (
                      r.shortCode.toLowerCase().includes(q) ||
                      r.supermarketName.toLowerCase().includes(q) ||
                      r.branchName.toLowerCase().includes(q) ||
                      r.items.some((it) => it.name.toLowerCase().includes(q))
                    );
                  });

                  if (filteredReceipts.length === 0) {
                    return (
                      <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                        <EmptySearchIllustration className="w-28 h-20" />
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          {t.receiptEmptyTitle}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                          {t.receiptEmptyDesc}
                        </p>
                      </div>
                    );
                  }

                  return filteredReceipts.map((r) => {
                    const isExpanded = !!expandedReceiptIds[r.id];
                    const timestamp = r.verifiedAt || r.updatedAt || r.createdAt;
                    const includeCartCode = Boolean(receiptIncludeCartCodeMap[r.id]);
                    const whatsAppFallbackHref = whatsAppReceiptFallbackMap[r.id];
                    const pdfMsg = receiptPdfMessageMap[r.id];

                    return (
                      <article
                        key={r.id}
                        className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md">
                                {r.shortCode}
                              </span>
                              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                {r.status}
                              </span>
                            </div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-1 truncate">
                              {r.supermarketName} — {r.branchName}
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {new Date(timestamp).toLocaleDateString()} ·{' '}
                              {new Date(timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              · {r.itemCount} {t.itemsCount}
                            </p>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              {t.totalSpent}
                            </p>
                            <p className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                              KES {r.finalTotal.toLocaleString()}
                            </p>
                            {r.totalDiscount > 0 && (
                              <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                                - KES {r.totalDiscount.toLocaleString()} {t.savedLabel}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 rounded-xl border border-slate-100 dark:border-slate-800">
                          <span>{t.receiptNoPaymentNote}</span>
                          {r.verifiedByName && (
                            <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                              <UserCheck className="w-3 h-3 text-emerald-600" />
                              {t.receiptVerifiedBy}: {r.verifiedByName}
                            </span>
                          )}
                        </div>

                        {r.loyaltyHoldStatus === 'held' && (
                          <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                            {t.neutralLoyaltyPendingMsg}
                          </div>
                        )}

                        {/* Collapsible Line Items */}
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReceiptIds((prev) => ({
                                ...prev,
                                [r.id]: !prev[r.id],
                              }))
                            }
                            className="w-full min-h-[44px] py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition"
                          >
                            <span>
                              {isExpanded ? t.receiptHideItems : t.receiptShowItems} ({r.items.length})
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>

                          {isExpanded && (
                            <div className="mt-2 text-xs text-slate-700 dark:text-slate-300 divide-y divide-slate-100 dark:divide-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
                              {r.items.map((it, idx) => (
                                <div key={idx} className="py-1.5 flex justify-between gap-2 text-[11px]">
                                  <span className="truncate">
                                    {it.quantity}x {it.name}
                                  </span>
                                  <span className="font-mono font-semibold text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                                    KES {it.effectiveTotal.toLocaleString()}
                                  </span>
                                </div>
                              ))}
                              <div className="pt-2 mt-1 flex justify-between text-xs font-bold text-slate-900 dark:text-white">
                                <span>{t.subtotal}</span>
                                <span className="font-mono tabular-nums">
                                  KES {r.subtotal.toLocaleString()}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* WhatsApp & On-Device PDF Options */}
                        <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                          <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={includeCartCode}
                              onChange={(e) =>
                                setReceiptIncludeCartCodeMap((prev) => ({
                                  ...prev,
                                  [r.id]: e.target.checked,
                                }))
                              }
                              className="w-4 h-4 rounded text-emerald-600"
                            />
                            <span>{t.shareIncludeCartCodeLabel}</span>
                          </label>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {t.receiptPdfDisclaimer}
                          </p>
                          {whatsAppFallbackHref && (
                            <a
                              href={whatsAppFallbackHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[44px] w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>{t.shareWhatsAppBtn}</span>
                            </a>
                          )}
                          {pdfMsg && (
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              {pdfMsg}
                            </p>
                          )}
                        </div>

                        {/* Actions (>= 44px touch targets) */}
                        <div className="pt-1 flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const shareText = buildCartShareText(r, {
                                includeCartCode,
                                branchLabel: t.activeStore,
                                totalLabel: t.goodbyeFinalTotalLabel,
                                cartCodeLabel: t.cartCodeLabel,
                                noPaymentNote: t.receiptPdfDisclaimer,
                              });
                              const outcome = await shareTextViaWebShare(
                                `${r.supermarketName} — ${r.branchName}`,
                                shareText
                              );
                              if (outcome === 'fallback') {
                                setWhatsAppReceiptFallbackMap((prev) => ({
                                  ...prev,
                                  [r.id]: buildWhatsAppShareUrl(shareText),
                                }));
                              }
                            }}
                            className="min-h-[44px] py-2 px-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95"
                          >
                            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t.shareWhatsAppBtn}</span>
                          </button>

                          <button
                            type="button"
                            disabled={downloadingReceiptId === r.id}
                            onClick={async () => {
                              setDownloadingReceiptId(r.id);
                              let receiptPayload: CartReceiptData | null = null;
                              if (navigator.onLine && !r.id.startsWith('offline-cart-')) {
                                try {
                                  const res = await fetch(
                                    `/api/shopper/carts/${encodeURIComponent(r.id)}/receipt`,
                                    { headers: getGuestHeaders() }
                                  );
                                  if (res.ok) {
                                    receiptPayload = (await res.json()) as CartReceiptData;
                                  }
                                } catch {
                                  // Offline fallback uses server-cached TransactionReceipt on device
                                }
                              }
                              downloadReceiptPdfFile(
                                receiptPayload || receiptFromTransactionReceipt(r)
                              );
                              setReceiptPdfMessageMap((prev) => ({
                                ...prev,
                                [r.id]: t.receiptPdfSavedMsg,
                              }));
                              setDownloadingReceiptId(null);
                            }}
                            className="min-h-[44px] py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                          >
                            <FileDown className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                            <span>
                              {downloadingReceiptId === r.id
                                ? t.receiptPdfDownloading
                                : t.saveReceiptPdfBtn}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSummaryCardCart(r)}
                            className="min-h-[44px] py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95"
                          >
                            <Share2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                            <span>{t.summaryCardBtn}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBuyingAgainId === r.id}
                            onClick={() => void handleBuyAgainFromReceipt(r)}
                            className="min-h-[44px] py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition active:scale-95"
                          >
                            <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t.buyAgainBtn}</span>
                          </button>

                          {branch && (
                            <button
                              type="button"
                              onClick={() => handleReAddPastCart(r.id)}
                              className="min-h-[44px] py-2 px-3.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition active:scale-95"
                            >
                              <RotateCcw className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                              <span>{t.reAddCart}</span>
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  });
                })()}
              </div>

              {/* Product History Quick Shared-List Builder */}
              {productHistory.length > 0 && (
                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <History className="w-4 h-4 text-emerald-600" />
                        <span>{t.createFromProductHistory}</span>
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">{t.selectHistoryProducts}</p>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setQuickHistorySelection(productHistory.map((p) => p.barcode))}
                        className="text-emerald-600 hover:underline"
                      >
                        {t.selectAllItems}
                      </button>
                      {quickHistorySelection.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setQuickHistorySelection([])}
                          className="text-slate-400 hover:text-slate-600"
                        >
                          {t.clearSelection}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {productHistory.map((ph) => {
                      const selected = quickHistorySelection.includes(ph.barcode);
                      return (
                        <label
                          key={ph.barcode}
                          className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 cursor-pointer transition ${
                            selected
                              ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => {
                                setQuickHistorySelection((prev) =>
                                  prev.includes(ph.barcode)
                                    ? prev.filter((b) => b !== ph.barcode)
                                    : [...prev, ph.barcode]
                                );
                              }}
                              className="w-4 h-4 rounded text-emerald-600 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {ph.name}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                {t.boughtTimes} {ph.purchaseCount}x · Aisle {ph.aisle}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-mono font-bold text-emerald-600 shrink-0 tabular-nums">
                            KES {ph.currentBranchPrice.toLocaleString()}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={quickHistorySelection.length === 0}
                    onClick={() =>
                      openCreateListModal(
                        'product_history',
                        undefined,
                        quickHistorySelection,
                        `My Restock (${quickHistorySelection.length} items)`
                      )
                    }
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>
                      {t.savePurchaseAsList} ({quickHistorySelection.length})
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 6: MERCHANDISE REWARDS & POINTS LEDGER */}
      {activeTab === 'rewards' && (
        <ShopperRewardsView
          user={user}
          token={token}
          activeBranch={branch}
          loyaltySummary={loyaltySummary}
          onRefreshLoyalty={loadLoyaltyPoints}
          onRequestSignIn={onRequestSignIn}
          onBack={() => setActiveTab('scan')}
        />
      )}

      {/* ShopperView Footer: Device Battery Charge Status & Mobile Bottom Nav */}
      <footer
        aria-label={t.batteryStatusLabel}
        className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-[env(safe-area-inset-bottom,0px)]"
      >
        <BatteryStatus />
        <BottomNav
          activeTab={activeTab}
          onTabChange={setActiveTab}
          cartItemCount={totalItemCount}
          cartRunningTotal={cart?.finalTotal || 0}
        />
      </footer>

      {/* Modal: Create New Shared Shopping List (Blank, Previous Purchase, or Product History) */}
      {showCreateListModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.createList}</h3>
              <button
                type="button"
                onClick={() => setShowCreateListModal(false)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4">

            {/* Source Mode Tabs */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setCreateListMode('previous_purchase');
                  setListError(null);
                }}
                className={`py-2 px-1.5 rounded-xl text-[11px] font-bold transition ${
                  createListMode === 'previous_purchase'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.createFromPastPurchase}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreateListMode('product_history');
                  setListError(null);
                }}
                className={`py-2 px-1.5 rounded-xl text-[11px] font-bold transition ${
                  createListMode === 'product_history'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.createFromProductHistory}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreateListMode('blank');
                  setListError(null);
                }}
                className={`py-2 px-1.5 rounded-xl text-[11px] font-bold transition ${
                  createListMode === 'blank'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.createFromBlank}
              </button>
            </div>

            <form onSubmit={handleCreateList} className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1 text-slate-700 dark:text-slate-300">
                  {t.listName}
                </label>
                <input
                  type="text"
                  required={createListMode === 'blank'}
                  value={newListTitle}
                  onChange={(e) => setNewListTitle(e.target.value)}
                  placeholder={
                    createListMode === 'previous_purchase'
                      ? 'Optional (defaults to Restock code)'
                      : createListMode === 'product_history'
                      ? 'Optional (defaults to History List)'
                      : 'e.g. Weekly Groceries, BBQ Party...'
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs focus:outline-emerald-500"
                />
              </div>

              {/* Mode 1: Previous Purchase Picker */}
              {createListMode === 'previous_purchase' && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold block text-slate-700 dark:text-slate-300">
                    {t.selectPastPurchase}
                  </label>
                  {history.length > 0 ? (
                    <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                      {history.map((h) => {
                        const isChosen = selectedSourceCartId === h.id;
                        return (
                          <label
                            key={h.id}
                            className={`block p-3 rounded-2xl border cursor-pointer transition ${
                              isChosen
                                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name="sourceCart"
                                  checked={isChosen}
                                  onChange={() => setSelectedSourceCartId(h.id)}
                                  className="text-emerald-600"
                                />
                                <div>
                                  <p className="text-xs font-bold font-mono text-slate-900 dark:text-white">
                                    {h.shortCode} · {h.items.length} {t.itemsCount}
                                  </p>
                                  <p className="text-[10px] text-slate-400">
                                    {new Date(h.createdAt).toLocaleDateString()}
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-bold text-emerald-600 tabular-nums">
                                KES {h.finalTotal.toLocaleString()}
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-500 mt-1.5 truncate">
                              {h.items.map((it) => `${it.quantity}x ${it.name}`).join(', ')}
                            </p>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-center">
                      {t.noProductHistoryYet}
                    </p>
                  )}
                </div>
              )}

              {/* Mode 2: Product History Multi-select Picker */}
              {createListMode === 'product_history' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {t.selectHistoryProducts}
                    </label>
                    {productHistory.length > 0 && (
                      <div className="flex items-center gap-2 text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setSelectedHistoryBarcodes(productHistory.map((p) => p.barcode))}
                          className="text-emerald-600 hover:underline"
                        >
                          {t.selectAllItems}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedHistoryBarcodes([])}
                          className="text-slate-400 hover:text-slate-600"
                        >
                          {t.clearSelection}
                        </button>
                      </div>
                    )}
                  </div>

                  {productHistory.length > 0 ? (
                    <>
                      <input
                        type="text"
                        value={historySearchFilter}
                        onChange={(e) => setHistorySearchFilter(e.target.value)}
                        placeholder={t.searchProductToAdd}
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                      <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                        {productHistory
                          .filter(
                            (ph) =>
                              !historySearchFilter.trim() ||
                              ph.name.toLowerCase().includes(historySearchFilter.toLowerCase()) ||
                              ph.barcode.includes(historySearchFilter.trim())
                          )
                          .map((ph) => {
                            const checked = selectedHistoryBarcodes.includes(ph.barcode);
                            return (
                              <label
                                key={ph.barcode}
                                className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 cursor-pointer transition ${
                                  checked
                                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                                    : 'border-slate-200 dark:border-slate-800'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setSelectedHistoryBarcodes((prev) =>
                                        prev.includes(ph.barcode)
                                          ? prev.filter((b) => b !== ph.barcode)
                                          : [...prev, ph.barcode]
                                      )
                                    }
                                    className="rounded text-emerald-600 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                      {ph.name}
                                    </p>
                                    <p className="text-[10px] text-slate-400">
                                      {t.boughtTimes} {ph.purchaseCount}x · Aisle {ph.aisle}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-xs font-mono font-bold text-emerald-600 shrink-0">
                                  KES {ph.currentBranchPrice}
                                </span>
                              </label>
                            );
                          })}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-center">
                      {t.noProductHistoryYet}
                    </p>
                  )}
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={newListCanEdit}
                  onChange={(e) => setNewListCanEdit(e.target.checked)}
                  className="rounded text-emerald-600"
                />
                <span>{t.allowEditing}</span>
              </label>

              {listError && (
                <p className="text-xs font-semibold text-rose-600">{listError}</p>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateListModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={
                    isCreatingList ||
                    (createListMode === 'previous_purchase' && !selectedSourceCartId) ||
                    (createListMode === 'product_history' && selectedHistoryBarcodes.length === 0)
                  }
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold"
                >
                  {t.createList}
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Import Items from Product History into Active Shared List */}
      {showImportHistoryModal && selectedList && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-emerald-600" />
                <span>{t.importFromHistory}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowImportHistoryModal(false)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pt-3 overflow-y-auto overscroll-y-contain space-y-1.5 flex-1 min-h-0">
              {productHistory.map((ph) => {
                const checked = importHistoryBarcodes.includes(ph.barcode);
                return (
                  <label
                    key={ph.barcode}
                    className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 cursor-pointer transition ${
                      checked
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setImportHistoryBarcodes((prev) =>
                            prev.includes(ph.barcode)
                              ? prev.filter((b) => b !== ph.barcode)
                              : [...prev, ph.barcode]
                          )
                        }
                        className="rounded text-emerald-600 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {ph.name}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {t.boughtTimes} {ph.purchaseCount}x · Aisle {ph.aisle}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-bold text-emerald-600 shrink-0">
                      KES {ph.currentBranchPrice}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="p-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowImportHistoryModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={importHistoryBarcodes.length === 0}
                onClick={handleImportHistoryIntoList}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 disabled:opacity-40 text-white text-xs font-semibold"
              >
                {t.importFromHistory} ({importHistoryBarcodes.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Search & Code Modal with Aisle / Shelf */}
      <ManualBarcodeModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        products={products}
        onSelectProduct={handleBarcodeScanned}
        isPriceCheckMode={activeTab === 'price_check'}
      />

      {/* Price Check & Branch Compare Modal */}
      <PriceCheckModal
        product={isPriceCheckModalOpen ? priceCheckData?.product || null : null}
        branchPrice={priceCheckData?.branchPrice || 0}
        finalPrice={priceCheckData?.finalPrice || 0}
        promotion={priceCheckData?.promotion || null}
        compareBranches={priceCheckData?.compareBranches || []}
        isOffline={isOffline}
        onClose={() => setIsPriceCheckModalOpen(false)}
        onAddToCart={(bc) => {
          void addBarcodeToCart(bc, 1);
        }}
        onAddToList={(item, resolvedPrice) => {
          void handleAddPriceCheckProductToList(item, resolvedPrice);
        }}
      />

      {/* Cart Till Checkout Code & QR Modal */}
      <CartCodeModal
        isOpen={isCartCodeModalOpen}
        onClose={() => {
          const finishedCart = cart && (cart.status === 'completed' || cart.status === 'verified');
          setIsCartCodeModalOpen(false);
          if (finishedCart) {
            void loadCart();
            if (user && token) {
              void loadReceipts();
            }
            void loadHistory();
            void loadProductHistory();
            void loadLoyaltyPoints();
          }
        }}
        cart={cart}
        onRefreshCart={loadCart}
        onOpenSummaryCard={(finishedCart) => {
          setIsCartCodeModalOpen(false);
          setSummaryCardCart(finishedCart);
          void loadLoyaltyPoints();
        }}
      />

      {/* Post-Checkout Visual & Shareable Cart Summary Card Modal */}
      <CartSummaryCardModal
        isOpen={Boolean(summaryCardCart)}
        onClose={() => {
          const shouldRefreshFreshCart =
            cart && (cart.status === 'completed' || cart.status === 'verified');
          setSummaryCardCart(null);
          if (shouldRefreshFreshCart) {
            void loadCart();
            if (user && token) {
              void loadReceipts();
            }
            void loadHistory();
            void loadProductHistory();
            void loadLoyaltyPoints();
          }
        }}
        cart={summaryCardCart}
        branchName={branch?.name}
        branchLocation={branch ? `${branch.address}, ${branch.city}` : undefined}
      />

      {/* Shopper Loyalty Points Breakdown Modal */}
      <LoyaltyPointsModal
        isOpen={isLoyaltyModalOpen}
        onClose={() => setIsLoyaltyModalOpen(false)}
        summary={loyaltySummary}
        activeSupermarketId={branch?.supermarketId}
        onOpenRewards={() => setActiveTab('rewards')}
      />

      {/* Finish Shopping Confirmation Modal (includes Unticked List Reminder & Pay-at-Till Reminder) */}
      {showFinishConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in motion-reduce:animate-none"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <h3
                  id="finish-confirm-title"
                  className="text-base font-extrabold text-slate-900 dark:text-white"
                >
                  {t.finishConfirmTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t.finishConfirmDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFinishConfirmModal(false)}
                aria-label={t.finishConfirmKeep}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cart && (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  {totalItemCount} {t.itemsCount} · <span className="font-mono">{cart.shortCode}</span>
                </span>
                <span className="font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                  KES {cart.finalTotal.toLocaleString()}
                </span>
              </div>
            )}

            {/* Gentle reminder if active list still has unticked items */}
            {selectedListProgress.unticked.length > 0 && (
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 space-y-1.5">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span>{t.forgottenItemsPromptTitle}</span>
                </p>
                <ul className="text-[11px] text-amber-900/90 dark:text-amber-100 list-disc pl-5 space-y-0.5">
                  {selectedListProgress.unticked.slice(0, 6).map((item) => (
                    <li key={item.id}>{item.productName}</li>
                  ))}
                  {selectedListProgress.unticked.length > 6 && (
                    <li className="italic">
                      +{selectedListProgress.unticked.length - 6} more
                    </li>
                  )}
                </ul>
              </div>
            )}

            {/* Explicit Pay-at-the-Till Reminder (Smart Cart does not take payment) */}
            <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 p-3 text-[11px] text-emerald-950 dark:text-emerald-200 leading-relaxed">
              {t.checkoutNotice}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                disabled={isFinishingCart}
                onClick={() => setShowFinishConfirmModal(false)}
                className="flex-1 min-h-[42px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition"
              >
                {selectedListProgress.unticked.length > 0
                  ? t.forgottenItemsContinue
                  : t.finishConfirmKeep}
              </button>
              <button
                type="button"
                disabled={isFinishingCart}
                onClick={handleConfirmFinishShopping}
                className="flex-1 min-h-[42px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold transition shadow-sm"
              >
                {isFinishingCart
                  ? t.finishingCartProgress
                  : selectedListProgress.unticked.length > 0
                  ? t.forgottenItemsFinishAnyway
                  : t.finishConfirmYes}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Shopper Account & Privacy Modal (Download Data JSON / Delete Account) */}
      <ShopperAccountModal
        isOpen={isAccountPrivacyOpen}
        onClose={() => setIsAccountPrivacyOpen(false)}
        onOpenPrivacy={() => {
          if (onOpenPrivacy) onOpenPrivacy();
          else {
            window.history.pushState({}, '', '/privacy');
            window.dispatchEvent(new PopStateEvent('popstate'));
          }
        }}
        onOpenTerms={() => {
          if (onOpenTerms) onOpenTerms();
          else {
            window.history.pushState({}, '', '/terms');
            window.dispatchEvent(new PopStateEvent('popstate'));
          }
        }}
        onAccountDeleted={() => {
          clearRecentScans();
          setCart(null);
        }}
        onOpenUnlockModal={onOpenUnlockModal}
      />

      {/* Shared Family Cart Modal (Invite QR, Code, Members & Join) */}
      {showSharedCartModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {t.sharedCartTitle}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.sharedCartMaxMembersHint}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSharedCartModal(false)}
                aria-label={t.closeLabel}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto overscroll-y-contain space-y-4 flex-1 min-h-0">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {t.sharedCartSubtitle}
              </p>

              {!user || user.role !== 'shopper' || !token ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3 text-center">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {t.sharedCartSignInRequired}
                  </p>
                  {onRequestSignIn && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowSharedCartModal(false);
                        onRequestSignIn();
                      }}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                    >
                      {t.receiptSignInBtn}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Invite / Active Share Management (Owner) */}
                  {isCartOwner && branch && (
                    <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-3">
                      {cart?.sharedInviteCode ? (
                        <>
                          <div className="flex flex-col items-center gap-2 text-center">
                            {sharedCartQrDataUrl && (
                              <img
                                src={sharedCartQrDataUrl}
                                alt={cart.sharedInviteCode}
                                className="w-40 h-40 rounded-2xl bg-white p-2 border border-slate-200"
                              />
                            )}
                            <div>
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                {t.sharedCartInviteCodeLabel}
                              </span>
                              <span className="text-xl font-black font-mono tracking-widest text-emerald-700 dark:text-emerald-300">
                                {cart.sharedInviteCode}
                              </span>
                              {cart.sharedInviteExpiresAt && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {t.sharedCartExpiresLabel}:{' '}
                                  {new Date(cart.sharedInviteExpiresAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (!cart.sharedInviteCode) return;
                                void navigator.clipboard?.writeText(cart.sharedInviteCode);
                                setCopyInviteFeedback(t.sharedCartCopyCodeBtn);
                                setTimeout(() => setCopyInviteFeedback(null), 2000);
                              }}
                              className="min-h-[44px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5"
                            >
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t.sharedCartCopyCodeBtn}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!cart.sharedInviteCode) return;
                                const url = `${window.location.origin}/?cartInvite=${encodeURIComponent(cart.sharedInviteCode)}`;
                                void navigator.clipboard?.writeText(url);
                                setCopyInviteFeedback(t.sharedCartCopyLinkBtn);
                                setTimeout(() => setCopyInviteFeedback(null), 2000);
                              }}
                              className="min-h-[44px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5"
                            >
                              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t.sharedCartCopyLinkBtn}</span>
                            </button>
                          </div>

                          {copyInviteFeedback && (
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 text-center">
                              {copyInviteFeedback} ✓
                            </p>
                          )}

                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              disabled={sharedCartBusy}
                              onClick={() => void handleRevokeOrEndSharing(false)}
                              className="flex-1 min-h-[44px] px-3 rounded-xl border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-bold"
                            >
                              {t.sharedCartRevokeInviteBtn}
                            </button>
                            {confirmEndSharing ? (
                              <div className="flex-1 flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={sharedCartBusy}
                                  onClick={() => void handleRevokeOrEndSharing(true)}
                                  className="flex-1 min-h-[44px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                                >
                                  {t.sharedCartEndSharingBtn}?
                                </button>
                                <button
                                  type="button"
                                  disabled={sharedCartBusy}
                                  onClick={() => setConfirmEndSharing(false)}
                                  className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                                >
                                  {t.cancel}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={sharedCartBusy}
                                onClick={() => setConfirmEndSharing(true)}
                                className="flex-1 min-h-[44px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                              >
                                {t.sharedCartEndSharingBtn}
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={sharedCartBusy}
                            onClick={() => void handleCreateSharedCartInvite()}
                            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 transition"
                          >
                            <UserPlus className="w-4 h-4" aria-hidden="true" />
                            <span>{t.sharedCartCreateInviteBtn}</span>
                          </button>
                          {cart?.isSharedCart && (
                            confirmEndSharing ? (
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={sharedCartBusy}
                                  onClick={() => void handleRevokeOrEndSharing(true)}
                                  className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                                >
                                  {t.sharedCartEndSharingBtn}?
                                </button>
                                <button
                                  type="button"
                                  disabled={sharedCartBusy}
                                  onClick={() => setConfirmEndSharing(false)}
                                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                                >
                                  {t.cancel}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={sharedCartBusy}
                                onClick={() => setConfirmEndSharing(true)}
                                className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-bold"
                              >
                                {t.sharedCartEndSharingBtn}
                              </button>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Active Members List */}
                  {cart?.sharedMembers && cart.sharedMembers.length > 0 && (
                    <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {t.sharedCartMembersLabel} ({cart.sharedMembers.length}/5)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {cart.sharedMembers.map((m) => (
                          <span
                            key={m.userId}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
                          >
                            <span>{m.displayName}</span>
                            {m.role === 'owner' && (
                              <span className="text-[10px] font-bold text-emerald-600">
                                ({t.sharedCartOwnerTag})
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                      {!isCartOwner && (
                        <button
                          type="button"
                          disabled={sharedCartBusy}
                          onClick={() => void handleLeaveSharedCart()}
                          className="w-full min-h-[44px] mt-1 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t.sharedCartLeaveBtn}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Join Another Family Cart by Invite Code */}
                  <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <label
                      htmlFor="shared-cart-join-input"
                      className="text-xs font-extrabold text-slate-900 dark:text-white block"
                    >
                      {t.sharedCartJoinLabel}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="shared-cart-join-input"
                        type="text"
                        maxLength={20}
                        value={sharedInviteInput}
                        onChange={(e) => setSharedInviteInput(e.target.value.toUpperCase())}
                        placeholder={t.sharedCartJoinPlaceholder}
                        className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono font-bold uppercase text-slate-900 dark:text-white focus:outline-emerald-500"
                      />
                      <button
                        type="button"
                        disabled={sharedCartBusy}
                        onClick={() => void handleJoinSharedCart()}
                        className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shrink-0"
                      >
                        {t.sharedCartJoinBtn}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t.sharedCartPointsOwnerOnlyHint}
                    </p>
                  </div>

                  {sharedCartError && (
                    <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      {sharedCartError}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Coupon Scanner Modal */}
      {isCouponScannerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Ticket className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                <span>{t.scanCouponBtn}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsCouponScannerOpen(false)}
                aria-label={t.closeLabel}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <BarcodeScanner
              onScan={(scannedCode) => {
                const cleaned = scannedCode.trim().toUpperCase();
                if (cleaned) {
                  setCouponInput(cleaned);
                  void handleApplyCoupon(cleaned);
                }
              }}
              sampleBarcodes={[]}
            />
          </div>
        </div>
      )}

      {/* Shopper Store Info Modal (scoped strictly to the selected supermarket) */}
      <StoreInfoModal
        isOpen={isStoreInfoModalOpen}
        onClose={() => setIsStoreInfoModalOpen(false)}
        initialBranch={branch}
        supermarketName={supermarket?.name}
        authHeaders={token ? { Authorization: `Bearer ${token}` } : undefined}
        onSelectBranch={(selected) => {
          setBranch(selected);
          setIsStoreInfoModalOpen(false);
        }}
      />
    </div>
  );
};
