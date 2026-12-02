// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState } from 'react';
import { Download, Smartphone, Share, PlusSquare, MoreVertical, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useTranslation } from '../utils/i18n';

export const PWAInstallBanner: React.FC = () => {
  const {
    canPromptNative,
    isInstalled,
    isIOS,
    isAndroid,
    shouldShowBanner,
    install,
    dismissBanner,
  } = usePWAInstall();
  const { t } = useTranslation();
  const [showInstructions, setShowInstructions] = useState(false);

  if (isInstalled || !shouldShowBanner) {
    return null;
  }

  const subtitle = canPromptNative
    ? t.pwaBannerSubtitle
    : isIOS
    ? t.pwaBannerIosSubtitle
    : t.pwaBannerAndroidSubtitle;

  const handlePrimaryClick = () => {
    if (canPromptNative) {
      void install();
    } else {
      setShowInstructions((prev) => !prev);
    }
  };

  return (
    <section
      role="region"
      aria-label={t.pwaBannerRegionLabel}
      className="relative z-20 w-full safe-x"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-2.5">
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-sm px-3.5 py-2.5 sm:px-4 sm:py-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                {canPromptNative ? (
                  <Download className="w-5 h-5" aria-hidden="true" />
                ) : (
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                  {t.pwaBannerTitle}
                </p>
                <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 leading-snug mt-0.5">
                  {subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <button
                type="button"
                onClick={handlePrimaryClick}
                aria-expanded={canPromptNative ? undefined : showInstructions}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 px-4 py-2 text-xs font-bold text-white shadow-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 whitespace-nowrap"
              >
                {canPromptNative ? (
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {canPromptNative
                    ? t.installApp
                    : showInstructions
                    ? t.pwaBannerHideStepsBtn
                    : t.installApp}
                </span>
              </button>

              <button
                type="button"
                onClick={dismissBanner}
                aria-label={t.pwaBannerDismissLabel}
                title={t.pwaBannerDismissLabel}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {!canPromptNative && showInstructions && (
            <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-200">
              {isIOS ? (
                <>
                  <div className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3 py-2">
                    <Share className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{t.pwaIosStep1}</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3 py-2">
                    <PlusSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{t.pwaIosStep2}</span>
                  </div>
                </>
              ) : isAndroid ? (
                <>
                  <div className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3 py-2">
                    <MoreVertical className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{t.pwaAndroidStep1}</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3 py-2">
                    <PlusSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{t.pwaAndroidStep2}</span>
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
