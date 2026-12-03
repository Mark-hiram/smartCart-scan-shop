// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Store,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { SmartCartLogo } from './SmartCartLogo';
import { PortalBackgroundImage, usePreloadPortalSignInImage } from './PortalBackgroundImage';
import { CopyrightBadge } from './CopyrightBadge';

interface WelcomeScreenProps {
  onGetStarted: () => void;
  onSelectOwnerPortal: () => void;
  onSelectStaffPortal: () => void;
  onOpenPrivacy?: () => void;
  onOpenTerms?: () => void;
  /** Optional explicit override for reduced motion (defaults to OS prefers-reduced-motion). */
  reducedMotion?: boolean;
}

interface RippleState {
  id: number;
  xPercent: number;
  yPercent: number;
}

const EXIT_DURATION_MS = 240;

function usePrefersReducedMotion(): boolean {
  const [prefersReduced, setPrefersReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReduced(Boolean(mq.matches));
    sync();

    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(sync);
      return () => mq.removeListener(sync);
    }
  }, []);

  return prefersReduced;
}

const ScanBarcodeHighlightIcon: React.FC<{ animated: boolean }> = ({ animated }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="w-5 h-5 text-emerald-300"
  >
    {/* Viewfinder corner brackets */}
    <path
      d="M4 7.5V5.5C4 4.7 4.7 4 5.5 4H7.5M16.5 4H18.5C19.3 4 20 4.7 20 5.5V7.5M20 16.5V18.5C20 19.3 19.3 20 18.5 20H16.5M7.5 20H5.5C4.7 20 4 19.3 4 18.5V16.5"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
    />
    {/* Crisp barcode vertical bars */}
    <path
      d="M7.5 8.5V15.5M10.5 8.5V15.5M13.5 8.5V15.5M16.5 8.5V15.5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      opacity="0.85"
    />
    {/* Sweeping scanner beam */}
    <line
      x1="4.5"
      y1="12"
      x2="19.5"
      y2="12"
      stroke="#FBBF24"
      strokeWidth="1.8"
      strokeLinecap="round"
      className={animated ? 'welcome-scan-sweep' : undefined}
    />
  </svg>
);

const RunningTotalHighlightIcon: React.FC<{ animated: boolean }> = ({ animated }) => (
  <span
    aria-hidden="true"
    className="relative flex items-center justify-center w-5 h-5"
  >
    <span className="w-[18px] h-[18px] rounded-[5px] border-[1.7px] border-emerald-300 bg-slate-950/35 flex flex-col items-center justify-center overflow-hidden">
      <span className="h-[10px] w-full overflow-hidden flex items-start justify-center">
        <span
          className={`flex flex-col items-center font-mono text-[8px] font-bold leading-[10px] tabular-nums text-amber-300 ${
            animated ? 'welcome-total-strip' : ''
          }`}
        >
          <span className="h-[10px]">12</span>
          <span className="h-[10px]">48</span>
          <span className="h-[10px]">95</span>
          <span className="h-[10px]">12</span>
        </span>
      </span>
    </span>
  </span>
);

const LoyaltyStarHighlightIcon: React.FC<{ animated: boolean }> = ({ animated }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="w-5 h-5"
  >
    <path
      d="M12 3.2L14.45 8.16L19.92 8.95L15.96 12.81L16.9 18.26L12 15.69L7.1 18.26L8.04 12.81L4.08 8.95L9.55 8.16L12 3.2Z"
      stroke="#FBBF24"
      strokeWidth="1.8"
      strokeLinejoin="round"
      fill="rgba(251, 191, 36, 0.16)"
      style={{ transformOrigin: '12px 11.5px' }}
      className={animated ? 'welcome-star-twinkle' : undefined}
    />
  </svg>
);

const MiniCartPatrolIcon: React.FC = () => (
  <svg
    viewBox="0 0 28 16"
    fill="none"
    aria-hidden="true"
    className="w-7 h-4 shrink-0"
  >
    {/* Subtle trailing barcode lines */}
    <path
      d="M2 5V11M4.2 6V10"
      stroke="#FBBF24"
      strokeWidth="1.2"
      strokeLinecap="round"
      opacity="0.7"
    />
    {/* Tiny teal cart */}
    <path
      d="M8.5 4.2H11.5L13.5 11.2H22.2L24.2 6H12.2"
      stroke="#34D399"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="14.6" cy="13.8" r="1.35" fill="#14B8A6" />
    <circle cx="21.1" cy="13.8" r="1.35" fill="#14B8A6" />
  </svg>
);

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onGetStarted,
  onSelectOwnerPortal,
  onSelectStaffPortal,
  onOpenPrivacy,
  onOpenTerms,
  reducedMotion,
}) => {
  const { t } = useTranslation();
  const systemReducedMotion = usePrefersReducedMotion();
  const isReducedMotion = reducedMotion ?? systemReducedMotion;

  const sectionRef = useRef<HTMLElement | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const rippleTimerRef = useRef<number | null>(null);

  const [showWorkplaceChoices, setShowWorkplaceChoices] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [ripple, setRipple] = useState<RippleState | null>(null);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [isOffscreen, setIsOffscreen] = useState(false);

  usePreloadPortalSignInImage('shopper');

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      setIsTabHidden(document.visibilityState === 'hidden');
    };
    handleVisibility();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsOffscreen(!entry.isIntersecting);
        }
      },
      { threshold: 0.01 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(exitTimerRef.current);
      }
      if (rippleTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(rippleTimerRef.current);
      }
    };
  }, []);

  const triggerExit = (navigateCallback: () => void) => {
    if (isExiting) return;
    if (isReducedMotion) {
      navigateCallback();
      return;
    }
    setIsExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      navigateCallback();
    }, EXIT_DURATION_MS);
  };

  const handleGetStartedClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isExiting) return;
    if (!isReducedMotion) {
      const rect = e.currentTarget.getBoundingClientRect();
      const hasPointerCoords = e.clientX !== 0 || e.clientY !== 0;
      const xPercent =
        hasPointerCoords && rect.width > 0
          ? Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100))
          : 50;
      const yPercent =
        hasPointerCoords && rect.height > 0
          ? Math.max(15, Math.min(85, ((e.clientY - rect.top) / rect.height) * 100))
          : 50;
      setRipple({ id: Date.now(), xPercent, yPercent });
      rippleTimerRef.current = window.setTimeout(() => setRipple(null), 380);
    }
    triggerExit(onGetStarted);
  };

  const shouldPauseIdle = isReducedMotion || isTabHidden || isOffscreen;
  const isAnimated = !isReducedMotion;

  const highlights = [
    {
      key: 'scan',
      icon: <ScanBarcodeHighlightIcon animated={isAnimated} />,
      label: t.welcomeHighlightScan,
    },
    {
      key: 'total',
      icon: <RunningTotalHighlightIcon animated={isAnimated} />,
      label: t.welcomeHighlightTotal,
    },
    {
      key: 'loyalty',
      icon: <LoyaltyStarHighlightIcon animated={isAnimated} />,
      label: t.welcomeHighlightLoyalty,
    },
  ];

  const enterCardClass = (idx: number): string => {
    if (!isAnimated) return '';
    if (idx === 0) return 'welcome-card-enter-0';
    if (idx === 1) return 'welcome-card-enter-1';
    return 'welcome-card-enter-2';
  };

  const floatCardClass = (idx: number): string => {
    if (!isAnimated) return '';
    if (idx === 0) return 'welcome-card-float-0';
    if (idx === 1) return 'welcome-card-float-1';
    return 'welcome-card-float-2';
  };

  return (
    <section
      ref={sectionRef}
      aria-labelledby="welcome-heading"
      data-reduced-motion={isReducedMotion ? 'true' : 'false'}
      data-animations-paused={shouldPauseIdle ? 'true' : 'false'}
      className={`relative flex-1 min-h-[calc(100dvh-3.5rem)] flex flex-col justify-between px-4 py-5 sm:py-10 safe-x safe-bottom text-white ${
        isReducedMotion ? 'welcome-reduced-motion' : ''
      } ${shouldPauseIdle ? 'welcome-animations-paused' : ''}`}
    >
      {/* Real Supermarket Produce Photo Backdrop + Subtle Edge Vignette */}
      <PortalBackgroundImage portal="shopper" variant="backdrop" priority />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/30 via-transparent to-slate-950/50"
      />

      {/* Ambient Brand-Colour Glowing Shapes Behind Card (hidden under reduced motion) */}
      {isAnimated && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden select-none"
        >
          <div className="welcome-blob-1 absolute -top-16 -left-16 w-64 h-64 sm:w-80 sm:h-80 rounded-full bg-teal-400/20 blur-3xl" />
          <div className="welcome-blob-2 absolute top-1/3 -right-20 w-56 h-56 sm:w-72 sm:h-72 rounded-full bg-amber-400/15 blur-3xl" />
          <div className="welcome-blob-3 absolute -bottom-20 left-1/4 w-64 h-64 sm:w-80 sm:h-80 rounded-full bg-emerald-400/18 blur-3xl" />
        </div>
      )}

      <div
        className={`relative z-10 w-full max-w-xl mx-auto my-auto ${
          isExiting ? 'welcome-exit' : isReducedMotion ? 'welcome-reduced-fade' : ''
        }`}
      >
        <div className="welcome-card-shell rounded-3xl border border-white/15 bg-slate-900/76 backdrop-blur-md p-6 sm:p-8 shadow-2xl space-y-5 sm:space-y-6">
          {/* Logo & Brand Name */}
          <div className="flex flex-col items-center text-center space-y-3">
            <SmartCartLogo
              variant="full"
              tone="dark"
              size="lg"
              showTagline
              animateEntrance={isAnimated}
              className="drop-shadow-md"
            />

            <div className="space-y-2 pt-1">
              <h1
                id="welcome-heading"
                className={`text-2xl sm:text-3xl font-extrabold tracking-tight text-white leading-tight [text-wrap:balance] ${
                  isAnimated ? 'welcome-headline-enter' : ''
                }`}
              >
                {t.welcomeHeadline}
              </h1>
              <p
                className={`text-sm sm:text-base text-slate-200 max-w-md mx-auto leading-relaxed ${
                  isAnimated ? 'welcome-subtitle-enter' : ''
                }`}
              >
                {t.welcomeSubtitle}
              </p>
            </div>
          </div>

          {/* 3 Short Highlights with Stagger Entrance, Out-of-Phase Float, Hover/Focus Lift */}
          <ul
            aria-label={t.welcomeHeadline}
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3"
          >
            {highlights.map(({ key, icon, label }, idx) => (
              <li key={key} className={enterCardClass(idx)}>
                <div
                  tabIndex={0}
                  className="h-full rounded-2xl border border-white/15 bg-white/8 hover:bg-white/12 hover:border-emerald-300/40 px-3.5 py-3 shadow-sm hover:shadow-md hover:-translate-y-1 focus-visible:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 transition-[transform,background-color,border-color,box-shadow] duration-200"
                >
                  <div
                    className={`flex sm:flex-col items-center sm:text-center gap-3 sm:gap-2 w-full ${floatCardClass(
                      idx
                    )}`}
                  >
                    <span className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 flex items-center justify-center shrink-0">
                      {icon}
                    </span>
                    <span className="text-xs sm:text-[13px] font-semibold text-white leading-snug">
                      {label}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {/* Primary CTA & Supermarket / Staff Choice */}
          <div className="space-y-3 pt-1">
            <div className={`relative ${isAnimated ? 'welcome-cta-enter' : ''}`}>
              {isAnimated && (
                <span
                  aria-hidden="true"
                  className="welcome-cta-glow pointer-events-none absolute -inset-0.5 rounded-2xl border-2 border-emerald-300/75 bg-emerald-300/15"
                />
              )}
              <button
                type="button"
                disabled={isExiting}
                onClick={handleGetStartedClick}
                className="relative overflow-hidden w-full min-h-[48px] px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.97] text-slate-950 font-extrabold text-sm sm:text-base shadow-lg shadow-emerald-950/40 flex items-center justify-center gap-2 transition-[transform,background-color] duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:opacity-90"
              >
                {ripple && isAnimated && (
                  <span
                    key={ripple.id}
                    aria-hidden="true"
                    className="welcome-ripple pointer-events-none absolute w-40 h-40 rounded-full bg-white/45"
                    style={{ left: `${ripple.xPercent}%`, top: `${ripple.yPercent}%` }}
                  />
                )}
                <span className="relative z-10">{t.welcomeGetStarted}</span>
                <ArrowRight
                  className={`relative z-10 w-4 h-4 ${isAnimated ? 'welcome-arrow-nudge' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            <div className={`text-center ${isAnimated ? 'welcome-footer-enter' : ''}`}>
              <button
                type="button"
                aria-expanded={showWorkplaceChoices}
                aria-controls="welcome-workplace-choices"
                onClick={() => setShowWorkplaceChoices((prev) => !prev)}
                className="inline-flex items-center gap-1.5 min-h-[40px] py-1.5 px-3 text-xs sm:text-[13px] font-semibold text-emerald-200 hover:text-white underline underline-offset-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 rounded-lg"
              >
                <span>{t.welcomeStoreOrStaffLink}</span>
                {showWorkplaceChoices ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            {showWorkplaceChoices && (
              <div
                id="welcome-workplace-choices"
                className="rounded-2xl border border-white/15 bg-slate-950/70 p-3.5 space-y-2.5"
              >
                <p className="text-[11px] font-semibold text-slate-300 text-center">
                  {t.welcomeStoreOrStaffPrompt}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isExiting}
                    onClick={() => triggerExit(onSelectOwnerPortal)}
                    className="flex items-center gap-2.5 min-h-[48px] p-3 rounded-xl border border-white/15 bg-white/8 hover:bg-white/15 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                  >
                    <span className="w-8 h-8 rounded-lg bg-indigo-500/25 border border-indigo-300/35 text-indigo-200 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-white truncate">
                        {t.welcomeOwnerChoice}
                      </span>
                      <span className="block text-[10px] text-slate-300 truncate">
                        {t.welcomeOwnerDesc}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isExiting}
                    onClick={() => triggerExit(onSelectStaffPortal)}
                    className="flex items-center gap-2.5 min-h-[48px] p-3 rounded-xl border border-white/15 bg-white/8 hover:bg-white/15 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                  >
                    <span className="w-8 h-8 rounded-lg bg-sky-500/25 border border-sky-300/35 text-sky-200 flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-white truncate">
                        {t.welcomeStaffChoice}
                      </span>
                      <span className="block text-[10px] text-slate-300 truncate">
                        {t.welcomeStaffDesc}
                      </span>
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Discreet 10s rolling mini-cart patrol along bottom edge (hidden under reduced motion) */}
          {isAnimated && (
            <div aria-hidden="true" className="relative h-4 overflow-hidden select-none -mb-2">
              <div className="welcome-cart-patrol w-full flex items-center">
                <MiniCartPatrolIcon />
              </div>
            </div>
          )}

          {/* Discreet No-Payment Note, Legal Links & Copyright Badge (never any admin link) */}
          <div
            className={`pt-3 border-t border-white/12 flex flex-col items-center gap-1.5 text-slate-200 ${
              isAnimated ? 'welcome-footer-enter' : ''
            }`}
          >
            <p className="text-[11px] text-slate-300 text-center">
              {t.noPaymentFooterNote}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px]">
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  if (onOpenPrivacy) onOpenPrivacy();
                  else {
                    window.history.pushState({}, '', '/privacy');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }
                }}
                className="font-semibold text-emerald-300 hover:text-white underline underline-offset-2 py-1 px-1"
              >
                {t.privacyNoticeLink}
              </a>
              <span aria-hidden="true" className="text-white/30">
                ·
              </span>
              <a
                href="/terms"
                onClick={(e) => {
                  e.preventDefault();
                  if (onOpenTerms) onOpenTerms();
                  else {
                    window.history.pushState({}, '', '/terms');
                    window.dispatchEvent(new PopStateEvent('popstate'));
                  }
                }}
                className="font-semibold text-emerald-300 hover:text-white underline underline-offset-2 py-1 px-1"
              >
                {t.termsOfUseLink}
              </a>
            </div>
            <CopyrightBadge />
          </div>
        </div>
      </div>
    </section>
  );
};
