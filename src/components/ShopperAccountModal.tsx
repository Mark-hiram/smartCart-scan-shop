// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState } from 'react';
import {
  X,
  Download,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  Lock,
  ExternalLink,
  Fingerprint,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface ShopperAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPrivacy: () => void;
  onOpenTerms: () => void;
  onAccountDeleted: () => void;
  onOpenUnlockModal?: () => void;
}

export const ShopperAccountModal: React.FC<ShopperAccountModalProps> = ({
  isOpen,
  onClose,
  onOpenPrivacy,
  onOpenTerms,
  onAccountDeleted,
  onOpenUnlockModal,
}) => {
  const { user, token, logout } = useAuth();
  const { t } = useTranslation();

  useBodyScrollLock(isOpen);

  const [isDownloading, setIsDownloading] = useState(false);
  const [showDeleteForm, setShowDeleteForm] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen || !user || user.role !== 'shopper') return null;

  const handleDownloadData = async () => {
    if (!token || isDownloading) return;
    setErrorMsg(null);
    setIsDownloading(true);
    try {
      const res = await fetch('/api/shopper/account/export', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setErrorMsg(err?.error || 'Could not export your data.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'smartcart-my-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg('Network error preparing your data download.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || isDeleting) return;
    setErrorMsg(null);
    setIsDeleting(true);
    try {
      const res = await fetch('/api/shopper/account/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ password: confirmPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data?.error || 'Could not delete account.');
        return;
      }
      setConfirmPassword('');
      setShowDeleteForm(false);
      onClose();
      logout();
      onAccountDeleted();
    } catch {
      setErrorMsg('Network error deleting your account.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shopper-account-privacy-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            <h2
              id="shopper-account-privacy-title"
              className="text-sm font-bold text-slate-900 dark:text-white truncate"
            >
              {t.accountPrivacyTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeLabel}
            className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto overscroll-y-contain space-y-4 text-xs">
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
            <p className="font-bold text-slate-900 dark:text-white">{user.name}</p>
            <p className="text-slate-600 dark:text-slate-300 font-mono">{user.email}</p>
            <p className="text-slate-500 dark:text-slate-400 font-mono">{user.phone}</p>
          </div>

          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            {t.accountPrivacyDesc}
          </p>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
              {errorMsg}
            </div>
          )}

          {/* Fingerprint & Voice Unlock shortcut */}
          {onOpenUnlockModal && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenUnlockModal();
              }}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-emerald-400 text-slate-900 dark:text-white font-bold flex items-center justify-center gap-2 transition"
            >
              <Fingerprint className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{t.quickUnlockBtnLabel}</span>
            </button>
          )}

          {/* Download my data */}
          <button
            type="button"
            onClick={handleDownloadData}
            disabled={isDownloading}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 transition disabled:opacity-60"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isDownloading ? t.downloadingDataBtn : t.downloadMyDataBtn}</span>
          </button>

          {/* Legal links */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPrivacy();
              }}
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <span>{t.privacyNoticeLink}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTerms();
              }}
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <span>{t.termsOfUseLink}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          {/* Delete account section */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{t.deleteAccountSectionTitle}</span>
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.deleteAccountWarning}
            </p>

            {!showDeleteForm ? (
              <button
                type="button"
                onClick={() => {
                  setShowDeleteForm(true);
                  setErrorMsg(null);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-bold flex items-center justify-center gap-2 hover:bg-rose-100 dark:hover:bg-rose-950/50 transition"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>{t.deleteAccountTriggerBtn}</span>
              </button>
            ) : (
              <form onSubmit={handleDeleteAccount} className="space-y-3">
                <div>
                  <label
                    htmlFor="delete-account-password"
                    className="block font-bold text-slate-800 dark:text-slate-200 mb-1"
                  >
                    {t.deleteAccountPasswordLabel}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                    <input
                      id="delete-account-password"
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      placeholder="••••••••"
                      className="w-full h-11 pl-9 pr-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowDeleteForm(false);
                      setConfirmPassword('');
                      setErrorMsg(null);
                    }}
                    className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold"
                  >
                    {t.deleteAccountCancelBtn}
                  </button>
                  <button
                    type="submit"
                    disabled={isDeleting || !confirmPassword}
                    className="min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-60"
                  >
                    {isDeleting ? '...' : t.deleteAccountConfirmBtn}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
