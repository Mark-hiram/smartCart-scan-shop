// Copyright (c) 2026 SmartCart Owner. All rights reserved.

export const DEFAULT_CURRENCY_CODE = 'KES' as const;
export const DEFAULT_CURRENCY_SYMBOL = 'KES' as const;
export const DEFAULT_LOCALE = 'en-KE' as const;
export const SUPPORTED_LOCALES = ['en', 'sw'] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const LOCALE_CONFIG = {
  currencyCode: DEFAULT_CURRENCY_CODE,
  currencySymbol: DEFAULT_CURRENCY_SYMBOL,
  defaultLocale: DEFAULT_LOCALE,
  supportedLocales: SUPPORTED_LOCALES,
} as const;

export function getIntlLocale(lang?: string): string {
  return lang === 'sw' ? 'sw-KE' : DEFAULT_LOCALE;
}

export function formatNumber(value: number, lang?: string): string {
  const safe = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(getIntlLocale(lang)).format(safe);
  } catch {
    return safe.toLocaleString();
  }
}

export function formatCurrency(
  amount: number,
  lang?: string,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    const formatted = new Intl.NumberFormat(getIntlLocale(lang), {
      minimumFractionDigits: options?.minimumFractionDigits ?? 0,
      maximumFractionDigits: options?.maximumFractionDigits ?? 0,
    }).format(safe);
    return `${DEFAULT_CURRENCY_SYMBOL} ${formatted}`;
  } catch {
    return `${DEFAULT_CURRENCY_SYMBOL} ${safe.toLocaleString()}`;
  }
}

export function formatDate(value: string | number | Date, lang?: string): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(getIntlLocale(lang), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

export function formatDateTime(value: string | number | Date, lang?: string): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(getIntlLocale(lang), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}
