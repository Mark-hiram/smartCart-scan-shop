// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Download, RefreshCw, BarChart3 } from 'lucide-react';
import { AnalyticsRange, OwnerAnalyticsPayload } from '../types';
import { useTranslation } from '../utils/i18n';
import { useInViewOnce, usePrefersReducedMotion } from '../hooks/useAnalyticsMotion';
import {
  AnimatedKpiCard,
  ChartCard,
  COLORS,
  TOOLTIP_STYLE,
  TOOLTIP_ITEM_STYLE,
  TOOLTIP_LABEL_STYLE,
} from './AdminAnalyticsSection';

interface OwnerAnalyticsSectionProps {
  token: string | null;
}

export const OwnerAnalyticsSection: React.FC<OwnerAnalyticsSectionProps> = ({ token }) => {
  const { t } = useTranslation();
  const reducedMotion = usePrefersReducedMotion();

  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [branchId, setBranchId] = useState<string>('');
  const [analytics, setAnalytics] = useState<OwnerAnalyticsPayload | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExportingCsv, setIsExportingCsv] = useState<boolean>(false);
  const [activityChartMode, setActivityChartMode] = useState<'area' | 'line'>('area');

  const buildQueryString = (r: AnalyticsRange, brId: string) => {
    const params = new URLSearchParams();
    params.set('range', r);
    if (brId) params.set('branchId', brId);
    return params.toString();
  };

  const fetchOwnerAnalytics = async (
    targetRange: AnalyticsRange,
    targetBrId: string,
    isManualRefresh = false
  ) => {
    if (!token) return;
    if (isManualRefresh) setIsRefreshing(true);
    else if (!analytics) setIsLoading(true);
    setErrorMsg(null);

    try {
      const qs = buildQueryString(targetRange, targetBrId);
      const res = await fetch(`/api/owner/analytics?${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || 'Could not load store analytics.');
      } else {
        setAnalytics(data);
      }
    } catch {
      setErrorMsg('Network error loading store analytics.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    void fetchOwnerAnalytics(range, branchId);
  }, [token, range, branchId]);

  const handleExportCsv = async () => {
    if (!token || isExportingCsv) return;
    setIsExportingCsv(true);
    try {
      const qs = buildQueryString(range, branchId);
      const res = await fetch(`/api/owner/analytics/csv?${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smartcart_owner_analytics_${range}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      // Quietly ignore aborted downloads
    } finally {
      setIsExportingCsv(false);
    }
  };

  const heatmapRef = useRef<HTMLDivElement>(null);
  const heatmapInView = useInViewOnce(heatmapRef, reducedMotion);

  const heatmapMax = useMemo(() => {
    if (!analytics) return 0;
    let max = 0;
    for (const row of analytics.activityHeatmap) {
      for (const cell of row.hours) {
        if (cell.count > max) max = cell.count;
      }
    }
    return max;
  }, [analytics]);

  const rangeOptions: Array<{ id: AnalyticsRange; label: string }> = [
    { id: 'today', label: t.analyticsRangeToday },
    { id: '7d', label: t.analyticsRange7d },
    { id: '30d', label: t.analyticsRange30d },
    { id: '90d', label: t.analyticsRange90d },
    { id: 'year', label: t.analyticsRangeYear },
  ];

  if (isLoading && !analytics) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 animate-pulse motion-reduce:animate-none"
            />
          ))}
        </div>
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
          {t.analyticsLoading}
        </div>
      </div>
    );
  }

  if (errorMsg && !analytics) {
    return (
      <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-center space-y-2">
        <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">{errorMsg}</p>
        <button
          type="button"
          onClick={() => void fetchOwnerAnalytics(range, branchId, true)}
          className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!analytics) return null;

  const hasActivityData = analytics.activityOverTime.some(
    (p) => p.cartsStarted > 0 || p.cartsFinished > 0 || p.itemsScanned > 0
  );
  const hasCartCompletion = analytics.cartCompletionSeries.some((s) => s.count > 0);
  const hasBranchComparison = analytics.branchComparison.some(
    (b) => b.cartsStarted > 0 || b.cartsFinished > 0 || b.itemsScanned > 0
  );
  const hasTopProducts = analytics.mostScannedProducts.length > 0;
  const hasScanEvents =
    analytics.scanOutcomes.successes > 0 || analytics.scanOutcomes.failures > 0;
  const hasLoyaltySeries = analytics.loyaltyOverTime.some(
    (pt) => pt.issued > 0 || pt.redeemed > 0
  );

  const getHeatmapCellColor = (count: number) => {
    if (count === 0 || heatmapMax === 0) {
      return 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500';
    }
    const ratio = count / heatmapMax;
    if (ratio >= 0.75) return 'bg-emerald-600 text-white font-bold';
    if (ratio >= 0.45) return 'bg-emerald-500 text-white font-semibold';
    if (ratio >= 0.2) return 'bg-emerald-300 dark:bg-emerald-700 text-emerald-950 dark:text-white';
    return 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200';
  };

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {t.ownerAnalyticsTitle} — {analytics.meta.supermarketName}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
            {t.ownerAnalyticsSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="sr-only" htmlFor="owner-analytics-range">
            Date range
          </label>
          <select
            id="owner-analytics-range"
            value={range}
            onChange={(e) => setRange(e.target.value as AnalyticsRange)}
            className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
          >
            {rangeOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="owner-analytics-branch">
            Branch filter
          </label>
          <select
            id="owner-analytics-branch"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white max-w-[200px]"
          >
            <option value="">{t.analyticsAllBranches}</option>
            {analytics.filterOptions.branches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void fetchOwnerAnalytics(range, branchId, true)}
            disabled={isRefreshing}
            title="Refresh"
            aria-label="Refresh analytics"
            className="h-9 w-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 flex items-center justify-center transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={isExportingCsv}
            className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 transition disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isExportingCsv ? 'Exporting...' : t.analyticsExportCsv}</span>
          </button>
        </div>
      </div>

      {/* Top KPI Cards Row (Animated Count-Up + Sparklines) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <AnimatedKpiCard
          title={t.analyticsKpiCartsStarted}
          metric={analytics.kpis.cartsStarted}
          color={COLORS.cartsStarted}
          subtext={`Finished: ${analytics.kpis.cartsFinished.value.toLocaleString()}`}
          vsPrevLabel={t.analyticsVsPrev}
          reducedMotion={reducedMotion}
        />
        <AnimatedKpiCard
          title="Carts Finished"
          metric={analytics.kpis.cartsFinished}
          color={COLORS.cartsFinished}
          vsPrevLabel={t.analyticsVsPrev}
          reducedMotion={reducedMotion}
        />
        <AnimatedKpiCard
          title={t.analyticsKpiItemsScanned}
          metric={analytics.kpis.itemsScanned}
          color={COLORS.products}
          vsPrevLabel={t.analyticsVsPrev}
          reducedMotion={reducedMotion}
        />
        <AnimatedKpiCard
          title={t.analyticsKpiAvgCartValue}
          metric={analytics.kpis.averageCartValueKes}
          color={COLORS.avgCartValue}
          prefix="KES "
          subtext="Cart value (no app payments)"
          vsPrevLabel={t.analyticsVsPrev}
          reducedMotion={reducedMotion}
        />
        <AnimatedKpiCard
          title={t.analyticsKpiLoyaltyIssued}
          metric={analytics.kpis.loyaltyPointsIssued}
          color={COLORS.loyaltyIssued}
          unitSuffix="pts"
          subtext={`Redeemed: ${analytics.kpis.loyaltyPointsRedeemed.value.toLocaleString()} pts`}
          vsPrevLabel={t.analyticsVsPrev}
          reducedMotion={reducedMotion}
        />
        <AnimatedKpiCard
          title="Scan Success Rate"
          metric={analytics.kpis.scanSuccessRatePct}
          color={COLORS.scanSuccess}
          unitSuffix="%"
          subtext={`${analytics.scanOutcomes.successes} ok · ${analytics.scanOutcomes.failures} failed`}
          vsPrevLabel={t.analyticsVsPrev}
          reducedMotion={reducedMotion}
        />
      </div>

      {/* Activity Over Time & Cart Completion Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ChartCard
          title="Carts Started, Finished & Items Scanned"
          subtitle="Aggregated store cart and scan volume over selected period"
          heightClass="h-72"
          className="lg:col-span-2"
          isEmpty={!hasActivityData}
          emptyLabel={t.analyticsNoDataYet}
          reducedMotion={reducedMotion}
          headerRight={
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]">
              <button
                type="button"
                onClick={() => setActivityChartMode('area')}
                className={`px-2 py-1 rounded-md font-semibold transition ${
                  activityChartMode === 'area'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Area
              </button>
              <button
                type="button"
                onClick={() => setActivityChartMode('line')}
                className={`px-2 py-1 rounded-md font-semibold transition ${
                  activityChartMode === 'line'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Line
              </button>
            </div>
          }
        >
          {() => (
            <ResponsiveContainer width="100%" height="100%">
              {activityChartMode === 'area' ? (
                <AreaChart
                  data={analytics.activityOverTime}
                  margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={38} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="cartsStarted"
                    name="Carts Started (carts)"
                    stroke={COLORS.cartsStarted}
                    fill={COLORS.cartsStarted}
                    fillOpacity={0.14}
                    strokeWidth={2}
                    isAnimationActive={!reducedMotion}
                    animationDuration={650}
                  />
                  <Area
                    type="monotone"
                    dataKey="cartsFinished"
                    name="Carts Finished (carts)"
                    stroke={COLORS.cartsFinished}
                    fill={COLORS.cartsFinished}
                    fillOpacity={0.14}
                    strokeWidth={2}
                    isAnimationActive={!reducedMotion}
                    animationDuration={750}
                  />
                  <Area
                    type="monotone"
                    dataKey="itemsScanned"
                    name="Items Scanned (items)"
                    stroke={COLORS.products}
                    fill={COLORS.products}
                    fillOpacity={0.1}
                    strokeWidth={2}
                    isAnimationActive={!reducedMotion}
                    animationDuration={850}
                  />
                </AreaChart>
              ) : (
                <LineChart
                  data={analytics.activityOverTime}
                  margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={38} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="cartsStarted"
                    name="Carts Started (carts)"
                    stroke={COLORS.cartsStarted}
                    strokeWidth={2.2}
                    dot={false}
                    isAnimationActive={!reducedMotion}
                  />
                  <Line
                    type="monotone"
                    dataKey="cartsFinished"
                    name="Carts Finished (carts)"
                    stroke={COLORS.cartsFinished}
                    strokeWidth={2.2}
                    dot={false}
                    isAnimationActive={!reducedMotion}
                  />
                  <Line
                    type="monotone"
                    dataKey="itemsScanned"
                    name="Items Scanned (items)"
                    stroke={COLORS.products}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={!reducedMotion}
                  />
                </LineChart>
              )}
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard
          title="Carts Started vs Finished"
          subtitle="Completion split across your branches (unit: carts)"
          heightClass="h-72"
          isEmpty={!hasCartCompletion}
          emptyLabel={t.analyticsNoDataYet}
          reducedMotion={reducedMotion}
        >
          {() => (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={analytics.cartCompletionSeries}
                  dataKey="count"
                  nameKey="label"
                  innerRadius={56}
                  outerRadius={84}
                  paddingAngle={4}
                  isAnimationActive={!reducedMotion}
                  animationDuration={650}
                >
                  {analytics.cartCompletionSeries.map((entry) => (
                    <Cell
                      key={entry.key}
                      fill={entry.key === 'finished' ? COLORS.cartsFinished : COLORS.inProgress}
                    />
                  ))}
                </Pie>
                <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Average Cart Value (KES) & Branch Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard
          title="Average Cart Value (KES)"
          subtitle="Shopper cart value only — Smart Cart does not collect payments (Y-axis: KES)"
          heightClass="h-72"
          isEmpty={!hasActivityData}
          emptyLabel={t.analyticsNoDataYet}
          reducedMotion={reducedMotion}
        >
          {() => (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={analytics.activityOverTime}
                margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={48} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                  formatter={(val: any) => [`KES ${Number(val).toLocaleString()}`, 'Avg. Cart Value']}
                />
                <Area
                  type="monotone"
                  dataKey="avgCartValueKes"
                  name="Average Cart Value (KES)"
                  stroke={COLORS.avgCartValue}
                  fill={COLORS.avgCartValue}
                  fillOpacity={0.18}
                  strokeWidth={2.2}
                  isAnimationActive={!reducedMotion}
                  animationDuration={700}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard
          title="Branch Comparison"
          subtitle="Carts started, carts finished & items scanned per branch"
          heightClass="h-72"
          isEmpty={!hasBranchComparison}
          emptyLabel={t.analyticsNoDataYet}
          reducedMotion={reducedMotion}
        >
          {() => (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.branchComparison}
                layout="vertical"
                margin={{ top: 6, right: 20, left: 10, bottom: 6 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="branchName" width={120} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="cartsStarted"
                  name="Carts Started (carts)"
                  fill={COLORS.cartsStarted}
                  radius={[0, 4, 4, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={650}
                />
                <Bar
                  dataKey="cartsFinished"
                  name="Carts Finished (carts)"
                  fill={COLORS.cartsFinished}
                  radius={[0, 4, 4, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={750}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Heatmap: Busiest Hours by Weekday */}
      <section
        ref={heatmapRef}
        className={`p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 transition-opacity ${
          reducedMotion ? 'opacity-100' : heatmapInView ? 'opacity-100 duration-300' : 'opacity-0'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Busiest Hours by Weekday (Heatmap)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Cart starts by day of week and hour of day (unit: carts per hour slot)
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Less</span>
            <span className="w-3.5 h-3.5 rounded-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
            <span className="w-3.5 h-3.5 rounded-xs bg-emerald-100 dark:bg-emerald-900/70" />
            <span className="w-3.5 h-3.5 rounded-xs bg-emerald-300 dark:bg-emerald-700" />
            <span className="w-3.5 h-3.5 rounded-xs bg-emerald-500" />
            <span className="w-3.5 h-3.5 rounded-xs bg-emerald-600" />
            <span>More</span>
          </div>
        </div>

        {heatmapMax === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center px-4">
            <BarChart3 className="w-6 h-6 text-slate-400 dark:text-slate-500 mb-1.5" aria-hidden="true" />
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.analyticsNoDataYet}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div className="min-w-[640px] space-y-1.5">
              <div className="grid grid-cols-[54px_repeat(24,minmax(0,1fr))] gap-1 items-center">
                <div className="text-[10px] font-semibold text-slate-400">Day / Hr</div>
                {Array.from({ length: 24 }).map((_, h) => (
                  <div
                    key={h}
                    className="text-center text-[10px] font-mono text-slate-400 tabular-nums"
                  >
                    {h % 2 === 0 ? String(h).padStart(2, '0') : ''}
                  </div>
                ))}
              </div>

              {analytics.activityHeatmap.map((row) => (
                <div
                  key={row.dayIndex}
                  className="grid grid-cols-[54px_repeat(24,minmax(0,1fr))] gap-1 items-center"
                >
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {row.shortDay}
                  </div>
                  {row.hours.map((cell) => (
                    <div
                      key={cell.hour}
                      title={`${row.dayName} · ${String(cell.hour).padStart(2, '0')}:00 — ${cell.count} cart(s)`}
                      className={`h-6 rounded-sm flex items-center justify-center text-[10px] font-mono tabular-nums transition-colors ${getHeatmapCellColor(
                        cell.count
                      )}`}
                    >
                      {cell.count > 0 ? cell.count : ''}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Most Scanned Products & Scan Outcomes & Loyalty Points */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ChartCard
          title="Most Scanned Products"
          subtitle="Top scanned items by name (X-axis: units scanned)"
          heightClass="h-64"
          isEmpty={!hasTopProducts}
          emptyLabel={t.analyticsNoDataYet}
          reducedMotion={reducedMotion}
        >
          {() => (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.mostScannedProducts}
                layout="vertical"
                margin={{ top: 6, right: 20, left: 10, bottom: 6 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="productName" width={115} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={TOOLTIP_ITEM_STYLE}
                  labelStyle={TOOLTIP_LABEL_STYLE}
                  formatter={(val: any) => [`${Number(val).toLocaleString()} units`, 'Units Scanned']}
                />
                <Bar
                  dataKey="unitsScanned"
                  name="Units Scanned (items)"
                  fill={COLORS.products}
                  radius={[0, 4, 4, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={700}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard
          title="Scan Success vs Failures"
          subtitle={`${analytics.scanOutcomes.successes} succeeded · ${analytics.scanOutcomes.failures} failed`}
          heightClass="h-64"
          isEmpty={!hasScanEvents}
          emptyLabel={t.analyticsNoDataYet}
          reducedMotion={reducedMotion}
        >
          {() => (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.scanOutcomes.overTime} margin={{ top: 10, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={34} />
                <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="successes"
                  name="Valid Scans"
                  fill={COLORS.scanSuccess}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={650}
                />
                <Bar
                  dataKey="failures"
                  name="Failed Lookups"
                  fill={COLORS.scanFailure}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={750}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard
          title="Loyalty Points Issued vs Redeemed"
          subtitle={`Issued: ${analytics.kpis.loyaltyPointsIssued.value.toLocaleString()} · Redeemed: ${analytics.kpis.loyaltyPointsRedeemed.value.toLocaleString()} pts`}
          heightClass="h-64"
          isEmpty={!hasLoyaltySeries}
          emptyLabel={t.analyticsNoDataYet}
          reducedMotion={reducedMotion}
        >
          {() => (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.loyaltyOverTime} margin={{ top: 10, right: 12, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={40} />
                <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={TOOLTIP_ITEM_STYLE} labelStyle={TOOLTIP_LABEL_STYLE} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="issued"
                  name="Issued (pts)"
                  fill={COLORS.loyaltyIssued}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={650}
                />
                <Bar
                  dataKey="redeemed"
                  name="Redeemed (pts)"
                  fill={COLORS.loyaltyRedeemed}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={!reducedMotion}
                  animationDuration={750}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>
    </div>
  );
};
