// Copyright (c) 2026 SmartCart Owner. All rights reserved.

export type PortalPhotoSlotId =
  | 'shopper-bg'
  | 'shopper-banner'
  | 'supermarket-bg'
  | 'supermarket-banner'
  | 'admin-bg'
  | 'admin-banner';

export interface PhotoCreditEntry {
  id: PortalPhotoSlotId;
  files: [string, string];
  labelEn: string;
  labelSw: string;
  photographer: string;
  sourceSite: string;
  sourceUrl: string;
  license: string;
}

/**
 * Fill in the placeholder photographer, source site, source URL, and license
 * for each real photograph placed in src/assets/images/photos/.
 */
export const PHOTO_CREDITS: PhotoCreditEntry[] = [
  {
    id: 'shopper-bg',
    files: ['shopper-bg-800.webp', 'shopper-bg-1600.webp'],
    labelEn: 'Shopper Portal Background',
    labelSw: 'Mandharinyuma ya Mlango wa Mteja',
    photographer: '[Photographer name]',
    sourceSite: '[Source website, e.g. Unsplash / Pexels]',
    sourceUrl: '[https://source-url-to-fill]',
    license: '[License, e.g. Unsplash License / CC BY 4.0]',
  },
  {
    id: 'shopper-banner',
    files: ['shopper-banner-800.webp', 'shopper-banner-1600.webp'],
    labelEn: 'Shopper Banner & Rewards Header',
    labelSw: 'Bango la Mteja na Zawadi',
    photographer: '[Photographer name]',
    sourceSite: '[Source website, e.g. Unsplash / Pexels]',
    sourceUrl: '[https://source-url-to-fill]',
    license: '[License, e.g. Unsplash License / CC BY 4.0]',
  },
  {
    id: 'supermarket-bg',
    files: ['supermarket-bg-800.webp', 'supermarket-bg-1600.webp'],
    labelEn: 'Supermarket Staff & Owner Background',
    labelSw: 'Mandharinyuma ya Wafanyakazi na Mmiliki wa Duka',
    photographer: '[Photographer name]',
    sourceSite: '[Source website, e.g. Unsplash / Pexels]',
    sourceUrl: '[https://source-url-to-fill]',
    license: '[License, e.g. Unsplash License / CC BY 4.0]',
  },
  {
    id: 'supermarket-banner',
    files: ['supermarket-banner-800.webp', 'supermarket-banner-1600.webp'],
    labelEn: 'Supermarket Staff & Owner Banner',
    labelSw: 'Bango la Wafanyakazi na Mmiliki wa Duka',
    photographer: '[Photographer name]',
    sourceSite: '[Source website, e.g. Unsplash / Pexels]',
    sourceUrl: '[https://source-url-to-fill]',
    license: '[License, e.g. Unsplash License / CC BY 4.0]',
  },
  {
    id: 'admin-bg',
    files: ['admin-bg-800.webp', 'admin-bg-1600.webp'],
    labelEn: 'Admin Portal Background',
    labelSw: 'Mandharinyuma ya Mlango wa Msimamizi Mkuu',
    photographer: '[Photographer name]',
    sourceSite: '[Source website, e.g. Unsplash / Pexels]',
    sourceUrl: '[https://source-url-to-fill]',
    license: '[License, e.g. Unsplash License / CC BY 4.0]',
  },
  {
    id: 'admin-banner',
    files: ['admin-banner-800.webp', 'admin-banner-1600.webp'],
    labelEn: 'Admin Portal Banner',
    labelSw: 'Bango la Mlango wa Msimamizi Mkuu',
    photographer: '[Photographer name]',
    sourceSite: '[Source website, e.g. Unsplash / Pexels]',
    sourceUrl: '[https://source-url-to-fill]',
    license: '[License, e.g. Unsplash License / CC BY 4.0]',
  },
];

export function isSafeCreditUrl(value: string): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.startsWith('[') || trimmed.includes('source-url-to-fill')) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
