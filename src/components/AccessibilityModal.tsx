// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React from 'react';
import { X, Eye, Type, Hand, Mic } from 'lucide-react';
import { useAccessibility, TextSizeOption } from '../utils/accessibility';
import { useTranslation } from '../utils/i18n';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { GestureUserPreferences } from '../utils/gestureMenuConfig';

interface AccessibilityModalProps {
  isOpen: boolean;
  onClose: () => void;
  showGestureSettings?: boolean;
  gesturePrefs?: GestureUserPreferences;
  clapListening?: boolean;
  onUpdateGesturePrefs?: (next: Partial<GestureUserPreferences>) => void;
  onOpenGestureMenu?: () => void;
}

export const AccessibilityModal: React.FC<AccessibilityModalProps> = ({
  isOpen,
  onClose,
  showGestureSettings = false,
  gesturePrefs,
  clapListening = false,
  onUpdateGesturePrefs,
  onOpenGestureMenu,
}) => {
  const { textSize, highContrast, setTextSize, setHighContrast } = useAccessibility();
  const { t } = useTranslation();

  useBodyScrollLock(isOpen);

  if (!isOpen) return null;

  const sizeOptions: Array<{ id: TextSizeOption; label: string; previewClass: string }> = [
    { id: 'normal', label: t.a11ySizeNormal, previewClass: 'text-xs' },
    { id: 'large', label: t.a11ySizeLarge, previewClass: 'text-sm' },
    { id: 'xlarge', label: t.a11ySizeXLarge, previewClass: 'text-base' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="a11y-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in motion-reduce:animate-none"
    >
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Eye className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
            <h3 id="a11y-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
              {t.a11yTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeLabel}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <Type className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              <span className="text-xs font-bold text-slate-900 dark:text-white">{t.a11yTextSize}</span>
            </div>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t.a11yTextSize}>
              {sizeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={textSize === opt.id}
                  onClick={() => setTextSize(opt.id)}
                  className={`min-h-[44px] px-2 py-2 rounded-xl border font-bold transition ${opt.previewClass} ${
                    textSize === opt.id
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white">{t.a11yHighContrast}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                {t.a11yHighContrastDesc}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={highContrast}
              aria-label={t.a11yHighContrast}
              onClick={() => setHighContrast(!highContrast)}
              className={`min-w-[52px] min-h-[44px] flex items-center justify-center rounded-xl px-3 text-xs font-bold transition shrink-0 ${
                highContrast
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {highContrast ? t.onLabel : t.offLabel}
            </button>
          </div>

          {/* Hands-Free Hand-Gesture & Clap-to-Deploy Settings (signed-in users) */}
          {showGestureSettings && gesturePrefs && onUpdateGesturePrefs && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Hand className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      {t.gestureSettingsSectionTitle}
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                    {t.gestureSettingsEnabledDesc}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={gesturePrefs.enabled}
                  aria-label={t.gestureSettingsSectionTitle}
                  onClick={() =>
                    onUpdateGesturePrefs({
                      enabled: !gesturePrefs.enabled,
                      clapToDeploy: !gesturePrefs.enabled ? gesturePrefs.clapToDeploy : false,
                    })
                  }
                  className={`min-w-[52px] min-h-[44px] flex items-center justify-center rounded-xl px-3 text-xs font-bold transition shrink-0 ${
                    gesturePrefs.enabled
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {gesturePrefs.enabled ? t.onLabel : t.offLabel}
                </button>
              </div>

              {gesturePrefs.enabled && (
                <>
                  <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Mic className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          {t.gestureClapToggleTitle}
                        </p>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                        {clapListening ? t.gestureClapArmedTitle : t.gestureClapToggleDesc}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={gesturePrefs.clapToDeploy}
                      aria-label={t.gestureClapToggleTitle}
                      onClick={() =>
                        onUpdateGesturePrefs({
                          clapToDeploy: !gesturePrefs.clapToDeploy,
                        })
                      }
                      className={`min-w-[52px] min-h-[44px] flex items-center justify-center rounded-xl px-3 text-xs font-bold transition shrink-0 ${
                        gesturePrefs.clapToDeploy
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {gesturePrefs.clapToDeploy ? t.onLabel : t.offLabel}
                    </button>
                  </div>

                  {gesturePrefs.clapToDeploy && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        {t.gestureClapPatternLabel}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onUpdateGesturePrefs({ clapCount: 2 })}
                          className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold border transition ${
                            gesturePrefs.clapCount === 2
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {t.gestureClapDouble}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateGesturePrefs({ clapCount: 1 })}
                          className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold border transition ${
                            gesturePrefs.clapCount === 1
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {t.gestureClapSingle}
                        </button>
                      </div>
                    </div>
                  )}

                  {onOpenGestureMenu && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenGestureMenu();
                      }}
                      className="w-full min-h-[44px] py-2 rounded-xl border border-teal-600/40 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 text-teal-900 dark:text-teal-200 text-xs font-bold transition"
                    >
                      {t.gestureSettingsOpenNowBtn}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">{t.a11ySavedNote}</p>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] py-2.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold transition"
          >
            {t.doneLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
