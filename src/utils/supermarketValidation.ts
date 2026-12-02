// Copyright (c) 2026 SmartCart Owner. All rights reserved.

export const KENYA_BOUNDS = {
  minLat: -5,
  maxLat: 5.5,
  minLng: 33.5,
  maxLng: 42,
} as const;

export const ALLOWED_BUSINESS_TYPES = [
  'sole_proprietor',
  'partnership',
  'limited_company',
  'other',
] as const;
export type BusinessTypeValue = (typeof ALLOWED_BUSINESS_TYPES)[number];

export const ALLOWED_APPLICANT_ROLES = ['owner', 'director', 'manager'] as const;
export type ApplicantRoleValue = (typeof ALLOWED_APPLICANT_ROLES)[number];

export function sanitizePlainText(raw: unknown, maxLen = 200): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Normalizes Kenyan phone numbers into +2547XXXXXXXX or +2541XXXXXXXX format.
 * Rejects numbers that do not match Kenyan mobile/carrier patterns.
 */
export function normalizeKenyanPhone(raw: unknown): { valid: boolean; normalized: string | null } {
  if (typeof raw !== 'string') return { valid: false, normalized: null };
  const stripped = raw.replace(/[\s\-()]/g, '').trim();
  if (!stripped) return { valid: false, normalized: null };

  let candidate = stripped;
  if (/^0[17]\d{8}$/.test(candidate)) {
    candidate = `+254${candidate.slice(1)}`;
  } else if (/^254[17]\d{8}$/.test(candidate)) {
    candidate = `+${candidate}`;
  } else if (/^\+2540[17]\d{8}$/.test(candidate)) {
    candidate = `+254${candidate.slice(5)}`;
  }

  if (/^\+254[17]\d{8}$/.test(candidate)) {
    return { valid: true, normalized: candidate };
  }
  return { valid: false, normalized: null };
}

/**
 * Validates Kenyan KRA PIN format: 11 characters, starting with A or P, 9 digits, ending with a letter.
 */
export function validateKraPin(raw: unknown): { valid: boolean; normalized: string | null } {
  if (typeof raw !== 'string') return { valid: false, normalized: null };
  const normalized = raw.replace(/\s+/g, '').trim().toUpperCase();
  if (/^[AP]\d{9}[A-Z]$/.test(normalized)) {
    return { valid: true, normalized };
  }
  return { valid: false, normalized: null };
}

/**
 * Validates Kenyan Business Registration Service (BRS) numbers, e.g. PVT-2023-12345, BN-123456, CPR/2018/12345.
 */
export function validateBusinessRegNumber(raw: unknown): { valid: boolean; normalized: string | null } {
  if (typeof raw !== 'string') return { valid: false, normalized: null };
  const normalized = sanitizePlainText(raw, 40).toUpperCase().replace(/\s+/g, '');
  if (normalized.length < 5 || normalized.length > 30) {
    return { valid: false, normalized: null };
  }
  if (!/^[A-Z0-9][A-Z0-9\-\/.]{3,28}[A-Z0-9]$/.test(normalized)) {
    return { valid: false, normalized: null };
  }
  const digitCount = (normalized.match(/\d/g) || []).length;
  const letterCount = (normalized.match(/[A-Z]/g) || []).length;
  if (digitCount < 3 || letterCount < 1) {
    return { valid: false, normalized: null };
  }
  return { valid: true, normalized };
}

/**
 * Validates County Single Business Permit number, e.g. SBP-NRB-2025-10293.
 */
export function validatePermitNumber(raw: unknown): { valid: boolean; normalized: string | null } {
  if (typeof raw !== 'string') return { valid: false, normalized: null };
  const normalized = sanitizePlainText(raw, 40).toUpperCase().replace(/\s+/g, '');
  if (normalized.length < 4 || normalized.length > 32) {
    return { valid: false, normalized: null };
  }
  if (!/^[A-Z0-9][A-Z0-9\-\/]{2,30}[A-Z0-9]$/.test(normalized)) {
    return { valid: false, normalized: null };
  }
  const digitCount = (normalized.match(/\d/g) || []).length;
  if (digitCount < 2) {
    return { valid: false, normalized: null };
  }
  return { valid: true, normalized };
}

/**
 * Validates National ID (6-10 digits) or Passport number (6-12 alphanumeric chars with >=4 digits).
 */
export function validateNationalIdOrPassport(raw: unknown): { valid: boolean; normalized: string | null } {
  if (typeof raw !== 'string') return { valid: false, normalized: null };
  const normalized = raw.replace(/[\s\-]/g, '').trim().toUpperCase();
  if (/^\d{6,10}$/.test(normalized)) {
    return { valid: true, normalized };
  }
  if (/^[A-Z0-9]{6,12}$/.test(normalized) && (normalized.match(/\d/g) || []).length >= 4) {
    return { valid: true, normalized };
  }
  return { valid: false, normalized: null };
}

export function maskSensitiveValue(value: string | null | undefined, visibleTail = 4, visibleHead = 0): string | null {
  if (!value) return null;
  const clean = String(value).trim();
  if (!clean) return null;
  if (clean.length <= visibleTail + visibleHead) {
    return '•'.repeat(Math.max(4, clean.length));
  }
  const head = visibleHead > 0 ? clean.slice(0, visibleHead) : '';
  const tail = clean.slice(-visibleTail);
  const maskedLen = Math.max(4, clean.length - visibleHead - visibleTail);
  return `${head}${'•'.repeat(maskedLen)}${tail}`;
}

export function roundCoordinate6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function isOutsideKenyaBounds(lat: number, lng: number): boolean {
  return (
    lat < KENYA_BOUNDS.minLat ||
    lat > KENYA_BOUNDS.maxLat ||
    lng < KENYA_BOUNDS.minLng ||
    lng > KENYA_BOUNDS.maxLng
  );
}

export interface ValidatedGeoCoordinates {
  valid: true;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  source: 'device' | 'manual';
  timestamp: string;
}

/**
 * Strictly validates latitude (-90..90), longitude (-180..180), accuracy (0..5000),
 * and source ('device' | 'manual'). Rejects non-numbers and out-of-range values.
 */
export function validateGeoCoordinatesInput(input: {
  latitude: unknown;
  longitude: unknown;
  accuracy?: unknown;
  source?: unknown;
  timestamp?: unknown;
}): ValidatedGeoCoordinates | { valid: false; error: string } {
  const { latitude, longitude, accuracy, source, timestamp } = input;

  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return { valid: false, error: 'Latitude must be a number between -90 and 90.' };
  }
  if (typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return { valid: false, error: 'Longitude must be a number between -180 and 180.' };
  }

  let cleanAccuracy: number | null = null;
  if (accuracy !== undefined && accuracy !== null && accuracy !== '') {
    if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 5000) {
      return { valid: false, error: 'Accuracy must be a number between 0 and 5000 metres.' };
    }
    cleanAccuracy = Math.round(accuracy * 10) / 10;
  }

  let cleanSource: 'device' | 'manual' = 'manual';
  if (source !== undefined && source !== null && source !== '') {
    if (source !== 'device' && source !== 'manual') {
      return { valid: false, error: 'Location source must be "device" or "manual".' };
    }
    cleanSource = source;
  }

  let cleanTimestamp = new Date().toISOString();
  if (typeof timestamp === 'string' && timestamp.trim()) {
    const parsed = Date.parse(timestamp.trim());
    if (!Number.isFinite(parsed)) {
      return { valid: false, error: 'Location timestamp must be a valid date/time.' };
    }
    cleanTimestamp = new Date(parsed).toISOString();
  }

  return {
    valid: true,
    latitude: roundCoordinate6(latitude),
    longitude: roundCoordinate6(longitude),
    accuracy: cleanAccuracy,
    source: cleanSource,
    timestamp: cleanTimestamp,
  };
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 1000) / 1000;
}

export function buildOpenStreetMapUrl(lat: number, lng: number, zoom = 17): string {
  const safeLat = roundCoordinate6(lat);
  const safeLng = roundCoordinate6(lng);
  return `https://www.openstreetmap.org/?mlat=${safeLat}&mlon=${safeLng}#map=${zoom}/${safeLat}/${safeLng}`;
}

export function getOsmTileCoords(lat: number, lng: number, zoom = 16): { x: number; y: number; z: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
    z: zoom,
  };
}

export function evaluatePasswordStrength(pw: string): {
  score: 0 | 1 | 2 | 3 | 4;
  labelKey: 'weak' | 'fair' | 'good' | 'strong';
  meetsMinimum: boolean;
} {
  const val = pw || '';
  const meetsMinimum = val.length >= 8;
  if (!val) {
    return { score: 0, labelKey: 'weak', meetsMinimum: false };
  }
  let checks = 0;
  if (val.length >= 8) checks++;
  if (val.length >= 12) checks++;
  if (/[a-z]/.test(val) && /[A-Z]/.test(val)) checks++;
  if (/\d/.test(val)) checks++;
  if (/[^A-Za-z0-9]/.test(val)) checks++;

  if (!meetsMinimum || checks <= 1) {
    return { score: 1, labelKey: 'weak', meetsMinimum };
  }
  if (checks === 2) {
    return { score: 2, labelKey: 'fair', meetsMinimum };
  }
  if (checks === 3 || checks === 4) {
    return { score: 3, labelKey: 'good', meetsMinimum };
  }
  return { score: 4, labelKey: 'strong', meetsMinimum };
}
