// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState, useEffect } from 'react';
import { Hand, ShieldCheck, Camera, Mic, X } from 'lucide-react';
import { useTranslation } from '../utils/i18n';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface GestureConsentModalProps {
  isOpen: boolean;
  defaultClapEnabled?: boolean;
  defaultClapCount?: 1 | 2;
  onCancel: () => void;
  onAccept: (options: { enableClapToDeploy: boolean; clapCount: 1 | 2; openOverlayNow: boolean }) => void;
}

export const GestureConsentModal: React.FC<GestureConsentModalProps> = ({
  isOpen,
  defaultClapEnabled = true,
  defaultClapCount = 2,
  onCancel,
  onAccept,
}) => {
  const { t } = useTranslation();
  const [enableClap, setEnableClap] = useState(defaultClapEnabled);
  const [clapCount, setClapCount] = useState<1 | 2>(defaultClapCount);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setEnableClap(defaultClapEnabled);
      setClapCount(defaultClapCount);
    }
  }, [isOpen, defaultClapEnabled, defaultClapCount]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gesture-consent-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md bg-[#07182b] text-slate-50 rounded-3xl shadow-2xl border border-teal-500/35 max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="p-5 pb-3.5 border-b border-teal-500/20 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-500/20 border border-teal-400/40 flex items-center justify-center shrink-0">
              <Hand className="w-5 h-5 text-teal-300" aria-hidden="true" />
            </div>
            <h2 id="gesture-consent-title" className="text-base font-bold text-white truncate">
              {t.gestureConsentTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t.closeLabel}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
          <p className="text-sm text-slate-200 leading-relaxed">
            {t.gestureConsentIntro}
          </p>

          <ul className="space-y-2.5 text-xs text-slate-200">
            <li className="flex items-start gap-2.5">
              <Camera className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{t.gestureConsentCameraLocal}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Mic className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{t.gestureConsentClapLocal}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{t.gestureConsentSafeNav}</span>
            </li>
          </ul>

          {/* Clap-to-Deploy Option */}
          <div className="p-3.5 rounded-2xl bg-[#0b233d] border border-teal-500/30 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-white">{t.gestureClapToggleTitle}</p>
                <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                  {t.gestureClapToggleDesc}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enableClap}
                aria-label={t.gestureClapToggleTitle}
                onClick={() => setEnableClap((v) => !v)}
                className={`min-w-[54px] min-h-[44px] px-3 rounded-xl text-xs font-bold transition shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                  enableClap
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                }`}
              >
                {enableClap ? t.onLabel : t.offLabel}
              </button>
            </div>

            {enableClap && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-teal-500/20">
                <span className="text-[11px] font-medium text-slate-200">{t.gestureClapPatternLabel}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setClapCount(2)}
                    className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold border transition ${
                      clapCount === 2
                        ? 'bg-teal-500 text-slate-950 border-teal-300'
                        : 'bg-slate-800/80 text-slate-200 border-slate-600 hover:border-teal-400'
                    }`}
                  >
                    {t.gestureClapDouble}
                  </button>
                  <button
                    type="button"
                    onClick={() => setClapCount(1)}
                    className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold border transition ${
                      clapCount === 1
                        ? 'bg-teal-500 text-slate-950 border-teal-300'
                        : 'bg-slate-800/80 text-slate-200 border-slate-600 hover:border-teal-400'
                    }`}
                  >
                    {t.gestureClapSingle}
                  </button>
                </div>
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-300 text-center">
            {t.gestureConsentSettingsHint}
          </p>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-600 bg-slate-800/70 hover:bg-slate-800 text-slate-100 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            >
              {t.cancelLabel}
            </button>
            {enableClap && (
              <button
                type="button"
                onClick={() =>
                  onAccept({
                    enableClapToDeploy: true,
                    clapCount,
                    openOverlayNow: false,
                  })
                }
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-teal-400/60 bg-teal-950 hover:bg-teal-900 text-teal-100 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
              >
                {t.gestureConsentArmClapBtn}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onAccept({
                  enableClapToDeploy: enableClap,
                  clapCount,
                  openOverlayNow: true,
                })
              }
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              {t.gestureConsentOpenNowBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
