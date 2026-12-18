// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import { PortalType, StaffPermissions, User } from '../types';

export type GestureMenuIconKey =
  | 'scan'
  | 'cart'
  | 'lists'
  | 'price_check'
  | 'rewards'
  | 'history'
  | 'till'
  | 'stock'
  | 'promotions'
  | 'reports'
  | 'branches'
  | 'staff'
  | 'catalogue'
  | 'issues'
  | 'analytics'
  | 'audit'
  | 'metrics'
  | 'supermarkets'
  | 'users'
  | 'health'
  | 'settings'
  | 'exit';

export interface GestureMenuItem {
  id: string;
  label: string;
  icon: GestureMenuIconKey;
  kind: 'section' | 'settings' | 'exit';
  /** Safe read/navigation tab identifier inside the active role view. */
  targetTab?: string;
  /** Strictly non-destructive guarantee: gesture menu never triggers deletes, approvals, transfers, or sign-out. */
  destructive: false;
}

export interface GestureUserPreferences {
  /** Off by default — user must opt in via first-use consent dialog. */
  consentAccepted: boolean;
  /** Whether hand-gesture mode is enabled for this user. */
  enabled: boolean;
  /** Whether hands-free clap-to-deploy microphone trigger is armed. */
  clapToDeploy: boolean;
  /** Number of claps required to deploy (default 2 = double-clap). */
  clapCount: 1 | 2;
}

export const DEFAULT_GESTURE_PREFERENCES: GestureUserPreferences = {
  consentAccepted: false,
  enabled: false,
  clapToDeploy: false,
  clapCount: 2,
};

const PREFS_KEY_PREFIX = 'smartcart_gesture_prefs_v1_';

export function getGesturePrefsStorageKey(userId: string): string {
  return `${PREFS_KEY_PREFIX}${userId}`;
}

export function loadGesturePreferences(userId: string | null | undefined): GestureUserPreferences {
  if (!userId) return { ...DEFAULT_GESTURE_PREFERENCES };
  try {
    const raw = localStorage.getItem(getGesturePrefsStorageKey(userId));
    if (!raw) return { ...DEFAULT_GESTURE_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<GestureUserPreferences>;
    return {
      consentAccepted: Boolean(parsed.consentAccepted),
      enabled: Boolean(parsed.enabled),
      clapToDeploy: Boolean(parsed.clapToDeploy),
      clapCount: parsed.clapCount === 1 ? 1 : 2,
    };
  } catch {
    return { ...DEFAULT_GESTURE_PREFERENCES };
  }
}

export function saveGesturePreferences(
  userId: string | null | undefined,
  prefs: GestureUserPreferences
): void {
  if (!userId) return;
  try {
    localStorage.setItem(getGesturePrefsStorageKey(userId), JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export interface GestureMenuLabels {
  navScan?: string;
  navCart?: string;
  shoppingLists?: string;
  navPriceCheck?: string;
  navRewards?: string;
  navReceipts?: string;
  tillVerification?: string;
  branchStock?: string;
  promotions?: string;
  reports?: string;
  branches?: string;
  staff?: string;
  catalogue?: string;
  needsAttention?: string;
  analytics?: string;
  auditLog?: string;
  metrics?: string;
  supermarkets?: string;
  users?: string;
  systemHealth?: string;
  settings?: string;
  exit?: string;
}

const DEFAULT_STAFF_PERMS: StaffPermissions = {
  viewStock: false,
  editStock: false,
  viewPrices: false,
  editPrices: false,
  managePromotions: false,
  verifyCarts: true,
  viewReports: false,
};

/**
 * Builds the vertical navigation menu strictly for the signed-in user's role
 * and existing permission matrix. Never includes destructive actions
 * (no delete, approve, transfer, reset, suspend, or sign-out).
 */
export function buildGestureMenuForUser(
  user: Pick<User, 'role' | 'permissions' | 'mustChangePassword'> | null | undefined,
  activePortal?: PortalType,
  labels: GestureMenuLabels = {}
): GestureMenuItem[] {
  if (!user || user.mustChangePassword) {
    return [];
  }

  const items: GestureMenuItem[] = [];

  if (user.role === 'shopper') {
    items.push(
      { id: 'shopper:scan', label: labels.navScan || 'Scan', icon: 'scan', kind: 'section', targetTab: 'scan', destructive: false },
      { id: 'shopper:cart', label: labels.navCart || 'My Cart', icon: 'cart', kind: 'section', targetTab: 'cart', destructive: false },
      { id: 'shopper:lists', label: labels.shoppingLists || 'Shopping Lists', icon: 'lists', kind: 'section', targetTab: 'lists', destructive: false },
      { id: 'shopper:price_check', label: labels.navPriceCheck || 'Price Check', icon: 'price_check', kind: 'section', targetTab: 'price_check', destructive: false },
      { id: 'shopper:rewards', label: labels.navRewards || 'Rewards', icon: 'rewards', kind: 'section', targetTab: 'rewards', destructive: false },
      { id: 'shopper:history', label: labels.navReceipts || 'Receipts', icon: 'history', kind: 'section', targetTab: 'history', destructive: false }
    );
  } else if (user.role === 'staff') {
    const perms: StaffPermissions = user.permissions ?? DEFAULT_STAFF_PERMS;
    if (perms.verifyCarts) {
      items.push({
        id: 'staff:till',
        label: labels.tillVerification || 'Till Verification',
        icon: 'till',
        kind: 'section',
        targetTab: 'till',
        destructive: false,
      });
    }
    if (perms.viewStock) {
      items.push({
        id: 'staff:stock',
        label: labels.branchStock || 'Branch Stock',
        icon: 'stock',
        kind: 'section',
        targetTab: 'stock',
        destructive: false,
      });
    }
    if (perms.managePromotions) {
      items.push({
        id: 'staff:promotions',
        label: labels.promotions || 'Promotions',
        icon: 'promotions',
        kind: 'section',
        targetTab: 'promotions',
        destructive: false,
      });
    }
    if (perms.viewReports) {
      items.push({
        id: 'staff:reports',
        label: labels.reports || 'Branch Reports',
        icon: 'reports',
        kind: 'section',
        targetTab: 'reports',
        destructive: false,
      });
    }
  } else if (user.role === 'owner') {
    items.push(
      { id: 'owner:branches', label: labels.branches || 'Branches', icon: 'branches', kind: 'section', targetTab: 'branches', destructive: false },
      { id: 'owner:catalogue', label: labels.catalogue || 'Catalogue', icon: 'catalogue', kind: 'section', targetTab: 'catalogue', destructive: false },
      { id: 'owner:issues', label: labels.needsAttention || 'Needs Attention', icon: 'issues', kind: 'section', targetTab: 'issues', destructive: false },
      { id: 'owner:promotions', label: labels.promotions || 'Promotions', icon: 'promotions', kind: 'section', targetTab: 'promotions', destructive: false },
      { id: 'owner:analytics', label: labels.analytics || 'Analytics', icon: 'analytics', kind: 'section', targetTab: 'analytics', destructive: false },
      { id: 'owner:reports', label: labels.reports || 'Audits & Reports', icon: 'reports', kind: 'section', targetTab: 'reports', destructive: false }
    );
  } else if (user.role === 'admin') {
    items.push(
      { id: 'admin:analytics', label: labels.analytics || 'Analytics', icon: 'analytics', kind: 'section', targetTab: 'analytics', destructive: false },
      { id: 'admin:metrics', label: labels.metrics || 'Metrics', icon: 'metrics', kind: 'section', targetTab: 'metrics', destructive: false },
      { id: 'admin:reports', label: labels.reports || 'Reports', icon: 'reports', kind: 'section', targetTab: 'reports', destructive: false },
      { id: 'admin:supermarkets', label: labels.supermarkets || 'Supermarkets', icon: 'supermarkets', kind: 'section', targetTab: 'supermarkets', destructive: false },
      { id: 'admin:health', label: labels.systemHealth || 'System Health', icon: 'health', kind: 'section', targetTab: 'health', destructive: false },
      { id: 'admin:audit', label: labels.auditLog || 'Audit Log', icon: 'audit', kind: 'section', targetTab: 'audit', destructive: false }
    );
  }

  // Silence unused parameter lint while preserving portal context signature
  void activePortal;

  // Always include safe Settings and Exit at the bottom
  items.push(
    {
      id: 'common:settings',
      label: labels.settings || 'Settings',
      icon: 'settings',
      kind: 'settings',
      destructive: false,
    },
    {
      id: 'common:exit',
      label: labels.exit || 'Exit',
      icon: 'exit',
      kind: 'exit',
      destructive: false,
    }
  );

  return items;
}

export type CameraErrorCode =
  | 'denied'
  | 'no_camera'
  | 'unsupported'
  | 'in_use'
  | 'model_failed'
  | 'unknown';

export function classifyCameraError(err: unknown): CameraErrorCode {
  if (!err || typeof err !== 'object') return 'unknown';
  const name = 'name' in err ? String((err as { name: unknown }).name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'denied';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'no_camera';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'in_use';
  }
  return 'unknown';
}

export interface MediaDevicesLike {
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  enumerateDevices?: () => Promise<Array<{ kind: string; label?: string }>>;
}

export interface GestureDeviceCapability {
  supported: boolean;
  showTriggerButton: boolean;
  hasVideoInput: boolean;
  isPhoneViewport: boolean;
}

/**
 * Determines whether the Gesture Menu button should be shown.
 * Visible on desktops/tablets with a camera; hidden on phone viewports (< 768px)
 * unless a front camera / videoinput device is available.
 */
export async function detectGestureDeviceCapability(
  mediaDevices: MediaDevicesLike | undefined,
  viewportWidth: number
): Promise<GestureDeviceCapability> {
  const isPhoneViewport = viewportWidth < 768;

  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    return {
      supported: false,
      showTriggerButton: !isPhoneViewport, // desktop still shows button so user gets a clear unsupported fallback
      hasVideoInput: false,
      isPhoneViewport,
    };
  }

  let hasVideoInput = true;
  let hasFrontCamera = false;

  if (typeof mediaDevices.enumerateDevices === 'function') {
    try {
      const devices = await mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      hasVideoInput = videoInputs.length > 0;
      // Before permission is granted, labels are empty strings on mobile browsers —
      // having any videoinput on a phone means a camera (typically front-capable) exists.
      hasFrontCamera = videoInputs.some((d) => {
        const label = (d.label || '').toLowerCase();
        return (
          label === '' ||
          label.includes('front') ||
          label.includes('user') ||
          label.includes('facetime') ||
          label.includes('selfie') ||
          label.includes('integrated')
        );
      });
    } catch {
      hasVideoInput = true;
      hasFrontCamera = !isPhoneViewport;
    }
  }

  const showTriggerButton = isPhoneViewport ? hasVideoInput && hasFrontCamera : hasVideoInput;

  return {
    supported: true,
    showTriggerButton,
    hasVideoInput,
    isPhoneViewport,
  };
}
