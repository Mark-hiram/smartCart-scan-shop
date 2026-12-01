// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useMemo, useState } from 'react';
import {
  pickRandomPortalPhoto,
  VisualPortal,
  PortalPhotoVariant,
} from '../config/backgrounds';
import { useTranslation } from '../utils/i18n';

export type { VisualPortal };

const SCRIM_BY_PORTAL: Record<VisualPortal, string> = {
  shopper:
    'bg-gradient-to-br from-emerald-950/68 via-slate-950/58 to-slate-950/76 dark:from-emerald-950/80 dark:via-slate-950/76 dark:to-slate-950/86',
  staff:
    'bg-gradient-to-br from-slate-950/72 via-blue-950/62 to-slate-950/78',
  management:
    'bg-gradient-to-br from-slate-950/72 via-blue-950/62 to-slate-950/78',
  admin:
    'bg-gradient-to-br from-slate-950/76 via-indigo-950/66 to-slate-950/82',
};

/**
 * Preloads the portal sign-in backdrop photograph so the login/welcome screen paints immediately.
 */
export function usePreloadPortalSignInImage(portal: VisualPortal): void {
  useEffect(() => {
    const selector = 'link[data-smartcart-portal-preload="true"]';
    document.querySelectorAll(selector).forEach((el) => el.remove());

    const picked = pickRandomPortalPhoto(portal, 'backdrop');
    if (!picked) return;

    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    if (picked.isResponsiveWebp) {
      link.type = 'image/webp';
      link.setAttribute('imagesrcset', `${picked.mobileUrl} 800w, ${picked.desktopUrl} 1600w`);
      link.setAttribute('imagesizes', '100vw');
    } else {
      link.href = picked.desktopUrl;
    }
    link.setAttribute('data-smartcart-portal-preload', 'true');
    document.head.appendChild(link);

    return () => {
      link.remove();
    };
  }, [portal]);
}

interface PortalBackgroundImageProps {
  portal: VisualPortal;
  variant: PortalPhotoVariant;
  priority?: boolean;
  ambient?: boolean;
  sizes?: string;
}

/**
 * Renders a real bundled retail/workspace photograph (or user-supplied WebP override)
 * with WCAG AA measured contrast scrims, falling back to the CSS portal gradient on load error.
 */
export const PortalBackgroundImage: React.FC<PortalBackgroundImageProps> = ({
  portal,
  variant,
  priority = false,
  ambient = false,
  sizes = variant === 'banner' ? '(max-width: 768px) 100vw, 1280px' : '100vw',
}) => {
  const { language } = useTranslation();
  const [hasError, setHasError] = useState(false);

  // Pick once per portal/variant mount with zero rotation timer or animation
  const selectedPhoto = useMemo(() => pickRandomPortalPhoto(portal, variant), [portal, variant]);

  useEffect(() => {
    setHasError(false);
  }, [portal, variant, selectedPhoto?.id]);

  const showPhoto = Boolean(selectedPhoto && !hasError);
  const altText = selectedPhoto ? (language === 'sw' ? selectedPhoto.altSw : selectedPhoto.altEn) : '';
  const scrimClass = selectedPhoto
    ? ambient
      ? selectedPhoto.ambientScrimClass
      : selectedPhoto.scrimClass || SCRIM_BY_PORTAL[portal]
    : SCRIM_BY_PORTAL[portal];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      style={{
        backgroundImage:
          variant === 'banner' ? 'var(--portal-banner-gradient)' : 'var(--portal-bg-gradient)',
        backgroundRepeat: 'no-repeat',
        backgroundSize: 'cover',
      }}
    >
      {showPhoto && selectedPhoto && (
        <>
          {selectedPhoto.isResponsiveWebp ? (
            <picture>
              <source
                type="image/webp"
                srcSet={`${selectedPhoto.mobileUrl} 800w, ${selectedPhoto.desktopUrl} 1600w`}
                sizes={sizes}
              />
              <img
                src={selectedPhoto.mobileUrl}
                alt={altText}
                width={selectedPhoto.width}
                height={selectedPhoto.height}
                loading={priority ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={priority ? 'high' : 'auto'}
                referrerPolicy="no-referrer"
                onError={() => setHasError(true)}
                style={{ objectPosition: selectedPhoto.objectPosition }}
                className="w-full h-full object-cover"
              />
            </picture>
          ) : (
            <img
              src={selectedPhoto.desktopUrl}
              alt={altText}
              width={selectedPhoto.width}
              height={selectedPhoto.height}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              fetchPriority={priority ? 'high' : 'auto'}
              referrerPolicy="no-referrer"
              onError={() => setHasError(true)}
              style={{ objectPosition: selectedPhoto.objectPosition }}
              className="w-full h-full object-cover"
            />
          )}
          <div className={`absolute inset-0 ${scrimClass}`} />
        </>
      )}
    </div>
  );
};
