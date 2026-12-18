// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState, useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useTranslation } from './utils/i18n';
import { AccessibilityProvider } from './utils/accessibility';
import { Header } from './components/Header';
import { StoreModal } from './components/StoreModal';
import { AuthModal } from './components/AuthModal';
import { AccessibilityModal } from './components/AccessibilityModal';
import { FeedbackModal } from './components/FeedbackModal';
import { LegalFooter } from './components/LegalFooter';
import { ShopperView } from './views/ShopperView';
import { CashierView, CashierTab } from './views/CashierView';
import { OwnerView, OwnerTab } from './views/OwnerView';
import { AdminView, AdminTab } from './views/AdminView';
import { AboutView } from './views/AboutView';
import { LegalDocumentView } from './views/LegalDocumentView';
import { AdminLoginView } from './components/AdminLoginView';
import { PortalLoginView } from './components/PortalLoginView';
import { ForcePasswordChangeModal } from './components/ForcePasswordChangeModal';
import { SmartCartChat } from './components/SmartCartChat';
import { WelcomeScreen } from './components/WelcomeScreen';
import { GoodbyeScreen } from './components/GoodbyeScreen';
import { PortalBackgroundImage } from './components/PortalBackgroundImage';
import { UnlockSettingsModal } from './components/UnlockSettingsModal';
import { QuickLockOverlay, LockedAccountContext } from './components/QuickLockOverlay';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { SmartCartLogo } from './components/SmartCartLogo';
import { GestureConsentModal } from './components/GestureConsentModal';
import { GestureMenuOverlay } from './components/GestureMenuOverlay';
import { ShopperTab } from './components/BottomNav';
import {
  readWelcomeDismissed,
  persistWelcomeDismissed,
  shouldShowWelcomeScreen,
} from './utils/welcomeState';
import { upsertOfflineFinishedReceipt } from './utils/offlineQueue';
import {
  DEFAULT_GESTURE_PREFERENCES,
  GestureMenuItem,
  GestureUserPreferences,
  buildGestureMenuForUser,
  detectGestureDeviceCapability,
  loadGesturePreferences,
  saveGesturePreferences,
} from './utils/gestureMenuConfig';
import { ClapMicController } from './utils/clapDetector';
import { Cart, GoodbyeSummaryData, PortalType } from './types';

function AppContent() {
  const { user, token, logout, isLoading } = useAuth();
  const { t } = useTranslation();
  const [currentPath, setCurrentPath] = useState<string>(() => window.location.pathname);
  const [activePortal, setActivePortal] = useState<PortalType>(() => {
    const p = window.location.pathname;
    if (p.startsWith('/staff')) return 'staff';
    if (p.startsWith('/store')) return 'management';
    return 'shopper';
  });
  const [isStoreModalOpen, setIsStoreModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isAccessibilityModalOpen, setIsAccessibilityModalOpen] = useState(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [isUnlockModalOpen, setIsUnlockModalOpen] = useState(false);
  const [lockedAccount, setLockedAccount] = useState<LockedAccountContext | null>(null);

  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('smartcart_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [isOnline, setIsOnline] = useState<boolean>(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [isPowerSave, setIsPowerSave] = useState<boolean>(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const refreshingRef = useRef(false);

  // Welcome & Goodbye screen state
  const [welcomeDismissed, setWelcomeDismissed] = useState<boolean>(() => readWelcomeDismissed());
  const [forceWelcomeOpen, setForceWelcomeOpen] = useState<boolean>(false);
  const [guestSessionActive, setGuestSessionActive] = useState<boolean>(false);
  const [goodbyeData, setGoodbyeData] = useState<GoodbyeSummaryData | null>(null);
  const [isStartingNewCart, setIsStartingNewCart] = useState<boolean>(false);
  const [shopperTabRequest, setShopperTabRequest] = useState<{ tab: ShopperTab; nonce: number } | null>(null);
  const [cashierTabRequest, setCashierTabRequest] = useState<{ tab: CashierTab; nonce: number } | null>(null);
  const [ownerTabRequest, setOwnerTabRequest] = useState<{ tab: OwnerTab; nonce: number } | null>(null);
  const [adminTabRequest, setAdminTabRequest] = useState<{ tab: AdminTab; nonce: number } | null>(null);
  const [newCartNonce, setNewCartNonce] = useState<number>(0);
  const shopperActivityRef = useRef<{ cart: Cart | null; lastClosedCartId: string | null }>({
    cart: null,
    lastClosedCartId: null,
  });

  // Hand-Gesture Hologram Menu & Clap-to-Deploy state (off by default, remembered per user)
  const [gesturePrefs, setGesturePrefs] = useState<GestureUserPreferences>({ ...DEFAULT_GESTURE_PREFERENCES });
  const [isGestureConsentOpen, setIsGestureConsentOpen] = useState(false);
  const [isGestureOverlayOpen, setIsGestureOverlayOpen] = useState(false);
  const [gestureDeployedByClap, setGestureDeployedByClap] = useState(false);
  const [showGestureButton, setShowGestureButton] = useState(false);
  const [clapListening, setClapListening] = useState(false);
  const [clapToastMessage, setClapToastMessage] = useState<string | null>(null);
  const clapControllerRef = useRef<ClapMicController | null>(null);
  const clapToastTimerRef = useRef<number | null>(null);

  const showTransientClapToast = (msg: string, durationMs = 2200) => {
    setClapToastMessage(msg);
    if (clapToastTimerRef.current !== null) {
      window.clearTimeout(clapToastTimerRef.current);
    }
    clapToastTimerRef.current = window.setTimeout(() => {
      setClapToastMessage(null);
      clapToastTimerRef.current = null;
    }, durationMs);
  };

  // Load per-user gesture preferences and immediately close overlay / stop clap mic on sign-out
  useEffect(() => {
    if (!user || user.mustChangePassword) {
      setGesturePrefs({ ...DEFAULT_GESTURE_PREFERENCES });
      setIsGestureOverlayOpen(false);
      setIsGestureConsentOpen(false);
      setGestureDeployedByClap(false);
      clapControllerRef.current?.stop();
      setClapListening(false);
      return;
    }
    setGesturePrefs(loadGesturePreferences(user.id));
  }, [user?.id, user?.mustChangePassword]);

  // Check camera availability & viewport capability (hidden on phones unless front camera exists)
  useEffect(() => {
    let active = true;
    const evaluate = () => {
      detectGestureDeviceCapability(
        typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined,
        typeof window !== 'undefined' ? window.innerWidth : 1280
      )
        .then((cap) => {
          if (active) setShowGestureButton(cap.showTriggerButton);
        })
        .catch(() => {
          if (active) setShowGestureButton(false);
        });
    };
    evaluate();
    window.addEventListener('resize', evaluate);
    return () => {
      active = false;
      window.removeEventListener('resize', evaluate);
    };
  }, []);

  // Clap-to-Deploy on-device microphone lifecycle: active ONLY when opted-in, armed, signed-in, visible, and overlay closed
  useEffect(() => {
    const shouldListen =
      Boolean(user) &&
      !user?.mustChangePassword &&
      gesturePrefs.consentAccepted &&
      gesturePrefs.enabled &&
      gesturePrefs.clapToDeploy &&
      !isGestureOverlayOpen &&
      !isGestureConsentOpen &&
      !lockedAccount &&
      !goodbyeData;

    if (!shouldListen) {
      clapControllerRef.current?.stop();
      setClapListening(false);
      return;
    }

    let cancelled = false;
    const controller = new ClapMicController({ requiredClaps: gesturePrefs.clapCount });
    clapControllerRef.current = controller;

    const startIfVisible = async () => {
      if (cancelled || document.hidden) return;
      const started = await controller.start({
        onFirstClap: () => {
          if (!cancelled) {
            showTransientClapToast(t.gestureClapOnceMoreToast, 1400);
          }
        },
        onDeploy: () => {
          if (cancelled) return;
          controller.stop();
          setClapListening(false);
          setClapToastMessage(null);
          setGestureDeployedByClap(true);
          setIsGestureOverlayOpen(true);
        },
        onError: (code) => {
          if (cancelled) return;
          setClapListening(false);
          if (code === 'denied') {
            showTransientClapToast(t.gestureClapMicDeniedToast, 4000);
            if (user?.id) {
              const updated: GestureUserPreferences = { ...gesturePrefs, clapToDeploy: false };
              setGesturePrefs(updated);
              saveGesturePreferences(user.id, updated);
            }
          }
        },
      });
      if (!cancelled) {
        setClapListening(started);
      } else {
        controller.stop();
      }
    };

    void startIfVisible();

    const onVisibility = () => {
      if (document.hidden) {
        controller.stop();
        setClapListening(false);
      } else if (!cancelled) {
        void startIfVisible();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      controller.stop();
      setClapListening(false);
    };
  }, [
    user?.id,
    user?.mustChangePassword,
    gesturePrefs.consentAccepted,
    gesturePrefs.enabled,
    gesturePrefs.clapToDeploy,
    gesturePrefs.clapCount,
    isGestureOverlayOpen,
    isGestureConsentOpen,
    lockedAccount,
    goodbyeData,
  ]);

  const handleUpdateGesturePrefs = (patch: Partial<GestureUserPreferences>) => {
    if (!user?.id) return;
    setGesturePrefs((prev) => {
      const next: GestureUserPreferences = { ...prev, ...patch };
      saveGesturePreferences(user.id, next);
      return next;
    });
  };

  const handleRequestOpenGestureMenu = () => {
    if (!user || user.mustChangePassword) return;
    if (!gesturePrefs.consentAccepted) {
      setIsGestureConsentOpen(true);
      return;
    }
    if (!gesturePrefs.enabled) {
      handleUpdateGesturePrefs({ enabled: true });
    }
    setGestureDeployedByClap(false);
    setIsGestureOverlayOpen(true);
  };

  const handleSelectGestureMenuItem = (item: GestureMenuItem) => {
    setIsGestureOverlayOpen(false);
    setGestureDeployedByClap(false);

    if (item.kind === 'exit') return;
    if (item.kind === 'settings') {
      setIsAccessibilityModalOpen(true);
      return;
    }
    if (item.kind !== 'section' || !item.targetTab || !user) return;

    const nonce = Date.now();
    if (user.role === 'shopper') {
      setActivePortal('shopper');
      navigateTo('/');
      setShopperTabRequest({ tab: item.targetTab as ShopperTab, nonce });
    } else if (user.role === 'staff') {
      setActivePortal('staff');
      navigateTo('/staff');
      setCashierTabRequest({ tab: item.targetTab as CashierTab, nonce });
    } else if (user.role === 'owner') {
      setActivePortal('management');
      navigateTo('/store');
      setOwnerTabRequest({ tab: item.targetTab as OwnerTab, nonce });
    } else if (user.role === 'admin') {
      navigateTo('/admin/dashboard');
      setAdminTabRequest({ tab: item.targetTab as AdminTab, nonce });
    }
  };

  const gestureMenuItems = buildGestureMenuForUser(user, activePortal, {
    navScan: t.navScan,
    navCart: t.navCart,
    shoppingLists: t.shoppingLists,
    navPriceCheck: t.navPriceCheck,
    navRewards: t.navRewards,
    navReceipts: t.navReceipts,
    settings: t.gestureMenuSettingsLabel,
    exit: t.gestureMenuExitLabel,
  });

  const navigateTo = (path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setCurrentPath(path);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  // Sync light/dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('smartcart_theme', isDarkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDarkMode]);

  // Sync route path on popstate
  useEffect(() => {
    const handleLocationChange = () => {
      const p = window.location.pathname;
      setCurrentPath(p);
      if (p.startsWith('/staff')) setActivePortal('staff');
      else if (p.startsWith('/store')) setActivePortal('management');
      else if (p.startsWith('/login') || p === '/' || p === '/receipts' || p === '/about' || p === '/privacy' || p === '/terms') {
        setActivePortal('shopper');
      }
    };
    window.addEventListener('popstate', handleLocationChange);
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  // Monitor network connectivity & low-battery / data-saver to pause ambient motion automatically
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const nav = navigator as unknown as {
      connection?: { saveData?: boolean };
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (ev: string, fn: () => void) => void;
        removeEventListener: (ev: string, fn: () => void) => void;
      }>;
    };

    const saveData = Boolean(nav.connection?.saveData);
    if (saveData) setIsPowerSave(true);

    let batteryObj: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null = null;
    const syncBatterySave = () => {
      if (!batteryObj) return;
      const lowPower = !batteryObj.charging && batteryObj.level <= 0.2;
      setIsPowerSave(saveData || lowPower);
    };

    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bat) => {
          batteryObj = bat;
          syncBatterySave();
          bat.addEventListener('levelchange', syncBatterySave);
          bat.addEventListener('chargingchange', syncBatterySave);
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (batteryObj) {
        batteryObj.removeEventListener('levelchange', syncBatterySave);
        batteryObj.removeEventListener('chargingchange', syncBatterySave);
      }
    };
  }, []);

  // Register Service Worker for PWA & listen for waiting updates
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    const handleControllerChange = () => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        reg.update().catch(() => {});
        if (reg.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(reg.waiting);
        }
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingWorker(newWorker);
            }
          });
        });
      })
      .catch((err) => console.warn('Service Worker registration failed:', err));

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    };
  }, []);

  const handleApplySwUpdate = () => {
    if (!waitingWorker) return;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  };

  // Automatically align portal & URL when user logs in or logs out
  useEffect(() => {
    if (user) {
      setLockedAccount(null);
      setForceWelcomeOpen(false);
      setGoodbyeData(null);
      if (user.role === 'staff') {
        setActivePortal('staff');
      } else if (user.role === 'owner') {
        setActivePortal('management');
      } else if (user.role === 'admin') {
        setActivePortal('management');
        if (!user.mustChangePassword && currentPath === '/admin/login') {
          navigateTo('/admin/dashboard');
        }
      } else if (user.role === 'shopper') {
        setActivePortal('shopper');
      }
    } else if (currentPath.startsWith('/admin') && currentPath !== '/admin/login') {
      navigateTo('/admin/login');
    }
  }, [user]);

  const handleDismissWelcomeToLogin = (portal: PortalType, path: string) => {
    persistWelcomeDismissed();
    setWelcomeDismissed(true);
    setForceWelcomeOpen(false);
    setGuestSessionActive(false);
    setActivePortal(portal);
    navigateTo(path);
  };

  const handleHeaderLogout = async () => {
    if (user?.role === 'shopper') {
      const { cart, lastClosedCartId } = shopperActivityRef.current;
      const hasActiveItems = Boolean(cart && cart.items.length > 0);
      const targetCartId = hasActiveItems ? cart?.id : lastClosedCartId || cart?.id;

      if (hasActiveItems || lastClosedCartId) {
        let guestId = '';
        try {
          guestId = localStorage.getItem('smartcart_guest_id') || '';
        } catch {
          // ignore storage errors
        }

        const authHeaders: Record<string, string> = {};
        if (token) authHeaders['Authorization'] = `Bearer ${token}`;
        if (guestId) authHeaders['x-guest-id'] = guestId;

        if (hasActiveItems && cart?.status === 'active' && isOnline) {
          try {
            const finishRes = await fetch('/api/shopper/cart/finish', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...authHeaders,
              },
              body: JSON.stringify({ cartId: cart.id }),
            });
            if (finishRes.ok) {
              const finishPayload = await finishRes.json();
              if (finishPayload?.summary) {
                const callerSnapshot = user.id;
                if (finishPayload.cart) {
                  void upsertOfflineFinishedReceipt(callerSnapshot, {
                    ...finishPayload.cart,
                    supermarketName: finishPayload.summary.supermarketName || 'Supermarket',
                    branchName: finishPayload.summary.branchName || 'Branch',
                    itemCount: finishPayload.summary.itemCount || 0,
                  });
                }
                logout();
                setGoodbyeData({
                  ...finishPayload.summary,
                  signedOutAfterShopping: true,
                  source: 'sign_out',
                });
                return;
              }
            }
          } catch {
            // Fall through to summary lookup / offline fallback
          }
        }

        if (isOnline) {
          try {
            const query = targetCartId ? `?cartId=${encodeURIComponent(targetCartId)}` : '';
            const res = await fetch(`/api/shopper/cart/summary${query}`, { headers: authHeaders });
            if (res.ok) {
              const payload = await res.json();
              const summary: GoodbyeSummaryData = payload?.summary || payload;
              if (summary && typeof summary.finalTotal === 'number') {
                logout();
                setGoodbyeData({
                  ...summary,
                  signedOutAfterShopping: true,
                  source: 'sign_out',
                });
                return;
              }
            }
          } catch {
            // Fall through to offline / local fallback
          }
        }

        if (cart) {
          const subtotal =
            typeof cart.subtotal === 'number'
              ? cart.subtotal
              : cart.items.reduce((sum, item) => sum + item.lockedPrice * item.quantity, 0);
          const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);
          logout();
          setGoodbyeData({
            cartId: cart.id,
            shortCode: cart.shortCode,
            status: cart.status,
            itemCount,
            lineItemCount: cart.items.length,
            subtotal,
            totalDiscount: cart.totalDiscount || 0,
            finalTotal:
              typeof cart.finalTotal === 'number'
                ? cart.finalTotal
                : Math.max(0, subtotal - (cart.totalDiscount || 0)),
            branchId: cart.branchId,
            loyaltyEarnedOnCart:
              typeof cart.loyaltyPointsEarned === 'number' && cart.loyaltyPointsEarned > 0
                ? cart.loyaltyPointsEarned
                : null,
            loyaltyBalance: null,
            pendingOfflineFinish: !isOnline,
            signedOutAfterShopping: true,
            source: 'sign_out',
          });
          return;
        }
      }
    }

    logout();
  };

  const handleGoodbyeStartNewCart = async () => {
    setIsStartingNewCart(true);
    try {
      setGoodbyeData(null);
      if (!user) {
        setGuestSessionActive(true);
      }
      setActivePortal('shopper');
      setShopperTabRequest({ tab: 'scan', nonce: Date.now() });
      setNewCartNonce((prev) => prev + 1);
      navigateTo('/');
    } finally {
      setIsStartingNewCart(false);
    }
  };

  const handleGoodbyeViewRewards = () => {
    setGoodbyeData(null);
    if (!user) {
      setGuestSessionActive(true);
    }
    setActivePortal('shopper');
    setShopperTabRequest({ tab: 'rewards', nonce: Date.now() });
    navigateTo('/');
  };

  const handleGoodbyeSignOutOrIn = () => {
    if (user) {
      logout();
    }
    setGoodbyeData(null);
    setGuestSessionActive(false);
    setActivePortal('shopper');
    navigateTo('/login');
  };

  const handleGoodbyeBackToDashboard = () => {
    setGoodbyeData(null);
    if (!user) {
      setGuestSessionActive(true);
    }
    setActivePortal('shopper');
    navigateTo('/');
  };

  const isAdminRoute = currentPath.startsWith('/admin');
  const isAboutRoute = currentPath === '/about';
  const isPrivacyRoute = currentPath === '/privacy';
  const isTermsRoute = currentPath === '/terms';
  const isPublicLegalRoute = isAboutRoute || isPrivacyRoute || isTermsRoute;
  const isShopperLoginRoute = currentPath === '/login';
  const isReceiptsRoute = currentPath === '/receipts';

  const resolvedThemePortal =
    isAdminRoute || user?.role === 'admin'
      ? 'admin'
      : isPublicLegalRoute
      ? 'shopper'
      : activePortal;

  // Sync data attributes on <html> so themes.css variables & reduced-power selectors take effect everywhere
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.portal = resolvedThemePortal;
    root.dataset.offline = isOnline ? 'false' : 'true';
    root.dataset.powerSave = isPowerSave ? 'true' : 'false';
  }, [resolvedThemePortal, isOnline, isPowerSave]);

  // Portal-specific page titles
  useEffect(() => {
    if (isPrivacyRoute) {
      document.title = 'Smart Cart — Privacy Notice';
    } else if (isTermsRoute) {
      document.title = 'Smart Cart — Terms of Use';
    } else if (isAboutRoute) {
      document.title = 'Smart Cart — About & Legal';
    } else if (isAdminRoute) {
      document.title =
        user?.role === 'admin' && !user.mustChangePassword
          ? 'Smart Cart — System Admin Dashboard'
          : 'Smart Cart — System Administration Sign-In';
    } else if (activePortal === 'staff' || currentPath.startsWith('/staff')) {
      document.title = 'Smart Cart — Staff & Till Portal';
    } else if (activePortal === 'management' || currentPath.startsWith('/store')) {
      document.title = 'Smart Cart — Store Management Portal';
    } else if (isShopperLoginRoute) {
      document.title = 'Smart Cart — Shopper Sign-In';
    } else if (isReceiptsRoute) {
      document.title = 'Smart Cart — Past Receipts';
    } else {
      document.title = 'Smart Cart';
    }
  }, [isPrivacyRoute, isTermsRoute, isAboutRoute, isAdminRoute, isShopperLoginRoute, isReceiptsRoute, activePortal, currentPath, user]);

  if (isLoading) {
    return (
      <div className="relative min-h-dvh app-shell-root flex items-center justify-center portal-shell-bg">
        <div className="fixed inset-0 z-0 pointer-events-none">
          <PortalBackgroundImage portal={resolvedThemePortal} variant="backdrop" ambient priority />
        </div>
        <div className="relative z-10 flex flex-col items-center gap-4 px-4">
          <SmartCartLogo variant="full" tone="auto" size="lg" showTagline />
          <div className="flex items-center gap-2.5">
            <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Loading Smart Cart...</p>
          </div>
        </div>
      </div>
    );
  }

  const showWelcome = shouldShowWelcomeScreen({
    isLoading,
    user,
    currentPath,
    welcomeDismissed,
    forceWelcomeOpen,
    guestSessionActive,
    hasActiveGoodbye: Boolean(goodbyeData),
  });

  const showReturningShopperLogin =
    !user &&
    welcomeDismissed &&
    !guestSessionActive &&
    !showWelcome &&
    !goodbyeData &&
    !isAdminRoute &&
    !isPublicLegalRoute &&
    !isReceiptsRoute &&
    !isShopperLoginRoute &&
    activePortal === 'shopper';

  const showingShopperShell =
    !goodbyeData &&
    !showWelcome &&
    !showReturningShopperLogin &&
    !isAdminRoute &&
    !isPublicLegalRoute &&
    !(isShopperLoginRoute && user?.role !== 'shopper') &&
    !(user?.role === 'admin' && user.mustChangePassword) &&
    activePortal === 'shopper';

  return (
    <div className="relative min-h-dvh app-shell-root portal-shell-bg text-slate-900 dark:text-slate-100 flex flex-col antialiased transition-colors">
      {/* Subtle fixed real-photo ambient backdrop for all portal workspaces */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <PortalBackgroundImage portal={resolvedThemePortal} variant="backdrop" ambient />
      </div>

      {/* Top Bar Header with 3-portal switcher, light/dark toggle, and store info */}
      <Header
        activePortal={isAdminRoute ? 'management' : isPublicLegalRoute ? 'shopper' : activePortal}
        onNavigateHome={() => {
          setGoodbyeData(null);
          setForceWelcomeOpen(false);
          if (isAdminRoute || (activePortal === 'management' && user?.role === 'admin')) {
            navigateTo(user?.role === 'admin' && !user.mustChangePassword ? '/admin/dashboard' : '/admin/login');
          } else if (activePortal === 'staff') {
            navigateTo(user?.role === 'staff' ? '/staff' : '/staff/login');
          } else if (activePortal === 'management') {
            navigateTo(user?.role === 'owner' ? '/store' : '/store/login');
          } else {
            navigateTo('/');
            setActivePortal('shopper');
          }
        }}
        onSwitchPortal={(portal) => {
          setGoodbyeData(null);
          setForceWelcomeOpen(false);
          if (portal === 'shopper') navigateTo('/');
          else if (portal === 'staff') navigateTo('/staff/login');
          else if (portal === 'management') navigateTo('/store/login');
          setActivePortal(portal);
        }}
        onOpenStoreModal={() => setIsStoreModalOpen(true)}
        onOpenAuthModal={() => {
          if (activePortal === 'shopper' || isPublicLegalRoute) {
            setForceWelcomeOpen(false);
            setGoodbyeData(null);
            navigateTo('/login');
          } else {
            setIsAuthModalOpen(true);
          }
        }}
        onLogoutRequest={handleHeaderLogout}
        onOpenAccessibilityModal={() => setIsAccessibilityModalOpen(true)}
        onOpenFeedbackModal={() => setIsFeedbackModalOpen(true)}
        onOpenUnlockModal={() => setIsUnlockModalOpen(true)}
        showGestureMenuButton={showGestureButton}
        clapListening={clapListening}
        onOpenGestureMenu={handleRequestOpenGestureMenu}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      />

      {/* Custom Install App Banner for iOS & Android (auto-hides if already installed) */}
      {!showWelcome && !goodbyeData && !isAdminRoute && !lockedAccount && <PWAInstallBanner />}

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 flex flex-col">
        {goodbyeData ? (
          <GoodbyeScreen
            summary={goodbyeData}
            isSignedIn={Boolean(user)}
            authHeaders={(() => {
              const hdrs: Record<string, string> = {};
              if (token) hdrs['Authorization'] = `Bearer ${token}`;
              try {
                const gId = localStorage.getItem('smartcart_guest_id');
                if (gId) hdrs['x-guest-id'] = gId;
              } catch {
                // ignore storage errors
              }
              return Object.keys(hdrs).length > 0 ? hdrs : undefined;
            })()}
            onStartNewCart={handleGoodbyeStartNewCart}
            onViewRewards={handleGoodbyeViewRewards}
            onSignOutOrSignIn={handleGoodbyeSignOutOrIn}
            onBackToDashboard={handleGoodbyeBackToDashboard}
            isStartingNewCart={isStartingNewCart}
          />
        ) : showWelcome ? (
          <WelcomeScreen
            onGetStarted={() => handleDismissWelcomeToLogin('shopper', '/login')}
            onSelectOwnerPortal={() => handleDismissWelcomeToLogin('management', '/store/login')}
            onSelectStaffPortal={() => handleDismissWelcomeToLogin('staff', '/staff/login')}
            onOpenPrivacy={() => navigateTo('/privacy')}
            onOpenTerms={() => navigateTo('/terms')}
          />
        ) : isPrivacyRoute || isTermsRoute ? (
          <LegalDocumentView
            mode={isPrivacyRoute ? 'privacy' : 'terms'}
            onBackHome={() => {
              navigateTo('/');
              setActivePortal('shopper');
            }}
            onSwitchDocument={(doc) => navigateTo(doc === 'privacy' ? '/privacy' : '/terms')}
          />
        ) : isAboutRoute ? (
          <AboutView
            onBackHome={() => {
              navigateTo('/');
              setActivePortal('shopper');
            }}
          />
        ) : isAdminRoute ? (
          user?.role === 'admin' && !user.mustChangePassword ? (
            <AdminView requestedTabNonce={adminTabRequest} />
          ) : (
            <AdminLoginView
              onSuccess={() => {
                navigateTo('/admin/dashboard');
              }}
            />
          )
        ) : (
          <>
            {/* If admin is signed in but must change temporary password, enforce it immediately */}
            {user?.role === 'admin' && user.mustChangePassword ? (
              <AdminLoginView
                onSuccess={() => {
                  navigateTo('/admin/dashboard');
                }}
              />
            ) : (isShopperLoginRoute || showReturningShopperLogin) && user?.role !== 'shopper' ? (
              <PortalLoginView
                portal="shopper"
                onSwitchPortal={(portal) => {
                  if (portal === 'staff') navigateTo('/staff/login');
                  else if (portal === 'management') navigateTo('/store/login');
                  else navigateTo('/');
                  setActivePortal(portal);
                }}
                onContinueAsGuest={() => {
                  persistWelcomeDismissed();
                  setWelcomeDismissed(true);
                  setGuestSessionActive(true);
                  navigateTo('/');
                  setActivePortal('shopper');
                }}
                onOpenAdminLogin={() => navigateTo('/admin/login')}
                onOpenWelcome={() => setForceWelcomeOpen(true)}
              />
            ) : activePortal === 'shopper' ? (
              <ShopperView
                initialTab={isReceiptsRoute ? 'history' : 'scan'}
                requestedTabNonce={shopperTabRequest}
                newCartNonce={newCartNonce}
                onOpenStoreModal={() => setIsStoreModalOpen(true)}
                onRequestSignIn={() => navigateTo('/login')}
                onOpenPrivacy={() => navigateTo('/privacy')}
                onOpenTerms={() => navigateTo('/terms')}
                onShowGoodbye={(summary) => setGoodbyeData(summary)}
                onOfflineFinishSynced={(summary) =>
                  setGoodbyeData((prev) => (prev ? { ...summary, signedOutAfterShopping: prev.signedOutAfterShopping, source: prev.source } : prev))
                }
                onShopperActivityChange={(info) => {
                  shopperActivityRef.current = info;
                }}
                onOpenUnlockModal={() => setIsUnlockModalOpen(true)}
              />
            ) : activePortal === 'staff' ? (
              user?.role === 'staff' ? (
                <CashierView requestedTabNonce={cashierTabRequest} />
              ) : (
                <PortalLoginView
                  portal="staff"
                  onSwitchPortal={(portal) => {
                    if (portal === 'shopper') navigateTo('/login');
                    else if (portal === 'management') navigateTo('/store/login');
                    setActivePortal(portal);
                  }}
                  onContinueAsGuest={() => {
                    persistWelcomeDismissed();
                    setWelcomeDismissed(true);
                    setGuestSessionActive(true);
                    navigateTo('/');
                    setActivePortal('shopper');
                  }}
                  onOpenAdminLogin={() => navigateTo('/admin/login')}
                  onOpenWelcome={() => setForceWelcomeOpen(true)}
                />
              )
            ) : activePortal === 'management' ? (
              user?.role === 'admin' ? (
                <AdminView requestedTabNonce={adminTabRequest} />
              ) : user?.role === 'owner' ? (
                <OwnerView requestedTabNonce={ownerTabRequest} />
              ) : (
                <PortalLoginView
                  portal="management"
                  onSwitchPortal={(portal) => {
                    if (portal === 'shopper') navigateTo('/login');
                    else if (portal === 'staff') navigateTo('/staff/login');
                    setActivePortal(portal);
                  }}
                  onContinueAsGuest={() => {
                    persistWelcomeDismissed();
                    setWelcomeDismissed(true);
                    setGuestSessionActive(true);
                    navigateTo('/');
                    setActivePortal('shopper');
                  }}
                  onOpenAdminLogin={() => navigateTo('/admin/login')}
                  onOpenWelcome={() => setForceWelcomeOpen(true)}
                />
              )
            ) : null}
          </>
        )}
      </main>

      {/* Discreet Copyright & Legal Footer on Every Page & Portal (no link to /admin) */}
      <div className="relative z-10">
        <LegalFooter
          hasFixedBottomBar={showingShopperShell}
          onNavigateAbout={() => navigateTo('/about')}
          onNavigatePrivacy={() => navigateTo('/privacy')}
          onNavigateTerms={() => navigateTo('/terms')}
        />
      </div>

      {/* Store and Branch Selector Modal */}
      <StoreModal
        isOpen={isStoreModalOpen}
        onClose={() => setIsStoreModalOpen(false)}
      />

      {/* Authentication Modal with portal tabs */}
      <AuthModal
        isOpen={isAuthModalOpen}
        portal={activePortal}
        onSwitchPortal={setActivePortal}
        onOpenAdminLogin={() => navigateTo('/admin/login')}
        onClose={() => setIsAuthModalOpen(false)}
      />

      {/* Forced Password Change for Shopper / Staff / Owner signing in with a temporary password */}
      <ForcePasswordChangeModal />

      {/* Device Accessibility & Hands-Free Gesture Settings Modal */}
      <AccessibilityModal
        isOpen={isAccessibilityModalOpen}
        onClose={() => setIsAccessibilityModalOpen(false)}
        showGestureSettings={Boolean(user && !user.mustChangePassword && showGestureButton)}
        gesturePrefs={gesturePrefs}
        clapListening={clapListening}
        onUpdateGesturePrefs={(patch) => {
          if (!gesturePrefs.consentAccepted && patch.enabled) {
            setIsAccessibilityModalOpen(false);
            setIsGestureConsentOpen(true);
            return;
          }
          handleUpdateGesturePrefs(patch);
        }}
        onOpenGestureMenu={handleRequestOpenGestureMenu}
      />

      {/* First-Use Privacy Consent Dialog for Hand-Gesture Menu & Clap-to-Deploy */}
      <GestureConsentModal
        isOpen={isGestureConsentOpen}
        defaultClapEnabled={true}
        defaultClapCount={gesturePrefs.clapCount}
        onCancel={() => setIsGestureConsentOpen(false)}
        onAccept={({ enableClapToDeploy, clapCount, openOverlayNow }) => {
          if (user?.id) {
            const next: GestureUserPreferences = {
              consentAccepted: true,
              enabled: true,
              clapToDeploy: enableClapToDeploy,
              clapCount,
            };
            setGesturePrefs(next);
            saveGesturePreferences(user.id, next);
          }
          setIsGestureConsentOpen(false);
          if (openOverlayNow) {
            setGestureDeployedByClap(false);
            setIsGestureOverlayOpen(true);
          }
        }}
      />

      {/* Full-Screen Hologram Hand-Gesture Navigation Overlay (lazy-loads MediaPipe on open) */}
      <GestureMenuOverlay
        isOpen={isGestureOverlayOpen}
        items={gestureMenuItems}
        deployedByClap={gestureDeployedByClap}
        onSelectItem={handleSelectGestureMenuItem}
        onClose={() => {
          setIsGestureOverlayOpen(false);
          setGestureDeployedByClap(false);
        }}
      />

      {/* Transient Clap Feedback Toast */}
      {clapToastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-[#071a2f] border border-teal-400/60 text-teal-100 text-xs font-bold shadow-xl"
        >
          {clapToastMessage}
        </div>
      )}

      {/* User Feedback Modal */}
      <FeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
      />

      {/* Fingerprint & Voice Unlock Settings Modal */}
      <UnlockSettingsModal
        isOpen={isUnlockModalOpen}
        portal={resolvedThemePortal}
        onClose={() => setIsUnlockModalOpen(false)}
        onLockScreenNow={() => {
          if (!user) return;
          const portalForUser: PortalType | 'admin' =
            user.role === 'admin'
              ? 'admin'
              : user.role === 'owner'
              ? 'management'
              : user.role === 'staff'
              ? 'staff'
              : 'shopper';
          const snapshot: LockedAccountContext = {
            identifier: user.email,
            displayName: user.name,
            portal: portalForUser,
            hasFingerprint: Boolean(user.hasFingerprintUnlock),
            hasVoice: (user.role === 'shopper' || user.role === 'staff') && Boolean(user.hasVoiceUnlock),
          };
          setIsUnlockModalOpen(false);
          logout();
          setLockedAccount(snapshot);
        }}
      />

      {/* Quick Lock Screen Overlay (requires cryptographic WebAuthn, voice phrase, or password verification) */}
      {lockedAccount && !user && (
        <QuickLockOverlay
          lockedAccount={lockedAccount}
          onUnlocked={() => setLockedAccount(null)}
          onSwitchAccount={() => {
            setLockedAccount(null);
            if (lockedAccount.portal === 'admin') {
              navigateTo('/admin/login');
            } else if (lockedAccount.portal === 'staff') {
              setActivePortal('staff');
              navigateTo('/staff/login');
            } else if (lockedAccount.portal === 'management') {
              setActivePortal('management');
              navigateTo('/store/login');
            } else {
              setActivePortal('shopper');
              navigateTo('/login');
            }
          }}
        />
      )}

      {/* Service Worker Update Prompt */}
      {waitingWorker && (
        <div
          className="fixed left-4 right-4 sm:left-auto sm:right-4 z-50 max-w-sm flex items-center justify-between gap-3 rounded-2xl bg-slate-900 dark:bg-emerald-950 text-white px-4 py-2.5 text-xs shadow-2xl border border-emerald-500/40"
          style={{
            bottom: showingShopperShell
              ? 'calc(5.75rem + env(safe-area-inset-bottom, 0px))'
              : 'calc(1rem + env(safe-area-inset-bottom, 0px))',
          }}
        >
          <span className="font-medium">{t.updateAvailable}</span>
          <button
            type="button"
            onClick={handleApplySwUpdate}
            className="min-h-[44px] px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold shrink-0 transition"
          >
            {t.refreshNow}
          </button>
        </div>
      )}

      {/* Real-Time Offline Mode Indicator Banner (ShopperView shows its own richer sync banner) */}
      {!isOnline && !showingShopperShell && (
        <div
          className="fixed left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-500 text-slate-950 px-3.5 py-2 text-xs font-bold shadow-lg shadow-amber-500/20 border border-amber-400"
          style={{
            bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
          }}
        >
          <span className="w-2 h-2 rounded-full bg-slate-950 animate-pulse motion-reduce:animate-none" />
          <span>{t.offlineModeShortBanner}</span>
        </div>
      )}

      {/* Multi-turn Gemini AI Assistant */}
      <SmartCartChat hasFixedBottomBar={showingShopperShell} />
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <AccessibilityProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </AccessibilityProvider>
    </LanguageProvider>
  );
}
