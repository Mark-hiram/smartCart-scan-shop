// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React from 'react';
import { Clock, Plus, Tag, Trash2 } from 'lucide-react';
import { RecentScanItem } from '../types';
import { useTranslation } from '../utils/i18n';

interface RecentScansProps {
  items: RecentScanItem[];
  onAddToCart: (barcode: string) => void;
  onPriceCheck: (barcode: string) => void;
  onClear?: () => void;
}

export const RecentScans: React.FC<RecentScansProps> = ({
  items,
  onAddToCart,
  onPriceCheck,
  onClear,
}) => {
  const { t } = useTranslation();

  if (!items || items.length === 0) {
    return null;
  }

  const visibleItems = items.slice(0, 5);

  return (
    <section
      aria-labelledby="recent-scans-heading"
      className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3
              id="recent-scans-heading"
              className="text-xs font-bold text-slate-900 dark:text-white truncate"
            >
              {t.recentScansTitle}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {t.recentScansSubtitle}
            </p>
          </div>
        </div>

        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition shrink-0"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>{t.recentScansClear}</span>
          </button>
        )}
      </div>

      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {visibleItems.map((item) => (
          <li
            key={item.barcode}
            className="py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                {item.name}
              </p>
              <p className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                KES {item.price.toLocaleString()}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onPriceCheck(item.barcode)}
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 transition"
                title={t.navPriceCheck}
              >
                <Tag className="w-3 h-3" aria-hidden="true" />
                <span>{t.navPriceCheck}</span>
              </button>
              <button
                type="button"
                onClick={() => onAddToCart(item.barcode)}
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 transition active:scale-95"
                title={t.reAddBtn}
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                <span>{t.reAddBtn}</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
