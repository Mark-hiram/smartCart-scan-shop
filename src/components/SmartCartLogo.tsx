// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useId } from 'react';
import { useTranslation } from '../utils/i18n';

export type SmartCartLogoVariant = 'icon' | 'full';
export type SmartCartLogoTone = 'auto' | 'light' | 'dark';
export type SmartCartLogoSize = 'sm' | 'md' | 'lg';

export interface SmartCartLogoProps {
  variant?: SmartCartLogoVariant;
  tone?: SmartCartLogoTone;
  size?: SmartCartLogoSize;
  showTagline?: boolean;
  tagline?: string;
  subtitle?: string;
  subtitleClassName?: string;
  hideWordmarkOnMobile?: boolean;
  className?: string;
  iconClassName?: string;
  decorative?: boolean;
  animateEntrance?: boolean;
}

const ICON_SIZE_CLASSES: Record<SmartCartLogoSize, string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-12 h-12 sm:w-14 sm:h-14',
};

const TITLE_SIZE_CLASSES: Record<SmartCartLogoSize, string> = {
  sm: 'text-sm sm:text-base',
  md: 'text-lg sm:text-xl',
  lg: 'text-2xl sm:text-3xl',
};

/**
 * Inline brand SVG mark + optional Smart Cart wordmark & tagline.
 * Dark navy rounded square (#1E293B -> #0B1220), teal-green cart outline (#34D399 -> #14B8A6),
 * gold (#FBBF24) tick inside basket, and two teal wheels.
 */
export const SmartCartLogo: React.FC<SmartCartLogoProps> = ({
  variant = 'full',
  tone = 'auto',
  size = 'md',
  showTagline = false,
  tagline = 'Scan. Know. Shop smart.',
  subtitle,
  subtitleClassName = 'text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 font-medium',
  hideWordmarkOnMobile = false,
  className = '',
  iconClassName,
  decorative = false,
  animateEntrance = false,
}) => {
  const { t } = useTranslation();
  const rawId = useId().replace(/:/g, '');
  const bgGradId = `scNavyBg-${rawId}`;
  const cartGradId = `scTealCart-${rawId}`;

  const smartTextClass =
    tone === 'dark'
      ? 'text-white'
      : tone === 'light'
      ? 'text-[#0F172A]'
      : 'text-[#0F172A] dark:text-white';

  const cartTextClass =
    tone === 'dark'
      ? 'text-[#34D399]'
      : tone === 'light'
      ? 'text-[#059669]'
      : 'text-[#059669] dark:text-[#34D399]';

  const taglineColorClass =
    tone === 'dark'
      ? 'text-slate-300'
      : tone === 'light'
      ? 'text-slate-500'
      : 'text-slate-500 dark:text-slate-400';

  const resolvedIconClass = iconClassName || ICON_SIZE_CLASSES[size];

  const iconSvg = (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      role={decorative || variant === 'full' ? undefined : 'img'}
      aria-hidden={decorative || variant === 'full' ? true : undefined}
      aria-label={decorative || variant === 'full' ? undefined : t.logoAlt}
      className={`${resolvedIconClass} shrink-0 ${animateEntrance ? 'welcome-logo-drop' : ''}`}
    >
      <defs>
        <linearGradient id={bgGradId} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E293B" />
          <stop offset="100%" stopColor="#0B1220" />
        </linearGradient>
        <linearGradient id={cartGradId} x1="12" y1="16" x2="52" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#14B8A6" />
        </linearGradient>
      </defs>

      {/* Dark navy rounded square container */}
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgGradId})`} />

      {/* Shopping cart outline in teal-green gradient */}
      <path
        d="M12.5 18.5H19L23.5 40.5H45.5L50.5 23.5H20.8"
        stroke={`url(#${cartGradId})`}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Gold #FBBF24 verification tick inside the basket */}
      <path
        d="M28.5 31.8L33 36.2L41.8 27"
        stroke="#FBBF24"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={animateEntrance ? 1 : undefined}
        className={animateEntrance ? 'welcome-tick-draw' : undefined}
      />

      {/* Two teal wheels */}
      <g
        className={animateEntrance ? 'welcome-wheel-roll' : undefined}
        style={animateEntrance ? { transformOrigin: '26.5px 48.5px' } : undefined}
      >
        <circle cx="26.5" cy="48.5" r="3.6" fill="#14B8A6" />
        {animateEntrance && <circle cx="26.5" cy="46.9" r="0.9" fill="#CCFBF1" opacity="0.85" />}
      </g>
      <g
        className={animateEntrance ? 'welcome-wheel-roll' : undefined}
        style={animateEntrance ? { transformOrigin: '42.5px 48.5px' } : undefined}
      >
        <circle cx="42.5" cy="48.5" r="3.6" fill="#14B8A6" />
        {animateEntrance && <circle cx="42.5" cy="46.9" r="0.9" fill="#CCFBF1" opacity="0.85" />}
      </g>
    </svg>
  );

  if (variant === 'icon') {
    return iconSvg;
  }

  return (
    <span className={`inline-flex items-center gap-2.5 sm:gap-3 shrink-0 ${className}`}>
      {iconSvg}
      <span
        className={`${
          hideWordmarkOnMobile ? 'hidden sm:flex' : 'flex'
        } flex-col text-left leading-tight ${animateEntrance ? 'welcome-brand-enter' : ''}`}
      >
        <span
          aria-label={decorative ? undefined : t.logoAlt}
          className={`${TITLE_SIZE_CLASSES[size]} font-black tracking-tight whitespace-nowrap`}
        >
          <span className={smartTextClass}>Smart</span>{' '}
          <span className={cartTextClass}>Cart</span>
        </span>
        {subtitle && <span className={subtitleClassName}>{subtitle}</span>}
        {showTagline && tagline && (
          <span className={`text-[11px] sm:text-xs font-medium mt-0.5 ${taglineColorClass}`}>
            {tagline}
          </span>
        )}
      </span>
    </span>
  );
};

interface SmartCartMarkProps {
  className?: string;
  decorative?: boolean;
}

export const SmartCartMark: React.FC<SmartCartMarkProps> = ({
  className = 'w-8 h-8',
  decorative = false,
}) => (
  <SmartCartLogo
    variant="icon"
    iconClassName={className}
    decorative={decorative}
  />
);

interface SmartCartHeaderLogoProps {
  subtitle?: string;
  subtitleClassName?: string;
}

export const SmartCartHeaderLogo: React.FC<SmartCartHeaderLogoProps> = ({
  subtitle,
  subtitleClassName,
}) => (
  <SmartCartLogo
    variant="full"
    size="sm"
    tone="auto"
    hideWordmarkOnMobile
    subtitle={subtitle}
    subtitleClassName={subtitleClassName}
    iconClassName="w-8 h-8 sm:w-9 sm:h-9 drop-shadow-xs"
  />
);

export const SmartCartSignInLogo: React.FC = () => (
  <div className="flex justify-center items-center mb-3 select-none">
    <SmartCartLogo
      variant="full"
      size="lg"
      tone="auto"
      showTagline
    />
  </div>
);
