// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useState } from 'react';
import {
  X,
  Clock,
  Phone,
  MapPin,
  ExternalLink,
  Calendar,
  Info,
  Store,
  CheckCircle2,
} from 'lucide-react';
import { Branch } from '../types';
import { useTranslation } from '../utils/i18n';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import {
  WEEKDAY_ORDER,
  getEastAfricaOpenStatus,
  buildBranchMapHref,
  buildBranchTelHref,
} from '../utils/storeHours';

interface StoreInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialBranch: Branch | null;
  supermarketName?: string;
  branchesSameSupermarket?: Branch[];
  authHeaders?: Record<string, string>;
  onSelectBranch?: (branch: Branch) => void;
}

export const StoreInfoModal: React.FC<StoreInfoModalProps> = ({
  isOpen,
  onClose,
  initialBranch,
  supermarketName,
  branchesSameSupermarket = [],
  authHeaders,
  onSelectBranch,
}) => {
  const { t, language } = useTranslation();
  useBodyScrollLock(isOpen);

  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [liveSupermarketName, setLiveSupermarketName] = useState<string>(supermarketName || '');
  const [liveBranches, setLiveBranches] = useState<Branch[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isOpen || !initialBranch) return;
    setSelectedBranchId(initialBranch.id);
    setLiveSupermarketName(supermarketName || '');
    const sameSm = branchesSameSupermarket.filter(
      (b) => b.supermarketId === initialBranch.supermarketId
    );
    setLiveBranches(
      sameSm.some((b) => b.id === initialBranch.id) ? sameSm : [initialBranch, ...sameSm]
    );

    let cancelled = false;
    setIsLoading(true);
    fetch(`/api/branches/${encodeURIComponent(initialBranch.id)}/info`, {
      headers: authHeaders || undefined,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (data.supermarket?.name) {
          setLiveSupermarketName(String(data.supermarket.name));
        }
        if (Array.isArray(data.supermarketBranches)) {
          const strictSameSm = (data.supermarketBranches as Branch[]).filter(
            (b) => b.supermarketId === initialBranch.supermarketId
          );
          if (strictSameSm.length > 0) {
            setLiveBranches(strictSameSm);
          }
        } else if (data.branch) {
          setLiveBranches([data.branch as Branch]);
        }
      })
      .catch(() => {
        // Keep cached offline branch info cleanly
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialBranch?.id]);

  if (!isOpen || !initialBranch) return null;

  const activeBranch =
    liveBranches.find((b) => b.id === selectedBranchId) ||
    liveBranches[0] ||
    initialBranch;

  const eatStatus = getEastAfricaOpenStatus(activeBranch);
  const telHref = buildBranchTelHref(activeBranch.phone);
  const mapHref = buildBranchMapHref(activeBranch);
  const localizedNotice =
    language === 'sw'
      ? (activeBranch.noticeSw || activeBranch.noticeEn || '').trim()
      : (activeBranch.noticeEn || activeBranch.noticeSw || '').trim();

  const serviceLabel = (raw: string): string => {
    switch (raw) {
      case 'parking':
        return t.serviceParking;
      case 'bakery':
        return t.serviceBakery;
      case 'pharmacy':
        return t.servicePharmacy;
      case 'butchery':
        return t.serviceButchery;
      case 'fresh_produce':
        return t.serviceFreshProduce;
      case 'deli':
        return t.serviceDeli;
      case 'atm':
        return t.serviceAtm;
      case 'wheelchair_access':
        return t.serviceWheelchairAccess;
      default:
        return raw;
    }
  };

  const weekdayLabel = (day: (typeof WEEKDAY_ORDER)[number]): string => {
    switch (day) {
      case 'mon':
        return t.weekdayMon;
      case 'tue':
        return t.weekdayTue;
      case 'wed':
        return t.weekdayWed;
      case 'thu':
        return t.weekdayThu;
      case 'fri':
        return t.weekdayFri;
      case 'sat':
        return t.weekdaySat;
      case 'sun':
        return t.weekdaySun;
    }
  };

  const statusText =
    eatStatus.reason === 'open'
      ? t.storeOpenNow
      : eatStatus.reason === 'closed_holiday'
      ? t.storeClosedHoliday
      : eatStatus.reason === 'no_hours'
      ? t.storeHoursUnavailable
      : t.storeClosedNow;

  const todayHoursText =
    eatStatus.reason === 'closed_holiday'
      ? eatStatus.holidayToday?.label
        ? `${t.storeClosedAllDay} — ${eatStatus.holidayToday.label}`
        : t.storeClosedAllDay
      : eatStatus.todayEntry
      ? eatStatus.todayEntry.closed
        ? t.storeClosedAllDay
        : `${eatStatus.todayEntry.open} – ${eatStatus.todayEntry.close} EAT`
      : t.storeHoursUnavailable;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs sm:p-4 animate-in fade-in motion-reduce:animate-none">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.storeInfoTitle}
        className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92dvh] flex flex-col overflow-hidden"
      >
        <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <Store className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{liveSupermarketName || activeBranch.code}</span>
            </div>
            <h3 className="text-lg font-black text-slate-900 dark:text-white leading-tight mt-0.5 truncate">
              {activeBranch.name}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t.storeInfoSubtitle} · {eatStatus.eatTimeLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="min-w-[44px] min-h-[44px] p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4">
          {/* Other branches of the SAME supermarket chain only */}
          {liveBranches.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.storeOtherBranchesTitle}
              </p>
              <div className="flex flex-wrap gap-2">
                {liveBranches.map((br) => {
                  const selected = br.id === activeBranch.id;
                  return (
                    <button
                      key={br.id}
                      type="button"
                      onClick={() => setSelectedBranchId(br.id)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition ${
                        selected
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      {br.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Open Now + Today's Hours Hero */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${
                  eatStatus.isOpen
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : eatStatus.reason === 'no_hours'
                    ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{statusText}</span>
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                {t.storeTodayHours}:{' '}
                <strong className="font-mono text-slate-900 dark:text-white tabular-nums">
                  {todayHoursText}
                </strong>
              </p>
            </div>
            {isLoading && (
              <span className="text-[11px] text-slate-400 shrink-0">...</span>
            )}
          </div>

          {/* Short Branch Notice (Plain Text Only) */}
          {localizedNotice && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  {t.storeNoticeTitle}
                </p>
                <p className="text-xs text-amber-950 dark:text-amber-100 mt-0.5 break-words">
                  {localizedNotice}
                </p>
              </div>
            </div>
          )}

          {/* Address, Call Button & Open in Map */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
              <MapPin className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 dark:text-white break-words">
                  {[activeBranch.streetAddress || activeBranch.address, activeBranch.city]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                {activeBranch.phone && (
                  <p className="font-mono text-slate-500 mt-0.5">{activeBranch.phone}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {telHref && (
                <a
                  href={telHref}
                  aria-label={`${t.storeCallBranchBtn}: ${activeBranch.phone}`}
                  className="min-h-[44px] flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition"
                >
                  <Phone className="w-4 h-4 shrink-0" />
                  <span>{t.storeCallBranchBtn}</span>
                </a>
              )}
              {mapHref && (
                <a
                  href={mapHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${t.storeOpenMapBtn}: ${activeBranch.name}`}
                  className="min-h-[44px] flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold flex items-center justify-center gap-2 transition"
                >
                  <ExternalLink className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{t.storeOpenMapBtn}</span>
                </a>
              )}
            </div>

            {onSelectBranch && activeBranch.id !== initialBranch.id && (
              <button
                type="button"
                onClick={() => {
                  onSelectBranch(activeBranch);
                  onClose();
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {t.selectBranch}: {activeBranch.name}
                </span>
              </button>
            )}
          </div>

          {/* Weekly Hours Schedule */}
          {eatStatus.hasSchedule && (
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-600" />
                <span>{t.storeWeeklyHours}</span>
              </h4>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {WEEKDAY_ORDER.map((day) => {
                  const entry = activeBranch.openingHours?.[day];
                  const isToday = eatStatus.todayWeekday === day;
                  return (
                    <div
                      key={day}
                      className={`py-2 px-2 rounded-lg flex items-center justify-between ${
                        isToday ? 'bg-emerald-50 dark:bg-emerald-950/35 font-bold' : ''
                      }`}
                    >
                      <span className="text-slate-700 dark:text-slate-200">
                        {weekdayLabel(day)}
                      </span>
                      <span className="font-mono text-slate-900 dark:text-white tabular-nums">
                        {!entry
                          ? t.storeHoursUnavailable
                          : entry.closed
                          ? t.storeClosedAllDay
                          : `${entry.open} – ${entry.close}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Services Offered */}
          {Array.isArray(activeBranch.services) && activeBranch.services.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                {t.storeServicesTitle}
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {activeBranch.services.map((svc) => (
                  <span
                    key={svc}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {serviceLabel(svc)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Holiday Closures */}
          {Array.isArray(activeBranch.holidayClosures) && activeBranch.holidayClosures.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                <span>{t.storeHolidaysTitle}</span>
              </h4>
              <div className="space-y-1.5">
                {activeBranch.holidayClosures
                  .slice()
                  .sort((a, b) => a.date.localeCompare(b.date))
                  .map((h) => (
                    <div
                      key={h.date}
                      className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs flex items-center justify-between gap-2"
                    >
                      <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                        {h.date}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 truncate">
                        {h.label || t.storeClosedAllDay}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
