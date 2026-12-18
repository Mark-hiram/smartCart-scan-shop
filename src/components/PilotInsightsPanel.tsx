// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, Download, RefreshCw } from 'lucide-react';

interface PilotMetrics {
  scanAttempts: number;
  scanSuccesses: number;
  manualEntries: number;
  scanMisses: number;
  cartsStarted: number;
  cartsCompleted: number;
  scanSuccessRatePercent: number;
  avgTimeToCompleteMs: number | null;
}

interface ScanMissRow {
  supermarketId: string;
  barcode: string;
  count: number;
  lastSeen: string;
}

interface PilotInsightsPanelProps {
  token: string;
  scope: 'owner' | 'admin';
  branchId?: string;
}

export const PilotInsightsPanel: React.FC<PilotInsightsPanelProps> = ({ token, scope, branchId }) => {
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [metrics, setMetrics] = useState<PilotMetrics | null>(null);
  const [misses, setMisses] = useState<ScanMissRow[]>([]);
  const [loading, setLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (branchId) params.set('branchId', branchId);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      const qs = params.toString();

      const metricsUrl =
        scope === 'admin'
          ? `/api/admin/pilot-metrics${qs ? `?${qs}` : ''}`
          : `/api/owner/pilot-metrics${qs ? `?${qs}` : ''}`;

      const requests: Array<Promise<Response>> = [
        fetch(metricsUrl, { headers: { Authorization: `Bearer ${token}` } }),
      ];
      if (scope === 'owner') {
        requests.push(
          fetch('/api/owner/scan-misses?limit=50', { headers: { Authorization: `Bearer ${token}` } })
        );
      }

      const [metricsRes, missesRes] = await Promise.all(requests);
      if (metricsRes?.ok) {
        const body = await metricsRes.json();
        setMetrics(body.metrics || null);
      }
      if (missesRes?.ok) {
        const body = await missesRes.json();
        setMisses(Array.isArray(body.misses) ? body.misses : []);
      }
    } catch {
      // Non-fatal dashboard fetch failure
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [token, scope, branchId, startDate, endDate]);

  const handleExportScanMissesCsv = async () => {
    try {
      const res = await fetch('/api/reports/csv?reportType=scan_misses', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const csvText = await res.text();
      const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'scan_misses_report.csv';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      // Ignore export error
    }
  };

  const avgCheckoutSec =
    metrics && metrics.avgTimeToCompleteMs !== null
      ? Math.round(metrics.avgTimeToCompleteMs / 1000)
      : null;

  const cartCompletionRate =
    metrics && metrics.cartsStarted > 0
      ? Math.round((metrics.cartsCompleted / metrics.cartsStarted) * 1000) / 10
      : 0;

  return (
    <div className="space-y-4">
      <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-emerald-600" />
              <span>Pilot Performance Counters</span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Anonymous scanning &amp; checkout funnel counters (zero personal data stored).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="Pilot metrics start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              aria-label="Pilot metrics end date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <button
              type="button"
              onClick={() => void loadData()}
              className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <p className="text-[11px] text-slate-500">Scan Success</p>
            <p className="text-lg font-black text-emerald-600 tabular-nums mt-0.5">
              {metrics ? `${metrics.scanSuccessRatePercent}%` : '—'}
            </p>
            <p className="text-[10px] text-slate-400">
              {metrics ? `${metrics.scanSuccesses} / ${metrics.scanAttempts + metrics.manualEntries}` : ''}
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <p className="text-[11px] text-slate-500">Manual Fallback</p>
            <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
              {metrics ? metrics.manualEntries : '—'}
            </p>
            <p className="text-[10px] text-slate-400">typed barcodes</p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <p className="text-[11px] text-slate-500">Unknown Scans</p>
            <p className="text-lg font-black text-amber-600 tabular-nums mt-0.5">
              {metrics ? metrics.scanMisses : '—'}
            </p>
            <p className="text-[10px] text-slate-400">not in catalogue</p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <p className="text-[11px] text-slate-500">Carts Started</p>
            <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
              {metrics ? metrics.cartsStarted : '—'}
            </p>
            <p className="text-[10px] text-slate-400">new baskets</p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <p className="text-[11px] text-slate-500">Completion Rate</p>
            <p className="text-lg font-black text-emerald-600 tabular-nums mt-0.5">
              {metrics ? `${cartCompletionRate}%` : '—'}
            </p>
            <p className="text-[10px] text-slate-400">
              {metrics ? `${metrics.cartsCompleted} completed` : ''}
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60">
            <p className="text-[11px] text-slate-500">Avg Time to Till</p>
            <p className="text-lg font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
              {avgCheckoutSec !== null ? `${avgCheckoutSec}s` : '—'}
            </p>
            <p className="text-[10px] text-slate-400">first scan to finish</p>
          </div>
        </div>
      </div>

      {scope === 'owner' && (
        <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <span>Unknown Barcodes (Scan Misses)</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Barcodes shoppers scanned that are missing from your store catalogue, sorted by frequency.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleExportScanMissesCsv()}
              className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1 hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          {misses.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">
              No unknown barcodes recorded yet for this store.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                    <th className="py-2 pr-4 font-semibold">Barcode</th>
                    <th className="py-2 px-4 font-semibold text-right">Miss Count</th>
                    <th className="py-2 pl-4 font-semibold text-right">Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {misses.map((row) => (
                    <tr
                      key={`${row.supermarketId}-${row.barcode}`}
                      className="border-b border-slate-100 dark:border-slate-800/60"
                    >
                      <td className="py-2 pr-4 font-mono font-semibold text-slate-800 dark:text-slate-100">
                        {row.barcode}
                      </td>
                      <td className="py-2 px-4 text-right font-bold tabular-nums text-amber-600">
                        {row.count}
                      </td>
                      <td className="py-2 pl-4 text-right text-slate-500 tabular-nums">
                        {new Date(row.lastSeen).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
