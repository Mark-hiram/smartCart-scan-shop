// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useMemo, useState } from 'react';
import {
  ShoppingBag,
  Award,
  LogOut,
  LogIn,
  ArrowLeft,
  WifiOff,
  CheckCircle2,
  ReceiptText,
  Tag,
  Users,
  Share2,
  FileDown,
  ExternalLink,
} from 'lucide-react';
import { CartReceiptData, GoodbyeSummaryData } from '../types';
import { useTranslation } from '../utils/i18n';
import { SmartCartLogo } from './SmartCartLogo';
import { PortalBackgroundImage, usePreloadPortalSignInImage } from './PortalBackgroundImage';
import { CopyrightBadge } from './CopyrightBadge';
import {
  buildCartShareText,
  buildWhatsAppShareUrl,
  shareTextViaWebShare,
} from '../utils/shareUtils';
import { downloadReceiptPdfFile, OFFICIAL_RECEIPT_DISCLAIMER } from '../utils/receiptPdf';

interface GoodbyeScreenProps {
  summary: GoodbyeSummaryData;
  isSignedIn: boolean;
  authHeaders?: Record<string, string>;
  onStartNewCart: () => Promise<void> | void;
  onViewRewards: () => void;
  onSignOutOrSignIn: () => void;
  onBackToDashboard: () => void;
  isStartingNewCart?: boolean;
}

export const GoodbyeScreen: React.FC<GoodbyeScreenProps> = ({
  summary,
  isSignedIn,
  authHeaders,
  onStartNewCart,
  onViewRewards,
  onSignOutOrSignIn,
  onBackToDashboard,
  isStartingNewCart = false,
}) => {
  const { t } = useTranslation();

  usePreloadPortalSignInImage('shopper');

  // Default OFF: never expose cart code in WhatsApp share unless shopper opts in
  const [includeCartCodeInShare, setIncludeCartCodeInShare] = useState(false);
  const [showWhatsAppFallbackLink, setShowWhatsAppFallbackLink] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);

  const hasEarnedPoints =
    typeof summary.loyaltyEarnedOnCart === 'number' && summary.loyaltyEarnedOnCart > 0;
  const hasRealBalance =
    typeof summary.loyaltyBalance === 'number' &&
    (summary.loyaltyBalance > 0 || hasEarnedPoints);
  const isLoyaltyHeld = summary.loyaltyHoldStatus === 'held';

  const whatsAppShareText = useMemo(
    () =>
      buildCartShareText(
        {
          shortCode: summary.shortCode,
          branchName: summary.branchName,
          finalTotal: summary.finalTotal,
          items: (summary.items || []).map((it) => ({
            name: it.name,
            quantity: it.quantity,
          })),
        },
        {
          includeCartCode: includeCartCodeInShare,
          branchLabel: t.activeStore,
          totalLabel: t.goodbyeFinalTotalLabel,
          cartCodeLabel: t.cartCodeLabel,
          noPaymentNote: t.receiptPdfDisclaimer,
        }
      ),
    [summary, includeCartCodeInShare, t]
  );

  const whatsAppHref = useMemo(
    () => buildWhatsAppShareUrl(whatsAppShareText),
    [whatsAppShareText]
  );

  const handleShareOnWhatsApp = async () => {
    const result = await shareTextViaWebShare(
      summary.branchName ? `Smart Cart - ${summary.branchName}` : 'Smart Cart',
      whatsAppShareText
    );
    if (result === 'fallback') {
      setShowWhatsAppFallbackLink(true);
    }
  };

  const buildLocalReceiptFallback = (): CartReceiptData => ({
    cartId: summary.cartId,
    shortCode: summary.shortCode,
    status: summary.status,
    storeName: summary.supermarketName || 'Supermarket',
    branchName: summary.branchName || 'Branch',
    branchAddress: '',
    branchCity: '',
    dateIso: summary.finishedAt || new Date().toISOString(),
    items: (summary.items || []).map((it) => ({
      name: it.name,
      quantity: it.quantity,
      unitPriceKes: it.lockedPrice,
      lineTotalKes: it.effectiveTotal,
    })),
    subtotalKes: summary.subtotal,
    promoDiscountKes:
      typeof summary.promoDiscountTotal === 'number'
        ? summary.promoDiscountTotal
        : Math.max(0, summary.totalDiscount - (summary.couponDiscountKes || 0)),
    couponCode: summary.appliedCouponCode || null,
    couponDiscountKes: summary.couponDiscountKes || 0,
    finalTotalKes: summary.finalTotal,
    loyaltyPointsEarned: summary.loyaltyEarnedOnCart || 0,
    loyaltyHoldStatus: isLoyaltyHeld ? 'held' : 'none',
    noPaymentInApp: true,
    receiptDisclaimer: OFFICIAL_RECEIPT_DISCLAIMER,
  });

  const handleSaveReceiptPdf = async () => {
    setIsDownloadingPdf(true);
    setPdfNotice(null);
    let receiptData: CartReceiptData | null = null;

    if (
      typeof navigator !== 'undefined' &&
      navigator.onLine &&
      !summary.cartId.startsWith('offline-cart-')
    ) {
      try {
        const res = await fetch(
          `/api/shopper/carts/${encodeURIComponent(summary.cartId)}/receipt`,
          { headers: authHeaders || undefined }
        );
        if (res.ok) {
          receiptData = (await res.json()) as CartReceiptData;
        }
      } catch {
        // Offline or network interruption: seamlessly fall back to on-device cart snapshot
      }
    }

    if (!receiptData) {
      receiptData = buildLocalReceiptFallback();
    }

    try {
      downloadReceiptPdfFile(receiptData);
      setPdfNotice(t.receiptPdfSavedMsg);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <section
      aria-labelledby="goodbye-heading"
      className="relative flex-1 min-h-[calc(100dvh-3.5rem)] flex flex-col justify-between px-4 py-6 sm:py-10 safe-x safe-bottom text-white"
    >
      {/* Real Supermarket Produce Photo Backdrop + Subtle Edge Vignette */}
      <PortalBackgroundImage portal="shopper" variant="backdrop" priority />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/25 via-transparent to-slate-950/45"
      />

      <div className="relative z-10 w-full max-w-xl mx-auto my-auto welcome-fade-in">
        <div className="rounded-3xl border border-white/15 bg-slate-900/76 backdrop-blur-md p-6 sm:p-8 shadow-2xl space-y-5">
          {/* Smart Cart Logo & Warm Goodbye Message */}
          <div className="flex flex-col items-center text-center space-y-3">
            <SmartCartLogo
              variant="full"
              tone="dark"
              size="lg"
              showTagline
              className="drop-shadow-md"
            />

            <div className="inline-flex items-center gap-1.5 text-emerald-300 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t.goodbyeHeadline}</span>
            </div>

            <h1
              id="goodbye-heading"
              className="text-xl sm:text-2xl font-extrabold tracking-tight text-white leading-snug max-w-md"
            >
              {t.goodbyeMessage}
            </h1>
          </div>

          {/* Offline Pending Finish Notice */}
          {summary.pendingOfflineFinish && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl border border-amber-400/50 bg-amber-500/20 px-4 py-3 text-xs font-semibold text-amber-100 flex items-center gap-2.5"
            >
              <WifiOff className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
              <span>{t.goodbyeOfflineNotice}</span>
            </div>
          )}

          {/* Server-Fetched Cart Summary Card */}
          <div className="rounded-2xl border border-white/15 bg-slate-950/65 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <ReceiptText className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  {summary.branchName && (
                    <p className="text-xs font-bold text-white truncate">
                      {summary.branchName}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-300">
                    {t.goodbyeItemsLabel}: <strong className="text-white tabular-nums">{summary.itemCount}</strong>
                  </p>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="block text-[10px] uppercase tracking-wider text-slate-300 font-semibold">
                  {t.goodbyeFinalTotalLabel}
                </span>
                <span className="text-lg sm:text-xl font-black font-mono tabular-nums text-emerald-300">
                  KES {summary.finalTotal.toLocaleString()}
                </span>
              </div>
            </div>

            {/* Applied Coupon Summary + Till Notice */}
            {summary.appliedCouponCode && (
              <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-200">
                    <Tag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {t.couponAppliedLabel}: <strong className="font-mono text-white">{summary.appliedCouponCode}</strong>
                    </span>
                  </span>
                  <div className="text-right font-mono font-bold tabular-nums">
                    {(summary.couponDiscountKes || 0) > 0 && (
                      <span className="text-emerald-300">
                        -KES {(summary.couponDiscountKes || 0).toLocaleString()}
                      </span>
                    )}
                    {(summary.couponBonusPoints || 0) > 0 && (
                      <span className="text-amber-300 ml-2">
                        +{(summary.couponBonusPoints || 0).toLocaleString()} {t.loyaltyPointsUnit}
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-emerald-100/90 leading-snug">{t.couponTillNotice}</p>
              </div>
            )}

            {/* Shared Family Cart Per-Person Item Breakdown */}
            {summary.isSharedCart && Array.isArray(summary.memberItemBreakdown) && summary.memberItemBreakdown.length > 0 && (
              <div className="rounded-xl border border-sky-400/30 bg-sky-500/12 px-3.5 py-2.5 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-bold text-sky-200">
                    <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t.sharedCartMemberBreakdownTitle}</span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {summary.memberItemBreakdown.map((mb) => (
                    <span
                      key={mb.userId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/70 border border-white/15 text-[11px] text-white font-semibold"
                    >
                      <span>{mb.name}</span>
                      <span className="font-mono text-sky-300 tabular-nums">{mb.itemCount}</span>
                    </span>
                  ))}
                </div>
                <p className="text-[11px] text-sky-100/85">{t.sharedCartPointsOwnerOnlyHint}</p>
              </div>
            )}

            {/* Cart Code & Cashier Instruction (neutral message only) */}
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/45 px-4 py-3 text-center space-y-1.5">
              <span className="block text-[10px] uppercase tracking-widest text-emerald-200 font-bold">
                {t.goodbyeCartCodeLabel}
              </span>
              <p className="text-2xl sm:text-3xl font-black font-mono tracking-widest text-white select-all">
                {summary.shortCode}
              </p>
              <p className="text-[11px] sm:text-xs text-slate-200 leading-relaxed max-w-sm mx-auto">
                {t.goodbyeCashierInstruction}
              </p>
            </div>

            {/* Loyalty Summary — strictly real values from server, zero invented numbers */}
            {(hasEarnedPoints || hasRealBalance || isLoyaltyHeld) && (
              <div className="rounded-xl border border-amber-300/30 bg-amber-500/12 px-4 py-3 flex items-start gap-3">
                <span className="w-8 h-8 rounded-lg bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                  <Award className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 text-xs space-y-0.5">
                  {isLoyaltyHeld ? (
                    <p className="text-[11px] text-amber-100 font-semibold leading-relaxed">
                      {t.neutralLoyaltyPendingMsg}
                    </p>
                  ) : (
                    <>
                      {hasEarnedPoints && (
                        <p className="font-bold text-white tabular-nums">
                          {t.goodbyeEarnedPrefix} {summary.loyaltyEarnedOnCart!.toLocaleString()}{' '}
                          {t.loyaltyPointsUnit}
                        </p>
                      )}
                      {hasRealBalance && summary.loyaltyBalance !== null && (
                        <p className="text-amber-100 font-semibold tabular-nums">
                          {hasEarnedPoints ? t.goodbyeNewBalanceLabel : t.goodbyePointsBalanceLabel}:{' '}
                          {summary.loyaltyBalance.toLocaleString()} {t.loyaltyPointsUnit}
                        </p>
                      )}
                      {!hasEarnedPoints && (
                        <p className="text-[11px] text-slate-300">
                          {t.goodbyePointsPendingTill}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Share on WhatsApp + Save Receipt as PDF */}
            <div className="rounded-xl border border-white/12 bg-white/5 p-3.5 space-y-2.5">
              <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer min-h-[28px]">
                <input
                  type="checkbox"
                  checked={includeCartCodeInShare}
                  onChange={(e) => setIncludeCartCodeInShare(e.target.checked)}
                  className="w-4 h-4 rounded text-emerald-500"
                />
                <span>{t.shareIncludeCartCodeLabel}</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleShareOnWhatsApp()}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-emerald-400/40 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 text-xs font-bold flex items-center justify-center gap-1.5 transition"
                >
                  <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t.shareWhatsAppBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={isDownloadingPdf}
                  onClick={() => void handleSaveReceiptPdf()}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-white/25 bg-white/12 hover:bg-white/20 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
                >
                  <FileDown className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                  <span>{isDownloadingPdf ? t.receiptPdfDownloading : t.saveReceiptPdfBtn}</span>
                </button>
              </div>

              {showWhatsAppFallbackLink && (
                <a
                  href={whatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.shareWhatsAppBtn}</span>
                </a>
              )}

              <p className="text-[10px] text-slate-300 leading-relaxed">
                {t.shareWhatsAppPrivacyHint}
              </p>
              <p className="text-[10px] font-semibold text-amber-200">
                {t.receiptPdfDisclaimer}
              </p>
              {pdfNotice && (
                <p className="text-[11px] font-bold text-emerald-300">{pdfNotice}</p>
              )}
            </div>
          </div>

          {/* Primary & Secondary Action Buttons */}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isStartingNewCart}
              onClick={onStartNewCart}
              className="w-full min-h-[46px] px-4 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 active:scale-98 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-emerald-950/35 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              <span>{t.goodbyeStartNewCart}</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onViewRewards}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/20 bg-white/10 hover:bg-white/18 text-white font-semibold text-xs flex items-center justify-center gap-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                <Award className="w-4 h-4 text-amber-300" aria-hidden="true" />
                <span>{t.goodbyeViewRewards}</span>
              </button>

              <button
                type="button"
                onClick={onSignOutOrSignIn}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/20 bg-white/10 hover:bg-white/18 text-white font-semibold text-xs flex items-center justify-center gap-2 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                {isSignedIn ? (
                  <>
                    <LogOut className="w-4 h-4 text-rose-300" aria-hidden="true" />
                    <span>{t.goodbyeSignOut}</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4 text-emerald-300" aria-hidden="true" />
                    <span>{t.goodbyeSignIn}</span>
                  </>
                )}
              </button>
            </div>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={onBackToDashboard}
                className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-semibold text-slate-200 hover:text-white hover:bg-white/10 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.goodbyeBackDashboard}</span>
              </button>
            </div>
          </div>

          {/* Copyright Badge */}
          <div className="pt-3 border-t border-white/12 flex justify-center text-slate-200">
            <CopyrightBadge />
          </div>
        </div>
      </div>
    </section>
  );
};
