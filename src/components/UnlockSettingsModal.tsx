// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Fingerprint,
  Mic,
  MicOff,
  Lock,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { PortalType } from '../types';
import {
  enrollFingerprintCredential,
  enrollVoiceUnlock,
  getUnlockStatus,
  isPlatformAuthenticatorAvailable,
  isVoiceUnlockAllowedForPortalClient,
  isWebAuthnSupported,
  removeUnlockMethod,
  saveDeviceUnlockHint,
  UnlockStatusResponse,
} from '../utils/quickUnlock';
import {
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  SpeechRecognitionInstance,
} from '../utils/voiceCommands';

interface UnlockSettingsModalProps {
  isOpen: boolean;
  portal: PortalType | 'admin';
  onClose: () => void;
  onLockScreenNow: () => void;
}

export const UnlockSettingsModal: React.FC<UnlockSettingsModalProps> = ({
  isOpen,
  portal,
  onClose,
  onLockScreenNow,
}) => {
  const { user, token, reloadUser } = useAuth();
  const { t, language } = useTranslation();

  useBodyScrollLock(isOpen);

  const [status, setStatus] = useState<UnlockStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [platformBioAvailable, setPlatformBioAvailable] = useState<boolean>(isWebAuthnSupported());
  const [deviceLabel, setDeviceLabel] = useState('');
  const [enrollingFingerprint, setEnrollingFingerprint] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [voicePhrase, setVoicePhrase] = useState('');
  const [savingVoice, setSavingVoice] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const speechSupported = isSpeechRecognitionSupported();
  const webauthnSupported = isWebAuthnSupported();

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setIsListeningVoice(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopListening();
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);

    let cancelled = false;
    isPlatformAuthenticatorAvailable().then((avail) => {
      if (!cancelled) setPlatformBioAvailable(avail);
    });

    if (token) {
      setLoadingStatus(true);
      getUnlockStatus(token)
        .then((res) => {
          if (!cancelled) {
            setStatus(res);
            if (user) {
              saveDeviceUnlockHint(portal, {
                identifier: user.email,
                displayName: user.name,
                hasFingerprint: res.hasFingerprintUnlock,
                hasVoice: res.hasVoiceUnlock,
              });
            }
          }
        })
        .catch((err) => {
          if (!cancelled) setErrorMsg(err?.message || 'Could not load quick unlock status.');
        })
        .finally(() => {
          if (!cancelled) setLoadingStatus(false);
        });
    }

    return () => {
      cancelled = true;
      stopListening();
    };
  }, [isOpen, token]);

  if (!isOpen || !user) return null;

  const refreshStatus = async () => {
    if (!token) return;
    const res = await getUnlockStatus(token);
    setStatus(res);
    saveDeviceUnlockHint(portal, {
      identifier: user.email,
      displayName: user.name,
      hasFingerprint: res.hasFingerprintUnlock,
      hasVoice: res.hasVoiceUnlock,
    });
    await reloadUser();
  };

  const handleEnrollFingerprint = async () => {
    if (!token || enrollingFingerprint) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setEnrollingFingerprint(true);
    try {
      await enrollFingerprintCredential(token, deviceLabel.trim() || undefined);
      setDeviceLabel('');
      await refreshStatus();
      setSuccessMsg(t.fingerprintSuccessMsg);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not enroll fingerprint passkey.');
    } finally {
      setEnrollingFingerprint(false);
    }
  };

  const handleRemoveFingerprint = async (credentialId?: string) => {
    if (!token) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await removeUnlockMethod(token, 'fingerprint', credentialId);
      await refreshStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not remove fingerprint passkey.');
    }
  };

  const handleToggleSpeechCapture = () => {
    if (isListeningVoice) {
      stopListening();
      return;
    }
    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) return;

    setErrorMsg(null);
    try {
      const rec = new SpeechRec();
      rec.lang = language === 'sw' ? 'sw-KE' : 'en-KE';
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      rec.onstart = () => setIsListeningVoice(true);
      rec.onerror = (ev) => {
        setIsListeningVoice(false);
        if (ev.error === 'not-allowed') {
          setErrorMsg('Microphone permission was denied. You can type your secret phrase instead.');
        } else if (ev.error !== 'aborted') {
          setErrorMsg('Could not capture voice audio. Please try again or type your phrase.');
        }
      };
      rec.onend = () => {
        setIsListeningVoice(false);
        recognitionRef.current = null;
      };
      rec.onresult = (ev) => {
        let finalText = '';
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const item = ev.results[i];
          if (item[0]?.transcript) {
            finalText += `${item[0].transcript} `;
          }
        }
        const trimmed = finalText.trim();
        if (trimmed) {
          setVoicePhrase(trimmed);
        }
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsListeningVoice(false);
      setErrorMsg('Microphone capture could not start. Type your secret phrase instead.');
    }
  };

  const handleSaveVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || savingVoice) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingVoice(true);
    try {
      await enrollVoiceUnlock(token, currentPassword, voicePhrase, language);
      setCurrentPassword('');
      setVoicePhrase('');
      await refreshStatus();
      setSuccessMsg(t.voiceSuccessMsg);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save voice unlock phrase.');
    } finally {
      setSavingVoice(false);
    }
  };

  const handleRemoveVoice = async () => {
    if (!token) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await removeUnlockMethod(token, 'voice');
      await refreshStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not remove voice unlock.');
    }
  };

  const hasFingerprint = Boolean(status?.hasFingerprintUnlock ?? user.hasFingerprintUnlock);
  const voiceAllowed =
    isVoiceUnlockAllowedForPortalClient(portal, user.role) && status?.voiceUnlockAllowed !== false;
  const hasVoice = voiceAllowed && Boolean(status?.hasVoiceUnlock ?? user.hasVoiceUnlock);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unlock-settings-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h2 id="unlock-settings-title" className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {voiceAllowed ? t.quickUnlockTitle : t.fingerprintOnlyTitle}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeLabel}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto overscroll-y-contain space-y-5 text-xs">
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            {voiceAllowed ? t.quickUnlockSubtitle : t.fingerprintOnlySubtitle}
          </p>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Section 1: Fingerprint / Biometric Passkey */}
          <section className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <Fingerprint className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{t.fingerprintSectionTitle}</span>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  hasFingerprint
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                {hasFingerprint ? t.fingerprintEnabledBadge : t.fingerprintNotEnabledBadge}
              </span>
            </div>

            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">{t.fingerprintDesc}</p>

            {status?.credentials && status.credentials.length > 0 && (
              <div className="space-y-2">
                {status.credentials.map((cred) => (
                  <div
                    key={cred.credentialId}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Smartphone className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">{cred.deviceLabel}</p>
                        <p className="text-[10px] text-slate-400">
                          {new Date(cred.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveFingerprint(cred.credentialId)}
                      aria-label={`${t.fingerprintRemoveBtn} ${cred.deviceLabel}`}
                      className="min-h-[44px] px-3 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-semibold flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.fingerprintRemoveBtn}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {webauthnSupported ? (
              <div className="space-y-2">
                {!platformBioAvailable && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    {t.fingerprintUnsupportedHint}
                  </p>
                )}
                <div>
                  <label
                    htmlFor="fingerprint-device-label"
                    className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {t.fingerprintDeviceLabel}
                  </label>
                  <input
                    id="fingerprint-device-label"
                    type="text"
                    value={deviceLabel}
                    onChange={(e) => setDeviceLabel(e.target.value)}
                    placeholder={t.fingerprintDevicePlaceholder}
                    maxLength={60}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleEnrollFingerprint}
                  disabled={enrollingFingerprint || loadingStatus}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 transition disabled:opacity-60"
                >
                  <Fingerprint className="w-4 h-4 shrink-0" />
                  <span>{enrollingFingerprint ? t.fingerprintEnrollingBtn : t.fingerprintEnrollBtn}</span>
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                {t.fingerprintUnsupportedHint}
              </p>
            )}
          </section>

          {/* Section 2: Voice Passphrase Unlock (Shoppers & Staff only; disabled for Admin & Owner) */}
          {voiceAllowed && (
          <section className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <Mic className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{t.voiceSectionTitle}</span>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  hasVoice
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                }`}
              >
                {hasVoice ? t.voiceEnabledBadge : t.fingerprintNotEnabledBadge}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>{t.voiceSecurityWarningNote}</span>
            </div>

            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">{t.voiceDesc}</p>

            <form onSubmit={handleSaveVoice} className="space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="voice-passphrase-input"
                    className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {t.voicePassphraseLabel}
                  </label>
                  {speechSupported && (
                    <button
                      type="button"
                      onClick={handleToggleSpeechCapture}
                      className={`min-h-[44px] px-3 rounded-xl font-bold inline-flex items-center gap-1.5 text-[11px] transition ${
                        isListeningVoice
                          ? 'bg-rose-600 text-white animate-pulse motion-reduce:animate-none'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300 hover:bg-emerald-200'
                      }`}
                    >
                      {isListeningVoice ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>{isListeningVoice ? t.voiceStopListeningBtn : t.voiceSpeakToRecordBtn}</span>
                    </button>
                  )}
                </div>
                {isListeningVoice && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium mb-1">
                    {t.voiceListeningHint}
                  </p>
                )}
                {!speechSupported && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    {t.voiceMicUnavailableHint}
                  </p>
                )}
                <input
                  id="voice-passphrase-input"
                  type="text"
                  value={voicePhrase}
                  onChange={(e) => setVoicePhrase(e.target.value)}
                  placeholder={t.voicePassphrasePlaceholder}
                  required
                  minLength={12}
                  maxLength={120}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="voice-confirm-password"
                  className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {t.voiceCurrentPasswordLabel}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                  <input
                    id="voice-confirm-password"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={savingVoice || !voicePhrase.trim() || !currentPassword}
                  className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 transition disabled:opacity-60"
                >
                  <Mic className="w-4 h-4 shrink-0" />
                  <span>{savingVoice ? t.voiceSavingBtn : t.voiceSaveBtn}</span>
                </button>
                {hasVoice && (
                  <button
                    type="button"
                    onClick={handleRemoveVoice}
                    className="min-h-[44px] px-3 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.voiceRemoveBtn}</span>
                  </button>
                )}
              </div>
            </form>
          </section>
          )}

          {/* Section 3: Lock Screen Now */}
          <section className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {voiceAllowed ? t.lockAppNowDesc : t.fingerprintOnlyLockDesc}
            </p>
            <button
              type="button"
              onClick={() => {
                saveDeviceUnlockHint(portal, {
                  identifier: user.email,
                  displayName: user.name,
                  hasFingerprint,
                  hasVoice,
                });
                onLockScreenNow();
              }}
              className="w-full min-h-[44px] px-4 rounded-xl border-2 border-slate-900 dark:border-emerald-500 text-slate-900 dark:text-emerald-300 font-bold hover:bg-slate-900 hover:text-white dark:hover:bg-emerald-600 dark:hover:text-white transition flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" />
              <span>{t.lockAppNowBtn}</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
