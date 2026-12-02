// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useRef, useState } from 'react';
import { Fingerprint, Mic, MicOff, ArrowRight } from 'lucide-react';
import { PortalType } from '../types';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import {
  isVoiceUnlockAllowedForPortalClient,
  isWebAuthnSupported,
  loadDeviceUnlockHint,
  verifyFingerprintUnlock,
  verifyVoiceUnlock,
} from '../utils/quickUnlock';
import {
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  SpeechRecognitionInstance,
} from '../utils/voiceCommands';

interface QuickUnlockBarProps {
  portal: PortalType | 'admin';
  identifier: string;
  onPrefillIdentifier: (id: string) => void;
  onError: (msg: string) => void;
  onSuccess?: () => void;
}

export const QuickUnlockBar: React.FC<QuickUnlockBarProps> = ({
  portal,
  identifier,
  onPrefillIdentifier,
  onError,
  onSuccess,
}) => {
  const { completeSessionLogin } = useAuth();
  const { t, language } = useTranslation();

  const [showVoiceInput, setShowVoiceInput] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const webauthnSupported = isWebAuthnSupported();
  const speechSupported = isSpeechRecognitionSupported();
  const voiceAllowed = isVoiceUnlockAllowedForPortalClient(portal);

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
    stopMic();
    setShowVoiceInput(false);
    const hint = loadDeviceUnlockHint(portal);
    if (hint?.identifier && !identifier.trim()) {
      onPrefillIdentifier(hint.identifier);
    }
    return () => stopMic();
  }, [portal]);

  if (!webauthnSupported && !voiceAllowed) {
    return null;
  }

  const handleFingerprintClick = async () => {
    if (isVerifying) return;
    const hint = loadDeviceUnlockHint(portal);
    const resolvedId = identifier.trim() || hint?.identifier || '';
    if (!resolvedId) {
      onError(voiceAllowed ? t.quickUnlockIdentifierHint : t.fingerprintOnlyIdentifierHint);
      return;
    }
    if (!identifier.trim()) {
      onPrefillIdentifier(resolvedId);
    }

    onError('');
    setIsVerifying(true);
    try {
      const payload = await verifyFingerprintUnlock(resolvedId, portal);
      completeSessionLogin(payload);
      if (onSuccess) onSuccess();
    } catch (err: any) {
      onError(err?.message || 'Fingerprint unlock failed.');
    } finally {
      setIsVerifying(false);
    }
  };

  const submitVoiceTranscript = async (spoken: string, alts?: string[]) => {
    if (isVerifying || !spoken.trim()) return;
    const hint = loadDeviceUnlockHint(portal);
    const resolvedId = identifier.trim() || hint?.identifier || '';
    if (!resolvedId) {
      onError(t.quickUnlockIdentifierHint);
      return;
    }
    if (!identifier.trim()) {
      onPrefillIdentifier(resolvedId);
    }

    onError('');
    setIsVerifying(true);
    try {
      const payload = await verifyVoiceUnlock(resolvedId, portal, spoken, alts);
      completeSessionLogin(payload);
      setVoiceTranscript('');
      setShowVoiceInput(false);
      if (onSuccess) onSuccess();
    } catch (err: any) {
      onError(err?.message || 'Voice unlock failed.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleVoiceButtonClick = () => {
    if (isListening) {
      stopMic();
      return;
    }

    const hint = loadDeviceUnlockHint(portal);
    const resolvedId = identifier.trim() || hint?.identifier || '';
    if (!resolvedId) {
      onError(t.quickUnlockIdentifierHint);
      return;
    }
    if (!identifier.trim()) {
      onPrefillIdentifier(resolvedId);
    }

    setShowVoiceInput(true);
    onError('');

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
          onError('Microphone permission denied. Type your secret voice phrase below.');
        } else if (ev.error !== 'aborted') {
          onError('Could not hear voice phrase clearly. Try again or type it below.');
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
          setVoiceTranscript(primary);
          submitVoiceTranscript(primary, alts);
        }
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  return (
    <div className="pt-2 space-y-2.5">
      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        <span>{t.quickUnlockBarLabel}</span>
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
      </div>

      <div className={`grid gap-2 ${webauthnSupported && voiceAllowed ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {webauthnSupported && (
          <button
            type="button"
            onClick={handleFingerprintClick}
            disabled={isVerifying}
            className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:border-emerald-400 text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-60"
          >
            <Fingerprint className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">{t.unlockWithFingerprintBtn}</span>
          </button>
        )}

        {voiceAllowed && (
          <button
            type="button"
            onClick={handleVoiceButtonClick}
            disabled={isVerifying}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-60 ${
              isListening
                ? 'border-rose-400 bg-rose-600 text-white animate-pulse motion-reduce:animate-none'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:border-emerald-400 text-slate-800 dark:text-slate-100'
            }`}
          >
            {isListening ? (
              <MicOff className="w-4 h-4 shrink-0" />
            ) : (
              <Mic className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span className="truncate">
              {isListening ? t.voiceStopListeningBtn : t.unlockWithVoiceBtn}
            </span>
          </button>
        )}
      </div>

      {voiceAllowed && showVoiceInput && (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
          <label
            htmlFor={`quick-unlock-voice-${portal}`}
            className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200"
          >
            {isListening
              ? t.quickUnlockListeningStatus
              : speechSupported
              ? t.quickUnlockVoicePromptLabel
              : t.voiceMicUnavailableHint}
          </label>
          <div className="flex gap-2">
            <input
              id={`quick-unlock-voice-${portal}`}
              type="password"
              value={voiceTranscript}
              onChange={(e) => setVoiceTranscript(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitVoiceTranscript(voiceTranscript);
                }
              }}
              placeholder={t.quickUnlockVoicePlaceholder}
              className="flex-1 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs"
            />
            <button
              type="button"
              onClick={() => submitVoiceTranscript(voiceTranscript)}
              disabled={isVerifying || !voiceTranscript.trim()}
              aria-label={t.quickUnlockVoiceSubmitBtn}
              className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-60"
            >
              <span>{t.quickUnlockVoiceSubmitBtn}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
