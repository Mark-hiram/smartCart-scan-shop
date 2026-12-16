// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import {
  Branch,
  BranchHolidayClosure,
  BranchOpeningHours,
  BranchOpeningHoursEntry,
  WeekdayKey,
} from '../types';

export const EAT_TIME_ZONE = 'Africa/Nairobi';

export const WEEKDAY_ORDER: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const BRANCH_SERVICE_PRESETS = [
  'parking',
  'bakery',
  'pharmacy',
  'butchery',
  'fresh_produce',
  'deli',
  'atm',
  'wheelchair_access',
] as const;

export function createDefaultOpeningHours(): BranchOpeningHours {
  return {
    mon: { open: '08:00', close: '21:00', closed: false },
    tue: { open: '08:00', close: '21:00', closed: false },
    wed: { open: '08:00', close: '21:00', closed: false },
    thu: { open: '08:00', close: '21:00', closed: false },
    fri: { open: '08:00', close: '21:00', closed: false },
    sat: { open: '08:00', close: '21:00', closed: false },
    sun: { open: '09:00', close: '20:00', closed: false },
  };
}

export function isValidTime24h(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function parseTimeToMinutes(value: string): number | null {
  if (!isValidTime24h(value)) return null;
  const [hh, mm] = value.split(':').map((n) => parseInt(n, 10));
  return hh * 60 + mm;
}

export function getEastAfricaDateParts(date: Date = new Date()): {
  dateYmd: string;
  weekdayKey: WeekdayKey;
  minutesSinceMidnight: number;
  timeLabel: string;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: EAT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = fmt.formatToParts(date);
  const byType: Record<string, string> = {};
  for (const p of parts) {
    byType[p.type] = p.value;
  }

  const year = byType.year || '2026';
  const month = byType.month || '01';
  const day = byType.day || '01';
  const hourNum = Number(byType.hour === '24' ? '0' : byType.hour || '0');
  const minNum = Number(byType.minute || '0');

  const wkRaw = (byType.weekday || 'Mon').toLowerCase().slice(0, 3);
  const wkMap: Record<string, WeekdayKey> = {
    mon: 'mon',
    tue: 'tue',
    wed: 'wed',
    thu: 'thu',
    fri: 'fri',
    sat: 'sat',
    sun: 'sun',
  };
  const weekdayKey: WeekdayKey = wkMap[wkRaw] || 'mon';

  const hhStr = String(hourNum).padStart(2, '0');
  const mmStr = String(minNum).padStart(2, '0');

  return {
    dateYmd: `${year}-${month}-${day}`,
    weekdayKey,
    minutesSinceMidnight: hourNum * 60 + minNum,
    timeLabel: `${hhStr}:${mmStr} EAT`,
  };
}

export type EatOpenReason =
  | 'open'
  | 'closed_hours'
  | 'closed_day'
  | 'closed_holiday'
  | 'no_hours';

export interface EatBranchOpenStatus {
  isOpen: boolean;
  hasSchedule: boolean;
  reason: EatOpenReason;
  todayWeekday: WeekdayKey;
  todayDateYmd: string;
  todayEntry: BranchOpeningHoursEntry | null;
  holidayToday: BranchHolidayClosure | null;
  eatTimeLabel: string;
}

export function getEastAfricaOpenStatus(
  branch: Pick<Branch, 'openingHours' | 'holidayClosures'>,
  now: Date = new Date()
): EatBranchOpenStatus {
  const { dateYmd, weekdayKey, minutesSinceMidnight, timeLabel } = getEastAfricaDateParts(now);

  const holidays = Array.isArray(branch.holidayClosures) ? branch.holidayClosures : [];
  const holidayToday = holidays.find((h) => h && h.date === dateYmd) || null;
  const hoursMap = branch.openingHours || {};
  const todayEntry = hoursMap[weekdayKey] || null;
  const hasSchedule = WEEKDAY_ORDER.some((day) => {
    const entry = hoursMap[day];
    return Boolean(entry && (entry.closed || (isValidTime24h(entry.open) && isValidTime24h(entry.close))));
  });

  if (holidayToday) {
    return {
      isOpen: false,
      hasSchedule,
      reason: 'closed_holiday',
      todayWeekday: weekdayKey,
      todayDateYmd: dateYmd,
      todayEntry,
      holidayToday,
      eatTimeLabel: timeLabel,
    };
  }

  if (!hasSchedule || !todayEntry) {
    return {
      isOpen: false,
      hasSchedule,
      reason: 'no_hours',
      todayWeekday: weekdayKey,
      todayDateYmd: dateYmd,
      todayEntry: null,
      holidayToday: null,
      eatTimeLabel: timeLabel,
    };
  }

  if (todayEntry.closed) {
    return {
      isOpen: false,
      hasSchedule: true,
      reason: 'closed_day',
      todayWeekday: weekdayKey,
      todayDateYmd: dateYmd,
      todayEntry,
      holidayToday: null,
      eatTimeLabel: timeLabel,
    };
  }

  const openMin = parseTimeToMinutes(todayEntry.open);
  const closeMin = parseTimeToMinutes(todayEntry.close);
  if (openMin === null || closeMin === null) {
    return {
      isOpen: false,
      hasSchedule,
      reason: 'no_hours',
      todayWeekday: weekdayKey,
      todayDateYmd: dateYmd,
      todayEntry,
      holidayToday: null,
      eatTimeLabel: timeLabel,
    };
  }

  // Handle standard same-day hours as well as late-night closing after midnight (e.g. 08:00 - 01:00)
  const isOpenNow =
    closeMin > openMin
      ? minutesSinceMidnight >= openMin && minutesSinceMidnight < closeMin
      : closeMin < openMin
      ? minutesSinceMidnight >= openMin || minutesSinceMidnight < closeMin
      : false;

  return {
    isOpen: isOpenNow,
    hasSchedule: true,
    reason: isOpenNow ? 'open' : 'closed_hours',
    todayWeekday: weekdayKey,
    todayDateYmd: dateYmd,
    todayEntry,
    holidayToday: null,
    eatTimeLabel: timeLabel,
  };
}

export function buildBranchMapHref(
  branch: Pick<Branch, 'latitude' | 'longitude' | 'name' | 'address' | 'streetAddress' | 'city'>
): string | null {
  if (
    typeof branch.latitude === 'number' &&
    Number.isFinite(branch.latitude) &&
    typeof branch.longitude === 'number' &&
    Number.isFinite(branch.longitude)
  ) {
    return `https://www.openstreetmap.org/?mlat=${encodeURIComponent(
      branch.latitude.toFixed(6)
    )}&mlon=${encodeURIComponent(branch.longitude.toFixed(6))}#map=16/${encodeURIComponent(
      branch.latitude.toFixed(6)
    )}/${encodeURIComponent(branch.longitude.toFixed(6))}`;
  }
  const query = [branch.name, branch.streetAddress || branch.address, branch.city]
    .filter(Boolean)
    .join(', ')
    .trim();
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildBranchTelHref(phone?: string | null): string | null {
  if (!phone) return null;
  const cleaned = String(phone).replace(/[^+\d]/g, '');
  if (cleaned.length < 7) return null;
  return `tel:${cleaned}`;
}
