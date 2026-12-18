// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React from 'react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { PWAInstallButton } from './PWAInstallButton';
import { SmartCartHeaderLogo } from './SmartCartLogo';
import {
  ShoppingCart,
  Store,
  LogOut,
  User as UserIcon,
  Globe,
  MapPin,
  Building2,
  Sun,
  Moon,
  Eye,
  MessageSquarePlus,
  Fingerprint,
  Hand,
  Mic,
} from 'lucide-react';
import { PortalType } from '../types';

interface HeaderProps {
  activePortal: PortalType;
  onSwitchPortal: (portal: PortalType) => void;
  onNavigateHome?: () => void;
  onOpenStoreModal?: () => void;
  onOpenAuthModal?: () => void;
  onOpenSupportModal?: () => void;
  onOpenAccessibilityModal?: () => void;
  onOpenFeedbackModal?: () => void;
  onOpenUnlockModal?: () => void;
  onLogoutRequest?: () => void;
  showGestureMenuButton?: boolean;
  clapListening?: boolean;
  onOpenGestureMenu?: () => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activePortal,
  onSwitchPortal,
  onNavigateHome,
  onOpenStoreModal,
  onOpenAuthModal,
  onOpenSupportModal,
  onOpenAccessibilityModal,
  onOpenFeedbackModal,
  onOpenUnlockModal,
  onLogoutRequest,
  showGestureMenuButton = false,
  clapListening = false,
  onOpenGestureMenu,
  isDarkMode = false,
  onToggleDarkMode,
}) => {
  const { user, branch, supermarket, logout } = useAuth();
  const { language, setLanguage, t } = useTranslation();

  const toggleLanguage = () => {
    setLanguage(language === 'en' ? 'sw' : 'en');
  };

  const portalOrRoleSubtitle = user
    ? user.role === 'admin'
      ? t.roleAdmin
      : user.role === 'owner'
      ? t.roleOwner
      : user.role === 'staff'
      ? t.roleStaff
      : t.roleShopper
    : activePortal === 'shopper'
    ? t.portalShopper.split(' ')[0]
    : activePortal === 'staff'
    ? t.portalStaff.split(' ')[0]
    : t.portalManagement.split(' ')[0];

  const subtitleClassName = user
    ? 'text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 capitalize -mt-0.5 font-medium'
    : 'text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold -mt-0.5';

  return (
    <header className="sticky top-0 z-40 safe-top safe-x bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 transition-colors">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-4">
        {/* Zone 1: Clickable Responsive Brand Logo (mark-only on mobile, full logo on sm+) */}
        <button
          type="button"
          onClick={onNavigateHome}
          aria-label={t.logoHomeAria}
          title={t.logoAlt}
          className="flex items-center shrink-0 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/70 transition active:scale-95"
        >
          <SmartCartHeaderLogo
            subtitle={portalOrRoleSubtitle}
            subtitleClassName={subtitleClassName}
          />
        </button>

        {/* Zone 2: Three Portals Segmented Control & Store Selector */}
        <div className="flex items-center gap-2 sm:gap-3 overflow-x-auto no-scrollbar py-1">
          {/* 3 Dedicated Portals Segmented Control */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 sm:p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80 shrink-0">
            <button
              type="button"
              onClick={() => onSwitchPortal('shopper')}
              className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition active:scale-95 ${
                activePortal === 'shopper'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
              title={t.portalShopper}
            >
              <ShoppingCart className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden xs:inline">{t.portalShopper.split(' ')[0]}</span>
            </button>

            <button
              type="button"
              onClick={() => onSwitchPortal('staff')}
              className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition active:scale-95 ${
                activePortal === 'staff'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
              title={t.portalStaff}
            >
              <Store className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden xs:inline">{t.portalStaff.split(' ')[0]}</span>
            </button>

            <button
              type="button"
              onClick={() => onSwitchPortal('management')}
              className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition active:scale-95 ${
                activePortal === 'management'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
              title={t.portalManagement}
            >
              <Building2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden xs:inline">{t.portalManagement.split(' ')[0]}</span>
            </button>
          </div>

          {/* Store selector when on shopper portal */}
          {activePortal === 'shopper' && onOpenStoreModal && (
            <button
              onClick={onOpenStoreModal}
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-700 transition active:scale-95 shrink-0 max-w-[200px]"
              title={t.changeBranch}
            >
              <Store className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="truncate">
                {branch ? `${branch.name}` : t.selectBranch}
              </span>
            </button>
          )}

          {user?.role === 'staff' && branch && activePortal === 'staff' && (
            <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 shrink-0">
              <MapPin className="w-3.5 h-3.5 text-blue-600" />
              <span className="font-semibold">{branch.name}</span>
            </div>
          )}

          {user?.role === 'owner' && supermarket && activePortal === 'management' && (
            <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 shrink-0">
              <Store className="w-3.5 h-3.5 text-indigo-600" />
              <span className="font-semibold">{supermarket.name} {t.chainLabel}</span>
            </div>
          )}
        </div>

        {/* Zone 3: Primary Action Cluster */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* PWA Install Button */}
          <PWAInstallButton />

          {/* Hands-Free Gesture Menu & Clap-to-Deploy Button (signed-in desktop/tablet or front-camera phone) */}
          {showGestureMenuButton && onOpenGestureMenu && user && !user.mustChangePassword && (
            <button
              type="button"
              onClick={onOpenGestureMenu}
              className={`flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] px-2.5 rounded-lg border text-xs font-semibold active:scale-95 transition whitespace-nowrap shrink-0 ${
                clapListening
                  ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/70 text-teal-900 dark:text-teal-200 hover:border-teal-400'
                  : 'border-slate-200 dark:border-slate-700 hover:border-teal-400 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
              title={clapListening ? t.gestureClapArmedTitle : t.gestureMenuButton}
              aria-label={t.gestureMenuButtonAria}
            >
              {clapListening ? (
                <Mic className="w-4 h-4 text-teal-600 dark:text-teal-300 shrink-0" aria-hidden="true" />
              ) : (
                <Hand className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden lg:inline">
                {clapListening ? t.gestureClapArmedLabel : t.gestureMenuButton}
              </span>
            </button>
          )}

          {/* Device Accessibility Settings (Shopper/Public) */}
          {onOpenAccessibilityModal && (
            <button
              type="button"
              onClick={onOpenAccessibilityModal}
              className="flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 active:scale-95 transition"
              title={t.a11yButtonLabel}
              aria-label={t.a11yButtonLabel}
            >
              <Eye className="w-4 h-4 text-emerald-600" />
            </button>
          )}

          {/* Send Feedback Button (signed-in shopper, staff, owner) */}
          {onOpenFeedbackModal && user && user.role !== 'admin' && (
            <button
              type="button"
              onClick={onOpenFeedbackModal}
              className="flex items-center gap-1 min-w-[44px] min-h-[44px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-400 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold active:scale-95 transition"
              title={t.sendFeedbackBtn}
              aria-label={t.sendFeedbackBtn}
            >
              <MessageSquarePlus className="w-4 h-4 text-emerald-600" />
              <span className="hidden xl:inline">{t.sendFeedbackBtn}</span>
            </button>
          )}

          {/* Light / Dark Mode Toggle */}
          {onToggleDarkMode && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-amber-300 active:scale-95 transition"
              title={isDarkMode ? t.lightMode : t.darkMode}
              aria-label={t.themeToggleLabel}
            >
              {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          )}

          {/* Bilingual Language Switcher Button */}
          <button
            type="button"
            onClick={toggleLanguage}
            className="flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold active:scale-95 transition"
            title={t.languageSwitchLabel}
            aria-label={t.languageSwitchLabel}
          >
            <Globe className="w-3.5 h-3.5 text-emerald-600" />
            <span className="uppercase text-[11px] sm:text-xs">{language === 'en' ? 'SW' : 'EN'}</span>
          </button>

          {/* User Profile / Quick Unlock / Logout */}
          {user ? (
            <div className="flex items-center gap-1 sm:gap-2">
              {onOpenUnlockModal && !user.mustChangePassword && (
                <button
                  type="button"
                  onClick={onOpenUnlockModal}
                  aria-label={
                    user.role === 'admin' || user.role === 'owner'
                      ? t.fingerprintOnlyTitle
                      : t.quickUnlockBtnLabel
                  }
                  title={
                    user.role === 'admin' || user.role === 'owner'
                      ? t.fingerprintOnlyTitle
                      : t.quickUnlockBtnLabel
                  }
                  className="flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-400 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold active:scale-95 transition"
                >
                  <Fingerprint
                    className={`w-4 h-4 ${
                      user.hasFingerprintUnlock ||
                      ((user.role === 'shopper' || user.role === 'staff') && user.hasVoiceUnlock)
                        ? 'text-emerald-600'
                        : 'text-slate-500 dark:text-slate-300'
                    }`}
                  />
                  <span className="hidden xl:inline">{t.unlockWithFingerprintBtn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => (onLogoutRequest ? onLogoutRequest() : logout())}
                aria-label={t.logout}
                className="flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] px-2.5 rounded-lg text-slate-600 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition active:scale-95"
                title={t.logout}
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">{t.logout}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuthModal}
              aria-label={t.login}
              className="flex items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-xs font-semibold hover:bg-slate-800 dark:hover:bg-emerald-700 transition active:scale-95"
            >
              <UserIcon className="w-3.5 h-3.5" />
              <span>{t.login}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
