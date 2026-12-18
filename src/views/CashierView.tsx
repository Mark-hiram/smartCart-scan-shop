// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { Cart, CartItem, Branch, Supermarket, Promotion } from '../types';
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  User,
  ShoppingBag,
  ArrowRight,
  ShieldAlert,
  Barcode,
  Package,
  Layers,
  BarChart3,
  Tag,
  Download,
  Plus,
  Image as ImageIcon,
  X,
  Camera,
  Zap,
  MapPin,
  ExternalLink,
  Users,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { CartSummaryCardModal } from '../components/CartSummaryCardModal';
import { PortalBackgroundImage } from '../components/PortalBackgroundImage';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { StoreInfoModal } from '../components/StoreInfoModal';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { triggerScanSuccessHaptic } from '../utils/haptics';
import { buildOpenStreetMapUrl } from '../utils/supermarketValidation';

export type CashierTab = 'till' | 'stock' | 'promotions' | 'reports';

interface CashierViewProps {
  requestedTabNonce?: { tab: CashierTab; nonce: number } | null;
}

export const CashierView: React.FC<CashierViewProps> = ({ requestedTabNonce }) => {
  const { user, branch, token } = useAuth();
  const { t } = useTranslation();

  const permissions = user?.permissions || {
    viewStock: false,
    editStock: false,
    viewPrices: false,
    editPrices: false,
    managePromotions: false,
    verifyCarts: true,
    viewReports: false,
  };

  // Determine initial active tab based on staff permissions
  const initialTab: CashierTab = permissions.verifyCarts
    ? 'till'
    : permissions.viewStock
    ? 'stock'
    : permissions.viewReports
    ? 'reports'
    : 'till';

  const [activeTab, setActiveTab] = useState<CashierTab>(initialTab);

  useEffect(() => {
    if (!requestedTabNonce) return;
    const target = requestedTabNonce.tab;
    if (target === 'till' && permissions.verifyCarts) setActiveTab('till');
    else if (target === 'stock' && permissions.viewStock) setActiveTab('stock');
    else if (target === 'promotions' && permissions.managePromotions) setActiveTab('promotions');
    else if (target === 'reports' && permissions.viewReports) setActiveTab('reports');
  }, [requestedTabNonce, permissions.verifyCarts, permissions.viewStock, permissions.managePromotions, permissions.viewReports]);

  // Till Station State
  const [quickScanMode, setQuickScanMode] = useState(false);
  const [showQuickScanner, setShowQuickScanner] = useState(false);
  const [cartCodeInput, setCartCodeInput] = useState('');
  const [activeCart, setActiveCart] = useState<Cart | null>(null);
  const [cartBranch, setCartBranch] = useState<Branch | null>(null);
  const [cartSupermarket, setCartSupermarket] = useState<Supermarket | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Flag mismatch modal
  const [showFlagModal, setShowFlagModal] = useState(false);
  const [flagReason, setFlagReason] = useState('');
  const [summaryCardCart, setSummaryCardCart] = useState<Cart | null>(null);

  // Stock / Catalogue State
  const [branchProducts, setBranchProducts] = useState<any[]>([]);
  const [stockSearchTerm, setStockSearchTerm] = useState('');
  const [editProductModal, setEditProductModal] = useState<any>(null);
  const [editProductError, setEditProductError] = useState<string | null>(null);

  // Promotions State
  const [promotions, setPromotions] = useState<Promotion[]>([]);

  // Branch Reports State
  const [reportsData, setReportsData] = useState<any>(null);

  // Random Cart Audit & Loyalty Hold state
  const [auditDraftResult, setAuditDraftResult] = useState<'matches' | 'missing' | 'extra'>('matches');
  const [auditDraftMissingCount, setAuditDraftMissingCount] = useState<string>('1');
  const [auditDraftExtraCount, setAuditDraftExtraCount] = useState<string>('1');
  const [auditDraftNote, setAuditDraftNote] = useState<string>('');
  const [isSavingAudit, setIsSavingAudit] = useState(false);
  const [isReleasingLoyalty, setIsReleasingLoyalty] = useState(false);
  const [showBranchInfoModal, setShowBranchInfoModal] = useState(false);

  useBodyScrollLock(showFlagModal || Boolean(editProductModal));

  // Fetch branch products if staff has viewStock permission
  const loadBranchProducts = async () => {
    if (!branch) return;
    try {
      const res = await fetch(`/api/shopper/branch-products/${branch.id}`);
      if (res.ok) {
        const data = await res.json();
        setBranchProducts(data.products || []);
      }
    } catch (e) {}
  };

  // Fetch branch promotions
  const loadPromotions = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/owner/promotions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setPromotions(await res.json());
      }
    } catch (e) {}
  };

  // Fetch branch reports if staff has viewReports permission
  const loadBranchReports = async () => {
    if (!branch || !token) return;
    try {
      const res = await fetch(`/api/reports?branchId=${branch.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setReportsData(await res.json());
      }
    } catch (e) {}
  };

  useEffect(() => {
    if (activeTab === 'stock' && permissions.viewStock) {
      loadBranchProducts();
    } else if (activeTab === 'promotions' && permissions.managePromotions) {
      loadPromotions();
    } else if (activeTab === 'reports' && permissions.viewReports) {
      loadBranchReports();
    }
  }, [activeTab, branch]);

  // Lookup cart by short code
  const handleLookupCart = async (e?: React.FormEvent, customCode?: string) => {
    if (e) e.preventDefault();
    const code = (customCode || cartCodeInput).trim().toUpperCase();
    if (!code) return;

    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch(`/api/cashier/lookup/${code}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setIsLoading(false);

      if (res.ok) {
        setActiveCart(data.cart);
        setCartBranch(data.branch);
        setCartSupermarket(data.supermarket);
        setAuditDraftResult((data.cart?.auditResult as 'matches' | 'missing' | 'extra') || 'matches');
        setAuditDraftMissingCount(String(data.cart?.auditMissingCount || 1));
        setAuditDraftExtraCount(String(data.cart?.auditExtraCount || 1));
        setAuditDraftNote(data.cart?.auditNote || '');
      } else {
        setErrorMsg(data.error || 'Cart not found');
        setActiveCart(null);
      }
    } catch (e: any) {
      setIsLoading(false);
      setErrorMsg(e.message || 'Network error');
    }
  };

  // Record Random Cart Audit inspection result
  const handleSaveAuditCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCart || !token) return;
    setErrorMsg(null);
    setActionNotice(null);
    setIsSavingAudit(true);
    try {
      const payload: Record<string, unknown> = {
        cartId: activeCart.id,
        result: auditDraftResult,
        note: auditDraftNote.trim(),
      };
      if (auditDraftResult === 'missing') {
        payload.missingCount = parseInt(auditDraftMissingCount, 10);
      } else if (auditDraftResult === 'extra') {
        payload.extraCount = parseInt(auditDraftExtraCount, 10);
      }
      const res = await fetch('/api/cashier/audit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMsg(data?.error || 'Could not record cart audit result.');
      } else if (data?.cart) {
        setActiveCart(data.cart);
        triggerScanSuccessHaptic();
        setActionNotice(t.auditRecordedBadge);
      }
    } catch {
      setErrorMsg('Network error saving audit result.');
    } finally {
      setIsSavingAudit(false);
    }
  };

  // Confirm & release held loyalty points on resolved mismatch
  const handleConfirmLoyaltyRelease = async () => {
    if (!activeCart || !token) return;
    setErrorMsg(null);
    setActionNotice(null);
    setIsReleasingLoyalty(true);
    try {
      const res = await fetch(`/api/cashier/cart-audits/${activeCart.id}/confirm-loyalty`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMsg(data?.error || 'Could not release loyalty points.');
      } else if (data?.cart) {
        setActiveCart(data.cart);
        setActionNotice(
          data.pointsReleased > 0
            ? `${t.loyaltyReleasedBadge} (+${data.pointsReleased} ${t.loyaltyPointsUnit})`
            : t.loyaltyReleasedBadge
        );
      }
    } catch {
      setErrorMsg('Network error releasing loyalty points.');
    } finally {
      setIsReleasingLoyalty(false);
    }
  };

  // Toggle item checkmark
  const handleToggleItemCheck = async (item: CartItem) => {
    if (!activeCart) return;
    const previousChecked = item.verifiedByCashier;
    const newChecked = !previousChecked;
    setErrorMsg(null);

    // Optimistic UI update
    setActiveCart((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((i) =>
              i.id === item.id ? { ...i, verifiedByCashier: newChecked } : i
            ),
          }
        : prev
    );

    try {
      const res = await fetch('/api/cashier/toggle-check', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          cartId: activeCart.id,
          itemId: item.id,
          checked: newChecked,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setActiveCart((prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((i) =>
                  i.id === item.id ? { ...i, verifiedByCashier: previousChecked } : i
                ),
              }
            : prev
        );
        setErrorMsg(data?.error || 'Could not update item verification state.');
      }
    } catch {
      setActiveCart((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((i) =>
                i.id === item.id ? { ...i, verifiedByCashier: previousChecked } : i
              ),
            }
          : prev
      );
      setErrorMsg('Network error updating item verification state.');
    }
  };

  // Flag mismatch
  const handleConfirmFlag = async () => {
    if (!activeCart || !flagReason.trim()) return;
    setErrorMsg(null);
    try {
      const res = await fetch('/api/cashier/flag', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          cartId: activeCart.id,
          reason: flagReason.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setActiveCart(data.cart);
        setShowFlagModal(false);
        setFlagReason('');
        setActionNotice(
          data.reversedPoints > 0
            ? `Cart flagged and ${data.reversedPoints} loyalty points reversed.`
            : 'Cart flagged for store audit review.'
        );
      } else {
        setErrorMsg(data.error || 'Could not flag cart.');
      }
    } catch (e) {}
  };

  // Mark Cart as Verified
  const handleVerifyCart = async () => {
    if (!activeCart) return;
    setErrorMsg(null);
    setActionNotice(null);
    try {
      const res = await fetch('/api/cashier/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ cartId: activeCart.id }),
      });
      const data = await res.json();
      if (res.ok) {
        setActiveCart(data.cart);
        triggerScanSuccessHaptic();
        setActionNotice(
          quickScanMode
            ? t.quickScanConfirmed
            : data.loyaltyPointsEarned > 0
            ? `Cart verified! Awarded ${data.loyaltyPointsEarned} loyalty points.`
            : 'Cart verified! Ready to complete checkout.'
        );
      } else {
        setErrorMsg(data.error || 'Could not verify cart.');
      }
    } catch (e) {}
  };

  // Complete Checkout at Till
  const handleCompleteCheckout = async () => {
    if (!activeCart) return;
    setErrorMsg(null);
    try {
      const res = await fetch('/api/cashier/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ cartId: activeCart.id }),
      });
      const data = await res.json();
      if (res.ok) {
        setActiveCart(data.cart);
        setSummaryCardCart(data.cart);
      } else {
        setErrorMsg(data.error || 'Verify the cart before completing checkout.');
      }
    } catch (e) {}
  };

  // Save stock / price adjustment by authorized staff
  const handleSaveStockPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editProductModal || !branch) return;
    setEditProductError(null);
    try {
      const res = await fetch('/api/owner/branch-product-override', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          branchId: branch.id,
          productId: editProductModal.id,
          stock: editProductModal.newStock,
          priceOverride: permissions.editPrices ? editProductModal.newPrice : undefined,
          lowStockThresholdOverride: editProductModal.newThreshold,
          aisleOverride: editProductModal.newAisle,
          shelfOverride: editProductModal.newShelf,
        }),
      });
      if (res.ok) {
        setEditProductError(null);
        setEditProductModal(null);
        loadBranchProducts();
      } else {
        const err = await res.json().catch(() => null);
        setEditProductError(err?.error || t.permissionDenied);
      }
    } catch {
      setEditProductError('Network error saving product update.');
    }
  };

  const verifiedItemsCount = activeCart?.items.filter((i) => i.verifiedByCashier).length || 0;
  const totalItemsCount = activeCart?.items.length || 0;
  const allVerified = totalItemsCount > 0 && verifiedItemsCount === totalItemsCount;

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
      {/* Title & Station Banner */}
      <div className="portal-banner-surface relative overflow-hidden p-5 sm:p-6 rounded-3xl shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <PortalBackgroundImage portal="staff" variant="banner" priority />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-white">
              Branch Staff Station
            </h1>
            {branch?.name && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-amber-400/20 text-amber-200 border border-amber-300/35">
                {branch.name}
              </span>
            )}
          </div>
          <p className="text-xs text-blue-100 mt-1">
            Logged in as <strong className="text-white">{user?.name}</strong> ({user?.email})
          </p>
          {branch && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-blue-100/90">
              <MapPin className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span>{branch.streetAddress ? `${branch.streetAddress}, ${branch.city}` : `${branch.address}, ${branch.city}`}</span>
              {typeof branch.latitude === 'number' && typeof branch.longitude === 'number' ? (
                <>
                  <span className="font-mono text-emerald-200">
                    GPS: {branch.latitude.toFixed(4)}, {branch.longitude.toFixed(4)}
                  </span>
                  <a
                    href={buildOpenStreetMapUrl(branch.latitude, branch.longitude)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-300 hover:underline font-semibold"
                  >
                    <span>{t.viewOnMapLink}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              ) : (
                <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-300/30 text-amber-200 font-semibold">
                  {t.locationNotVerifiedLabel}
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowBranchInfoModal(true)}
                className="min-h-[36px] ml-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold inline-flex items-center gap-1 transition"
              >
                <Clock className="w-3 h-3" />
                <span>{t.storeInfoBtn}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Staff Segmented Navigation based on active permissions */}
      <div className="flex items-center gap-1.5 p-1.5 bg-slate-100 dark:bg-slate-800 rounded-2xl overflow-x-auto">
        {permissions.verifyCarts && (
          <button
            onClick={() => setActiveTab('till')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === 'till'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Barcode className="w-4 h-4" />
            <span>Till Verification</span>
          </button>
        )}

        {permissions.viewStock && (
          <button
            onClick={() => setActiveTab('stock')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === 'stock'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>Branch Inventory &amp; Aisle</span>
          </button>
        )}

        {permissions.managePromotions && (
          <button
            onClick={() => setActiveTab('promotions')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === 'promotions'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Tag className="w-4 h-4" />
            <span>Branch Offers</span>
          </button>
        )}

        {permissions.viewReports && (
          <button
            onClick={() => setActiveTab('reports')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeTab === 'reports'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>Branch Analytics</span>
          </button>
        )}
      </div>

      {/* 1. TILL VERIFICATION TAB */}
      {activeTab === 'till' && permissions.verifyCarts && (
        <div className="space-y-4">
          {/* Standard vs Quick-Scan Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setQuickScanMode(false);
                  setShowQuickScanner(false);
                }}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  !quickScanMode
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.cashierStandardMode}
              </button>
              <button
                type="button"
                onClick={() => setQuickScanMode(true)}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                  quickScanMode
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Zap className="w-4 h-4" />
                <span>{t.cashierQuickScanMode}</span>
              </button>
            </div>
            {quickScanMode && (
              <button
                type="button"
                onClick={() => setShowQuickScanner((prev) => !prev)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4 text-emerald-600" />
                <span>{showQuickScanner ? t.cancel : t.quickScanScanOrEnter}</span>
              </button>
            )}
          </div>

          {quickScanMode && showQuickScanner && (
            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
              <BarcodeScanner
                onScan={(code) => {
                  const cleaned = code.trim().toUpperCase();
                  setCartCodeInput(cleaned);
                  setShowQuickScanner(false);
                  triggerScanSuccessHaptic();
                  void handleLookupCart(undefined, cleaned);
                }}
              />
            </div>
          )}

          {/* Cart Code Search Input */}
          <form onSubmit={handleLookupCart} className="flex gap-2">
            <div className="relative flex-1">
              <Barcode className="w-5 h-5 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                value={cartCodeInput}
                onChange={(e) => setCartCodeInput(e.target.value)}
                placeholder={quickScanMode ? t.quickScanScanOrEnter : 'Enter customer code e.g. SC-8429 or scan QR...'}
                aria-label={t.quickScanScanOrEnter}
                className={`w-full ${quickScanMode ? 'min-h-[48px] text-base' : 'h-11 text-sm'} pl-11 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-bold tracking-wider uppercase focus:outline-emerald-500`}
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className={`${quickScanMode ? 'min-h-[48px] px-6 text-sm' : 'h-11 px-5 text-xs'} rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white font-semibold flex items-center gap-2 transition active:scale-95 shrink-0`}
            >
              <Search className="w-4 h-4" />
              <span>{isLoading ? 'Loading...' : t.lookupCart}</span>
            </button>
          </form>

          {/* Error Feedback */}
          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {actionNotice && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>{actionNotice}</span>
            </div>
          )}

          {/* Quick-Scan Mode Verification Panel (Phone/Tablet Friendly, Large Text, >=48px Buttons, Zero Payment Buttons) */}
          {quickScanMode && activeCart && (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-emerald-500/40 shadow-lg overflow-hidden space-y-0">
              <div className="p-5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-2xl font-black font-mono text-emerald-600">{activeCart.shortCode}</span>
                    <span className="text-xs font-bold uppercase px-2.5 py-1 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100">
                      {activeCart.status}
                    </span>
                    {(activeCart.isSharedCart || (activeCart.sharedMembers && activeCart.sharedMembers.length > 1)) && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                        <Users className="w-3 h-3" />
                        <span>{t.sharedCartTitle} ({activeCart.sharedMembers?.length || 1})</span>
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200 mt-1">
                    {activeCart.shopperName} · {cartBranch?.name}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs text-slate-500 uppercase font-bold">{t.totalPayableAtTill}</p>
                  <p className="text-3xl font-black text-slate-900 dark:text-white tabular-nums">
                    KES {activeCart.finalTotal.toLocaleString()}
                  </p>
                  {activeCart.totalDiscount > 0 && (
                    <p className="text-xs font-bold text-emerald-600 tabular-nums">
                      -{`KES ${activeCart.totalDiscount.toLocaleString()}`} {t.promoSavings}
                    </p>
                  )}
                </div>
              </div>

              {activeCart.appliedCouponCode && (
                <div className="px-5 py-3 bg-emerald-50 dark:bg-emerald-950/35 border-b border-emerald-200 dark:border-emerald-900 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-emerald-900 dark:text-emerald-200">
                      <Tag className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        {t.couponAppliedLabel}: <strong className="font-mono">{activeCart.appliedCouponCode}</strong>
                      </span>
                    </span>
                    <div className="font-mono font-bold tabular-nums">
                      {(activeCart.couponDiscountKes || 0) > 0 && (
                        <span className="text-emerald-700 dark:text-emerald-300">
                          -KES {(activeCart.couponDiscountKes || 0).toLocaleString()}
                        </span>
                      )}
                      {(activeCart.couponBonusPoints || 0) > 0 && (
                        <span className="text-amber-700 dark:text-amber-300 ml-2">
                          +{(activeCart.couponBonusPoints || 0).toLocaleString()} {t.loyaltyPointsUnit}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-800 dark:text-emerald-300">{t.couponTillNotice}</p>
                </div>
              )}

              {activeCart.auditSelected && (
                <div className="p-4 sm:p-5 bg-amber-50 dark:bg-amber-950/35 border-b border-amber-200 dark:border-amber-800 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-black text-amber-900 dark:text-amber-200 flex items-center gap-2">
                        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
                        <span>{t.cashierAuditBannerTitle}</span>
                      </p>
                      <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                        {t.cashierAuditBannerDesc}
                      </p>
                    </div>
                    {activeCart.auditResult && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[11px] font-bold">
                        ✓ {t.auditRecordedBadge}
                      </span>
                    )}
                  </div>

                  {activeCart.status !== 'completed' && activeCart.status !== 'cancelled' && (
                    <form onSubmit={handleSaveAuditCheck} className="space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(['matches', 'missing', 'extra'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setAuditDraftResult(opt)}
                            className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition ${
                              auditDraftResult === opt
                                ? 'bg-slate-900 dark:bg-emerald-600 border-slate-900 dark:border-emerald-600 text-white'
                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {opt === 'matches'
                              ? t.cashierAuditMatches
                              : opt === 'missing'
                              ? t.cashierAuditMissing
                              : t.cashierAuditExtra}
                          </button>
                        ))}
                      </div>

                      {auditDraftResult === 'missing' && (
                        <div>
                          <label className="font-semibold block mb-1 text-slate-800 dark:text-slate-200">
                            {t.cashierAuditMissingCountLabel}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            required
                            value={auditDraftMissingCount}
                            onChange={(e) => setAuditDraftMissingCount(e.target.value)}
                            className="w-36 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                          />
                        </div>
                      )}

                      {auditDraftResult === 'extra' && (
                        <div>
                          <label className="font-semibold block mb-1 text-slate-800 dark:text-slate-200">
                            {t.cashierAuditExtraCountLabel}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            required
                            value={auditDraftExtraCount}
                            onChange={(e) => setAuditDraftExtraCount(e.target.value)}
                            className="w-36 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                          />
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          maxLength={200}
                          value={auditDraftNote}
                          onChange={(e) => setAuditDraftNote(e.target.value)}
                          placeholder={t.cashierAuditNotePlaceholder}
                          aria-label={t.cashierAuditNoteLabel}
                          className="flex-1 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                        <button
                          type="submit"
                          disabled={isSavingAudit}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold shrink-0"
                        >
                          {isSavingAudit ? '...' : t.saveAuditResultBtn}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {activeCart.loyaltyHoldStatus === 'held' && (
                <div className="px-5 py-3.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-bold text-amber-900 dark:text-amber-200">
                      {t.loyaltyHoldTitle} ({activeCart.loyaltyHeldPoints || 0} {t.loyaltyPointsUnit})
                    </p>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                      {t.loyaltyHoldDesc}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isReleasingLoyalty}
                    onClick={handleConfirmLoyaltyRelease}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold shrink-0"
                  >
                    {isReleasingLoyalty ? '...' : t.confirmReleaseLoyaltyBtn}
                  </button>
                </div>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                {activeCart.items.map((item) => (
                  <div key={item.id} className="p-4 sm:p-5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {item.name}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 font-mono">
                        Qty {item.quantity} × KES {item.lockedPrice.toLocaleString()}
                        {item.discount > 0 ? ` (−KES ${item.discount.toLocaleString()})` : ''}
                      </p>
                      {(activeCart.isSharedCart || (activeCart.sharedMembers && activeCart.sharedMembers.length > 1)) && item.addedByName && (
                        <p className="text-[11px] text-sky-700 dark:text-sky-300 font-semibold mt-0.5">
                          {t.sharedCartAddedBy}: {item.addedByName}
                        </p>
                      )}
                    </div>
                    <p className="text-base font-black text-slate-900 dark:text-white tabular-nums shrink-0">
                      KES {item.effectiveTotal.toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>

              {activeCart.auditSelected && !activeCart.auditResult && activeCart.status !== 'verified' && activeCart.status !== 'completed' && (
                <div className="px-5 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-t border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-200">
                  {t.auditRequiredWarning}
                </div>
              )}

              <div className="p-4 sm:p-5 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => setShowFlagModal(true)}
                  className="min-h-[48px] flex-1 px-4 py-3 rounded-2xl border-2 border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 font-bold text-sm flex items-center justify-center gap-2 hover:bg-rose-50 active:scale-98 transition"
                >
                  <AlertTriangle className="w-5 h-5" />
                  <span>{t.quickScanFlagBtn}</span>
                </button>
                {activeCart.status !== 'verified' && activeCart.status !== 'completed' ? (
                  <button
                    type="button"
                    onClick={handleVerifyCart}
                    disabled={Boolean(activeCart.auditSelected && !activeCart.auditResult)}
                    className="min-h-[48px] flex-[1.5] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-98 transition"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    <span>{t.quickScanMatchesBtn}</span>
                  </button>
                ) : activeCart.status === 'verified' ? (
                  <button
                    type="button"
                    onClick={handleCompleteCheckout}
                    className="min-h-[48px] flex-[1.5] px-5 py-3 rounded-2xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 text-white font-black text-sm flex items-center justify-center gap-2 active:scale-98 transition"
                  >
                    <span>{t.markCompleted}</span>
                    <ArrowRight className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSummaryCardCart(activeCart)}
                    className="min-h-[48px] flex-[1.5] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2"
                  >
                    <ImageIcon className="w-5 h-5" />
                    <span>{t.summaryCardTitle}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Active Cart Verification Panel (Standard Mode) */}
          {!quickScanMode && activeCart && (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-md overflow-hidden animate-in fade-in">
              {/* Cart Header Card */}
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xl font-black font-mono tracking-wider text-emerald-600">
                      {activeCart.shortCode}
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                        activeCart.status === 'verified'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                          : activeCart.status === 'flagged'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300'
                          : activeCart.status === 'completed'
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                      }`}
                    >
                      {activeCart.status}
                    </span>
                    {(activeCart.isSharedCart || (activeCart.sharedMembers && activeCart.sharedMembers.length > 1)) && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                        <Users className="w-3 h-3" />
                        <span>{t.sharedCartTitle} ({activeCart.sharedMembers?.length || 1})</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs text-slate-500 mt-1">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {activeCart.shopperName}
                    </span>
                    <span>·</span>
                    <span>{activeCart.shopperPhone}</span>
                    <span>·</span>
                    <span>{cartBranch?.name}</span>
                  </div>

                  {/* Phase 2: Offline cart indicator & warning */}
                  {activeCart.isOfflineCreated && (
                    <div className="mt-2 p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>{t.offlineWarningCashier}</span>
                    </div>
                  )}
                </div>

                <div className="text-right">
                  <span className="text-xs text-slate-400">Total to Ring at Register:</span>
                  <p className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
                    KES {activeCart.finalTotal.toLocaleString()}
                  </p>
                  {activeCart.totalDiscount > 0 && (
                    <p className="text-[11px] text-emerald-600 font-semibold tabular-nums">
                      Includes KES {activeCart.totalDiscount} in verified promos
                    </p>
                  )}
                </div>
              </div>

              {activeCart.appliedCouponCode && (
                <div className="px-5 py-3 bg-emerald-50 dark:bg-emerald-950/35 border-b border-emerald-200 dark:border-emerald-900 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-emerald-900 dark:text-emerald-200">
                      <Tag className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        {t.couponAppliedLabel}: <strong className="font-mono">{activeCart.appliedCouponCode}</strong>
                      </span>
                    </span>
                    <div className="font-mono font-bold tabular-nums">
                      {(activeCart.couponDiscountKes || 0) > 0 && (
                        <span className="text-emerald-700 dark:text-emerald-300">
                          -KES {(activeCart.couponDiscountKes || 0).toLocaleString()}
                        </span>
                      )}
                      {(activeCart.couponBonusPoints || 0) > 0 && (
                        <span className="text-amber-700 dark:text-amber-300 ml-2">
                          +{(activeCart.couponBonusPoints || 0).toLocaleString()} {t.loyaltyPointsUnit}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-800 dark:text-emerald-300">{t.couponTillNotice}</p>
                </div>
              )}

              {activeCart.auditSelected && (
                <div className="p-4 bg-amber-50 dark:bg-amber-950/35 border-b border-amber-200 dark:border-amber-800 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-black text-amber-900 dark:text-amber-200 flex items-center gap-2">
                        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
                        <span>{t.cashierAuditBannerTitle}</span>
                      </p>
                      <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                        {t.cashierAuditBannerDesc}
                      </p>
                    </div>
                    {activeCart.auditResult && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[11px] font-bold">
                        ✓ {t.auditRecordedBadge}
                      </span>
                    )}
                  </div>

                  {activeCart.status !== 'completed' && activeCart.status !== 'cancelled' && (
                    <form onSubmit={handleSaveAuditCheck} className="space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(['matches', 'missing', 'extra'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setAuditDraftResult(opt)}
                            className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold transition ${
                              auditDraftResult === opt
                                ? 'bg-slate-900 dark:bg-emerald-600 border-slate-900 dark:border-emerald-600 text-white'
                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {opt === 'matches'
                              ? t.cashierAuditMatches
                              : opt === 'missing'
                              ? t.cashierAuditMissing
                              : t.cashierAuditExtra}
                          </button>
                        ))}
                      </div>

                      {auditDraftResult === 'missing' && (
                        <div>
                          <label className="font-semibold block mb-1 text-slate-800 dark:text-slate-200">
                            {t.cashierAuditMissingCountLabel}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            required
                            value={auditDraftMissingCount}
                            onChange={(e) => setAuditDraftMissingCount(e.target.value)}
                            className="w-36 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                          />
                        </div>
                      )}

                      {auditDraftResult === 'extra' && (
                        <div>
                          <label className="font-semibold block mb-1 text-slate-800 dark:text-slate-200">
                            {t.cashierAuditExtraCountLabel}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            required
                            value={auditDraftExtraCount}
                            onChange={(e) => setAuditDraftExtraCount(e.target.value)}
                            className="w-36 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                          />
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          maxLength={200}
                          value={auditDraftNote}
                          onChange={(e) => setAuditDraftNote(e.target.value)}
                          placeholder={t.cashierAuditNotePlaceholder}
                          aria-label={t.cashierAuditNoteLabel}
                          className="flex-1 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                        <button
                          type="submit"
                          disabled={isSavingAudit}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold shrink-0"
                        >
                          {isSavingAudit ? '...' : t.saveAuditResultBtn}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {activeCart.loyaltyHoldStatus === 'held' && (
                <div className="px-5 py-3.5 bg-amber-50/80 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-bold text-amber-900 dark:text-amber-200">
                      {t.loyaltyHoldTitle} ({activeCart.loyaltyHeldPoints || 0} {t.loyaltyPointsUnit})
                    </p>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                      {t.loyaltyHoldDesc}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isReleasingLoyalty}
                    onClick={handleConfirmLoyaltyRelease}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold shrink-0"
                  >
                    {isReleasingLoyalty ? '...' : t.confirmReleaseLoyaltyBtn}
                  </button>
                </div>
              )}

              {/* Verification Progress Bar */}
              <div className="px-5 py-3 bg-slate-100/60 dark:bg-slate-800/80 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {t.verificationProgress}: {verifiedItemsCount} of {totalItemsCount} items checked
                </span>
                <span
                  className={`font-bold ${
                    allVerified ? 'text-emerald-600' : 'text-slate-500'
                  }`}
                >
                  {allVerified ? `✓ ${t.allVerified}` : `${Math.round((verifiedItemsCount / totalItemsCount) * 100)}%`}
                </span>
              </div>

              {/* Trolley Items Checklist */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                {activeCart.items.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => handleToggleItemCheck(item)}
                    className={`p-4 flex items-center justify-between cursor-pointer transition select-none ${
                      item.verifiedByCashier
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 pr-3">
                      <input
                        type="checkbox"
                        checked={!!item.verifiedByCashier}
                        onChange={() => {}}
                        className="w-5 h-5 rounded-md text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                      />
                      <div>
                        <p
                          className={`text-xs font-bold leading-tight ${
                            item.verifiedByCashier
                              ? 'line-through text-slate-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {item.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 mt-1">
                          <span className="font-mono tabular-nums">{item.barcode}</span>
                          <span>·</span>
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            Qty in Trolley: <strong className="text-xs text-emerald-600 font-bold">{item.quantity}</strong>
                          </span>
                          <span>·</span>
                          <span>Aisle {item.aisle || '—'} · Shelf {item.shelf || '—'}</span>
                          {(activeCart.isSharedCart || (activeCart.sharedMembers && activeCart.sharedMembers.length > 1)) && item.addedByName && (
                            <>
                              <span>·</span>
                              <span className="text-sky-600 dark:text-sky-400 font-semibold">
                                {t.sharedCartAddedBy}: {item.addedByName}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                        KES {item.effectiveTotal.toLocaleString()}
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        KES {item.lockedPrice} ea
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {activeCart.auditSelected && !activeCart.auditResult && activeCart.status !== 'verified' && activeCart.status !== 'completed' && (
                <div className="px-5 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-t border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-800 dark:text-amber-200">
                  {t.auditRequiredWarning}
                </div>
              )}

              {/* Action Buttons: Flag Mismatch vs Confirm Verification vs Complete */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <button
                  onClick={() => setShowFlagModal(true)}
                  className="py-2.5 px-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-800 text-rose-600 font-semibold text-xs flex items-center gap-1.5 hover:bg-rose-50 transition active:scale-95"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>{t.flagMismatch}</span>
                </button>

                <div className="flex items-center gap-2">
                  {activeCart.status !== 'completed' && (
                    <button
                      onClick={handleVerifyCart}
                      disabled={
                        activeCart.status === 'verified' ||
                        Boolean(activeCart.auditSelected && !activeCart.auditResult)
                      }
                      className={`py-2.5 px-4 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition active:scale-95 ${
                        activeCart.status === 'verified'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 cursor-default'
                          : 'bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed shadow-md shadow-emerald-600/20'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {activeCart.status === 'verified' ? 'Cart Verified' : t.confirmVerification}
                      </span>
                    </button>
                  )}

                  {activeCart.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => setSummaryCardCart(activeCart)}
                      className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 transition active:scale-95"
                    >
                      <ImageIcon className="w-4 h-4" />
                      <span>{t.summaryCardTitle}</span>
                    </button>
                  )}

                  <button
                    onClick={handleCompleteCheckout}
                    disabled={activeCart.status !== 'verified'}
                    title={activeCart.status !== 'verified' ? 'Verify the cart before completing checkout' : undefined}
                    className="py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-xs flex items-center gap-1.5 transition active:scale-95"
                  >
                    <span>{t.markCompleted}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. BRANCH STOCK & INVENTORY TAB */}
      {activeTab === 'stock' && permissions.viewStock && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Branch Inventory &amp; Aisle Locations ({branch?.name})
            </h2>
            <div className="relative w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={stockSearchTerm}
                onChange={(e) => setStockSearchTerm(e.target.value)}
                placeholder="Search stock..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs min-w-[540px]">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b font-semibold">
                <tr>
                  <th className="p-3">Product</th>
                  <th className="p-3">{t.aisleShelfLocation}</th>
                  <th className="p-3">Current Stock</th>
                  <th className="p-3">Branch Price</th>
                  {permissions.editStock && <th className="p-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {branchProducts
                  .filter((p) => p.name.toLowerCase().includes(stockSearchTerm.toLowerCase()))
                  .map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3">
                        <p className="font-bold text-slate-900 dark:text-white">{p.name}</p>
                        <p className="text-[10px] text-slate-400 font-mono">{p.barcode}</p>
                      </td>
                      <td className="p-3">
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          Aisle {p.aisle || '—'} · Shelf {p.shelf || '—'}
                        </span>
                      </td>
                      <td className="p-3">
                        <span
                          className={`font-bold font-mono ${
                            p.isLowStock ? 'text-amber-600' : 'text-emerald-600'
                          }`}
                        >
                          {p.stock} units
                        </span>
                      </td>
                      <td className="p-3 font-mono font-bold text-slate-900 dark:text-white">
                        KES {p.effectivePrice}
                      </td>
                      {permissions.editStock && (
                        <td className="p-3 text-right">
                          <button
                            onClick={() =>
                              setEditProductModal({
                                ...p,
                                newStock: p.stock,
                                newPrice: p.branchPrice,
                                newThreshold: p.lowStockThreshold,
                                newAisle: p.aisle,
                                newShelf: p.shelf,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg border text-xs font-semibold hover:border-emerald-500"
                          >
                            Update
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. BRANCH REPORTS TAB */}
      {activeTab === 'reports' && permissions.viewReports && reportsData && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Branch Analytics ({branch?.name})
            </h2>
            <button
              onClick={async () => {
                if (!token || !branch) return;
                try {
                  const res = await fetch(`/api/reports/csv?type=traffic&branchId=${branch.id}`, {
                    headers: { Authorization: `Bearer ${token}` },
                  });
                  if (!res.ok) return;
                  const blob = await res.blob();
                  const blobUrl = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = blobUrl;
                  a.download = `branch_${branch.id}_traffic_report.csv`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  URL.revokeObjectURL(blobUrl);
                } catch (e) {
                  console.error('CSV export failed:', e);
                }
              }}
              className="py-1.5 px-3 rounded-xl border text-xs font-semibold flex items-center gap-1 text-slate-700 dark:text-slate-300"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <span className="text-xs text-slate-500">{t.totalCompletedCarts}</span>
              <p className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                {reportsData.totals?.completedCarts || 0}
              </p>
            </div>
            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <span className="text-xs text-slate-500">{t.revenueLabel}</span>
              <p className="text-2xl font-black text-emerald-600 mt-1 tabular-nums">
                KES {(reportsData.totals?.totalRevenue || 0).toLocaleString()}
              </p>
            </div>
            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <span className="text-xs text-slate-500">{t.avgCartSize}</span>
              <p className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                {reportsData.totals?.avgCartSize || 0} items
              </p>
            </div>
            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <span className="text-xs text-slate-500">{t.avgCartValue}</span>
              <p className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                KES {(reportsData.totals?.avgCartValue || 0).toLocaleString()}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Flag Mismatch Modal */}
      {showFlagModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 text-rose-600">
                <ShieldAlert className="w-6 h-6" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t.flagMismatch}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowFlagModal(false)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Provide details of the discrepancy found during physical trolley inspection. This will be recorded in the audit log for store review.
              </p>

              <textarea
                rows={3}
                value={flagReason}
                onChange={(e) => setFlagReason(e.target.value)}
                placeholder={t.flagReasonPlaceholder}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-rose-500"
              />

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowFlagModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmFlag}
                  disabled={!flagReason.trim()}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold text-xs transition"
                >
                  Submit Flag
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Product Modal for Stock Clerk / Branch Manager */}
      {editProductModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                Update Stock &amp; Location: {editProductModal.name}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditProductError(null);
                  setEditProductModal(null);
                }}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleSaveStockPrice} className="space-y-3">
                {editProductError && (
                  <div role="alert" className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    {editProductError}
                  </div>
                )}
                <div>
                  <label className="text-xs font-semibold block mb-1">Stock Level</label>
                  <input
                    type="number"
                    value={editProductModal.newStock}
                    onChange={(e) =>
                      setEditProductModal({
                        ...editProductModal,
                        newStock: parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                  />
                </div>

                {permissions.editPrices && (
                  <div>
                    <label className="text-xs font-semibold block mb-1">Branch Price (KES)</label>
                    <input
                      type="number"
                      value={editProductModal.newPrice || ''}
                      onChange={(e) =>
                        setEditProductModal({
                          ...editProductModal,
                          newPrice: e.target.value === '' ? null : parseFloat(e.target.value),
                        })
                      }
                      className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-semibold block mb-1">{t.aisle}</label>
                    <input
                      type="text"
                      value={editProductModal.newAisle || ''}
                      onChange={(e) =>
                        setEditProductModal({ ...editProductModal, newAisle: e.target.value })
                      }
                      placeholder="e.g. 3"
                      className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1">{t.shelf}</label>
                    <input
                      type="text"
                      value={editProductModal.newShelf || ''}
                      onChange={(e) =>
                        setEditProductModal({ ...editProductModal, newShelf: e.target.value })
                      }
                      placeholder="e.g. B"
                      className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditProductError(null);
                      setEditProductModal(null);
                    }}
                    className="flex-1 py-2.5 rounded-xl border text-xs font-semibold"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Save
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* Post-Checkout Visual Summary Card Modal */}
      <CartSummaryCardModal
        isOpen={Boolean(summaryCardCart)}
        onClose={() => setSummaryCardCart(null)}
        cart={summaryCardCart}
        storeName={cartSupermarket?.name}
        branchName={cartBranch?.name || branch?.name}
        branchLocation={
          cartBranch
            ? `${cartBranch.address}, ${cartBranch.city}`
            : branch
            ? `${branch.address}, ${branch.city}`
            : undefined
        }
      />

      {/* Staff Read-Only Store Info Modal */}
      <StoreInfoModal
        isOpen={showBranchInfoModal}
        onClose={() => setShowBranchInfoModal(false)}
        initialBranch={branch}
        supermarketName={cartSupermarket?.name}
        branchesSameSupermarket={branch ? [branch] : []}
        authHeaders={token ? { Authorization: `Bearer ${token}` } : undefined}
      />
    </div>
  );
};
