// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import { PortalType } from '../types';

export type VisualPortal = PortalType | 'admin';
export type PortalPhotoVariant = 'backdrop' | 'banner';

export interface PortalPhotoOption {
  id: string;
  mobileUrl: string;
  desktopUrl: string;
  width: number;
  height: number;
  objectPosition: string;
  scrimClass: string;
  ambientScrimClass: string;
  altEn: string;
  altSw: string;
}

// Primary real WebP photos placed in src/assets/images/photos/ (each in -800.webp and -1600.webp)
const PHOTO_MODULES: Record<string, string> =
  typeof (import.meta as { glob?: unknown }).glob === 'function'
    ? import.meta.glob<string>('/src/assets/images/photos/*.webp', {
        eager: true,
        import: 'default',
      })
    : {};

const PHOTOS_BY_FILENAME: Record<string, string> = Object.fromEntries(
  Object.entries(PHOTO_MODULES).map(([fullPath, resolvedUrl]) => {
    const fileName = fullPath.split('/').pop() || fullPath;
    return [fileName.toLowerCase(), resolvedUrl];
  })
);

interface ExpectedSlotDefinition {
  prefix: string;
  expectedMobile: string;
  expectedDesktop: string;
  width: number;
  height: number;
  objectPosition: string;
  scrimClass: string;
  ambientScrimClass: string;
  altEn: string;
  altSw: string;
}

const PORTAL_SLOT_SPECS: Record<VisualPortal, Record<PortalPhotoVariant, ExpectedSlotDefinition>> = {
  shopper: {
    backdrop: {
      prefix: 'shopper-bg',
      expectedMobile: 'shopper-bg-800.webp',
      expectedDesktop: 'shopper-bg-1600.webp',
      width: 1600,
      height: 900,
      objectPosition: 'center center',
      scrimClass:
        'bg-gradient-to-br from-emerald-950/68 via-slate-950/58 to-slate-950/76 dark:from-emerald-950/80 dark:via-slate-950/76 dark:to-slate-950/86',
      ambientScrimClass:
        'bg-gradient-to-b from-white/82 via-emerald-50/78 to-slate-50/86 dark:from-slate-950/84 dark:via-emerald-950/82 dark:to-slate-950/90',
      altEn: 'Fresh supermarket produce and grocery shopping atmosphere',
      altSw: 'Matunda mapya, mboga na mazingira mazuri ya duka kuu',
    },
    banner: {
      prefix: 'shopper-banner',
      expectedMobile: 'shopper-banner-800.webp',
      expectedDesktop: 'shopper-banner-1600.webp',
      width: 1600,
      height: 900,
      objectPosition: 'center 52%',
      scrimClass: 'bg-gradient-to-r from-emerald-950/84 via-teal-950/72 to-slate-950/78',
      ambientScrimClass:
        'bg-gradient-to-r from-emerald-950/86 via-teal-950/76 to-slate-950/82',
      altEn: 'Fresh groceries and produce at the supermarket',
      altSw: 'Bidhaa safi za duka kuu na vyakula halisi',
    },
  },
  staff: {
    backdrop: {
      prefix: 'supermarket-bg',
      expectedMobile: 'supermarket-bg-800.webp',
      expectedDesktop: 'supermarket-bg-1600.webp',
      width: 1600,
      height: 900,
      objectPosition: 'center center',
      scrimClass: 'bg-gradient-to-br from-slate-950/72 via-blue-950/62 to-slate-950/78',
      ambientScrimClass:
        'bg-gradient-to-b from-slate-50/84 via-blue-50/80 to-slate-100/86 dark:from-slate-950/86 dark:via-slate-950/84 dark:to-blue-950/88',
      altEn: 'Supermarket aisle and stocked shelves backdrop',
      altSw: 'Mstari wa rafu za bidhaa katika duka kuu',
    },
    banner: {
      prefix: 'supermarket-banner',
      expectedMobile: 'supermarket-banner-800.webp',
      expectedDesktop: 'supermarket-banner-1600.webp',
      width: 1600,
      height: 900,
      objectPosition: 'center 42%',
      scrimClass: 'bg-gradient-to-r from-slate-950/84 via-blue-950/72 to-slate-950/80',
      ambientScrimClass:
        'bg-gradient-to-r from-slate-950/86 via-blue-950/76 to-slate-950/84',
      altEn: 'Supermarket staff checkout counter and shelves',
      altSw: 'Kaunta ya malipo ya wafanyakazi wa duka kuu',
    },
  },
  management: {
    backdrop: {
      prefix: 'supermarket-bg',
      expectedMobile: 'supermarket-bg-800.webp',
      expectedDesktop: 'supermarket-bg-1600.webp',
      width: 1600,
      height: 900,
      objectPosition: 'center center',
      scrimClass: 'bg-gradient-to-br from-slate-950/72 via-blue-950/62 to-slate-950/78',
      ambientScrimClass:
        'bg-gradient-to-b from-slate-50/84 via-blue-50/80 to-slate-100/86 dark:from-slate-950/86 dark:via-slate-950/84 dark:to-blue-950/88',
      altEn: 'Supermarket shelves and retail management backdrop',
      altSw: 'Mazingira ya usimamizi wa duka kuu',
    },
    banner: {
      prefix: 'supermarket-banner',
      expectedMobile: 'supermarket-banner-800.webp',
      expectedDesktop: 'supermarket-banner-1600.webp',
      width: 1600,
      height: 900,
      objectPosition: 'center 42%',
      scrimClass: 'bg-gradient-to-r from-slate-950/84 via-blue-950/72 to-slate-950/80',
      ambientScrimClass:
        'bg-gradient-to-r from-slate-950/86 via-blue-950/76 to-slate-950/84',
      altEn: 'Supermarket retail shelves and management counter',
      altSw: 'Bango la usimamizi wa duka kuu',
    },
  },
  admin: {
    backdrop: {
      prefix: 'admin-bg',
      expectedMobile: 'admin-bg-800.webp',
      expectedDesktop: 'admin-bg-1600.webp',
      width: 1600,
      height: 900,
      objectPosition: 'center center',
      scrimClass: 'bg-gradient-to-br from-slate-950/76 via-indigo-950/66 to-slate-950/82',
      ambientScrimClass:
        'bg-gradient-to-b from-slate-100/86 via-slate-50/84 to-indigo-50/86 dark:from-slate-950/88 dark:via-slate-950/86 dark:to-indigo-950/90',
      altEn: 'Modern technology office workspace backdrop',
      altSw: 'Mazingira ya ofisi ya teknolojia ya usimamizi mkuu',
    },
    banner: {
      prefix: 'admin-banner',
      expectedMobile: 'admin-banner-800.webp',
      expectedDesktop: 'admin-banner-1600.webp',
      width: 1600,
      height: 900,
      objectPosition: 'center center',
      scrimClass: 'bg-gradient-to-r from-slate-950/84 via-indigo-950/74 to-slate-950/82',
      ambientScrimClass:
        'bg-gradient-to-r from-slate-950/86 via-indigo-950/78 to-slate-950/86',
      altEn: 'Platform administration workspace banner',
      altSw: 'Bango la usimamizi wa mfumo mzima',
    },
  },
};

export const EXPECTED_PORTAL_PHOTO_SLOTS = [
  'shopper-bg',
  'shopper-banner',
  'supermarket-bg',
  'supermarket-banner',
  'admin-bg',
  'admin-banner',
] as const;

export function getPortalPhotoOptions(
  portal: VisualPortal,
  variant: PortalPhotoVariant
): PortalPhotoOption[] {
  const spec = PORTAL_SLOT_SPECS[portal][variant];
  const matching = Object.entries(PHOTOS_BY_FILENAME).filter(
    ([name]) =>
      name === spec.expectedMobile ||
      name === spec.expectedDesktop ||
      name.startsWith(`${spec.prefix}-`)
  );

  if (matching.length === 0) {
    // Missing photo: return empty so UI falls back to a plain brand-colour gradient
    return [];
  }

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
    width: spec.width,
    height: spec.height,
    objectPosition: spec.objectPosition,
    scrimClass: spec.scrimClass,
    ambientScrimClass: spec.ambientScrimClass,
    altEn: spec.altEn,
    altSw: spec.altSw,
  }));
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
  const missing: string[] = [];
  for (const prefix of EXPECTED_PORTAL_PHOTO_SLOTS) {
    for (const width of ['800', '1600']) {
      const filename = `${prefix}-${width}.webp`;
      if (!PHOTOS_BY_FILENAME[filename]) {
        missing.push(filename);
      }
    }
  }
  return missing;
}
