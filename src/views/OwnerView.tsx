// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../utils/i18n';
import { PortalBackgroundImage } from '../components/PortalBackgroundImage';
import { PilotInsightsPanel } from '../components/PilotInsightsPanel';
import {
  Branch,
  BranchOpeningHours,
  BranchHolidayClosure,
  OwnerCartAuditReport,
  WeekdayKey,
  User,
  Promotion,
  AuditLog,
  StaffPermissions,
  StaffPreset,
  STAFF_PRESETS,
  Announcement,
  ProductIssueAlert,
  CsvImportPreviewResponse,
  Coupon,
  CouponType,
} from '../types';
import {
  Store,
  Users,
  Package,
  Tag,
  BarChart3,
  History,
  Plus,
  AlertTriangle,
  Upload,
  Download,
  CheckCircle2,
  Shield,
  Search,
  Megaphone,
  Check,
  Calendar,
  Layers,
  MapPin,
  TrendingUp,
  DollarSign,
  ShoppingCart,
  X,
  KeyRound,
  Copy,
  AlertOctagon,
  FileWarning,
  Eye,
  ExternalLink,
  Edit3,
  Trash2,
  Pause,
  Play,
  Clock,
  Sliders,
} from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { OwnerAnalyticsSection } from '../components/OwnerAnalyticsSection';
import { BranchLocationPicker, BranchLocationValue } from '../components/BranchLocationPicker';
import { buildOpenStreetMapUrl } from '../utils/supermarketValidation';
import {
  WEEKDAY_ORDER,
  BRANCH_SERVICE_PRESETS,
  createDefaultOpeningHours,
} from '../utils/storeHours';

export type OwnerTab =
  | 'branches'
  | 'staff'
  | 'catalogue'
  | 'issues'
  | 'promotions'
  | 'analytics'
  | 'reports'
  | 'audit';

interface OwnerViewProps {
  requestedTabNonce?: { tab: OwnerTab; nonce: number } | null;
}

export const OwnerView: React.FC<OwnerViewProps> = ({ requestedTabNonce }) => {
  const { user, supermarket, token } = useAuth();
  const { t, language } = useTranslation();

  const [activeTab, setActiveTab] = useState<OwnerTab>('branches');

  useEffect(() => {
    if (requestedTabNonce) {
      setActiveTab(requestedTabNonce.tab);
    }
  }, [requestedTabNonce]);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [staff, setStaff] = useState<User[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [lowStockCount, setLowStockCount] = useState<number>(0);

  // Product Issue Alerts ("Needs attention") state
  const [productIssues, setProductIssues] = useState<ProductIssueAlert[]>([]);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [issueBranchFilter, setIssueBranchFilter] = useState('');
  const [issueActionError, setIssueActionError] = useState<string | null>(null);
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [productForm, setProductForm] = useState({
    barcode: '',
    name: '',
    brand: '',
    category: 'General',
    basePrice: '',
    branchId: '',
    branchPrice: '',
    stock: '50',
    lowStockThreshold: '10',
    aisle: '',
    shelf: '',
  });
  const [productFormError, setProductFormError] = useState<string | null>(null);
  const [isSavingProduct, setIsSavingProduct] = useState(false);

  // Staff Activity Log filters
  const [auditBranchFilter, setAuditBranchFilter] = useState('');
  const [auditStartDate, setAuditStartDate] = useState('');
  const [auditEndDate, setAuditEndDate] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [ownerAuditLogs, setOwnerAuditLogs] = useState<Array<AuditLog & { branchName?: string }>>([]);

  // Reports state
  const [reportsData, setReportsData] = useState<any>(null);
  const [reportBranchFilter, setReportBranchFilter] = useState<string>('');
  const [reportDateRange, setReportDateRange] = useState<'all' | 'today' | '7days' | '30days'>('all');
  const [reportsLoading, setReportsLoading] = useState(false);

  // Filter/search
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');

  // Modals state
  const [showAddBranchModal, setShowAddBranchModal] = useState(false);
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);
  const [addStaffError, setAddStaffError] = useState<string | null>(null);
  const [editingStaffMember, setEditingStaffMember] = useState<User | null>(null);
  const [showAddPromoModal, setShowAddPromoModal] = useState(false);
  const [addPromoError, setAddPromoError] = useState<string | null>(null);
  const [showCsvImportModal, setShowCsvImportModal] = useState(false);
  const [showEditPriceStockModal, setShowEditPriceStockModal] = useState<any>(null);
  const [editPriceStockError, setEditPriceStockError] = useState<string | null>(null);
  const [tempPasswordStaff, setTempPasswordStaff] = useState<User | null>(null);
  const [staffTempPassword, setStaffTempPassword] = useState<string | null>(null);
  const [staffTempExpiresAt, setStaffTempExpiresAt] = useState<number | null>(null);
  const [staffTempError, setStaffTempError] = useState<string | null>(null);
  const [isGeneratingStaffTemp, setIsGeneratingStaffTemp] = useState(false);
  const [copiedStaffTemp, setCopiedStaffTemp] = useState(false);
  const [editingBranchLocation, setEditingBranchLocation] = useState<Branch | null>(null);
  const [editBranchLocValue, setEditBranchLocValue] = useState<BranchLocationValue>({
    city: '',
    streetAddress: '',
    latitude: null,
    longitude: null,
    accuracy: null,
    source: null,
    timestamp: null,
  });
  const [editBranchLocError, setEditBranchLocError] = useState<string | null>(null);
  const [isSavingBranchLoc, setIsSavingBranchLoc] = useState(false);

  // Random Cart Audit Settings & Report state
  const [auditSettingsEnabled, setAuditSettingsEnabled] = useState(false);
  const [auditSettingsPercent, setAuditSettingsPercent] = useState<string>('10');
  const [savingAuditSettings, setSavingAuditSettings] = useState(false);
  const [auditSettingsFeedback, setAuditSettingsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [cartAuditReport, setCartAuditReport] = useState<OwnerCartAuditReport | null>(null);
  const [cartAuditLoading, setCartAuditLoading] = useState(false);
  const [cartAuditError, setCartAuditError] = useState<string | null>(null);
  const [releasingLoyaltyCartId, setReleasingLoyaltyCartId] = useState<string | null>(null);

  // Branch Store Info Editor modal state
  const [editingBranchInfo, setEditingBranchInfo] = useState<Branch | null>(null);
  const [branchInfoHours, setBranchInfoHours] = useState<BranchOpeningHours>(() =>
    createDefaultOpeningHours()
  );
  const [branchInfoHolidays, setBranchInfoHolidays] = useState<BranchHolidayClosure[]>([]);
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayLabel, setNewHolidayLabel] = useState('');
  const [branchInfoPhone, setBranchInfoPhone] = useState('');
  const [branchInfoStreet, setBranchInfoStreet] = useState('');
  const [branchInfoCity, setBranchInfoCity] = useState('');
  const [branchInfoServices, setBranchInfoServices] = useState<string[]>([]);
  const [customServiceInput, setCustomServiceInput] = useState('');
  const [branchInfoNoticeEn, setBranchInfoNoticeEn] = useState('');
  const [branchInfoNoticeSw, setBranchInfoNoticeSw] = useState('');
  const [branchInfoFeedback, setBranchInfoFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSavingBranchInfo, setIsSavingBranchInfo] = useState(false);

  // Coupons & Promo Codes state (Owner/Admin only)
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [showCouponModal, setShowCouponModal] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [couponActionError, setCouponActionError] = useState<string | null>(null);
  const [couponFormError, setCouponFormError] = useState<string | null>(null);
  const [isSavingCoupon, setIsSavingCoupon] = useState(false);
  const [couponForm, setCouponForm] = useState<{
    code: string;
    titleEn: string;
    titleSw: string;
    type: CouponType;
    value: string;
    targetBarcode: string;
    branchIds: string[];
    minCartTotalKes: string;
    startDate: string;
    endDate: string;
    maxTotalUses: string;
    maxUsesPerShopper: string;
    status: 'active' | 'paused';
    hiddenCodeOnly: boolean;
  }>({
    code: '',
    titleEn: '',
    titleSw: '',
    type: 'percent_cart',
    value: '10',
    targetBarcode: '',
    branchIds: [],
    minCartTotalKes: '0',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10),
    maxTotalUses: '',
    maxUsesPerShopper: '1',
    status: 'active',
    hiddenCodeOnly: false,
  });

  useBodyScrollLock(
    showAddBranchModal ||
      Boolean(editingBranchLocation) ||
      Boolean(editingBranchInfo) ||
      showAddStaffModal ||
      Boolean(editingStaffMember) ||
      Boolean(showEditPriceStockModal) ||
      Boolean(tempPasswordStaff) ||
      showCsvImportModal ||
      showAddPromoModal ||
      showAddProductModal ||
      showCouponModal
  );

  // Form states
  const [newBranch, setNewBranch] = useState({ name: '', code: '', address: '', phone: '' });
  const [newBranchLoc, setNewBranchLoc] = useState<BranchLocationValue>({
    city: 'Nairobi',
    streetAddress: '',
    latitude: null,
    longitude: null,
    accuracy: null,
    source: null,
    timestamp: null,
  });
  
  // Staff Form state with Presets
  const [staffPreset, setStaffPreset] = useState<StaffPreset>('cashier');
  const [staffPermissions, setStaffPermissions] = useState<StaffPermissions>(STAFF_PRESETS.cashier);
  const [newStaff, setNewStaff] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    branchId: '',
  });

  const [newPromo, setNewPromo] = useState({
    name: '',
    type: 'percent_off' as any,
    discountPercent: 15,
    fixedPrice: 100,
    bundleQuantity: 3,
    bundlePrice: 450,
    productBarcode: '',
    branchId: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10),
  });

  // CSV Import State (2-step preview + validate + import)
  const [csvContent, setCsvContent] = useState('');
  const [csvErrors, setCsvErrors] = useState<any[]>([]);
  const [csvSuccess, setCsvSuccess] = useState<string | null>(null);
  const [csvPreview, setCsvPreview] = useState<CsvImportPreviewResponse | null>(null);
  const [csvPreviewError, setCsvPreviewError] = useState<string | null>(null);
  const [isCsvBusy, setIsCsvBusy] = useState(false);

  // Load announcements
  const loadAnnouncements = async () => {
    try {
      const res = await fetch('/api/announcements', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setAnnouncements(await res.json());
      }
    } catch (e) {}
  };

  const handleMarkAnnouncementRead = async (id: string) => {
    try {
      const res = await fetch(`/api/announcements/${id}/read`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        loadAnnouncements();
      }
    } catch (e) {}
  };

  // Load Product Issue Alerts
  const loadIssues = async (branchOverride?: string) => {
    if (!token) return;
    setIssuesLoading(true);
    setIssueActionError(null);
    try {
      const br = branchOverride !== undefined ? branchOverride : issueBranchFilter;
      const qs = br ? `?branchId=${encodeURIComponent(br)}` : '';
      const res = await fetch(`/api/owner/issues${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setProductIssues(Array.isArray(data?.issues) ? data.issues : []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIssuesLoading(false);
    }
  };

  // Load Owner Staff Activity Logs with filters
  const loadOwnerAuditLogs = async () => {
    if (!token) return;
    setAuditLoading(true);
    try {
      const params = new URLSearchParams();
      if (auditBranchFilter) params.set('branchId', auditBranchFilter);
      if (auditStartDate) params.set('startDate', auditStartDate);
      if (auditEndDate) params.set('endDate', auditEndDate);
      if (auditSearch.trim()) params.set('search', auditSearch.trim());
      const res = await fetch(`/api/owner/audit-logs?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setOwnerAuditLogs(Array.isArray(data?.logs) ? data.logs : []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setAuditLoading(false);
    }
  };

  // Fetch overview & data
  const loadData = async () => {
    try {
      const res = await fetch('/api/owner/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setBranches(data.branches || []);
        setStaff(data.staff || []);
        setAuditLogs(data.auditLogs || []);
        setLowStockCount(data.lowStockCount || 0);
        if (data.auditSettings) {
          setAuditSettingsEnabled(Boolean(data.auditSettings.randomCartAuditEnabled));
          setAuditSettingsPercent(String(data.auditSettings.randomCartAuditPercent ?? 10));
        }
        if (data.branches?.length > 0 && !selectedBranchId) {
          setSelectedBranchId(data.branches[0].id);
        }
      }

      // Fetch promotions & coupons
      const [pRes, cRes] = await Promise.all([
        fetch('/api/owner/promotions', { headers: { Authorization: `Bearer ${token}` } }),
        fetch('/api/owner/coupons', { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (pRes.ok) {
        setPromotions(await pRes.json());
      }
      if (cRes.ok) {
        const cData = await cRes.json();
        setCoupons(Array.isArray(cData) ? cData : []);
      }

      loadAnnouncements();
      loadIssues();
    } catch (e) {
      console.error(e);
    }
  };

  // Load reports with filters
  const loadReports = async () => {
    setReportsLoading(true);
    try {
      let url = `/api/reports?branchId=${reportBranchFilter}`;
      const now = new Date();
      if (reportDateRange === 'today') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
        url += `&startDate=${start}`;
      } else if (reportDateRange === '7days') {
        const start = new Date(Date.now() - 7 * 86400000).toISOString();
        url += `&startDate=${start}`;
      } else if (reportDateRange === '30days') {
        const start = new Date(Date.now() - 30 * 86400000).toISOString();
        url += `&startDate=${start}`;
      }

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setReportsData(await res.json());
      }
    } catch (e) {
      console.error(e);
    } finally {
      setReportsLoading(false);
    }
  };

  const loadCartAudits = async () => {
    if (!token) return;
    setCartAuditLoading(true);
    setCartAuditError(null);
    try {
      const qs = reportBranchFilter ? `?branchId=${encodeURIComponent(reportBranchFilter)}` : '';
      const res = await fetch(`/api/owner/cart-audits${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setCartAuditReport(data);
        if (data.settings) {
          setAuditSettingsEnabled(Boolean(data.settings.randomCartAuditEnabled));
          setAuditSettingsPercent(String(data.settings.randomCartAuditPercent ?? 10));
        }
      } else {
        setCartAuditError(data?.error || 'Could not load cart audit report.');
      }
    } catch {
      setCartAuditError('Network error loading cart audit report.');
    } finally {
      setCartAuditLoading(false);
    }
  };

  const handleSaveAuditSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setAuditSettingsFeedback(null);
    const pctNum = parseInt(auditSettingsPercent, 10);
    if (!Number.isInteger(pctNum) || pctNum < 0 || pctNum > 50) {
      setAuditSettingsFeedback({
        type: 'error',
        text: t.randomAuditPercentHint,
      });
      return;
    }
    setSavingAuditSettings(true);
    try {
      const res = await fetch('/api/owner/audit-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          enabled: auditSettingsEnabled,
          percent: pctNum,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setAuditSettingsFeedback({
          type: 'error',
          text: data?.error || 'Could not save audit settings.',
        });
      } else {
        setAuditSettingsEnabled(Boolean(data.randomCartAuditEnabled));
        setAuditSettingsPercent(String(data.randomCartAuditPercent ?? pctNum));
        setAuditSettingsFeedback({ type: 'success', text: t.auditSettingsSavedMsg });
        await loadCartAudits();
      }
    } catch {
      setAuditSettingsFeedback({ type: 'error', text: 'Network error saving audit settings.' });
    } finally {
      setSavingAuditSettings(false);
    }
  };

  const handleExportCartAuditsCsv = async () => {
    if (!token) return;
    try {
      const qs = reportBranchFilter ? `?branchId=${encodeURIComponent(reportBranchFilter)}` : '';
      const res = await fetch(`/api/owner/cart-audits/csv${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'smartcart_cart_audit_report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (e) {
      console.error('Cart audit CSV export failed:', e);
    }
  };

  const handleReleaseHeldLoyalty = async (cartId: string) => {
    if (!token) return;
    setReleasingLoyaltyCartId(cartId);
    setCartAuditError(null);
    try {
      const res = await fetch(`/api/owner/cart-audits/${cartId}/confirm-loyalty`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCartAuditError(data?.error || 'Could not release held loyalty points.');
      } else {
        await loadCartAudits();
      }
    } catch {
      setCartAuditError('Network error releasing loyalty points.');
    } finally {
      setReleasingLoyaltyCartId(null);
    }
  };

  const openEditBranchInfoModal = (b: Branch) => {
    setEditingBranchInfo(b);
    setBranchInfoFeedback(null);
    const defaults = createDefaultOpeningHours();
    const mergedHours: BranchOpeningHours = { ...defaults };
    if (b.openingHours) {
      for (const day of WEEKDAY_ORDER) {
        if (b.openingHours[day]) {
          mergedHours[day] = {
            open: b.openingHours[day]?.open || defaults[day]!.open,
            close: b.openingHours[day]?.close || defaults[day]!.close,
            closed: Boolean(b.openingHours[day]?.closed),
          };
        }
      }
    }
    setBranchInfoHours(mergedHours);
    setBranchInfoHolidays(Array.isArray(b.holidayClosures) ? b.holidayClosures : []);
    setNewHolidayDate('');
    setNewHolidayLabel('');
    setBranchInfoPhone(b.phone || '');
    setBranchInfoStreet(b.streetAddress || b.address || '');
    setBranchInfoCity(b.city || 'Nairobi');
    setBranchInfoServices(Array.isArray(b.services) ? b.services : []);
    setCustomServiceInput('');
    setBranchInfoNoticeEn(b.noticeEn || '');
    setBranchInfoNoticeSw(b.noticeSw || '');
  };

  const handleSaveBranchInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranchInfo || !token) return;
    setBranchInfoFeedback(null);
    setIsSavingBranchInfo(true);
    try {
      const res = await fetch(`/api/owner/branches/${editingBranchInfo.id}/info`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          openingHours: branchInfoHours,
          holidayClosures: branchInfoHolidays,
          services: branchInfoServices,
          noticeEn: branchInfoNoticeEn.trim(),
          noticeSw: branchInfoNoticeSw.trim(),
          phone: branchInfoPhone.trim(),
          streetAddress: branchInfoStreet.trim(),
          city: branchInfoCity.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setBranchInfoFeedback({ type: 'error', text: data?.error || 'Could not save store info.' });
      } else {
        setBranchInfoFeedback({ type: 'success', text: t.storeInfoSavedMsg });
        setEditingBranchInfo(null);
        await loadData();
      }
    } catch {
      setBranchInfoFeedback({ type: 'error', text: 'Network error saving store info.' });
    } finally {
      setIsSavingBranchInfo(false);
    }
  };

  // Load products for catalogue view
  const loadCatalogue = async () => {
    if (!selectedBranchId && branches.length > 0) return;
    const brId = selectedBranchId || branches[0]?.id;
    if (!brId) return;

    try {
      const res = await fetch(`/api/shopper/branch-products/${brId}`);
      if (res.ok) {
        const data = await res.json();
        setProducts(data.products || []);
      }
    } catch (e) {}
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (activeTab === 'catalogue' && selectedBranchId) {
      loadCatalogue();
    }
  }, [activeTab, selectedBranchId]);

  useEffect(() => {
    if (activeTab === 'issues') {
      loadIssues();
    }
  }, [activeTab, issueBranchFilter]);

  useEffect(() => {
    if (activeTab === 'audit') {
      loadOwnerAuditLogs();
    }
  }, [activeTab, auditBranchFilter, auditStartDate, auditEndDate, auditSearch]);

  useEffect(() => {
    if (activeTab === 'reports') {
      loadReports();
      loadCartAudits();
    }
  }, [activeTab, reportBranchFilter, reportDateRange]);

  // Handle Preset selection
  const handlePresetSelect = (preset: StaffPreset) => {
    setStaffPreset(preset);
    if (preset !== 'custom') {
      setStaffPermissions({ ...STAFF_PRESETS[preset] });
    }
  };

  const handlePermissionToggle = (key: keyof StaffPermissions) => {
    setStaffPreset('custom');
    setStaffPermissions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  // Create Branch Handler
  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/owner/branches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: newBranch.name,
          code: newBranch.code,
          address: newBranch.address || newBranchLoc.streetAddress || newBranchLoc.city,
          streetAddress: newBranchLoc.streetAddress,
          city: newBranchLoc.city || 'Nairobi',
          phone: newBranch.phone,
          latitude: newBranchLoc.latitude,
          longitude: newBranchLoc.longitude,
          locationAccuracyM: newBranchLoc.accuracy,
          locationSource: newBranchLoc.source,
          locationCapturedAt: newBranchLoc.timestamp,
        }),
      });
      if (res.ok) {
        setShowAddBranchModal(false);
        setNewBranch({ name: '', code: '', address: '', phone: '' });
        setNewBranchLoc({
          city: 'Nairobi',
          streetAddress: '',
          latitude: null,
          longitude: null,
          accuracy: null,
          source: null,
          timestamp: null,
        });
        loadData();
      }
    } catch (e) {}
  };

  const openEditBranchLocationModal = (b: Branch) => {
    setEditingBranchLocation(b);
    setEditBranchLocError(null);
    setEditBranchLocValue({
      city: b.city || '',
      streetAddress: b.streetAddress || b.address || '',
      latitude: typeof b.latitude === 'number' ? b.latitude : null,
      longitude: typeof b.longitude === 'number' ? b.longitude : null,
      accuracy: typeof b.locationAccuracyM === 'number' ? b.locationAccuracyM : null,
      source: b.locationSource || null,
      timestamp: b.locationCapturedAt || null,
    });
  };

  const handleSaveBranchLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranchLocation || !token) return;
    setEditBranchLocError(null);
    setIsSavingBranchLoc(true);
    try {
      const clearLocation =
        editBranchLocValue.latitude === null || editBranchLocValue.longitude === null;
      const res = await fetch(`/api/owner/branches/${editingBranchLocation.id}/location`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(
          clearLocation
            ? {
                clearLocation: true,
                city: editBranchLocValue.city,
                streetAddress: editBranchLocValue.streetAddress,
              }
            : {
                latitude: editBranchLocValue.latitude,
                longitude: editBranchLocValue.longitude,
                locationAccuracyM: editBranchLocValue.accuracy,
                locationSource: editBranchLocValue.source || 'manual',
                locationCapturedAt: editBranchLocValue.timestamp || new Date().toISOString(),
                city: editBranchLocValue.city,
                streetAddress: editBranchLocValue.streetAddress,
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setEditBranchLocError(data.error || 'Could not update branch location.');
      } else {
        setEditingBranchLocation(null);
        loadData();
      }
    } catch (err: any) {
      setEditBranchLocError(err?.message || 'Network error.');
    } finally {
      setIsSavingBranchLoc(false);
    }
  };

  // Create Staff Handler with Presets & Permissions
  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddStaffError(null);
    try {
      const res = await fetch('/api/owner/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ...newStaff,
          permissions: staffPermissions,
        }),
      });
      if (res.ok) {
        setAddStaffError(null);
        setShowAddStaffModal(false);
        setNewStaff({
          name: '',
          email: '',
          phone: '',
          password: '',
          branchId: '',
        });
        setStaffPreset('cashier');
        setStaffPermissions(STAFF_PRESETS.cashier);
        loadData();
      } else {
        const err = await res.json().catch(() => null);
        setAddStaffError(err?.error || 'Failed to create staff');
      }
    } catch {
      setAddStaffError('Network error creating staff account.');
    }
  };

  // Update Existing Staff Permissions
  const handleUpdateStaffPermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaffMember) return;
    try {
      const res = await fetch(`/api/owner/staff/${editingStaffMember.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          permissions: staffPermissions,
        }),
      });
      if (res.ok) {
        setEditingStaffMember(null);
        loadData();
      }
    } catch (e) {}
  };

  // Toggle Staff Suspension
  const handleToggleStaffStatus = async (staffMember: User) => {
    const nextStatus = staffMember.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await fetch(`/api/owner/staff/${staffMember.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) loadData();
    } catch (e) {}
  };

  // Generate 24h single-use temporary password for owner's own staff member
  const handleGenerateStaffTempPassword = async () => {
    if (!tempPasswordStaff || !token) return;
    setStaffTempError(null);
    setIsGeneratingStaffTemp(true);
    try {
      const res = await fetch(`/api/owner/staff/${tempPasswordStaff.id}/temp-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setStaffTempError(data.error || 'Could not generate temporary password.');
      } else {
        setStaffTempPassword(data.tempPassword);
        setStaffTempExpiresAt(data.expiresAt || null);
        setCopiedStaffTemp(false);
        loadData();
      }
    } catch (e: any) {
      setStaffTempError(e?.message || 'Network error.');
    } finally {
      setIsGeneratingStaffTemp(false);
    }
  };

  // Save Branch Product Override (Price, Stock & Aisle/Shelf)
  const handleSavePriceStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showEditPriceStockModal) return;
    setEditPriceStockError(null);
    try {
      const res = await fetch('/api/owner/branch-product-override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          branchId: selectedBranchId,
          productId: showEditPriceStockModal.id,
          priceOverride: showEditPriceStockModal.newPrice,
          stock: showEditPriceStockModal.newStock,
          lowStockThresholdOverride: showEditPriceStockModal.newThreshold,
          aisleOverride: showEditPriceStockModal.newAisle,
          shelfOverride: showEditPriceStockModal.newShelf,
        }),
      });
      if (res.ok) {
        setEditPriceStockError(null);
        setShowEditPriceStockModal(null);
        loadCatalogue();
        loadData();
      } else {
        const err = await res.json().catch(() => null);
        setEditPriceStockError(err?.error || 'Permission denied');
      }
    } catch {
      setEditPriceStockError('Network error saving product update.');
    }
  };

  // Export Catalogue CSV
  const handleExportCsv = async () => {
    try {
      const res = await fetch(`/api/owner/products/csv-export?branchId=${selectedBranchId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `smartcart_catalogue_${selectedBranchId || 'branch'}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (e) {
      console.error('CSV export failed:', e);
    }
  };

  // Export Reports CSV with Bearer auth (no window.open)
  const handleExportReportCsv = async (type: 'traffic' | 'products' | 'branches') => {
    if (!token) return;
    let url = `/api/reports/csv?type=${type}&branchId=${reportBranchFilter}`;
    if (reportDateRange === 'today') {
      const start = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
      url += `&startDate=${start}`;
    } else if (reportDateRange === '7days') {
      const start = new Date(Date.now() - 7 * 86400000).toISOString();
      url += `&startDate=${start}`;
    } else if (reportDateRange === '30days') {
      const start = new Date(Date.now() - 30 * 86400000).toISOString();
      url += `&startDate=${start}`;
    }
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `smartcart_${type}_report.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch (e) {
      console.error('CSV export failed:', e);
    }
  };

  // Step 1: Preview & Validate CSV
  const handlePreviewCsv = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCsvErrors([]);
    setCsvSuccess(null);
    setCsvPreviewError(null);
    setCsvPreview(null);
    setIsCsvBusy(true);
    try {
      const res = await fetch('/api/owner/products/csv-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ csvText: csvContent, branchId: selectedBranchId || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCsvPreviewError(data.error || 'Preview failed.');
      } else {
        setCsvPreview(data);
        if (Array.isArray(data.invalidRows)) {
          setCsvErrors(data.invalidRows);
        }
      }
    } catch (err: any) {
      setCsvPreviewError(err?.message || 'Preview failed.');
    } finally {
      setIsCsvBusy(false);
    }
  };

  // Download CSV error report
  const handleDownloadCsvErrorReport = (errorReportCsv: string) => {
    if (!errorReportCsv) return;
    const blob = new Blob([errorReportCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartcart_csv_errors_${selectedBranchId || 'branch'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Step 2: Import CSV Handler (all valid or skipInvalid=true)
  const handleImportCsv = async (skipInvalid = false) => {
    setCsvErrors([]);
    setCsvSuccess(null);
    setCsvPreviewError(null);
    setIsCsvBusy(true);
    try {
      const res = await fetch('/api/owner/products/csv-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          csvText: csvContent,
          branchId: selectedBranchId || undefined,
          skipInvalid,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setCsvSuccess(
          `Imported ${data.importedCount ?? data.totalProcessed} products (${data.createdCount} new, ${data.updatedCount} updated${
            data.skippedCount ? `, ${data.skippedCount} skipped` : ''
          }).`
        );
        setCsvPreview(null);
        loadCatalogue();
        loadData();
      } else {
        if (data.errors) {
          setCsvErrors(data.errors);
        } else {
          setCsvPreviewError(data.error || data.message || 'Import failed');
        }
      }
    } catch (e: any) {
      setCsvPreviewError(e?.message || 'Import failed');
    } finally {
      setIsCsvBusy(false);
    }
  };

  // Create or Update Single Product (Catalogue / Issues "Add product")
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setProductFormError(null);
    setIsSavingProduct(true);
    try {
      const res = await fetch('/api/owner/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          barcode: productForm.barcode.trim(),
          name: productForm.name.trim(),
          brand: productForm.brand.trim() || undefined,
          category: productForm.category.trim() || 'General',
          basePrice: Number(productForm.basePrice),
          branchId: productForm.branchId || selectedBranchId || undefined,
          branchPrice: productForm.branchPrice !== '' ? Number(productForm.branchPrice) : undefined,
          stock: Number(productForm.stock || 50),
          lowStockThreshold: Number(productForm.lowStockThreshold || 10),
          aisle: productForm.aisle.trim(),
          shelf: productForm.shelf.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setProductFormError(data.error || 'Could not save product.');
      } else {
        setShowAddProductModal(false);
        loadCatalogue();
        loadIssues();
        loadData();
      }
    } catch (err: any) {
      setProductFormError(err?.message || 'Network error.');
    } finally {
      setIsSavingProduct(false);
    }
  };

  // Dismiss a product issue alert
  const handleDismissIssue = async (issue: ProductIssueAlert) => {
    if (!token) return;
    setIssueActionError(null);
    try {
      const res = await fetch('/api/owner/issues/dismiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          issueId: issue.id.startsWith('live_') ? undefined : issue.id,
          branchId: issue.branchId,
          barcode: issue.barcode,
          issueType: issue.issueType,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setIssueActionError(d?.error || 'Could not dismiss alert.');
      } else {
        loadIssues();
      }
    } catch {
      setIssueActionError('Network error dismissing alert.');
    }
  };

  // Mark missing-barcode or unmatched-scan issue as Already Added
  const handleMarkIssueAlreadyAdded = async (issue: ProductIssueAlert) => {
    if (!token) return;
    setIssueActionError(null);
    try {
      const res = await fetch('/api/owner/issues/already-added', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          issueId: issue.id.startsWith('live_') ? undefined : issue.id,
          branchId: issue.branchId,
          barcode: issue.barcode,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setIssueActionError(d?.error || 'Could not resolve alert.');
      } else {
        loadIssues();
      }
    } catch {
      setIssueActionError('Network error resolving alert.');
    }
  };

  const openCreateCouponModal = () => {
    setEditingCoupon(null);
    setCouponFormError(null);
    if (products.length === 0) void loadCatalogue();
    setCouponForm({
      code: '',
      titleEn: '',
      titleSw: '',
      type: 'percent_cart',
      value: '10',
      targetBarcode: '',
      branchIds: [],
      minCartTotalKes: '0',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10),
      maxTotalUses: '',
      maxUsesPerShopper: '1',
      status: 'active',
      hiddenCodeOnly: false,
    });
    setShowCouponModal(true);
  };

  const openEditCouponModal = (cp: Coupon) => {
    setEditingCoupon(cp);
    setCouponFormError(null);
    if (products.length === 0) void loadCatalogue();
    setCouponForm({
      code: cp.code,
      titleEn: cp.titleEn,
      titleSw: cp.titleSw,
      type: cp.type,
      value: String(cp.value),
      targetBarcode: cp.targetBarcode || '',
      branchIds: Array.isArray(cp.branchIds) ? cp.branchIds : [],
      minCartTotalKes: String(cp.minCartTotalKes ?? 0),
      startDate: cp.startDate ? cp.startDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
      endDate: cp.endDate ? cp.endDate.slice(0, 10) : new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 10),
      maxTotalUses: cp.maxTotalUses !== null && cp.maxTotalUses !== undefined ? String(cp.maxTotalUses) : '',
      maxUsesPerShopper: cp.maxUsesPerShopper !== null && cp.maxUsesPerShopper !== undefined ? String(cp.maxUsesPerShopper) : '',
      status: cp.status,
      hiddenCodeOnly: Boolean(cp.hiddenCodeOnly),
    });
    setShowCouponModal(true);
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setCouponFormError(null);
    setIsSavingCoupon(true);
    try {
      const payload = {
        code: couponForm.code.trim().toUpperCase(),
        titleEn: couponForm.titleEn.trim(),
        titleSw: couponForm.titleSw.trim(),
        type: couponForm.type,
        value: Number(couponForm.value),
        targetBarcode: couponForm.type === 'percent_product' ? couponForm.targetBarcode.trim() : undefined,
        branchIds: couponForm.branchIds.length > 0 ? couponForm.branchIds : null,
        minCartTotalKes: Number(couponForm.minCartTotalKes || 0),
        startDate: new Date(`${couponForm.startDate}T00:00:00.000Z`).toISOString(),
        endDate: new Date(`${couponForm.endDate}T23:59:59.999Z`).toISOString(),
        maxTotalUses: couponForm.maxTotalUses.trim() === '' ? null : Number(couponForm.maxTotalUses),
        maxUsesPerShopper: couponForm.maxUsesPerShopper.trim() === '' ? null : Number(couponForm.maxUsesPerShopper),
        status: couponForm.status,
        hiddenCodeOnly: couponForm.hiddenCodeOnly,
      };
      const url = editingCoupon ? `/api/owner/coupons/${editingCoupon.id}` : '/api/owner/coupons';
      const method = editingCoupon ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCouponFormError(data?.error || 'Could not save coupon.');
      } else {
        setShowCouponModal(false);
        setEditingCoupon(null);
        await loadData();
      }
    } catch {
      setCouponFormError('Network error saving coupon.');
    } finally {
      setIsSavingCoupon(false);
    }
  };

  const handleToggleCouponStatus = async (cp: Coupon) => {
    if (!token) return;
    setCouponActionError(null);
    const nextStatus = cp.status === 'active' ? 'paused' : 'active';
    try {
      const res = await fetch(`/api/owner/coupons/${cp.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCouponActionError(data?.error || 'Could not update coupon status.');
      } else {
        await loadData();
      }
    } catch {
      setCouponActionError('Network error updating coupon.');
    }
  };

  const handleDeleteCoupon = async (cp: Coupon) => {
    if (!token) return;
    setCouponActionError(null);
    try {
      const res = await fetch(`/api/owner/coupons/${cp.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setCouponActionError(data?.error || 'Could not delete coupon.');
      } else {
        await loadData();
      }
    } catch {
      setCouponActionError('Network error deleting coupon.');
    }
  };

  // Export Owner Staff Activity Log CSV
  const handleExportOwnerAuditCsv = async () => {
    if (!token) return;
    try {
      const params = new URLSearchParams();
      if (auditBranchFilter) params.set('branchId', auditBranchFilter);
      if (auditStartDate) params.set('startDate', auditStartDate);
      if (auditEndDate) params.set('endDate', auditEndDate);
      if (auditSearch.trim()) params.set('search', auditSearch.trim());
      const res = await fetch(`/api/owner/audit-logs/csv?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smartcart_staff_activity.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Owner audit CSV export failed:', e);
    }
  };

  // Create Promotion Handler
  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddPromoError(null);
    try {
      const res = await fetch('/api/owner/promotions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: newPromo.name,
          type: newPromo.type,
          discountPercent: newPromo.discountPercent,
          fixedPrice: newPromo.fixedPrice,
          bundleQuantity: newPromo.bundleQuantity,
          bundlePrice: newPromo.bundlePrice,
          productBarcodes: [newPromo.productBarcode.trim()],
          branchId: newPromo.branchId || null,
          startDate: new Date(newPromo.startDate).toISOString(),
          endDate: new Date(newPromo.endDate).toISOString(),
        }),
      });
      if (res.ok) {
        setAddPromoError(null);
        setShowAddPromoModal(false);
        loadData();
      } else {
        const err = await res.json().catch(() => null);
        setAddPromoError(err?.error || 'Error creating promo');
      }
    } catch {
      setAddPromoError('Network error creating promotion.');
    }
  };

  // Filter catalogue
  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.barcode.includes(searchTerm) ||
      p.category.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Supermarket Banner */}
      <div className="portal-banner-surface relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-3xl shadow-xl">
        <PortalBackgroundImage portal="management" variant="banner" priority />
        <div className="relative z-10">
          <span className="text-xs font-bold text-amber-300 uppercase tracking-widest">
            {t.chainOverview}
          </span>
          <h1 className="text-2xl font-black text-white mt-0.5">
            {supermarket?.name}
          </h1>
          <p className="text-xs text-blue-100 mt-1">
            {branches.length} Branches · {staff.length} Staff Accounts · {products.length} Registered Products
          </p>
        </div>

        {/* Low Stock Badge */}
        {lowStockCount > 0 && (
          <div className="relative z-10 flex items-center gap-2.5 p-3 rounded-2xl bg-amber-500/20 border border-amber-500/30 text-amber-300">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <p className="text-xs font-bold leading-tight">
                {lowStockCount} Low-Stock Warning{lowStockCount === 1 ? '' : 's'}
              </p>
              <p className="text-[10px] text-amber-200/80">Inventory below branch threshold</p>
            </div>
          </div>
        )}
      </div>

      {/* Admin Announcements for Chain Owner */}
      {announcements.length > 0 && (
        <div className="space-y-3">
          {announcements.map((ann) => {
            const isRead = ann.readByUserIds?.includes(user?.id || '');
            return (
              <div
                key={ann.id}
                className={`p-4 rounded-2xl border transition flex items-start justify-between gap-4 ${
                  isRead
                    ? 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 opacity-80'
                    : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 shadow-xs'
                }`}
              >
                <div className="flex items-start gap-3">
                  <Megaphone className={`w-5 h-5 shrink-0 mt-0.5 ${isRead ? 'text-slate-400' : 'text-emerald-600'}`} />
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        {ann.title}
                      </h4>
                      {ann.priority === 'urgent' && (
                        <span className="text-[10px] font-bold px-2 py-0.2 rounded-full bg-rose-100 text-rose-700">
                          Urgent
                        </span>
                      )}
                      {ann.expiryDate && (
                        <span className="text-[10px] text-slate-400">
                          (Expires: {new Date(ann.expiryDate).toLocaleDateString()})
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      {ann.message}
                    </p>
                  </div>
                </div>

                {!isRead && (
                  <button
                    onClick={() => handleMarkAnnouncementRead(ann.id)}
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-emerald-600 text-xs font-semibold border border-slate-200 dark:border-slate-700 flex items-center gap-1 shrink-0"
                  >
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{t.markAsRead}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 p-1.5 bg-slate-100 dark:bg-slate-800 rounded-2xl overflow-x-auto">
        {[
          { id: 'branches', label: t.branches, icon: <Store className="w-4 h-4" /> },
          { id: 'staff', label: t.staffManagement, icon: <Users className="w-4 h-4" /> },
          { id: 'catalogue', label: t.catalogue, icon: <Package className="w-4 h-4" /> },
          { id: 'issues', label: t.ownerTabIssues, icon: <AlertOctagon className="w-4 h-4" />, badge: productIssues.length },
          { id: 'promotions', label: t.promotions, icon: <Tag className="w-4 h-4" /> },
          { id: 'analytics', label: t.ownerTabAnalytics, icon: <TrendingUp className="w-4 h-4" /> },
          { id: 'reports', label: t.reports, icon: <BarChart3 className="w-4 h-4" /> },
          { id: 'audit', label: t.ownerTabActivityLog, icon: <History className="w-4 h-4" /> },
        ].map((tab: any) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition active:scale-95 ${
              activeTab === tab.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {typeof tab.badge === 'number' && tab.badge > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black leading-none tabular-nums">
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* 1. BRANCHES TAB */}
      {activeTab === 'branches' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Chain Branches ({branches.length})
            </h2>
            <button
              onClick={() => setShowAddBranchModal(true)}
              className="py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addBranch}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {branches.map((b) => (
              <div
                key={b.id}
                className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold font-mono text-emerald-600">
                      {b.code}
                    </span>
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
                      Active Branch
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">
                    {b.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {b.address}, {b.city}
                  </p>
                  <p className="text-xs font-mono text-slate-400 mt-1">
                    Phone: {b.phone}
                  </p>
                </div>

                <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="min-w-0">
                    {typeof b.latitude === 'number' && typeof b.longitude === 'number' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          GPS: {b.latitude.toFixed(4)}, {b.longitude.toFixed(4)}
                          {typeof b.locationAccuracyM === 'number' ? ` (±${b.locationAccuracyM}m)` : ''}
                        </span>
                        <a
                          href={buildOpenStreetMapUrl(b.latitude, b.longitude)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
                        >
                          <span>{t.viewOnMapLink}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                        {t.locationNotVerifiedLabel}
                      </span>
                    )}
                  </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditBranchInfoModal(b)}
                        className="min-h-[44px] px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 inline-flex items-center gap-1"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>{t.editStoreInfoBtn}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditBranchLocationModal(b)}
                        className="min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>{t.editLocationBtn}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* 2. STAFF TAB: PRESETS & 7 PERMISSION TOGGLES */}
      {activeTab === 'staff' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Branch Staff Accounts &amp; Presets (Phase 2)
              </h2>
              <p className="text-xs text-slate-500">
                Staff accounts are strictly tied to one branch and enforced on backend APIs.
              </p>
            </div>
            <button
              onClick={() => {
                setStaffPreset('cashier');
                setStaffPermissions(STAFF_PRESETS.cashier);
                setShowAddStaffModal(true);
              }}
              className="py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addStaff}</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-semibold">
                  <tr>
                    <th className="p-3.5">Name / Email</th>
                    <th className="p-3.5">Assigned Branch</th>
                    <th className="p-3.5">Active Permissions (7 Levels)</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {staff.map((s) => {
                    const staffBranch = branches.find((b) => b.id === s.branchId);
                    const p = s.permissions || {
                      viewStock: false,
                      editStock: false,
                      viewPrices: false,
                      editPrices: false,
                      managePromotions: false,
                      verifyCarts: true,
                      viewReports: false,
                    };
                    return (
                      <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3.5">
                          <p className="font-bold text-slate-900 dark:text-white">{s.name}</p>
                          <p className="text-[11px] text-slate-400 font-mono">{s.email}</p>
                          <p className="text-[10px] text-slate-400 font-mono">{s.phone}</p>
                        </td>
                        <td className="p-3.5 font-semibold text-slate-800 dark:text-slate-200">
                          {staffBranch?.name || 'Unassigned'}
                        </td>
                        <td className="p-3.5">
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                            <span className={p.viewStock ? 'text-emerald-600 font-medium' : 'text-slate-400 line-through'}>
                              ✓ {t.permViewStock}
                            </span>
                            <span className={p.editStock ? 'text-emerald-600 font-medium' : 'text-slate-400 line-through'}>
                              ✓ {t.permEditStock}
                            </span>
                            <span className={p.viewPrices ? 'text-emerald-600 font-medium' : 'text-slate-400 line-through'}>
                              ✓ {t.permViewPrices}
                            </span>
                            <span className={p.editPrices ? 'text-emerald-600 font-medium' : 'text-slate-400 line-through'}>
                              ✓ {t.permEditPrices}
                            </span>
                            <span className={p.managePromotions ? 'text-emerald-600 font-medium' : 'text-slate-400 line-through'}>
                              ✓ {t.permManagePromotions}
                            </span>
                            <span className={p.verifyCarts ? 'text-emerald-600 font-medium' : 'text-slate-400 line-through'}>
                              ✓ {t.permVerifyCarts}
                            </span>
                            <span className={p.viewReports ? 'text-emerald-600 font-medium' : 'text-slate-400 line-through'}>
                              ✓ {t.permViewReports}
                            </span>
                          </div>
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              s.status === 'active'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}
                          >
                            {s.status}
                          </span>
                        </td>
                        <td className="p-3.5 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStaffMember(s);
                              setStaffPermissions(p);
                              setStaffPreset('custom');
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            Permissions
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTempPasswordStaff(s);
                              setStaffTempPassword(null);
                              setStaffTempExpiresAt(null);
                              setStaffTempError(null);
                              setCopiedStaffTemp(false);
                            }}
                            className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60"
                          >
                            {t.staffTempPasswordBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStaffStatus(s)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            {s.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. CATALOGUE TAB & AISLE / SHELF LOCATIONS */}
      {activeTab === 'catalogue' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {t.catalogue}
              </h2>
              <p className="text-xs text-slate-500">
                Products shared across chain. Each branch can override price, stock, and aisle/shelf location.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setProductForm({
                    barcode: '',
                    name: '',
                    brand: '',
                    category: 'General',
                    basePrice: '',
                    branchId: selectedBranchId || branches[0]?.id || '',
                    branchPrice: '',
                    stock: '50',
                    lowStockThreshold: '10',
                    aisle: '',
                    shelf: '',
                  });
                  setProductFormError(null);
                  setShowAddProductModal(true);
                }}
                className="min-h-[44px] py-2 px-3 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 font-semibold text-xs flex items-center gap-1.5 hover:bg-emerald-100 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.issueAddProductBtn}</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[44px] py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center gap-1.5 hover:bg-slate-50 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.exportCsv}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCsvImportModal(true);
                  setCsvErrors([]);
                  setCsvSuccess(null);
                  setCsvPreview(null);
                  setCsvPreviewError(null);
                }}
                className="min-h-[44px] py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 transition active:scale-95"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{t.importCsv}</span>
              </button>
            </div>
          </div>

          {/* Filter Bar: Branch selection + Search */}
          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  Branch: {b.name}
                </option>
              ))}
            </select>

            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search products by barcode, name or category..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs focus:outline-emerald-500"
              />
            </div>
          </div>

          {/* Catalogue Table with discrete Aisle and Shelf */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-semibold">
                  <tr>
                    <th className="p-3.5">Barcode / Product</th>
                    <th className="p-3.5">Category</th>
                    <th className="p-3.5">{t.aisleShelfLocation}</th>
                    <th className="p-3.5">Base Price</th>
                    <th className="p-3.5">Branch Price</th>
                    <th className="p-3.5">Branch Stock</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.map((p) => {
                    const isOverridden = p.branchPrice !== p.basePrice;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3.5">
                          <p className="font-bold text-slate-900 dark:text-white">{p.name}</p>
                          <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                            {p.barcode} ({p.barcodeFormat})
                          </p>
                        </td>
                        <td className="p-3.5 text-slate-600 dark:text-slate-300">
                          {p.category}
                        </td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              Aisle {p.aisle || '—'}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              Shelf {p.shelf || '—'}
                            </span>
                          </div>
                        </td>
                        <td className="p-3.5 font-mono text-slate-500 tabular-nums">
                          KES {p.basePrice}
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              isOverridden ? 'text-amber-600' : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            KES {p.effectivePrice}
                          </span>
                          {isOverridden && (
                            <span className="block text-[10px] text-amber-600 font-semibold">
                              (Branch Override)
                            </span>
                          )}
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`font-mono font-bold tabular-nums flex items-center gap-1 ${
                              p.isLowStock ? 'text-amber-600' : 'text-emerald-600'
                            }`}
                          >
                            {p.isLowStock && <AlertTriangle className="w-3.5 h-3.5" />}
                            {p.stock} units
                          </span>
                          {p.isLowStock && (
                            <span className="text-[10px] text-amber-600 font-semibold">
                              Low Threshold ({p.lowStockThreshold})
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 text-right">
                          <button
                            onClick={() =>
                              setShowEditPriceStockModal({
                                ...p,
                                newPrice: p.branchPrice,
                                newStock: p.stock,
                                newThreshold: p.lowStockThreshold,
                                newAisle: p.aisle,
                                newShelf: p.shelf,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-xs font-semibold text-slate-700 dark:text-slate-200 transition"
                          >
                            Adjust
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3B. NEEDS ATTENTION / PRODUCT ISSUE ALERTS TAB */}
      {activeTab === 'issues' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <AlertOctagon className="w-4 h-4 text-amber-600" />
                <span>{t.needsAttentionTitle}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{t.needsAttentionDesc}</p>
            </div>

            <select
              value={issueBranchFilter}
              onChange={(e) => setIssueBranchFilter(e.target.value)}
              aria-label={t.branches}
              className="h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="">All Chain Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {issueActionError && (
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {issueActionError}
            </div>
          )}

          {issuesLoading ? (
            <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
              Loading alerts...
            </div>
          ) : productIssues.length === 0 ? (
            <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">{t.issueNoAlerts}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {productIssues.map((iss) => {
                const isMissingBarcodeReport = iss.issueType === 'missing_barcode_report';
                const typeBadgeColor = isMissingBarcodeReport
                  ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                  : iss.issueType === 'unmatched_scan'
                  ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                  : iss.issueType === 'cashier_flag'
                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  : iss.issueType === 'zero_price' || iss.issueType === 'price_change'
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';

                return (
                  <div
                    key={iss.id}
                    className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${typeBadgeColor}`}>
                          {isMissingBarcodeReport ? t.missingBarcodeBadge : iss.issueType.replace('_', ' ')}
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {iss.productName || 'Unregistered Barcode'}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">{iss.barcode}</span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300">{iss.detail}</p>
                      {Array.isArray(iss.notes) && iss.notes.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            {t.reportedNotesLabel}
                          </p>
                          {iss.notes.map((n, nIdx) => (
                            <p key={nIdx} className="text-xs text-slate-700 dark:text-slate-200">
                              “{n.text}” <span className="text-[10px] text-slate-400 font-mono">({new Date(n.reportedAt).toLocaleDateString()})</span>
                            </p>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                        <span>
                          Branch: <strong className="text-slate-700 dark:text-slate-200">{iss.branchName}</strong>
                        </span>
                        <span>
                          {t.issueOccurrences}: <strong className="tabular-nums">{iss.occurrenceCount}</strong>
                        </span>
                        <span>
                          {t.issueLastSeen}:{' '}
                          <strong className="font-mono">{new Date(iss.lastSeenAt).toLocaleString()}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!iss.productId ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setProductForm({
                                barcode: iss.barcode,
                                name: iss.productName || '',
                                brand: '',
                                category: 'General',
                                basePrice: '',
                                branchId: iss.branchId,
                                branchPrice: '',
                                stock: '50',
                                lowStockThreshold: '10',
                                aisle: '',
                                shelf: '',
                              });
                              setProductFormError(null);
                              setShowAddProductModal(true);
                            }}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{t.addProductActionBtn}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMarkIssueAlreadyAdded(iss)}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 text-xs font-bold text-emerald-800 dark:text-emerald-300 transition"
                          >
                            {t.alreadyAddedActionBtn}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBranchId(iss.branchId);
                            setShowEditPriceStockModal({
                              id: iss.productId,
                              name: iss.productName || iss.barcode,
                              basePrice: iss.currentPrice ?? 0,
                              newPrice: iss.currentPrice ?? 0,
                              newStock: iss.currentStock ?? 20,
                              newThreshold: 10,
                              newAisle: '',
                              newShelf: '',
                            });
                          }}
                          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition"
                        >
                          {t.issueFixPriceBtn}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDismissIssue(iss)}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 transition"
                      >
                        {t.issueDismissBtn}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. PROMOTIONS TAB */}
      {activeTab === 'promotions' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {t.promotions}
              </h2>
              <p className="text-xs text-slate-500">
                Configure offers for all branches or a single branch. Applied in shopper carts automatically.
              </p>
            </div>
            <button
              onClick={() => setShowAddPromoModal(true)}
              className="py-2 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addPromotion}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {promotions.map((pr) => {
              const promoBranch = branches.find((b) => b.id === pr.branchId);
              return (
                <div
                  key={pr.id}
                  className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-full">
                        {pr.type === 'percent_off'
                          ? `${pr.discountPercent}% OFF`
                          : pr.type === 'bundle'
                          ? `${pr.bundleQuantity} for KES ${pr.bundlePrice}`
                          : `Fixed KES ${pr.fixedPrice}`}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          pr.isActive
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {pr.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-2">
                      {pr.name}
                    </h3>

                    <div className="text-xs text-slate-500 mt-2 space-y-1">
                      <p>Branch: <strong>{promoBranch ? promoBranch.name : 'All Chain Branches'}</strong></p>
                      <p>Product Barcodes: <span className="font-mono">{pr.productBarcodes.join(', ')}</span></p>
                      <p className="text-[11px] text-slate-400">
                        Valid: {new Date(pr.startDate).toLocaleDateString()} – {new Date(pr.endDate).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                    <button
                      onClick={async () => {
                        await fetch(`/api/owner/promotions/${pr.id}/toggle`, {
                          method: 'PUT',
                          headers: { Authorization: `Bearer ${token}` },
                        });
                        loadData();
                      }}
                      className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100"
                    >
                      {pr.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Coupons & Promo Codes CRUD Section */}
          <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Tag className="w-4 h-4 text-emerald-600" />
                  <span>{t.couponsSectionTitle}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{t.couponTillNotice}</p>
              </div>
              <button
                type="button"
                onClick={openCreateCouponModal}
                className="min-h-[44px] py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4" />
                <span>{t.createCouponBtn}</span>
              </button>
            </div>

            {couponActionError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {couponActionError}
              </div>
            )}

            {coupons.length === 0 ? (
              <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                {t.dealsInBranchEmpty}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {coupons.map((cp) => {
                  const branchScopeLabel =
                    !cp.branchIds || cp.branchIds.length === 0
                      ? t.couponAllBranchesLabel
                      : cp.branchIds
                          .map((bid) => branches.find((b) => b.id === bid)?.name || bid)
                          .join(', ');
                  const typeLabel =
                    cp.type === 'percent_cart'
                      ? `${cp.value}% off cart`
                      : cp.type === 'fixed_kes_cart'
                      ? `KES ${cp.value.toLocaleString()} off cart`
                      : cp.type === 'bonus_points'
                      ? `+${cp.value.toLocaleString()} ${t.loyaltyPointsUnit}`
                      : `${cp.value}% off ${cp.targetBarcode || 'product'}`;

                  return (
                    <div
                      key={cp.id}
                      className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-black text-sm text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800">
                            {cp.code}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {cp.hiddenCodeOnly && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                Hidden
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                cp.status === 'active'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {cp.status === 'active' ? t.couponStatusActive : t.couponStatusPaused}
                            </span>
                          </div>
                        </div>

                        <div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {language === 'sw' ? cp.titleSw : cp.titleEn}
                          </h3>
                          <p className="text-[11px] text-slate-500">
                            {language === 'sw' ? cp.titleEn : cp.titleSw}
                          </p>
                        </div>

                        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                          <p className="font-semibold text-emerald-700 dark:text-emerald-400">{typeLabel}</p>
                          <p className="truncate">
                            {t.branches}: <strong>{branchScopeLabel}</strong>
                          </p>
                          {cp.minCartTotalKes > 0 && (
                            <p>
                              Min spend: <strong>KES {cp.minCartTotalKes.toLocaleString()}</strong>
                            </p>
                          )}
                          <p className="text-[11px] text-slate-400">
                            {new Date(cp.startDate).toLocaleDateString()} – {new Date(cp.endDate).toLocaleDateString()}
                            {cp.maxTotalUses !== null ? ` · Max ${cp.maxTotalUses} uses` : ''}
                            {cp.maxUsesPerShopper !== null ? ` · ${cp.maxUsesPerShopper}/shopper` : ''}
                          </p>
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-center">
                          <div>
                            <span className="block text-[10px] text-slate-400">{t.couponUsesStat}</span>
                            <span className="font-mono font-bold text-xs text-slate-900 dark:text-white tabular-nums">
                              {cp.usedCount}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-slate-400">{t.couponTotalSavingStat}</span>
                            <span className="font-mono font-bold text-xs text-emerald-600 tabular-nums">
                              KES {cp.totalSavingKes.toLocaleString()}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-slate-400">{t.couponBonusGivenStat}</span>
                            <span className="font-mono font-bold text-xs text-amber-600 tabular-nums">
                              {cp.totalBonusPointsGiven.toLocaleString()}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openEditCouponModal(cp)}
                          className="min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleCouponStatus(cp)}
                          className="min-h-[44px] px-3 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 inline-flex items-center gap-1"
                        >
                          {cp.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          <span>{cp.status === 'active' ? t.pauseCouponBtn : t.resumeCouponBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteCoupon(cp)}
                          aria-label={`Delete coupon ${cp.code}`}
                          className="min-w-[44px] min-h-[44px] px-2.5 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* OWNER ANALYTICS TAB */}
      {activeTab === 'analytics' && <OwnerAnalyticsSection token={token} />}

      {/* 5. REPORTS TAB (PHASE 2 COMPREHENSIVE SUITE) */}
      {activeTab === 'reports' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {t.reports} (Phase 2 Analytics)
              </h2>
              <p className="text-xs text-slate-500">
                Hourly/daily traffic trends, top scanned products, and branch comparison tables.
              </p>
            </div>

            {/* Filter Bar: Branch + Date Range */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reportBranchFilter}
                onChange={(e) => setReportBranchFilter(e.target.value)}
                className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
              >
                <option value="">All Chain Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>

              <select
                value={reportDateRange}
                onChange={(e) => setReportDateRange(e.target.value as any)}
                className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium"
              >
                <option value="all">{t.allTime}</option>
                <option value="today">{t.today}</option>
                <option value="7days">{t.last7Days}</option>
                <option value="30days">{t.last30Days}</option>
              </select>
            </div>
          </div>

          {reportsLoading && (
            <div className="p-8 text-center text-xs text-slate-400">Loading analytics...</div>
          )}

          {reportsData && (
            <>
              {/* Metric KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
                  <div className="flex items-center gap-2 text-slate-500 text-xs">
                    <ShoppingCart className="w-4 h-4 text-emerald-600" />
                    <span>{t.totalCompletedCarts}</span>
                  </div>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                    {reportsData.totals?.completedCarts || 0}
                  </p>
                </div>

                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
                  <div className="flex items-center gap-2 text-slate-500 text-xs">
                    <DollarSign className="w-4 h-4 text-emerald-600" />
                    <span>{t.revenueLabel}</span>
                  </div>
                  <p className="text-2xl font-black text-emerald-600 mt-1 tabular-nums">
                    KES {(reportsData.totals?.totalRevenue || 0).toLocaleString()}
                  </p>
                </div>

                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
                  <div className="flex items-center gap-2 text-slate-500 text-xs">
                    <Layers className="w-4 h-4 text-emerald-600" />
                    <span>{t.avgCartSize}</span>
                  </div>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                    {reportsData.totals?.avgCartSize || 0} <span className="text-xs text-slate-400 font-normal">items</span>
                  </p>
                </div>

                <div className="p-4 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
                  <div className="flex items-center gap-2 text-slate-500 text-xs">
                    <TrendingUp className="w-4 h-4 text-emerald-600" />
                    <span>{t.avgCartValue}</span>
                  </div>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                    KES {(reportsData.totals?.avgCartValue || 0).toLocaleString()}
                  </p>
                </div>
              </div>

              {token && (
                <PilotInsightsPanel
                  token={token}
                  scope="owner"
                  branchId={reportBranchFilter || undefined}
                />
              )}

              {/* Busiest Hours & Days Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* 1. Busiest Hours Histogram */}
                <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                      {t.bsyHours} (0:00 – 23:00)
                    </h3>
                    <button
                      onClick={() => handleExportReportCsv('traffic')}
                      className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1 hover:underline"
                    >
                      <Download className="w-3 h-3" />
                      <span>CSV</span>
                    </button>
                  </div>
                  <div className="h-40 flex items-end gap-1 pt-4">
                    {(reportsData.busiestHours || (reportsData.hourCounts || []).map((count: number, hour: number) => ({ hour, count }))).map((item: any, _idx: number, arr: any[]) => {
                      const max = Math.max(...arr.map((h: any) => h.count || 0), 1);
                      const heightPct = Math.round(((item.count || 0) / max) * 100);
                      return (
                        <div key={item.hour} className="flex-1 flex flex-col items-center gap-1 group">
                          <div
                            className="w-full bg-emerald-500 rounded-t-sm transition-all group-hover:bg-emerald-400 min-h-[4px]"
                            style={{ height: `${Math.max(4, heightPct)}%` }}
                            title={`${item.hour}:00 — ${item.count} carts`}
                          />
                          {item.hour % 3 === 0 && (
                            <span className="text-[9px] text-slate-400 font-mono">
                              {item.hour}h
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Busiest Days of Week */}
                <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                      {t.bsyDays}
                    </h3>
                    <button
                      onClick={() => handleExportReportCsv('traffic')}
                      className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1 hover:underline"
                    >
                      <Download className="w-3 h-3" />
                      <span>CSV</span>
                    </button>
                  </div>
                  <div className="h-40 flex items-end gap-3 pt-4">
                    {(reportsData.busiestDays || ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day: string, idx: number) => ({ day, count: (reportsData.dayCounts || [])[idx] || 0 }))).map((item: any, _idx: number, arr: any[]) => {
                      const max = Math.max(...arr.map((d: any) => d.count || 0), 1);
                      const heightPct = Math.round(((item.count || 0) / max) * 100);
                      return (
                        <div key={item.day} className="flex-1 flex flex-col items-center gap-1 group">
                          <span className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-300">
                            {item.count}
                          </span>
                          <div
                            className="w-full bg-teal-500 rounded-t-md transition-all group-hover:bg-teal-400 min-h-[6px]"
                            style={{ height: `${Math.max(6, heightPct)}%` }}
                          />
                          <span className="text-[10px] text-slate-500 font-semibold truncate">
                            {String(item.day || '').slice(0, 3)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 3. Top Scanned Products Table */}
              <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    {t.mostScanned}
                  </h3>
                  <button
                    onClick={() => handleExportReportCsv('products')}
                    className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1 hover:underline"
                  >
                    <Download className="w-3 h-3" />
                    <span>{t.exportReportCsv}</span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-semibold">
                      <tr>
                        <th className="p-2.5">Product Name</th>
                        <th className="p-2.5">Barcode</th>
                        <th className="p-2.5">Total Scans</th>
                        <th className="p-2.5">Units Purchased</th>
                        <th className="p-2.5 text-right">Revenue Generated</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(reportsData.topProducts || []).map((p: any) => (
                        <tr key={p.barcode} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-2.5 font-bold text-slate-900 dark:text-white">{p.name}</td>
                          <td className="p-2.5 font-mono text-slate-400">{p.barcode}</td>
                          <td className="p-2.5 font-mono tabular-nums">{p.scanCount ?? p.count ?? 0} scans</td>
                          <td className="p-2.5 font-mono tabular-nums">{p.quantityPurchased ?? p.count ?? 0} units</td>
                          <td className="p-2.5 text-right font-mono font-bold text-emerald-600 tabular-nums">
                            KES {((p.revenue ?? p.totalValue) || 0).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. Branch Comparison Table */}
              <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    {t.branchComparison}
                  </h3>
                  <button
                    onClick={() => handleExportReportCsv('branches')}
                    className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1 hover:underline"
                  >
                    <Download className="w-3 h-3" />
                    <span>{t.exportReportCsv}</span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-semibold">
                      <tr>
                        <th className="p-3">Branch</th>
                        <th className="p-3">Completed Carts</th>
                        <th className="p-3">Items Scanned</th>
                        <th className="p-3">Total Revenue</th>
                        <th className="p-3">Avg Basket Size</th>
                        <th className="p-3">Avg Basket Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(reportsData.branchStats || []).map((bs: any) => (
                        <tr key={bs.branchId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-3 font-bold text-slate-900 dark:text-white">{bs.branchName}</td>
                          <td className="p-3 font-mono tabular-nums">{bs.completedCarts ?? bs.cartsCount ?? 0}</td>
                          <td className="p-3 font-mono tabular-nums">{bs.totalItemsScanned || 0}</td>
                          <td className="p-3 font-mono font-bold text-emerald-600 tabular-nums">
                            KES {(bs.revenue || 0).toLocaleString()}
                          </td>
                          <td className="p-3 font-mono tabular-nums">{bs.avgCartSize || 0} items</td>
                          <td className="p-3 font-mono tabular-nums">
                            KES {(bs.avgCartValue || 0).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* 5. Random Cart Audit Settings & Report (Per-Supermarket & Branch Scoped) */}
          <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-emerald-600" />
                    <span>{t.randomAuditTitle}</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">{t.randomAuditSubtitle}</p>
                </div>
                <span
                  className={`self-start px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                    auditSettingsEnabled
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {auditSettingsEnabled ? 'ON' : 'OFF'} · {auditSettingsPercent}%
                </span>
              </div>

              <form onSubmit={handleSaveAuditSettings} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <label className="min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 cursor-pointer text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={auditSettingsEnabled}
                    onChange={(e) => setAuditSettingsEnabled(e.target.checked)}
                    className="w-4 h-4 rounded text-emerald-600"
                  />
                  <span>{t.randomAuditEnableLabel}</span>
                </label>

                <div>
                  <label className="text-xs font-semibold block mb-1 text-slate-700 dark:text-slate-300">
                    {t.randomAuditPercentLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={1}
                    value={auditSettingsPercent}
                    onChange={(e) => setAuditSettingsPercent(e.target.value)}
                    aria-label={t.randomAuditPercentLabel}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono tabular-nums"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingAuditSettings}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold transition"
                >
                  {savingAuditSettings ? '...' : t.saveAuditSettingsBtn}
                </button>
              </form>
              <p className="text-[11px] text-slate-500">{t.randomAuditPercentHint}</p>

              {auditSettingsFeedback && (
                <div
                  role="status"
                  className={`p-3 rounded-xl text-xs font-semibold border ${
                    auditSettingsFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {auditSettingsFeedback.text}
                </div>
              )}
            </div>

            {/* Random Cart Audit Report */}
            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Shield className="w-4 h-4 text-emerald-600" />
                    <span>{t.auditReportTitle}</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">{t.auditReportSubtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCartAuditsCsv}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.auditExportCsvBtn}</span>
                </button>
              </div>

              {cartAuditError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {cartAuditError}
                </div>
              )}

              {cartAuditLoading && !cartAuditReport ? (
                <p className="text-xs text-slate-400 py-4 text-center">Loading audit report...</p>
              ) : cartAuditReport ? (
                <div className="space-y-5">
                  {/* KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] font-medium text-slate-500">{t.auditCartsAudited}</span>
                      <p className="text-xl font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {cartAuditReport.kpis.cartsAudited}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] font-medium text-slate-500">{t.auditMatchRate}</span>
                      <p className="text-xl font-black text-emerald-600 mt-0.5 tabular-nums">
                        {cartAuditReport.kpis.matchRatePct}%
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] font-medium text-slate-500">{t.auditMismatchCount}</span>
                      <p className="text-xl font-black text-amber-600 mt-0.5 tabular-nums">
                        {cartAuditReport.kpis.mismatchCount}{' '}
                        <span className="text-[11px] font-normal text-slate-500">
                          ({cartAuditReport.kpis.missingCount} / {cartAuditReport.kpis.extraCount})
                        </span>
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] font-medium text-slate-500">{t.auditHeldLoyaltyCount}</span>
                      <p className="text-xl font-black text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {cartAuditReport.kpis.heldLoyaltyCount}
                      </p>
                    </div>
                  </div>

                  {/* Per Branch & Per Cashier Counts */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">{t.auditPerBranchTitle}</h4>
                      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 font-semibold">
                            <tr>
                              <th className="p-2.5">Branch</th>
                              <th className="p-2.5 text-right">Audited</th>
                              <th className="p-2.5 text-right">Matches</th>
                              <th className="p-2.5 text-right">Mismatches</th>
                              <th className="p-2.5 text-right">Match %</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {cartAuditReport.perBranch.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="p-3 text-center text-slate-400">
                                  No branch audit counts yet.
                                </td>
                              </tr>
                            ) : (
                              cartAuditReport.perBranch.map((br) => (
                                <tr key={br.branchId}>
                                  <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-200">{br.branchName}</td>
                                  <td className="p-2.5 text-right font-mono tabular-nums">{br.auditedCount}</td>
                                  <td className="p-2.5 text-right font-mono text-emerald-600 tabular-nums">{br.matchCount}</td>
                                  <td className="p-2.5 text-right font-mono text-amber-600 tabular-nums">{br.mismatchCount}</td>
                                  <td className="p-2.5 text-right font-mono tabular-nums">{br.matchRatePct}%</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">{t.auditPerCashierTitle}</h4>
                      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 font-semibold">
                            <tr>
                              <th className="p-2.5">Cashier</th>
                              <th className="p-2.5">Branch</th>
                              <th className="p-2.5 text-right">Audited</th>
                              <th className="p-2.5 text-right">Matches</th>
                              <th className="p-2.5 text-right">Mismatches</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {cartAuditReport.perCashier.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="p-3 text-center text-slate-400">
                                  No cashier audit counts yet.
                                </td>
                              </tr>
                            ) : (
                              cartAuditReport.perCashier.map((cs) => (
                                <tr key={`${cs.staffId}_${cs.branchId}`}>
                                  <td className="p-2.5 font-semibold text-slate-800 dark:text-slate-200">{cs.cashierName}</td>
                                  <td className="p-2.5 text-slate-500">{cs.branchName}</td>
                                  <td className="p-2.5 text-right font-mono tabular-nums">{cs.auditedCount}</td>
                                  <td className="p-2.5 text-right font-mono text-emerald-600 tabular-nums">{cs.matchCount}</td>
                                  <td className="p-2.5 text-right font-mono text-amber-600 tabular-nums">{cs.mismatchCount}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>

                  {/* Audits Over Time */}
                  {cartAuditReport.trendOverTime.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">{t.auditTrendTitle}</h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                        {cartAuditReport.trendOverTime.slice(-14).map((td) => (
                          <div
                            key={td.date}
                            className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-[11px]"
                          >
                            <p className="font-mono text-slate-500">{td.date}</p>
                            <p className="font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                              {td.auditedCount} checked
                            </p>
                            <p className="text-[10px] text-emerald-600 font-semibold tabular-nums">
                              {td.matchCount} match · {td.mismatchCount} diff
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Recent Audited Carts + Loyalty Hold Release */}
                  {cartAuditReport.recentAudits.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">{t.auditRecentTitle}</h4>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800">
                        {cartAuditReport.recentAudits.slice(0, 15).map((item) => (
                          <div
                            key={item.cartId}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  {item.shortCode}
                                </span>
                                <span className="text-slate-500">{item.branchName}</span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    item.auditResult === 'matches'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  }`}
                                >
                                  {item.auditResult === 'matches'
                                    ? t.cashierAuditMatches
                                    : item.auditResult === 'missing'
                                    ? `${t.cashierAuditMissing} (${item.missingCount ?? 0})`
                                    : `${t.cashierAuditExtra} (${item.extraCount ?? 0})`}
                                </span>
                                {item.loyaltyHoldStatus === 'held' && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                    Loyalty held ({item.loyaltyHeldPoints} pts)
                                  </span>
                                )}
                                {item.loyaltyHoldStatus === 'released' && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                    {t.loyaltyReleasedBadge}
                                  </span>
                                )}
                              </div>
                              {item.note && (
                                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                  {item.note}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-400 font-mono">
                                {item.cashierName} · {new Date(item.auditedAt).toLocaleString()}
                              </p>
                            </div>

                            {item.loyaltyHoldStatus === 'held' && (
                              <button
                                type="button"
                                disabled={releasingLoyaltyCartId === item.cartId}
                                onClick={() => void handleReleaseHeldLoyalty(item.cartId)}
                                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shrink-0"
                              >
                                {releasingLoyaltyCartId === item.cartId ? '...' : t.confirmReleaseLoyaltyBtn}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* 6. STAFF ACTIVITY LOG TAB */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {t.staffActivityLogTitle}
              </h2>
              <p className="text-xs text-slate-500">{t.staffActivityLogDesc}</p>
            </div>
            <button
              type="button"
              onClick={handleExportOwnerAuditCsv}
              className="min-h-[44px] py-2 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center gap-1.5 hover:bg-slate-50 transition self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.exportCsv}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select
              value={auditBranchFilter}
              onChange={(e) => setAuditBranchFilter(e.target.value)}
              aria-label={t.branches}
              className="h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
            >
              <option value="">All Chain Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={auditStartDate}
              onChange={(e) => setAuditStartDate(e.target.value)}
              aria-label="Start date"
              className="h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <input
              type="date"
              value={auditEndDate}
              onChange={(e) => setAuditEndDate(e.target.value)}
              aria-label="End date"
              className="h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder={t.activitySearchPlaceholder}
                aria-label={t.activitySearchPlaceholder}
                className="w-full h-11 pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
            {auditLoading ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading activity logs...</div>
            ) : ownerAuditLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">No activity records match the selected filters.</div>
            ) : (
              ownerAuditLogs.map((log) => (
                <div key={log.id} className="p-4 flex items-start justify-between text-xs gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white font-mono text-[11px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                        {log.action}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 font-semibold">
                        {log.userName} ({log.userRole})
                      </span>
                      {log.branchName && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold">
                          {log.branchName}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 mt-1">{log.details}</p>
                  </div>
                  <span className="text-[11px] text-slate-400 whitespace-nowrap font-mono shrink-0">
                    {new Date(log.timestamp).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Modal: Add Branch */}
      {showAddBranchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in motion-reduce:animate-none">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.addBranch}</h3>
              <button
                type="button"
                onClick={() => setShowAddBranchModal(false)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleCreateBranch} className="space-y-3">
                <div>
                  <label className="text-xs font-semibold block mb-1">Branch Name</label>
                  <input
                    type="text"
                    required
                    value={newBranch.name}
                    onChange={(e) => setNewBranch({ ...newBranch, name: e.target.value })}
                    placeholder="e.g. Karen Hub Branch"
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-semibold block mb-1">Branch Code</label>
                    <input
                      type="text"
                      required
                      value={newBranch.code}
                      onChange={(e) => setNewBranch({ ...newBranch, code: e.target.value })}
                      placeholder="e.g. KRN"
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white uppercase font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1">Phone</label>
                    <input
                      type="tel"
                      required
                      value={newBranch.phone}
                      onChange={(e) => setNewBranch({ ...newBranch, phone: e.target.value })}
                      placeholder="+254711..."
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Address / Street</label>
                  <input
                    type="text"
                    value={newBranch.address}
                    onChange={(e) => setNewBranch({ ...newBranch, address: e.target.value })}
                    placeholder="e.g. Dagoretti Road"
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <BranchLocationPicker
                  value={newBranchLoc}
                  onChange={setNewBranchLoc}
                  requireCity
                  cityLabel="City / Town"
                />
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddBranchModal(false)}
                    className="min-h-11 flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    className="min-h-11 flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    Create Branch
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Branch Location (Owner Only) */}
      {editingBranchLocation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in motion-reduce:animate-none">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {t.editLocationBtn}: {editingBranchLocation.name}
                </h3>
                <p className="text-[11px] text-slate-500 font-mono">{editingBranchLocation.code}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingBranchLocation(null)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleSaveBranchLocation} className="space-y-3">
                {editBranchLocError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                    {editBranchLocError}
                  </div>
                )}
                <BranchLocationPicker
                  value={editBranchLocValue}
                  onChange={setEditBranchLocValue}
                  requireCity
                  cityLabel="City / Town"
                />
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingBranchLocation(null)}
                    className="min-h-11 flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingBranchLoc}
                    className="min-h-11 flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold"
                  >
                    {isSavingBranchLoc ? '...' : t.saveLocationBtn}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Staff with Presets & 7 Permissions */}
      {showAddStaffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.addStaff}</h3>
              <button
                type="button"
                onClick={() => {
                  setAddStaffError(null);
                  setShowAddStaffModal(false);
                }}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleCreateStaff} className="space-y-3">
              {addStaffError && (
                <div role="alert" className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {addStaffError}
                </div>
              )}
              <div>
                <label className="text-xs font-semibold block mb-1">{t.fullName}</label>
                <input
                  type="text"
                  required
                  value={newStaff.name}
                  onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={newStaff.email}
                    onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Phone</label>
                  <input
                    type="tel"
                    required
                    value={newStaff.phone}
                    onChange={(e) => setNewStaff({ ...newStaff, phone: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">Temporary Password</label>
                  <input
                    type="password"
                    required
                    value={newStaff.password}
                    onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">Assigned Branch</label>
                  <select
                    required
                    value={newStaff.branchId}
                    onChange={(e) => setNewStaff({ ...newStaff, branchId: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border text-xs"
                  >
                    <option value="">Select branch...</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Ready-made Presets */}
              <div>
                <label className="text-xs font-bold block mb-1">{t.presetSelect}</label>
                <select
                  value={staffPreset}
                  onChange={(e) => handlePresetSelect(e.target.value as StaffPreset)}
                  className="w-full h-10 px-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 text-xs font-semibold text-emerald-950 dark:text-emerald-200"
                >
                  <option value="cashier">{t.presetCashier}</option>
                  <option value="stock_clerk">{t.presetStockClerk}</option>
                  <option value="branch_manager">{t.presetBranchManager}</option>
                  <option value="custom">{t.presetCustom}</option>
                </select>
              </div>

              {/* 7 Granular Permissions */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <span className="text-xs font-bold block">{t.permissions}:</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.viewStock}
                      onChange={() => handlePermissionToggle('viewStock')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permViewStock}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.editStock}
                      onChange={() => handlePermissionToggle('editStock')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permEditStock}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.viewPrices}
                      onChange={() => handlePermissionToggle('viewPrices')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permViewPrices}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.editPrices}
                      onChange={() => handlePermissionToggle('editPrices')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permEditPrices}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.managePromotions}
                      onChange={() => handlePermissionToggle('managePromotions')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permManagePromotions}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.verifyCarts}
                      onChange={() => handlePermissionToggle('verifyCarts')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permVerifyCarts}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.viewReports}
                      onChange={() => handlePermissionToggle('viewReports')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permViewReports}</span>
                  </label>
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddStaffError(null);
                    setShowAddStaffModal(false);
                  }}
                  className="flex-1 py-2.5 rounded-xl border text-xs font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Create Staff Account
                </button>
              </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Existing Staff Permissions */}
      {editingStaffMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Edit Permissions: {editingStaffMember.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingStaffMember(null)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleUpdateStaffPermissions} className="space-y-3">
              <div>
                <label className="text-xs font-bold block mb-1">{t.presetSelect}</label>
                <select
                  value={staffPreset}
                  onChange={(e) => handlePresetSelect(e.target.value as StaffPreset)}
                  className="w-full h-10 px-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 text-xs font-semibold text-emerald-950 dark:text-emerald-200"
                >
                  <option value="cashier">{t.presetCashier}</option>
                  <option value="stock_clerk">{t.presetStockClerk}</option>
                  <option value="branch_manager">{t.presetBranchManager}</option>
                  <option value="custom">{t.presetCustom}</option>
                </select>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.viewStock}
                      onChange={() => handlePermissionToggle('viewStock')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permViewStock}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.editStock}
                      onChange={() => handlePermissionToggle('editStock')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permEditStock}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.viewPrices}
                      onChange={() => handlePermissionToggle('viewPrices')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permViewPrices}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.editPrices}
                      onChange={() => handlePermissionToggle('editPrices')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permEditPrices}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.managePromotions}
                      onChange={() => handlePermissionToggle('managePromotions')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permManagePromotions}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.verifyCarts}
                      onChange={() => handlePermissionToggle('verifyCarts')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permVerifyCarts}</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={staffPermissions.viewReports}
                      onChange={() => handlePermissionToggle('viewReports')}
                      className="rounded text-emerald-600"
                    />
                    <span>{t.permViewReports}</span>
                  </label>
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStaffMember(null)}
                  className="flex-1 py-2.5 rounded-xl border text-xs font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Save Permissions
                </button>
              </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Adjust Branch Price, Stock, & Aisle/Shelf */}
      {showEditPriceStockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Adjust Branch Price, Stock &amp; Location
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {showEditPriceStockModal.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditPriceStockError(null);
                  setShowEditPriceStockModal(null);
                }}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleSavePriceStock} className="space-y-3">
              {editPriceStockError && (
                <div role="alert" className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {editPriceStockError}
                </div>
              )}
              <div>
                <label className="text-xs font-semibold block mb-1">
                  Branch Price Override (KES)
                </label>
                <input
                  type="number"
                  value={showEditPriceStockModal.newPrice ?? ''}
                  onChange={(e) =>
                    setShowEditPriceStockModal({
                      ...showEditPriceStockModal,
                      newPrice: e.target.value === '' ? null : parseFloat(e.target.value),
                    })
                  }
                  placeholder={`Base price: KES ${showEditPriceStockModal.basePrice}`}
                  className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">
                    Branch Stock Level
                  </label>
                  <input
                    type="number"
                    value={showEditPriceStockModal.newStock}
                    onChange={(e) =>
                      setShowEditPriceStockModal({
                        ...showEditPriceStockModal,
                        newStock: parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">
                    Low Stock Alert
                  </label>
                  <input
                    type="number"
                    value={showEditPriceStockModal.newThreshold}
                    onChange={(e) =>
                      setShowEditPriceStockModal({
                        ...showEditPriceStockModal,
                        newThreshold: parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                  />
                </div>
              </div>

              {/* Discrete Aisle & Shelf */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">
                    {t.aisleOptional}
                  </label>
                  <input
                    type="text"
                    value={showEditPriceStockModal.newAisle || ''}
                    onChange={(e) =>
                      setShowEditPriceStockModal({
                        ...showEditPriceStockModal,
                        newAisle: e.target.value,
                      })
                    }
                    placeholder="e.g. 3 (blank = category/Other)"
                    className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">
                    {t.shelf}
                  </label>
                  <input
                    type="text"
                    value={showEditPriceStockModal.newShelf || ''}
                    onChange={(e) =>
                      setShowEditPriceStockModal({
                        ...showEditPriceStockModal,
                        newShelf: e.target.value,
                      })
                    }
                    placeholder="e.g. B"
                    className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditPriceStockError(null);
                    setShowEditPriceStockModal(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl border text-xs font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Save Changes
                </button>
              </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: CSV Two-Step Preview, Validation & Safer Import */}
      {showCsvImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t.importCsv} (with Aisle &amp; Shelf)
              </h3>
              <button
                type="button"
                onClick={() => setShowCsvImportModal(false)}
                aria-label="Close"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4">
              <div className="space-y-1.5 text-xs text-slate-500">
                <p>
                  Paste or upload your catalogue CSV. Format:{' '}
                  <code className="font-mono text-emerald-600">
                    barcode,name,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold
                  </code>
                </p>
                <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                  {t.csvFormulaWarning}
                </p>
              </div>

              <div>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  aria-label="Upload CSV file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      setCsvContent(typeof reader.result === 'string' ? reader.result : '');
                      setCsvPreview(null);
                      setCsvErrors([]);
                      setCsvSuccess(null);
                      setCsvPreviewError(null);
                    };
                    reader.readAsText(file);
                  }}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 dark:file:bg-slate-800 dark:file:text-slate-200"
                />
              </div>

              {csvSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2 border border-emerald-200 dark:border-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{csvSuccess}</span>
                </div>
              )}

              {csvPreviewError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 text-xs font-semibold flex items-center gap-2 border border-rose-200 dark:border-rose-800">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{csvPreviewError}</span>
                </div>
              )}

              {/* Step 1 Validation Preview Summary */}
              {csvPreview && (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Eye className="w-4 h-4 text-emerald-600" />
                      <span>{t.csvPreviewSummary}</span>
                    </span>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-bold">
                        {t.csvValidRowsLabel}: {csvPreview.validCount}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold ${
                          csvPreview.invalidCount > 0
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {t.csvInvalidRowsLabel}: {csvPreview.invalidCount}
                      </span>
                    </div>
                  </div>

                  {csvPreview.validRows.length > 0 && (
                    <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-100 dark:bg-slate-800 text-slate-500 font-semibold sticky top-0">
                          <tr>
                            <th className="p-2">Row</th>
                            <th className="p-2">Barcode</th>
                            <th className="p-2">Name</th>
                            <th className="p-2 text-right">Base KES</th>
                            <th className="p-2 text-right">Stock</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {csvPreview.validRows.slice(0, 20).map((r) => (
                            <tr key={r.row}>
                              <td className="p-2 font-mono text-slate-400">{r.row}</td>
                              <td className="p-2 font-mono">{r.barcode}</td>
                              <td className="p-2 font-semibold truncate max-w-[160px]">{r.name}</td>
                              <td className="p-2 text-right font-mono">{r.basePrice}</td>
                              <td className="p-2 text-right font-mono">{r.stock ?? 50}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {csvPreview.invalidCount > 0 && csvPreview.errorReportCsv && (
                    <button
                      type="button"
                      onClick={() => handleDownloadCsvErrorReport(csvPreview.errorReportCsv)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-rose-50"
                    >
                      <FileWarning className="w-3.5 h-3.5" />
                      <span>{t.csvDownloadErrorReport}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Row-by-row validation errors list */}
              {csvErrors.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 text-xs space-y-2 border border-rose-200 dark:border-rose-800">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Validation Errors ({csvErrors.length}):</span>
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-rose-200/60 dark:divide-rose-800/40 font-mono text-[11px]">
                    {csvErrors.map((err, idx) => (
                      <div key={idx} className="py-1">
                        <strong>Row {err.row}</strong>
                        {err.field ? ` [${err.field}]` : ''}: {err.message}{' '}
                        {err.barcode && `(Barcode: ${err.barcode})`}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={handlePreviewCsv} className="space-y-3">
                <textarea
                  rows={7}
                  value={csvContent}
                  onChange={(e) => {
                    setCsvContent(e.target.value);
                    setCsvPreview(null);
                  }}
                  placeholder={`barcode,name,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold\n1234567890123,"Sample Product",Category,100,1,A,95,50,10`}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-xs focus:outline-emerald-500"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCsvImportModal(false)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={isCsvBusy || !csvContent.trim()}
                    className="min-h-[44px] flex-1 py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    {isCsvBusy ? '...' : t.csvPreviewStepBtn}
                  </button>
                  {csvPreview && csvPreview.validCount > 0 && csvPreview.invalidCount === 0 && (
                    <button
                      type="button"
                      disabled={isCsvBusy}
                      onClick={() => handleImportCsv(false)}
                      className="min-h-[44px] flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold"
                    >
                      {t.importCsv} ({csvPreview.validCount})
                    </button>
                  )}
                  {csvPreview && csvPreview.validCount > 0 && csvPreview.invalidCount > 0 && (
                    <button
                      type="button"
                      disabled={isCsvBusy}
                      onClick={() => handleImportCsv(true)}
                      className="min-h-[44px] flex-1 py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold"
                    >
                      {t.csvImportValidOnlyBtn} ({csvPreview.validCount})
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Single Product (Catalogue or Unmatched Scan Issue) */}
      {showAddProductModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.issueAddProductBtn}</h3>
              <button
                type="button"
                onClick={() => setShowAddProductModal(false)}
                aria-label="Close"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              {productFormError && (
                <div className="mb-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {productFormError}
                </div>
              )}
              <form onSubmit={handleSaveProduct} className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold block mb-1">Barcode (EAN-13 / EAN-8 / UPC / Code-128)</label>
                  <input
                    type="text"
                    required
                    value={productForm.barcode}
                    onChange={(e) => setProductForm({ ...productForm, barcode: e.target.value })}
                    placeholder="e.g. 6161101234566"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Product Name</label>
                  <input
                    type="text"
                    required
                    value={productForm.name}
                    onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                    placeholder="e.g. Fresh Milk 500ml"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-semibold block mb-1">Brand (Optional)</label>
                    <input
                      type="text"
                      value={productForm.brand}
                      onChange={(e) => setProductForm({ ...productForm, brand: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Category</label>
                    <input
                      type="text"
                      value={productForm.category}
                      onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-semibold block mb-1">Base Price (KES)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={productForm.basePrice}
                      onChange={(e) => setProductForm({ ...productForm, basePrice: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Branch</label>
                    <select
                      value={productForm.branchId}
                      onChange={(e) => setProductForm({ ...productForm, branchId: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="">All Branches</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="font-semibold block mb-1">Stock</label>
                    <input
                      type="number"
                      min="0"
                      value={productForm.stock}
                      onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">{t.aisleOptional}</label>
                    <input
                      type="text"
                      value={productForm.aisle}
                      onChange={(e) => setProductForm({ ...productForm, aisle: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">{t.shelf}</label>
                    <input
                      type="text"
                      value={productForm.shelf}
                      onChange={(e) => setProductForm({ ...productForm, shelf: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddProductModal(false)}
                    className="min-h-[44px] flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProduct}
                    className="min-h-[44px] flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    {isSavingProduct ? 'Saving...' : t.issueAddProductBtn}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Promotion */}
      {showAddPromoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{t.addPromotion}</h3>
              <button
                type="button"
                onClick={() => {
                  setAddPromoError(null);
                  setShowAddPromoModal(false);
                }}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleCreatePromo} className="space-y-3">
              {addPromoError && (
                <div role="alert" className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {addPromoError}
                </div>
              )}
              <div>
                <label className="text-xs font-semibold block mb-1">Offer Title</label>
                <input
                  type="text"
                  required
                  value={newPromo.name}
                  onChange={(e) => setNewPromo({ ...newPromo, name: e.target.value })}
                  placeholder="e.g. 15% Off Cooking Oil Weekend"
                  className="w-full h-10 px-3 rounded-xl border text-xs"
                />
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">{t.promoType}</label>
                <select
                  value={newPromo.type}
                  onChange={(e) => setNewPromo({ ...newPromo, type: e.target.value as any })}
                  className="w-full h-10 px-3 rounded-xl border text-xs"
                >
                  <option value="percent_off">{t.percentOff}</option>
                  <option value="fixed_price">{t.fixedSalePrice}</option>
                  <option value="bundle">{t.buyMorePayLess}</option>
                </select>
              </div>

              {newPromo.type === 'percent_off' && (
                <div>
                  <label className="text-xs font-semibold block mb-1">Discount Percentage (%)</label>
                  <input
                    type="number"
                    value={newPromo.discountPercent}
                    onChange={(e) => setNewPromo({ ...newPromo, discountPercent: parseFloat(e.target.value) })}
                    className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                  />
                </div>
              )}

              {newPromo.type === 'fixed_price' && (
                <div>
                  <label className="text-xs font-semibold block mb-1">Special Fixed Price (KES)</label>
                  <input
                    type="number"
                    value={newPromo.fixedPrice}
                    onChange={(e) => setNewPromo({ ...newPromo, fixedPrice: parseFloat(e.target.value) })}
                    className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                  />
                </div>
              )}

              {newPromo.type === 'bundle' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-semibold block mb-1">Bundle Qty</label>
                    <input
                      type="number"
                      value={newPromo.bundleQuantity}
                      onChange={(e) => setNewPromo({ ...newPromo, bundleQuantity: parseInt(e.target.value, 10) })}
                      className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1">Bundle Total (KES)</label>
                    <input
                      type="number"
                      value={newPromo.bundlePrice}
                      onChange={(e) => setNewPromo({ ...newPromo, bundlePrice: parseFloat(e.target.value) })}
                      className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold block mb-1">Target Product Barcode</label>
                <input
                  type="text"
                  required
                  value={newPromo.productBarcode}
                  onChange={(e) => setNewPromo({ ...newPromo, productBarcode: e.target.value })}
                  placeholder="e.g. 6161101234566"
                  className="w-full h-10 px-3 rounded-xl border text-xs font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1">Branch Scope</label>
                <select
                  value={newPromo.branchId}
                  onChange={(e) => setNewPromo({ ...newPromo, branchId: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border text-xs"
                >
                  <option value="">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold block mb-1">Start Date</label>
                  <input
                    type="date"
                    value={newPromo.startDate}
                    onChange={(e) => setNewPromo({ ...newPromo, startDate: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1">End Date</label>
                  <input
                    type="date"
                    value={newPromo.endDate}
                    onChange={(e) => setNewPromo({ ...newPromo, endDate: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border text-xs"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddPromoError(null);
                    setShowAddPromoModal(false);
                  }}
                  className="flex-1 py-2.5 rounded-xl border text-xs font-semibold"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Save Offer
                </button>
              </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Generate One-Time Staff Temporary Password */}
      {tempPasswordStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-5 h-5 text-amber-600 shrink-0" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {t.generateStaffTempTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTempPasswordStaff(null);
                  setStaffTempPassword(null);
                  setStaffTempExpiresAt(null);
                  setStaffTempError(null);
                }}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0 space-y-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                <p className="font-bold text-slate-900 dark:text-white">{tempPasswordStaff.name}</p>
                <p className="text-slate-500">
                  {tempPasswordStaff.email} · {tempPasswordStaff.phone}
                </p>
              </div>

              {staffTempError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
                  {staffTempError}
                </div>
              )}

              {!staffTempPassword ? (
                <>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    Generating a temporary password immediately ends all active sessions for this staff member. The temporary password will be shown once, expires in 24 hours, works once, and forces a new password at their next sign-in.
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setTempPasswordStaff(null);
                        setStaffTempPassword(null);
                        setStaffTempError(null);
                      }}
                      className="flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      {t.cancel}
                    </button>
                    <button
                      type="button"
                      disabled={isGeneratingStaffTemp}
                      onClick={handleGenerateStaffTempPassword}
                      className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold"
                    >
                      {isGeneratingStaffTemp ? 'Generating...' : 'Generate Temporary Password'}
                    </button>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 leading-relaxed">
                    {t.tempPasswordOneTimeWarning}
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-900 text-emerald-300 font-mono text-sm flex items-center justify-between gap-2">
                    <span className="break-all select-all">{staffTempPassword}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(staffTempPassword);
                        setCopiedStaffTemp(true);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-sans font-semibold flex items-center gap-1 shrink-0"
                    >
                      {copiedStaffTemp ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedStaffTemp ? t.passwordCopied : t.copyPassword}</span>
                    </button>
                  </div>
                  {staffTempExpiresAt && (
                    <p className="text-[11px] text-slate-500">
                      Expires: {new Date(staffTempExpiresAt).toLocaleString()}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setTempPasswordStaff(null);
                      setStaffTempPassword(null);
                      setStaffTempExpiresAt(null);
                      setStaffTempError(null);
                    }}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    Done (Clear From Screen)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Coupon & Promo Code */}
      {showCouponModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingCoupon ? t.updateCouponBtn : t.createCouponBtn}
              </h3>
              <button
                type="button"
                onClick={() => setShowCouponModal(false)}
                aria-label="Close"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              {couponFormError && (
                <div className="mb-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {couponFormError}
                </div>
              )}
              <form onSubmit={handleSaveCoupon} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">{t.couponCodeLabel}</label>
                    <input
                      type="text"
                      required
                      minLength={4}
                      maxLength={16}
                      pattern="[A-Za-z0-9]{4,16}"
                      value={couponForm.code}
                      onChange={(e) =>
                        setCouponForm({
                          ...couponForm,
                          code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                        })
                      }
                      placeholder="SAVE10"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono uppercase"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">{t.couponTypeLabel}</label>
                    <select
                      value={couponForm.type}
                      onChange={(e) => setCouponForm({ ...couponForm, type: e.target.value as CouponType })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="percent_cart">{t.couponTypePercentCart}</option>
                      <option value="fixed_kes_cart">{t.couponTypeFixedKesCart}</option>
                      <option value="bonus_points">{t.couponTypeBonusPoints}</option>
                      <option value="percent_product">{t.couponTypePercentProduct}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">{t.couponTitleEnLabel}</label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={couponForm.titleEn}
                      onChange={(e) => setCouponForm({ ...couponForm, titleEn: e.target.value })}
                      placeholder="10% Off Your Cart"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">{t.couponTitleSwLabel}</label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={couponForm.titleSw}
                      onChange={(e) => setCouponForm({ ...couponForm, titleSw: e.target.value })}
                      placeholder="Punguzo la 10% kwa Toroli"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">{t.couponValueLabel}</label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={couponForm.type === 'percent_cart' || couponForm.type === 'percent_product' ? 100 : undefined}
                      value={couponForm.value}
                      onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">{t.couponMinCartLabel}</label>
                    <input
                      type="number"
                      min={0}
                      value={couponForm.minCartTotalKes}
                      onChange={(e) => setCouponForm({ ...couponForm, minCartTotalKes: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>

                {couponForm.type === 'percent_product' && (
                  <div>
                    <label className="font-semibold block mb-1">{t.couponTargetProductLabel}</label>
                    <input
                      type="text"
                      required
                      list="owner-coupon-products-list"
                      value={couponForm.targetBarcode}
                      onChange={(e) => setCouponForm({ ...couponForm, targetBarcode: e.target.value })}
                      placeholder="Enter or pick product barcode"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                    <datalist id="owner-coupon-products-list">
                      {products.map((pr) => (
                        <option key={pr.id} value={pr.barcode}>
                          {pr.name} ({pr.barcode})
                        </option>
                      ))}
                    </datalist>
                  </div>
                )}

                <div>
                  <label className="font-semibold block mb-1.5">{t.couponBranchesLabel}</label>
                  <div className="p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 space-y-2 max-h-36 overflow-y-auto">
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={couponForm.branchIds.length === 0}
                        onChange={() => setCouponForm({ ...couponForm, branchIds: [] })}
                        className="rounded text-emerald-600"
                      />
                      <span>{t.couponAllBranchesLabel}</span>
                    </label>
                    {branches.map((br) => {
                      const checked = couponForm.branchIds.includes(br.id);
                      return (
                        <label key={br.id} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const nextIds = checked
                                ? couponForm.branchIds.filter((id) => id !== br.id)
                                : [...couponForm.branchIds, br.id];
                              setCouponForm({ ...couponForm, branchIds: nextIds });
                            }}
                            className="rounded text-emerald-600"
                          />
                          <span>{br.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">{t.couponStartDateLabel}</label>
                    <input
                      type="date"
                      required
                      value={couponForm.startDate}
                      onChange={(e) => setCouponForm({ ...couponForm, startDate: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">{t.couponEndDateLabel}</label>
                    <input
                      type="date"
                      required
                      value={couponForm.endDate}
                      onChange={(e) => setCouponForm({ ...couponForm, endDate: e.target.value })}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">{t.couponMaxTotalUsesLabel}</label>
                    <input
                      type="number"
                      min={1}
                      value={couponForm.maxTotalUses}
                      onChange={(e) => setCouponForm({ ...couponForm, maxTotalUses: e.target.value })}
                      placeholder="Unlimited"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">{t.couponMaxPerShopperLabel}</label>
                    <input
                      type="number"
                      min={1}
                      value={couponForm.maxUsesPerShopper}
                      onChange={(e) => setCouponForm({ ...couponForm, maxUsesPerShopper: e.target.value })}
                      placeholder="Unlimited"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={couponForm.hiddenCodeOnly}
                    onChange={(e) => setCouponForm({ ...couponForm, hiddenCodeOnly: e.target.checked })}
                    className="mt-0.5 rounded text-emerald-600"
                  />
                  <span className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
                    {t.couponHiddenCodeOnlyLabel}
                  </span>
                </label>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCouponModal(false)}
                    className="min-h-[44px] flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingCoupon}
                    className="min-h-[44px] flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    {isSavingCoupon ? 'Saving...' : editingCoupon ? t.updateCouponBtn : t.createCouponBtn}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Edit Branch Store Info (Owner Only) */}
      {editingBranchInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in motion-reduce:animate-none">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="p-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {t.editStoreInfoBtn}: {editingBranchInfo.name}
                </h3>
                <p className="text-[11px] text-slate-500 font-mono">{editingBranchInfo.code}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingBranchInfo(null)}
                aria-label="Close"
                className="min-w-[44px] min-h-[44px] p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 pt-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              <form onSubmit={handleSaveBranchInfo} className="space-y-4 text-xs">
                {branchInfoFeedback && (
                  <div
                    role="alert"
                    className={`p-3 rounded-xl border font-semibold ${
                      branchInfoFeedback.type === 'error'
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {branchInfoFeedback.text}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="font-semibold block mb-1">Phone</label>
                    <input
                      type="tel"
                      value={branchInfoPhone}
                      onChange={(e) => setBranchInfoPhone(e.target.value)}
                      placeholder="+2547..."
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Street / Address</label>
                    <input
                      type="text"
                      value={branchInfoStreet}
                      onChange={(e) => setBranchInfoStreet(e.target.value)}
                      placeholder="e.g. Waiyaki Way"
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">City / Town</label>
                    <input
                      type="text"
                      value={branchInfoCity}
                      onChange={(e) => setBranchInfoCity(e.target.value)}
                      placeholder="e.g. Nairobi"
                      className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>

                {/* Weekday Opening Hours (Mon-Sun) */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-white">{t.storeWeeklyHours}</span>
                    <span className="text-[11px] text-slate-500">East Africa Time (EAT)</span>
                  </div>
                  <div className="space-y-2">
                    {WEEKDAY_ORDER.map((day) => {
                      const labelKey =
                        day === 'mon'
                          ? t.weekdayMon
                          : day === 'tue'
                          ? t.weekdayTue
                          : day === 'wed'
                          ? t.weekdayWed
                          : day === 'thu'
                          ? t.weekdayThu
                          : day === 'fri'
                          ? t.weekdayFri
                          : day === 'sat'
                          ? t.weekdaySat
                          : t.weekdaySun;
                      const entry = branchInfoHours[day] || { open: '08:00', close: '21:00', closed: false };
                      return (
                        <div key={day} className="grid grid-cols-12 items-center gap-2">
                          <span className="col-span-4 sm:col-span-3 font-semibold text-slate-700 dark:text-slate-200">
                            {labelKey}
                          </span>
                          <label className="col-span-3 sm:col-span-3 flex items-center gap-1.5 cursor-pointer min-h-[44px]">
                            <input
                              type="checkbox"
                              checked={Boolean(entry.closed)}
                              onChange={(e) =>
                                setBranchInfoHours((prev) => ({
                                  ...prev,
                                  [day]: { ...entry, closed: e.target.checked },
                                }))
                              }
                              className="rounded text-emerald-600"
                            />
                            <span>{t.storeClosedAllDay}</span>
                          </label>
                          <div className="col-span-5 sm:col-span-6 flex items-center gap-1.5">
                            <input
                              type="time"
                              disabled={Boolean(entry.closed)}
                              value={entry.open}
                              aria-label={`${labelKey} open`}
                              onChange={(e) =>
                                setBranchInfoHours((prev) => ({
                                  ...prev,
                                  [day]: { ...entry, open: e.target.value },
                                }))
                              }
                              className="flex-1 h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 font-mono"
                            />
                            <span className="text-slate-400">–</span>
                            <input
                              type="time"
                              disabled={Boolean(entry.closed)}
                              value={entry.close}
                              aria-label={`${labelKey} close`}
                              onChange={(e) =>
                                setBranchInfoHours((prev) => ({
                                  ...prev,
                                  [day]: { ...entry, close: e.target.value },
                                }))
                              }
                              className="flex-1 h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 disabled:opacity-40 font-mono"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Holiday Closures */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2.5">
                  <span className="font-bold text-slate-900 dark:text-white block">{t.storeHolidaysTitle}</span>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="date"
                      value={newHolidayDate}
                      onChange={(e) => setNewHolidayDate(e.target.value)}
                      aria-label={t.storeHolidayDateLabel}
                      className="h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <input
                      type="text"
                      maxLength={60}
                      value={newHolidayLabel}
                      onChange={(e) => setNewHolidayLabel(e.target.value)}
                      placeholder={t.storeHolidayNameLabel}
                      aria-label={t.storeHolidayNameLabel}
                      className="flex-1 min-w-[140px] h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!/^\d{4}-\d{2}-\d{2}$/.test(newHolidayDate)) return;
                        if (branchInfoHolidays.some((h) => h.date === newHolidayDate)) return;
                        setBranchInfoHolidays((prev) => [
                          ...prev,
                          newHolidayLabel.trim()
                            ? { date: newHolidayDate, label: newHolidayLabel.trim() }
                            : { date: newHolidayDate },
                        ]);
                        setNewHolidayDate('');
                        setNewHolidayLabel('');
                      }}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white font-semibold"
                    >
                      {t.storeAddHolidayBtn}
                    </button>
                  </div>
                  {branchInfoHolidays.length > 0 && (
                    <div className="space-y-1.5">
                      {branchInfoHolidays.map((h) => (
                        <div
                          key={h.date}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                        >
                          <span>
                            <strong className="font-mono">{h.date}</strong>
                            {h.label ? ` · ${h.label}` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setBranchInfoHolidays((prev) => prev.filter((item) => item.date !== h.date))
                            }
                            className="min-h-[36px] px-2 text-rose-600 font-semibold hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Branch Services */}
                <div className="space-y-2">
                  <span className="font-bold text-slate-900 dark:text-white block">
                    {t.storeServicesInputLabel}
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {BRANCH_SERVICE_PRESETS.map((svc) => {
                      const label =
                        svc === 'parking'
                          ? t.serviceParking
                          : svc === 'bakery'
                          ? t.serviceBakery
                          : svc === 'pharmacy'
                          ? t.servicePharmacy
                          : svc === 'butchery'
                          ? t.serviceButchery
                          : svc === 'fresh_produce'
                          ? t.serviceFreshProduce
                          : svc === 'deli'
                          ? t.serviceDeli
                          : svc === 'atm'
                          ? t.serviceAtm
                          : t.serviceWheelchairAccess;
                      const checked = branchInfoServices.includes(svc);
                      return (
                        <label
                          key={svc}
                          className="min-h-[44px] flex items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setBranchInfoServices((prev) =>
                                checked ? prev.filter((s) => s !== svc) : [...prev, svc]
                              )
                            }
                            className="rounded text-emerald-600"
                          />
                          <span className="truncate">{label}</span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={36}
                      value={customServiceInput}
                      onChange={(e) => setCustomServiceInput(e.target.value)}
                      placeholder="Add custom service (e.g. EV Charging)"
                      className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customServiceInput.trim();
                        if (!clean || branchInfoServices.includes(clean)) return;
                        setBranchInfoServices((prev) => [...prev, clean]);
                        setCustomServiceInput('');
                      }}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      + Add
                    </button>
                  </div>
                  {branchInfoServices.some(
                    (s) => !(BRANCH_SERVICE_PRESETS as readonly string[]).includes(s)
                  ) && (
                    <div className="flex flex-wrap gap-1.5">
                      {branchInfoServices
                        .filter((s) => !(BRANCH_SERVICE_PRESETS as readonly string[]).includes(s))
                        .map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() =>
                              setBranchInfoServices((prev) => prev.filter((x) => x !== s))
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300"
                          >
                            {s} ×
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                {/* Short Bilingual Notice (max 140 chars each) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between mb-1">
                      <label className="font-semibold">{t.storeNoticeEnLabel}</label>
                      <span className="text-[11px] font-mono text-slate-400">
                        {branchInfoNoticeEn.length}/140
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={140}
                      value={branchInfoNoticeEn}
                      onChange={(e) => setBranchInfoNoticeEn(e.target.value)}
                      placeholder="e.g. Closed Monday for stocktake"
                      className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <label className="font-semibold">{t.storeNoticeSwLabel}</label>
                      <span className="text-[11px] font-mono text-slate-400">
                        {branchInfoNoticeSw.length}/140
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={140}
                      value={branchInfoNoticeSw}
                      onChange={(e) => setBranchInfoNoticeSw(e.target.value)}
                      placeholder="k.m. Imefungwa Jumatatu kwa hesabu ya bidhaa"
                      className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingBranchInfo(null)}
                    className="min-h-[44px] flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingBranchInfo}
                    className="min-h-[44px] flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold"
                  >
                    {isSavingBranchInfo ? '...' : t.saveStoreInfoBtn}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
