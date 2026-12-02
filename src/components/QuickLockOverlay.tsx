// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useRef, useState } from 'react';
import {
  Lock,
  Fingerprint,
  Mic,
  MicOff,
  AlertCircle,
  KeyRound,
  LogOut,
  ArrowRight,
} from 'lucide-react';
import { PortalType } from '../types';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { PortalBackgroundImage } from './PortalBackgroundImage';
import { SmartCartSignInLogo } from './SmartCartLogo';
import {
  isVoiceUnlockAllowedForPortalClient,
  isWebAuthnSupported,
  verifyFingerprintUnlock,
  verifyVoiceUnlock,
} from '../utils/quickUnlock';
import {
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  SpeechRecognitionInstance,
} from '../utils/voiceCommands';

export interface LockedAccountContext {
  identifier: string;
  displayName: string;
  portal: PortalType | 'admin';
  hasFingerprint: boolean;
  hasVoice: boolean;
}

interface QuickLockOverlayProps {
  lockedAccount: LockedAccountContext;
  onUnlocked: () => void;
  onSwitchAccount: () => void;
}

export const QuickLockOverlay: React.FC<QuickLockOverlayProps> = ({
  lockedAccount,
  onUnlocked,
  onSwitchAccount,
}) => {
  const { login, completeSessionLogin } = useAuth();
  const { t, language } = useTranslation();

  const [unlockMode, setUnlockMode] = useState<'quick' | 'voice' | 'password'>('quick');
  const [voiceInput, setVoiceInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const webauthnSupported = isWebAuthnSupported();
  const speechSupported = isSpeechRecognitionSupported();
  const voiceAllowed = isVoiceUnlockAllowedForPortalClient(lockedAccount.portal);

  const stopMic = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
  };

  useEffect(() => {
    return () => stopMic();
  }, []);

  const handleFingerprintUnlock = async () => {
    if (isVerifying) return;
    setErrorMsg(null);
    setIsVerifying(true);
    try {
      const payload = await verifyFingerprintUnlock(lockedAccount.identifier, lockedAccount.portal);
      completeSessionLogin(payload);
      onUnlocked();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Fingerprint unlock failed.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleVoiceSubmit = async (transcriptToTry: string, alternatives?: string[]) => {
    if (isVerifying || !transcriptToTry.trim()) return;
    setErrorMsg(null);
    setIsVerifying(true);
    try {
      const payload = await verifyVoiceUnlock(
        lockedAccount.identifier,
        lockedAccount.portal,
        transcriptToTry,
        alternatives
      );
      completeSessionLogin(payload);
      onUnlocked();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Voice unlock failed.');
    } finally {
      setIsVerifying(false);
    }
  };

  const startVoiceListen = () => {
    setUnlockMode('voice');
    setErrorMsg(null);
    if (isListening) {
      stopMic();
      return;
    }
    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) return;

    try {
      const rec = new SpeechRec();
      rec.lang = language === 'sw' ? 'sw-KE' : 'en-KE';
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 4;

      rec.onstart = () => setIsListening(true);
      rec.onerror = (ev) => {
        setIsListening(false);
        if (ev.error === 'not-allowed') {
          setErrorMsg('Microphone access denied. Type your secret phrase below.');
        } else if (ev.error !== 'aborted') {
          setErrorMsg('Could not hear voice phrase cleanly. Try speaking again or type it below.');
        }
      };
      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };
      rec.onresult = (ev) => {
        const result = ev.results[0];
        if (!result) return;
        const primary = result[0]?.transcript?.trim() || '';
        const alts: string[] = [];
        for (let i = 0; i < result.length; i += 1) {
          const alt = result[i]?.transcript?.trim();
          if (alt) alts.push(alt);
        }
        if (primary) {
          setVoiceInput(primary);
          handleVoiceSubmit(primary, alts);
        }
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsListening(false);
      setErrorMsg('Could not start voice microphone. Type your secret phrase below.');
    }
  };

  const handlePasswordUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isVerifying) return;
    setErrorMsg(null);
    setIsVerifying(true);
    const res = await login(lockedAccount.identifier, passwordInput, lockedAccount.portal);
    setIsVerifying(false);
    if (res.success) {
      setPasswordInput('');
      onUnlocked();
    } else {
      setErrorMsg(res.error || 'Incorrect password.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-lock-screen-title"
    >
      <PortalBackgroundImage portal={lockedAccount.portal} variant="backdrop" priority />

      <div className="relative z-10 w-full max-w-md portal-surface-card bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <SmartCartSignInLogo />

        <div className="text-center space-y-1.5">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
            <Lock className="w-6 h-6 text-emerald-700 dark:text-emerald-400" />
          </div>
          <h1 id="quick-lock-screen-title" className="text-lg font-black text-slate-900 dark:text-white">
            {t.lockScreenTitle}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {voiceAllowed ? t.lockScreenSubtitle : t.fingerprintOnlyLockSubtitle}{' '}
            <strong className="text-slate-900 dark:text-white">{lockedAccount.displayName}</strong>
          </p>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {lockedAccount.identifier}
          </p>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Primary Quick Unlock Action Buttons */}
        <div className={`grid grid-cols-1 gap-2.5 ${webauthnSupported && voiceAllowed ? 'sm:grid-cols-2' : ''}`}>
          {webauthnSupported && (
            <button
              type="button"
              onClick={handleFingerprintUnlock}
              disabled={isVerifying}
              className="min-h-[48px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-60"
            >
              <Fingerprint className="w-4 h-4 shrink-0" />
              <span>{t.unlockWithFingerprintBtn}</span>
            </button>
          )}
          {voiceAllowed && (
            <button
              type="button"
              onClick={() => {
                if (speechSupported) {
                  startVoiceListen();
                } else {
                  setUnlockMode('voice');
                  setErrorMsg(null);
                }
              }}
              disabled={isVerifying}
              className={`min-h-[48px] px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60 ${
                isListening
                  ? 'bg-rose-600 text-white animate-pulse motion-reduce:animate-none'
                  : 'bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white border border-slate-700'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4 shrink-0" /> : <Mic className="w-4 h-4 shrink-0" />}
              <span>{isListening ? t.voiceStopListeningBtn : t.unlockWithVoiceBtn}</span>
            </button>
          )}
        </div>

        {/* Voice phrase verification panel */}
        {voiceAllowed && unlockMode === 'voice' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleVoiceSubmit(voiceInput);
            }}
            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5"
          >
            <label
              htmlFor="lock-voice-phrase"
              className="block text-[11px] font-bold text-slate-700 dark:text-slate-200"
            >
              {t.quickUnlockVoicePromptLabel}
            </label>
            {isListening && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
                {t.quickUnlockListeningStatus}
              </p>
            )}
            <div className="flex gap-2">
              <input
                id="lock-voice-phrase"
                type="password"
                value={voiceInput}
                onChange={(e) => setVoiceInput(e.target.value)}
                placeholder={t.quickUnlockVoicePlaceholder}
                className="flex-1 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
              />
              <button
                type="submit"
                disabled={isVerifying || !voiceInput.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs disabled:opacity-60"
              >
                {t.quickUnlockVoiceSubmitBtn}
              </button>
            </div>
          </form>
        )}

        {/* Password fallback panel */}
        {unlockMode === 'password' && (
          <form
            onSubmit={handlePasswordUnlock}
            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5"
          >
            <label
              htmlFor="lock-password-input"
              className="block text-[11px] font-bold text-slate-700 dark:text-slate-200"
            >
              {t.password}
            </label>
            <div className="flex gap-2">
              <input
                id="lock-password-input"
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="••••••••"
                required
                className="flex-1 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
              />
              <button
                type="submit"
                disabled={isVerifying || !passwordInput}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 disabled:opacity-60"
              >
                <span>{t.login}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        )}

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              stopMic();
              setUnlockMode(unlockMode === 'password' ? 'quick' : 'password');
              setErrorMsg(null);
            }}
            className="min-h-[44px] px-3 rounded-xl font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 inline-flex items-center gap-1.5"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{t.unlockWithPasswordBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopMic();
              onSwitchAccount();
            }}
            className="min-h-[44px] px-3 rounded-xl font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t.switchAccountBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
