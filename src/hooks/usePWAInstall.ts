// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PWAPlatform = 'ios' | 'android' | 'desktop';

const DISMISS_STORAGE_KEY = 'smartcart_pwa_banner_dismissed_at';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export function detectPWAEnvironment(
  win: Partial<Window> | undefined = typeof window !== 'undefined' ? window : undefined
): {
  isStandalone: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  platform: PWAPlatform;
} {
  if (!win) {
    return { isStandalone: false, isIOS: false, isAndroid: false, platform: 'desktop' };
  }

  const nav = (win.navigator || {}) as {
    userAgent?: string;
    platform?: string;
    maxTouchPoints?: number;
    standalone?: boolean;
  };
  const doc = win.document as { referrer?: string } | undefined;
  const matchMediaFn = typeof win.matchMedia === 'function' ? win.matchMedia.bind(win) : null;

  const isStandalone = Boolean(
    matchMediaFn?.('(display-mode: standalone)')?.matches ||
      matchMediaFn?.('(display-mode: fullscreen)')?.matches ||
      matchMediaFn?.('(display-mode: minimal-ui)')?.matches ||
      nav.standalone === true ||
      doc?.referrer?.startsWith('android-app://')
  );

  const ua = String(nav.userAgent || '').toLowerCase();
  const isIPadDesktopMode = nav.platform === 'MacIntel' && Number(nav.maxTouchPoints || 0) > 1;
  const isIOS = /iphone|ipad|ipod/.test(ua) || isIPadDesktopMode;
  const isAndroid = /android/.test(ua) && !isIOS;
  const platform: PWAPlatform = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';

  return { isStandalone, isIOS, isAndroid, platform };
}

export function readPWABannerDismissedRecently(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined'
    ? (() => {
        try {
          return window.localStorage;
        } catch {
          return undefined;
        }
      })()
    : undefined,
  now = Date.now()
): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && ts > 0 && now - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function persistPWABannerDismissed(
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? (() => {
        try {
          return window.localStorage;
        } catch {
          return undefined;
        }
      })()
    : undefined,
  now = Date.now()
): void {
  if (!storage) return;
  try {
    storage.setItem(DISMISS_STORAGE_KEY, String(now));
  } catch {
    // Ignore storage failures in private browsing or locked webviews
  }
}

interface SharedPWAState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isBannerDismissed: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  platform: PWAPlatform;
}

const initialEnv = detectPWAEnvironment();
let sharedState: SharedPWAState = {
  deferredPrompt: null,
  isInstalled: initialEnv.isStandalone,
  isBannerDismissed: readPWABannerDismissedRecently(),
  isIOS: initialEnv.isIOS,
  isAndroid: initialEnv.isAndroid,
  platform: initialEnv.platform,
};

const listeners = new Set<() => void>();
let globalListenersAttached = false;

function emitStateChange() {
  for (const listener of listeners) {
    listener();
  }
}

function attachGlobalListeners() {
  if (globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = true;

  const syncEnv = () => {
    const env = detectPWAEnvironment(window);
    if (
      env.isStandalone !== sharedState.isInstalled ||
      env.isIOS !== sharedState.isIOS ||
      env.isAndroid !== sharedState.isAndroid ||
      env.platform !== sharedState.platform
    ) {
      sharedState = {
        ...sharedState,
        isInstalled: sharedState.isInstalled || env.isStandalone,
        isIOS: env.isIOS,
        isAndroid: env.isAndroid,
        platform: env.platform,
      };
      emitStateChange();
    }
  };

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedState = {
      ...sharedState,
      deferredPrompt: e as BeforeInstallPromptEvent,
    };
    emitStateChange();
  });

  window.addEventListener('appinstalled', () => {
    sharedState = {
      ...sharedState,
      isInstalled: true,
      deferredPrompt: null,
    };
    emitStateChange();
  });

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncEnv);
    }
  }

  const navWithRelated = window.navigator as Navigator & {
    getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string }>>;
  };
  if (typeof navWithRelated.getInstalledRelatedApps === 'function') {
    navWithRelated
      .getInstalledRelatedApps()
      .then((apps) => {
        if (Array.isArray(apps) && apps.length > 0 && !sharedState.isInstalled) {
          sharedState = {
            ...sharedState,
            isInstalled: true,
            deferredPrompt: null,
          };
          emitStateChange();
        }
      })
      .catch(() => {
        // Ignore browser support / permission issues
      });
  }
}

attachGlobalListeners();

export function usePWAInstall() {
  const [state, setState] = useState<SharedPWAState>(sharedState);

  useEffect(() => {
    attachGlobalListeners();
    const env = detectPWAEnvironment(window);
    const dismissed = readPWABannerDismissedRecently();
    if (
      env.isStandalone !== sharedState.isInstalled ||
      env.isIOS !== sharedState.isIOS ||
      env.isAndroid !== sharedState.isAndroid ||
      dismissed !== sharedState.isBannerDismissed
    ) {
      sharedState = {
        ...sharedState,
        isInstalled: sharedState.isInstalled || env.isStandalone,
        isIOS: env.isIOS,
        isAndroid: env.isAndroid,
        platform: env.platform,
        isBannerDismissed: dismissed,
      };
    }
    setState(sharedState);

    const handleChange = () => {
      setState({ ...sharedState });
    };
    listeners.add(handleChange);
    return () => {
      listeners.delete(handleChange);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    const promptEvent = sharedState.deferredPrompt;
    if (!promptEvent) return false;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        sharedState = {
          ...sharedState,
          isInstalled: true,
          deferredPrompt: null,
        };
        emitStateChange();
        return true;
      }
      sharedState = {
        ...sharedState,
        deferredPrompt: null,
      };
      emitStateChange();
      return false;
    } catch {
      return false;
    }
  };

  const dismissBanner = () => {
    persistPWABannerDismissed();
    sharedState = {
      ...sharedState,
      isBannerDismissed: true,
    };
    emitStateChange();
  };

  const canPromptNative = Boolean(state.deferredPrompt);
  const shouldShowBanner =
    !state.isInstalled &&
    !state.isBannerDismissed &&
    (state.isIOS || state.isAndroid || canPromptNative);

  return {
    isInstallable: canPromptNative,
    canPromptNative,
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    isAndroid: state.isAndroid,
    platform: state.platform,
    isBannerDismissed: state.isBannerDismissed,
    shouldShowBanner,
    install,
    dismissBanner,
  };
}
