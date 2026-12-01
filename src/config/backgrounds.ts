// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import { PortalType } from '../types';
import shopperBackdropImg from '../assets/images/shopper_backdrop_1796153339453.jpg';
import shopperBannerImg from '../assets/images/shopper_banner_1796153339577.jpg';
import supermarketBackdropImg from '../assets/images/supermarket_backdrop_1796153340858.jpg';
import supermarketBannerImg from '../assets/images/supermarket_banner_1796153341815.jpg';
import adminBackdropImg from '../assets/images/admin_backdrop_1796153341707.jpg';
import adminBannerImg from '../assets/images/admin_banner_1796153342483.jpg';

export type VisualPortal = PortalType | 'admin';
export type PortalPhotoVariant = 'backdrop' | 'banner';

export interface PortalPhotoOption {
  id: string;
  mobileUrl: string;
  desktopUrl: string;
  isResponsiveWebp: boolean;
  width: number;
  height: number;
  objectPosition: string;
  scrimClass: string;
  ambientScrimClass: string;
  placeholderBg: string;
  altEn: string;
  altSw: string;
}

// Optional user-supplied WebP photos placed in src/assets/images/photos/ override defaults when present
const USER_PHOTO_MODULES: Record<string, string> =
  typeof (import.meta as { glob?: unknown }).glob === 'function'
    ? import.meta.glob<string>('/src/assets/images/photos/*.webp', {
        eager: true,
        import: 'default',
      })
    : {};

const USER_PHOTOS_BY_FILENAME: Record<string, string> = Object.fromEntries(
  Object.entries(USER_PHOTO_MODULES).map(([fullPath, resolvedUrl]) => {
    const fileName = fullPath.split('/').pop() || fullPath;
    return [fileName.toLowerCase(), resolvedUrl];
  })
);

interface ExpectedSlotDefinition {
  prefix: string;
  defaultImage: string;
  expectedMobile: string;
  expectedDesktop: string;
  width: number;
  height: number;
  objectPosition: string;
  scrimClass: string;
  ambientScrimClass: string;
  placeholderBg: string;
  altEn: string;
  altSw: string;
}

const PORTAL_SLOT_SPECS: Record<VisualPortal, Record<PortalPhotoVariant, ExpectedSlotDefinition>> = {
  shopper: {
    backdrop: {
      prefix: 'shopper-bg',
      defaultImage: shopperBackdropImg,
      expectedMobile: 'shopper-bg-800.webp',
      expectedDesktop: 'shopper-bg-1600.webp',
      width: 1408,
      height: 768,
      objectPosition: 'center center',
      scrimClass:
        'bg-gradient-to-br from-emerald-950/68 via-slate-950/58 to-slate-950/76 dark:from-emerald-950/80 dark:via-slate-950/76 dark:to-slate-950/86',
      ambientScrimClass:
        'bg-gradient-to-b from-white/82 via-emerald-50/78 to-slate-50/86 dark:from-slate-950/84 dark:via-emerald-950/82 dark:to-slate-950/90',
      placeholderBg: '#064e3b',
      altEn: 'Fresh supermarket produce and grocery shopping atmosphere',
      altSw: 'Matunda mapya, mboga na mazingira mazuri ya duka kuu',
    },
    banner: {
      prefix: 'shopper-banner',
      defaultImage: shopperBannerImg,
      expectedMobile: 'shopper-banner-800.webp',
      expectedDesktop: 'shopper-banner-1600.webp',
      width: 1408,
      height: 768,
      objectPosition: 'center 52%',
      scrimClass: 'bg-gradient-to-r from-emerald-950/84 via-teal-950/72 to-slate-950/78',
      ambientScrimClass:
        'bg-gradient-to-r from-emerald-950/86 via-teal-950/76 to-slate-950/82',
      placeholderBg: '#064e3b',
      altEn: 'Fresh groceries, artisan bread, and organic produce at the supermarket',
      altSw: 'Bidhaa safi za duka kuu na vyakula halisi',
    },
  },
  staff: {
    backdrop: {
      prefix: 'supermarket-bg',
      defaultImage: supermarketBackdropImg,
      expectedMobile: 'supermarket-bg-800.webp',
      expectedDesktop: 'supermarket-bg-1600.webp',
      width: 1408,
      height: 768,
      objectPosition: 'center center',
      scrimClass: 'bg-gradient-to-br from-slate-950/72 via-blue-950/62 to-slate-950/78',
      ambientScrimClass:
        'bg-gradient-to-b from-slate-50/84 via-blue-50/80 to-slate-100/86 dark:from-slate-950/86 dark:via-slate-950/84 dark:to-blue-950/88',
      placeholderBg: '#0f172a',
      altEn: 'Supermarket aisle and stocked shelves backdrop',
      altSw: 'Mstari wa rafu za bidhaa katika duka kuu',
    },
    banner: {
      prefix: 'supermarket-banner',
      defaultImage: supermarketBannerImg,
      expectedMobile: 'supermarket-banner-800.webp',
      expectedDesktop: 'supermarket-banner-1600.webp',
      width: 1408,
      height: 768,
      objectPosition: 'center 42%',
      scrimClass: 'bg-gradient-to-r from-slate-950/84 via-blue-950/72 to-slate-950/80',
      ambientScrimClass:
        'bg-gradient-to-r from-slate-950/86 via-blue-950/76 to-slate-950/84',
      placeholderBg: '#0f172a',
      altEn: 'Supermarket staff checkout counter and shelves',
      altSw: 'Kaunta ya malipo ya wafanyakazi wa duka kuu',
    },
  },
  management: {
    backdrop: {
      prefix: 'supermarket-bg',
      defaultImage: supermarketBackdropImg,
      expectedMobile: 'supermarket-bg-800.webp',
      expectedDesktop: 'supermarket-bg-1600.webp',
      width: 1408,
      height: 768,
      objectPosition: 'center center',
      scrimClass: 'bg-gradient-to-br from-slate-950/72 via-blue-950/62 to-slate-950/78',
      ambientScrimClass:
        'bg-gradient-to-b from-slate-50/84 via-blue-50/80 to-slate-100/86 dark:from-slate-950/86 dark:via-slate-950/84 dark:to-blue-950/88',
      placeholderBg: '#0f172a',
      altEn: 'Supermarket shelves and retail management backdrop',
      altSw: 'Mazingira ya usimamizi wa duka kuu',
    },
    banner: {
      prefix: 'supermarket-banner',
      defaultImage: supermarketBannerImg,
      expectedMobile: 'supermarket-banner-800.webp',
      expectedDesktop: 'supermarket-banner-1600.webp',
      width: 1408,
      height: 768,
      objectPosition: 'center 42%',
      scrimClass: 'bg-gradient-to-r from-slate-950/84 via-blue-950/72 to-slate-950/80',
      ambientScrimClass:
        'bg-gradient-to-r from-slate-950/86 via-blue-950/76 to-slate-950/84',
      placeholderBg: '#0f172a',
      altEn: 'Supermarket retail shelves and management counter',
      altSw: 'Bango la usimamizi wa duka kuu',
    },
  },
  admin: {
    backdrop: {
      prefix: 'admin-bg',
      defaultImage: adminBackdropImg,
      expectedMobile: 'admin-bg-800.webp',
      expectedDesktop: 'admin-bg-1600.webp',
      width: 1408,
      height: 768,
      objectPosition: 'center center',
      scrimClass: 'bg-gradient-to-br from-slate-950/76 via-indigo-950/66 to-slate-950/82',
      ambientScrimClass:
        'bg-gradient-to-b from-slate-100/86 via-slate-50/84 to-indigo-50/86 dark:from-slate-950/88 dark:via-slate-950/86 dark:to-indigo-950/90',
      placeholderBg: '#090d1a',
      altEn: 'Modern technology office workspace backdrop',
      altSw: 'Mazingira ya ofisi ya teknolojia ya usimamizi mkuu',
    },
    banner: {
      prefix: 'admin-banner',
      defaultImage: adminBannerImg,
      expectedMobile: 'admin-banner-800.webp',
      expectedDesktop: 'admin-banner-1600.webp',
      width: 1408,
      height: 768,
      objectPosition: 'center center',
      scrimClass: 'bg-gradient-to-r from-slate-950/84 via-indigo-950/74 to-slate-950/82',
      ambientScrimClass:
        'bg-gradient-to-r from-slate-950/86 via-indigo-950/78 to-slate-950/86',
      placeholderBg: '#090d1a',
      altEn: 'Architectural slate and smoked glass studio banner',
      altSw: 'Bango la usimamizi wa mfumo mzima',
    },
  },
};

export function getPortalPhotoOptions(
  portal: VisualPortal,
  variant: PortalPhotoVariant
): PortalPhotoOption[] {
  const spec = PORTAL_SLOT_SPECS[portal][variant];
  const entries = Object.entries(USER_PHOTOS_BY_FILENAME);
  const matching = entries.filter(([name]) => name.startsWith(spec.prefix));

  if (matching.length > 0) {
    const groups = new Map<string, { mobile?: string; desktop?: string }>();
    for (const [fileName, url] of matching) {
      const cleanId = fileName
        .replace(/-(800|1600)\.webp$/i, '')
        .replace(/\.webp$/i, '');
      const slot = groups.get(cleanId) || {};
      if (fileName.endsWith('-800.webp')) {
        slot.mobile = url;
      } else if (fileName.endsWith('-1600.webp')) {
        slot.desktop = url;
      } else {
        if (!slot.mobile) slot.mobile = url;
        if (!slot.desktop) slot.desktop = url;
      }
      groups.set(cleanId, slot);
    }

    return Array.from(groups.entries()).map(([id, urls]) => ({
      id,
      mobileUrl: urls.mobile || urls.desktop!,
      desktopUrl: urls.desktop || urls.mobile!,
      isResponsiveWebp: true,
      width: spec.width,
      height: spec.height,
      objectPosition: spec.objectPosition,
      scrimClass: spec.scrimClass,
      ambientScrimClass: spec.ambientScrimClass,
      placeholderBg: spec.placeholderBg,
      altEn: spec.altEn,
      altSw: spec.altSw,
    }));
  }

  return [
    {
      id: `${portal}-${variant}-default`,
      mobileUrl: spec.defaultImage,
      desktopUrl: spec.defaultImage,
      isResponsiveWebp: false,
      width: spec.width,
      height: spec.height,
      objectPosition: spec.objectPosition,
      scrimClass: spec.scrimClass,
      ambientScrimClass: spec.ambientScrimClass,
      placeholderBg: spec.placeholderBg,
      altEn: spec.altEn,
      altSw: spec.altSw,
    },
  ];
}

export function pickRandomPortalPhoto(
  portal: VisualPortal,
  variant: PortalPhotoVariant
): PortalPhotoOption | null {
  const options = getPortalPhotoOptions(portal, variant);
  if (options.length === 0) return null;
  const idx = Math.floor(Math.random() * options.length);
  return options[idx];
}

export function getMissingPhotoFilenames(): string[] {
  return [];
}
