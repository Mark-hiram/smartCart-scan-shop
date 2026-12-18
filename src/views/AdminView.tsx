// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { PortalBackgroundImage } from '../components/PortalBackgroundImage';
import { PilotInsightsPanel } from '../components/PilotInsightsPanel';
import {
  Supermarket,
  User,
  AuditLog,
  Announcement,
  SupportTicket,
  SupportCategory,
  LoyaltySettings,
  RewardItem,
  RewardRedemptionOrder,
  RedemptionStatus,
  BackupMetadata,
  SystemHealthReport,
  AdminSupermarketDetail,
  VerificationChecklist,
  Coupon,
} from '../types';
import {
  ShieldCheck,
  Building2,
  Users,
  BarChart2,
  Bell,
  MessageSquare,
  History,
  Lock,
  Plus,
  AlertCircle,
  CheckCircle,
  Search,
  Filter,
  Download,
  Calendar,
  Layers,
  TrendingUp,
  DollarSign,
  ShoppingCart,
  KeyRound,
  Copy,
  Check,
  Eye,
  EyeOff,
  Gift,
  Sliders,
  Trash2,
  Edit3,
  X,
  Activity,
  HardDrive,
  UploadCloud,
  Star,
  RefreshCw,
  AlertTriangle,
  MapPin,
  ExternalLink,
  FileText,
  Mail,
  Phone,
  AlertOctagon,
  Tag,
} from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { usePrefersReducedMotion } from '../hooks/useAnalyticsMotion';
import { AdminAnalyticsSection } from '../components/AdminAnalyticsSection';
import { buildOpenStreetMapUrl } from '../utils/supermarketValidation';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import type { AdminAnalyticsPayload, AnalyticsRange } from '../types';

function getDateRangeBounds(range: AnalyticsRange): { startDate: string; endDate: string } {
  const now = new Date();
  const endDate = now.toISOString();
  const DAY_MS = 24 * 60 * 60 * 1000;

  if (range === 'today') {
    const startToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      0,
      0,
      0,
      0
    );
    return { startDate: startToday.toISOString(), endDate };
  }

  if (range === 'year') {
    const startYear = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
    return { startDate: startYear.toISOString(), endDate };
  }

  const days = range === '7d' ? 7 : range === '90d' ? 90 : 30;
  return {
    startDate: new Date(now.getTime() - days * DAY_MS).toISOString(),
    endDate,
  };
}

export type AdminTab =
  | 'analytics'
  | 'metrics'
  | 'reports'
  | 'supermarkets'
  | 'users'
  | 'rewards'
  | 'loyalty_settings'
  | 'announcements'
  | 'support'
  | 'health'
  | 'backups'
  | 'audit';

interface AdminViewProps {
  requestedTabNonce?: { tab: AdminTab; nonce: number } | null;
}

export const AdminView: React.FC<AdminViewProps> = ({ requestedTabNonce }) => {
  const { token, user, reloadUser } = useAuth();
  const { t, language } = useTranslation();

  const reducedMotion = usePrefersReducedMotion();

  const [activeTab, setActiveTab] = useState<AdminTab>('analytics');

  useEffect(() => {
    if (requestedTabNonce) {
      setActiveTab(requestedTabNonce.tab);
    }
  }, [requestedTabNonce]);

  const [dateRange, setDateRange] = useState<AnalyticsRange>('30d');
  const [isRangeLoading, setIsRangeLoading] = useState(false);
  const [analyticsFilters, setAnalyticsFilters] = useState<{
    supermarketId: string;
    branchId: string;
  }>({ supermarketId: '', branchId: '' });
  const [isExportingAnalyticsCsv, setIsExportingAnalyticsCsv] = useState(false);
  const [analyticsCsvError, setAnalyticsCsvError] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<any>(null);
  const [overviewActivity, setOverviewActivity] = useState<AdminAnalyticsPayload['activityOverTime']>([]);
  const [overviewChartMode, setOverviewChartMode] = useState<'area' | 'line'>('area');
  const [reportsData, setReportsData] = useState<any>(null);
  const [supermarkets, setSupermarkets] = useState<Supermarket[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [adminCoupons, setAdminCoupons] = useState<Coupon[]>([]);
  const [adminCouponSummary, setAdminCouponSummary] = useState<{
    totalCoupons: number;
    activeCoupons: number;
    pausedCoupons: number;
    totalUses: number;
    totalSavingKes: number;
    totalBonusPointsGiven: number;
  } | null>(null);
  const [couponPauseReason, setCouponPauseReason] = useState<Record<string, string>>({});
  const [couponModBusyId, setCouponModBusyId] = useState<string | null>(null);
  const [couponModError, setCouponModError] = useState<string | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // Loyalty Rewards, Redemptions & Settings state
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [redemptionOrders, setRedemptionOrders] = useState<RewardRedemptionOrder[]>([]);
  const [loyaltyTotals, setLoyaltyTotals] = useState<{
    pointsIssued: number;
    pointsRedeemed: number;
    pointsOutstanding: number;
    pointsExpired: number;
    fulfilledCountThisMonth: number;
    fulfilledCostThisMonthKes: number;
  }>({
    pointsIssued: 0,
    pointsRedeemed: 0,
    pointsOutstanding: 0,
    pointsExpired: 0,
    fulfilledCountThisMonth: 0,
    fulfilledCostThisMonthKes: 0,
  });
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderSearchQuery, setOrderSearchQuery] = useState<string>('');
  const [loyaltyActionError, setLoyaltyActionError] = useState<string | null>(null);
  const [loyaltyActionSuccess, setLoyaltyActionSuccess] = useState<string | null>(null);

  // Reject/Cancel reason modal
  const [rejectModalOrder, setRejectModalOrder] = useState<RewardRedemptionOrder | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState<string>('');

  // Create / Edit Reward modal
  const [rewardEditor, setRewardEditor] = useState<{
    id?: string;
    name: string;
    nameSw: string;
    description: string;
    descriptionSw: string;
    imageUrl: string;
    pointsCost: number;
    unitCostKes: number;
    colorsText: string;
    sizesText: string;
    stockBySize: Record<string, number>;
    status: 'active' | 'hidden';
  } | null>(null);

  // Loyalty Settings form
  const [loyaltySettings, setLoyaltySettings] = useState<LoyaltySettings | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Search & filter
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | 'shopper' | 'shops'>('all');
  const [ticketStatusFilter, setTicketStatusFilter] = useState<string>('all');
  const [ticketCategoryFilter, setTicketCategoryFilter] = useState<string>('all');

  // System Health & Backups state
  const [healthReport, setHealthReport] = useState<SystemHealthReport | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [backupsList, setBackupsList] = useState<BackupMetadata[]>([]);
  const [backupConfig, setBackupConfig] = useState<{ keepCount: number; intervalHours: number }>({
    keepCount: 7,
    intervalHours: 24,
  });
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingDownloadFilename, setPendingDownloadFilename] = useState<string | null>(null);
  const [restoreJsonText, setRestoreJsonText] = useState<string>('');
  const [restoreFileName, setRestoreFileName] = useState<string>('');
  const [restorePassword, setRestorePassword] = useState<string>('');
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);

  // Modals / forms
  const [showAncModal, setShowAncModal] = useState(false);
  const [newAnc, setNewAnc] = useState({
    title: '',
    message: '',
    targetSmId: '',
    priority: 'normal' as any,
    expiryDate: '',
  });
  const [replyTicketId, setReplyTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [generatedResetPasswords, setGeneratedResetPasswords] = useState<
    Record<string, { tempPassword: string; expiresAt: number }>
  >({});
  const [copiedTicketPassId, setCopiedTicketPassId] = useState<string | null>(null);
  const [rejectingTicketId, setRejectingTicketId] = useState<string | null>(null);
  const [ticketRejectReason, setTicketRejectReason] = useState('');
  const [supportActionError, setSupportActionError] = useState<Record<string, string>>({});
  const [isSupportActionLoading, setIsSupportActionLoading] = useState<string | null>(null);

  // Admin reset password modal for shoppers & shops
  const [resetTarget, setResetTarget] = useState<{
    mode: 'user' | 'shop';
    id: string;
    name: string;
    subtitle: string;
    roleLabel: string;
  } | null>(null);
  const [resetCustomPassword, setResetCustomPassword] = useState('');
  const [resetShowPassword, setResetShowPassword] = useState(false);
  const [resetGeneratedPassword, setResetGeneratedPassword] = useState<string | null>(null);
  const [resetStatus, setResetStatus] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [copiedResetPass, setCopiedResetPass] = useState(false);

  // Admin account credentials modal state
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [acctEmail, setAcctEmail] = useState(user?.email || '');
  const [acctName, setAcctName] = useState(user?.name || '');
  const [acctCurrentPassword, setAcctCurrentPassword] = useState('');
  const [acctNewPassword, setAcctNewPassword] = useState('');
  const [acctConfirmPassword, setAcctConfirmPassword] = useState('');
  const [acctStatus, setAcctStatus] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [isUpdatingAcct, setIsUpdatingAcct] = useState(false);

  // Admin Supermarket Application Review Modal state
  const [smStatusFilter, setSmStatusFilter] = useState<'all' | 'pending' | 'needs_info' | 'active' | 'rejected' | 'suspended'>('all');
  const [smActionError, setSmActionError] = useState<string | null>(null);
  const [reviewDetail, setReviewDetail] = useState<AdminSupermarketDetail | null>(null);
  const [isLoadingReview, setIsLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null);
  const [reviewChecklist, setReviewChecklist] = useState<VerificationChecklist>({
    businessRegistrationSeen: false,
    kraPinSeen: false,
    permitSeen: false,
    phoneCalled: false,
    emailConfirmed: false,
    locationChecked: false,
  });
  const [reviewAdminNotes, setReviewAdminNotes] = useState('');
  const [reviewOverrideReason, setReviewOverrideReason] = useState('');
  const [reviewStatusNote, setReviewStatusNote] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);

  useBodyScrollLock(
    showAncModal ||
      showAccountModal ||
      Boolean(resetTarget) ||
      Boolean(rejectModalOrder) ||
      Boolean(rewardEditor) ||
      Boolean(reviewDetail)
  );

  const loadAdminData = async (targetRange: AnalyticsRange = dateRange) => {
    if (!token) return;
    try {
      const bounds = getDateRangeBounds(targetRange);
      const reportQs = new URLSearchParams({
        startDate: bounds.startDate,
        endDate: bounds.endDate,
      }).toString();

      const [mRes, sRes, uRes, aRes, tRes, lRes, rRes, rewRes, ordRes, setRes, anRes] = await Promise.all([
        fetch('/api/admin/metrics', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/supermarkets', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/admin/users', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/announcements', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/support', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/audit-logs', { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`/api/reports?${reportQs}`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/admin/rewards', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/admin/redemptions', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/admin/loyalty/settings', { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`/api/admin/analytics?range=${encodeURIComponent(targetRange)}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (mRes.ok) setMetrics(await mRes.json());
      if (sRes.ok) {
        const d = await sRes.json();
        if (Array.isArray(d)) setSupermarkets(d);
      }
      if (uRes.ok) {
        const d = await uRes.json();
        if (Array.isArray(d)) setUsers(d);
      }
      if (aRes.ok) {
        const d = await aRes.json();
        if (Array.isArray(d)) setAnnouncements(d);
      }
      if (tRes.ok) {
        const d = await tRes.json();
        if (Array.isArray(d)) setSupportTickets(d);
      }
      if (lRes.ok) {
        const d = await lRes.json();
        if (Array.isArray(d)) setAuditLogs(d);
      }
      if (rRes.ok) setReportsData(await rRes.json());
      if (rewRes.ok) {
        const d = await rewRes.json();
        if (Array.isArray(d)) setRewards(d);
      }
      if (ordRes.ok) {
        const d = await ordRes.json();
        if (Array.isArray(d?.orders)) setRedemptionOrders(d.orders);
        if (d?.totals) setLoyaltyTotals(d.totals);
      }
      if (setRes.ok) {
        setLoyaltySettings(await setRes.json());
      }
      if (anRes.ok) {
        const d = await anRes.json();
        if (Array.isArray(d?.activityOverTime)) setOverviewActivity(d.activityOverTime);
      }

      fetch('/api/admin/health', { headers: { Authorization: `Bearer ${token}` } })
        .then((hRes) => (hRes.ok ? hRes.json() : null))
        .then((hData) => {
          if (hData) setHealthReport(hData);
        })
        .catch(() => {});

      fetch('/api/admin/coupons', { headers: { Authorization: `Bearer ${token}` } })
        .then((cRes) => (cRes.ok ? cRes.json() : null))
        .then((cData) => {
          if (cData) {
            if (Array.isArray(cData.coupons)) setAdminCoupons(cData.coupons);
            if (cData.summary) setAdminCouponSummary(cData.summary);
          }
        })
        .catch(() => {});
    } catch (e) {
      console.error(e);
    }
  };

  const loadSystemHealth = async () => {
    if (!token) return;
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await fetch('/api/admin/health', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setHealthError(data?.error || 'Could not load system health.');
      } else {
        setHealthReport(data);
      }
    } catch {
      setHealthError('Network error loading system health.');
    } finally {
      setHealthLoading(false);
    }
  };

  const loadBackups = async () => {
    if (!token) return;
    setBackupsLoading(true);
    try {
      const res = await fetch('/api/admin/backups', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setBackupsList(Array.isArray(data?.backups) ? data.backups : []);
        if (typeof data?.keepCount === 'number' || typeof data?.intervalHours === 'number') {
          setBackupConfig({
            keepCount: data.keepCount ?? 7,
            intervalHours: data.intervalHours ?? 24,
          });
        }
      }
    } catch {
      // Ignore transient error
    } finally {
      setBackupsLoading(false);
    }
  };

  useEffect(() => {
    loadAdminData(dateRange);
  }, [token]);

  useEffect(() => {
    if (activeTab === 'health') {
      loadSystemHealth();
    } else if (activeTab === 'backups') {
      loadBackups();
    }
  }, [activeTab, token]);

  const handleAdminToggleCouponPause = async (coupon: Coupon) => {
    if (!token) return;
    setCouponModBusyId(coupon.id);
    setCouponModError(null);
    const nextStatus = coupon.status === 'active' ? 'paused' : 'active';
    try {
      const res = await fetch(`/api/admin/coupons/${coupon.id}/pause`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          status: nextStatus,
          reason: (couponPauseReason[coupon.id] || '').trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCouponModError(data?.error || 'Could not update coupon status.');
      } else {
        setCouponPauseReason((prev) => ({ ...prev, [coupon.id]: '' }));
        await loadAdminData(dateRange);
      }
    } catch {
      setCouponModError('Network error updating coupon status.');
    } finally {
      setCouponModBusyId(null);
    }
  };

  const handleDateRangeChange = async (nextRange: AnalyticsRange) => {
    setDateRange(nextRange);
    if (!token) return;
    setIsRangeLoading(true);
    try {
      const bounds = getDateRangeBounds(nextRange);
      const reportQs = new URLSearchParams({
        startDate: bounds.startDate,
        endDate: bounds.endDate,
      }).toString();

      const requests: Array<Promise<Response>> = [
        fetch(`/api/reports?${reportQs}`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ];

      // When Analytics tab is active, AdminAnalyticsSection performs the /api/admin/analytics fetch
      // and propagates activityOverTime back via onAnalyticsLoaded to avoid duplicate requests.
      if (activeTab !== 'analytics') {
        requests.push(
          fetch(`/api/admin/analytics?range=${encodeURIComponent(nextRange)}`, {
            headers: { Authorization: `Bearer ${token}` },
          })
        );
      }

      const [rRes, anRes] = await Promise.all(requests);
      if (rRes?.ok) {
        setReportsData(await rRes.json());
      }
      if (anRes?.ok) {
        const d = await anRes.json();
        if (Array.isArray(d?.activityOverTime)) {
          setOverviewActivity(d.activityOverTime);
        }
      }
    } catch (e) {
      console.error('Failed to fetch date-scoped analytics:', e);
    } finally {
      setIsRangeLoading(false);
    }
  };

  const selectedRangeLabel =
    dateRange === 'today'
      ? t.analyticsRangeToday
      : dateRange === '7d'
      ? t.analyticsRange7d
      : dateRange === '90d'
      ? t.analyticsRange90d
      : dateRange === 'year'
      ? t.analyticsRangeYear
      : t.analyticsRange30d;

  const openSupermarketReview = async (smId: string) => {
    if (!token) return;
    setIsLoadingReview(true);
    setReviewError(null);
    setReviewSuccess(null);
    setReviewOverrideReason('');
    setReviewStatusNote('');
    try {
      const res = await fetch(`/api/admin/supermarkets/${smId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setSmActionError(data.error || 'Could not load supermarket application details.');
      } else {
        setReviewDetail(data);
        setReviewChecklist(
          data.verificationChecklist || {
            businessRegistrationSeen: false,
            kraPinSeen: false,
            permitSeen: false,
            phoneCalled: false,
            emailConfirmed: false,
            locationChecked: false,
          }
        );
        setReviewAdminNotes(data.adminNotes || '');
        setReviewOverrideReason(data.overrideReason || '');
      }
    } catch {
      setSmActionError('Network error loading application details.');
    } finally {
      setIsLoadingReview(false);
    }
  };

  const handleSaveChecklist = async () => {
    if (!reviewDetail || !token) return;
    setReviewError(null);
    setReviewSuccess(null);
    setIsSubmittingReview(true);
    try {
      const res = await fetch(`/api/admin/supermarkets/${reviewDetail.id}/checklist`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ checklist: reviewChecklist, adminNotes: reviewAdminNotes }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReviewError(data.error || 'Could not save verification checklist.');
      } else {
        setReviewDetail(data);
        setReviewSuccess('Verification checklist and notes saved.');
        loadAdminData();
      }
    } catch {
      setReviewError('Network error saving checklist.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleVerifyContact = async (payload: {
    emailVerified?: boolean;
    phoneVerificationStatus?: 'verified' | 'not_verified';
  }) => {
    if (!reviewDetail || !token) return;
    setReviewError(null);
    setReviewSuccess(null);
    setIsSubmittingReview(true);
    try {
      const res = await fetch(`/api/admin/supermarkets/${reviewDetail.id}/verify-contact`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setReviewError(data.error || 'Could not update contact verification.');
      } else {
        setReviewDetail(data);
        if (data.verificationChecklist) setReviewChecklist(data.verificationChecklist);
        setReviewSuccess('Contact verification status updated.');
        loadAdminData();
      }
    } catch {
      setReviewError('Network error updating contact verification.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const handleDownloadApplicationDoc = async (docId: string, originalName: string) => {
    if (!reviewDetail || !token) return;
    setDownloadingDocId(docId);
    setReviewError(null);
    try {
      const res = await fetch(`/api/admin/supermarkets/${reviewDetail.id}/documents/${docId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        setReviewError(err?.error || 'Could not download document.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = originalName || `document_${docId}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setReviewError('Network error downloading document.');
    } finally {
      setDownloadingDocId(null);
    }
  };

  const handleReviewDecision = async (
    nextStatus: 'active' | 'needs_info' | 'rejected' | 'suspended'
  ) => {
    if (!reviewDetail || !token) return;
    setReviewError(null);
    setReviewSuccess(null);
    setIsSubmittingReview(true);
    try {
      // Save latest checklist & notes first if approving
      if (nextStatus === 'active') {
        const chkRes = await fetch(`/api/admin/supermarkets/${reviewDetail.id}/checklist`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ checklist: reviewChecklist, adminNotes: reviewAdminNotes }),
        });
        if (!chkRes.ok) {
          const chkErr = await chkRes.json().catch(() => null);
          setReviewError(chkErr?.error || 'Could not save checklist before approval.');
          setIsSubmittingReview(false);
          return;
        }
      }

      const payload: Record<string, unknown> = { status: nextStatus, language };
      if (nextStatus === 'active' && reviewOverrideReason.trim()) {
        payload.overrideReason = reviewOverrideReason.trim();
      }
      if (nextStatus === 'needs_info') {
        if (reviewStatusNote.trim().length < 3) {
          setReviewError('Enter a clear message telling the applicant what additional information is needed.');
          setIsSubmittingReview(false);
          return;
        }
        payload.needsInfoMessage = reviewStatusNote.trim();
      }
      if (nextStatus === 'rejected') {
        if (reviewStatusNote.trim().length < 3) {
          setReviewError('Enter a rejection reason to send to the applicant.');
          setIsSubmittingReview(false);
          return;
        }
        payload.rejectionReason = reviewStatusNote.trim();
      }

      const res = await fetch(`/api/admin/supermarkets/${reviewDetail.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setReviewError(data.error || 'Could not update application status.');
      } else {
        setReviewDetail(data);
        setReviewSuccess(`Application updated to "${nextStatus}".`);
        loadAdminData();
      }
    } catch {
      setReviewError('Network error updating supermarket status.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  // Supermarket toggle/set status (approve / reject / suspend)
  const handleToggleSupermarketStatus = async (
    sm: Supermarket,
    explicitStatus?: 'active' | 'suspended' | 'rejected'
  ) => {
    const nextStatus = explicitStatus || (sm.status === 'active' ? 'suspended' : 'active');
    setSmActionError(null);
    try {
      const res = await fetch(`/api/admin/supermarkets/${sm.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: nextStatus, language }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        loadAdminData();
      } else if (res.status === 400 && (sm.status === 'pending' || sm.status === 'needs_info')) {
        await openSupermarketReview(sm.id);
      } else {
        setSmActionError(data?.error || 'Could not update supermarket status.');
      }
    } catch {
      setSmActionError('Network error updating supermarket status.');
    }
  };

  // User toggle status (activate / suspend)
  const handleToggleUserStatus = async (u: User) => {
    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await fetch(`/api/admin/users/${u.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) loadAdminData();
    } catch (e) {}
  };

  // Open Admin Reset Password Modal for a shopper or shop user/chain
  const openResetPasswordModal = (target: {
    mode: 'user' | 'shop';
    id: string;
    name: string;
    subtitle: string;
    roleLabel: string;
  }) => {
    setResetTarget(target);
    setResetCustomPassword('');
    setResetShowPassword(false);
    setResetGeneratedPassword(null);
    setResetStatus(null);
    setCopiedResetPass(false);
  };

  const handleSubmitAdminResetPassword = async (autoGenerate: boolean) => {
    if (!resetTarget || !token) return;
    setResetStatus(null);
    setResetGeneratedPassword(null);

    if (!autoGenerate && resetCustomPassword.trim().length < 8) {
      setResetStatus({
        type: 'error',
        text: 'Password must be at least 8 characters long, or choose Generate Temporary Password.',
      });
      return;
    }

    setIsResettingPassword(true);
    try {
      const endpoint =
        resetTarget.mode === 'shop'
          ? `/api/admin/supermarkets/${resetTarget.id}/reset-password`
          : `/api/admin/users/${resetTarget.id}/reset-password`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(
          autoGenerate ? { language } : { newPassword: resetCustomPassword.trim(), language }
        ),
      });

      const data = await res.json();
      if (!res.ok) {
        setResetStatus({ type: 'error', text: data.error || 'Failed to reset password.' });
      } else {
        setResetStatus({ type: 'success', text: data.message || 'Password reset successfully.' });
        if (data.generatedPassword) {
          setResetGeneratedPassword(data.generatedPassword);
        }
        setResetCustomPassword('');
        await loadAdminData();
      }
    } catch (e: any) {
      setResetStatus({ type: 'error', text: e?.message || 'Network error resetting password.' });
    } finally {
      setIsResettingPassword(false);
    }
  };

  // Create Announcement with Expiry Date (Phase 2)
  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/admin/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          title: newAnc.title,
          message: newAnc.message,
          targetSupermarketId: newAnc.targetSmId || null,
          priority: newAnc.priority,
          expiryDate: newAnc.expiryDate ? new Date(newAnc.expiryDate).toISOString() : null,
        }),
      });
      if (res.ok) {
        setShowAncModal(false);
        setNewAnc({ title: '', message: '', targetSmId: '', priority: 'normal', expiryDate: '' });
        loadAdminData();
      }
    } catch (e) {}
  };

  // Reply to support ticket (Phase 2)
  const handleReplyTicket = async (ticketId: string) => {
    if (!replyText.trim()) return;
    try {
      const res = await fetch(`/api/support/${ticketId}/reply`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reply: replyText.trim(), status: 'resolved' }),
      });
      if (res.ok) {
        setReplyTicketId(null);
        setReplyText('');
        loadAdminData();
      }
    } catch (e) {}
  };

  // Admin: update identity check checklist on a password reset request
  const handleToggleIdentityCheck = async (
    ticket: SupportTicket,
    field: 'phoneConfirmed' | 'lastPurchaseOrPointsConfirmed'
  ) => {
    if (!token || !ticket.passwordResetDetails) return;
    const current = ticket.passwordResetDetails.identityChecked || {
      phoneConfirmed: false,
      lastPurchaseOrPointsConfirmed: false,
    };
    const payload = {
      phoneConfirmed: field === 'phoneConfirmed' ? !current.phoneConfirmed : Boolean(current.phoneConfirmed),
      lastPurchaseOrPointsConfirmed:
        field === 'lastPurchaseOrPointsConfirmed'
          ? !current.lastPurchaseOrPointsConfirmed
          : Boolean(current.lastPurchaseOrPointsConfirmed),
    };
    setSupportActionError((prev) => ({ ...prev, [ticket.id]: '' }));
    setIsSupportActionLoading(ticket.id);
    try {
      const res = await fetch(`/api/support/${ticket.id}/verify-identity`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setSupportActionError((prev) => ({ ...prev, [ticket.id]: data.error || 'Failed to update identity check.' }));
      } else {
        await loadAdminData();
      }
    } catch (e: any) {
      setSupportActionError((prev) => ({ ...prev, [ticket.id]: e?.message || 'Network error.' }));
    } finally {
      setIsSupportActionLoading(null);
    }
  };

  // Admin: generate one-time 24h temporary password for verified password reset request
  const handleGenerateResetTempPassword = async (ticket: SupportTicket) => {
    if (!token || !ticket.passwordResetDetails) return;
    const checked = ticket.passwordResetDetails.identityChecked;
    setSupportActionError((prev) => ({ ...prev, [ticket.id]: '' }));
    setIsSupportActionLoading(ticket.id);
    try {
      const res = await fetch(`/api/support/${ticket.id}/generate-temp-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          phoneConfirmed: Boolean(checked?.phoneConfirmed),
          lastPurchaseOrPointsConfirmed: Boolean(checked?.lastPurchaseOrPointsConfirmed),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSupportActionError((prev) => ({
          ...prev,
          [ticket.id]: data.error || 'Could not generate temporary password.',
        }));
      } else {
        setGeneratedResetPasswords((prev) => ({
          ...prev,
          [ticket.id]: {
            tempPassword: data.tempPassword,
            expiresAt: data.expiresAt,
          },
        }));
        setCopiedTicketPassId(null);
        await loadAdminData();
      }
    } catch (e: any) {
      setSupportActionError((prev) => ({ ...prev, [ticket.id]: e?.message || 'Network error.' }));
    } finally {
      setIsSupportActionLoading(null);
    }
  };

  // Admin: reject password reset request with a reason
  const handleRejectResetRequest = async (ticketId: string) => {
    if (!token) return;
    if (ticketRejectReason.trim().length < 3) {
      setSupportActionError((prev) => ({
        ...prev,
        [ticketId]: 'Please enter a rejection reason (at least 3 characters).',
      }));
      return;
    }
    setSupportActionError((prev) => ({ ...prev, [ticketId]: '' }));
    setIsSupportActionLoading(ticketId);
    try {
      const res = await fetch(`/api/support/${ticketId}/reject`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: ticketRejectReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSupportActionError((prev) => ({ ...prev, [ticketId]: data.error || 'Could not reject request.' }));
      } else {
        setRejectingTicketId(null);
        setTicketRejectReason('');
        await loadAdminData();
      }
    } catch (e: any) {
      setSupportActionError((prev) => ({ ...prev, [ticketId]: e?.message || 'Network error.' }));
    } finally {
      setIsSupportActionLoading(null);
    }
  };

  // Export server-aggregated, zero-PII analytics CSV with Bearer auth
  const handleExportAnalyticsCsv = async (
    overrideFilters?: { supermarketId?: string; branchId?: string }
  ) => {
    if (!token || isExportingAnalyticsCsv) return;
    setIsExportingAnalyticsCsv(true);
    setAnalyticsCsvError(null);
    try {
      const params = new URLSearchParams();
      params.set('range', dateRange);
      const smId = overrideFilters?.supermarketId ?? analyticsFilters.supermarketId;
      const brId = overrideFilters?.branchId ?? analyticsFilters.branchId;
      if (smId) params.set('supermarketId', smId);
      if (brId) params.set('branchId', brId);

      const res = await fetch(`/api/admin/analytics/csv?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setAnalyticsCsvError(data?.error || 'Could not export analytics CSV.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smartcart_admin_analytics_${dateRange}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setAnalyticsCsvError('Network error exporting analytics CSV.');
    } finally {
      setIsExportingAnalyticsCsv(false);
    }
  };

  // Export Traffic/Products CSV with Bearer auth scoped to active date range (no window.open)
  const handleExportReportCsv = async (type: 'traffic' | 'products' | 'branches') => {
    if (!token) return;
    try {
      const bounds = getDateRangeBounds(dateRange);
      const qs = new URLSearchParams({
        type,
        startDate: bounds.startDate,
        endDate: bounds.endDate,
      }).toString();
      const res = await fetch(`/api/reports/csv?${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smartcart_${type}_report_${dateRange}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('CSV export failed:', e);
    }
  };

  // Export Loyalty Metric / Orders CSV with Bearer auth
  const handleExportLoyaltyCsv = async (
    type: 'issued' | 'redeemed' | 'outstanding' | 'fulfilled_cost' | 'orders'
  ) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/redemptions/export-csv?type=${type}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `loyalty_${type}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Loyalty CSV export failed:', e);
    }
  };

  // Feedback Inbox: Mark as read & Export aggregate summary CSV
  const handleToggleFeedbackRead = async (ticketId: string, nextRead: boolean) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/feedback/${ticketId}/read`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ isRead: nextRead }),
      });
      if (res.ok) {
        await loadAdminData(dateRange);
      }
    } catch {
      // Ignore error
    }
  };

  const handleExportFeedbackAggregates = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/feedback/export?format=csv', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'smartcart_feedback_aggregate_summary.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Feedback export failed:', e);
    }
  };

  // Backups: Create, Download (after security warning), and Restore
  const handleCreateBackupNow = async () => {
    if (!token) return;
    setBackupNotice(null);
    setBackupsLoading(true);
    try {
      const res = await fetch('/api/admin/backups', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setBackupNotice({ type: 'error', text: data?.error || 'Could not create backup.' });
      } else {
        setBackupNotice({
          type: 'success',
          text: `Backup ${data.backup?.filename || ''} created cleanly.`,
        });
        if (Array.isArray(data.backups)) setBackupsList(data.backups);
        else loadBackups();
      }
    } catch {
      setBackupNotice({ type: 'error', text: 'Network error creating backup.' });
    } finally {
      setBackupsLoading(false);
    }
  };

  const handleConfirmDownloadBackup = async (filename: string) => {
    if (!token) return;
    setBackupNotice(null);
    try {
      const res = await fetch(`/api/admin/backups/${encodeURIComponent(filename)}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setBackupNotice({ type: 'error', text: d?.error || 'Could not download backup.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setPendingDownloadFilename(null);
      loadAdminData(dateRange);
    } catch {
      setBackupNotice({ type: 'error', text: 'Network error downloading backup.' });
    }
  };

  const handleRestoreBackupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !restoreJsonText.trim() || !restorePassword) return;
    setBackupNotice(null);
    setIsRestoringBackup(true);
    try {
      const res = await fetch('/api/admin/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          password: restorePassword,
          backupJson: restoreJsonText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBackupNotice({ type: 'error', text: data?.error || 'Restore failed.' });
      } else {
        setRestorePassword('');
        setRestoreJsonText('');
        setRestoreFileName('');
        setBackupNotice({ type: 'success', text: t.restoreSuccessSessionsEnded });
        await reloadUser();
      }
    } catch {
      setBackupNotice({ type: 'error', text: 'Network error restoring backup.' });
    } finally {
      setIsRestoringBackup(false);
    }
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    status: RedemptionStatus,
    reason?: string
  ) => {
    if (!token) return;
    setLoyaltyActionError(null);
    setLoyaltyActionSuccess(null);
    try {
      const res = await fetch(`/api/admin/redemptions/${orderId}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status, ...(reason ? { reason } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoyaltyActionError(data.error || 'Could not update redemption status.');
      } else {
        setRejectModalOrder(null);
        setRejectReasonInput('');
        setLoyaltyActionSuccess(`Order ${data.order?.referenceCode} updated to ${status}.`);
        await loadAdminData();
      }
    } catch (e: any) {
      setLoyaltyActionError(e?.message || 'Network error.');
    }
  };

  const handleSaveReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rewardEditor || !token) return;
    setLoyaltyActionError(null);
    setLoyaltyActionSuccess(null);

    const parsedSizes = rewardEditor.sizesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedColors = rewardEditor.colorsText
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    const payload = {
      name: rewardEditor.name.trim(),
      nameSw: rewardEditor.nameSw.trim() || undefined,
      description: rewardEditor.description.trim(),
      descriptionSw: rewardEditor.descriptionSw.trim() || undefined,
      imageUrl: rewardEditor.imageUrl.trim() || '/images/rewards/smartcart-tshirt.svg',
      pointsCost: Number(rewardEditor.pointsCost),
      unitCostKes: Number(rewardEditor.unitCostKes),
      colors: parsedColors.length > 0 ? parsedColors : ['Emerald Green'],
      sizes: parsedSizes.length > 0 ? parsedSizes : ['One Size'],
      stockBySize: rewardEditor.stockBySize,
      status: rewardEditor.status,
    };

    try {
      const url = rewardEditor.id
        ? `/api/admin/rewards/${rewardEditor.id}`
        : '/api/admin/rewards';
      const method = rewardEditor.id ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoyaltyActionError(data.error || 'Failed to save reward.');
      } else {
        setRewardEditor(null);
        setLoyaltyActionSuccess(`Reward "${data.name}" saved.`);
        await loadAdminData();
      }
    } catch (err: any) {
      setLoyaltyActionError(err?.message || 'Network error saving reward.');
    }
  };

  const handleToggleRewardVisibility = async (rew: RewardItem) => {
    if (!token) return;
    const nextStatus = rew.status === 'active' ? 'hidden' : 'active';
    const res = await fetch(`/api/admin/rewards/${rew.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) await loadAdminData();
  };

  const handleDeleteReward = async (rew: RewardItem) => {
    if (!token) return;
    setLoyaltyActionError(null);
    const res = await fetch(`/api/admin/rewards/${rew.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      setLoyaltyActionError(data.error || 'Could not delete reward.');
    } else {
      setLoyaltyActionSuccess(`Reward "${rew.name}" deleted.`);
      await loadAdminData();
    }
  };

  const handleSaveLoyaltySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loyaltySettings || !token) return;
    setIsSavingSettings(true);
    setLoyaltyActionError(null);
    setLoyaltyActionSuccess(null);
    try {
      const res = await fetch('/api/admin/loyalty/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(loyaltySettings),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoyaltyActionError(data.error || 'Failed to save loyalty settings.');
      } else {
        setLoyaltySettings(data);
        setLoyaltyActionSuccess('Loyalty points rules and caps updated.');
      }
    } catch (err: any) {
      setLoyaltyActionError(err?.message || 'Network error.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const pendingSupermarketCount = supermarkets.filter((sm) => sm.status === 'pending' || sm.status === 'needs_info').length;
  const requestedOrdersCount = redemptionOrders.filter((o) => o.status === 'requested').length;
  const filteredSupermarkets = supermarkets.filter((sm) =>
    smStatusFilter === 'all' ? true : sm.status === smStatusFilter
  );

  const filteredRedemptionOrders = redemptionOrders.filter((o) => {
    if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
    const q = orderSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      o.referenceCode.toLowerCase().includes(q) ||
      o.shopperName.toLowerCase().includes(q) ||
      o.shopperEmail.toLowerCase().includes(q) ||
      o.rewardName.toLowerCase().includes(q) ||
      o.contactPhone.toLowerCase().includes(q)
    );
  });

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.phone.includes(userSearch) ||
      u.role.includes(userSearch.toLowerCase());

    if (!matchesSearch) return false;
    if (userRoleFilter === 'shopper') return u.role === 'shopper';
    if (userRoleFilter === 'shops') return u.role === 'owner' || u.role === 'staff';
    return true;
  });

  // Filtered support tickets by Category & Status
  const filteredTickets = supportTickets.filter((tkt) => {
    const matchStatus = ticketStatusFilter === 'all' || tkt.status === ticketStatusFilter;
    const matchCat = ticketCategoryFilter === 'all' || tkt.category === ticketCategoryFilter;
    return matchStatus && matchCat;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Admin Title Banner */}
      <div className="portal-banner-surface relative overflow-hidden p-6 rounded-3xl shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <PortalBackgroundImage portal="admin" variant="banner" priority />
        <div className="relative z-10">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-indigo-200" />
            <h1 className="text-xl font-bold text-white">{t.adminPortal}</h1>
          </div>
          <p className="text-xs text-indigo-100/90 mt-1">
            Platform governance, cross-chain supervision, user account management, and system broadcasts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setAcctEmail(user?.email || '');
            setAcctName(user?.name || '');
            setAcctCurrentPassword('');
            setAcctNewPassword('');
            setAcctConfirmPassword('');
            setAcctStatus(null);
            setShowAccountModal(true);
          }}
          className="relative z-10 self-start sm:self-auto px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-2 transition"
        >
          <KeyRound className="w-4 h-4 text-emerald-400" />
          <span>Admin Credentials</span>
        </button>
      </div>

      {/* Global Admin Storage Warning Banner when DB_PATH is non-writable or temporary */}
      {healthReport &&
        (healthReport.storageWarning ||
          !healthReport.isPersistentStorageLikely ||
          !healthReport.isDbWritable ||
          healthReport.inMemoryOnly) && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-400 dark:border-rose-700 text-xs text-rose-950 dark:text-rose-100 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">
                  {healthReport.storageStatusLabel || t.storageWarningTitle}
                  {healthReport.lastBackupStatus === 'disabled' ? ' · Backups disabled' : ''}
                </p>
                <p className="mt-0.5 text-rose-900 dark:text-rose-200">
                  {healthReport.storageWarning ||
                    'Storage not persistent: Running without writable persistent disk storage on /var/data.'}
                </p>
              </div>
            </div>
            {activeTab !== 'health' && (
              <button
                type="button"
                onClick={() => setActiveTab('health')}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0 transition"
              >
                {t.adminTabHealth}
              </button>
            )}
          </div>
        )}

      {/* Admin Navigation Tabs + Unified Date Range Filter Dropdown */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Admin sections"
          className="flex items-center gap-1.5 p-1.5 bg-slate-100 dark:bg-slate-800 rounded-2xl overflow-x-auto flex-1 min-w-0"
        >
          {[
            { id: 'analytics', label: t.adminTabAnalytics, icon: <TrendingUp className="w-4 h-4 shrink-0" /> },
            { id: 'metrics', label: t.platformReports, icon: <BarChart2 className="w-4 h-4 shrink-0" /> },
            { id: 'reports', label: 'Traffic Reports', icon: <Calendar className="w-4 h-4 shrink-0" /> },
            { id: 'supermarkets', label: t.allSupermarkets, icon: <Building2 className="w-4 h-4 shrink-0" /> },
            { id: 'users', label: t.allUsers, icon: <Users className="w-4 h-4 shrink-0" /> },
            { id: 'rewards', label: t.adminTabRewards, icon: <Gift className="w-4 h-4 shrink-0" /> },
            { id: 'loyalty_settings', label: t.adminTabLoyaltySettings, icon: <Sliders className="w-4 h-4 shrink-0" /> },
            { id: 'announcements', label: t.announcements, icon: <Bell className="w-4 h-4 shrink-0" /> },
            { id: 'support', label: t.supportInbox, icon: <MessageSquare className="w-4 h-4 shrink-0" /> },
            { id: 'health', label: t.adminTabHealth, icon: <Activity className="w-4 h-4 shrink-0" /> },
            { id: 'backups', label: t.adminTabBackups, icon: <HardDrive className="w-4 h-4 shrink-0" /> },
            { id: 'audit', label: t.auditLog, icon: <History className="w-4 h-4 shrink-0" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`min-h-10 flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.id === 'supermarkets' && pendingSupermarketCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black leading-none tabular-nums">
                  {pendingSupermarketCount}
                </span>
              )}
              {tab.id === 'rewards' && requestedOrdersCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black leading-none tabular-nums">
                  {requestedOrdersCount}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-end lg:self-auto">
          <label
            htmlFor="admin-unified-date-range"
            className="text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap flex items-center gap-1.5"
          >
            <Calendar className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span>Date Range</span>
          </label>
          <select
            id="admin-unified-date-range"
            aria-label="Unified dashboard date range filter"
            value={dateRange}
            disabled={isRangeLoading}
            onChange={(e) => handleDateRangeChange(e.target.value as AnalyticsRange)}
            className="min-h-10 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white shadow-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:opacity-60"
          >
            <option value="today">{t.analyticsRangeToday}</option>
            <option value="7d">{t.analyticsRange7d}</option>
            <option value="30d">{t.analyticsRange30d}</option>
            <option value="90d">{t.analyticsRange90d}</option>
            <option value="year">{t.analyticsRangeYear}</option>
          </select>
          <button
            type="button"
            onClick={() => handleExportAnalyticsCsv()}
            disabled={isExportingAnalyticsCsv}
            aria-label={t.analyticsExportCsv}
            className="min-h-10 px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0 disabled:opacity-60 motion-reduce:transition-none"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t.analyticsExportCsv}</span>
          </button>
        </div>
      </div>

      {analyticsCsvError && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
        >
          <span>{analyticsCsvError}</span>
          <button
            type="button"
            onClick={() => setAnalyticsCsvError(null)}
            className="text-rose-700 dark:text-rose-300 hover:underline font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. ANALYTICS DASHBOARD TAB */}
      {activeTab === 'analytics' && (
        <AdminAnalyticsSection
          token={token}
          range={dateRange}
          onRangeChange={handleDateRangeChange}
          onFilterChange={(smId, brId) =>
            setAnalyticsFilters({ supermarketId: smId, branchId: brId })
          }
          onExportCsv={(smId, brId) =>
            handleExportAnalyticsCsv({ supermarketId: smId, branchId: brId })
          }
          isExportingCsv={isExportingAnalyticsCsv}
          hideExportButton
          onAnalyticsLoaded={(payload) => {
            if (Array.isArray(payload?.activityOverTime)) {
              setOverviewActivity(payload.activityOverTime);
            }
          }}
        />
      )}

      {/* 1B. PLATFORM OVERVIEW METRICS TAB */}
      {activeTab === 'metrics' && metrics && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{t.totalChains}</span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {metrics.totalChains}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{t.totalBranches}</span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {metrics.totalBranches}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{t.totalShoppers}</span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {metrics.totalShoppers}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{t.totalCarts}</span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {metrics.totalCarts}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0 sm:col-span-2 lg:col-span-1">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{t.totalScans}</span>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                {metrics.totalItemsScanned}
              </p>
            </div>
          </div>

          {/* Date-Range-Scoped Sign-Ups & Cart Activity Recharts Trend */}
          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Sign-Ups &amp; Cart Activity ({selectedRangeLabel})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Aggregated shopper registrations, carts started, and carts finished
                </p>
              </div>
              <div
                role="group"
                aria-label="Overview chart style"
                className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
              >
                {(['area', 'line'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setOverviewChartMode(mode)}
                    className={`min-h-8 px-2.5 py-1 rounded-lg text-xs font-semibold capitalize transition whitespace-nowrap motion-reduce:transition-none ${
                      overviewChartMode === mode
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {overviewActivity.length === 0 ? (
              <div className="h-64 flex items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                {t.analyticsNoDataYet}
              </div>
            ) : (
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  {overviewChartMode === 'area' ? (
                    <AreaChart
                      data={overviewActivity}
                      margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                    >
                      <defs>
                        <linearGradient id="adminOverviewSignups" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="adminOverviewCarts" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={36} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid rgba(148,163,184,0.3)',
                          backgroundColor: 'rgba(15,23,42,0.96)',
                          color: '#f8fafc',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Area
                        type="monotone"
                        dataKey="signups"
                        name="New Sign-Ups"
                        stroke="#0ea5e9"
                        strokeWidth={2}
                        fill="url(#adminOverviewSignups)"
                        isAnimationActive={!reducedMotion}
                        animationDuration={reducedMotion ? 0 : 700}
                      />
                      <Area
                        type="monotone"
                        dataKey="cartsStarted"
                        name="Carts Started"
                        stroke="#6366f1"
                        strokeWidth={2}
                        fillOpacity={0}
                        isAnimationActive={!reducedMotion}
                        animationDuration={reducedMotion ? 0 : 750}
                      />
                      <Area
                        type="monotone"
                        dataKey="cartsFinished"
                        name="Carts Finished"
                        stroke="#10b981"
                        strokeWidth={2}
                        fill="url(#adminOverviewCarts)"
                        isAnimationActive={!reducedMotion}
                        animationDuration={reducedMotion ? 0 : 800}
                      />
                    </AreaChart>
                  ) : (
                    <LineChart
                      data={overviewActivity}
                      margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={36} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid rgba(148,163,184,0.3)',
                          backgroundColor: 'rgba(15,23,42,0.96)',
                          color: '#f8fafc',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Line
                        type="monotone"
                        dataKey="signups"
                        name="New Sign-Ups"
                        stroke="#0ea5e9"
                        strokeWidth={2.5}
                        dot={{ r: 3 }}
                        isAnimationActive={!reducedMotion}
                        animationDuration={reducedMotion ? 0 : 700}
                      />
                      <Line
                        type="monotone"
                        dataKey="cartsStarted"
                        name="Carts Started"
                        stroke="#6366f1"
                        strokeWidth={2.5}
                        dot={{ r: 3 }}
                        isAnimationActive={!reducedMotion}
                        animationDuration={reducedMotion ? 0 : 750}
                      />
                      <Line
                        type="monotone"
                        dataKey="cartsFinished"
                        name="Carts Finished"
                        stroke="#10b981"
                        strokeWidth={2.5}
                        dot={{ r: 3 }}
                        isAnimationActive={!reducedMotion}
                        animationDuration={reducedMotion ? 0 : 800}
                      />
                    </LineChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Missing-Barcode Reports & Coupon Aggregates + Moderation (Zero Shopper PII) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {t.missingBarcodeCountLabel}
              </span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {metrics.missingBarcodeReportsCount ?? 0}
              </p>
              <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5 tabular-nums">
                {t.missingBarcodeOpenLabel}: {metrics.unresolvedMissingBarcodeReportsCount ?? 0}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {t.couponTotalCountLabel}
              </span>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                {adminCouponSummary?.totalCoupons ?? metrics.totalCoupons ?? 0}
              </p>
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5 tabular-nums">
                {t.couponStatusActive}: {adminCouponSummary?.activeCoupons ?? metrics.activeCoupons ?? 0} · {t.couponStatusPaused}: {adminCouponSummary?.pausedCoupons ?? metrics.pausedCoupons ?? 0}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {t.couponUsesStat} / {t.couponTotalSavingStat}
              </span>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                KES {(adminCouponSummary?.totalSavingKes ?? metrics.totalCouponSavingsKes ?? 0).toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 font-semibold mt-0.5 tabular-nums">
                {t.couponUsesStat}: {adminCouponSummary?.totalUses ?? metrics.totalCouponUses ?? 0}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 min-w-0">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                {t.couponBonusGivenStat}
              </span>
              <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                {(adminCouponSummary?.totalBonusPointsGiven ?? metrics.totalCouponBonusPointsGiven ?? 0).toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 font-semibold mt-0.5">
                {t.loyaltyPointsUnit}
              </p>
            </div>
          </div>

          {metrics.cartAuditSummary && (
            <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{t.adminAuditSummaryTitle}</span>
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {metrics.cartAuditSummary.enabledSupermarketsCount ?? 0} supermarket(s) enabled
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{t.auditCartsAudited}</span>
                  <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                    {metrics.cartAuditSummary.totalAuditedCarts ?? 0}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{t.auditMatchRate}</span>
                  <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                    {metrics.cartAuditSummary.matchRatePct ?? 0}%
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{t.auditMismatchCount}</span>
                  <p className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
                    {metrics.cartAuditSummary.totalMismatches ?? 0}{' '}
                    <span className="text-[11px] font-normal text-slate-500">
                      ({metrics.cartAuditSummary.totalMissingMismatches ?? 0} / {metrics.cartAuditSummary.totalExtraMismatches ?? 0})
                    </span>
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{t.auditHeldLoyaltyCount}</span>
                  <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                    {metrics.cartAuditSummary.heldLoyaltyCount ?? 0}
                  </p>
                </div>
              </div>
            </section>
          )}

          <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Tag className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{t.couponAbuseModerationTitle}</span>
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Aggregated totals only — no shopper PII
              </span>
            </div>

            {couponModError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {couponModError}
              </div>
            )}

            {adminCoupons.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">No coupons configured by supermarkets yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-semibold">
                    <tr>
                      <th className="p-3">{t.couponCodeLabel}</th>
                      <th className="p-3">Supermarket</th>
                      <th className="p-3">{t.couponTypeLabel}</th>
                      <th className="p-3">{t.couponUsesStat}</th>
                      <th className="p-3">{t.couponTotalSavingStat}</th>
                      <th className="p-3">{t.couponBonusGivenStat}</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Moderation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {adminCoupons.map((cp) => (
                      <tr key={cp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">{cp.code}</span>
                          <p className="text-[11px] text-slate-500 truncate max-w-[160px]">
                            {language === 'sw' ? cp.titleSw : cp.titleEn}
                          </p>
                        </td>
                        <td className="p-3 font-semibold text-slate-700 dark:text-slate-300">
                          {cp.supermarketName || cp.supermarketId}
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">
                          {cp.type === 'percent_cart'
                            ? `${cp.value}% cart`
                            : cp.type === 'fixed_kes_cart'
                            ? `KES ${cp.value} cart`
                            : cp.type === 'bonus_points'
                            ? `+${cp.value} pts`
                            : `${cp.value}% item`}
                        </td>
                        <td className="p-3 font-mono tabular-nums">{cp.usedCount}</td>
                        <td className="p-3 font-mono tabular-nums">KES {cp.totalSavingKes.toLocaleString()}</td>
                        <td className="p-3 font-mono tabular-nums">{cp.totalBonusPointsGiven.toLocaleString()}</td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              cp.status === 'active'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {cp.status === 'active' ? t.couponStatusActive : t.couponStatusPaused}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="text"
                              maxLength={120}
                              value={couponPauseReason[cp.id] || ''}
                              onChange={(e) =>
                                setCouponPauseReason((prev) => ({ ...prev, [cp.id]: e.target.value }))
                              }
                              placeholder={t.pauseReasonPlaceholder}
                              aria-label={t.pauseReasonPlaceholder}
                              className="h-9 w-36 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px]"
                            />
                            <button
                              type="button"
                              disabled={couponModBusyId === cp.id}
                              onClick={() => void handleAdminToggleCouponPause(cp)}
                              className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-bold text-white transition ${
                                cp.status === 'active'
                                  ? 'bg-amber-600 hover:bg-amber-700'
                                  : 'bg-emerald-600 hover:bg-emerald-700'
                              }`}
                            >
                              {cp.status === 'active' ? t.pauseCouponBtn : t.resumeCouponBtn}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* 2. PLATFORM-WIDE REPORTS (PHASE 2) */}
      {activeTab === 'reports' && reportsData && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Platform-Wide Analytics &amp; Performance ({selectedRangeLabel})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Hourly and weekday cart checkout distribution for the selected date range
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleExportReportCsv('traffic')}
                className="min-h-9 py-1.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 text-slate-700 dark:text-slate-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Traffic</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportReportCsv('products')}
                className="min-h-9 py-1.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 text-slate-700 dark:text-slate-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Products</span>
              </button>
            </div>
          </div>

          {token && <PilotInsightsPanel token={token} scope="admin" />}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Hourly cart activity Recharts AreaChart */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 min-w-0">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                {t.bsyHours} (All Supermarkets)
              </h3>
              <div className="h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={(
                      reportsData.busiestHours ||
                      (reportsData.hourCounts || []).map((count: number, hour: number) => ({
                        hour,
                        count,
                      }))
                    ).map((item: any) => ({
                      label: `${String(item.hour).padStart(2, '0')}:00`,
                      carts: item.count || 0,
                    }))}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="adminHourlyCartsGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} tickLine={false} axisLine={false} interval={2} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={32} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid rgba(148,163,184,0.3)',
                        backgroundColor: 'rgba(15,23,42,0.96)',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="carts"
                      name="Carts"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#adminHourlyCartsGrad)"
                      isAnimationActive={!reducedMotion}
                      animationDuration={reducedMotion ? 0 : 650}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Days of week Recharts BarChart */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 min-w-0">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                {t.bsyDays} (All Supermarkets)
              </h3>
              <div className="h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={(
                      reportsData.busiestDays ||
                      ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(
                        (day: string, idx: number) => ({
                          day,
                          count: (reportsData.dayCounts || [])[idx] || 0,
                        })
                      )
                    ).map((item: any) => ({
                      label: String(item.day || '').slice(0, 3),
                      carts: item.count || 0,
                    }))}
                    margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={32} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid rgba(148,163,184,0.3)',
                        backgroundColor: 'rgba(15,23,42,0.96)',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="carts"
                      name="Carts"
                      fill="#14b8a6"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={!reducedMotion}
                      animationDuration={reducedMotion ? 0 : 650}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. SUPERMARKETS TAB */}
      {activeTab === 'supermarkets' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Supermarket Chains ({filteredSupermarkets.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Only the System Administrator can review verification details, approve applications, or reset shop owner passwords.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'needs_info', label: t.statusNeedsInfo },
                  { id: 'active', label: 'Active' },
                  { id: 'rejected', label: 'Rejected' },
                  { id: 'suspended', label: 'Suspended' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSmStatusFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition motion-reduce:transition-none ${
                    smStatusFilter === f.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {smActionError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <span>{smActionError}</span>
              <button type="button" onClick={() => setSmActionError(null)} className="font-bold underline">
                Dismiss
              </button>
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-semibold">
                <tr>
                  <th className="p-3.5">Chain / Verification</th>
                  <th className="p-3.5">Contact &amp; Confirmation</th>
                  <th className="p-3.5">Flags &amp; Docs</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredSupermarkets.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-xs text-slate-400">
                      No shops match this filter.
                    </td>
                  </tr>
                )}
                {filteredSupermarkets.map((sm) => (
                  <tr key={sm.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 align-top">
                    <td className="p-3.5">
                      <p className="font-bold text-slate-900 dark:text-white">{sm.name}</p>
                      <p className="text-[11px] text-slate-400 font-mono">{sm.code}</p>
                      {(sm.registrationNumberMasked || sm.kraPinMasked) && (
                        <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                          {sm.registrationNumberMasked ? `Reg ${sm.registrationNumberMasked}` : ''}
                          {sm.registrationNumberMasked && sm.kraPinMasked ? ' · ' : ''}
                          {sm.kraPinMasked ? `KRA ${sm.kraPinMasked}` : ''}
                        </p>
                      )}
                      {sm.city && (
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          {sm.city}{sm.firstBranchName ? ` · 1st Branch: ${sm.firstBranchName}` : ''}
                        </p>
                      )}
                    </td>
                    <td className="p-3.5 font-mono text-slate-600 dark:text-slate-300 space-y-1">
                      <p>{sm.contactEmail}</p>
                      <p className="text-[11px] text-slate-500">{sm.contactPhone}</p>
                      <div className="flex flex-wrap gap-1 pt-0.5 font-sans">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            sm.emailVerified
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {sm.emailVerified ? t.emailConfirmedBadge : t.emailNotConfirmedBadge}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            sm.phoneVerificationStatus === 'verified'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {sm.phoneVerificationStatus === 'verified' ? t.phoneVerifiedBadge : t.phoneNotVerifiedBadge}
                        </span>
                      </div>
                    </td>
                    <td className="p-3.5 space-y-1">
                      <div className="flex flex-wrap gap-1">
                        {typeof sm.latitude === 'number' && typeof sm.longitude === 'number' ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                            GPS {sm.latitude.toFixed(3)}, {sm.longitude.toFixed(3)}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] font-semibold">
                            {t.locationNotVerifiedLabel}
                          </span>
                        )}
                        {sm.locationFlagOutsideKenya && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 text-[10px] font-bold">
                            {t.flagOutsideKenya}
                          </span>
                        )}
                        {sm.locationFlagDuplicate && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                            {t.flagDuplicateLocation}
                          </span>
                        )}
                        {(sm.duplicateFlagCount ?? 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                            {sm.duplicateFlagCount} duplicate alert(s)
                          </span>
                        )}
                        {(sm.documentCount ?? 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 text-[10px] font-semibold">
                            {sm.documentCount} doc(s)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase whitespace-nowrap ${
                          sm.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : sm.status === 'pending'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : sm.status === 'needs_info'
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}
                      >
                        {sm.status === 'needs_info' ? t.statusNeedsInfo : sm.status}
                      </span>
                    </td>
                    <td className="p-3.5 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        disabled={isLoadingReview}
                        onClick={() => openSupermarketReview(sm.id)}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition inline-flex items-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{t.reviewApplicationBtn}</span>
                      </button>
                      {(sm.status === 'active' || sm.status === 'suspended') && (
                        <button
                          type="button"
                          onClick={() => handleToggleSupermarketStatus(sm)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                            sm.status === 'active'
                              ? 'border-rose-300 text-rose-600 hover:bg-rose-50'
                              : 'border-emerald-300 text-emerald-600 hover:bg-emerald-50'
                          }`}
                        >
                          {sm.status === 'active' ? t.suspendSupermarket : t.approveSupermarket}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          openResetPasswordModal({
                            mode: 'shop',
                            id: sm.id,
                            name: sm.name,
                            subtitle: sm.contactEmail,
                            roleLabel: 'Shop Owner',
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 transition inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3 text-emerald-600" />
                        <span>Reset Pass</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. USERS MANAGEMENT TAB */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white mr-2">
                Platform User Accounts ({filteredUsers.length})
              </h2>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'shopper', label: 'Shoppers' },
                  { id: 'shops', label: 'Shops & Staff' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setUserRoleFilter(f.id as any)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      userRoleFilter === f.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search user by name, email, phone..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs focus:outline-emerald-500"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-semibold">
                  <tr>
                    <th className="p-3.5">Name / Email</th>
                    <th className="p-3.5">Phone</th>
                    <th className="p-3.5">Role</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3.5">
                        <p className="font-bold text-slate-900 dark:text-white">{u.name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{u.email}</p>
                      </td>
                      <td className="p-3.5 font-mono text-slate-600 dark:text-slate-300">
                        {u.phone}
                      </td>
                      <td className="p-3.5">
                        <span className="font-semibold capitalize text-slate-800 dark:text-slate-200">
                          {u.role === 'owner' ? 'Shop Owner' : u.role}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            u.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="p-3.5 text-right space-x-2 whitespace-nowrap">
                        {u.role !== 'admin' ? (
                          <>
                            <button
                              onClick={() => handleToggleUserStatus(u)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100"
                            >
                              {u.status === 'active' ? 'Suspend' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                openResetPasswordModal({
                                  mode: 'user',
                                  id: u.id,
                                  name: u.name,
                                  subtitle: u.email,
                                  roleLabel:
                                    u.role === 'owner'
                                      ? 'Shop Owner'
                                      : u.role === 'staff'
                                      ? 'Shop Staff'
                                      : 'Shopper',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-200 inline-flex items-center gap-1"
                            >
                              <KeyRound className="w-3 h-3 text-emerald-600" />
                              <span>Reset Pass</span>
                            </button>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            Permanent Single Admin
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4B. REWARDS CATALOGUE & REDEMPTION ORDERS QUEUE */}
      {activeTab === 'rewards' && (
        <div className="space-y-6">
          {loyaltyActionError && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{loyaltyActionError}</span>
              </div>
              <button type="button" onClick={() => setLoyaltyActionError(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loyaltyActionSuccess && (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2 font-semibold">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span>{loyaltyActionSuccess}</span>
              </div>
              <button type="button" onClick={() => setLoyaltyActionSuccess(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Loyalty KPIs with individual CSV export buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
              <span className="text-xs text-slate-500">{t.adminLoyaltyIssued}</span>
              <p className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
                {loyaltyTotals.pointsIssued.toLocaleString()} pts
              </p>
              <button
                type="button"
                onClick={() => handleExportLoyaltyCsv('issued')}
                className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
              <span className="text-xs text-slate-500">{t.adminLoyaltyRedeemed}</span>
              <p className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
                {loyaltyTotals.pointsRedeemed.toLocaleString()} pts
              </p>
              <button
                type="button"
                onClick={() => handleExportLoyaltyCsv('redeemed')}
                className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
              <span className="text-xs text-slate-500">{t.adminLoyaltyOutstanding}</span>
              <p className="text-2xl font-black text-emerald-600 tabular-nums">
                {loyaltyTotals.pointsOutstanding.toLocaleString()} pts
              </p>
              <button
                type="button"
                onClick={() => handleExportLoyaltyCsv('outstanding')}
                className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                <span>Export CSV</span>
              </button>
            </div>

            <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
              <span className="text-xs text-slate-500">{t.adminLoyaltyFulfilledCost}</span>
              <p className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
                KES {loyaltyTotals.fulfilledCostThisMonthKes.toLocaleString()}
              </p>
              <button
                type="button"
                onClick={() => handleExportLoyaltyCsv('fulfilled_cost')}
                className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {/* Rewards Orders Queue */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Rewards Orders Queue ({filteredRedemptionOrders.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                  placeholder="Search Ref RW-..., shopper, phone..."
                  className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <select
                  value={orderStatusFilter}
                  onChange={(e) => setOrderStatusFilter(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
                >
                  <option value="all">All Statuses</option>
                  <option value="requested">Requested</option>
                  <option value="approved">Approved</option>
                  <option value="ready">Ready for collection</option>
                  <option value="dispatched">Dispatched</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <button
                  type="button"
                  onClick={() => handleExportLoyaltyCsv('orders')}
                  className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 text-slate-700 dark:text-slate-300"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Orders CSV</span>
                </button>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-x-auto shadow-xs">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-semibold">
                  <tr>
                    <th className="p-3.5">Ref / Date</th>
                    <th className="p-3.5">Shopper</th>
                    <th className="p-3.5">Reward &amp; Size</th>
                    <th className="p-3.5">Fulfillment</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRedemptionOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-xs text-slate-400">
                        No redemption orders matching filter.
                      </td>
                    </tr>
                  ) : (
                    filteredRedemptionOrders.map((ord) => (
                      <tr key={ord.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3.5">
                          <p className="font-mono font-bold text-slate-900 dark:text-white">
                            {ord.referenceCode}
                          </p>
                          <p className="text-[10px] text-slate-400 font-mono">
                            {new Date(ord.createdAt).toLocaleDateString()}
                          </p>
                        </td>
                        <td className="p-3.5">
                          <p className="font-bold text-slate-900 dark:text-white">{ord.shopperName}</p>
                          <p className="text-[11px] text-slate-500 font-mono">{ord.contactPhone}</p>
                          <p className="text-[10px] text-slate-400">{ord.shopperEmail}</p>
                        </td>
                        <td className="p-3.5">
                          <p className="font-bold text-slate-900 dark:text-white">{ord.rewardName}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {ord.size} · {ord.color} · {ord.pointsCost.toLocaleString()} pts (KES {ord.unitCostKes})
                          </p>
                        </td>
                        <td className="p-3.5 text-[11px] text-slate-600 dark:text-slate-300 max-w-[200px]">
                          {ord.fulfillmentMethod === 'collection'
                            ? `Collect: ${ord.branchName || 'Branch'}`
                            : `Deliver: ${ord.deliveryAddress || ''}`}
                        </td>
                        <td className="p-3.5">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {ord.status}
                          </span>
                        </td>
                        <td className="p-3.5 text-right whitespace-nowrap space-x-1.5">
                          {ord.status === 'requested' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateOrderStatus(ord.id, 'approved')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700"
                            >
                              Approve
                            </button>
                          )}
                          {ord.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateOrderStatus(
                                  ord.id,
                                  ord.fulfillmentMethod === 'collection' ? 'ready' : 'dispatched'
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-semibold hover:bg-teal-700"
                            >
                              {ord.fulfillmentMethod === 'collection' ? 'Mark Ready' : 'Mark Dispatched'}
                            </button>
                          )}
                          {(ord.status === 'approved' || ord.status === 'ready' || ord.status === 'dispatched') && (
                            <button
                              type="button"
                              onClick={() => handleUpdateOrderStatus(ord.id, 'completed')}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-semibold"
                            >
                              Complete
                            </button>
                          )}
                          {ord.status !== 'completed' && ord.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectModalOrder(ord);
                                setRejectReasonInput('');
                              }}
                              className="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-600 text-[11px] font-semibold hover:bg-rose-50"
                            >
                              Reject / Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Rewards Catalogue Manager */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Merchandise Rewards Catalogue ({rewards.length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Managed strictly by the System Administrator. Supermarket owners cannot alter catalogue items.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setRewardEditor({
                    name: '',
                    nameSw: '',
                    description: '',
                    descriptionSw: '',
                    imageUrl: '/images/rewards/smartcart-tshirt.svg',
                    pointsCost: 150,
                    unitCostKes: 900,
                    colorsText: 'Emerald Green, White',
                    sizesText: 'S, M, L, XL, XXL',
                    stockBySize: { S: 10, M: 15, L: 15, XL: 10, XXL: 5 },
                    status: 'active',
                  })
                }
                className="py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Add Reward</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {rewards.map((rew) => (
                <div
                  key={rew.id}
                  className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={rew.imageUrl}
                        alt={rew.name}
                        width={56}
                        height={56}
                        className="w-14 h-14 rounded-2xl bg-slate-50 dark:bg-slate-800 object-contain p-1 border border-slate-100 dark:border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {rew.name}
                        </h3>
                        <p className="text-xs font-mono font-bold text-emerald-600 tabular-nums">
                          {rew.pointsCost.toLocaleString()} pts · Cost KES {rew.unitCostKes.toLocaleString()}
                        </p>
                        <span
                          className={`inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            rew.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {rew.status}
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Stock:{' '}
                    {rew.sizes.map((sz) => `${sz}: ${rew.stockBySize?.[sz] ?? 0}`).join(' · ')}
                  </p>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setRewardEditor({
                          id: rew.id,
                          name: rew.name,
                          nameSw: rew.nameSw || '',
                          description: rew.description,
                          descriptionSw: rew.descriptionSw || '',
                          imageUrl: rew.imageUrl,
                          pointsCost: rew.pointsCost,
                          unitCostKes: rew.unitCostKes,
                          colorsText: rew.colors.join(', '),
                          sizesText: rew.sizes.join(', '),
                          stockBySize: { ...rew.stockBySize },
                          status: rew.status,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleRewardVisibility(rew)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                    >
                      {rew.status === 'active' ? 'Hide' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteReward(rew)}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4C. LOYALTY RULES & CAPS SETTINGS */}
      {activeTab === 'loyalty_settings' && loyaltySettings && (
        <div className="space-y-4">
          {loyaltyActionError && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-700">
              {loyaltyActionError}
            </div>
          )}
          {loyaltyActionSuccess && (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-xs text-emerald-700 font-semibold">
              {loyaltyActionSuccess}
            </div>
          )}

          <form
            onSubmit={handleSaveLoyaltySettings}
            className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-5"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Loyalty Earning Rules, Anti-Fraud Caps &amp; Tiers
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Points are calculated server-side only when a cashier verifies a shopper trolley at the till.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="font-semibold block mb-1">1 Point Earned Per (KES)</label>
                <input
                  type="number"
                  min={1}
                  value={loyaltySettings.pointsPerKesAmount}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      pointsPerKesAmount: Math.max(1, parseInt(e.target.value, 10) || 1),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Fixed Bonus Per Verified Cart (pts)</label>
                <input
                  type="number"
                  min={0}
                  value={loyaltySettings.bonusPointsPerVerifiedCart}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      bonusPointsPerVerifiedCart: Math.max(0, parseInt(e.target.value, 10) || 0),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Minimum Cart Value to Earn (KES)</label>
                <input
                  type="number"
                  min={0}
                  value={loyaltySettings.minCartValueKes}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      minCartValueKes: Math.max(0, parseInt(e.target.value, 10) || 0),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Daily Maximum Points Per Shopper</label>
                <input
                  type="number"
                  min={0}
                  value={loyaltySettings.dailyCapPoints}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      dailyCapPoints: Math.max(0, parseInt(e.target.value, 10) || 0),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Monthly Maximum Points Per Shopper</label>
                <input
                  type="number"
                  min={0}
                  value={loyaltySettings.monthlyCapPoints}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      monthlyCapPoints: Math.max(0, parseInt(e.target.value, 10) || 0),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Max Open Redemptions Per Shopper</label>
                <input
                  type="number"
                  min={1}
                  value={loyaltySettings.maxOpenRedemptionsPerShopper}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      maxOpenRedemptionsPerShopper: Math.max(1, parseInt(e.target.value, 10) || 1),
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Silver Tier Threshold (Lifetime pts)</label>
                <input
                  type="number"
                  min={10}
                  value={loyaltySettings.tierThresholds.silver}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      tierThresholds: {
                        ...loyaltySettings.tierThresholds,
                        silver: Math.max(10, parseInt(e.target.value, 10) || 10),
                      },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Gold Tier Threshold (Lifetime pts)</label>
                <input
                  type="number"
                  min={20}
                  value={loyaltySettings.tierThresholds.gold}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      tierThresholds: {
                        ...loyaltySettings.tierThresholds,
                        gold: Math.max(20, parseInt(e.target.value, 10) || 20),
                      },
                    })
                  }
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="font-semibold block mb-1 text-[11px]">Bronze Bonus</label>
                  <input
                    type="number"
                    min={0}
                    value={loyaltySettings.tierBonuses.bronze}
                    onChange={(e) =>
                      setLoyaltySettings({
                        ...loyaltySettings,
                        tierBonuses: {
                          ...loyaltySettings.tierBonuses,
                          bronze: Math.max(0, parseInt(e.target.value, 10) || 0),
                        },
                      })
                    }
                    className="w-full h-10 px-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-[11px]">Silver Bonus</label>
                  <input
                    type="number"
                    min={0}
                    value={loyaltySettings.tierBonuses.silver}
                    onChange={(e) =>
                      setLoyaltySettings({
                        ...loyaltySettings,
                        tierBonuses: {
                          ...loyaltySettings.tierBonuses,
                          silver: Math.max(0, parseInt(e.target.value, 10) || 0),
                        },
                      })
                    }
                    className="w-full h-10 px-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1 text-[11px]">Gold Bonus</label>
                  <input
                    type="number"
                    min={0}
                    value={loyaltySettings.tierBonuses.gold}
                    onChange={(e) =>
                      setLoyaltySettings({
                        ...loyaltySettings,
                        tierBonuses: {
                          ...loyaltySettings.tierBonuses,
                          gold: Math.max(0, parseInt(e.target.value, 10) || 0),
                        },
                      })
                    }
                    className="w-full h-10 px-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={loyaltySettings.pointsExpiryEnabled}
                  onChange={(e) =>
                    setLoyaltySettings({
                      ...loyaltySettings,
                      pointsExpiryEnabled: e.target.checked,
                    })
                  }
                  className="rounded text-emerald-600"
                />
                <span>Enable automatic points expiry (default off)</span>
              </label>

              {loyaltySettings.pointsExpiryEnabled && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold">Expire unused points after (days):</span>
                  <input
                    type="number"
                    min={1}
                    value={loyaltySettings.pointsExpiryDays}
                    onChange={(e) =>
                      setLoyaltySettings({
                        ...loyaltySettings,
                        pointsExpiryDays: Math.max(1, parseInt(e.target.value, 10) || 365),
                      })
                    }
                    className="w-24 h-9 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSavingSettings}
                className="py-2.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition"
              >
                {isSavingSettings ? 'Saving...' : 'Save Loyalty Settings'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 5. ANNOUNCEMENTS TAB WITH EXPIRY (PHASE 2) */}
      {activeTab === 'announcements' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              System Announcements
            </h2>
            <button
              onClick={() => setShowAncModal(true)}
              className="py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{t.broadcastToChains}</span>
            </button>
          </div>

          <div className="space-y-3">
            {announcements.map((a) => (
              <div
                key={a.id}
                className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    {a.priority === 'urgent' && (
                      <span className="text-[10px] font-bold text-rose-700 bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 rounded-full">
                        Urgent
                      </span>
                    )}
                    <span>{a.title}</span>
                  </h3>
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                    <span>Created: {new Date(a.createdAt).toLocaleDateString()}</span>
                    {a.expiryDate && (
                      <span className="text-amber-600 font-bold">
                        (Expires: {new Date(a.expiryDate).toLocaleDateString()})
                      </span>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {a.message}
                </p>
                <p className="text-[11px] text-slate-400">
                  Target: {a.targetSupermarketId ? 'Selected Chain' : 'All Supermarkets & Branches'}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6. SUPPORT & COMPLAINTS INBOX (PHASE 2 CATEGORIZED & FILTERABLE) */}
      {activeTab === 'support' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {t.supportInbox}
              </h2>
              <p className="text-xs text-slate-500">
                Shoppers, staff and owners requests categorized with live resolution status.
              </p>
            </div>

            {/* Filter Bar: Status & Category & Aggregate Feedback Export */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ticketCategoryFilter}
                onChange={(e) => setTicketCategoryFilter(e.target.value)}
                aria-label="Filter category"
                className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
              >
                <option value="all">All Categories</option>
                <option value="feedback">{t.adminFeedbackTab}</option>
                <option value="password_reset">{t.catPasswordReset}</option>
                <option value="scanner">{t.catScanner}</option>
                <option value="pricing">{t.catPricing}</option>
                <option value="stock">{t.catStock}</option>
                <option value="cashier">{t.catCashier}</option>
                <option value="app_issue">{t.catAppIssue}</option>
                <option value="other">{t.catOther}</option>
              </select>

              <select
                value={ticketStatusFilter}
                onChange={(e) => setTicketStatusFilter(e.target.value)}
                aria-label="Filter status"
                className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
              >
                <option value="all">All Statuses</option>
                <option value="open">{t.statusOpen}</option>
                <option value="verified">{t.statusVerified}</option>
                <option value="completed">{t.statusCompleted}</option>
                <option value="rejected">{t.statusRejected}</option>
                <option value="in_progress">{t.statusInProgress}</option>
                <option value="resolved">{t.statusResolved}</option>
              </select>

              <button
                type="button"
                onClick={handleExportFeedbackAggregates}
                className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.exportFeedbackAggregates}</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {filteredTickets.length === 0 && (
              <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                No support requests match the selected filters.
              </div>
            )}

            {filteredTickets.map((tkt) => {
              const resetDetails = tkt.category === 'password_reset' ? tkt.passwordResetDetails : undefined;
              const onceGenerated = generatedResetPasswords[tkt.id];
              const actionErr = supportActionError[tkt.id];
              const phoneChecked = Boolean(resetDetails?.identityChecked?.phoneConfirmed);
              const secondaryChecked = Boolean(resetDetails?.identityChecked?.lastPurchaseOrPointsConfirmed);
              const isResetActionable = tkt.status !== 'completed' && tkt.status !== 'rejected';

              return (
                <div
                  key={tkt.id}
                  className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          tkt.status === 'resolved' || tkt.status === 'completed'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : tkt.status === 'verified'
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                            : tkt.status === 'rejected'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            : tkt.status === 'in_progress'
                            ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {tkt.status}
                      </span>
                      <span className="text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full">
                        {tkt.category === 'password_reset' ? 'Password reset' : `Category: ${tkt.category}`}
                      </span>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        {tkt.subject}
                      </h4>
                    </div>
                    <span className="text-[11px] text-slate-400 font-mono">
                      {new Date(tkt.createdAt).toLocaleString()}
                    </span>
                  </div>

                  {resetDetails ? (
                    <div className="space-y-3 text-xs">
                      {/* Submitted Request Details */}
                      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-1.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Entered Name</span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {resetDetails.requestedFullName}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Entered Email / Phone</span>
                            <span className="font-mono text-slate-800 dark:text-slate-200 break-all">
                              {resetDetails.requestedIdentifier}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Sign-In Portal</span>
                            <span className="capitalize font-semibold text-slate-800 dark:text-slate-200">
                              {resetDetails.portalRequested}
                            </span>
                          </div>
                        </div>
                        {resetDetails.note && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                            <strong>Note:</strong> {resetDetails.note}
                          </p>
                        )}
                      </div>

                      {/* Admin-Only Account Match + Masked Contacts & Verification Hints */}
                      <div
                        className={`p-3.5 rounded-2xl border space-y-1.5 ${
                          resetDetails.matchedAccount
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/80'
                            : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-[11px] font-bold ${
                              resetDetails.matchedAccount
                                ? 'text-emerald-800 dark:text-emerald-300'
                                : 'text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {resetDetails.matchedAccount
                              ? `Matching Account Found (${resetDetails.matchedRole}${
                                  resetDetails.matchedSupermarketName ? ` · ${resetDetails.matchedSupermarketName}` : ''
                                })`
                              : 'No Matching Non-Admin Account Found'}
                          </span>
                          {resetDetails.matchedAccount && (
                            <span className="text-[11px] font-mono text-slate-700 dark:text-slate-300">
                              {resetDetails.maskedEmail || '—'} · {resetDetails.maskedPhone || '—'}
                            </span>
                          )}
                        </div>

                        {resetDetails.matchedAccount && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1 pt-1">
                            <span>
                              <strong>Points Balance:</strong> {resetDetails.identityHintPointsBalance ?? 0} pts
                            </span>
                            <span>
                              <strong>Last Purchase:</strong> {resetDetails.identityHintLastPurchase || 'No completed carts'}
                            </span>
                          </div>
                        )}
                      </div>

                      {actionErr && (
                        <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-700 dark:text-rose-300">
                          {actionErr}
                        </div>
                      )}

                      {/* Generated Once-Only Temporary Password Display */}
                      {onceGenerated && (
                        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 space-y-2">
                          <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                            {t.tempPasswordOneTimeWarning}
                          </p>
                          <div className="p-3 rounded-xl bg-slate-900 text-emerald-300 font-mono text-sm flex items-center justify-between gap-2">
                            <span className="break-all select-all">{onceGenerated.tempPassword}</span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(onceGenerated.tempPassword);
                                setCopiedTicketPassId(tkt.id);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-sans font-semibold flex items-center gap-1 shrink-0"
                            >
                              {copiedTicketPassId === tkt.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedTicketPassId === tkt.id ? t.passwordCopied : t.copyPassword}</span>
                            </button>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                            <span>Expires: {new Date(onceGenerated.expiresAt).toLocaleString()}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setGeneratedResetPasswords((prev) => {
                                  const next = { ...prev };
                                  delete next[tkt.id];
                                  return next;
                                })
                              }
                              className="font-semibold underline hover:text-slate-900 dark:hover:text-white"
                            >
                              Clear from screen
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Identity Verification Checklist + Actions */}
                      {isResetActionable && (
                        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-3">
                          <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                            Identity Verification Checklist (complete before generating temporary password):
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={phoneChecked}
                                disabled={!resetDetails.matchedAccount || isSupportActionLoading === tkt.id}
                                onChange={() => handleToggleIdentityCheck(tkt, 'phoneConfirmed')}
                                className="rounded text-emerald-600"
                              />
                              <span>Confirmed phone number on call/message</span>
                            </label>
                            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={secondaryChecked}
                                disabled={!resetDetails.matchedAccount || isSupportActionLoading === tkt.id}
                                onChange={() => handleToggleIdentityCheck(tkt, 'lastPurchaseOrPointsConfirmed')}
                                className="rounded text-emerald-600"
                              />
                              <span>Confirmed last purchase or points balance</span>
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {resetDetails.matchedAccount && (
                              <button
                                type="button"
                                disabled={!phoneChecked || !secondaryChecked || isSupportActionLoading === tkt.id}
                                onClick={() => handleGenerateResetTempPassword(tkt)}
                                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 transition"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                                <span>Generate temporary password</span>
                              </button>
                            )}

                            {rejectingTicketId === tkt.id ? (
                              <div className="w-full space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                                <input
                                  type="text"
                                  value={ticketRejectReason}
                                  onChange={(e) => setTicketRejectReason(e.target.value)}
                                  placeholder="Enter reason for rejecting this request..."
                                  className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                                />
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectingTicketId(null);
                                      setTicketRejectReason('');
                                    }}
                                    className="px-3 py-1.5 rounded-lg border text-xs"
                                  >
                                    {t.cancel}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSupportActionLoading === tkt.id}
                                    onClick={() => handleRejectResetRequest(tkt.id)}
                                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                                  >
                                    Confirm Reject
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectingTicketId(tkt.id);
                                  setTicketRejectReason('');
                                }}
                                className="px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold"
                              >
                                Reject
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {tkt.status === 'completed' && !onceGenerated && (
                        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-900 dark:text-emerald-300">
                          Temporary password issued by <strong>{resetDetails.resolvedByName || 'Admin'}</strong>
                          {resetDetails.resolvedAt ? ` on ${new Date(resetDetails.resolvedAt).toLocaleString()}` : ''}.
                          {resetDetails.tempPasswordExpiresAt
                            ? ` Valid until ${new Date(resetDetails.tempPasswordExpiresAt).toLocaleString()}.`
                            : ''}
                        </div>
                      )}

                      {tkt.status === 'rejected' && resetDetails.rejectionReason && (
                        <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[11px] text-rose-900 dark:text-rose-300">
                          <strong>Rejected Reason:</strong> {resetDetails.rejectionReason}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {tkt.category === 'feedback' && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold">
                            <Star className="w-3.5 h-3.5 fill-current" />
                            <span>{tkt.rating ?? 5}/5</span>
                          </span>
                          {tkt.feedbackCategory && (
                            <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 font-bold uppercase text-[10px]">
                              {tkt.feedbackCategory}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleFeedbackRead(tkt.id, !tkt.isRead)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 ${
                              tkt.isRead
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>{tkt.isRead ? t.statusResolved : t.markAsRead}</span>
                          </button>
                        </div>
                      )}
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        "{tkt.message}"
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Submitted by {tkt.userName} ({tkt.userEmail} · {tkt.userPhone})
                      </p>

                      {tkt.reply && (
                        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-900 dark:text-emerald-300 border border-emerald-200">
                          <strong>Admin Reply:</strong> {tkt.reply}
                        </div>
                      )}

                      {!tkt.reply && (
                        <div className="pt-2">
                          {replyTicketId === tkt.id ? (
                            <div className="space-y-2">
                              <textarea
                                rows={2}
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                placeholder="Type reply to user..."
                                className="w-full p-2.5 rounded-xl border text-xs"
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => setReplyTicketId(null)}
                                  className="px-3 py-1.5 rounded-lg border text-xs"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReplyTicket(tkt.id)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                                >
                                  Send Resolution
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setReplyTicketId(tkt.id)}
                              className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Reply
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 7. SYSTEM HEALTH TAB (ZERO SECRETS) */}
      {activeTab === 'health' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-600" />
                <span>{t.systemHealthTitle}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{t.systemHealthDesc}</p>
            </div>
            <button
              type="button"
              onClick={loadSystemHealth}
              disabled={healthLoading}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
              <span>{t.refreshNow}</span>
            </button>
          </div>

          {healthError && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {healthError}
            </div>
          )}

          {healthReport && (
            <>
              {(healthReport.storageWarning ||
                !healthReport.isPersistentStorageLikely ||
                !healthReport.isDbWritable ||
                healthReport.inMemoryOnly) && (
                <div
                  role="alert"
                  className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-400 dark:border-rose-700 text-xs text-rose-950 dark:text-rose-100 flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">{healthReport.storageStatusLabel || t.storageWarningTitle}</p>
                    <p className="mt-0.5 text-rose-900 dark:text-rose-200">
                      {healthReport.storageWarning ||
                        'Storage not persistent: Attach a persistent disk at /var/data or change DB_PATH.'}
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
                  <span className="text-xs text-slate-500">{t.serverUptime}</span>
                  <p className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                    {Math.floor(healthReport.uptimeSeconds / 3600)}h {Math.floor((healthReport.uptimeSeconds % 3600) / 60)}m{' '}
                    {healthReport.uptimeSeconds % 60}s
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono">
                    {t.appVersion}: {healthReport.appVersion} · Node {healthReport.nodeVersion}
                  </p>
                </div>

                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
                  <span className="text-xs text-slate-500">{t.dbSize}</span>
                  <p className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                    {(healthReport.dbSizeBytes / 1024).toFixed(1)} KB
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {t.freeDiskSpace}:{' '}
                    <span className="font-mono">
                      {healthReport.freeDiskBytes !== null
                        ? `${(healthReport.freeDiskBytes / (1024 * 1024)).toFixed(0)} MB`
                        : '—'}
                    </span>{' '}
                    · {healthReport.storageStatusLabel || (healthReport.isPersistentStorageLikely ? 'Persistent storage' : 'Storage not persistent')} ({healthReport.isDbWritable ? 'Writable' : 'In-memory'})
                  </p>
                </div>

                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
                  <span className="text-xs text-slate-500">{t.lastBackupLabel}</span>
                  <p className="text-sm font-black text-slate-900 dark:text-white">
                    {healthReport.lastBackupStatus === 'disabled'
                      ? 'Disabled'
                      : healthReport.lastBackupAt
                        ? new Date(healthReport.lastBackupAt).toLocaleString()
                        : 'Never'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Status: <strong className="uppercase">{healthReport.lastBackupStatus}</strong> · Stored:{' '}
                    {healthReport.backupCount}/{healthReport.backupKeepCount} (every {healthReport.backupIntervalHours}h)
                  </p>
                </div>

                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-1">
                  <span className="text-xs text-slate-500">{t.activeSessionsCount}</span>
                  <p className="text-xl font-black text-emerald-600 tabular-nums">
                    {healthReport.activeSessionsCount}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {t.errorsLast24h}: <strong className="font-mono">{healthReport.errorsLast24h}</strong>
                  </p>
                </div>

                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-1 sm:col-span-2">
                  <span className="text-xs text-slate-500">{t.emailUsageToday}</span>
                  <p className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                    {healthReport.emailUsageToday} / {healthReport.emailDailyCap}
                  </p>
                </div>

                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-1 sm:col-span-2">
                  <span className="text-xs text-slate-500">{t.aiUsageToday}</span>
                  <p className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                    {healthReport.aiUsageToday} / {healthReport.aiDailyCap}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* 8. BACKUPS & RESTORE TAB */}
      {activeTab === 'backups' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-emerald-600" />
                <span>{t.backupsTitle}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t.backupsDesc} (Every {backupConfig.intervalHours}h · Keep {backupConfig.keepCount})
              </p>
            </div>
            <button
              type="button"
              onClick={handleCreateBackupNow}
              disabled={backupsLoading}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>{t.createBackupBtn}</span>
            </button>
          </div>

          {backupNotice && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-semibold ${
                backupNotice.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
              }`}
            >
              {backupNotice.text}
            </div>
          )}

          {/* Download Security Warning Confirmation */}
          {pendingDownloadFilename && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-3">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{t.downloadBackupWarning}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDownloadFilename(null)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmDownloadBackup(pendingDownloadFilename)}
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {t.downloadBackupBtn}: {pendingDownloadFilename}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Existing Backups List */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
            {backupsList.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No backup files created yet.</div>
            ) : (
              backupsList.map((b) => (
                <div key={b.filename} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-mono font-bold text-slate-900 dark:text-white">{b.filename}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {(b.sizeBytes / 1024).toFixed(1)} KB · {new Date(b.createdAt).toLocaleString()}
                      {b.reason ? ` · ${b.reason}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDownloadFilename(b.filename)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.downloadBackupBtn}</span>
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Restore from Backup Form */}
          <form
            onSubmit={handleRestoreBackupSubmit}
            className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 shadow-xs space-y-4 text-xs"
          >
            <div className="flex items-start gap-2.5 text-rose-700 dark:text-rose-300">
              <UploadCloud className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold">{t.restoreBackupBtn}</h3>
                <p className="text-[11px] mt-0.5">{t.restoreBackupWarning}</p>
              </div>
            </div>

            <div className="space-y-2">
              <input
                type="file"
                accept=".json,application/json"
                aria-label={t.restoreBackupBtn}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setRestoreFileName(file.name);
                  const reader = new FileReader();
                  reader.onload = () => {
                    setRestoreJsonText(typeof reader.result === 'string' ? reader.result : '');
                  };
                  reader.readAsText(file);
                }}
                className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200"
              />
              {restoreFileName && (
                <p className="text-[11px] font-mono text-emerald-600">Selected: {restoreFileName}</p>
              )}
            </div>

            <div>
              <label className="font-semibold block mb-1">{t.restoreConfirmPasswordLabel}</label>
              <input
                type="password"
                required
                value={restorePassword}
                onChange={(e) => setRestorePassword(e.target.value)}
                className="w-full max-w-sm h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={isRestoringBackup || !restoreJsonText.trim() || !restorePassword}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs"
            >
              {isRestoringBackup ? 'Restoring...' : t.restoreBackupBtn}
            </button>
          </form>
        </div>
      )}

      {/* 9. AUDIT LOG TAB */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Platform-Wide Audit Trail
          </h2>

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
            {auditLogs.map((log) => (
              <div key={log.id} className="p-4 flex items-start justify-between text-xs gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white font-mono text-[11px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                      {log.action}
                    </span>
                    <span className="text-slate-500">{log.userName} ({log.userRole})</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 mt-1">{log.details}</p>
                </div>
                <span className="text-[11px] text-slate-400 whitespace-nowrap font-mono shrink-0">
                  {new Date(log.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Broadcast Announcement with Optional Expiry Date */}
      {showAncModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t.broadcastToChains}
              </h3>
              <button
                type="button"
                onClick={() => setShowAncModal(false)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleCreateAnnouncement} className="space-y-3">
                <div>
                  <label className="text-xs font-semibold block mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={newAnc.title}
                    onChange={(e) => setNewAnc({ ...newAnc, title: e.target.value })}
                    placeholder="e.g. Scheduled Network Maintenance"
                    className="w-full h-10 px-3 rounded-xl border text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Message</label>
                  <textarea
                    rows={3}
                    required
                    value={newAnc.message}
                    onChange={(e) => setNewAnc({ ...newAnc, message: e.target.value })}
                    placeholder="Enter broadcast message details..."
                    className="w-full p-3 rounded-xl border text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Target Chain</label>
                  <select
                    value={newAnc.targetSmId}
                    onChange={(e) => setNewAnc({ ...newAnc, targetSmId: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border text-xs"
                  >
                    <option value="">All Supermarkets &amp; Branches</option>
                    {supermarkets.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>

                {/* Phase 2: Expiry Date */}
                <div>
                  <label className="text-xs font-semibold block mb-1">{t.announcementExpiry}</label>
                  <input
                    type="date"
                    value={newAnc.expiryDate}
                    onChange={(e) => setNewAnc({ ...newAnc, expiryDate: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAncModal(false)}
                    className="flex-1 py-2.5 rounded-xl border text-xs font-semibold"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Broadcast
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Update Single System Admin Email & Password */}
      {showAccountModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  Single System Admin Credentials
                </h3>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  1 Account Only
                </span>
                <button
                  type="button"
                  onClick={() => setShowAccountModal(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4">

            {acctStatus && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  acctStatus.type === 'error'
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {acctStatus.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{acctStatus.text}</span>
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAcctStatus(null);
                if (acctNewPassword && acctNewPassword.length < 8) {
                  setAcctStatus({ type: 'error', text: 'New password must be at least 8 characters long.' });
                  return;
                }
                if (acctNewPassword && acctNewPassword !== acctConfirmPassword) {
                  setAcctStatus({ type: 'error', text: 'New passwords do not match.' });
                  return;
                }
                setIsUpdatingAcct(true);
                try {
                  const res = await fetch('/api/admin/account', {
                    method: 'PUT',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      currentPassword: acctCurrentPassword,
                      newEmail: acctEmail,
                      name: acctName,
                      ...(acctNewPassword ? { newPassword: acctNewPassword } : {}),
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setAcctStatus({ type: 'error', text: data.error || 'Failed to update credentials.' });
                  } else {
                    await reloadUser();
                    await loadAdminData();
                    setAcctCurrentPassword('');
                    setAcctNewPassword('');
                    setAcctConfirmPassword('');
                    setAcctStatus({ type: 'success', text: data.message || 'Credentials updated successfully.' });
                  }
                } catch (err: any) {
                  setAcctStatus({ type: 'error', text: err?.message || 'Network error.' });
                } finally {
                  setIsUpdatingAcct(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="text-xs font-semibold block mb-1">Admin Sign-In Email</label>
                <input
                  type="email"
                  required
                  value={acctEmail}
                  onChange={(e) => setAcctEmail(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  value={acctName}
                  onChange={(e) => setAcctName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">Current Password *</label>
                <input
                  type="password"
                  required
                  value={acctCurrentPassword}
                  onChange={(e) => setAcctCurrentPassword(e.target.value)}
                  placeholder="Enter current password to confirm changes"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1">New Password (optional, min 8 chars)</label>
                <input
                  type="password"
                  value={acctNewPassword}
                  onChange={(e) => setAcctNewPassword(e.target.value)}
                  placeholder="Leave blank to keep current password"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
              {acctNewPassword && (
                <div>
                  <label className="text-xs font-semibold block mb-1">Confirm New Password *</label>
                  <input
                    type="password"
                    required
                    value={acctConfirmPassword}
                    onChange={(e) => setAcctConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAccountModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingAcct}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {isUpdatingAcct ? 'Saving...' : 'Save Credentials'}
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Admin Password Reset Helper for Shoppers & Shops */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-5 h-5 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                    Reset Account Password
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {resetTarget.name} · {resetTarget.roleLabel} ({resetTarget.subtitle})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4">

            {resetStatus && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  resetStatus.type === 'error'
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {resetStatus.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{resetStatus.text}</span>
              </div>
            )}

            {resetGeneratedPassword && (
              <div className="p-3 rounded-2xl bg-slate-900 text-white space-y-2">
                <p className="text-[11px] text-slate-300">
                  One-time generated password (existing sessions revoked &amp; any account lock cleared):
                </p>
                <div className="flex items-center justify-between gap-2 bg-slate-800 px-3 py-2 rounded-xl border border-slate-700">
                  <code className="text-sm font-mono font-bold text-emerald-400 select-all">
                    {resetGeneratedPassword}
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(resetGeneratedPassword);
                      setCopiedResetPass(true);
                      setTimeout(() => setCopiedResetPass(false), 2000);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
                  >
                    {copiedResetPass ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedResetPass ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold block mb-1">
                  Set Custom Password (min 8 chars)
                </label>
                <div className="relative">
                  <input
                    type={resetShowPassword ? 'text' : 'password'}
                    value={resetCustomPassword}
                    onChange={(e) => setResetCustomPassword(e.target.value)}
                    placeholder="Enter new password for this account..."
                    className="w-full h-10 pl-3 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setResetShowPassword(!resetShowPassword)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    aria-label={resetShowPassword ? 'Hide password' : 'Show password'}
                  >
                    {resetShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isResettingPassword || resetCustomPassword.trim().length < 8}
                  onClick={() => handleSubmitAdminResetPassword(false)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white text-xs font-bold transition"
                >
                  Set Password
                </button>
                <button
                  type="button"
                  disabled={isResettingPassword}
                  onClick={() => handleSubmitAdminResetPassword(true)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-bold transition"
                >
                  Generate Temp Password
                </button>
              </div>

              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="w-full py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Close
              </button>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Reject / Cancel Redemption Order with Reason */}
      {rejectModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Reject / Cancel Order {rejectModalOrder.referenceCode}
              </h3>
              <button
                type="button"
                onClick={() => setRejectModalOrder(null)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4">
              <p className="text-xs text-slate-500">
                Cancelling returns {rejectModalOrder.pointsCost.toLocaleString()} points to{' '}
                <strong>{rejectModalOrder.shopperName}</strong> and restores size stock if previously approved.
              </p>
              <textarea
                rows={3}
                required
                value={rejectReasonInput}
                onChange={(e) => setRejectReasonInput(e.target.value)}
                placeholder="Reason for rejection or cancellation..."
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRejectModalOrder(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  disabled={!rejectReasonInput.trim()}
                  onClick={() =>
                    handleUpdateOrderStatus(
                      rejectModalOrder.id,
                      'cancelled',
                      rejectReasonInput.trim()
                    )
                  }
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-45 text-white text-xs font-bold"
                >
                  Confirm Rejection &amp; Refund Points
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Reward Item */}
      {rewardEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {rewardEditor.id ? 'Edit Reward Item' : 'Add New Reward Item'}
              </h3>
              <button
                type="button"
                onClick={() => setRewardEditor(null)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">

            <form onSubmit={handleSaveReward} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Reward Name (EN) *</label>
                  <input
                    type="text"
                    required
                    value={rewardEditor.name}
                    onChange={(e) => setRewardEditor({ ...rewardEditor, name: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Reward Name (SW)</label>
                  <input
                    type="text"
                    value={rewardEditor.nameSw}
                    onChange={(e) => setRewardEditor({ ...rewardEditor, nameSw: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">Description (EN)</label>
                <textarea
                  rows={2}
                  value={rewardEditor.description}
                  onChange={(e) => setRewardEditor({ ...rewardEditor, description: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Description (SW)</label>
                <textarea
                  rows={2}
                  value={rewardEditor.descriptionSw}
                  onChange={(e) => setRewardEditor({ ...rewardEditor, descriptionSw: e.target.value })}
                  className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Points Cost *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={rewardEditor.pointsCost}
                    onChange={(e) =>
                      setRewardEditor({
                        ...rewardEditor,
                        pointsCost: Math.max(1, parseInt(e.target.value, 10) || 1),
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Unit Cost (KES)</label>
                  <input
                    type="number"
                    min={0}
                    value={rewardEditor.unitCostKes}
                    onChange={(e) =>
                      setRewardEditor({
                        ...rewardEditor,
                        unitCostKes: Math.max(0, parseInt(e.target.value, 10) || 0),
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Status</label>
                  <select
                    value={rewardEditor.status}
                    onChange={(e) =>
                      setRewardEditor({
                        ...rewardEditor,
                        status: e.target.value as 'active' | 'hidden',
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="active">Active</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">Image Path / URL</label>
                <input
                  type="text"
                  value={rewardEditor.imageUrl}
                  onChange={(e) => setRewardEditor({ ...rewardEditor, imageUrl: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Colours (comma-separated)</label>
                  <input
                    type="text"
                    value={rewardEditor.colorsText}
                    onChange={(e) => setRewardEditor({ ...rewardEditor, colorsText: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Sizes (comma-separated)</label>
                  <input
                    type="text"
                    value={rewardEditor.sizesText}
                    onChange={(e) => setRewardEditor({ ...rewardEditor, sizesText: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1.5">Stock Count Per Size</label>
                <div className="flex flex-wrap gap-2">
                  {rewardEditor.sizesText
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((sz) => (
                      <div key={sz} className="w-20">
                        <span className="text-[10px] font-bold text-slate-500 block mb-0.5">{sz}</span>
                        <input
                          type="number"
                          min={0}
                          value={rewardEditor.stockBySize[sz] ?? 0}
                          onChange={(e) =>
                            setRewardEditor({
                              ...rewardEditor,
                              stockBySize: {
                                ...rewardEditor.stockBySize,
                                [sz]: Math.max(0, parseInt(e.target.value, 10) || 0),
                              },
                            })
                          }
                          className="w-full h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                        />
                      </div>
                    ))}
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRewardEditor(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  Save Reward
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Admin Supermarket Application Review */}
      {reviewDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4 animate-in fade-in motion-reduce:animate-none">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    {reviewDetail.name} ({reviewDetail.code})
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                    {reviewDetail.status === 'needs_info' ? t.statusNeedsInfo : reviewDetail.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {reviewDetail.registeredBusinessName || reviewDetail.name} · Applied{' '}
                  {new Date(reviewDetail.applicationDate || reviewDetail.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewDetail(null)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-5 text-xs">
              {reviewError && (
                <div role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{reviewError}</span>
                </div>
              )}
              {reviewSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                  <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{reviewSuccess}</span>
                </div>
              )}

              {reviewDetail.sensitiveDataPurgedAt && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
                  {t.sensitivePurgedNotice}
                </div>
              )}

              {/* Duplicate & Location Warnings */}
              {(reviewDetail.duplicateWarnings?.length > 0 ||
                reviewDetail.locationFlagOutsideKenya ||
                reviewDetail.locationFlagDuplicate) && (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                    <AlertOctagon className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>{t.duplicateWarningsTitle}</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-amber-900 dark:text-amber-200">
                    {reviewDetail.locationFlagOutsideKenya && (
                      <li className="font-bold text-rose-700 dark:text-rose-300">{t.flagOutsideKenya}</li>
                    )}
                    {reviewDetail.locationFlagDuplicate && (
                      <li className="font-bold">{t.flagDuplicateLocation}</li>
                    )}
                    {(reviewDetail.duplicateWarnings || []).map((dw, idx) => (
                      <li key={idx}>{dw.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Business & Authorised Person Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                  <h4 className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                    {t.applyStepBusiness}
                  </h4>
                  <dl className="space-y-1 text-slate-700 dark:text-slate-300">
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">Registered name:</dt><dd className="font-semibold text-right">{reviewDetail.registeredBusinessName || '—'}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">Type:</dt><dd className="font-semibold text-right">{reviewDetail.businessType || '—'}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">BRS Reg No:</dt><dd className="font-mono font-bold text-right">{reviewDetail.registrationNumber || '—'}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">KRA PIN:</dt><dd className="font-mono font-bold text-right">{reviewDetail.kraPin || '—'}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">Permit No:</dt><dd className="font-mono font-bold text-right">{reviewDetail.permitNumber || '—'}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">Year / Branches:</dt><dd className="font-mono text-right">{reviewDetail.yearStarted || '—'} · {reviewDetail.branchCount || 1} branch(es)</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">Head office:</dt><dd className="text-right">{reviewDetail.headOfficeAddress || '—'}</dd></div>
                  </dl>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                  <h4 className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                    {t.applyStepOwner} &amp; Contact
                  </h4>
                  <dl className="space-y-1 text-slate-700 dark:text-slate-300">
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">Name / Role:</dt><dd className="font-semibold text-right">{reviewDetail.ownerName || '—'} ({reviewDetail.applicantRole || 'owner'})</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">Email:</dt><dd className="font-mono text-right">{reviewDetail.contactEmail}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">Phone:</dt><dd className="font-mono text-right">{reviewDetail.contactPhone}</dd></div>
                    <div className="flex justify-between gap-2"><dt className="text-slate-500">ID / Passport (masked):</dt><dd className="font-mono font-bold text-right">{reviewDetail.nationalIdMasked || '—'}</dd></div>
                  </dl>

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isSubmittingReview || Boolean(reviewDetail.emailVerified)}
                      onClick={() => handleVerifyContact({ emailVerified: true })}
                      className="min-h-10 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Mail className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{reviewDetail.emailVerified ? t.emailConfirmedBadge : t.markEmailConfirmedBtn}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSubmittingReview || reviewDetail.phoneVerificationStatus === 'verified'}
                      onClick={() => handleVerifyContact({ phoneVerificationStatus: 'verified' })}
                      className="min-h-10 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Phone className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        {reviewDetail.phoneVerificationStatus === 'verified'
                          ? t.phoneVerifiedBadge
                          : t.markPhoneVerifiedBtn}
                      </span>
                    </button>
                  </div>
                  {!reviewDetail.emailConfirmationProviderConfigured && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      Email provider not configured — confirm email manually or via admin check above.
                    </p>
                  )}
                </div>
              </div>

              {/* Branch Location Review */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                    <MapPin className="w-4 h-4 text-emerald-600" />
                    <span>{t.applyStepLocation}: {reviewDetail.firstBranchName || reviewDetail.name}</span>
                  </div>
                  {typeof reviewDetail.latitude === 'number' && typeof reviewDetail.longitude === 'number' && (
                    <a
                      href={buildOpenStreetMapUrl(reviewDetail.latitude, reviewDetail.longitude)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                    >
                      <span>{t.openInMapLink}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
                <p className="text-slate-600 dark:text-slate-300">
                  {reviewDetail.streetAddress ? `${reviewDetail.streetAddress}, ` : ''}{reviewDetail.city || '—'}
                </p>
                {typeof reviewDetail.latitude === 'number' && typeof reviewDetail.longitude === 'number' ? (
                  <p className="font-mono text-slate-800 dark:text-slate-100">
                    Coordinates: {reviewDetail.latitude}, {reviewDetail.longitude}
                    {typeof reviewDetail.locationAccuracyM === 'number' ? ` · Accuracy: ±${reviewDetail.locationAccuracyM} m` : ''}
                    {reviewDetail.locationSource ? ` · Source: ${reviewDetail.locationSource}` : ''}
                  </p>
                ) : (
                  <p className="text-amber-700 dark:text-amber-300 font-semibold">{t.locationNotVerifiedLabel}</p>
                )}
              </div>

              {/* Uploaded Documents */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                <h4 className="font-bold text-slate-900 dark:text-white">{t.uploadedDocsTitle}</h4>
                {(reviewDetail.applicationDocuments || []).length === 0 ? (
                  <p className="text-slate-500">No documents uploaded with this application.</p>
                ) : (
                  <div className="space-y-2">
                    {(reviewDetail.applicationDocuments || []).map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">{doc.originalName}</p>
                          <p className="text-[10px] text-slate-500 font-mono">
                            {doc.type} · {doc.mimeType} · {(doc.sizeBytes / 1024).toFixed(1)} KB
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={downloadingDocId === doc.id}
                          onClick={() => handleDownloadApplicationDoc(doc.id, doc.originalName)}
                          className="min-h-10 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{downloadingDocId === doc.id ? '...' : t.downloadDocBtn}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 6-Item Verification Checklist */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-900 dark:text-white">{t.checklistSectionTitle}</h4>
                  <button
                    type="button"
                    disabled={isSubmittingReview}
                    onClick={handleSaveChecklist}
                    className="min-h-10 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold"
                  >
                    {t.saveChecklistBtn}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      ['businessRegistrationSeen', t.chkRegSeen],
                      ['kraPinSeen', t.chkKraSeen],
                      ['permitSeen', t.chkPermitSeen],
                      ['phoneCalled', t.chkPhoneCalled],
                      ['emailConfirmed', t.chkEmailConfirmed],
                      ['locationChecked', t.chkLocationChecked],
                    ] as Array<[keyof VerificationChecklist, string]>
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2.5 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={reviewChecklist[key]}
                        onChange={() =>
                          setReviewChecklist((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                        className="w-4 h-4 rounded text-emerald-600"
                      />
                      <span className="font-medium text-slate-800 dark:text-slate-200">{label}</span>
                    </label>
                  ))}
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Admin review notes (internal)
                  </label>
                  <textarea
                    rows={2}
                    value={reviewAdminNotes}
                    onChange={(e) => setReviewAdminNotes(e.target.value)}
                    placeholder="Record verification call notes, certificate match checks..."
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Approval Override / Needs Info / Rejection Controls */}
              <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    {t.overrideReasonLabel}
                  </label>
                  <input
                    type="text"
                    value={reviewOverrideReason}
                    onChange={(e) => setReviewOverrideReason(e.target.value)}
                    placeholder={t.overrideReasonPlaceholder}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    {t.needsInfoMessageLabel} / {t.rejectReasonLabel}
                  </label>
                  <textarea
                    rows={2}
                    value={reviewStatusNote}
                    onChange={(e) => setReviewStatusNote(e.target.value)}
                    placeholder="Message sent when requesting more info or rejecting..."
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isSubmittingReview}
                    onClick={() => handleReviewDecision('active')}
                    className="min-h-11 flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold"
                  >
                    {t.approveSupermarket}
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingReview}
                    onClick={() => handleReviewDecision('needs_info')}
                    className="min-h-11 flex-1 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-bold"
                  >
                    {t.requestMoreInfoBtn}
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingReview}
                    onClick={() => handleReviewDecision('rejected')}
                    className="min-h-11 flex-1 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold"
                  >
                    {t.rejectApplicationBtn}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
