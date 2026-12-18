// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import fs from 'fs';
import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import path from 'path';
import crypto from 'crypto';
import {
  db,
  getDbFilePath,
  hashPassword,
  verifyPassword,
  createDefaultLoyaltySettings,
  recordScanEvent,
  recordSecurityEvent,
  validateDatabaseBackupPayload,
} from './src/server/db';
import { logger, captureExceptionToMonitoring } from './src/server/logger';
import {
  validateRequest,
  dateRangeQuerySchema,
  priceHistoryQuerySchema,
  compareSupermarketsQuerySchema,
  cartAddBodySchema,
  cartQuantityBodySchema,
  adminOnboardSupermarketBodySchema,
} from './src/server/validation';
import {
  createBackup,
  listBackups,
  resolveSafeBackupPath,
  getBackupTelemetry,
  getBackupKeepCount,
  getBackupIntervalHours,
  startBackupScheduler,
} from './src/server/backups';
import {
  getAdminAnalytics,
  buildAnalyticsCsv,
  getOwnerAnalytics,
  buildOwnerAnalyticsCsv,
  clearAnalyticsCache,
  normalizeAnalyticsRange,
} from './src/server/analytics';
import { LEGAL_DOCUMENTS_VERSION } from './src/config/legal';
import { LOCALE_CONFIG, formatCurrency } from './src/config/locale';
import {
  sendEmail,
  normalizeAndValidateEmail,
  getEmailDailyStats,
  EmailLanguage,
  buildPasswordResetOtpEmail,
  buildAdminResetLinkEmail,
  buildPasswordChangedEmail,
  buildSupermarketApplicationEmail,
  buildSupermarketStatusEmail,
} from './src/server/mailer';
import { validateBarcode } from './src/utils/barcode';
import { GoogleGenAI, Content } from '@google/genai';
import {
  User,
  PortalType,
  Supermarket,
  Cart,
  CartItem,
  Product,
  BranchProduct,
  Promotion,
  Coupon,
  CouponType,
  PublicBranchCoupon,
  SharedCartMember,
  SharedCartNotice,
  AuditLog,
  Branch,
  Announcement,
  SupportTicket,
  PasswordResetRequestDetails,
  ShoppingList,
  ShoppingListItem,
  LoyaltyTransaction,
  LoyaltyPointsSummary,
  LoyaltySettings,
  LoyaltyLedgerEntry,
  LoyaltyLedgerEntryType,
  RewardItem,
  RewardRedemptionOrder,
  RedemptionStatus,
  StaffPermissions,
  STAFF_PRESETS,
  PriceCheckProductInfo,
  PriceCheckBranchCompareItem,
  PriceCheckResponse,
  ShopperSearchProduct,
  ProductIssueType,
  ProductIssueRecord,
  ProductIssueAlert,
  CsvImportPreviewRow,
  CsvImportPreviewError,
  FeedbackCategory,
  BarcodeFormat,
  WebAuthnCredentialRecord,
  PushTokenRecord,
  MobileAppConfig,
  WeekdayKey,
  BranchOpeningHours,
  BranchHolidayClosure,
  CartReceiptData,
  OwnerCartAuditReport,
  AdminCartAuditSummary,
} from './src/types';
import { WEEKDAY_ORDER, isValidTime24h } from './src/utils/storeHours';
import {
  bufferToBase64Url,
  resolveRequestRpIdAndOrigin,
  verifyWebAuthnRegistration,
  verifyWebAuthnAssertion,
  isVoiceUnlockAllowedForRole,
  isVoiceUnlockAllowedForPortal,
  validateVoicePassphrase,
  extractVoiceTranscriptCandidates,
} from './src/server/unlockAuth';
import { computeBudgetSummary, doesProductMatchListItem } from './src/utils/shoppingHelpers';
import {
  ALLOWED_APPLICANT_ROLES,
  ALLOWED_BUSINESS_TYPES,
  normalizeKenyanPhone,
  sanitizePlainText,
  validateBusinessRegNumber,
  validateGeoCoordinatesInput,
  validateKraPin,
  validateNationalIdOrPassport,
  validatePermitNumber,
} from './src/utils/supermarketValidation';
import {
  buildAdminSupermarketDetail,
  createDefaultVerificationChecklist,
  IncomingDocCandidate,
  isChecklistComplete,
  parseMultipartApplicationRequest,
  protectNationalIdNumber,
  resolveSafeApplicationDocPath,
  sanitizeSupermarketAdminList,
  sanitizeSupermarketPublic,
  validateAndSaveApplicationDocuments,
} from './src/server/supermarketVerification';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const PORTAL_BY_ROLE: Record<string, string> = {
  shopper: 'shopper',
  staff: 'staff',
  owner: 'management',
  admin: 'admin',
};

export const app = express();
app.use(
  helmet({
    // Keep iframe preview compatibility, Google Sign-In popups, and camera/WebAssembly support
    // while enforcing CSP & core security headers (X-Content-Type-Options, HSTS, Referrer-Policy, etc.)
    frameguard: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "'unsafe-inline'",
          "'wasm-unsafe-eval'",
          'https://accounts.google.com',
          'https://cdn.jsdelivr.net',
        ],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", 'https:', 'wss:', 'ws:'],
        workerSrc: ["'self'", 'blob:'],
        frameSrc: ["'self'", 'https://accounts.google.com'],
        frameAncestors: [
          "'self'",
          'https://aistudio.google.com',
          'https://*.google.com',
          'https://*.googleusercontent.com',
          'https://*.run.app',
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
  })
);
app.use('/api/ai', express.json({ limit: '32kb' }));
app.use(['/api/supermarket/apply', '/api/supermarkets/apply'], express.json({ limit: '25mb' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Track server uptime and 5xx errors in the past 24h (health telemetry, zero secrets)
const SERVER_STARTED_AT = Date.now();
const serverErrorTimestamps: number[] = [];

function recordServerErrorTimestamp() {
  const now = Date.now();
  serverErrorTimestamps.push(now);
  const cutoff = now - 24 * 60 * 60 * 1000;
  while (serverErrorTimestamps.length > 0 && serverErrorTimestamps[0] < cutoff) {
    serverErrorTimestamps.shift();
  }
}

function sanitizeErrorForLog(err: unknown): string {
  const rawMsg =
    err instanceof Error
      ? `${err.name}: ${err.message}`
      : typeof err === 'string'
        ? err
        : 'Non-error rejection or exception';

  let safe = rawMsg
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\bSc![A-Za-z0-9]{8,}\b/g, '[redacted]');

  const secretEnvVars = [
    process.env.ADMIN_SETUP_KEY,
    process.env.ADMIN_PASSWORD,
    process.env.GEMINI_API_KEY,
    process.env.SMTP_PASS,
    process.env.RESEND_API_KEY,
  ];
  for (const secret of secretEnvVars) {
    if (secret && secret.length >= 4 && safe.includes(secret)) {
      safe = safe.split(secret).join('[redacted]');
    }
  }
  return safe;
}

if (!(globalThis as any).__smartcartProcessSafetyHandlersRegistered) {
  (globalThis as any).__smartcartProcessSafetyHandlersRegistered = true;

  process.on('unhandledRejection', (reason) => {
    recordServerErrorTimestamp();
    console.error('[Process] Unhandled promise rejection (kept running):', sanitizeErrorForLog(reason));
  });

  process.on('uncaughtException', (err: any) => {
    recordServerErrorTimestamp();
    console.error('[Process] Uncaught exception:', sanitizeErrorForLog(err));
    if (err?.syscall === 'listen' && (err?.code === 'EADDRINUSE' || err?.code === 'EACCES')) {
      process.exit(1);
    }
  });
}

let cachedPackageVersion = '1.0.0';
try {
  const pkgPath = path.resolve(process.cwd(), 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkgParsed = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    if (typeof pkgParsed?.version === 'string') cachedPackageVersion = pkgParsed.version;
  }
} catch {
  // Ignore package version lookup failures
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    if (res.statusCode >= 500) {
      const now = Date.now();
      serverErrorTimestamps.push(now);
      const cutoff = now - 24 * 60 * 60 * 1000;
      while (serverErrorTimestamps.length > 0 && serverErrorTimestamps[0] < cutoff) {
        serverErrorTimestamps.shift();
      }
      logger.error(
        { method: req.method, path: req.path, statusCode: res.statusCode, durationMs },
        'HTTP 5xx response'
      );
    } else if (req.path.startsWith('/api/') && req.path !== '/healthz') {
      logger.info(
        { method: req.method, path: req.path, statusCode: res.statusCode, durationMs },
        'API request'
      );
    }
  });
  next();
});

// Handle oversized request bodies and invalid JSON cleanly (especially strict 32kb cap on /api/ai/*)
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({ error: 'Request payload is too large.', code: 'PAYLOAD_TOO_LARGE' });
  }
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'Invalid JSON request body.', code: 'INVALID_JSON' });
  }
  next(err);
});

function getAppBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const protoHeader = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const proto = protoHeader.split(',')[0].trim();
  const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

function getAllowedMobileCorsOrigins(): Set<string> {
  const raw = process.env.MOBILE_ALLOWED_ORIGINS || '';
  const set = new Set<string>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim().replace(/\/+$/, '');
    if (!trimmed || trimmed === '*' || trimmed.toLowerCase() === 'null') continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'capacitor:' || parsed.protocol === 'ionic:') {
        set.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin strings
    }
  }
  return set;
}

function isOriginAllowed(origin: string, req: Request): boolean {
  const normalized = origin.trim().replace(/\/+$/, '');
  if (!normalized || normalized === '*' || normalized.toLowerCase() === 'null') return false;

  const sameOriginProto = ((req.headers['x-forwarded-proto'] as string) || req.protocol || 'http').split(',')[0].trim();
  const sameOriginHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  if (sameOriginHost && normalized === `${sameOriginProto}://${sameOriginHost}`) {
    return true;
  }

  const configuredAppUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configuredAppUrl) {
    try {
      if (normalized === new URL(configuredAppUrl).origin) return true;
    } catch {
      // ignore invalid APP_URL
    }
  }

  return getAllowedMobileCorsOrigins().has(normalized);
}

// Configurable CORS allow-list (MOBILE_ALLOWED_ORIGINS empty by default).
// Native apps omit Origin and are unaffected; unknown browser origins are refused on API routes.
app.use((req: Request, res: Response, next: NextFunction) => {
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') {
    return next();
  }

  const isApiOrPreflight = req.path.startsWith('/api/') || req.path === '/healthz' || req.method === 'OPTIONS';
  if (!isApiOrPreflight) {
    return next();
  }

  if (isOriginAllowed(originHeader, req)) {
    res.setHeader('Access-Control-Allow-Origin', originHeader.trim());
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Guest-Id, X-Client-Type, X-Client-Platform'
    );
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  }

  return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
});

// CSRF protection: verify Origin/Referer on all state-changing API routes.
// When Origin is present, the CORS middleware above already validated it via isOriginAllowed().
// When Origin is absent (e.g. some form/fetch contexts), validate Referer's origin if present.
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
app.use((req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith('/api/') || !STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
    return next();
  }

  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.trim()) {
    if (!isOriginAllowed(originHeader, req)) {
      return res.status(403).json({ error: 'Forbidden: Request origin is not allowed.' });
    }
    return next();
  }

  const refererHeader = req.headers.referer;
  if (typeof refererHeader === 'string' && refererHeader.trim()) {
    try {
      const refererOrigin = new URL(refererHeader.trim()).origin;
      if (!isOriginAllowed(refererOrigin, req)) {
        return res.status(403).json({ error: 'Forbidden: Cross-site request blocked by CSRF policy.' });
      }
    } catch {
      return res.status(403).json({ error: 'Forbidden: Invalid Referer header.' });
    }
  }

  return next();
});

// Public Mobile App Configuration Endpoint (returns zero secrets or user PII)
app.get('/api/v1/app-config', (_req, res) => {
  const rawMaintenance = (process.env.MOBILE_MAINTENANCE_MESSAGE || '').trim();
  const normalizedMaintenance = ['none', 'null', 'false', 'off'].includes(rawMaintenance.toLowerCase())
    ? ''
    : rawMaintenance;
  const payload: MobileAppConfig = {
    minSupportedAppVersion: process.env.MOBILE_MIN_APP_VERSION?.trim() || '1.0.0',
    currentAppVersion: process.env.MOBILE_CURRENT_APP_VERSION?.trim() || '1.0.0',
    maintenanceMessage: normalizedMaintenance,
    supportedLanguages: ['en', 'sw'],
    privacyVersion: LEGAL_DOCUMENTS_VERSION,
    termsVersion: LEGAL_DOCUMENTS_VERSION,
    noPaymentInApp: true,
  };
  res.json(payload);
});

// Versioned /api/v1 prefix alias mapping strictly to shopper-compatible endpoints
const V1_SHOPPER_ALLOWED_PREFIXES = [
  '/auth/',
  '/shopper/',
  '/supermarkets',
  '/branches',
  '/rewards',
  '/announcements',
  '/feedback',
  '/support',
];

app.use((req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith('/api/v1/')) {
    return next();
  }
  if (req.path === '/api/v1/app-config') {
    return next();
  }
  const subPathWithQuery = req.url.slice('/api/v1'.length);
  const subPathOnly = req.path.slice('/api/v1'.length);
  const isAllowed = V1_SHOPPER_ALLOWED_PREFIXES.some(
    (prefix) =>
      subPathOnly === prefix ||
      subPathOnly.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
  );
  if (!isAllowed) {
    return res.status(404).json({ error: 'Endpoint not available on shopper v1 API.' });
  }
  (req as any).isV1Api = true;
  req.url = `/api${subPathWithQuery}`;
  next();
});

// Reject explicit invalid/expired/revoked bearer headers on shopper endpoints instead of falling back to guest
app.use('/api/shopper', (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const caller = getAuthUser(req);
    if (!caller) {
      return res.status(401).json({ error: 'Unauthorized: Session expired or invalid. Please sign in again.' });
    }
  }
  next();
});

// Refuse mobile-style bearer tokens on web-only portals (admin, owner, staff/cashier, reports, audit logs)
app.use(['/api/admin', '/api/owner', '/api/cashier', '/api/reports', '/api/audit-logs'], (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const rawToken = authHeader.split(' ')[1] || '';
    const existingSession = sessions.get(rawToken);
    if (rawToken.startsWith('mob_') || existingSession?.clientType === 'mobile') {
      return res.status(403).json({
        error: 'Forbidden: Admin, owner, and staff portals stay web-only and refuse mobile tokens.',
      });
    }
  }
  next();
});

// Health check endpoint for Render / load balancers (unauthenticated, exposes no data)
app.get('/healthz', (_req, res) => {
  res.json({ ok: true });
});

// Session record interface with sliding inactivity timeout & sessionVersion check
export interface SessionRecord {
  token: string;
  userId: string;
  portal: string;
  clientType: 'web' | 'mobile';
  sessionVersion: number;
  createdAt: number;
  expiresAt: number;
}
const sessions = new Map<string, SessionRecord>();

// Memory store for tracking failed login attempts on all identifiers (existing and non-existing)
interface FailedAttemptRecord {
  count: number;
  lockedUntil: number | null;
}
const memoryFailedAttempts = new Map<string, FailedAttemptRecord>();

function isTrustProxyEnabled(): boolean {
  const val = (process.env.TRUST_PROXY || '').trim().toLowerCase();
  return val === 'true' || val === '1' || val === 'yes';
}

// IP Rate Limiting helper
function getClientIp(req: Request): string {
  if (isTrustProxyEnabled()) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string') {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket.remoteAddress || req.ip || 'unknown';
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}
const ipRateLimits = new Map<string, RateLimitEntry>();

function createIpRateLimiter(maxRequests: number, windowMs: number, keyPrefix: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const entry = ipRateLimits.get(key);

    if (!entry || entry.resetAt <= now) {
      ipRateLimits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= maxRequests) {
      return res.status(429).json({
        error: 'Too many requests from this IP address. Please try again later.',
      });
    }

    entry.count += 1;
    next();
  };
}

function normalizeRateLimitIdentifier(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.includes('@') ? trimmed : trimmed.replace(/[\s\-()]/g, '');
}

function consumeRateLimitBucket(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = ipRateLimits.get(key);
  if (!entry || entry.resetAt <= now) {
    ipRateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) {
    return false;
  }
  entry.count += 1;
  return true;
}

// Rate limiters:
// Composite IP + normalized identifier login limiter:
// - Shopper portal is looser per IP+account (15/15m) with an anti-spray IP cap (30/10m) so shoppers sharing store Wi-Fi don't lock each other out.
// - Admin, management, and staff portals use stricter limits (5/15m per IP+account, 15/15m per IP).
// Always returns a generic 429 message to prevent account enumeration.
const loginRateLimiter = (req: Request, res: Response, next: NextFunction) => {
  const ip = getClientIp(req);
  const rawPortal = typeof req.body?.portal === 'string' ? req.body.portal.trim().toLowerCase() : 'shopper';
  const isShopperPortal = !rawPortal || rawPortal === 'shopper';
  const normId = normalizeRateLimitIdentifier(req.body?.identifier ?? req.body?.email) || '_anonymous';

  const accountMax = isShopperPortal ? 15 : 5;
  const accountWindowMs = 15 * 60 * 1000;
  const ipMax = isShopperPortal ? 30 : 15;
  const ipWindowMs = isShopperPortal ? 10 * 60 * 1000 : 15 * 60 * 1000;

  const accountKey = `login_acct:${isShopperPortal ? 'shopper' : 'priv'}:${ip}:${normId}`;
  const ipKey = `login_ip:${isShopperPortal ? 'shopper' : 'priv'}:${ip}`;

  if (
    !consumeRateLimitBucket(accountKey, accountMax, accountWindowMs) ||
    !consumeRateLimitBucket(ipKey, ipMax, ipWindowMs)
  ) {
    return res.status(429).json({
      error: 'Too many authentication attempts. Please try again later.',
    });
  }
  return next();
};

function createCompositeRecoveryLimiter(
  keyPrefix: string,
  accountMax: number,
  accountWindowMs: number,
  ipMax: number,
  ipWindowMs: number
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const normId = normalizeRateLimitIdentifier(req.body?.identifier ?? req.body?.email) || '_anonymous';
    const acctOk = consumeRateLimitBucket(`${keyPrefix}:acct:${ip}:${normId}`, accountMax, accountWindowMs);
    const ipOk = consumeRateLimitBucket(`${keyPrefix}:ip:${ip}`, ipMax, ipWindowMs);
    if (!acctOk || !ipOk) {
      return res.status(429).json({
        error: 'Too many recovery attempts. Please try again later.',
      });
    }
    return next();
  };
}

// Sensitive operations: max 10 attempts per hour per IP
const sensitiveOpsRateLimiter = createIpRateLimiter(10, 60 * 60 * 1000, 'sensitive');
// Password reset requests (legacy code/link): strict composite IP+identifier (5/15m) + IP cap (15/hr)
const forgotPasswordIpRateLimiter = createCompositeRecoveryLimiter('forgot', 5, 15 * 60 * 1000, 15, 60 * 60 * 1000);
// Password reset code submission: strict composite IP+identifier (5/15m) + IP cap (15/hr)
const resetPasswordRateLimiter = createCompositeRecoveryLimiter('reset', 5, 15 * 60 * 1000, 15, 60 * 60 * 1000);
// Free support-assisted password reset requests: strict composite IP+identifier (3/hr) + IP cap (10/hr)
const passwordResetRequestIpRateLimiter = createCompositeRecoveryLimiter('pw_reset_req', 3, 60 * 60 * 1000, 10, 60 * 60 * 1000);
// Rewards redemption requests: max 12 attempts per 15 minutes per IP
const redemptionRateLimiter = createIpRateLimiter(12, 15 * 60 * 1000, 'redemption');
// Admin analytics endpoints: max 60 requests per 5 minutes per IP
const adminAnalyticsRateLimiter = createIpRateLimiter(60, 5 * 60 * 1000, 'admin_analytics');
// Owner analytics endpoints: max 60 requests per 5 minutes per IP
const ownerAnalyticsRateLimiter = createIpRateLimiter(60, 5 * 60 * 1000, 'owner_analytics');
// Shopper price check & compare endpoint: max 25 requests per minute per IP
const priceCheckRateLimiter = createIpRateLimiter(25, 60 * 1000, 'price_check');
// Missing-barcode reports: max 20/day per shopper, 30/day per IP
const missingBarcodeReportIpLimiter = createIpRateLimiter(30, 24 * 60 * 60 * 1000, 'missing_barcode_ip');
const missingBarcodeReportUserLimiter = createUserOrIpRateLimiter(
  20,
  24 * 60 * 60 * 1000,
  'missing_barcode_user',
  'Missing-barcode report daily limit reached. Please try again tomorrow.'
);
// Coupon apply attempts: max 12/10min per shopper, 20/10min per IP
const couponApplyIpLimiter = createIpRateLimiter(20, 10 * 60 * 1000, 'coupon_apply_ip');
const couponApplyUserLimiter = createUserOrIpRateLimiter(
  12,
  10 * 60 * 1000,
  'coupon_apply_user',
  'Too many coupon attempts. Please wait a few minutes before trying another code.'
);
// Shared cart invite join attempts: max 12/15min per shopper, 20/15min per IP
const sharedCartJoinIpLimiter = createIpRateLimiter(20, 15 * 60 * 1000, 'shared_cart_join_ip');
const sharedCartJoinUserLimiter = createUserOrIpRateLimiter(
  12,
  15 * 60 * 1000,
  'shared_cart_join_user',
  'Too many invite code attempts. Please wait a few minutes before trying again.'
);

function createUserOrIpRateLimiter(maxRequests: number, windowMs: number, keyPrefix: string, errorMessage?: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const authUser = getAuthUser(req);
    const identifier = authUser?.id || getClientIp(req);
    const key = `${keyPrefix}:${identifier}`;
    const now = Date.now();
    const entry = ipRateLimits.get(key);

    if (!entry || entry.resetAt <= now) {
      ipRateLimits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= maxRequests) {
      return res.status(429).json({
        error: errorMessage || 'Too many requests. Please slow down and try again shortly.',
      });
    }

    entry.count += 1;
    next();
  };
}

// Shopper product name search: max 25 requests per minute per user/IP
const shopperSearchRateLimiter = createUserOrIpRateLimiter(25, 60 * 1000, 'shopper_search');
// User feedback submissions: max 5 per 15 minutes per user
const feedbackRateLimiter = createUserOrIpRateLimiter(
  5,
  15 * 60 * 1000,
  'user_feedback',
  'Feedback limit reached. Please wait a few minutes before sending another note.'
);
// Admin backup downloads: max 10 per hour
const adminBackupDownloadLimiter = createUserOrIpRateLimiter(10, 60 * 60 * 1000, 'admin_backup_dl');
// Admin application document downloads: max 30 per 15 minutes
const adminDocDownloadLimiter = createUserOrIpRateLimiter(
  30,
  15 * 60 * 1000,
  'admin_doc_dl',
  'Too many document download requests. Please wait a few minutes.'
);
// Shopper mobile push token registration/revocation: max 15 requests per hour per user/IP
const pushTokenRateLimiter = createUserOrIpRateLimiter(
  15,
  60 * 60 * 1000,
  'push_token',
  'Too many push device registration updates. Please try again later.'
);

const applyEmailRateBucket = new Map<string, { count: number; resetAt: number }>();
function checkApplyEmailRateLimit(email: string): boolean {
  const key = email.trim().toLowerCase();
  if (!key) return true;
  const now = Date.now();
  const entry = applyEmailRateBucket.get(key);
  if (!entry || entry.resetAt <= now) {
    applyEmailRateBucket.set(key, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 5) {
    return false;
  }
  entry.count += 1;
  return true;
}

function safeCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  const trimmed = str.trimStart();
  const guarded =
    trimmed.startsWith('=') ||
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('@') ||
    trimmed.startsWith('\t') ||
    trimmed.startsWith('\r')
      ? `'${str}`
      : str;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function hasCsvFormulaPrefix(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trimStart();
  return (
    trimmed.startsWith('=') ||
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('@') ||
    trimmed.startsWith('\t') ||
    trimmed.startsWith('\r')
  );
}

function stripHtmlTags(raw: string): string {
  return String(raw || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function recordProductIssue(
  data: ReturnType<typeof db.getRaw>,
  params: {
    supermarketId: string;
    branchId: string;
    branchName?: string;
    issueType: ProductIssueType;
    barcode: string;
    productId?: string;
    productName?: string;
    detail?: string;
    note?: string;
  }
): ProductIssueRecord {
  if (!Array.isArray(data.productIssues)) {
    data.productIssues = [];
  }
  const nowIso = new Date().toISOString();
  const cleanNote = params.note ? stripHtmlTags(params.note).slice(0, 200) : '';
  const existing = data.productIssues.find(
    (item) =>
      item.supermarketId === params.supermarketId &&
      item.branchId === params.branchId &&
      item.issueType === params.issueType &&
      item.barcode === params.barcode &&
      !item.resolvedAt
  );
  if (existing) {
    existing.occurrenceCount = (existing.occurrenceCount || 1) + 1;
    existing.lastSeenAt = nowIso;
    existing.dismissedAt = null;
    if (params.productName) existing.productName = params.productName;
    if (params.productId) existing.productId = params.productId;
    if (params.detail) existing.detail = params.detail;
    if (params.branchName) existing.branchName = params.branchName;
    if (cleanNote) {
      if (!Array.isArray(existing.notes)) existing.notes = [];
      existing.notes.unshift({ text: cleanNote, reportedAt: nowIso });
      if (existing.notes.length > 5) {
        existing.notes = existing.notes.slice(0, 5);
      }
    }
    return existing;
  } else {
    const created: ProductIssueRecord = {
      id: `iss_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      supermarketId: params.supermarketId,
      branchId: params.branchId,
      branchName: params.branchName,
      issueType: params.issueType,
      barcode: params.barcode,
      productId: params.productId,
      productName: params.productName,
      detail: params.detail || '',
      notes: cleanNote ? [{ text: cleanNote, reportedAt: nowIso }] : [],
      occurrenceCount: 1,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      dismissedAt: null,
      resolvedAt: null,
    };
    data.productIssues.unshift(created);
    if (data.productIssues.length > 2000) {
      data.productIssues = data.productIssues.slice(0, 2000);
    }
    return created;
  }
}

const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000;
const PW_RESET_REQ_ONE_HOUR_MS = 60 * 60 * 1000;
const PW_RESET_REQ_PER_IDENTIFIER_LIMIT = 3;
const passwordResetIdentifierTimestamps = new Map<string, number[]>();

function isPasswordResetIdentifierRateLimited(keys: string[]): boolean {
  const now = Date.now();
  for (const key of keys) {
    if (!key) continue;
    const recent = (passwordResetIdentifierTimestamps.get(key) || []).filter(
      (ts) => now - ts < PW_RESET_REQ_ONE_HOUR_MS
    );
    if (recent.length === 0) {
      passwordResetIdentifierTimestamps.delete(key);
    } else {
      passwordResetIdentifierTimestamps.set(key, recent);
      if (recent.length >= PW_RESET_REQ_PER_IDENTIFIER_LIMIT) {
        return true;
      }
    }
  }
  return false;
}

function recordPasswordResetIdentifierAttempt(keys: string[]): void {
  const now = Date.now();
  for (const key of keys) {
    if (!key) continue;
    const recent = (passwordResetIdentifierTimestamps.get(key) || []).filter(
      (ts) => now - ts < PW_RESET_REQ_ONE_HOUR_MS
    );
    recent.push(now);
    passwordResetIdentifierTimestamps.set(key, recent);
  }
}

function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  let randomPart = '';
  for (let i = 0; i < 12; i++) {
    randomPart += alphabet[bytes[i] % alphabet.length];
  }
  return `Sc!${randomPart}`; // 15 characters (>= 12 chars)
}

function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return '';
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local[0]}${'*'.repeat(Math.min(5, local.length - 2))}${local[local.length - 1]}@${domain}`;
}

function maskPhone(phone: string): string {
  const clean = phone.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '****';
  const prefixLen = clean.startsWith('+') ? 4 : 2;
  const suffixLen = 3;
  if (clean.length <= prefixLen + suffixLen) {
    return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
  }
  return `${clean.slice(0, prefixLen)}${'*'.repeat(Math.max(3, clean.length - prefixLen - suffixLen))}${clean.slice(-suffixLen)}`;
}

function getSessionDurationMs(portal?: string, role?: string): number {
  if (role === 'admin' || portal === 'admin') {
    return 2 * 60 * 60 * 1000; // 2 hours for admin
  }
  const customHours = process.env.SESSION_HOURS ? parseFloat(process.env.SESSION_HOURS) : 12;
  const hours = isNaN(customHours) || customHours <= 0 ? 12 : customHours;
  return hours * 60 * 60 * 1000;
}

function revokeUserSessions(userId: string) {
  for (const [token, session] of sessions.entries()) {
    if (session.userId === userId) {
      sessions.delete(token);
    }
  }
  const data = db.getRaw();
  const dbUser = data.users.find((u) => u.id === userId);
  if (dbUser) {
    dbUser.sessionVersion = (dbUser.sessionVersion ?? 1) + 1;
  }
}

function revokeSupermarketSessions(supermarketId: string) {
  const data = db.getRaw();
  const smUsers = data.users.filter((u) => u.supermarketId === supermarketId);
  const smUserIds = new Set(smUsers.map((u) => u.id));
  for (const [token, session] of sessions.entries()) {
    if (smUserIds.has(session.userId)) {
      sessions.delete(token);
    }
  }
  for (const smUser of smUsers) {
    smUser.sessionVersion = (smUser.sessionVersion ?? 1) + 1;
  }
}

function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [token, session] of sessions.entries()) {
    if (session.expiresAt <= now) {
      sessions.delete(token);
    }
  }
}
setInterval(cleanupExpiredSessions, 15 * 60 * 1000).unref();

if (isTrustProxyEnabled()) {
  app.set('trust proxy', 1);
}

function isMobileClientRequest(req: Request): boolean {
  if ((req as any).isV1Api) return true;
  const bodyType = typeof req.body?.clientType === 'string' ? req.body.clientType.trim().toLowerCase() : '';
  const hdrType = String(req.headers['x-client-type'] || req.headers['x-client-platform'] || '').trim().toLowerCase();
  return bodyType === 'mobile' || bodyType === 'flutter' || hdrType === 'mobile' || hdrType === 'flutter';
}

// Helper to authenticate user from Authorization header
function getAuthUser(req: Request): User | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.split(' ')[1];
  const session = sessions.get(token);
  if (!session) return null;

  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }

  const data = db.getRaw();
  const user = data.users.find((u) => u.id === session.userId);
  if (!user || user.status === 'suspended') {
    sessions.delete(token);
    return null;
  }

  // Enforce sessionVersion match so password changes/revocations invalidate old tokens immediately
  if ((user.sessionVersion ?? 1) !== session.sessionVersion) {
    sessions.delete(token);
    return null;
  }

  // Enforce strict portal binding: a session created for one portal cannot impersonate another
  if (session.portal !== PORTAL_BY_ROLE[user.role]) {
    sessions.delete(token);
    return null;
  }

  // Strictly confine mobile-style bearer tokens to the shopper portal only
  if ((session.clientType === 'mobile' || token.startsWith('mob_')) && (user.role !== 'shopper' || session.portal !== 'shopper')) {
    sessions.delete(token);
    return null;
  }

  // Reject requests if user belongs to a supermarket that is suspended, rejected, or pending approval
  if (user.supermarketId) {
    const supermarket = data.supermarkets.find((s) => s.id === user.supermarketId);
    if (
      supermarket &&
      (supermarket.status === 'suspended' || supermarket.status === 'pending' || supermarket.status === 'rejected')
    ) {
      sessions.delete(token);
      return null;
    }
  }

  // Sliding inactivity timeout: refresh expiresAt on valid request
  const duration = getSessionDurationMs(session.portal, user.role);
  session.expiresAt = Date.now() + duration;

  (req as any).session = session;
  return user;
}

const ALLOWED_PENDING_PASSWORD_PATHS = new Set([
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/change-required-password',
  '/api/admin/change-first-password',
]);

// Require authenticated user
function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Please log in.' });
  }
  const routePath = req.path;
  if (user.mustChangePassword && !ALLOWED_PENDING_PASSWORD_PATHS.has(routePath)) {
    return res.status(403).json({
      error: 'You must change your temporary password before continuing.',
      mustChangePassword: true,
    });
  }
  (req as any).user = user;
  next();
}

// Role & portal authorization middleware
function requireRole(allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user as User;
    const session = (req as any).session as SessionRecord | undefined;
    if (!user || !allowedRoles.includes(user.role)) {
      return res.status(403).json({ error: 'Forbidden: Insufficient role privileges.' });
    }
    const allowedPortals = allowedRoles.map((r) => PORTAL_BY_ROLE[r]).filter(Boolean);
    if (session && !allowedPortals.includes(session.portal)) {
      return res.status(403).json({ error: 'Forbidden: Session portal not authorized for this route.' });
    }
    if ((session?.clientType === 'mobile' || session?.token?.startsWith('mob_')) && !allowedRoles.includes('shopper')) {
      return res.status(403).json({ error: 'Forbidden: Mobile tokens are only valid for the shopper portal.' });
    }
    next();
  };
}

// Strict store-tenant scoping middleware: enforces supermarket_id isolation for owners and staff
function requireStoreScope(req: Request, res: Response, next: NextFunction) {
  const user = (req as any).user as User | undefined;
  const session = (req as any).session as SessionRecord | undefined;
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Please log in.' });
  }

  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden: Store portal role required.' });
  }
  if (session && (session.clientType === 'mobile' || session.token?.startsWith('mob_'))) {
    return res.status(403).json({ error: 'Forbidden: Mobile tokens cannot access store management endpoints.' });
  }

  const requestedSmIdRaw =
    (typeof req.params?.supermarketId === 'string' && req.params.supermarketId.trim()) ||
    (typeof req.query?.supermarketId === 'string' && req.query.supermarketId.trim()) ||
    (typeof req.body?.supermarketId === 'string' && req.body.supermarketId.trim()) ||
    null;

  if (user.role === 'admin') {
    (req as any).scopedSupermarketId = requestedSmIdRaw;
    return next();
  }

  if (user.role !== 'owner' && user.role !== 'staff') {
    return res.status(403).json({ error: 'Forbidden: Insufficient role privileges.' });
  }

  if (!user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Account is not assigned to a supermarket.' });
  }

  if (requestedSmIdRaw && requestedSmIdRaw !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cross-supermarket access denied.' });
  }

  const requestedBranchId =
    (typeof req.params?.branchId === 'string' && req.params.branchId.trim()) ||
    (typeof req.query?.branchId === 'string' && req.query.branchId.trim()) ||
    (typeof req.body?.branchId === 'string' && req.body.branchId.trim()) ||
    null;

  if (requestedBranchId) {
    const branch = db.getRaw().branches.find((b) => b.id === requestedBranchId);
    if (!branch || branch.supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
    if (user.role === 'staff' && user.branchId && branch.id !== user.branchId) {
      return res.status(403).json({ error: 'Forbidden: Staff can only access their assigned branch.' });
    }
  }

  (req as any).scopedSupermarketId = user.supermarketId;
  return next();
}

// Strict staff permission enforcement middleware
function checkStaffPermission(permission: keyof StaffPermissions) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user as User;
    if (!user) return res.status(401).json({ error: 'Unauthorized' });

    // Admin and Owner have chain-wide access
    if (user.role === 'admin' || user.role === 'owner') {
      return next();
    }

    if (user.role === 'staff') {
      if (!user.permissions || !user.permissions[permission]) {
        return res.status(403).json({
          error: `Staff permission denied: You do not have the "${permission}" permission level. Contact your store owner.`,
          requiredPermission: permission,
        });
      }
      return next();
    }

    return res.status(403).json({ error: 'Forbidden' });
  };
}

// Audit logger helper
function logAudit(
  user: User | null,
  action: string,
  entityType: any,
  entityId: string,
  details: string,
  supermarketId?: string | null,
  branchId?: string | null
) {
  const data = db.getRaw();
  const newLog: AuditLog = {
    id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    supermarketId: supermarketId ?? user?.supermarketId ?? null,
    branchId: branchId ?? user?.branchId ?? null,
    userId: user?.id ?? 'system',
    userName: user?.name ?? 'System',
    userRole: user?.role ?? 'admin',
    action,
    entityType,
    entityId,
    details,
    timestamp: new Date().toISOString(),
  };
  data.auditLogs.unshift(newLog);
  if (data.auditLogs.length > 1000) data.auditLogs.pop();
  db.save();
}

// Haversine formula to compute distance in km
function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

// Helper: Calculate promotion discount for an item
function computeItemDiscount(
  barcode: string,
  unitPrice: number,
  quantity: number,
  promotions: Promotion[],
  branchId: string
): { discount: number; promoId?: string; promoName?: string } {
  const now = new Date().toISOString();
  const promo = promotions.find(
    (p) =>
      p.isActive &&
      p.startDate <= now &&
      p.endDate >= now &&
      (!p.branchId || p.branchId === branchId) &&
      p.productBarcodes.includes(barcode)
  );

  if (!promo) return { discount: 0 };

  if (promo.type === 'percent_off' && promo.discountPercent) {
    const singleDiscount = (unitPrice * promo.discountPercent) / 100;
    const totalDiscount = Math.round(singleDiscount * quantity);
    return { discount: totalDiscount, promoId: promo.id, promoName: promo.name };
  }

  if (promo.type === 'fixed_price' && promo.fixedPrice && promo.fixedPrice < unitPrice) {
    const singleDiscount = unitPrice - promo.fixedPrice;
    const totalDiscount = Math.round(singleDiscount * quantity);
    return { discount: totalDiscount, promoId: promo.id, promoName: promo.name };
  }

  if (promo.type === 'bundle' && promo.bundleQuantity && promo.bundlePrice) {
    const bundles = Math.floor(quantity / promo.bundleQuantity);
    const normalBundleCost = promo.bundleQuantity * unitPrice;
    if (promo.bundlePrice < normalBundleCost && bundles > 0) {
      const bundleSavings = (normalBundleCost - promo.bundlePrice) * bundles;
      return { discount: bundleSavings, promoId: promo.id, promoName: promo.name };
    }
  }

  return { discount: 0 };
}

const GENERIC_COUPON_ERROR = "This code can't be used";
const COUPON_CODE_REGEX = /^[A-Z0-9]{4,16}$/;
const MAX_SHARED_CART_MEMBERS = 5;
const SHARED_CART_INVITE_TTL_MS = 2 * 60 * 60 * 1000;

function normalizeCouponCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

function getFirstNameOrNickname(name: string | undefined | null): string {
  const cleaned = stripHtmlTags(String(name || '')).trim();
  if (!cleaned) return 'Shopper';
  if (cleaned.includes('@')) {
    const local = cleaned.split('@')[0].replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16);
    return local || 'Shopper';
  }
  const firstToken = cleaned.split(/\s+/)[0].replace(/[^A-Za-z0-9'_-]/g, '');
  return (firstToken || 'Shopper').slice(0, 24);
}

function setServerSelectedBranch(data: ReturnType<typeof db.getRaw>, callerId: string, branchId: string) {
  if (!callerId || !branchId) return;
  if (!data.shopperSelectedBranches || typeof data.shopperSelectedBranches !== 'object') {
    data.shopperSelectedBranches = {};
  }
  data.shopperSelectedBranches[callerId] = branchId;
  const keys = Object.keys(data.shopperSelectedBranches);
  if (keys.length > 5000) {
    for (const k of keys.slice(0, keys.length - 4000)) {
      delete data.shopperSelectedBranches[k];
    }
  }
}

function evaluateCouponForCart(
  coupons: Coupon[],
  cart: Cart,
  rawCode: string,
  shopperKey: string,
  options?: { skipUsageCheck?: boolean }
):
  | { valid: true; coupon: Coupon; discountKes: number; bonusPoints: number }
  | { valid: false } {
  const code = normalizeCouponCode(rawCode);
  if (!COUPON_CODE_REGEX.test(code)) return { valid: false };
  if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) return { valid: false };

  const coupon = coupons.find((c) => c.supermarketId === cart.supermarketId && c.code === code);
  if (!coupon) return { valid: false };
  if (coupon.status !== 'active') return { valid: false };

  const nowMs = Date.now();
  const startMs = new Date(coupon.startDate).getTime();
  const endMs = new Date(coupon.endDate).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || nowMs < startMs || nowMs > endMs) {
    return { valid: false };
  }

  if (Array.isArray(coupon.branchIds) && coupon.branchIds.length > 0 && !coupon.branchIds.includes(cart.branchId)) {
    return { valid: false };
  }

  if (!options?.skipUsageCheck) {
    if (coupon.maxTotalUses !== null && coupon.usedCount >= coupon.maxTotalUses) {
      return { valid: false };
    }
    if (coupon.maxUsesPerShopper !== null) {
      const usedByShopper = coupon.redemptionsByShopper?.[shopperKey] || 0;
      if (usedByShopper >= coupon.maxUsesPerShopper) {
        return { valid: false };
      }
    }
  }

  const netCartAfterItemPromos = cart.items.reduce(
    (sum, it) => sum + Math.max(0, Number(it.effectiveTotal) || 0),
    0
  );
  if (netCartAfterItemPromos <= 0) return { valid: false };
  if (coupon.minCartTotalKes > 0 && netCartAfterItemPromos < coupon.minCartTotalKes) {
    return { valid: false };
  }

  let discountKes = 0;
  let bonusPoints = 0;

  if (coupon.type === 'percent_cart') {
    discountKes = Math.min(netCartAfterItemPromos, Math.round((netCartAfterItemPromos * coupon.value) / 100));
  } else if (coupon.type === 'fixed_kes_cart') {
    discountKes = Math.min(netCartAfterItemPromos, Math.round(coupon.value));
  } else if (coupon.type === 'percent_product') {
    const matchingTotal = cart.items
      .filter(
        (it) =>
          (coupon.targetBarcode && it.barcode === coupon.targetBarcode) ||
          (coupon.targetProductId && it.productId === coupon.targetProductId)
      )
      .reduce((sum, it) => sum + Math.max(0, Number(it.effectiveTotal) || 0), 0);
    if (matchingTotal <= 0) {
      return { valid: false };
    }
    discountKes = Math.min(matchingTotal, Math.round((matchingTotal * coupon.value) / 100));
  } else if (coupon.type === 'bonus_points') {
    bonusPoints = Math.max(0, Math.round(coupon.value));
  } else {
    return { valid: false };
  }

  return { valid: true, coupon, discountKes, bonusPoints };
}

// Recalculate cart totals (item promotions + applied coupon)
function recalculateCart(cart: Cart, branchId: string, promotions: Promotion[], coupons?: Coupon[]) {
  const allCoupons = Array.isArray(coupons) ? coupons : db.getRaw().coupons || [];
  let subtotal = 0;
  let promoDiscount = 0;

  cart.items.forEach((item) => {
    const itemSubtotal = item.lockedPrice * item.quantity;
    const promoCalc = computeItemDiscount(item.barcode, item.lockedPrice, item.quantity, promotions, branchId);
    item.discount = promoCalc.discount;
    item.promoId = promoCalc.promoId;
    item.promoName = promoCalc.promoName;
    item.effectiveTotal = itemSubtotal - item.discount;

    subtotal += itemSubtotal;
    promoDiscount += item.discount;
  });

  cart.subtotal = subtotal;
  cart.promoDiscountTotal = promoDiscount;

  let couponDiscountKes = 0;
  let couponBonusPoints = 0;
  if (cart.appliedCouponCode) {
    const evalResult = evaluateCouponForCart(allCoupons, cart, cart.appliedCouponCode, cart.shopperId, {
      skipUsageCheck: Boolean(cart.couponRedemptionApplied),
    });
    if (evalResult.valid) {
      cart.couponId = evalResult.coupon.id;
      cart.couponTitleEn = evalResult.coupon.titleEn;
      cart.couponTitleSw = evalResult.coupon.titleSw;
      cart.couponType = evalResult.coupon.type;
      couponDiscountKes = evalResult.discountKes;
      couponBonusPoints = evalResult.bonusPoints;
    } else if (cart.status === 'active') {
      cart.appliedCouponCode = null;
      cart.couponId = null;
      cart.couponTitleEn = null;
      cart.couponTitleSw = null;
      cart.couponType = null;
    }
  } else {
    cart.couponId = null;
    cart.couponTitleEn = null;
    cart.couponTitleSw = null;
    cart.couponType = null;
  }

  cart.couponDiscountKes = couponDiscountKes;
  cart.couponBonusPoints = couponBonusPoints;
  cart.totalDiscount = promoDiscount + couponDiscountKes;
  cart.finalTotal = Math.max(0, subtotal - cart.totalDiscount);
  cart.budgetSummary = computeBudgetSummary(cart.finalTotal, cart.budgetLimit);
  cart.updatedAt = new Date().toISOString();
}

function computeSingleUnitPromoFinalPrice(
  unitPrice: number,
  promo: Promotion | null
): number {
  if (!promo) return unitPrice;
  if (promo.type === 'percent_off' && promo.discountPercent) {
    return Math.max(0, Math.round(unitPrice - (unitPrice * promo.discountPercent) / 100));
  }
  if (promo.type === 'fixed_price' && promo.fixedPrice && promo.fixedPrice < unitPrice) {
    return promo.fixedPrice;
  }
  return unitPrice;
}

// ==========================================
// STORE AND ROLE SEPARATION ACCESS HELPERS
// ==========================================

function canAccessSupermarket(user: User | null, smId: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'owner' && user.supermarketId === smId) return true;
  return false;
}

function canAccessBranch(user: User | null, branchId: string): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch) return false;
  if (user.role === 'owner' && user.supermarketId === branch.supermarketId) return true;
  if (user.role === 'staff' && user.branchId === branchId) return true;
  return false;
}

function getShopperOrGuestId(req: Request, user: User | null): string {
  if (user) return user.id;
  const rawGuestId = (req.headers['x-guest-id'] as string) || (req.headers['guestcartid'] as string);
  if (rawGuestId && typeof rawGuestId === 'string' && rawGuestId.trim() && rawGuestId.trim() !== 'guest') {
    return `guest_${rawGuestId.trim()}`;
  }
  // If no guest ID header provided, generate unique ephemeral ID per connection so guests never share 'guest'
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return `guest_${crypto.createHash('sha256').update(ip + Date.now().toString()).digest('hex').substring(0, 16)}`;
}

function isJoinedSharedMember(cart: Cart, user: User | null): boolean {
  if (!user || user.role !== 'shopper' || user.status !== 'active') return false;
  if (!Array.isArray(cart.sharedMembers) || cart.sharedMembers.length === 0) return false;
  return cart.sharedMembers.some((m) => m.userId === user.id && m.role === 'member');
}

function hasActiveSharedInvite(cart: Cart): boolean {
  return Boolean(
    cart.sharedInviteCode &&
      !cart.sharedInviteRevokedAt &&
      cart.sharedInviteExpiresAt &&
      new Date(cart.sharedInviteExpiresAt).getTime() > Date.now()
  );
}

function serializeCartForCaller(cart: Cart, user: User | null, callerId: string): Cart {
  const {
    appliedSyncBatchIds: _appliedSyncBatchIds,
    auditDrawCompleted: _auditDrawCompleted,
    auditSelected: _auditSelected,
    auditResult: _auditResult,
    auditMissingCount: _auditMissingCount,
    auditExtraCount: _auditExtraCount,
    auditNote: _auditNote,
    auditRecordedAt: _auditRecordedAt,
    auditRecordedByStaffId: _auditRecordedByStaffId,
    auditRecordedByStaffName: _auditRecordedByStaffName,
    loyaltyHeldPoints: _loyaltyHeldPoints,
    loyaltyReleasedByUserId: _loyaltyReleasedByUserId,
    loyaltyHoldStatus: _loyaltyHoldStatus,
    ...cleanCart
  } = cart;

  const isPrivilegedStoreStaff =
    Boolean(user) && (user!.role === 'admin' || user!.role === 'owner' || user!.role === 'staff');

  // Never tell shoppers in advance which carts are audited; only expose neutral held status after till verification
  const safeBase: Cart = isPrivilegedStoreStaff
    ? {
        ...cleanCart,
        auditDrawCompleted: cart.auditDrawCompleted,
        auditSelected: cart.auditSelected,
        auditResult: cart.auditResult,
        auditMissingCount: cart.auditMissingCount,
        auditExtraCount: cart.auditExtraCount,
        auditNote: cart.auditNote,
        auditRecordedAt: cart.auditRecordedAt,
        auditRecordedByStaffId: cart.auditRecordedByStaffId,
        auditRecordedByStaffName: cart.auditRecordedByStaffName,
        loyaltyHoldStatus: cart.loyaltyHoldStatus,
        loyaltyHeldPoints: cart.loyaltyHeldPoints,
        loyaltyReleasedByUserId: cart.loyaltyReleasedByUserId,
      }
    : {
        ...cleanCart,
        ...(cart.status === 'verified' || cart.status === 'completed'
          ? { loyaltyHoldStatus: cart.loyaltyHoldStatus === 'held' ? 'held' : 'none' }
          : {}),
      };

  const isOwner = cart.shopperId === callerId;
  const isMember = Boolean(user && isJoinedSharedMember(cart, user));
  const isSharedCart = Boolean(
    (Array.isArray(cart.sharedMembers) && cart.sharedMembers.length > 1) || hasActiveSharedInvite(cart)
  );
  const safeMembers = Array.isArray(cart.sharedMembers)
    ? cart.sharedMembers.map((m) => ({
        userId: m.userId,
        displayName: getFirstNameOrNickname(m.displayName),
        role: m.role,
        joinedAt: m.joinedAt,
      }))
    : undefined;

  if (isMember && !isOwner) {
    return {
      ...safeBase,
      shopperName: getFirstNameOrNickname(cart.shopperName),
      shopperPhone: '',
      sharedInviteCode: null,
      sharedMembers: safeMembers,
      isSharedCart,
      isCartOwner: false,
    };
  }

  return {
    ...safeBase,
    sharedMembers: safeMembers,
    isSharedCart,
    isCartOwner: isOwner,
  };
}

function generateSharedInviteCode(carts: Cart[]): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const activeCodes = new Set(
    carts
      .filter((c) => c.sharedInviteCode && c.status === 'active' && !c.sharedInviteRevokedAt)
      .map((c) => String(c.sharedInviteCode).toUpperCase())
  );
  for (let attempt = 0; attempt < 200; attempt++) {
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    const candidate = `FAM-${suffix}`;
    if (!activeCodes.has(candidate)) return candidate;
  }
  return `FAM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function canAccessCart(user: User | null, cart: Cart, guestId?: string): boolean {
  if (user) {
    if (user.role === 'admin') return true;
    if (user.role === 'owner' && user.supermarketId === cart.supermarketId) return true;
    if (user.role === 'staff' && user.branchId === cart.branchId) return true;
    if (cart.shopperId === user.id) return true;
    if (isJoinedSharedMember(cart, user)) return true;
    return false;
  }
  if (guestId && cart.shopperId === guestId && guestId !== 'guest') {
    return true;
  }
  return false;
}

// Generate collision-resistant short codes using crypto.randomInt (unique among open carts in branch & globally)
function generateShortCode(branchId?: string): string {
  const data = db.getRaw();
  const openShortCodes = new Set(
    data.carts
      .filter(
        (c) =>
          c.status !== 'completed' &&
          c.status !== 'cancelled' &&
          (!branchId || c.branchId === branchId)
      )
      .map((c) => c.shortCode.toUpperCase())
  );
  // Also include all open carts across platform to avoid lookup ambiguity
  for (const c of data.carts) {
    if (c.status !== 'completed' && c.status !== 'cancelled') {
      openShortCodes.add(c.shortCode.toUpperCase());
    }
  }

  for (let attempts = 0; attempts < 200; attempts++) {
    const digits = crypto.randomInt(1000, 10000);
    const code = `SC-${digits}`;
    if (!openShortCodes.has(code)) return code;
  }

  // Fallback to 5 digits if 4-digit space is saturated
  for (let attempts = 0; attempts < 200; attempts++) {
    const digits = crypto.randomInt(10000, 100000);
    const code = `SC-${digits}`;
    if (!openShortCodes.has(code)) return code;
  }

  return `SC-${crypto.randomInt(100000, 1000000)}`;
}

// ==========================================
// 1. AUTHENTICATION, SETUP & SECURITY ENDPOINTS
// ==========================================

// Check if System Admin first-time setup has been completed
// STRICT SECURITY RULE: Returns ONLY { isSetupComplete: boolean }. Never returns the admin's email.
app.get('/api/admin/setup-status', (req, res) => {
  const admin = db.getAdmin();
  res.json({
    isSetupComplete: Boolean(admin),
  });
});

// First-time System Admin setup endpoint
// Exactly ONE admin account can ever exist. Requires secret ADMIN_SETUP_KEY.
app.post('/api/admin/setup', sensitiveOpsRateLimiter, (req, res) => {
  const expectedKey = process.env.ADMIN_SETUP_KEY;
  const isProduction = process.env.NODE_ENV === 'production';

  // In production, if ADMIN_SETUP_KEY is not configured on the server, refuse setup
  if (isProduction && !expectedKey) {
    return res.status(503).json({
      error: 'Administrator setup is unavailable because ADMIN_SETUP_KEY environment variable is not configured on the server.',
    });
  }

  const { email, name, phone, setupKey, password } = req.body;

  // Validate setup key if expectedKey is configured
  if (expectedKey) {
    if (!setupKey || typeof setupKey !== 'string' || setupKey.trim() !== expectedKey.trim()) {
      logAudit(
        null,
        'ADMIN_SETUP_INVALID_KEY',
        'user',
        'unknown',
        'Failed administrator setup attempt due to invalid setup key.'
      );
      return res.status(401).json({ error: 'Invalid or missing administrator setup key.' });
    }
  }

  const data = db.getRaw();
  const existingAdmin = data.users.find((u) => u.role === 'admin');
  if (existingAdmin) {
    logAudit(
      null,
      'ADMIN_SETUP_DUPLICATE_ATTEMPT',
      'user',
      'unknown',
      'Rejected attempt to create secondary admin account. Exactly ONE admin account is permitted.'
    );
    return res.status(403).json({
      error: 'System admin account has already been initialized. Exactly ONE system admin is permitted on this platform, and no additional admin accounts can ever be created.',
    });
  }

  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'Valid email address is required for system administrator setup.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address format.' });
  }

  if (data.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return res.status(400).json({ error: 'This email is already in use by another user account.' });
  }

  let rawTempPassword: string | undefined;
  let initialPassword: string;
  let mustChangePassword = false;

  if (password !== undefined && password !== null && String(password).length > 0) {
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'Administrator password must be at least 8 characters long.' });
    }
    initialPassword = password;
    mustChangePassword = false;
  } else {
    // Fallback for automated callers omitting password: generate high-entropy temporary password
    const randomPart = crypto.randomBytes(4).toString('hex').toUpperCase();
    const randomSuffix = crypto.randomInt(100, 1000);
    rawTempPassword = `Sc!${randomPart}${randomSuffix}`;
    initialPassword = rawTempPassword;
    mustChangePassword = true;
  }

  const adminId = `usr_sys_admin_${Date.now()}`;
  const now = new Date().toISOString();

  // Do not default the admin phone to any shared number
  const newAdmin: User = {
    id: adminId,
    name: name?.trim() || 'System Administrator',
    email: cleanEmail,
    phone: phone && phone.trim() ? phone.trim() : '',
    role: 'admin',
    status: 'active',
    failedAttempts: 0,
    lockedUntil: null,
    mustChangePassword,
    isPermanentAdmin: true,
    createdAt: now,
  };

  const { hash, salt } = hashPassword(initialPassword);
  data.users.push(newAdmin);
  data.passwords[adminId] = { hash, salt };

  logAudit(
    newAdmin,
    'SYSTEM_ADMIN_INITIALIZED',
    'user',
    adminId,
    `System Administrator account created with email ${cleanEmail}. Exactly ONE admin account permitted.`
  );
  db.save();

  res.json({
    success: true,
    message: 'System Administrator account created successfully.',
    requiresPasswordChange: mustChangePassword,
    ...(rawTempPassword ? { tempPassword: rawTempPassword } : {}),
  });
});

// Force Password Change on First Sign-In for Admin
app.post('/api/admin/change-first-password', requireAuth, requireRole(['admin']), async (req, res) => {
  const user = (req as any).user as User;
  const { currentPassword, newPassword, language } = req.body || {};
  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current temporary password and new password are required.' });
  }

  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  const data = db.getRaw();
  const userPwd = data.passwords[user.id];
  if (!userPwd || !verifyPassword(currentPassword, userPwd.hash, userPwd.salt)) {
    return res.status(401).json({ error: 'Current temporary password is incorrect.' });
  }

  if (currentPassword === newPassword) {
    return res.status(400).json({ error: 'New password cannot be the same as the temporary password.' });
  }

  const { hash, salt } = hashPassword(newPassword);
  data.passwords[user.id] = { hash, salt };

  const dbUser = data.users.find((u) => u.id === user.id);
  if (dbUser) {
    dbUser.mustChangePassword = false;
    dbUser.failedAttempts = 0;
    dbUser.lockedUntil = null;
  }

  // Revoke any other existing admin sessions when password changes
  dbUser && (dbUser.sessionVersion = (dbUser.sessionVersion ?? 1) + 1);
  const currentSession = (req as any).session as SessionRecord | undefined;
  if (currentSession && dbUser) {
    currentSession.sessionVersion = dbUser.sessionVersion ?? 1;
  }
  for (const [tok, sess] of sessions.entries()) {
    if (sess.userId === user.id && (!currentSession || tok !== currentSession.token)) {
      sessions.delete(tok);
    }
  }

  logAudit(
    user,
    'ADMIN_FIRST_PASSWORD_CHANGED',
    'user',
    user.id,
    'System Administrator changed temporary password upon first login at /admin/login.'
  );
  db.save();

  const notice = buildPasswordChangedEmail({ lang: emailLang, name: dbUser?.name || user.name });
  await sendEmail({
    to: dbUser?.email || user.email,
    ...notice,
    enforceAddressRateLimit: false,
  });

  res.json({
    success: true,
    message: 'Password changed successfully. You now have full access to platform administration.',
  });
});

// Time-Limited Admin Password Recovery via Link (SHA-256 hashed at rest, 10-minute expiry)
app.post('/api/admin/reset-password-with-token', sensitiveOpsRateLimiter, async (req, res) => {
  const { token, newPassword, language } = req.body || {};
  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';
  if (!token || typeof token !== 'string' || !newPassword || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Reset token and new password are required.' });
  }

  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  const data = db.getRaw();
  const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
  const tokenKey = `admin_token_${tokenHash}`;
  const record = data.resetCodes[tokenKey];

  if (!record || record.used || record.expiresAt < Date.now() || record.tokenHash !== tokenHash) {
    if (record && record.expiresAt < Date.now()) {
      delete data.resetCodes[tokenKey];
      db.save();
    }
    logAudit(
      null,
      'ADMIN_PASSWORD_RESET_FAILED',
      'user',
      'admin',
      'Attempted admin password recovery with invalid or expired time-limited token.'
    );
    return res.status(400).json({
      error: 'This password reset link is invalid or has expired. Time-limited recovery links expire after 10 minutes.',
    });
  }

  const admin = data.users.find(
    (u) =>
      u.role === 'admin' &&
      ((record.userId && u.id === record.userId) ||
        (record.email && u.email.toLowerCase() === record.email.toLowerCase()))
  );
  if (!admin) {
    return res.status(404).json({ error: 'System administrator account not found.' });
  }

  const { hash, salt } = hashPassword(newPassword);
  data.passwords[admin.id] = { hash, salt };
  admin.failedAttempts = 0;
  admin.lockedUntil = null;
  admin.mustChangePassword = false;

  // Mark token used and delete hashed token record
  record.used = true;
  delete data.resetCodes[tokenKey];

  // Revoke any active admin sessions on password reset
  revokeUserSessions(admin.id);

  logAudit(
    admin,
    'ADMIN_PASSWORD_RESET_COMPLETED',
    'user',
    admin.id,
    'Admin password successfully reset using single-use time-limited email link.'
  );
  db.save();

  const notice = buildPasswordChangedEmail({ lang: emailLang, name: admin.name });
  await sendEmail({
    to: admin.email,
    ...notice,
    enforceAddressRateLimit: false,
  });

  res.json({
    success: true,
    message: 'Your administrator password has been reset successfully. You can now sign in at /admin/login.',
  });
});

// Login with email or phone, strictly enforced portal separation, uniform timing, and audit logs
app.post('/api/auth/login', loginRateLimiter, async (req, res) => {
  const startTime = Date.now();
  const { identifier, password, portal } = req.body;

  if (!identifier || !password) {
    return res.status(400).json({ error: 'Identifier (email or phone) and password are required' });
  }

  const validPortals = ['shopper', 'staff', 'management', 'admin'];
  const selectedPortal = portal && validPortals.includes(portal) ? portal : (portal ? null : 'shopper');
  if (!selectedPortal) {
    return res.status(400).json({ error: 'Valid portal parameter (shopper, staff, management, admin) is required' });
  }

  const mobileClient = isMobileClientRequest(req);
  if (mobileClient && selectedPortal !== 'shopper') {
    return res.status(403).json({
      error: 'Admin, owner and staff portals stay web-only and refuse mobile tokens.',
    });
  }

  const cleanIdentifier = identifier.trim().toLowerCase();
  const cleanPhone = identifier.replace(/[\s\-()]/g, '');
  const data = db.getRaw();

  const user = data.users.find((u) => {
    if (selectedPortal === 'admin') {
      return u.email.toLowerCase() === cleanIdentifier;
    }
    return (
      u.email.toLowerCase() === cleanIdentifier ||
      (cleanPhone && u.phone.replace(/[\s\-()]/g, '') === cleanPhone)
    );
  });

  const memRecord = memoryFailedAttempts.get(cleanIdentifier);
  const isUserLocked = user?.lockedUntil && user.lockedUntil > Date.now();
  const isMemLocked = memRecord?.lockedUntil && memRecord.lockedUntil > Date.now();

  if (isUserLocked || isMemLocked) {
    const lockedUntil = (user?.lockedUntil && user.lockedUntil > Date.now()) ? user.lockedUntil : memRecord!.lockedUntil!;
    const remainingMinutes = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 60000));
    const elapsed = Date.now() - startTime;
    if (elapsed < 200) await new Promise((r) => setTimeout(r, 200 - elapsed));
    return res.status(429).json({
      error: `Account is temporarily locked due to repeated failed attempts. Please try again in ${remainingMinutes} minute(s) or reset your password.`,
      lockedUntil,
    });
  }

  // Validate portal against role
  let portalMatch = false;
  if (user) {
    if (selectedPortal === 'shopper' && user.role === 'shopper') portalMatch = true;
    if (selectedPortal === 'staff' && user.role === 'staff') portalMatch = true;
    if (selectedPortal === 'management' && user.role === 'owner') portalMatch = true;
    if (selectedPortal === 'admin' && user.role === 'admin') portalMatch = true;
  }

  const userPwd = user ? data.passwords[user.id] : null;
  const passwordMatch = userPwd ? verifyPassword(password, userPwd.hash, userPwd.salt) : false;
  const isValid = portalMatch && passwordMatch;

  // STRICT AUDIT RULE: Log every admin login attempt (success, failure, wrong portal)
  if (selectedPortal === 'admin' || user?.role === 'admin') {
    if (isValid && user?.role === 'admin') {
      logAudit(user, 'ADMIN_LOGIN_SUCCESS', 'user', user.id, 'System Administrator logged in successfully at /admin/login.');
    } else if (user?.role === 'admin' && selectedPortal !== 'admin') {
      logAudit(user, 'ADMIN_LOGIN_WRONG_PORTAL', 'user', user.id, `Admin account attempted login on non-admin portal: ${selectedPortal}`);
    } else {
      logAudit(user || null, 'ADMIN_LOGIN_FAILED', 'user', user?.id || 'unknown', `Failed admin login attempt on portal: ${selectedPortal}`);
    }
  }

  if (!isValid) {
    const safePortal = (['shopper', 'staff', 'management', 'admin'].includes(selectedPortal)
      ? selectedPortal
      : 'shopper') as PortalType | 'admin';
    const nowIso = new Date().toISOString();
    recordSecurityEvent(data, {
      createdAt: nowIso,
      type: 'login_failure',
      portal: safePortal,
    });

    // Increment failed attempts for account lock limit (5 attempts = 15 minute lock)
    if (user) {
      user.failedAttempts = (user.failedAttempts || 0) + 1;
      if (user.failedAttempts >= 5) {
        user.lockedUntil = Date.now() + 15 * 60 * 1000;
        recordSecurityEvent(data, {
          createdAt: nowIso,
          type: 'lockout',
          portal: safePortal,
        });
      }
      db.save();
    } else {
      const rec = memoryFailedAttempts.get(cleanIdentifier) || { count: 0, lockedUntil: null };
      rec.count += 1;
      if (rec.count >= 5) {
        rec.lockedUntil = Date.now() + 15 * 60 * 1000;
        recordSecurityEvent(data, {
          createdAt: nowIso,
          type: 'lockout',
          portal: safePortal,
        });
      }
      memoryFailedAttempts.set(cleanIdentifier, rec);
      db.save();
    }

    // Uniform timing (~200ms delay) to prevent user/portal enumeration
    const elapsed = Date.now() - startTime;
    if (elapsed < 200) {
      await new Promise((r) => setTimeout(r, 200 - elapsed));
    }

    return res.status(401).json({
      error: 'Incorrect details or wrong sign-in page.',
    });
  }

  // Account suspension check
  if (user!.status === 'suspended') {
    return res.status(403).json({ error: 'This account has been suspended by an administrator.' });
  }

  // Supermarket pending/needs_info/rejected/suspended check for owner and staff
  if (user!.supermarketId) {
    const sm = data.supermarkets.find((s) => s.id === user!.supermarketId);
    if (sm) {
      if (sm.status === 'pending') {
        return res.status(403).json({ error: 'Your application is awaiting approval by the platform administrator.' });
      }
      if (sm.status === 'needs_info') {
        return res.status(403).json({
          error: sm.needsInfoMessage
            ? `Your application needs more information: ${sm.needsInfoMessage}`
            : 'Your application needs more information. Please check your email or contact platform support.',
        });
      }
      if (sm.status === 'rejected') {
        return res.status(403).json({ error: 'Your store application was not approved. Please contact platform support for details.' });
      }
      if (sm.status === 'suspended') {
        return res.status(403).json({ error: 'This supermarket has been suspended.' });
      }
    }
  }

  // Enforce temporary password 24h expiry & single-use before granting session
  if (user!.tempPasswordExpiresAt && user!.tempPasswordExpiresAt < Date.now()) {
    const elapsed = Date.now() - startTime;
    if (elapsed < 200) await new Promise((r) => setTimeout(r, 200 - elapsed));
    return res.status(401).json({
      error: 'This temporary password has expired (24-hour limit). Please request a new password reset.',
    });
  }

  if (user!.mustChangePassword && user!.tempPasswordConsumed && user!.role !== 'admin') {
    const elapsed = Date.now() - startTime;
    if (elapsed < 200) await new Promise((r) => setTimeout(r, 200 - elapsed));
    return res.status(401).json({
      error: 'This temporary password has already been used. Please change your password or request a new temporary password.',
    });
  }

  // Reset failed attempts upon successful login
  user!.failedAttempts = 0;
  user!.lockedUntil = null;
  if (user!.mustChangePassword && user!.role !== 'admin') {
    user!.tempPasswordConsumed = true;
  }
  memoryFailedAttempts.delete(cleanIdentifier);
  db.save();

  const sessionVersion = user!.sessionVersion ?? 1;
  user!.sessionVersion = sessionVersion;
  const clientType: 'web' | 'mobile' = mobileClient ? 'mobile' : 'web';
  const token = `${clientType === 'mobile' ? 'mob' : 'tok'}_${crypto.randomBytes(24).toString('hex')}`;
  const duration = getSessionDurationMs(selectedPortal, user!.role);
  sessions.set(token, {
    token,
    userId: user!.id,
    portal: selectedPortal,
    clientType,
    sessionVersion,
    createdAt: Date.now(),
    expiresAt: Date.now() + duration,
  });

  let supermarket = null;
  let branch = null;
  if (user!.supermarketId) {
    const rawSm = data.supermarkets.find((s) => s.id === user!.supermarketId);
    supermarket = rawSm ? sanitizeSupermarketPublic(rawSm) : null;
  }
  if (user!.branchId) {
    branch = data.branches.find((b) => b.id === user!.branchId) || null;
  }

  const hasFingerprintUnlock =
    Array.isArray(data.biometricCredentials?.[user!.id]) && data.biometricCredentials[user!.id].length > 0;
  if (!isVoiceUnlockAllowedForRole(user!.role) && data.voiceUnlockProfiles?.[user!.id]) {
    delete data.voiceUnlockProfiles[user!.id];
    db.save();
  }
  const hasVoiceUnlock =
    isVoiceUnlockAllowedForRole(user!.role) && Boolean(data.voiceUnlockProfiles?.[user!.id]?.phraseHash);

  res.json({
    token,
    user: {
      id: user!.id,
      name: user!.name,
      email: user!.email,
      phone: user!.phone,
      role: user!.role,
      supermarketId: user!.supermarketId,
      branchId: user!.branchId,
      permissions: user!.permissions,
      status: user!.status,
      mustChangePassword: user!.mustChangePassword ?? false,
      isPermanentAdmin: user!.isPermanentAdmin ?? false,
      hasFingerprintUnlock,
      hasVoiceUnlock,
    },
    supermarket,
    branch,
  });
});

// Self-register for shoppers ONLY
// Strictly blocks any attempt to create an admin account and logs it
app.post('/api/auth/register', sensitiveOpsRateLimiter, (req, res) => {
  const { name, email, phone, password, role, acceptedTerms, acceptedPrivacy, acceptLegal } = req.body;

  // Strict backend rule: reject any attempt to register an admin account
  if (role === 'admin' || req.body.isAdmin) {
    logAudit(
      null,
      'ADMIN_CREATION_ATTEMPT_REJECTED',
      'user',
      'unknown',
      `Rejected unauthorized attempt to register admin account with email ${email || 'unknown'}`
    );
    return res.status(403).json({
      error: 'Admin accounts cannot be registered. The platform has exactly ONE system administrator created during first-time setup.',
    });
  }

  if (!name || !email || !phone || !password) {
    return res.status(400).json({ error: 'Name, email, phone, and password are required' });
  }

  const legalAccepted = acceptLegal === true || (acceptedTerms === true && acceptedPrivacy === true);
  if (!legalAccepted) {
    return res.status(400).json({
      error: 'You must read and accept the Privacy Notice and Terms of Use before creating an account.',
    });
  }

  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanPhone = phone.replace(/[\s\-()]/g, '');
  const data = db.getRaw();

  if (data.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return res.status(400).json({ error: 'Email is already registered. Please log in or reset password.' });
  }

  if (data.users.some((u) => u.phone.replace(/[\s\-()]/g, '') === cleanPhone)) {
    return res.status(400).json({ error: 'Phone number is already registered. Please log in.' });
  }

  const userId = `usr_shopper_${Date.now()}`;
  const now = new Date().toISOString();
  const newUser: User = {
    id: userId,
    name: name.trim(),
    email: cleanEmail,
    phone: phone.trim(),
    role: 'shopper', // strictly forced to shopper
    status: 'active',
    failedAttempts: 0,
    lockedUntil: null,
    acceptedTermsAt: now,
    acceptedTermsVersion: LEGAL_DOCUMENTS_VERSION,
    acceptedPrivacyAt: now,
    acceptedPrivacyVersion: LEGAL_DOCUMENTS_VERSION,
    createdAt: now,
  };

  const { hash, salt } = hashPassword(password);
  data.users.push(newUser);
  data.passwords[userId] = { hash, salt };

  logAudit(newUser, 'SHOPPER_REGISTERED', 'staff', userId, `Shopper ${newUser.name} registered`);
  db.save();

  const clientType: 'web' | 'mobile' = isMobileClientRequest(req) ? 'mobile' : 'web';
  newUser.sessionVersion = 1;
  const token = `${clientType === 'mobile' ? 'mob' : 'tok'}_${crypto.randomBytes(24).toString('hex')}`;
  const duration = getSessionDurationMs('shopper', 'shopper');
  sessions.set(token, {
    token,
    userId: newUser.id,
    portal: 'shopper',
    clientType,
    sessionVersion: 1,
    createdAt: Date.now(),
    expiresAt: Date.now() + duration,
  });

  res.json({
    token,
    user: newUser,
  });
});

// Logout endpoint: increments sessionVersion to revoke active tokens for this user and optionally removes device push token
app.post('/api/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split(' ')[1];
    const sess = sessions.get(token);
    sessions.delete(token);
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
    if (sess) {
      revokeUserSessions(sess.userId);
      if (deviceId) {
        const data = db.getRaw();
        if (data.pushTokens?.[sess.userId]) {
          data.pushTokens[sess.userId] = data.pushTokens[sess.userId].filter((t) => t.deviceId !== deviceId);
        }
      }
      db.save();
    }
  }
  res.json({ success: true, message: 'Logged out successfully.' });
});

app.get('/api/auth/me', (req, res) => {
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  const data = db.getRaw();
  const rawSupermarket = user.supermarketId ? data.supermarkets.find((s) => s.id === user.supermarketId) : null;
  const supermarket = rawSupermarket ? sanitizeSupermarketPublic(rawSupermarket) : null;
  const branch = user.branchId ? data.branches.find((b) => b.id === user.branchId) : null;

  const hasFingerprintUnlock =
    Array.isArray(data.biometricCredentials?.[user.id]) && data.biometricCredentials[user.id].length > 0;
  if (!isVoiceUnlockAllowedForRole(user.role) && data.voiceUnlockProfiles?.[user.id]) {
    delete data.voiceUnlockProfiles[user.id];
    db.save();
  }
  const hasVoiceUnlock =
    isVoiceUnlockAllowedForRole(user.role) && Boolean(data.voiceUnlockProfiles?.[user.id]?.phraseHash);

  res.json({
    user: {
      ...user,
      mustChangePassword: user.mustChangePassword ?? false,
      isPermanentAdmin: user.isPermanentAdmin ?? false,
      hasFingerprintUnlock,
      hasVoiceUnlock,
    },
    supermarket,
    branch,
  });
});

// Client configuration endpoint
app.get('/api/auth/config', (req, res) => {
  const isProd = process.env.NODE_ENV === 'production';
  const adminSetupKeyRequired = isProd || Boolean(process.env.ADMIN_SETUP_KEY?.trim());
  res.json({ adminSetupKeyRequired });
});

// Password recovery endpoint
// STRICT SECURITY RULES:
// 1. Dispatches email via sendEmail() with hashed codes/tokens stored in DB; NEVER returns code, token, or link in HTTP response and NEVER logs secrets in production.
// 2. Uniform response message and identical response timing (~200ms) for anti-enumeration.
// 3. Admin recovery is strictly email-only with a time-limited link. Do not reveal admin status.
// 4. Crypto.randomInt codes (scrypt salted hash), sha256 admin link token hash, 10-min expiry, single-use, 5 failed attempts invalidation.
app.post('/api/auth/forgot-password', forgotPasswordIpRateLimiter, async (req, res) => {
  const startTime = Date.now();
  const { identifier, language } = req.body || {};
  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';

  if (!identifier || typeof identifier !== 'string') {
    return res.status(400).json({ error: 'Identifier (email or phone) is required.' });
  }

  // Reject header/CRLF/NUL injection attempts cleanly
  if (/[\r\n\0]/.test(identifier)) {
    return res.status(400).json({ error: 'Invalid email or phone identifier.' });
  }

  const trimmed = identifier.trim();
  const looksLikeEmail = trimmed.includes('@');
  const validatedEmail = looksLikeEmail ? normalizeAndValidateEmail(trimmed) : null;
  if (looksLikeEmail && !validatedEmail) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  const clean = validatedEmail || trimmed.toLowerCase();
  const cleanPhone = looksLikeEmail ? '' : trimmed.replace(/[\s\-()]/g, '');
  const data = db.getRaw();

  const user = data.users.find(
    (u) => u.email.toLowerCase() === clean || (cleanPhone && u.phone.replace(/[\s\-()]/g, '') === cleanPhone)
  );

  if (user && user.status !== 'suspended') {
    const recipientEmail = normalizeAndValidateEmail(user.email);

    // Admin password recovery: strictly email-only time-limited link
    if (user.role === 'admin') {
      // If identifier was phone number, do NOT send link, and do NOT reveal that account is admin
      if (recipientEmail && clean === recipientEmail) {
        const resetToken = crypto.randomBytes(24).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
        const tokenKey = `admin_token_${tokenHash}`;
        data.resetCodes[tokenKey] = {
          email: recipientEmail,
          userId: user.id,
          tokenHash,
          identifier: recipientEmail,
          expiresAt: Date.now() + 10 * 60 * 1000,
          failedAttempts: 0,
          used: false,
        };
        db.save();

        const resetUrl = `${getAppBaseUrl(req)}/admin/login?resetToken=${resetToken}`;
        const emailContent = buildAdminResetLinkEmail({
          lang: emailLang,
          name: user.name,
          resetUrl,
        });
        await sendEmail({
          to: recipientEmail,
          ...emailContent,
        });

        logAudit(
          user,
          'ADMIN_PASSWORD_RESET_LINK_GENERATED',
          'user',
          user.id,
          'Time-limited password recovery link issued for admin email (expires in 10 minutes).'
        );
      }
    } else if (recipientEmail) {
      // Standard user recovery (shopper, staff, owner) via 6-digit code (stored ONLY as scrypt hash)
      const code = crypto.randomInt(100000, 1000000).toString();
      const { hash: codeHash, salt: codeSalt } = hashPassword(code);
      const record = {
        codeHash,
        codeSalt,
        userId: user.id,
        email: recipientEmail,
        identifier: recipientEmail,
        expiresAt: Date.now() + 10 * 60 * 1000,
        failedAttempts: 0,
        used: false,
      };
      data.resetCodes[recipientEmail] = record;
      if (clean && clean !== recipientEmail) data.resetCodes[clean] = record;
      if (cleanPhone) data.resetCodes[cleanPhone] = record;
      const userCleanPhone = user.phone.replace(/[\s\-()]/g, '');
      if (userCleanPhone && userCleanPhone !== cleanPhone) {
        data.resetCodes[userCleanPhone] = record;
      }
      db.save();

      const emailContent = buildPasswordResetOtpEmail({
        lang: emailLang,
        name: user.name,
        code,
      });
      await sendEmail({
        to: recipientEmail,
        ...emailContent,
      });

      logAudit(user, 'PASSWORD_RESET_REQUESTED', 'user', user.id, 'Password reset verification code issued (10-minute expiry).');
    }
  }

  // Enforce uniform response time (~200ms) regardless of whether user exists or email succeeded
  const minDuration = 200;
  const elapsed = Date.now() - startTime;
  if (elapsed < minDuration) {
    await new Promise((resolve) => setTimeout(resolve, minDuration - elapsed));
  }

  // Always return the exact same generic message without leaking code, link, or delivery failure
  res.json({
    success: true,
    message: 'If an account exists, a recovery message has been sent.',
  });
});

// Reset password using verification code
// Enforces single-use, 10-minute expiry, scrypt verification, invalidation after 5 wrong attempts, min 8-char password
app.post('/api/auth/reset-password', resetPasswordRateLimiter, async (req, res) => {
  const { identifier, code, newPassword, language } = req.body || {};
  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';
  if (!identifier || !code || !newPassword || typeof identifier !== 'string' || typeof code !== 'string') {
    return res.status(400).json({ error: 'Identifier, verification code, and new password are required.' });
  }

  if (/[\r\n\0]/.test(identifier)) {
    return res.status(400).json({ error: 'Invalid identifier format.' });
  }

  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  const clean = identifier.trim().toLowerCase();
  const cleanPhone = identifier.replace(/[\s\-()]/g, '');
  const data = db.getRaw();

  const resetRecord = data.resetCodes[clean] || (cleanPhone ? data.resetCodes[cleanPhone] : undefined);
  if (
    !resetRecord ||
    resetRecord.used ||
    resetRecord.expiresAt < Date.now() ||
    !resetRecord.codeHash ||
    !resetRecord.codeSalt
  ) {
    return res.status(400).json({ error: 'Invalid or expired verification code.' });
  }

  const deleteAllResetRefs = () => {
    for (const [k, v] of Object.entries(data.resetCodes)) {
      if (v === resetRecord || (resetRecord.userId && v.userId === resetRecord.userId && !k.startsWith('admin_token_'))) {
        delete data.resetCodes[k];
      }
    }
    delete data.resetCodes[clean];
    if (cleanPhone) delete data.resetCodes[cleanPhone];
  };

  if (!verifyPassword(code.trim(), resetRecord.codeHash, resetRecord.codeSalt)) {
    resetRecord.failedAttempts = (resetRecord.failedAttempts || 0) + 1;
    if (resetRecord.failedAttempts >= 5) {
      deleteAllResetRefs();
      db.save();
      return res.status(400).json({
        error: 'Too many incorrect attempts. This verification code has been invalidated. Please request a new code.',
      });
    }
    db.save();
    const remaining = 5 - resetRecord.failedAttempts;
    return res.status(400).json({
      error: `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining before code is invalidated.`,
    });
  }

  const user = data.users.find(
    (u) =>
      (resetRecord.userId && u.id === resetRecord.userId) ||
      u.email.toLowerCase() === clean ||
      (cleanPhone && u.phone.replace(/[\s\-()]/g, '') === cleanPhone)
  );

  if (!user) {
    return res.status(404).json({ error: 'User account not found.' });
  }

  // System admin cannot reset via 6-digit code, must use time-limited link
  if (user.role === 'admin') {
    return res.status(403).json({
      error: 'System administrator must use the time-limited email reset link flow at /admin/login.',
    });
  }

  const { hash, salt } = hashPassword(newPassword);
  data.passwords[user.id] = { hash, salt };
  user.failedAttempts = 0;
  user.lockedUntil = null;

  // Single-use: invalidate & delete all pointers to this reset code
  resetRecord.used = true;
  deleteAllResetRefs();

  // Revoke all active sessions immediately
  revokeUserSessions(user.id);

  logAudit(user, 'PASSWORD_RESET_COMPLETED', 'user', user.id, 'Password successfully reset.');
  db.save();

  const notice = buildPasswordChangedEmail({ lang: emailLang, name: user.name });
  await sendEmail({
    to: user.email,
    ...notice,
    enforceAddressRateLimit: false,
  });

  res.json({ success: true, message: 'Password reset successfully. You can now log in.' });
});

// Change required temporary password upon sign-in (shopper, staff, owner)
app.post('/api/auth/change-required-password', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const { currentPassword, newPassword } = req.body || {};

  if (!currentPassword || !newPassword || typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Current temporary password and new password are required.' });
  }

  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  if (currentPassword === newPassword) {
    return res.status(400).json({ error: 'New password cannot be the same as your temporary password.' });
  }

  const data = db.getRaw();
  const userPwd = data.passwords[user.id];
  if (!userPwd || !verifyPassword(currentPassword, userPwd.hash, userPwd.salt)) {
    return res.status(401).json({ error: 'Current temporary password is incorrect.' });
  }

  const dbUser = data.users.find((u) => u.id === user.id);
  if (!dbUser) return res.status(404).json({ error: 'User account not found.' });

  if (dbUser.tempPasswordExpiresAt && dbUser.tempPasswordExpiresAt < Date.now()) {
    return res.status(401).json({ error: 'This temporary password has expired. Please request a new reset.' });
  }

  const { hash, salt } = hashPassword(newPassword);
  data.passwords[dbUser.id] = { hash, salt };
  dbUser.mustChangePassword = false;
  dbUser.tempPasswordExpiresAt = null;
  dbUser.tempPasswordConsumed = false;
  dbUser.failedAttempts = 0;
  dbUser.lockedUntil = null;

  // Revoke any other existing sessions for this user, keeping current session valid
  dbUser.sessionVersion = (dbUser.sessionVersion ?? 1) + 1;
  const currentSession = (req as any).session as SessionRecord | undefined;
  if (currentSession) {
    currentSession.sessionVersion = dbUser.sessionVersion;
  }
  for (const [tok, sess] of sessions.entries()) {
    if (sess.userId === dbUser.id && (!currentSession || tok !== currentSession.token)) {
      sessions.delete(tok);
    }
  }

  logAudit(
    dbUser,
    'PASSWORD_CHANGED_AFTER_TEMP_RESET',
    'user',
    dbUser.id,
    `${dbUser.role} account ${dbUser.name} changed required temporary password.`,
    dbUser.supermarketId || null,
    dbUser.branchId || null
  );
  db.save();

  res.json({
    success: true,
    message: 'Your password has been updated.',
    user: {
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      phone: dbUser.phone,
      role: dbUser.role,
      supermarketId: dbUser.supermarketId,
      branchId: dbUser.branchId,
      permissions: dbUser.permissions,
      status: dbUser.status,
      mustChangePassword: false,
      isPermanentAdmin: dbUser.isPermanentAdmin ?? false,
    },
  });
});

// Free support-assisted Password Reset Request (no email or SMS service needed)
// Strict anti-enumeration: identical generic response and uniform timing (~200ms).
// Never reveals whether an account exists, never exposes codes/links, and never allows resetting admin account.
app.post('/api/auth/password-reset-request', passwordResetRequestIpRateLimiter, async (req, res) => {
  const startTime = Date.now();
  const { identifier, fullName, note, portal } = req.body || {};

  if (!identifier || typeof identifier !== 'string' || /[\r\n\0]/.test(identifier) || identifier.trim().length > 200) {
    return res.status(400).json({ error: 'A valid email or phone number is required.' });
  }

  if (!fullName || typeof fullName !== 'string' || /[\r\n\0]/.test(fullName) || fullName.trim().length < 2 || fullName.trim().length > 120) {
    return res.status(400).json({ error: 'Full name is required (2-120 characters).' });
  }

  if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > 500)) {
    return res.status(400).json({ error: 'Optional note must be 500 characters or fewer.' });
  }

  const allowedPortals: PortalType[] = ['shopper', 'staff', 'management'];
  const requestedPortal: PortalType = portal && allowedPortals.includes(portal) ? portal : portal ? null! : 'shopper';
  if (!requestedPortal) {
    return res.status(400).json({ error: 'Invalid sign-in portal for password reset request.' });
  }

  const cleanIdentifier = identifier.trim().toLowerCase();
  const cleanPhone = identifier.replace(/[\s\-()]/g, '').toLowerCase();
  const identifierKeys = Array.from(new Set([cleanIdentifier, cleanPhone].filter(Boolean)));

  if (isPasswordResetIdentifierRateLimited(identifierKeys)) {
    return res.status(429).json({
      error: 'Too many password reset requests for this email or phone. Please try again later.',
    });
  }
  recordPasswordResetIdentifierAttempt(identifierKeys);

  const data = db.getRaw();
  const cleanName = fullName.trim();
  const cleanNote = typeof note === 'string' ? note.trim() : '';

  // Never allow resetting or exposing the system admin account through this flow
  const candidate = data.users.find(
    (u) =>
      u.email.toLowerCase() === cleanIdentifier ||
      (cleanPhone && u.phone.replace(/[\s\-()]/g, '').toLowerCase() === cleanPhone)
  );
  const matchedUser = candidate && candidate.role !== 'admin' ? candidate : null;
  const matchedSm =
    matchedUser?.supermarketId
      ? data.supermarkets.find((s) => s.id === matchedUser.supermarketId) || null
      : null;

  const details: PasswordResetRequestDetails = {
    requestedIdentifier: identifier.trim(),
    requestedFullName: cleanName,
    note: cleanNote,
    portalRequested: requestedPortal,
    matchedAccount: Boolean(matchedUser),
    matchedUserId: matchedUser ? matchedUser.id : null,
    matchedRole: matchedUser ? (matchedUser.role as Exclude<User['role'], 'admin'>) : null,
    matchedSupermarketId: matchedSm ? matchedSm.id : null,
    matchedSupermarketName: matchedSm ? matchedSm.name : null,
    maskedEmail: matchedUser ? maskEmail(matchedUser.email) : null,
    maskedPhone: matchedUser ? maskPhone(matchedUser.phone) : null,
    identityChecked: {
      phoneConfirmed: false,
      lastPurchaseOrPointsConfirmed: false,
    },
  };

  const nowIso = new Date().toISOString();
  const ticket: SupportTicket = {
    id: `tkt_pwr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    userId: 'anonymous_reset_request',
    userName: cleanName,
    userEmail: '',
    userPhone: '',
    supermarketId: matchedSm?.id || null,
    category: 'password_reset',
    subject: 'Password reset request',
    message: cleanNote || 'Password reset requested via support form.',
    status: 'open',
    passwordResetDetails: details,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!Array.isArray(data.supportTickets)) data.supportTickets = [];
  data.supportTickets.unshift(ticket);
  logAudit(
    null,
    'PASSWORD_RESET_SUPPORT_REQUESTED',
    'user',
    ticket.id,
    `Support password reset request submitted on portal "${requestedPortal}".`
  );
  db.save();

  const elapsed = Date.now() - startTime;
  if (elapsed < 200) {
    await new Promise((resolve) => setTimeout(resolve, 200 - elapsed));
  }

  res.json({
    success: true,
    message: 'If we find your account, support will contact you shortly.',
  });
});

// ==========================================
// 1B. FINGERPRINT (WEBAUTHN) & VOICE UNLOCK APIS
// ==========================================

interface WebAuthnChallengeEntry {
  challenge: string;
  userId: string;
  portal: PortalType | 'admin';
  rpId: string;
  origin: string;
  type: 'register' | 'auth';
  expiresAt: number;
}

const webauthnChallenges = new Map<string, WebAuthnChallengeEntry>();

function pruneExpiredWebAuthnChallenges() {
  const now = Date.now();
  for (const [k, entry] of webauthnChallenges.entries()) {
    if (entry.expiresAt <= now) {
      webauthnChallenges.delete(k);
    }
  }
}

function doesUserMatchPortal(user: User, selectedPortal: PortalType | 'admin'): boolean {
  if (selectedPortal === 'shopper') return user.role === 'shopper';
  if (selectedPortal === 'staff') return user.role === 'staff';
  if (selectedPortal === 'management') return user.role === 'owner';
  if (selectedPortal === 'admin') return user.role === 'admin';
  return false;
}

function findUserByIdentifierForPortal(
  data: ReturnType<typeof db.getRaw>,
  identifier: string,
  selectedPortal: PortalType | 'admin'
): User | undefined {
  const cleanIdentifier = identifier.trim().toLowerCase();
  const cleanPhone = identifier.replace(/[\s\-()]/g, '');
  return data.users.find((u) => {
    if (selectedPortal === 'admin') {
      return u.email.toLowerCase() === cleanIdentifier;
    }
    return (
      u.email.toLowerCase() === cleanIdentifier ||
      (cleanPhone && u.phone.replace(/[\s\-()]/g, '') === cleanPhone)
    );
  });
}

function issueUnlockSessionPayload(
  user: User,
  selectedPortal: PortalType | 'admin',
  data: ReturnType<typeof db.getRaw>,
  clientType: 'web' | 'mobile' = 'web'
) {
  const sessionVersion = user.sessionVersion ?? 1;
  user.sessionVersion = sessionVersion;
  const token = `${clientType === 'mobile' ? 'mob' : 'tok'}_${crypto.randomBytes(24).toString('hex')}`;
  const duration = getSessionDurationMs(selectedPortal, user.role);
  sessions.set(token, {
    token,
    userId: user.id,
    portal: selectedPortal,
    clientType,
    sessionVersion,
    createdAt: Date.now(),
    expiresAt: Date.now() + duration,
  });

  const rawSm = user.supermarketId
    ? data.supermarkets.find((s) => s.id === user.supermarketId) || null
    : null;
  const supermarket = rawSm ? sanitizeSupermarketPublic(rawSm) : null;
  const branch = user.branchId
    ? data.branches.find((b) => b.id === user.branchId) || null
    : null;
  const hasFingerprintUnlock =
    Array.isArray(data.biometricCredentials?.[user.id]) && data.biometricCredentials[user.id].length > 0;
  if (!isVoiceUnlockAllowedForRole(user.role) && data.voiceUnlockProfiles?.[user.id]) {
    delete data.voiceUnlockProfiles[user.id];
    db.save();
  }
  const hasVoiceUnlock =
    isVoiceUnlockAllowedForRole(user.role) && Boolean(data.voiceUnlockProfiles?.[user.id]?.phraseHash);

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      supermarketId: user.supermarketId,
      branchId: user.branchId,
      permissions: user.permissions,
      status: user.status,
      mustChangePassword: user.mustChangePassword ?? false,
      isPermanentAdmin: user.isPermanentAdmin ?? false,
      hasFingerprintUnlock,
      hasVoiceUnlock,
    },
    supermarket,
    branch,
  };
}

app.get('/api/auth/unlock/status', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const creds = data.biometricCredentials?.[user.id] || [];
  const voiceUnlockAllowed = isVoiceUnlockAllowedForRole(user.role);
  if (!voiceUnlockAllowed && data.voiceUnlockProfiles?.[user.id]) {
    delete data.voiceUnlockProfiles[user.id];
    db.save();
  }
  const voiceProfile = voiceUnlockAllowed ? data.voiceUnlockProfiles?.[user.id] || null : null;
  res.json({
    hasFingerprintUnlock: creds.length > 0,
    hasVoiceUnlock: Boolean(voiceProfile?.phraseHash),
    voiceUnlockAllowed,
    credentialCount: creds.length,
    credentials: creds.map((c) => ({
      credentialId: c.credentialId,
      deviceLabel: c.deviceLabel || 'Device passkey',
      createdAt: c.createdAt,
      lastUsedAt: c.lastUsedAt || null,
    })),
    voiceLanguage: voiceProfile?.language || null,
    voiceUpdatedAt: voiceProfile?.updatedAt || null,
  });
});

app.post('/api/auth/unlock/webauthn/register-options', requireAuth, sensitiveOpsRateLimiter, (req, res) => {
  const user = (req as any).user as User;
  const session = (req as any).session as SessionRecord | undefined;
  const portal = (session?.portal || PORTAL_BY_ROLE[user.role] || 'shopper') as PortalType | 'admin';

  if (user.status === 'suspended' || user.mustChangePassword) {
    return res.status(403).json({ error: 'Account is not eligible for biometric enrollment.' });
  }

  pruneExpiredWebAuthnChallenges();
  const { rpId, origin } = resolveRequestRpIdAndOrigin(req);
  const challenge = bufferToBase64Url(crypto.randomBytes(32));
  webauthnChallenges.set(challenge, {
    challenge,
    userId: user.id,
    portal,
    rpId,
    origin,
    type: 'register',
    expiresAt: Date.now() + 2 * 60 * 1000,
  });

  const data = db.getRaw();
  const existingCreds = data.biometricCredentials?.[user.id] || [];

  res.json({
    challenge,
    rp: {
      name: 'Smart Cart',
      id: rpId,
    },
    user: {
      id: bufferToBase64Url(Buffer.from(user.id, 'utf8')),
      name: user.email,
      displayName: user.name,
    },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
    ],
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      residentKey: 'preferred',
      userVerification: 'required',
    },
    timeout: 60000,
    excludeCredentials: existingCreds.map((c) => ({
      id: c.credentialId,
      type: 'public-key',
      transports: c.transports || ['internal'],
    })),
  });
});

app.post('/api/auth/unlock/webauthn/register-verify', requireAuth, sensitiveOpsRateLimiter, (req, res) => {
  const user = (req as any).user as User;
  const { challenge, credential, deviceLabel } = req.body || {};

  if (
    !challenge ||
    typeof challenge !== 'string' ||
    !credential ||
    typeof credential !== 'object' ||
    !credential.response?.clientDataJSON ||
    !credential.response?.attestationObject
  ) {
    return res.status(400).json({ error: 'Valid WebAuthn registration payload and challenge are required.' });
  }

  pruneExpiredWebAuthnChallenges();
  const pending = webauthnChallenges.get(challenge);
  webauthnChallenges.delete(challenge);

  if (!pending || pending.type !== 'register' || pending.userId !== user.id || pending.expiresAt < Date.now()) {
    return res.status(400).json({ error: 'Biometric setup challenge expired or invalid. Please try again.' });
  }

  try {
    const parsed = verifyWebAuthnRegistration({
      clientDataJSON: String(credential.response.clientDataJSON),
      attestationObject: String(credential.response.attestationObject),
      expectedChallenge: pending.challenge,
      expectedRpId: pending.rpId,
      expectedOrigin: pending.origin,
    });

    const data = db.getRaw();
    if (!data.biometricCredentials) data.biometricCredentials = {};
    const existing = data.biometricCredentials[user.id] || [];
    if (existing.length >= 5) {
      return res.status(400).json({ error: 'Maximum of 5 fingerprint/biometric devices already enrolled.' });
    }
    const cleanLabel =
      typeof deviceLabel === 'string' && deviceLabel.trim()
        ? deviceLabel.trim().slice(0, 60)
        : 'Device Fingerprint / Passkey';

    const nextRecord: WebAuthnCredentialRecord = {
      credentialId: parsed.credentialId,
      publicKeySpkiBase64: parsed.publicKeySpkiBase64,
      alg: parsed.alg,
      counter: parsed.counter,
      deviceLabel: cleanLabel,
      transports: Array.isArray(credential.response.transports)
        ? credential.response.transports.slice(0, 6).map(String)
        : ['internal'],
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };

    const filtered = existing.filter((c) => c.credentialId !== parsed.credentialId);
    filtered.push(nextRecord);
    data.biometricCredentials[user.id] = filtered;

    logAudit(
      user,
      'USER_BIOMETRIC_UNLOCK_ENROLLED',
      'user',
      user.id,
      `${user.name} enabled fingerprint/biometric unlock (${cleanLabel}).`
    );
    db.save();

    res.json({
      success: true,
      credentialId: parsed.credentialId,
      hasFingerprintUnlock: true,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not verify fingerprint passkey registration.' });
  }
});

app.post('/api/auth/unlock/webauthn/auth-options', loginRateLimiter, async (req, res) => {
  const startTime = Date.now();
  const { identifier, portal } = req.body || {};

  if (!identifier || typeof identifier !== 'string') {
    return res.status(400).json({ error: 'Identifier (email or phone) is required.' });
  }
  const validPortals = ['shopper', 'staff', 'management', 'admin'];
  const selectedPortal = (portal && validPortals.includes(portal) ? portal : portal ? null : 'shopper') as
    | PortalType
    | 'admin'
    | null;
  if (!selectedPortal) {
    return res.status(400).json({ error: 'Valid portal parameter is required.' });
  }

  const data = db.getRaw();
  const user = findUserByIdentifierForPortal(data, identifier, selectedPortal);
  const creds = user ? data.biometricCredentials?.[user.id] || [] : [];
  const eligible =
    Boolean(user) &&
    doesUserMatchPortal(user!, selectedPortal) &&
    user!.status !== 'suspended' &&
    !user!.mustChangePassword &&
    !(user!.lockedUntil && user!.lockedUntil > Date.now()) &&
    creds.length > 0;

  if (!eligible) {
    const elapsed = Date.now() - startTime;
    if (elapsed < 180) await new Promise((r) => setTimeout(r, 180 - elapsed));
    return res.status(401).json({ error: 'Fingerprint unlock is unavailable or not set up for this sign-in portal.' });
  }

  pruneExpiredWebAuthnChallenges();
  const { rpId, origin } = resolveRequestRpIdAndOrigin(req);
  const challenge = bufferToBase64Url(crypto.randomBytes(32));
  webauthnChallenges.set(challenge, {
    challenge,
    userId: user!.id,
    portal: selectedPortal,
    rpId,
    origin,
    type: 'auth',
    expiresAt: Date.now() + 2 * 60 * 1000,
  });

  res.json({
    challenge,
    rpId,
    timeout: 60000,
    userVerification: 'required',
    allowCredentials: creds.map((c) => ({
      id: c.credentialId,
      type: 'public-key',
      transports: c.transports || ['internal'],
    })),
  });
});

app.post('/api/auth/unlock/webauthn/verify', loginRateLimiter, async (req, res) => {
  const startTime = Date.now();
  const { identifier, portal, challenge, credential } = req.body || {};

  if (!identifier || !challenge || !credential?.id || !credential?.response) {
    return res.status(400).json({ error: 'Missing required fingerprint verification fields.' });
  }

  const validPortals = ['shopper', 'staff', 'management', 'admin'];
  const selectedPortal = (portal && validPortals.includes(portal) ? portal : portal ? null : 'shopper') as
    | PortalType
    | 'admin'
    | null;
  if (!selectedPortal) {
    return res.status(400).json({ error: 'Valid portal parameter is required.' });
  }
  if (isMobileClientRequest(req) && selectedPortal !== 'shopper') {
    return res.status(403).json({
      error: 'Admin, owner and staff portals stay web-only and refuse mobile tokens.',
    });
  }

  pruneExpiredWebAuthnChallenges();
  const pending = webauthnChallenges.get(String(challenge));
  webauthnChallenges.delete(String(challenge));

  const data = db.getRaw();
  const user = findUserByIdentifierForPortal(data, String(identifier), selectedPortal);

  if (user?.lockedUntil && user.lockedUntil > Date.now()) {
    const remainingMinutes = Math.max(1, Math.ceil((user.lockedUntil - Date.now()) / 60000));
    return res.status(429).json({
      error: `Account is temporarily locked due to repeated failed attempts. Please try again in ${remainingMinutes} minute(s).`,
      lockedUntil: user.lockedUntil,
    });
  }

  const portalMatch = Boolean(user && doesUserMatchPortal(user, selectedPortal));
  const creds = user ? data.biometricCredentials?.[user.id] || [] : [];
  const credRecord = creds.find((c) => c.credentialId === String(credential.id));

  let verified = false;
  let nextCounter = credRecord?.counter || 0;

  if (
    pending &&
    pending.type === 'auth' &&
    pending.portal === selectedPortal &&
    pending.expiresAt >= Date.now() &&
    user &&
    portalMatch &&
    pending.userId === user.id &&
    credRecord
  ) {
    try {
      const checkRes = verifyWebAuthnAssertion({
        credentialRecord: credRecord,
        clientDataJSON: String(credential.response.clientDataJSON || ''),
        authenticatorData: String(credential.response.authenticatorData || ''),
        signature: String(credential.response.signature || ''),
        expectedChallenge: pending.challenge,
        expectedRpId: pending.rpId,
        expectedOrigin: pending.origin,
      });
      verified = checkRes.verified;
      nextCounter = checkRes.nextCounter;
    } catch {
      verified = false;
    }
  }

  if (!verified || !user || !portalMatch || !credRecord) {
    const nowIso = new Date().toISOString();
    recordSecurityEvent(data, {
      createdAt: nowIso,
      type: 'login_failure',
      portal: selectedPortal,
    });
    if (user) {
      user.failedAttempts = (user.failedAttempts || 0) + 1;
      if (user.failedAttempts >= 5) {
        user.lockedUntil = Date.now() + 15 * 60 * 1000;
        recordSecurityEvent(data, {
          createdAt: nowIso,
          type: 'lockout',
          portal: selectedPortal,
        });
      }
      db.save();
    }
    const elapsed = Date.now() - startTime;
    if (elapsed < 200) await new Promise((r) => setTimeout(r, 200 - elapsed));
    return res.status(401).json({ error: 'Incorrect details or wrong sign-in page.' });
  }

  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'This account has been suspended by an administrator.' });
  }
  if (user.mustChangePassword) {
    return res.status(403).json({
      error: 'You must sign in with your password and update your temporary password before using quick unlock.',
    });
  }
  if (user.supermarketId) {
    const sm = data.supermarkets.find((s) => s.id === user.supermarketId);
    if (sm && sm.status !== 'active') {
      return res.status(403).json({ error: 'This supermarket account is not currently active.' });
    }
  }

  credRecord.counter = nextCounter;
  credRecord.lastUsedAt = new Date().toISOString();
  user.failedAttempts = 0;
  user.lockedUntil = null;
  memoryFailedAttempts.delete(identifier.trim().toLowerCase());

  if (user.role === 'admin') {
    logAudit(user, 'ADMIN_LOGIN_SUCCESS', 'user', user.id, 'System Administrator unlocked session via WebAuthn fingerprint.');
  } else {
    logAudit(user, 'USER_BIOMETRIC_UNLOCK', 'user', user.id, `${user.name} signed in via fingerprint unlock.`);
  }
  db.save();

  return res.json(
    issueUnlockSessionPayload(user, selectedPortal, data, isMobileClientRequest(req) ? 'mobile' : 'web')
  );
});

app.post('/api/auth/unlock/voice/enroll', requireAuth, sensitiveOpsRateLimiter, (req, res) => {
  const user = (req as any).user as User;
  const session = (req as any).session as SessionRecord | undefined;
  const sessionPortal = session?.portal || PORTAL_BY_ROLE[user.role] || 'shopper';
  const { currentPassword, passphrase, language } = req.body || {};

  const data = db.getRaw();
  if (!isVoiceUnlockAllowedForRole(user.role) || !isVoiceUnlockAllowedForPortal(sessionPortal)) {
    if (data.voiceUnlockProfiles?.[user.id]) {
      delete data.voiceUnlockProfiles[user.id];
      db.save();
    }
    logAudit(
      user,
      'VOICE_UNLOCK_ENROLL_REFUSED',
      'user',
      user.id,
      `Refused voice unlock enrollment for disallowed role (${user.role}) / portal (${sessionPortal}).`
    );
    return res.status(403).json({
      error: 'Voice unlock is disabled for administrator and supermarket owner accounts. Use fingerprint or face unlock instead.',
    });
  }

  if (user.status === 'suspended' || user.mustChangePassword) {
    return res.status(403).json({ error: 'Account is not eligible for voice unlock setup.' });
  }

  if (typeof currentPassword !== 'string' || !currentPassword) {
    return res.status(400).json({ error: 'Please enter your current password to confirm voice unlock setup.' });
  }

  const pwdRecord = data.passwords[user.id];
  if (!pwdRecord || !verifyPassword(currentPassword, pwdRecord.hash, pwdRecord.salt)) {
    return res.status(401).json({ error: 'Incorrect current password.' });
  }

  const validation = validateVoicePassphrase(String(passphrase || ''));
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error });
  }

  const { hash, salt } = hashPassword(validation.normalized);
  if (!data.voiceUnlockProfiles) data.voiceUnlockProfiles = {};
  data.voiceUnlockProfiles[user.id] = {
    phraseHash: hash,
    phraseSalt: salt,
    language: language === 'sw' ? 'sw' : 'en',
    updatedAt: new Date().toISOString(),
  };

  logAudit(user, 'USER_VOICE_UNLOCK_ENROLLED', 'user', user.id, `${user.name} set a personal voice unlock phrase.`);
  db.save();

  res.json({
    success: true,
    hasVoiceUnlock: true,
    voiceLanguage: data.voiceUnlockProfiles[user.id].language,
  });
});

app.post('/api/auth/unlock/voice/verify', loginRateLimiter, async (req, res) => {
  const startTime = Date.now();
  const { identifier, portal, spokenTranscript, alternatives } = req.body || {};

  if (!identifier || typeof identifier !== 'string' || typeof spokenTranscript !== 'string' || !spokenTranscript.trim()) {
    return res.status(400).json({ error: 'Identifier and spoken voice phrase are required.' });
  }

  const validPortals = ['shopper', 'staff', 'management', 'admin'];
  const selectedPortal = (portal && validPortals.includes(portal) ? portal : portal ? null : 'shopper') as
    | PortalType
    | 'admin'
    | null;
  if (!selectedPortal) {
    return res.status(400).json({ error: 'Valid portal parameter is required.' });
  }
  if (isMobileClientRequest(req) && selectedPortal !== 'shopper') {
    return res.status(403).json({
      error: 'Admin, owner and staff portals stay web-only and refuse mobile tokens.',
    });
  }

  const data = db.getRaw();
  const user = findUserByIdentifierForPortal(data, identifier, selectedPortal);

  if (!isVoiceUnlockAllowedForPortal(selectedPortal)) {
    if (user && data.voiceUnlockProfiles?.[user.id]) {
      delete data.voiceUnlockProfiles[user.id];
      db.save();
    }
    const elapsed = Date.now() - startTime;
    if (elapsed < 200) await new Promise((r) => setTimeout(r, 200 - elapsed));
    return res.status(403).json({
      error: 'Voice unlock is disabled for administrator and supermarket owner portals. Please use fingerprint/face passkey or password.',
    });
  }

  const cleanIdentifier = identifier.trim().toLowerCase();
  const memRecord = memoryFailedAttempts.get(cleanIdentifier);

  if (
    (user?.lockedUntil && user.lockedUntil > Date.now()) ||
    (memRecord?.lockedUntil && memRecord.lockedUntil > Date.now())
  ) {
    const lockedUntil = user?.lockedUntil && user.lockedUntil > Date.now() ? user.lockedUntil : memRecord!.lockedUntil!;
    const remainingMinutes = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 60000));
    const elapsed = Date.now() - startTime;
    if (elapsed < 200) await new Promise((r) => setTimeout(r, 200 - elapsed));
    return res.status(429).json({
      error: `Account is temporarily locked due to repeated failed attempts. Please try again in ${remainingMinutes} minute(s).`,
      lockedUntil,
    });
  }

  if (user && !isVoiceUnlockAllowedForRole(user.role) && data.voiceUnlockProfiles?.[user.id]) {
    delete data.voiceUnlockProfiles[user.id];
    db.save();
  }

  const portalMatch = Boolean(
    user && isVoiceUnlockAllowedForRole(user.role) && doesUserMatchPortal(user, selectedPortal)
  );
  const voiceProfile = portalMatch && user ? data.voiceUnlockProfiles?.[user.id] : null;
  const candidates = extractVoiceTranscriptCandidates(
    spokenTranscript,
    Array.isArray(alternatives) ? alternatives : undefined
  );

  let phraseMatches = false;
  if (portalMatch && voiceProfile && candidates.length > 0) {
    for (const candidate of candidates) {
      if (verifyPassword(candidate, voiceProfile.phraseHash, voiceProfile.phraseSalt)) {
        phraseMatches = true;
        break;
      }
    }
  }

  if (!user || !portalMatch || !voiceProfile || !phraseMatches) {
    const nowIso = new Date().toISOString();
    recordSecurityEvent(data, {
      createdAt: nowIso,
      type: 'login_failure',
      portal: selectedPortal,
    });
    if (user) {
      user.failedAttempts = (user.failedAttempts || 0) + 1;
      if (user.failedAttempts >= 5) {
        user.lockedUntil = Date.now() + 15 * 60 * 1000;
        recordSecurityEvent(data, {
          createdAt: nowIso,
          type: 'lockout',
          portal: selectedPortal,
        });
      }
      db.save();
    } else {
      const rec = memRecord || { count: 0, lockedUntil: null };
      rec.count += 1;
      if (rec.count >= 5) {
        rec.lockedUntil = Date.now() + 15 * 60 * 1000;
        recordSecurityEvent(data, {
          createdAt: nowIso,
          type: 'lockout',
          portal: selectedPortal,
        });
      }
      memoryFailedAttempts.set(cleanIdentifier, rec);
      db.save();
    }

    const elapsed = Date.now() - startTime;
    if (elapsed < 200) await new Promise((r) => setTimeout(r, 200 - elapsed));
    return res.status(401).json({ error: 'Incorrect details or wrong sign-in page.' });
  }

  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'This account has been suspended by an administrator.' });
  }
  if (user.mustChangePassword) {
    return res.status(403).json({
      error: 'You must sign in with your password and update your temporary password before using quick unlock.',
    });
  }
  if (user.supermarketId) {
    const sm = data.supermarkets.find((s) => s.id === user.supermarketId);
    if (sm && sm.status !== 'active') {
      return res.status(403).json({ error: 'This supermarket account is not currently active.' });
    }
  }

  user.failedAttempts = 0;
  user.lockedUntil = null;
  memoryFailedAttempts.delete(cleanIdentifier);

  if (user.role === 'admin') {
    logAudit(user, 'ADMIN_LOGIN_SUCCESS', 'user', user.id, 'System Administrator unlocked session via voice passphrase.');
  } else {
    logAudit(user, 'USER_VOICE_UNLOCK', 'user', user.id, `${user.name} signed in via voice unlock.`);
  }
  db.save();

  return res.json(
    issueUnlockSessionPayload(user, selectedPortal, data, isMobileClientRequest(req) ? 'mobile' : 'web')
  );
});

app.delete('/api/auth/unlock/methods/:method', requireAuth, sensitiveOpsRateLimiter, (req, res) => {
  const user = (req as any).user as User;
  const method = String(req.params.method || '').toLowerCase();
  const credentialId = typeof req.query.credentialId === 'string' ? req.query.credentialId : '';

  if (!['fingerprint', 'voice', 'all'].includes(method)) {
    return res.status(400).json({ error: 'Invalid unlock method.' });
  }

  const data = db.getRaw();
  if (method === 'fingerprint' || method === 'all') {
    if (data.biometricCredentials?.[user.id]) {
      if (credentialId && method === 'fingerprint') {
        data.biometricCredentials[user.id] = data.biometricCredentials[user.id].filter(
          (c) => c.credentialId !== credentialId
        );
        if (data.biometricCredentials[user.id].length === 0) {
          delete data.biometricCredentials[user.id];
        }
      } else {
        delete data.biometricCredentials[user.id];
      }
    }
  }

  if ((method === 'voice' || method === 'all') && data.voiceUnlockProfiles?.[user.id]) {
    delete data.voiceUnlockProfiles[user.id];
  }

  logAudit(user, 'USER_UNLOCK_METHOD_REMOVED', 'user', user.id, `${user.name} removed ${method} unlock.`);
  db.save();

  res.json({
    success: true,
    hasFingerprintUnlock:
      Array.isArray(data.biometricCredentials?.[user.id]) && data.biometricCredentials[user.id].length > 0,
    hasVoiceUnlock: Boolean(data.voiceUnlockProfiles?.[user.id]?.phraseHash),
  });
});

// ==========================================
// 2. SUPERMARKET & BRANCH APIS
// ==========================================

function parseStrictCoordinateNumber(val: unknown, isMultipartStringMode: boolean): unknown {
  if (typeof val === 'number') return val;
  if (isMultipartStringMode && typeof val === 'string' && val.trim() !== '') {
    if (!/^-?\d+(\.\d+)?$/.test(val.trim())) {
      return val; // non-numeric string stays string so validator rejects it
    }
    return Number(val.trim());
  }
  return val;
}

// Supermarket owner application endpoint
app.post(['/api/supermarket/apply', '/api/supermarkets/apply'], sensitiveOpsRateLimiter, async (req, res) => {
  const isMultipart = String(req.headers['content-type'] || '').toLowerCase().includes('multipart/form-data');
  let body: Record<string, unknown> = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  let docCandidates: IncomingDocCandidate[] = [];

  if (isMultipart) {
    try {
      const parsed = await parseMultipartApplicationRequest(req);
      body = parsed.fields;
      docCandidates = parsed.files;
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Invalid multipart application upload.' });
    }
  } else if (Array.isArray(body.documents)) {
    for (const item of body.documents as any[]) {
      if (!item || typeof item !== 'object') {
        return res.status(400).json({ error: 'Invalid uploaded document entry.' });
      }
      const b64 = typeof item.dataBase64 === 'string' ? item.dataBase64.replace(/^data:[^;]+;base64,/, '') : '';
      if (!b64) {
        return res.status(400).json({ error: 'Uploaded document file data is empty.' });
      }
      docCandidates.push({
        type: item.type,
        originalName: typeof item.fileName === 'string' ? item.fileName : `${String(item.type || 'doc')}.bin`,
        declaredMime: typeof item.mimeType === 'string' ? item.mimeType : undefined,
        buffer: Buffer.from(b64, 'base64'),
      });
    }
  }

  // Honeypot anti-bot check (invisible field must remain empty)
  const honeypotVal = body.website ?? body.companyFax ?? body.hp_field;
  if (typeof honeypotVal === 'string' && honeypotVal.trim().length > 0) {
    return res.status(400).json({ error: 'Application submission could not be processed.' });
  }

  const {
    chainName,
    tradingName,
    registeredBusinessName,
    businessType,
    registrationNumber,
    kraPin,
    permitNumber,
    yearStarted,
    branchCount,
    headOfficeAddress,
    contactEmail,
    contactPhone,
    applicantRole,
    nationalIdNumber,
    city,
    streetAddress,
    firstBranchName,
    initialProductCount,
    notes,
    password,
    ownerName,
    language,
    acceptedTerms,
    acceptedPrivacy,
    acceptLegal,
    declarationAccepted,
    verificationVersion,
    latitude,
    longitude,
    accuracy,
    locationAccuracyM,
    locationSource,
    locationCapturedAt,
  } = body;

  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';
  const effectiveChainName = sanitizePlainText(chainName ?? tradingName, 120);
  const rawEmail = typeof contactEmail === 'string' ? contactEmail : '';
  const rawPhone = typeof contactPhone === 'string' ? contactPhone : '';

  if (!effectiveChainName || !rawEmail || !rawPhone || !password) {
    return res.status(400).json({ error: 'Chain name, contact email, contact phone, and password are required.' });
  }

  const legalAccepted = acceptLegal === true || (acceptedTerms === true && acceptedPrivacy === true);
  if (!legalAccepted) {
    return res.status(400).json({
      error: 'You must read and accept the Privacy Notice and Terms of Use before submitting an application.',
    });
  }

  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  const cleanEmail = normalizeAndValidateEmail(rawEmail);
  if (!cleanEmail) {
    return res.status(400).json({ error: 'Please enter a valid contact email address.' });
  }

  if (!checkApplyEmailRateLimit(cleanEmail)) {
    return res.status(429).json({
      error: 'Too many applications submitted for this email address. Please wait before trying again.',
    });
  }

  const phoneCheck = normalizeKenyanPhone(rawPhone);
  if (!phoneCheck.valid || !phoneCheck.normalized) {
    return res.status(400).json({ error: 'Please enter a valid Kenyan contact phone number (+2547XXXXXXXX or 07XXXXXXXX).' });
  }
  const cleanPhone = phoneCheck.normalized;

  const isV2 = verificationVersion === 2 || verificationVersion === '2';
  const currentYear = new Date().getFullYear();

  const cleanRegisteredBusinessName = sanitizePlainText(registeredBusinessName, 140);
  if (isV2 && cleanRegisteredBusinessName.length < 2) {
    return res.status(400).json({ error: 'Registered business name is required.' });
  }

  let validBusinessType: any = undefined;
  if (isV2 || (businessType !== undefined && String(businessType).trim() !== '')) {
    if (typeof businessType !== 'string' || !(ALLOWED_BUSINESS_TYPES as readonly string[]).includes(businessType)) {
      return res.status(400).json({ error: 'Please select a valid business type.' });
    }
    validBusinessType = businessType;
  }

  let validRegNumber: string | undefined = undefined;
  if (isV2 || (registrationNumber !== undefined && String(registrationNumber).trim() !== '')) {
    const regCheck = validateBusinessRegNumber(registrationNumber);
    if (!regCheck.valid || !regCheck.normalized) {
      return res.status(400).json({ error: 'Please enter a valid Business Registration Service (BRS) number.' });
    }
    validRegNumber = regCheck.normalized;
  }

  let validKraPin: string | undefined = undefined;
  if (isV2 || (kraPin !== undefined && String(kraPin).trim() !== '')) {
    const kraCheck = validateKraPin(kraPin);
    if (!kraCheck.valid || !kraCheck.normalized) {
      return res.status(400).json({ error: 'KRA PIN must be 11 characters starting with A or P (e.g. P051234567X).' });
    }
    validKraPin = kraCheck.normalized;
  }

  let validPermitNumber: string | undefined = undefined;
  if (isV2 || (permitNumber !== undefined && String(permitNumber).trim() !== '')) {
    const permitCheck = validatePermitNumber(permitNumber);
    if (!permitCheck.valid || !permitCheck.normalized) {
      return res.status(400).json({ error: 'Please enter a valid County Single Business Permit number.' });
    }
    validPermitNumber = permitCheck.normalized;
  }

  let validYearStarted: number | undefined = undefined;
  if (isV2 || (yearStarted !== undefined && String(yearStarted).trim() !== '')) {
    const yr = typeof yearStarted === 'number' ? yearStarted : Number(yearStarted);
    if (!Number.isInteger(yr) || yr < 1900 || yr > currentYear) {
      return res.status(400).json({ error: `Year started must be a valid year between 1900 and ${currentYear}.` });
    }
    validYearStarted = yr;
  }

  let validBranchCount: number | undefined = undefined;
  if (isV2 || (branchCount !== undefined && String(branchCount).trim() !== '')) {
    const bc = typeof branchCount === 'number' ? branchCount : Number(branchCount);
    if (!Number.isInteger(bc) || bc < 1 || bc > 5000) {
      return res.status(400).json({ error: 'Number of branches must be a whole number of at least 1.' });
    }
    validBranchCount = bc;
  }

  const cleanHeadOfficeAddress = sanitizePlainText(headOfficeAddress, 240);
  if (isV2 && cleanHeadOfficeAddress.length < 3) {
    return res.status(400).json({ error: 'Head office physical address is required.' });
  }

  const cleanOwnerName = sanitizePlainText(ownerName, 120);
  if (isV2 && cleanOwnerName.length < 2) {
    return res.status(400).json({ error: 'Full name of the owner or authorised person is required.' });
  }

  let validApplicantRole: any = undefined;
  if (isV2 || (applicantRole !== undefined && String(applicantRole).trim() !== '')) {
    if (typeof applicantRole !== 'string' || !(ALLOWED_APPLICANT_ROLES as readonly string[]).includes(applicantRole)) {
      return res.status(400).json({ error: 'Applicant role must be owner, director, or manager.' });
    }
    validApplicantRole = applicantRole;
  }

  let protectedId: ReturnType<typeof protectNationalIdNumber> | null = null;
  if (isV2 || (nationalIdNumber !== undefined && String(nationalIdNumber).trim() !== '')) {
    const idCheck = validateNationalIdOrPassport(nationalIdNumber);
    if (!idCheck.valid || !idCheck.normalized) {
      return res.status(400).json({ error: 'Please enter a valid National ID (6–10 digits) or Passport number.' });
    }
    protectedId = protectNationalIdNumber(idCheck.normalized);
  }

  const declOk = declarationAccepted === true || declarationAccepted === 'true';
  if (isV2 && !declOk) {
    return res.status(400).json({
      error: 'Please confirm that the details are true and you are authorised to register this business.',
    });
  }

  // Optional branch geolocation validation (reject out-of-range or non-numeric values)
  const hasAnyLat = latitude !== undefined && latitude !== null && latitude !== '';
  const hasAnyLng = longitude !== undefined && longitude !== null && longitude !== '';
  let validatedGeo: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    source: 'device' | 'manual';
    timestamp: string;
  } | null = null;

  if (hasAnyLat || hasAnyLng) {
    if (!hasAnyLat || !hasAnyLng) {
      return res.status(400).json({ error: 'Both latitude and longitude are required when providing coordinates.' });
    }
    const geoRes = validateGeoCoordinatesInput({
      latitude: parseStrictCoordinateNumber(latitude, isMultipart),
      longitude: parseStrictCoordinateNumber(longitude, isMultipart),
      accuracy: parseStrictCoordinateNumber(locationAccuracyM ?? accuracy, isMultipart),
      source: locationSource,
      timestamp: locationCapturedAt,
    });
    if (!geoRes.valid) {
      return res.status(400).json({ error: (geoRes as { valid: false; error: string }).error });
    }
    validatedGeo = {
      latitude: geoRes.latitude,
      longitude: geoRes.longitude,
      accuracy: geoRes.accuracy,
      source: geoRes.source,
      timestamp: geoRes.timestamp,
    };
  }

  const data = db.getRaw();

  // Identical generic error so email/phone existence cannot be enumerated
  const emailExists = data.users.some((u) => u.email.toLowerCase() === cleanEmail);
  const phoneExists = data.users.some((u) => {
    const p = normalizeKenyanPhone(u.phone);
    return (p.normalized || u.phone.replace(/[\s\-()]/g, '')) === cleanPhone;
  });
  if (emailExists || phoneExists) {
    return res.status(400).json({
      error: 'An application or account with the supplied contact details cannot be processed. Please check your details or sign in.',
    });
  }

  // Validate and save optional supporting documents (magic bytes + 5MB + private dir)
  const docsResult = validateAndSaveApplicationDocuments(docCandidates);
  if (!docsResult.valid) {
    return res.status(400).json({ error: (docsResult as { valid: false; error: string }).error });
  }

  const smId = `sm_${Date.now()}`;
  const ownerId = `usr_owner_${Date.now()}`;
  const now = new Date().toISOString();
  const cleanCode = effectiveChainName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 6).toUpperCase() || 'CHAIN';
  const cleanCity = sanitizePlainText(city, 100);
  const cleanStreet = sanitizePlainText(streetAddress, 180);
  const cleanFirstBranch = sanitizePlainText(firstBranchName, 120);
  const cleanNotes = sanitizePlainText(notes, 400);

  const emailProviderConfigured = Boolean(
    process.env.EMAIL_PROVIDER?.trim() &&
      process.env.EMAIL_API_KEY?.trim() &&
      process.env.EMAIL_FROM?.trim()
  );
  const rawConfirmToken = crypto.randomBytes(24).toString('hex');
  const confirmTokenHash = crypto.createHash('sha256').update(rawConfirmToken).digest('hex');

  const newSupermarket: Supermarket = {
    id: smId,
    name: effectiveChainName,
    code: cleanCode,
    contactEmail: cleanEmail,
    contactPhone: cleanPhone,
    status: 'pending',
    city: cleanCity,
    streetAddress: cleanStreet || undefined,
    latitude: validatedGeo ? validatedGeo.latitude : null,
    longitude: validatedGeo ? validatedGeo.longitude : null,
    locationAccuracyM: validatedGeo ? validatedGeo.accuracy : null,
    locationSource: validatedGeo ? validatedGeo.source : null,
    locationCapturedAt: validatedGeo ? validatedGeo.timestamp : null,
    locationVerified: Boolean(validatedGeo),
    notes: cleanNotes,
    firstBranchName: cleanFirstBranch,
    initialProductCount: Number(initialProductCount) || 0,
    applicationDate: now,
    currency: 'KES',
    acceptedTermsAt: now,
    acceptedTermsVersion: LEGAL_DOCUMENTS_VERSION,
    acceptedPrivacyAt: now,
    acceptedPrivacyVersion: LEGAL_DOCUMENTS_VERSION,
    registeredBusinessName: cleanRegisteredBusinessName || undefined,
    businessType: validBusinessType,
    registrationNumber: validRegNumber,
    kraPin: validKraPin,
    permitNumber: validPermitNumber,
    yearStarted: validYearStarted,
    branchCount: validBranchCount,
    headOfficeAddress: cleanHeadOfficeAddress || undefined,
    ownerName: cleanOwnerName || undefined,
    applicantRole: validApplicantRole,
    nationalIdLast4: protectedId?.nationalIdLast4 ?? null,
    nationalIdMasked: protectedId?.nationalIdMasked ?? null,
    nationalIdHash: protectedId?.nationalIdHash ?? null,
    nationalIdEncrypted: protectedId?.nationalIdEncrypted ?? null,
    applicationDocuments: docsResult.storedDocs,
    emailVerified: false,
    emailConfirmationProviderConfigured: emailProviderConfigured,
    emailConfirmTokenHash: confirmTokenHash,
    emailConfirmTokenExpiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
    emailConfirmedAt: null,
    phoneVerificationStatus: 'not_verified',
    phoneVerifiedAt: null,
    declarationAcceptedAt: declOk ? now : null,
    verificationChecklist: createDefaultVerificationChecklist(),
    createdAt: now,
  };

  const newOwner: User = {
    id: ownerId,
    name: cleanOwnerName || `${effectiveChainName} Owner`,
    email: cleanEmail,
    phone: cleanPhone,
    role: 'owner',
    supermarketId: smId,
    status: 'active',
    failedAttempts: 0,
    lockedUntil: null,
    acceptedTermsAt: now,
    acceptedTermsVersion: LEGAL_DOCUMENTS_VERSION,
    acceptedPrivacyAt: now,
    acceptedPrivacyVersion: LEGAL_DOCUMENTS_VERSION,
    createdAt: now,
  };

  const { hash, salt } = hashPassword(password);
  data.supermarkets.push(newSupermarket);
  data.users.push(newOwner);
  data.passwords[ownerId] = { hash, salt };

  if (cleanFirstBranch) {
    const branchId = `br_${Date.now()}`;
    const branchAddress = [cleanStreet, cleanCity].filter(Boolean).join(', ') || 'Main Branch';
    const branch: Branch = {
      id: branchId,
      supermarketId: smId,
      name: cleanFirstBranch,
      code: `${cleanCode}-01`,
      address: branchAddress,
      streetAddress: cleanStreet || undefined,
      city: cleanCity || 'Nairobi',
      latitude: validatedGeo ? validatedGeo.latitude : null,
      longitude: validatedGeo ? validatedGeo.longitude : null,
      locationAccuracyM: validatedGeo ? validatedGeo.accuracy : null,
      locationSource: validatedGeo ? validatedGeo.source : null,
      locationCapturedAt: validatedGeo ? validatedGeo.timestamp : null,
      locationVerified: Boolean(validatedGeo),
      phone: cleanPhone,
      isActive: false,
    };
    data.branches.push(branch);
    newOwner.branchId = branchId;
  }

  logAudit(
    newOwner,
    'SUPERMARKET_APPLICATION_SUBMITTED',
    'supermarket',
    smId,
    `New supermarket application submitted for "${newSupermarket.name}" (${newSupermarket.contactEmail}). Status: pending approval.`
  );
  db.save();

  const confirmUrl = `${getAppBaseUrl(req)}/api/supermarket/confirm-email?token=${rawConfirmToken}`;
  const receivedNotice = buildSupermarketApplicationEmail({
    lang: emailLang,
    ownerName: newOwner.name,
    chainName: newSupermarket.name,
    confirmUrl,
  });
  await sendEmail({
    to: newSupermarket.contactEmail,
    ...receivedNotice,
  });

  res.json({
    success: true,
    message: 'Application submitted. The Smart Cart team will review your application. Once approved, you will be able to sign in.',
    supermarket: sanitizeSupermarketPublic(newSupermarket),
  });
});

// Single-use email confirmation link for store applicants (never echoes secret tokens)
app.get('/api/supermarket/confirm-email', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!token || !/^[a-f0-9]{32,128}$/i.test(token)) {
    return res.status(400).send('Invalid or expired confirmation link.');
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.emailConfirmTokenHash === tokenHash);
  if (!sm) {
    return res.status(400).send('Invalid or already-used confirmation link.');
  }
  if (sm.emailConfirmTokenExpiresAt && Date.parse(sm.emailConfirmTokenExpiresAt) < Date.now()) {
    sm.emailConfirmTokenHash = null;
    sm.emailConfirmTokenExpiresAt = null;
    db.save();
    return res.status(400).send('This confirmation link has expired. The Smart Cart admin can confirm manually.');
  }

  const nowIso = new Date().toISOString();
  sm.emailVerified = true;
  sm.emailConfirmedAt = nowIso;
  sm.emailConfirmTokenHash = null;
  sm.emailConfirmTokenExpiresAt = null;
  if (!sm.verificationChecklist) {
    sm.verificationChecklist = createDefaultVerificationChecklist();
  }
  sm.verificationChecklist.emailConfirmed = true;
  db.save();

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email Confirmed — Smart Cart</title></head><body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:32px;text-align:center;"><div style="max-width:460px;margin:40px auto;background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:28px;"><h1 style="color:#047857;font-size:22px;margin:0 0 12px;">Official Email Confirmed</h1><p style="font-size:14px;color:#475569;margin:0;">Your official store email address has been verified. The Smart Cart administrator will complete your chain review shortly.</p></div></body></html>`
  );
});

app.get('/api/supermarkets', (req, res) => {
  const user = getAuthUser(req);
  const data = db.getRaw();
  if (user?.role === 'admin') {
    return res.json(data.supermarkets.map((s) => sanitizeSupermarketAdminList(s, data)));
  }
  const activeList = data.supermarkets
    .filter((s) => s.status === 'active')
    .map((s) => sanitizeSupermarketPublic(s));
  res.json(activeList);
});

app.get('/api/branches', (req, res) => {
  const user = getAuthUser(req);
  const { supermarketId, lat, lng } = req.query;
  const data = db.getRaw();

  const activeSupermarkets = user?.role === 'admin'
    ? data.supermarkets
    : data.supermarkets.filter((s) => s.status === 'active');
  const activeSmIds = new Set(activeSupermarkets.map((s) => s.id));

  let branches = data.branches.filter((b) => b.isActive && activeSmIds.has(b.supermarketId));
  if (supermarketId) {
    branches = branches.filter((b) => b.supermarketId === supermarketId);
  }

  if (lat && lng) {
    const userLat = parseFloat(lat as string);
    const userLng = parseFloat(lng as string);
    if (!isNaN(userLat) && !isNaN(userLng)) {
      branches = branches.map((b) => ({
        ...b,
        distanceKm:
          typeof b.latitude === 'number' && typeof b.longitude === 'number'
            ? calculateDistanceKm(userLat, userLng, b.latitude, b.longitude)
            : undefined,
      }));
      branches.sort((a, b) => (a.distanceKm ?? 999999) - (b.distanceKm ?? 999999));
    }
  }

  res.json(branches);
});

// Supermarket-scoped branch store info endpoint (returns ONLY branches belonging to that same supermarket)
app.get('/api/shopper/supermarkets/:supermarketId/branches-info', (req, res) => {
  const user = getAuthUser(req);
  const { supermarketId } = req.params;
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === supermarketId);
  const canViewInactive =
    user?.role === 'admin' || (user?.role === 'owner' && user.supermarketId === supermarketId);
  if (!sm || (sm.status !== 'active' && !canViewInactive)) {
    return res.status(404).json({ error: 'Supermarket not found.' });
  }
  const branches = data.branches.filter(
    (b) => b.supermarketId === sm.id && (b.isActive || canViewInactive)
  );
  return res.json({
    supermarket: sanitizeSupermarketPublic(sm),
    branches,
  });
});

// Single branch info endpoint + sibling branches from the exact same supermarket only
app.get('/api/branches/:branchId/info', (req, res) => {
  const user = getAuthUser(req);
  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === req.params.branchId);
  if (!branch) {
    return res.status(404).json({ error: 'Branch not found.' });
  }
  const sm = data.supermarkets.find((s) => s.id === branch.supermarketId);
  const canViewInactive =
    user?.role === 'admin' ||
    ((user?.role === 'owner' || user?.role === 'staff') && user.supermarketId === branch.supermarketId);
  if (!sm || (sm.status !== 'active' && !canViewInactive)) {
    return res.status(404).json({ error: 'Store branch is unavailable.' });
  }
  if (!branch.isActive && !canViewInactive) {
    return res.status(404).json({ error: 'Branch not found.' });
  }
  const supermarketBranches = data.branches.filter(
    (b) => b.supermarketId === branch.supermarketId && (b.isActive || canViewInactive)
  );
  return res.json({
    supermarket: sanitizeSupermarketPublic(sm),
    branch,
    supermarketBranches,
  });
});

// ==========================================
// 3. SHOPPER CATALOGUE, AISLE/SHELF & LOOKUP
// ==========================================

app.get('/api/shopper/branch-products/:branchId', (req, res) => {
  const { branchId } = req.params;
  const user = getAuthUser(req);
  const data = db.getRaw();

  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch) return res.status(404).json({ error: 'Branch not found' });

  const supermarket = data.supermarkets.find((s) => s.id === branch.supermarketId);
  if (!supermarket || (supermarket.status !== 'active' && user?.role !== 'admin')) {
    return res.status(404).json({ error: 'Store branch is currently unavailable' });
  }
  const now = new Date().toISOString();

  const activePromos = data.promotions.filter(
    (p) =>
      p.isActive &&
      p.supermarketId === branch.supermarketId &&
      p.startDate <= now &&
      p.endDate >= now &&
      (!p.branchId || p.branchId === branchId)
  );

  const userFavourites = user ? data.favourites?.[user.id] || [] : [];

  const products = data.products
    .filter((p) => p.supermarketId === branch.supermarketId)
    .map((p) => {
      const bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === p.id);
      const branchPrice = bp?.priceOverride ?? null;
      const effectivePrice = branchPrice ?? p.basePrice;
      const stock = bp?.stock ?? 50;
      const threshold = bp?.lowStockThresholdOverride ?? p.lowStockThreshold ?? 10;
      const isLowStock = stock <= threshold;
      const promo = activePromos.find((pr) => pr.productBarcodes.includes(p.barcode)) || null;

      const effectiveAisle = (bp?.aisleOverride || p.aisle || '').trim();
      const effectiveShelf = (bp?.shelfOverride || p.shelf || '').trim();
      const aisleShelfDisplay = [effectiveAisle, effectiveShelf].filter(Boolean).join(', ');

      return {
        ...p,
        aisle: effectiveAisle,
        shelf: effectiveShelf,
        aisleShelf: aisleShelfDisplay,
        branchPrice: effectivePrice,
        effectivePrice,
        stock,
        isLowStock,
        activePromotion: promo,
        isFavourite: userFavourites.includes(p.barcode),
      };
    });

  const latestProductUpdatedAt = products.reduce((latest, p) => {
    const ts = p.updatedAt || p.createdAt || '';
    return ts > latest ? ts : latest;
  }, '');
  const versionDigest = crypto
    .createHash('sha256')
    .update(
      JSON.stringify(
        products.map((p) => [p.id, p.barcode, p.effectivePrice, p.stock, p.updatedAt || '', p.activePromotion?.id || ''])
      )
    )
    .digest('hex')
    .slice(0, 16);
  const catalogVersion = `${branch.id}:${versionDigest}`;
  const catalogUpdatedAt = latestProductUpdatedAt || new Date().toISOString();

  res.setHeader('ETag', `"${catalogVersion}"`);
  res.json({
    supermarket: supermarket ? sanitizeSupermarketPublic(supermarket) : null,
    branch,
    products,
    catalogVersion,
    catalogUpdatedAt,
  });
});

app.post('/api/shopper/scan-lookup', (req, res) => {
  const { branchId, barcode, inputMethod } = req.body;
  if (!branchId || !barcode) {
    return res.status(400).json({ error: 'branchId and barcode are required' });
  }

  const cleanBarcode = String(barcode).trim();
  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === branchId);
  const isManualEntry = inputMethod === 'manual';

  if (branch) {
    db.recordPilotEvent({
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      eventType: isManualEntry ? 'manual_entry' : 'scan_attempt',
    });
  }

  const valResult = validateBarcode(cleanBarcode);
  if (!valResult.isValid) {
    if (branch) {
      recordScanEvent(data, {
        createdAt: new Date().toISOString(),
        branchId: branch.id,
        supermarketId: branch.supermarketId,
        success: false,
      });
      db.save();
    }
    return res.status(400).json({
      error: valResult.error || 'Invalid barcode check digit or format',
      format: valResult.format,
    });
  }

  const caller = getAuthUser(req);
  if (!branch) return res.status(404).json({ error: 'Branch not found' });

  const supermarket = data.supermarkets.find((s) => s.id === branch.supermarketId);
  if (!supermarket || (supermarket.status !== 'active' && caller?.role !== 'admin')) {
    return res.status(404).json({ error: 'Store branch is currently unavailable' });
  }

  const product = data.products.find(
    (p) => p.supermarketId === branch.supermarketId && p.barcode === cleanBarcode
  );

  if (!product) {
    const nowIso = new Date().toISOString();
    recordScanEvent(data, {
      createdAt: nowIso,
      branchId: branch.id,
      supermarketId: branch.supermarketId,
      success: false,
    });
    db.recordScanMiss(branch.supermarketId, cleanBarcode, nowIso);
    db.recordPilotEvent({
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      eventType: 'scan_miss',
      createdAt: nowIso,
    });
    recordProductIssue(data, {
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      branchName: branch.name,
      issueType: 'unmatched_scan',
      barcode: cleanBarcode,
      detail: `Barcode ${cleanBarcode} scanned at ${branch.name} was not found in catalogue`,
    });
    db.save();
    return res.status(404).json({
      error: `Product with barcode ${cleanBarcode} was not found in this store (${branch.name}).`,
      barcode: cleanBarcode,
    });
  }

  const bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === product.id);
  const effectivePrice = bp?.priceOverride ?? product.basePrice;
  const stock = bp?.stock ?? 50;

  const now = new Date().toISOString();
  const promo = data.promotions.find(
    (p) =>
      p.isActive &&
      p.supermarketId === branch.supermarketId &&
      p.startDate <= now &&
      p.endDate >= now &&
      (!p.branchId || p.branchId === branchId) &&
      p.productBarcodes.includes(product.barcode)
  );

  recordScanEvent(data, {
    createdAt: now,
    branchId: branch.id,
    supermarketId: branch.supermarketId,
    success: true,
  });
  db.recordPilotEvent({
    supermarketId: branch.supermarketId,
    branchId: branch.id,
    eventType: 'scan_success',
    createdAt: now,
  });
  db.save();

  res.json({
    product: {
      ...product,
      aisle: bp?.aisleOverride || product.aisle || 'Aisle 1',
      shelf: bp?.shelfOverride || product.shelf || 'Shelf A',
      aisleShelf: `${bp?.aisleOverride || product.aisle || 'Aisle 1'}, ${bp?.shelfOverride || product.shelf || 'Shelf A'}`,
    },
    effectivePrice,
    stock,
    isLowStock: stock <= (bp?.lowStockThresholdOverride ?? product.lowStockThreshold ?? 10),
    activePromotion: promo || null,
  });
});

// Signed-in shopper-only Price Check & Same-Supermarket Branch Compare endpoint
// Strictly rate-limited, never exposes stock/cost data, and never shows other supermarkets' branches
const handleShopperPriceCheck = (req: Request, res: Response) => {
  const body = req.method === 'GET' ? req.query : req.body;
  const branchId = typeof body?.branchId === 'string' ? body.branchId.trim() : '';
  const barcode = typeof body?.barcode === 'string' ? body.barcode.trim() : '';

  if (!branchId || !barcode) {
    return res.status(400).json({ error: 'branchId and barcode are required' });
  }

  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === branchId && b.isActive);

  const valResult = validateBarcode(barcode);
  if (!valResult.isValid) {
    if (branch) {
      recordScanEvent(data, {
        createdAt: new Date().toISOString(),
        branchId: branch.id,
        supermarketId: branch.supermarketId,
        success: false,
      });
      db.save();
    }
    return res.status(400).json({
      error: valResult.error || 'Invalid barcode check digit or format',
      format: valResult.format,
    });
  }

  if (!branch) {
    return res.status(404).json({ error: 'Active store branch not found' });
  }

  const supermarket = data.supermarkets.find((s) => s.id === branch.supermarketId);
  if (!supermarket || supermarket.status !== 'active') {
    return res.status(404).json({ error: 'Store branch is currently unavailable' });
  }

  const product = data.products.find(
    (p) => p.supermarketId === branch.supermarketId && p.barcode === barcode
  );

  if (!product) {
    const nowIso = new Date().toISOString();
    recordScanEvent(data, {
      createdAt: nowIso,
      branchId: branch.id,
      supermarketId: branch.supermarketId,
      success: false,
    });
    db.recordScanMiss(branch.supermarketId, barcode, nowIso);
    db.recordPilotEvent({
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      eventType: 'scan_miss',
      createdAt: nowIso,
    });
    recordProductIssue(data, {
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      branchName: branch.name,
      issueType: 'unmatched_scan',
      barcode,
      detail: `Price-check barcode ${barcode} at ${branch.name} was not found in catalogue`,
    });
    db.save();
    return res.status(404).json({
      error: `Product with barcode ${barcode} was not found in this store (${branch.name}).`,
      barcode,
    });
  }

  const bp = data.branchProducts.find((b) => b.branchId === branch.id && b.productId === product.id);
  const branchPrice = bp?.priceOverride ?? product.basePrice;
  const now = new Date().toISOString();

  const findActivePromoForBranch = (targetBranchId: string): Promotion | null =>
    data.promotions.find(
      (p) =>
        p.isActive &&
        p.supermarketId === branch.supermarketId &&
        p.startDate <= now &&
        p.endDate >= now &&
        (!p.branchId || p.branchId === targetBranchId) &&
        p.productBarcodes.includes(product.barcode)
    ) || null;

  const activePromotion = findActivePromoForBranch(branch.id);
  const finalPrice = computeSingleUnitPromoFinalPrice(branchPrice, activePromotion);

  const effectiveAisle = (bp?.aisleOverride || product.aisle || '').trim();
  const effectiveShelf = (bp?.shelfOverride || product.shelf || '').trim();
  const safeProduct: PriceCheckProductInfo = {
    id: product.id,
    supermarketId: product.supermarketId,
    barcode: product.barcode,
    barcodeFormat: product.barcodeFormat,
    name: product.name,
    nameSwahili: product.nameSwahili,
    category: product.category,
    basePrice: product.basePrice,
    unit: product.unit,
    aisle: effectiveAisle,
    shelf: effectiveShelf,
    aisleShelf: [effectiveAisle, effectiveShelf].filter(Boolean).join(', '),
    imageUrl: product.imageUrl,
  };

  // Compare ONLY active branches within the SAME supermarket chain — never other supermarkets, never stock/cost
  const sameChainBranches = data.branches.filter(
    (b) => b.supermarketId === branch.supermarketId && b.isActive
  );

  const compareBranches: PriceCheckBranchCompareItem[] = sameChainBranches
    .map((b) => {
      const otherBp = data.branchProducts.find(
        (entry) => entry.branchId === b.id && entry.productId === product.id
      );
      const bPrice = otherBp?.priceOverride ?? product.basePrice;
      const bPromo = findActivePromoForBranch(b.id);
      const bFinal = computeSingleUnitPromoFinalPrice(bPrice, bPromo);
      return {
        branchId: b.id,
        branchName: b.name,
        city: b.city,
        branchPrice: bPrice,
        finalPrice: bFinal,
        activePromotion: bPromo,
        isCurrentBranch: b.id === branch.id,
      };
    })
    .sort((a, b) => {
      if (a.isCurrentBranch !== b.isCurrentBranch) return a.isCurrentBranch ? -1 : 1;
      if (a.finalPrice !== b.finalPrice) return a.finalPrice - b.finalPrice;
      return a.branchName.localeCompare(b.branchName);
    });

  recordScanEvent(data, {
    createdAt: now,
    branchId: branch.id,
    supermarketId: branch.supermarketId,
    success: true,
  });
  db.save();

  const responsePayload: PriceCheckResponse = {
    product: safeProduct,
    branchPrice,
    effectivePrice: branchPrice,
    finalPrice,
    activePromotion,
    compareBranches,
  };

  return res.json(responsePayload);
};

app.post(
  '/api/shopper/price-check',
  priceCheckRateLimiter,
  requireAuth,
  requireRole(['shopper']),
  handleShopperPriceCheck
);

app.get(
  '/api/shopper/price-check',
  priceCheckRateLimiter,
  requireAuth,
  requireRole(['shopper']),
  handleShopperPriceCheck
);

// Signed-in shopper-only Product Search by Name/Brand (branch-scoped, max 20, rate limited, zero stock/cost)
app.get(
  '/api/shopper/search',
  shopperSearchRateLimiter,
  requireAuth,
  requireRole(['shopper']),
  (req, res) => {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : '';
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    if (!branchId) {
      return res.status(400).json({ error: 'branchId is required' });
    }
    if (rawQuery.length > 80) {
      return res.status(400).json({ error: 'Search query must be 80 characters or fewer.' });
    }

    const data = db.getRaw();
    const branch = data.branches.find((b) => b.id === branchId && b.isActive);
    if (!branch) {
      return res.status(404).json({ error: 'Active store branch not found' });
    }
    const supermarket = data.supermarkets.find((s) => s.id === branch.supermarketId);
    if (!supermarket || supermarket.status !== 'active') {
      return res.status(404).json({ error: 'Store branch is currently unavailable' });
    }

    const now = new Date().toISOString();
    const qLower = rawQuery.toLowerCase();
    const activePromos = data.promotions.filter(
      (p) =>
        p.isActive &&
        p.supermarketId === branch.supermarketId &&
        p.startDate <= now &&
        p.endDate >= now &&
        (!p.branchId || p.branchId === branch.id)
    );

    const matched: ShopperSearchProduct[] = [];
    for (const p of data.products) {
      if (p.supermarketId !== branch.supermarketId) continue;
      if (qLower) {
        const haystacks = [p.name, p.nameSwahili || '', p.brand || '', p.category || '', p.barcode];
        const isHit = haystacks.some((val) => val.toLowerCase().includes(qLower));
        if (!isHit) continue;
      }

      const bp = data.branchProducts.find((b) => b.branchId === branch.id && b.productId === p.id);
      const effectivePrice = bp?.priceOverride ?? p.basePrice;
      const activePromotion = activePromos.find((pr) => pr.productBarcodes.includes(p.barcode)) || null;
      const finalPrice = computeSingleUnitPromoFinalPrice(effectivePrice, activePromotion);
      const aisle = (bp?.aisleOverride || p.aisle || '').trim();
      const shelf = (bp?.shelfOverride || p.shelf || '').trim();

      matched.push({
        id: p.id,
        supermarketId: p.supermarketId,
        barcode: p.barcode,
        barcodeFormat: p.barcodeFormat,
        name: p.name,
        nameSwahili: p.nameSwahili,
        brand: p.brand,
        category: p.category,
        aisle,
        shelf,
        aisleShelf: [aisle, shelf].filter(Boolean).join(', '),
        unit: p.unit || 'item',
        effectivePrice,
        finalPrice,
        activePromotion,
        imageUrl: p.imageUrl,
      });

      if (matched.length >= 20) break;
    }

    res.json({
      branchId: branch.id,
      branchName: branch.name,
      query: rawQuery,
      products: matched,
    });
  }
);

// ==========================================
// 4. LIVE CART OPERATIONS & OFFLINE SYNC
// ==========================================

const buildServerCartSummary = (
  data: ReturnType<typeof db.getRaw>,
  cart: Cart,
  callerUser: User | null
) => {
  const sm = data.supermarkets.find((s) => s.id === cart.supermarketId);
  const br = data.branches.find((b) => b.id === cart.branchId);
  const itemCount = cart.items.reduce((sum, it) => sum + (it.quantity || 1), 0);

  let loyaltyEarnedOnCart: number | null = null;
  let loyaltyBalance: number | null = null;

  if (
    callerUser &&
    callerUser.role === 'shopper' &&
    callerUser.status === 'active' &&
    cart.shopperId === callerUser.id
  ) {
    ensureLoyaltyContainers(data);
    loyaltyEarnedOnCart =
      typeof cart.loyaltyPointsEarned === 'number' && cart.loyaltyPointsEarned > 0
        ? cart.loyaltyPointsEarned
        : null;
    loyaltyBalance = getLedgerBalance(data, callerUser.id);
  }

  const isSharedCart = Boolean(
    (Array.isArray(cart.sharedMembers) && cart.sharedMembers.length > 1) ||
      hasActiveSharedInvite(cart) ||
      cart.sharedEndedAt
  );
  let memberItemBreakdown: Array<{ userId: string; name: string; itemCount: number }> | undefined;
  if (isSharedCart) {
    const memberMap = new Map<string, { userId: string; name: string; itemCount: number }>();
    for (const it of cart.items) {
      const uid = it.addedByUserId || cart.shopperId;
      const fallbackMember = (cart.sharedMembers || []).find((m) => m.userId === uid);
      const displayName = getFirstNameOrNickname(
        it.addedByName || fallbackMember?.displayName || (uid === cart.shopperId ? cart.shopperName : 'Shopper')
      );
      const existing = memberMap.get(uid);
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (existing) {
        existing.itemCount += qty;
      } else {
        memberMap.set(uid, { userId: uid, name: displayName, itemCount: qty });
      }
    }
    memberItemBreakdown = Array.from(memberMap.values());
  }

  return {
    cartId: cart.id,
    shortCode: cart.shortCode,
    status: cart.status,
    itemCount,
    lineItemCount: cart.items.length,
    subtotal: cart.subtotal,
    promoDiscountTotal: cart.promoDiscountTotal ?? cart.totalDiscount,
    totalDiscount: cart.totalDiscount,
    finalTotal: cart.finalTotal,
    appliedCouponCode: cart.appliedCouponCode || null,
    couponDiscountKes: cart.couponDiscountKes || 0,
    couponBonusPoints: cart.couponBonusPoints || 0,
    branchId: cart.branchId,
    branchName: br?.name || '',
    supermarketName: sm?.name || '',
    loyaltyEarnedOnCart,
    loyaltyBalance,
    loyaltyHoldStatus:
      (cart.status === 'verified' || cart.status === 'completed') && cart.loyaltyHoldStatus === 'held'
        ? 'held'
        : 'none',
    items: cart.items.map((it) => ({
      id: it.id,
      name: it.name,
      quantity: it.quantity,
      lockedPrice: it.lockedPrice,
      effectiveTotal: it.effectiveTotal,
    })),
    finishedAt: cart.finishedAt || cart.updatedAt,
    isSharedCart,
    memberItemBreakdown,
  };
};

// Register shopper's verified active store branch on server (prevents branch spoofing)
app.post('/api/shopper/select-branch', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const branchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() : '';
  if (!branchId) {
    return res.status(400).json({ error: 'branchId is required' });
  }
  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === branchId && b.isActive);
  if (!branch) {
    return res.status(404).json({ error: 'Active branch not found' });
  }
  const supermarket = data.supermarkets.find((s) => s.id === branch.supermarketId);
  if (!supermarket || supermarket.status !== 'active') {
    return res.status(404).json({ error: 'Store branch is currently unavailable' });
  }
  setServerSelectedBranch(data, callerId, branch.id);
  db.save();
  return res.json({ success: true, branchId: branch.id, supermarketId: branch.supermarketId });
});

// Missing-Barcode Report: shopper reports missing item at their server-verified active branch
app.post(
  '/api/shopper/missing-barcode-report',
  missingBarcodeReportIpLimiter,
  missingBarcodeReportUserLimiter,
  (req, res) => {
    const user = getAuthUser(req);
    const callerId = getShopperOrGuestId(req, user);
    const rawBarcode = typeof req.body?.barcode === 'string' ? req.body.barcode.trim() : '';
    const requestedBranchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() : '';
    const rawNote = req.body?.note !== undefined && req.body?.note !== null ? String(req.body.note) : '';

    if (rawNote.trim().length > 200) {
      return res.status(400).json({ error: 'Note cannot exceed 200 characters.' });
    }

    const valResult = validateBarcode(rawBarcode);
    if (!valResult.isValid) {
      return res.status(400).json({
        error: valResult.error || 'Please scan or enter a valid EAN-13, EAN-8, UPC-A, UPC-E, or Code 128 barcode.',
      });
    }

    const data = db.getRaw();
    const activeCart = data.carts.find(
      (c) =>
        c.status === 'active' &&
        (c.shopperId === callerId || (user && isJoinedSharedMember(c, user)))
    );
    const recordedSelectedBranchId = data.shopperSelectedBranches?.[callerId] || '';
    const trustedBranchId = activeCart?.branchId || recordedSelectedBranchId;

    if (!trustedBranchId) {
      return res.status(400).json({ error: 'Please select an active supermarket branch first.' });
    }
    if (requestedBranchId && requestedBranchId !== trustedBranchId) {
      return res.status(403).json({
        error: 'Branch mismatch: reports can only be submitted for your active selected branch.',
      });
    }

    const branch = data.branches.find((b) => b.id === trustedBranchId && b.isActive);
    if (!branch) {
      return res.status(404).json({ error: 'Active store branch not found' });
    }
    const supermarket = data.supermarkets.find((s) => s.id === branch.supermarketId);
    if (!supermarket || supermarket.status !== 'active') {
      return res.status(404).json({ error: 'Store branch is currently unavailable' });
    }

    const cleanNote = stripHtmlTags(rawNote).slice(0, 200);
    const issue = recordProductIssue(data, {
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      branchName: branch.name,
      issueType: 'missing_barcode_report',
      barcode: rawBarcode,
      detail: cleanNote
        ? `Shopper reported missing item (${rawBarcode}) at ${branch.name}: ${cleanNote}`
        : `Shopper reported missing item (${rawBarcode}) at ${branch.name}`,
      note: cleanNote,
    });
    db.save();

    return res.status(201).json({
      success: true,
      reportId: issue.id,
      barcode: issue.barcode,
      branchId: branch.id,
      branchName: branch.name,
      occurrenceCount: issue.occurrenceCount,
      lastSeenAt: issue.lastSeenAt,
    });
  }
);

// Public coupons for a specific branch (strictly that supermarket & branch, excludes hiddenCodeOnly)
app.get('/api/shopper/coupons', (req, res) => {
  const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : '';
  if (!branchId) {
    return res.status(400).json({ error: 'branchId is required' });
  }
  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === branchId && b.isActive);
  if (!branch) {
    return res.status(404).json({ error: 'Branch not found' });
  }
  const supermarket = data.supermarkets.find((s) => s.id === branch.supermarketId);
  if (!supermarket || supermarket.status !== 'active') {
    return res.status(404).json({ error: 'Store branch is currently unavailable' });
  }

  const nowMs = Date.now();
  const list: PublicBranchCoupon[] = (data.coupons || [])
    .filter((c) => {
      if (c.supermarketId !== branch.supermarketId) return false;
      if (c.status !== 'active') return false;
      if (c.hiddenCodeOnly) return false;
      const startMs = new Date(c.startDate).getTime();
      const endMs = new Date(c.endDate).getTime();
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || nowMs < startMs || nowMs > endMs) return false;
      if (Array.isArray(c.branchIds) && c.branchIds.length > 0 && !c.branchIds.includes(branch.id)) return false;
      if (c.maxTotalUses !== null && c.usedCount >= c.maxTotalUses) return false;
      return true;
    })
    .map((c) => ({
      id: c.id,
      code: c.code,
      titleEn: c.titleEn,
      titleSw: c.titleSw,
      type: c.type,
      value: c.value,
      targetBarcode: c.targetBarcode || null,
      minCartTotalKes: c.minCartTotalKes || 0,
      endDate: c.endDate,
    }));

  return res.json(list);
});

// Apply a coupon code to the shopper's active cart (rate-limited; returns identical generic error on all failures)
app.post('/api/shopper/cart/coupon', couponApplyIpLimiter, couponApplyUserLimiter, (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { cartId, branchId, code } = req.body || {};
  const data = db.getRaw();

  let cart: Cart | undefined;
  if (cartId && typeof cartId === 'string') {
    cart = data.carts.find((c) => c.id === cartId);
  } else if (branchId && typeof branchId === 'string') {
    cart =
      data.carts.find(
        (c) => c.status === 'active' && c.branchId === branchId && user && isJoinedSharedMember(c, user)
      ) ||
      data.carts.find(
        (c) => c.status === 'active' && c.branchId === branchId && c.shopperId === callerId
      );
  }

  if (!cart) {
    return res.status(400).json({ error: GENERIC_COUPON_ERROR });
  }
  if (!canAccessCart(user, cart, callerId)) {
    return res.status(403).json({ error: "Forbidden: You cannot modify another shopper's cart." });
  }
  if (cart.status !== 'active') {
    return res.status(400).json({ error: GENERIC_COUPON_ERROR });
  }

  const evalRes = evaluateCouponForCart(data.coupons || [], cart, String(code || ''), cart.shopperId);
  if (!evalRes.valid) {
    return res.status(400).json({ error: GENERIC_COUPON_ERROR });
  }

  cart.appliedCouponCode = evalRes.coupon.code;
  recalculateCart(cart, cart.branchId, data.promotions, data.coupons || []);
  db.save();

  return res.json(serializeCartForCaller(cart, user, callerId));
});

// Remove applied coupon from active cart
app.delete('/api/shopper/cart/coupon', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const cartId =
    (typeof req.body?.cartId === 'string' && req.body.cartId) ||
    (typeof req.query.cartId === 'string' && req.query.cartId) ||
    '';

  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });
  if (!canAccessCart(user, cart, callerId)) {
    return res.status(403).json({ error: "Forbidden: You cannot modify another shopper's cart." });
  }
  if (cart.status !== 'active') {
    return res.status(400).json({ error: 'This cart is closed and cannot be modified.' });
  }

  cart.appliedCouponCode = null;
  cart.couponId = null;
  cart.couponTitleEn = null;
  cart.couponTitleSw = null;
  cart.couponType = null;
  recalculateCart(cart, cart.branchId, data.promotions, data.coupons || []);
  db.save();

  return res.json(serializeCartForCaller(cart, user, callerId));
});

// Shared Family Cart: Owner creates/gets an expiring 2-hour invite code (signed-in shoppers only)
app.post('/api/shopper/cart/:cartId/share', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === req.params.cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (cart.shopperId !== user.id) {
    return res.status(403).json({ error: 'Only the cart owner can invite others to this cart.' });
  }
  if (cart.status !== 'active') {
    return res.status(400).json({ error: 'Only an active open cart can be shared.' });
  }

  const nowIso = new Date().toISOString();
  if (!Array.isArray(cart.sharedMembers) || cart.sharedMembers.length === 0) {
    cart.sharedMembers = [
      {
        userId: user.id,
        displayName: getFirstNameOrNickname(user.name),
        role: 'owner',
        joinedAt: cart.createdAt || nowIso,
      },
    ];
  }

  if (!hasActiveSharedInvite(cart)) {
    cart.sharedInviteCode = generateSharedInviteCode(data.carts);
    cart.sharedInviteExpiresAt = new Date(Date.now() + SHARED_CART_INVITE_TTL_MS).toISOString();
    cart.sharedInviteRevokedAt = null;
    cart.sharedEndedAt = null;
  }

  cart.updatedAt = nowIso;
  db.save();

  return res.json({
    inviteCode: cart.sharedInviteCode,
    expiresAt: cart.sharedInviteExpiresAt,
    maxMembers: MAX_SHARED_CART_MEMBERS,
    cart: serializeCartForCaller(cart, user, user.id),
  });
});

// Shared Family Cart: Owner revokes invite and optionally ends sharing
app.delete('/api/shopper/cart/:cartId/share', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === req.params.cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (cart.shopperId !== user.id) {
    return res.status(403).json({ error: 'Only the cart owner can manage sharing for this cart.' });
  }

  const nowIso = new Date().toISOString();
  const endSharing = req.body?.endSharing === true || req.query?.endSharing === 'true';
  cart.sharedInviteCode = null;
  cart.sharedInviteExpiresAt = null;
  cart.sharedInviteRevokedAt = nowIso;

  if (endSharing) {
    cart.sharedMembers = (cart.sharedMembers || []).filter((m) => m.role === 'owner');
    cart.sharedEndedAt = nowIso;
    if (!Array.isArray(cart.sharedNotices)) cart.sharedNotices = [];
    cart.sharedNotices.unshift({
      id: `scn_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      type: 'ended',
      displayName: getFirstNameOrNickname(user.name),
      createdAt: nowIso,
    });
    cart.sharedNotices = cart.sharedNotices.slice(0, 15);
  }

  cart.updatedAt = nowIso;
  db.save();

  return res.json({ success: true, cart: serializeCartForCaller(cart, user, user.id) });
});

// Shared Family Cart: Signed-in shopper joins an active cart using invite code
app.post(
  '/api/shopper/cart/join',
  sharedCartJoinIpLimiter,
  sharedCartJoinUserLimiter,
  requireAuth,
  requireRole(['shopper']),
  (req, res) => {
    const user = (req as any).user as User;
    const rawCode = typeof req.body?.inviteCode === 'string' ? req.body.inviteCode.trim().toUpperCase() : '';
    if (!rawCode) {
      return res.status(400).json({ error: 'Please enter a valid shared cart invite code.' });
    }

    const data = db.getRaw();
    const cart = data.carts.find(
      (c) => c.sharedInviteCode && c.sharedInviteCode.toUpperCase() === rawCode
    );
    if (!cart || cart.sharedInviteRevokedAt || !cart.sharedInviteExpiresAt) {
      return res.status(400).json({ error: 'Invalid or expired shared cart invite code.' });
    }
    if (cart.status !== 'active') {
      return res.status(400).json({ error: 'This shared cart is already closed and cannot be joined.' });
    }
    if (new Date(cart.sharedInviteExpiresAt).getTime() <= Date.now()) {
      return res.status(400).json({ error: 'This shared cart invite has expired.' });
    }

    const branch = data.branches.find((b) => b.id === cart.branchId && b.isActive);
    const supermarket = branch ? data.supermarkets.find((s) => s.id === branch.supermarketId) : undefined;
    if (!branch || !supermarket || supermarket.status !== 'active') {
      return res.status(404).json({ error: 'This store branch is currently unavailable.' });
    }

    const nowIso = new Date().toISOString();
    if (!Array.isArray(cart.sharedMembers) || cart.sharedMembers.length === 0) {
      cart.sharedMembers = [
        {
          userId: cart.shopperId,
          displayName: getFirstNameOrNickname(cart.shopperName),
          role: 'owner',
          joinedAt: cart.createdAt || nowIso,
        },
      ];
    }

    const alreadyMember = cart.sharedMembers.some((m) => m.userId === user.id);
    if (!alreadyMember) {
      if (cart.sharedMembers.length >= MAX_SHARED_CART_MEMBERS) {
        return res.status(400).json({
          error: 'This shared cart is full (maximum 5 shoppers per cart).',
        });
      }
      const memberDisplayName = getFirstNameOrNickname(user.name);
      cart.sharedMembers.push({
        userId: user.id,
        displayName: memberDisplayName,
        role: 'member',
        joinedAt: nowIso,
      });
      if (!Array.isArray(cart.sharedNotices)) cart.sharedNotices = [];
      cart.sharedNotices.unshift({
        id: `scn_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        type: 'joined',
        displayName: memberDisplayName,
        createdAt: nowIso,
      });
      cart.sharedNotices = cart.sharedNotices.slice(0, 15);
      cart.updatedAt = nowIso;
    }

    setServerSelectedBranch(data, user.id, branch.id);
    db.save();

    return res.json({
      success: true,
      cart: serializeCartForCaller(cart, user, user.id),
      branch,
    });
  }
);

// Shared Family Cart: Joined member leaves the shared cart
app.post('/api/shopper/cart/:cartId/leave', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === req.params.cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (cart.shopperId === user.id) {
    return res.status(400).json({ error: 'As the cart owner, use End sharing instead of Leave.' });
  }
  if (!isJoinedSharedMember(cart, user)) {
    return res.status(403).json({ error: 'You are not a member of this shared cart.' });
  }

  const nowIso = new Date().toISOString();
  const displayName = getFirstNameOrNickname(user.name);
  cart.sharedMembers = (cart.sharedMembers || []).filter((m) => m.userId !== user.id);
  if (!Array.isArray(cart.sharedNotices)) cart.sharedNotices = [];
  cart.sharedNotices.unshift({
    id: `scn_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    type: 'left',
    displayName,
    createdAt: nowIso,
  });
  cart.sharedNotices = cart.sharedNotices.slice(0, 15);
  cart.updatedAt = nowIso;
  db.save();

  return res.json({ success: true });
});

app.get('/api/shopper/cart', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { branchId, cartId } = req.query;
  const data = db.getRaw();

  if (cartId && typeof cartId === 'string') {
    const specificCart = data.carts.find((c) => c.id === cartId);
    if (!specificCart) {
      return res.status(404).json({ error: 'Cart not found' });
    }
    if (!canAccessCart(user, specificCart, callerId)) {
      return res.status(403).json({ error: "Forbidden: You cannot view another shopper's cart." });
    }
    setServerSelectedBranch(data, callerId, specificCart.branchId);
    return res.json(serializeCartForCaller(specificCart, user, callerId));
  }

  const targetBranchId = typeof branchId === 'string' && branchId.trim() ? branchId.trim() : '';

  // Prioritize active joined shared cart if shopper is currently in one for this branch
  let cart = data.carts.find(
    (c) =>
      c.status === 'active' &&
      user &&
      isJoinedSharedMember(c, user) &&
      (!targetBranchId || c.branchId === targetBranchId)
  );

  if (!cart) {
    cart = data.carts.find(
      (c) =>
        c.shopperId === callerId &&
        c.status === 'active' &&
        (!targetBranchId || c.branchId === targetBranchId)
    );
  }

  if (!cart && targetBranchId) {
    const branch = data.branches.find((b) => b.id === targetBranchId);
    if (branch) {
      const defaultCap =
        user?.role === 'shopper' && typeof user.defaultBudgetKes === 'number' && user.defaultBudgetKes > 0
          ? user.defaultBudgetKes
          : null;
      cart = {
        id: `cart_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        shortCode: generateShortCode(branch.id),
        shopperId: callerId,
        shopperName: user?.name || 'Guest Shopper',
        shopperPhone: user?.phone || '',
        supermarketId: branch.supermarketId,
        branchId: branch.id,
        status: 'active',
        items: [],
        subtotal: 0,
        promoDiscountTotal: 0,
        totalDiscount: 0,
        finalTotal: 0,
        budgetLimit: defaultCap,
        budgetSummary: computeBudgetSummary(0, defaultCap),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      data.carts.push(cart);
      setServerSelectedBranch(data, callerId, branch.id);
      db.save();
    }
  } else if (cart) {
    setServerSelectedBranch(data, callerId, cart.branchId);
    db.save();
  }

  if (cart && !cart.budgetSummary) {
    cart.budgetSummary = computeBudgetSummary(cart.finalTotal, cart.budgetLimit);
  }

  res.json(cart ? serializeCartForCaller(cart, user, callerId) : null);
});

// Start a fresh active empty cart (used after finishing a cart on the Goodbye screen)
app.post('/api/shopper/cart/new', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { branchId } = req.body || {};
  if (!branchId || typeof branchId !== 'string') {
    return res.status(400).json({ error: 'branchId is required' });
  }

  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch) return res.status(404).json({ error: 'Branch not found' });

  setServerSelectedBranch(data, callerId, branch.id);

  const defaultCap =
    user?.role === 'shopper' && typeof user.defaultBudgetKes === 'number' && user.defaultBudgetKes > 0
      ? user.defaultBudgetKes
      : null;

  const existingEmpty = data.carts.find(
    (c) =>
      c.shopperId === callerId &&
      c.branchId === branch.id &&
      c.status === 'active' &&
      c.items.length === 0
  );
  if (existingEmpty) {
    if ((existingEmpty.budgetLimit === null || existingEmpty.budgetLimit === undefined) && defaultCap !== null) {
      existingEmpty.budgetLimit = defaultCap;
      existingEmpty.budgetSummary = computeBudgetSummary(existingEmpty.finalTotal, defaultCap);
    } else if (!existingEmpty.budgetSummary) {
      existingEmpty.budgetSummary = computeBudgetSummary(existingEmpty.finalTotal, existingEmpty.budgetLimit);
    }
    db.save();
    return res.json(serializeCartForCaller(existingEmpty, user, callerId));
  }

  const newCart: Cart = {
    id: `cart_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    shortCode: generateShortCode(branch.id),
    shopperId: callerId,
    shopperName: user?.name || 'Guest Shopper',
    shopperPhone: user?.phone || '',
    supermarketId: branch.supermarketId,
    branchId: branch.id,
    status: 'active',
    items: [],
    subtotal: 0,
    promoDiscountTotal: 0,
    totalDiscount: 0,
    finalTotal: 0,
    budgetLimit: defaultCap,
    budgetSummary: computeBudgetSummary(0, defaultCap),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  data.carts.push(newCart);
  db.save();

  res.json(serializeCartForCaller(newCart, user, callerId));
});

// Server-authoritative summary for an owned/shared cart (active, locked, verified, or completed)
app.get('/api/shopper/cart/summary', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { cartId, branchId } = req.query;
  const data = db.getRaw();

  let cart: Cart | undefined;
  if (cartId && typeof cartId === 'string') {
    cart = data.carts.find((c) => c.id === cartId);
    if (!cart) return res.status(404).json({ error: 'Cart not found' });
    if (!canAccessCart(user, cart, callerId)) {
      return res.status(403).json({ error: "Forbidden: You cannot view another shopper's cart." });
    }
  } else {
    cart = data.carts
      .filter(
        (c) =>
          (c.shopperId === callerId || (user && isJoinedSharedMember(c, user))) &&
          c.items.length > 0 &&
          (!branchId || c.branchId === branchId)
      )
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];
    if (!cart) return res.status(404).json({ error: 'No recent shopping cart found.' });
  }

  return res.json({
    cart: serializeCartForCaller(cart, user, callerId),
    summary: buildServerCartSummary(data, cart, user),
  });
});

// Add item with permanent locked price
app.post('/api/shopper/cart/add', validateRequest({ body: cartAddBodySchema }), (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { branchId, barcode, quantity = 1, cartId, inputMethod } = req.body;
  const parsedQty = Number(quantity);

  const cleanBarcode = String(barcode).trim();
  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch) return res.status(404).json({ error: 'Branch not found' });

  db.recordPilotEvent({
    supermarketId: branch.supermarketId,
    branchId: branch.id,
    eventType: inputMethod === 'manual' ? 'manual_entry' : 'scan_attempt',
  });

  const product = data.products.find(
    (p) => p.supermarketId === branch.supermarketId && p.barcode === cleanBarcode
  );
  if (!product) {
    const nowIso = new Date().toISOString();
    recordScanEvent(data, {
      createdAt: nowIso,
      branchId: branch.id,
      supermarketId: branch.supermarketId,
      success: false,
    });
    db.recordScanMiss(branch.supermarketId, cleanBarcode, nowIso);
    db.recordPilotEvent({
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      eventType: 'scan_miss',
      createdAt: nowIso,
    });
    recordProductIssue(data, {
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      branchName: branch.name,
      issueType: 'unmatched_scan',
      barcode: cleanBarcode,
      detail: `Attempted cart scan for ${cleanBarcode} at ${branch.name} not found in catalogue`,
    });
    db.save();
    return res.status(404).json({ error: `Product with barcode ${cleanBarcode} was not found in this store.` });
  }

  const bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === product.id);
  const currentBranchPrice = bp?.priceOverride ?? product.basePrice;

  let cart: Cart | undefined;
  if (cartId) {
    cart = data.carts.find((c) => c.id === cartId);
    if (!cart) {
      return res.status(404).json({ error: 'Cart not found' });
    }
    if (!canAccessCart(user, cart, callerId)) {
      return res.status(403).json({ error: 'Forbidden: You cannot modify another shopper\'s cart.' });
    }
    if (cart.status !== 'active') {
      return res.status(400).json({ error: 'This cart is closed and cannot be modified. Start a new cart instead.' });
    }
  }

  if (!cart) {
    cart =
      data.carts.find(
        (c) =>
          c.status === 'active' &&
          c.branchId === branchId &&
          user &&
          isJoinedSharedMember(c, user)
      ) ||
      data.carts.find(
        (c) =>
          c.shopperId === callerId &&
          c.branchId === branchId &&
          c.status === 'active'
      );
  }

  if (!cart) {
    const defaultCap =
      user?.role === 'shopper' && typeof user.defaultBudgetKes === 'number' && user.defaultBudgetKes > 0
        ? user.defaultBudgetKes
        : null;
    const cartCreatedIso = new Date().toISOString();
    cart = {
      id: `cart_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      shortCode: generateShortCode(branchId),
      shopperId: callerId,
      shopperName: user?.name || 'Guest Shopper',
      shopperPhone: user?.phone || '',
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      status: 'active',
      items: [],
      subtotal: 0,
      promoDiscountTotal: 0,
      totalDiscount: 0,
      finalTotal: 0,
      budgetLimit: defaultCap,
      budgetSummary: computeBudgetSummary(0, defaultCap),
      createdAt: cartCreatedIso,
      updatedAt: cartCreatedIso,
    };
    data.carts.push(cart);
    db.recordPilotEvent({
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      eventType: 'cart_started',
      createdAt: cartCreatedIso,
    });
  }

  setServerSelectedBranch(data, callerId, branch.id);
  const adderDisplayName = getFirstNameOrNickname(user?.name || 'Shopper');

  const effectiveAisle = (bp?.aisleOverride || product.aisle || '').trim();
  const effectiveShelf = (bp?.shelfOverride || product.shelf || '').trim();
  const existingItem = cart.items.find(
    (i) => i.barcode === cleanBarcode && (i.addedByUserId || cart.shopperId) === callerId
  );
  if (existingItem) {
    existingItem.quantity = Math.min(999, existingItem.quantity + parsedQty);
    if (!existingItem.addedByUserId) existingItem.addedByUserId = callerId;
    if (!existingItem.addedByName) existingItem.addedByName = adderDisplayName;
  } else {
    const newItem: CartItem = {
      id: `ci_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      productId: product.id,
      barcode: product.barcode,
      name: product.name,
      category: product.category,
      aisle: effectiveAisle,
      shelf: effectiveShelf,
      aisleShelf: [effectiveAisle, effectiveShelf].filter(Boolean).join(', '),
      quantity: parsedQty,
      lockedPrice: currentBranchPrice,
      originalBasePrice: product.basePrice,
      discount: 0,
      effectiveTotal: currentBranchPrice * parsedQty,
      scannedAt: new Date().toISOString(),
      verifiedByCashier: false,
      addedByUserId: callerId,
      addedByName: adderDisplayName,
    };
    cart.items.push(newItem);
  }

  recalculateCart(cart, branchId, data.promotions, data.coupons || []);

  // Auto-tick matching unticked shopping list items owned/editable by this shopper
  const nowIso = new Date().toISOString();
  for (const list of data.shoppingLists || []) {
    const canEditList =
      list.userId === callerId ||
      (list.canEdit && Array.isArray(list.collaboratorIds) && list.collaboratorIds.includes(callerId));
    if (!canEditList) continue;

    let listChanged = false;
    for (const listItem of list.items) {
      if (!listItem.completed && doesProductMatchListItem(listItem, product)) {
        listItem.completed = true;
        if (!listItem.barcode) listItem.barcode = product.barcode;
        listChanged = true;
      }
    }
    if (listChanged) {
      list.updatedAt = nowIso;
    }
  }

  recordScanEvent(data, {
    createdAt: nowIso,
    branchId: branch.id,
    supermarketId: branch.supermarketId,
    success: true,
  });
  db.recordPilotEvent({
    supermarketId: branch.supermarketId,
    branchId: branch.id,
    eventType: 'scan_success',
    createdAt: nowIso,
  });
  db.save();

  res.json(serializeCartForCaller(cart, user, callerId));
});

// Update item quantity with ownership verification & closed-cart lock guard
app.put('/api/shopper/cart/quantity', validateRequest({ body: cartQuantityBodySchema }), (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { cartId, itemId, quantity } = req.body;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  // Ownership verification: shopper can only modify their own/shared cart
  if (!canAccessCart(user, cart, callerId)) {
    return res.status(403).json({ error: "Forbidden: You cannot modify another shopper's cart." });
  }

  if (cart.status !== 'active') {
    return res.status(400).json({ error: 'This cart is closed and cannot be modified.' });
  }

  const itemIndex = cart.items.findIndex((i) => i.id === itemId);
  if (itemIndex === -1) return res.status(404).json({ error: 'Item not in cart' });

  const targetItem = cart.items[itemIndex];
  const itemAddedBy = targetItem.addedByUserId || cart.shopperId;
  if (user?.role === 'shopper' && cart.shopperId !== user.id && itemAddedBy !== callerId) {
    return res.status(403).json({
      error: 'In a shared cart, you can only change or remove items that you added.',
    });
  }

  const parsedQty = Number(quantity);
  if (!Number.isInteger(parsedQty) || parsedQty > 999) {
    return res.status(400).json({ error: 'Quantity must be a whole number up to 999.' });
  }

  if (parsedQty <= 0) {
    cart.items.splice(itemIndex, 1);
  } else {
    cart.items[itemIndex].quantity = parsedQty;
  }

  recalculateCart(cart, cart.branchId, data.promotions, data.coupons || []);
  db.save();

  res.json(serializeCartForCaller(cart, user, callerId));
});

// Get or save default shopper budget (signed-in shoppers only)
app.get('/api/shopper/default-budget', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  res.json({ defaultBudgetKes: user.defaultBudgetKes ?? null });
});

app.put('/api/shopper/default-budget', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const { defaultBudgetKes } = req.body || {};

  let normalizedBudget: number | null = null;
  if (defaultBudgetKes !== null && defaultBudgetKes !== undefined && defaultBudgetKes !== '') {
    const parsed = Number(defaultBudgetKes);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000000) {
      return res.status(400).json({ error: 'Default budget must be a positive number in KES.' });
    }
    normalizedBudget = Math.round(parsed * 100) / 100;
  }

  const data = db.getRaw();
  const dbUser = data.users.find((u) => u.id === user.id);
  if (!dbUser) return res.status(404).json({ error: 'User not found' });

  dbUser.defaultBudgetKes = normalizedBudget;
  db.save();
  res.json({ defaultBudgetKes: normalizedBudget });
});

// Download Shopper's Own Personal & Shopping Data (JSON, KDPA 2019 right of access)
app.get('/api/shopper/account/export', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();

  const dbUser = data.users.find((u) => u.id === user.id);
  if (!dbUser) {
    return res.status(404).json({ error: 'Account not found.' });
  }

  const ownCarts = data.carts.filter((c) => c.shopperId === user.id);
  const ownLists = data.shoppingLists
    .filter((l) => l.userId === user.id)
    .map((l) => ({
      id: l.id,
      title: l.title,
      shareCode: l.shareCode,
      canEdit: l.canEdit,
      items: l.items,
      createdAt: l.createdAt,
      updatedAt: l.updatedAt || null,
    }));
  const ownLoyaltyTransactions = (data.loyaltyTransactions || []).filter(
    (lt) => lt.userId === user.id || lt.ownerKey === user.id
  );
  const ownLoyaltyLedger = (data.loyaltyLedger || []).filter((le) => le.userId === user.id);
  const ownRedemptions = (data.rewardRedemptions || []).filter((rr) => rr.shopperId === user.id);
  const ownTickets = (data.supportTickets || []).filter((tk) => tk.userId === user.id);
  const ownFavourites = (data.favourites?.[user.id] || []).slice();

  const exportPayload = {
    exportedAt: new Date().toISOString(),
    legalVersion: LEGAL_DOCUMENTS_VERSION,
    note: 'Smart Cart does not process payments. Totals shown represent scanned store cart values only.',
    profile: {
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      phone: dbUser.phone,
      role: dbUser.role,
      status: dbUser.status,
      defaultBudgetKes: dbUser.defaultBudgetKes ?? null,
      acceptedTermsAt: dbUser.acceptedTermsAt ?? null,
      acceptedTermsVersion: dbUser.acceptedTermsVersion ?? null,
      acceptedPrivacyAt: dbUser.acceptedPrivacyAt ?? null,
      acceptedPrivacyVersion: dbUser.acceptedPrivacyVersion ?? null,
      createdAt: dbUser.createdAt,
    },
    carts: ownCarts,
    shoppingLists: ownLists,
    favourites: ownFavourites,
    loyalty: {
      balance: data.loyaltyBalances?.[user.id] ?? 0,
      transactions: ownLoyaltyTransactions,
      ledger: ownLoyaltyLedger,
      rewardRedemptions: ownRedemptions,
    },
    supportTickets: ownTickets,
  };

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="smartcart-my-data.json"');
  return res.json(exportPayload);
});

// Self-Service Account Deletion (Password confirmation required; anonymises history; revokes all sessions; admin protected)
const handleShopperAccountDelete = (req: Request, res: Response) => {
  const user = (req as any).user as User;

  // Hard safeguard: admin and non-shoppers can never be deleted via this endpoint
  if (user.role === 'admin' || user.isPermanentAdmin) {
    return res.status(403).json({
      error: 'The system administrator account cannot be deleted this way.',
    });
  }
  if (user.role !== 'shopper') {
    return res.status(403).json({
      error: 'Only shopper accounts can be deleted through self-service privacy settings.',
    });
  }

  const { password } = req.body || {};
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Please enter your current password to confirm account deletion.' });
  }

  const data = db.getRaw();
  const userIdx = data.users.findIndex((u) => u.id === user.id && u.role === 'shopper');
  if (userIdx === -1) {
    return res.status(404).json({ error: 'Shopper account not found.' });
  }

  const pwdRecord = data.passwords[user.id];
  if (!pwdRecord || !verifyPassword(password, pwdRecord.hash, pwdRecord.salt)) {
    return res.status(401).json({ error: 'Incorrect password. Account deletion cancelled.' });
  }

  const anonymizedId = `anon_${crypto.createHash('sha256').update(user.id).digest('hex').slice(0, 12)}`;
  const targetEmailLower = user.email.trim().toLowerCase();
  const targetPhoneClean = user.phone.replace(/[\s\-()]/g, '');

  // 1. Remove authentication credentials, biometrics, voice unlock, favourites, balances & password reset tokens
  delete data.passwords[user.id];
  if (data.biometricCredentials) delete data.biometricCredentials[user.id];
  if (data.voiceUnlockProfiles) delete data.voiceUnlockProfiles[user.id];
  if (data.favourites) delete data.favourites[user.id];
  if (data.loyaltyBalances) delete data.loyaltyBalances[user.id];
  if (data.pushTokens) delete data.pushTokens[user.id];
  if (data.resetCodes) {
    for (const [key, rec] of Object.entries(data.resetCodes)) {
      if (
        rec.userId === user.id ||
        (rec.email && rec.email.trim().toLowerCase() === targetEmailLower) ||
        (rec.identifier && rec.identifier.trim().toLowerCase() === targetEmailLower)
      ) {
        delete data.resetCodes[key];
      }
    }
  }
  memoryFailedAttempts.delete(targetEmailLower);
  if (targetPhoneClean) memoryFailedAttempts.delete(targetPhoneClean);

  // 2. Delete shopper's own shopping lists and remove them from shared collaborator arrays
  data.shoppingLists = (data.shoppingLists || [])
    .filter((l) => l.userId !== user.id)
    .map((l) =>
      Array.isArray(l.collaboratorIds) && l.collaboratorIds.includes(user.id)
        ? { ...l, collaboratorIds: l.collaboratorIds.filter((cid) => cid !== user.id) }
        : l
    );

  // 3. Anonymise historical carts, loyalty records, reward redemptions, support tickets, and past audit names
  for (const c of data.carts) {
    if (c.shopperId === user.id) {
      c.shopperId = anonymizedId;
      c.shopperName = 'Deleted Shopper';
      c.shopperPhone = '';
    }
    if (Array.isArray(c.sharedMembers)) {
      c.sharedMembers = c.sharedMembers.map((m) =>
        m.userId === user.id ? { ...m, userId: anonymizedId, displayName: 'Shopper' } : m
      );
    }
    for (const it of c.items || []) {
      if (it.addedByUserId === user.id) {
        it.addedByUserId = anonymizedId;
        it.addedByName = 'Shopper';
      }
    }
  }

  for (const lt of data.loyaltyTransactions || []) {
    if (lt.userId === user.id || lt.ownerKey === user.id) {
      lt.userId = null;
      lt.ownerKey = anonymizedId;
    }
  }

  for (const le of data.loyaltyLedger || []) {
    if (le.userId === user.id) {
      le.userId = anonymizedId;
    }
  }

  for (const rr of data.rewardRedemptions || []) {
    if (rr.shopperId === user.id) {
      rr.shopperId = anonymizedId;
      rr.shopperName = 'Deleted Shopper';
      rr.shopperEmail = '';
      rr.contactPhone = '';
      if (rr.deliveryAddress) {
        rr.deliveryAddress = '[Removed]';
      }
    }
  }

  for (const tk of data.supportTickets || []) {
    if (tk.userId === user.id) {
      tk.userId = anonymizedId;
      tk.userName = 'Deleted Shopper';
      tk.userEmail = '';
      tk.userPhone = '';
      if (tk.passwordResetDetails) {
        tk.passwordResetDetails.requestedIdentifier = '[Removed]';
        tk.passwordResetDetails.requestedFullName = 'Deleted Shopper';
        tk.passwordResetDetails.maskedEmail = null;
        tk.passwordResetDetails.maskedPhone = null;
        tk.passwordResetDetails.matchedUserId = anonymizedId;
      }
    }
  }

  for (const log of data.auditLogs || []) {
    if (log.userId === user.id) {
      log.userId = anonymizedId;
      log.userName = 'Deleted Shopper';
    }
  }

  // 4. Remove user record completely so personal identifiers are erased and sign-in is impossible
  data.users.splice(userIdx, 1);

  // 5. Revoke all active sessions for this user
  revokeUserSessions(user.id);

  // 6. Write anonymized deletion audit event & invalidate analytics cache
  data.auditLogs.unshift({
    id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    supermarketId: null,
    branchId: null,
    userId: anonymizedId,
    userName: 'Deleted Shopper',
    userRole: 'shopper',
    action: 'SHOPPER_ACCOUNT_DELETED',
    entityType: 'user',
    entityId: anonymizedId,
    details: 'Shopper exercised self-service account deletion; personal data removed and historical records anonymised.',
    timestamp: new Date().toISOString(),
  });

  db.save();
  clearAnalyticsCache();

  return res.json({
    success: true,
    message: 'Your account has been permanently deleted and your personal data has been removed.',
  });
};

app.post('/api/shopper/account/delete', sensitiveOpsRateLimiter, requireAuth, handleShopperAccountDelete);
app.delete('/api/shopper/account', sensitiveOpsRateLimiter, requireAuth, handleShopperAccountDelete);

// Register & revoke mobile push notification tokens (Shopper only, stored per device, rate limited)
app.get('/api/shopper/push-tokens', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const list = Array.isArray(data.pushTokens?.[user.id]) ? data.pushTokens[user.id] : [];
  res.json({
    devices: list
      .filter((entry) => !entry.revokedAt)
      .map((entry) => ({
        id: entry.id,
        deviceId: entry.deviceId,
        platform: entry.platform,
        updatedAt: entry.updatedAt,
      })),
  });
});

app.post('/api/shopper/push-tokens', pushTokenRateLimiter, requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const { token, deviceId, platform } = req.body || {};

  if (typeof token !== 'string' || !token.trim() || token.trim().length < 16 || token.trim().length > 512 || /\s/.test(token.trim())) {
    return res.status(400).json({ error: 'A valid device push token (16-512 non-whitespace characters) is required.' });
  }
  if (typeof deviceId !== 'string' || !deviceId.trim() || deviceId.trim().length < 3 || deviceId.trim().length > 128) {
    return res.status(400).json({ error: 'A valid deviceId (3-128 characters) is required.' });
  }
  const cleanPlatform = typeof platform === 'string' ? platform.trim().toLowerCase() : '';
  if (cleanPlatform !== 'android' && cleanPlatform !== 'ios') {
    return res.status(400).json({ error: 'Platform must be "android" or "ios".' });
  }

  const cleanToken = token.trim();
  const cleanDeviceId = deviceId.trim();
  const nowIso = new Date().toISOString();
  const data = db.getRaw();
  if (!data.pushTokens || typeof data.pushTokens !== 'object') {
    data.pushTokens = {};
  }
  if (!Array.isArray(data.pushTokens[user.id])) {
    data.pushTokens[user.id] = [];
  }

  const existing = data.pushTokens[user.id].find((entry) => entry.deviceId === cleanDeviceId);
  if (existing) {
    existing.platform = cleanPlatform as 'android' | 'ios';
    existing.token = cleanToken;
    existing.updatedAt = nowIso;
    existing.revokedAt = null;
  } else {
    const rec: PushTokenRecord = {
      id: `push_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: user.id,
      deviceId: cleanDeviceId,
      platform: cleanPlatform as 'android' | 'ios',
      token: cleanToken,
      createdAt: nowIso,
      updatedAt: nowIso,
      revokedAt: null,
    };
    data.pushTokens[user.id].unshift(rec);
    if (data.pushTokens[user.id].length > 10) {
      data.pushTokens[user.id] = data.pushTokens[user.id].slice(0, 10);
    }
  }

  logAudit(
    user,
    'SHOPPER_PUSH_TOKEN_REGISTERED',
    'user',
    user.id,
    `Registered ${cleanPlatform} push token for device ${cleanDeviceId.slice(0, 24)}.`
  );
  db.save();

  res.status(201).json({
    success: true,
    deviceId: cleanDeviceId,
    platform: cleanPlatform,
    updatedAt: nowIso,
  });
});

const handleRevokePushToken = (req: Request, res: Response) => {
  const user = (req as any).user as User;
  const targetDeviceId =
    typeof req.params?.deviceId === 'string' && req.params.deviceId.trim()
      ? req.params.deviceId.trim()
      : typeof req.body?.deviceId === 'string'
        ? req.body.deviceId.trim()
        : '';
  const targetToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';

  if (!targetDeviceId && !targetToken) {
    return res.status(400).json({ error: 'Specify deviceId or token to revoke.' });
  }

  const data = db.getRaw();
  const list = data.pushTokens?.[user.id];
  if (!Array.isArray(list) || list.length === 0) {
    return res.json({ success: true, revokedCount: 0 });
  }

  const before = list.length;
  data.pushTokens[user.id] = list.filter((entry) => {
    if (targetDeviceId && entry.deviceId === targetDeviceId) return false;
    if (targetToken && entry.token === targetToken) return false;
    return true;
  });
  const revokedCount = before - data.pushTokens[user.id].length;

  if (revokedCount > 0) {
    logAudit(user, 'SHOPPER_PUSH_TOKEN_REVOKED', 'user', user.id, `Revoked ${revokedCount} push device token(s).`);
    db.save();
  }

  return res.json({ success: true, revokedCount });
};

app.delete('/api/shopper/push-tokens', pushTokenRateLimiter, requireAuth, requireRole(['shopper']), handleRevokePushToken);
app.delete('/api/shopper/push-tokens/:deviceId', pushTokenRateLimiter, requireAuth, requireRole(['shopper']), handleRevokePushToken);

// Set daily budget limit with ownership verification, closed-cart guard, & server-computed budget summary
app.post('/api/shopper/cart/budget', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { cartId, budgetLimit } = req.body || {};
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  // Ownership verification: only cart owner can edit budget
  if (!canAccessCart(user, cart, callerId)) {
    return res.status(403).json({ error: "Forbidden: You cannot modify another shopper's cart." });
  }
  if (cart.shopperId !== callerId) {
    return res.status(403).json({ error: 'Only the cart owner can change the budget limit.' });
  }

  if (cart.status !== 'active') {
    return res.status(400).json({ error: 'This cart is closed and cannot be modified.' });
  }

  let normalizedLimit: number | null = null;
  if (budgetLimit !== null && budgetLimit !== undefined && budgetLimit !== '') {
    const parsed = Number(budgetLimit);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000000) {
      return res.status(400).json({ error: 'Budget limit must be a positive number in KES.' });
    }
    normalizedLimit = Math.round(parsed * 100) / 100;
  }

  cart.budgetLimit = normalizedLimit;
  // Always compute totals & budget status using server's locked prices (never browser values)
  recalculateCart(cart, cart.branchId, data.promotions, data.coupons || []);
  db.save();
  res.json(serializeCartForCaller(cart, user, callerId));
});

// Shared idempotent cart closing helper used by both /lock and /finish
const closeShopperCart = (
  data: ReturnType<typeof db.getRaw>,
  cart: Cart,
  callerUser: User | null
) => {
  const alreadyClosed = cart.status !== 'active';
  const nowIso = new Date().toISOString();

  if (cart.status === 'active') {
    cart.status = 'locked';
    if (!cart.shortCode) cart.shortCode = generateShortCode(cart.branchId);
    cart.finishedAt = cart.finishedAt || nowIso;
    cart.sharedInviteCode = null;
    cart.sharedInviteExpiresAt = null;
    cart.updatedAt = nowIso;
    db.save();
  } else {
    if (!cart.shortCode) {
      cart.shortCode = generateShortCode(cart.branchId);
      db.save();
    }
    if (!cart.finishedAt) {
      cart.finishedAt = nowIso;
      db.save();
    }
  }

  return {
    alreadyClosed,
    cart,
    summary: buildServerCartSummary(data, cart, callerUser),
  };
};

// Lock cart & get till shortcode with ownership verification
app.post('/api/shopper/cart/lock', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { cartId } = req.body || {};
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  // Ownership verification: only cart owner can finish/lock
  if (!canAccessCart(user, cart, callerId)) {
    return res.status(403).json({ error: "Forbidden: You cannot lock another shopper's cart." });
  }
  if (cart.shopperId !== callerId) {
    return res.status(403).json({ error: 'Only the cart owner can lock or finish this shared cart.' });
  }

  if (cart.items.length === 0) {
    return res.status(400).json({ error: 'Cannot checkout an empty cart.' });
  }
  if (cart.status === 'cancelled') {
    return res.status(400).json({ error: 'Cancelled cart cannot be finished.' });
  }

  const closed = closeShopperCart(data, cart, user);
  res.json(serializeCartForCaller(closed.cart, user, callerId));
});

// Finish shopping cleanly & idempotently -> closes cart & returns authoritative server summary
app.post('/api/shopper/cart/finish', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { cartId } = req.body || {};
  if (!cartId || typeof cartId !== 'string') {
    return res.status(400).json({ error: 'cartId is required' });
  }

  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  // Ownership verification: only cart owner can finish shared cart
  if (!canAccessCart(user, cart, callerId)) {
    return res.status(403).json({ error: "Forbidden: You cannot finish another shopper's cart." });
  }
  if (cart.shopperId !== callerId) {
    return res.status(403).json({ error: 'Only the cart owner can finish this shared cart.' });
  }

  if (cart.items.length === 0) {
    return res.status(400).json({ error: 'Cannot finish an empty cart.' });
  }
  if (cart.status === 'cancelled') {
    return res.status(400).json({ error: 'Cancelled cart cannot be finished.' });
  }

  const closed = closeShopperCart(data, cart, user);
  res.json({
    success: true,
    alreadyClosed: closed.alreadyClosed,
    cart: serializeCartForCaller(closed.cart, user, callerId),
    summary: closed.summary,
  });
});

// Offline Sync Endpoint: seamlessly merges an offline created/scanned cart with ownership check
app.post('/api/shopper/cart/sync', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const payload = req.body?.offlineCart || req.body;
  const branchId = payload?.branchId;
  if (!payload || !branchId) {
    return res.status(400).json({ error: 'Invalid offline cart data' });
  }

  const data = db.getRaw();
  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch) return res.status(404).json({ error: 'Branch not found' });

  const requestedCartId = payload.cartId || payload.id;
  let serverCart = requestedCartId
    ? data.carts.find((c) => c.id === requestedCartId)
    : undefined;

  if (serverCart && !canAccessCart(user, serverCart, callerId)) {
    return res.status(403).json({ error: "Forbidden: You cannot sync into another shopper's cart." });
  }

  // Never allow client sync to alter or forge an already closed/verified/completed/flagged/cancelled cart
  if (
    serverCart &&
    (serverCart.status === 'locked' ||
      serverCart.status === 'verified' ||
      serverCart.status === 'completed' ||
      serverCart.status === 'flagged' ||
      serverCart.status === 'cancelled')
  ) {
    return res.status(400).json({ error: 'Cannot modify a cart that has already been closed, verified, or finalized.' });
  }

  // Strictly limit client-supplied cart status to shopper-owned pre-till states only
  const safeClientStatus: Cart['status'] =
    serverCart && serverCart.shopperId !== callerId
      ? serverCart.status
      : payload.status === 'locked'
      ? 'locked'
      : 'active';

  if (!serverCart) {
    serverCart =
      data.carts.find(
        (c) => c.status === 'active' && c.branchId === branchId && user && isJoinedSharedMember(c, user)
      ) ||
      data.carts.find(
        (c) =>
          c.shopperId === callerId &&
          c.branchId === branchId &&
          c.status === 'active'
      );
  }

  const normalizeSyncedItems = (rawItems: any[]): CartItem[] => {
    const sanitized: CartItem[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const qty = Math.max(1, Math.round(Number(raw.quantity) || 1));
      const matchedProd = data.products.find(
        (p) =>
          p.supermarketId === branch.supermarketId &&
          ((raw.barcode && p.barcode === String(raw.barcode).trim()) ||
            (raw.productId && p.id === raw.productId))
      );
      if (matchedProd) {
        const bp = data.branchProducts.find(
          (b) => b.branchId === branch.id && b.productId === matchedProd.id
        );
        const authoritativePrice = bp?.priceOverride ?? matchedProd.basePrice;
        const effectiveAisle = (bp?.aisleOverride || matchedProd.aisle || '').trim();
        const effectiveShelf = (bp?.shelfOverride || matchedProd.shelf || '').trim();
        sanitized.push({
          id: typeof raw.id === 'string' && raw.id ? raw.id : `ci_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          productId: matchedProd.id,
          barcode: matchedProd.barcode,
          name: matchedProd.name,
          category: matchedProd.category,
          aisle: effectiveAisle,
          shelf: effectiveShelf,
          aisleShelf: [effectiveAisle, effectiveShelf].filter(Boolean).join(', '),
          quantity: qty,
          lockedPrice: authoritativePrice,
          originalBasePrice: matchedProd.basePrice,
          discount: 0,
          effectiveTotal: authoritativePrice * qty,
          scannedAt: typeof raw.scannedAt === 'string' ? raw.scannedAt : new Date().toISOString(),
          verifiedByCashier: false,
          addedByUserId: typeof raw.addedByUserId === 'string' ? raw.addedByUserId : callerId,
          addedByName:
            typeof raw.addedByName === 'string' && raw.addedByName
              ? getFirstNameOrNickname(raw.addedByName)
              : getFirstNameOrNickname(user?.name || 'Shopper'),
        });
      }
    }
    return sanitized;
  };

  const rawBatchId = payload.batchId ?? req.body?.batchId;
  let batchId = '';
  if (rawBatchId !== undefined && rawBatchId !== null && rawBatchId !== '') {
    if (typeof rawBatchId !== 'string') {
      return res.status(400).json({ error: 'Invalid batchId: must be a string.' });
    }
    const trimmedBatchId = rawBatchId.trim();
    if (!trimmedBatchId || trimmedBatchId.length > 128 || !/^[A-Za-z0-9_.:-]+$/.test(trimmedBatchId)) {
      return res.status(400).json({ error: 'Invalid batchId format or length.' });
    }
    batchId = trimmedBatchId;
  }

  const parsedBudget =
    payload.budgetLimit !== undefined && payload.budgetLimit !== null && payload.budgetLimit !== ''
      ? Number(payload.budgetLimit)
      : null;
  const safeBudgetLimit =
    parsedBudget !== null && Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : null;

  const isAppendMode = payload.syncMode === 'append';

  if (
    serverCart &&
    isAppendMode &&
    batchId &&
    Array.isArray(serverCart.appliedSyncBatchIds) &&
    serverCart.appliedSyncBatchIds.includes(batchId)
  ) {
    const serialized = serializeCartForCaller(serverCart, user, callerId);
    return res.status(200).json(req.body?.offlineCart ? { success: true, cart: serialized } : serialized);
  }

  const mergeItemsIntoList = (
    targetItems: CartItem[],
    incomingItems: CartItem[],
    matchByAdder: boolean
  ) => {
    for (const inc of incomingItems) {
      const incAdder = inc.addedByUserId || callerId;
      const existing = targetItems.find(
        (it) =>
          it.barcode === inc.barcode &&
          (!matchByAdder || (it.addedByUserId || serverCart!.shopperId) === incAdder)
      );
      if (existing) {
        existing.quantity += inc.quantity;
        existing.effectiveTotal = existing.lockedPrice * existing.quantity;
        existing.scannedAt = inc.scannedAt || existing.scannedAt;
      } else {
        targetItems.push(inc);
      }
    }
  };

  if (!serverCart) {
    serverCart = {
      id: requestedCartId && !String(requestedCartId).startsWith('offline-cart-')
        ? requestedCartId
        : `cart_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      shortCode: generateShortCode(branch.id),
      shopperId: callerId,
      shopperName: user?.name || payload.shopperName || 'Guest Shopper',
      shopperPhone: user?.phone || payload.shopperPhone || '',
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      status: safeClientStatus,
      items: Array.isArray(payload.items) ? normalizeSyncedItems(payload.items) : [],
      subtotal: 0,
      promoDiscountTotal: 0,
      totalDiscount: 0,
      finalTotal: 0,
      budgetLimit: safeBudgetLimit,
      isOfflineCreated: true,
      syncedAt: new Date().toISOString(),
      ...(isAppendMode && batchId ? { appliedSyncBatchIds: [batchId] } : {}),
      createdAt: payload.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    data.carts.push(serverCart);
  } else if (serverCart.shopperId !== callerId) {
    // Shared cart member syncing offline scans only merges their own items
    if (Array.isArray(payload.items)) {
      const othersItems = serverCart.items.filter(
        (it) => (it.addedByUserId || serverCart!.shopperId) !== callerId
      );
      const mySynced = normalizeSyncedItems(payload.items).filter(
        (it) => !it.addedByUserId || it.addedByUserId === callerId
      );
      if (isAppendMode) {
        const myExisting = serverCart.items.filter(
          (it) => (it.addedByUserId || serverCart!.shopperId) === callerId
        );
        mergeItemsIntoList(myExisting, mySynced, false);
        serverCart.items = [...othersItems, ...myExisting];
      } else {
        serverCart.items = [...othersItems, ...mySynced];
      }
    }
    if (isAppendMode && batchId) {
      const existingBatchIds = Array.isArray(serverCart.appliedSyncBatchIds)
        ? serverCart.appliedSyncBatchIds
        : [];
      serverCart.appliedSyncBatchIds = [...existingBatchIds, batchId].slice(-200);
    }
    serverCart.syncedAt = new Date().toISOString();
  } else {
    if (Array.isArray(payload.items)) {
      const normalized = normalizeSyncedItems(payload.items);
      if (isAppendMode) {
        const isShared = Boolean(serverCart.sharedMembers && serverCart.sharedMembers.length > 1);
        mergeItemsIntoList(serverCart.items, normalized, isShared);
      } else {
        serverCart.items = normalized;
      }
    }
    if (isAppendMode && batchId) {
      const existingBatchIds = Array.isArray(serverCart.appliedSyncBatchIds)
        ? serverCart.appliedSyncBatchIds
        : [];
      serverCart.appliedSyncBatchIds = [...existingBatchIds, batchId].slice(-200);
    }
    if (payload.budgetLimit !== undefined) serverCart.budgetLimit = safeBudgetLimit;
    serverCart.status = safeClientStatus;
    if (safeClientStatus === 'locked') {
      serverCart.sharedInviteCode = null;
      serverCart.sharedInviteExpiresAt = null;
    }
    serverCart.isOfflineCreated = true;
    serverCart.syncedAt = new Date().toISOString();
  }

  setServerSelectedBranch(data, callerId, serverCart.branchId);
  recalculateCart(serverCart, serverCart.branchId, data.promotions, data.coupons || []);
  db.save();

  const serialized = serializeCartForCaller(serverCart, user, callerId);
  res.json(req.body?.offlineCart ? { success: true, cart: serialized } : serialized);
});

app.delete('/api/shopper/cart/:id', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === req.params.id);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (!canAccessCart(user, cart, callerId)) {
    return res.status(403).json({ error: "Forbidden: You cannot modify another shopper's cart." });
  }
  if (cart.shopperId !== callerId) {
    return res.status(403).json({ error: 'Only the cart owner can clear a shared cart.' });
  }

  if (cart.status !== 'active') {
    return res.status(400).json({ error: 'This cart is closed and cannot be cleared.' });
  }

  cart.items = [];
  cart.appliedCouponCode = null;
  recalculateCart(cart, cart.branchId, data.promotions, data.coupons || []);
  cart.status = 'active';
  db.save();
  return res.json(serializeCartForCaller(cart, user, callerId));
});

// ==========================================
// 5. SHOPPER PHASE 2: HISTORY & RE-ADD, FAVOURITES, LISTS
// ==========================================

const buildShopperReceiptSummary = (c: Cart, data: ReturnType<typeof db.getRaw>) => {
  const sm = data.supermarkets.find((s) => s.id === c.supermarketId);
  const br = data.branches.find((b) => b.id === c.branchId);
  const verifier = c.verifiedByStaffId
    ? data.users.find((u) => u.id === c.verifiedByStaffId)
    : undefined;
  const itemCount = c.items.reduce((sum, it) => sum + (it.quantity || 1), 0);
  const {
    appliedSyncBatchIds: _appliedSyncBatchIds,
    auditDrawCompleted: _auditDrawCompleted,
    auditSelected: _auditSelected,
    auditResult: _auditResult,
    auditMissingCount: _auditMissingCount,
    auditExtraCount: _auditExtraCount,
    auditNote: _auditNote,
    auditRecordedAt: _auditRecordedAt,
    auditRecordedByStaffId: _auditRecordedByStaffId,
    auditRecordedByStaffName: _auditRecordedByStaffName,
    loyaltyHeldPoints: _loyaltyHeldPoints,
    loyaltyReleasedByUserId: _loyaltyReleasedByUserId,
    ...cleanCart
  } = c;
  return {
    ...cleanCart,
    loyaltyHoldStatus: c.loyaltyHoldStatus === 'held' ? 'held' : 'none',
    supermarketName: sm?.name || 'Supermarket',
    branchName: br?.name || 'Branch',
    branchAddress: br?.address || '',
    branchCity: br?.city || '',
    verifiedByName: verifier?.name || undefined,
    itemCount,
    noPaymentInApp: true,
  };
};

// Shopper Past Receipts (authenticated shopper completed/verified transaction summaries)
app.get('/api/shopper/receipts', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const receipts = data.carts
    .filter((c) => c.shopperId === user.id && (c.status === 'completed' || c.status === 'verified'))
    .sort(
      (a, b) =>
        new Date(b.verifiedAt || b.updatedAt || b.createdAt).getTime() -
        new Date(a.verifiedAt || a.updatedAt || a.createdAt).getTime()
    )
    .map((c) => buildShopperReceiptSummary(c, data));
  res.json({ receipts });
});

// Server-authoritative receipt data for PDF export on device (strictly owner or shared cart member)
app.get('/api/shopper/carts/:cartId/receipt', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === req.params.cartId);
  if (!cart) {
    return res.status(404).json({ error: 'Receipt not found.' });
  }

  const isOwner = cart.shopperId === callerId && callerId !== 'guest';
  const isSharedMember = Boolean(user && isJoinedSharedMember(cart, user));
  if (!isOwner && !isSharedMember) {
    return res.status(403).json({
      error: 'Forbidden: Only the shopper who owns the cart or a shared cart member can view or export this receipt.',
    });
  }

  if (cart.status !== 'locked' && cart.status !== 'verified' && cart.status !== 'completed') {
    return res.status(400).json({
      error: 'Finish shopping first before downloading or exporting the cart receipt.',
    });
  }

  const sm = data.supermarkets.find((s) => s.id === cart.supermarketId);
  const br = data.branches.find((b) => b.id === cart.branchId);
  const promoDiscountKes =
    typeof cart.promoDiscountTotal === 'number'
      ? cart.promoDiscountTotal
      : Math.max(0, cart.totalDiscount - (cart.couponDiscountKes || 0));

  const receiptData: CartReceiptData = {
    cartId: cart.id,
    shortCode: cart.shortCode,
    status: cart.status,
    storeName: sm?.name || 'Supermarket',
    branchName: br?.name || 'Branch',
    branchAddress: br?.streetAddress || br?.address || '',
    branchCity: br?.city || '',
    dateIso: cart.verifiedAt || cart.finishedAt || cart.updatedAt || cart.createdAt,
    items: cart.items.map((it) => ({
      name: it.name,
      quantity: it.quantity,
      unitPriceKes: it.lockedPrice,
      lineTotalKes: it.effectiveTotal,
    })),
    subtotalKes: cart.subtotal,
    promoDiscountKes,
    couponCode: cart.appliedCouponCode || null,
    couponDiscountKes: cart.couponDiscountKes || 0,
    finalTotalKes: cart.finalTotal,
    loyaltyPointsEarned: cart.loyaltyPointsEarned || 0,
    loyaltyHoldStatus:
      cart.status === 'verified' || cart.status === 'completed'
        ? cart.loyaltyHoldStatus === 'held'
          ? 'held'
          : 'none'
        : 'none',
    noPaymentInApp: true,
    receiptDisclaimer: 'This is not a payment receipt. Pay at the till.',
  };

  return res.json(receiptData);
});

// Buy Again from Past Receipt -> uses live server prices/promotions and skips unavailable items
app.post('/api/shopper/receipts/:cartId/buy-again', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role !== 'shopper') {
    return res.status(403).json({ error: 'Forbidden: Shopper account required.' });
  }

  const data = db.getRaw();
  const pastCart = data.carts.find((c) => c.id === req.params.cartId);
  if (!pastCart) {
    return res.status(404).json({ error: 'Receipt not found.' });
  }
  if (pastCart.shopperId !== user.id) {
    return res.status(403).json({ error: 'Forbidden: You cannot access another shopper\'s receipt.' });
  }
  if (pastCart.status !== 'completed' && pastCart.status !== 'verified') {
    return res.status(400).json({ error: 'Buy again is only available for completed or verified receipts.' });
  }

  const requestedBranchId =
    typeof req.body?.branchId === 'string' && req.body.branchId.trim()
      ? req.body.branchId.trim()
      : pastCart.branchId;
  const createList = req.body?.createList !== false;
  const customTitle = typeof req.body?.listTitle === 'string' ? req.body.listTitle.trim() : '';

  const targetBranch = data.branches.find((b) => b.id === requestedBranchId && b.isActive);
  if (!targetBranch) {
    return res.status(404).json({ error: 'Selected store branch is unavailable.' });
  }
  const targetSm = data.supermarkets.find((s) => s.id === targetBranch.supermarketId && s.status === 'active');
  if (!targetSm) {
    return res.status(404).json({ error: 'Selected supermarket is currently unavailable.' });
  }

  const nowIso = new Date().toISOString();
  const activePromos = data.promotions.filter(
    (p) =>
      p.isActive &&
      p.supermarketId === targetBranch.supermarketId &&
      p.startDate <= nowIso &&
      p.endDate >= nowIso &&
      (!p.branchId || p.branchId === targetBranch.id)
  );

  const availableItems: any[] = [];
  const unavailableItems: any[] = [];
  const listItems: any[] = [];

  for (const oldItem of pastCart.items) {
    const prod = data.products.find(
      (p) => p.supermarketId === targetBranch.supermarketId && p.barcode === oldItem.barcode
    );
    if (!prod) {
      unavailableItems.push({
        barcode: oldItem.barcode,
        name: oldItem.name,
        quantity: oldItem.quantity || 1,
        available: false,
        status: 'not available',
      });
      continue;
    }

    const bp = data.branchProducts.find((b) => b.branchId === targetBranch.id && b.productId === prod.id);
    const currentPrice = bp?.priceOverride ?? prod.basePrice;
    const activePromo = activePromos.find((pr) => pr.productBarcodes.includes(prod.barcode)) || null;
    const finalPrice = computeSingleUnitPromoFinalPrice(currentPrice, activePromo);
    const aisle = (bp?.aisleOverride || prod.aisle || '').trim();
    const shelf = (bp?.shelfOverride || prod.shelf || '').trim();

    availableItems.push({
      barcode: prod.barcode,
      name: prod.name,
      category: prod.category,
      aisle: aisle || undefined,
      shelf: shelf || undefined,
      quantity: Math.max(1, Math.round(Number(oldItem.quantity) || 1)),
      available: true,
      status: 'available',
      currentPrice,
      finalPrice,
      activePromotion: activePromo,
    });

    listItems.push({
      id: `li_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      barcode: prod.barcode,
      productName: prod.name,
      category: prod.category || undefined,
      quantity: Math.max(1, Math.round(Number(oldItem.quantity) || 1)),
      completed: false,
      aisle: aisle || undefined,
      shelf: shelf || undefined,
      estimatedPrice: finalPrice,
    });
  }

  let createdList: ShoppingList | null = null;
  if (createList && listItems.length > 0) {
    if (!Array.isArray(data.shoppingLists)) data.shoppingLists = [];
    const dateLabel = new Date(pastCart.updatedAt || pastCart.createdAt).toLocaleDateString();
    createdList = {
      id: `list_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: user.id,
      userName: user.name,
      title: customTitle || `Buy Again (${targetBranch.name} · ${dateLabel})`,
      shareCode: generateListShareCode(data.shoppingLists),
      canEdit: true,
      collaboratorIds: [],
      branchId: targetBranch.id,
      sourceType: 'past_cart',
      sourceCartId: pastCart.id,
      items: listItems,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (createdList) {
      data.shoppingLists.unshift(createdList);
      db.save();
    }
  }

  res.json({
    success: true,
    shoppingList: createdList,
    availableItems,
    unavailableItems,
    branchId: targetBranch.id,
    branchName: targetBranch.name,
    noPaymentInApp: true,
  });
});

// Shopper past cart history (authenticated)
app.get('/api/shopper/history', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const history = data.carts
    .filter((c) => c.shopperId === user.id && (c.status === 'completed' || c.status === 'verified'))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((c) => buildShopperReceiptSummary(c, data));
  res.json(history);
});

// Past purchases for signed-in shoppers or browser-keyed guests (used by list builder)
app.get('/api/shopper/past-purchases', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const data = db.getRaw();
  const history = data.carts
    .filter((c) => c.shopperId === callerId && (c.status === 'completed' || c.status === 'verified'))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((c) => serializeCartForCaller(c, user, callerId));
  res.json(history);
});

// Aggregated unique product purchase history across previous completed/verified carts
app.get('/api/shopper/product-history', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const branchId = (req.query.branchId as string) || '';
  const data = db.getRaw();

  const pastCarts = data.carts
    .filter((c) => c.shopperId === callerId && (c.status === 'completed' || c.status === 'verified'))
    .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());

  const branch = branchId ? data.branches.find((b) => b.id === branchId) : undefined;
  const productMap = new Map<string, any>();

  for (const cart of pastCarts) {
    const cartDate = cart.updatedAt || cart.createdAt;
    for (const item of cart.items) {
      const existing = productMap.get(item.barcode);
      const liveProd = branch
        ? data.products.find((p) => p.supermarketId === branch.supermarketId && p.barcode === item.barcode)
        : data.products.find((p) => p.barcode === item.barcode);
      const bp = branch && liveProd
        ? data.branchProducts.find((b) => b.branchId === branch.id && b.productId === liveProd.id)
        : undefined;

      const currentBranchPrice = bp?.priceOverride ?? liveProd?.basePrice ?? item.lockedPrice;
      const aisle = bp?.aisleOverride || liveProd?.aisle || item.aisle || 'Aisle 1';
      const shelf = bp?.shelfOverride || liveProd?.shelf || item.shelf || 'Shelf A';

      if (!existing) {
        productMap.set(item.barcode, {
          barcode: item.barcode,
          productId: liveProd?.id || item.productId,
          name: liveProd?.name || item.name,
          category: liveProd?.category || item.category || 'General',
          aisle,
          shelf,
          lastPurchasedAt: cartDate,
          purchaseCount: 1,
          totalQuantityPurchased: item.quantity,
          lastPrice: item.lockedPrice,
          currentBranchPrice,
        });
      } else {
        existing.purchaseCount += 1;
        existing.totalQuantityPurchased += item.quantity;
        if (new Date(cartDate).getTime() > new Date(existing.lastPurchasedAt).getTime()) {
          existing.lastPurchasedAt = cartDate;
          existing.lastPrice = item.lockedPrice;
        }
      }
    }
  }

  const results = Array.from(productMap.values()).sort(
    (a, b) => new Date(b.lastPurchasedAt).getTime() - new Date(a.lastPurchasedAt).getTime()
  );
  res.json(results);
});

// Re-add items from a past cart into active cart (works for signed-in or guest shopper)
app.post('/api/shopper/cart/re-add', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { pastCartId, targetBranchId, cartId, branchId: reqBranchId } = req.body;
  const resolvedPastCartId = pastCartId || cartId;
  const data = db.getRaw();

  const pastCart = data.carts.find((c) => c.id === resolvedPastCartId && c.shopperId === callerId);
  if (!pastCart) return res.status(404).json({ error: 'Past cart not found' });

  const branchId = targetBranchId || reqBranchId || pastCart.branchId;
  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch) return res.status(404).json({ error: 'Branch not found' });

  let activeCart = data.carts.find(
    (c) => c.shopperId === callerId && c.branchId === branchId && c.status === 'active'
  );

  if (!activeCart) {
    activeCart = {
      id: `cart_${Date.now()}`,
      shortCode: generateShortCode(branchId),
      shopperId: callerId,
      shopperName: user?.name || 'Guest Shopper',
      shopperPhone: user?.phone || '',
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      status: 'active',
      items: [],
      subtotal: 0,
      totalDiscount: 0,
      finalTotal: 0,
      budgetLimit: pastCart.budgetLimit || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    data.carts.push(activeCart);
  }

  // Add items from past cart, strictly scoped to the target branch's supermarket prices
  pastCart.items.forEach((item) => {
    const prod = data.products.find(
      (p) => p.supermarketId === branch.supermarketId && p.barcode === item.barcode
    );
    if (!prod) return;

    const bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === prod.id);
    const effectivePrice = bp?.priceOverride ?? prod.basePrice;

    const existing = activeCart!.items.find((i) => i.barcode === item.barcode);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      activeCart!.items.push({
        id: `ci_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        productId: prod.id,
        barcode: prod.barcode,
        name: prod.name,
        category: prod.category,
        aisle: bp?.aisleOverride || prod.aisle || 'Aisle 1',
        shelf: bp?.shelfOverride || prod.shelf || 'Shelf A',
        aisleShelf: `${bp?.aisleOverride || prod.aisle || 'Aisle 1'}, ${bp?.shelfOverride || prod.shelf || 'Shelf A'}`,
        quantity: item.quantity,
        lockedPrice: effectivePrice,
        originalBasePrice: prod.basePrice,
        discount: 0,
        effectiveTotal: effectivePrice * item.quantity,
        scannedAt: new Date().toISOString(),
        verifiedByCashier: false,
      });
    }
  });

  recalculateCart(activeCart, branchId, data.promotions);
  db.save();

  res.json({ success: true, cart: activeCart });
});

// Favourites: Get and Toggle
app.get('/api/shopper/favourites', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const branchId = (req.query.branchId as string) || '';
  const data = db.getRaw();
  const userFavs = data.favourites?.[user.id] || [];

  const branch = data.branches.find((b) => b.id === branchId);
  const products = data.products
    .filter((p) => userFavs.includes(p.barcode))
    .map((p) => {
      let branchPrice = p.basePrice;
      let aisle = p.aisle;
      let shelf = p.shelf;
      if (branch) {
        const bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === p.id);
        if (bp?.priceOverride !== null && bp?.priceOverride !== undefined) {
          branchPrice = bp.priceOverride;
        }
        if (bp?.aisleOverride) aisle = bp.aisleOverride;
        if (bp?.shelfOverride) shelf = bp.shelfOverride;
      }
      return {
        ...p,
        aisle,
        shelf,
        aisleShelf: `${aisle}, ${shelf}`,
        effectivePrice: branchPrice,
        isFavourite: true,
      };
    });

  res.json({ barcodes: userFavs, products });
});

const handleToggleFavourite = (req: Request, res: Response) => {
  const user = (req as any).user as User;
  const { barcode, productId } = req.body || {};
  const data = db.getRaw();

  let targetBarcode = typeof barcode === 'string' ? barcode.trim() : '';
  if (!targetBarcode && typeof productId === 'string' && productId.trim()) {
    const matched = data.products.find((p) => p.id === productId.trim());
    if (matched) targetBarcode = matched.barcode;
  }
  if (!targetBarcode) return res.status(400).json({ error: 'Barcode required' });

  if (!data.favourites) data.favourites = {};
  if (!data.favourites[user.id]) data.favourites[user.id] = [];

  const index = data.favourites[user.id].indexOf(targetBarcode);
  let isFavourite = false;
  if (index !== -1) {
    data.favourites[user.id].splice(index, 1);
  } else {
    data.favourites[user.id].push(targetBarcode);
    isFavourite = true;
  }
  db.save();

  res.json({ success: true, isFavourite, favourites: data.favourites[user.id], barcodes: data.favourites[user.id] });
};

app.post('/api/shopper/favourites/toggle', requireAuth, handleToggleFavourite);
app.post('/api/shopper/favourites', requireAuth, handleToggleFavourite);

function generateListShareCode(existingLists: ShoppingList[]): string {
  const used = new Set(existingLists.map((l) => l.shareCode.toUpperCase()));
  for (let i = 0; i < 30; i++) {
    const code = `LIST-${crypto.randomInt(1000, 10000)}`;
    if (!used.has(code)) return code;
  }
  return `LIST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function enrichListItemFromBranch(
  rawItem: {
    barcode?: string;
    productName: string;
    name?: string;
    category?: string;
    quantity?: number;
    completed?: boolean;
    checked?: boolean;
    aisle?: string;
    shelf?: string;
    estimatedPrice?: number;
  },
  branchId: string | undefined,
  data: ReturnType<typeof db.getRaw>
) {
  const branch = branchId ? data.branches.find((b) => b.id === branchId) : undefined;
  let product: Product | undefined;
  if (rawItem.barcode) {
    product = branch
      ? data.products.find((p) => p.supermarketId === branch.supermarketId && p.barcode === rawItem.barcode)
      : data.products.find((p) => p.barcode === rawItem.barcode);
  } else if (branch && rawItem.productName) {
    const targetName = rawItem.productName.trim().toLowerCase();
    product = data.products.find(
      (p) => p.supermarketId === branch.supermarketId && p.name.trim().toLowerCase() === targetName
    );
  }
  const bp = branch && product
    ? data.branchProducts.find((b) => b.branchId === branch.id && b.productId === product!.id)
    : undefined;

  const resolvedAisle = (bp?.aisleOverride || product?.aisle || rawItem.aisle || '').trim();
  const resolvedShelf = (bp?.shelfOverride || product?.shelf || rawItem.shelf || '').trim();
  const resolvedCategory = (product?.category || rawItem.category || '').trim();

  return {
    id: `li_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    barcode: rawItem.barcode || product?.barcode,
    productName: product?.name || rawItem.productName || rawItem.name || 'Item',
    category: resolvedCategory || undefined,
    quantity: Math.max(1, Math.round(Number(rawItem.quantity) || 1)),
    completed: Boolean(rawItem.completed ?? rawItem.checked),
    aisle: resolvedAisle || undefined,
    shelf: resolvedShelf || undefined,
    estimatedPrice: bp?.priceOverride ?? product?.basePrice ?? rawItem.estimatedPrice ?? 0,
  };
}

// Shareable Shopping Lists (Owned or Joined Collaborator Lists)
// Optional ?branchId=<id> enriches each list item with live store availability & current branch price
app.get('/api/shopper/shopping-lists', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const branchId = typeof req.query.branchId === 'string' && req.query.branchId.trim() ? req.query.branchId.trim() : null;
  const data = db.getRaw();
  const lists = (data.shoppingLists || [])
    .filter((l) => l.userId === callerId || (Array.isArray(l.collaboratorIds) && l.collaboratorIds.includes(callerId)))
    .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());

  if (!branchId) {
    return res.json(lists);
  }

  const branch = data.branches.find((b) => b.id === branchId && b.isActive);
  if (!branch) {
    return res.json(lists);
  }
  const sm = data.supermarkets.find((s) => s.id === branch.supermarketId && s.status === 'active');
  if (!sm) {
    return res.json(lists);
  }

  const branchProductsList = data.products.filter((p) => p.supermarketId === branch.supermarketId);
  const enriched = lists.map((list) => ({
    ...list,
    items: list.items.map((item) => {
      const matched =
        (item.barcode
          ? branchProductsList.find((p) => p.barcode === item.barcode)
          : undefined) ||
        branchProductsList.find((p) => doesProductMatchListItem(item, p));
      if (!matched) {
        return {
          ...item,
          inStore: false,
          currentPriceKes: null,
          matchedBarcode: null,
          matchedProductName: null,
        };
      }
      const bp = data.branchProducts.find((b) => b.branchId === branch.id && b.productId === matched.id);
      const currentPriceKes = bp?.priceOverride ?? matched.basePrice;
      const inStock = (bp?.stock ?? 50) > 0;
      return {
        ...item,
        inStore: inStock,
        currentPriceKes,
        matchedBarcode: matched.barcode,
        matchedProductName: matched.name,
        aisle: item.aisle || bp?.aisleOverride || matched.aisle || '',
      };
    }),
  }));

  res.json(enriched);
});

// Create a Shared Shopping List (blank, from previous purchase, or from product history)
app.post('/api/shopper/shopping-lists', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const {
    title,
    canEdit = true,
    items = [],
    sourceCartId,
    selectedBarcodes,
    branchId,
    sourceType,
  } = req.body;
  const data = db.getRaw();
  if (!data.shoppingLists) data.shoppingLists = [];

  let resolvedItems: any[] = [];
  let resolvedTitle = typeof title === 'string' && title.trim() ? title.trim() : '';
  let resolvedSourceType: ShoppingList['sourceType'] = sourceType || 'blank';

  if (sourceCartId) {
    const pastCart = data.carts.find(
      (c) => c.id === sourceCartId && (c.shopperId === callerId || user?.role === 'admin')
    );
    if (!pastCart) {
      return res.status(404).json({ error: 'Previous purchase not found.' });
    }
    resolvedSourceType = 'previous_purchase';
    if (!resolvedTitle) {
      resolvedTitle = `Restock (${pastCart.shortCode})`;
    }
    resolvedItems = pastCart.items.map((it) =>
      enrichListItemFromBranch(
        {
          barcode: it.barcode,
          productName: it.name,
          quantity: it.quantity,
          aisle: it.aisle,
          shelf: it.shelf,
          estimatedPrice: it.lockedPrice,
        },
        branchId || pastCart.branchId,
        data
      )
    );
  } else if (Array.isArray(selectedBarcodes) && selectedBarcodes.length > 0) {
    resolvedSourceType = 'product_history';
    if (!resolvedTitle) {
      resolvedTitle = `History List (${new Date().toLocaleDateString()})`;
    }
    const barcodeSet = new Set(selectedBarcodes.map((b: any) => String(b).trim()).filter(Boolean));
    const pastCarts = data.carts.filter((c) => c.shopperId === callerId && (c.status === 'completed' || c.status === 'verified'));

    const matchedByBarcode = new Map<string, any>();
    for (const c of pastCarts) {
      for (const it of c.items) {
        if (barcodeSet.has(it.barcode) && !matchedByBarcode.has(it.barcode)) {
          matchedByBarcode.set(it.barcode, it);
        }
      }
    }

    for (const bc of barcodeSet) {
      const fromHistory = matchedByBarcode.get(bc);
      const fromCatalog = data.products.find((p) => p.barcode === bc);
      if (fromHistory) {
        resolvedItems.push(
          enrichListItemFromBranch(
            {
              barcode: bc,
              productName: fromHistory.name,
              quantity: 1,
              aisle: fromHistory.aisle,
              shelf: fromHistory.shelf,
              estimatedPrice: fromHistory.lockedPrice,
            },
            branchId,
            data
          )
        );
      } else if (fromCatalog) {
        resolvedItems.push(
          enrichListItemFromBranch(
            {
              barcode: bc,
              productName: fromCatalog.name,
              quantity: 1,
              aisle: fromCatalog.aisle,
              shelf: fromCatalog.shelf,
              estimatedPrice: fromCatalog.basePrice,
            },
            branchId,
            data
          )
        );
      }
    }
  } else {
    resolvedItems = (Array.isArray(items) ? items : []).map((it: any) =>
      enrichListItemFromBranch(
        {
          barcode: it.barcode,
          productName: it.productName || it.name || 'Item',
          quantity: it.quantity || 1,
          completed: Boolean(it.completed ?? it.checked),
          aisle: it.aisle,
          shelf: it.shelf,
          estimatedPrice: it.estimatedPrice,
        },
        branchId,
        data
      )
    );
  }

  const shareCode = generateListShareCode(data.shoppingLists);
  const newList: ShoppingList = {
    id: `list_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    userId: callerId,
    ownerName: user?.name || 'Guest Shopper',
    collaboratorIds: [],
    sourceType: resolvedSourceType,
    sourceCartId: sourceCartId || undefined,
    title: resolvedTitle || 'My Shopping List',
    shareCode,
    canEdit: Boolean(canEdit),
    items: resolvedItems,
    createdAt: new Date().toISOString(),
  };

  data.shoppingLists.unshift(newList);
  db.save();

  res.json(newList);
});

// Join a shared shopping list via shareCode
app.post('/api/shopper/shopping-lists/join', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { shareCode } = req.body;

  if (!shareCode || typeof shareCode !== 'string' || !shareCode.trim()) {
    return res.status(400).json({ error: 'Share code is required.' });
  }

  const cleanCode = shareCode.trim().toUpperCase();
  const data = db.getRaw();
  const list = (data.shoppingLists || []).find((l) => l.shareCode.toUpperCase() === cleanCode);
  if (!list) {
    return res.status(404).json({ error: 'Shared shopping list not found for that code.' });
  }

  if (list.userId !== callerId) {
    if (!Array.isArray(list.collaboratorIds)) list.collaboratorIds = [];
    if (!list.collaboratorIds.includes(callerId)) {
      list.collaboratorIds.push(callerId);
      db.save();
    }
  }

  res.json(list);
});

app.put('/api/shopper/shopping-lists/:id', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { title, items, canEdit } = req.body;
  const data = db.getRaw();
  const list = (data.shoppingLists || []).find((l) => l.id === req.params.id);
  if (!list) return res.status(404).json({ error: 'List not found' });

  const isOwner = list.userId === callerId;
  const isCollaborator = Array.isArray(list.collaboratorIds) && list.collaboratorIds.includes(callerId);

  if (!isOwner && !(list.canEdit && isCollaborator)) {
    return res.status(403).json({ error: 'You do not have permission to edit this list.' });
  }

  if (items !== undefined && !Array.isArray(items)) {
    return res.status(400).json({ error: 'Invalid shopping list items payload.' });
  }

  if (title !== undefined && isOwner && typeof title === 'string' && title.trim()) {
    list.title = title.trim().slice(0, 120);
  }
  if (items !== undefined && Array.isArray(items)) {
    list.items = items
      .slice(0, 200)
      .filter((it: any) => it && typeof it === 'object' && !Array.isArray(it))
      .map((it: any) => {
        const safeId =
          typeof it.id === 'string' && it.id.trim().length > 0
            ? it.id.trim().slice(0, 64)
            : `li_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const rawName =
          typeof it.productName === 'string'
            ? it.productName
            : typeof it.name === 'string'
            ? it.name
            : '';
        const safeProductName = rawName.trim().slice(0, 120) || 'Item';
        const safeBarcode =
          typeof it.barcode === 'string' && it.barcode.trim().length > 0
            ? it.barcode.trim().slice(0, 64)
            : undefined;
        const rawQty =
          typeof it.quantity === 'number' && Number.isFinite(it.quantity)
            ? it.quantity
            : typeof it.quantity === 'string' &&
              it.quantity.trim().length > 0 &&
              Number.isFinite(Number(it.quantity))
            ? Number(it.quantity)
            : 1;
        const safeQuantity = Math.min(999, Math.max(1, Math.round(rawQty)));
        const safeCompleted =
          typeof it.completed === 'boolean'
            ? it.completed
            : typeof it.checked === 'boolean'
            ? it.checked
            : false;
        const safeAisle =
          typeof it.aisle === 'string' && it.aisle.trim().length > 0
            ? it.aisle.trim().slice(0, 48)
            : undefined;
        const safeNote =
          typeof it.note === 'string' && it.note.trim().length > 0
            ? it.note.trim().slice(0, 200)
            : undefined;

        const sanitized: ShoppingListItem = {
          id: safeId,
          productName: safeProductName,
          ...(safeBarcode !== undefined ? { barcode: safeBarcode } : {}),
          quantity: safeQuantity,
          completed: safeCompleted,
          ...(safeAisle !== undefined ? { aisle: safeAisle } : {}),
          ...(safeNote !== undefined ? { note: safeNote } : {}),
        };
        return sanitized;
      });
  }
  if (canEdit !== undefined && isOwner && typeof canEdit === 'boolean') {
    list.canEdit = canEdit;
  }
  list.updatedAt = new Date().toISOString();
  db.save();

  res.json(list);
});

app.delete('/api/shopper/shopping-lists/:id', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const data = db.getRaw();
  if (!data.shoppingLists) data.shoppingLists = [];

  const idx = data.shoppingLists.findIndex((l) => l.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'List not found' });

  const list = data.shoppingLists[idx];
  if (list.userId !== callerId && user?.role !== 'admin') {
    return res.status(403).json({ error: 'Only the list creator can delete this shared list.' });
  }

  data.shoppingLists.splice(idx, 1);
  db.save();
  res.json({ success: true });
});

app.get('/api/shopper/shopping-lists/share/:shareCode', (req, res) => {
  const data = db.getRaw();
  const list = (data.shoppingLists || []).find((l) => l.shareCode.toUpperCase() === req.params.shareCode.toUpperCase());
  if (!list) return res.status(404).json({ error: 'Shopping list not found with this code' });
  res.json(list);
});

// Convert Shopping List into Active Cart
app.post('/api/shopper/shopping-lists/convert-to-cart', (req, res) => {
  const user = getAuthUser(req);
  const callerId = getShopperOrGuestId(req, user);
  const { listId, branchId } = req.body;
  if (!listId || !branchId) return res.status(400).json({ error: 'listId and branchId are required' });

  const data = db.getRaw();
  const list = (data.shoppingLists || []).find((l) => l.id === listId);
  if (!list) return res.status(404).json({ error: 'List not found' });

  const canUseList =
    list.userId === callerId || (Array.isArray(list.collaboratorIds) && list.collaboratorIds.includes(callerId));
  if (!canUseList && user?.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: You do not have access to this list.' });
  }

  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch) return res.status(404).json({ error: 'Branch not found' });

  let activeCart = data.carts.find(
    (c) => c.shopperId === callerId && c.branchId === branchId && (c.status === 'active' || c.status === 'locked')
  );

  if (!activeCart) {
    const defaultCap =
      user?.role === 'shopper' && typeof user.defaultBudgetKes === 'number' && user.defaultBudgetKes > 0
        ? user.defaultBudgetKes
        : null;
    activeCart = {
      id: `cart_${Date.now()}`,
      shortCode: generateShortCode(branchId),
      shopperId: callerId,
      shopperName: user?.name || 'Guest Shopper',
      shopperPhone: user?.phone || '',
      supermarketId: branch.supermarketId,
      branchId: branch.id,
      status: 'active',
      items: [],
      subtotal: 0,
      totalDiscount: 0,
      finalTotal: 0,
      budgetLimit: defaultCap,
      budgetSummary: computeBudgetSummary(0, defaultCap),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    data.carts.push(activeCart);
  }

  // Populate products
  let matchedCount = 0;
  list.items.forEach((item) => {
    let product: Product | undefined;
    if (item.barcode) {
      product = data.products.find((p) => p.supermarketId === branch.supermarketId && p.barcode === item.barcode);
    }
    if (!product) {
      product = data.products.find(
        (p) => p.supermarketId === branch.supermarketId && p.name.toLowerCase().includes(item.productName.toLowerCase())
      );
    }

    if (product) {
      matchedCount++;
      const bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === product!.id);
      const effectivePrice = bp?.priceOverride ?? product.basePrice;

      const existing = activeCart!.items.find((i) => i.barcode === product!.barcode);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        activeCart!.items.push({
          id: `ci_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
          productId: product.id,
          barcode: product.barcode,
          name: product.name,
          category: product.category,
          aisle: bp?.aisleOverride || product.aisle || 'Aisle 1',
          shelf: bp?.shelfOverride || product.shelf || 'Shelf A',
          aisleShelf: `${bp?.aisleOverride || product.aisle || 'Aisle 1'}, ${bp?.shelfOverride || product.shelf || 'Shelf A'}`,
          quantity: item.quantity,
          lockedPrice: effectivePrice,
          originalBasePrice: product.basePrice,
          discount: 0,
          effectiveTotal: effectivePrice * item.quantity,
          scannedAt: new Date().toISOString(),
          verifiedByCashier: false,
        });
      }
    }
  });

  recalculateCart(activeCart, branchId, data.promotions);
  db.save();

  res.json({
    success: true,
    matchedCount,
    cart: activeCart,
    expectedTotal: activeCart.finalTotal,
  });
});

// ==========================================
// 6. CASHIER VERIFICATION FLOW
// ==========================================

app.get('/api/cashier/lookup/:shortCode', requireAuth, (req, res) => {
  const user = (req as any).user as User;

  // Block shoppers completely
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden: Shoppers cannot access cashier verification.' });
  }

  // Verify staff permission
  if (user.role === 'staff' && !user.permissions?.verifyCarts) {
    return res.status(403).json({ error: 'Permission denied: Staff cannot verify carts.' });
  }

  const rawCode = req.params.shortCode.trim().toUpperCase();
  const data = db.getRaw();

  const matches = data.carts.filter(
    (c) => c.shortCode.toUpperCase() === rawCode || c.id.toUpperCase() === rawCode
  );
  if (matches.length === 0) {
    return res.status(404).json({ error: `No active cart found with code "${rawCode}".` });
  }

  const sortOpenFirst = (a: Cart, b: Cart) => {
    const aOpen = a.status !== 'completed' && a.status !== 'cancelled' ? 0 : 1;
    const bOpen = b.status !== 'completed' && b.status !== 'cancelled' ? 0 : 1;
    return aOpen - bOpen;
  };

  let cart: Cart | undefined;
  if (user.role === 'staff') {
    cart = matches.filter((c) => c.branchId === user.branchId).sort(sortOpenFirst)[0];
    if (!cart) {
      return res.status(403).json({ error: 'Forbidden: This cart belongs to a different branch.' });
    }
  } else if (user.role === 'owner') {
    cart = matches.filter((c) => c.supermarketId === user.supermarketId).sort(sortOpenFirst)[0];
    if (!cart) {
      return res.status(403).json({ error: 'Forbidden: This cart belongs to a different supermarket chain.' });
    }
  } else {
    cart = matches.sort(sortOpenFirst)[0];
  }

  const branch = data.branches.find((b) => b.id === cart.branchId);
  const supermarket = data.supermarkets.find((s) => s.id === cart.supermarketId);

  // Server-side Random Cart Audit draw: runs at most once per cart so repeated lookups do not re-roll
  if (cart.status !== 'completed' && cart.status !== 'cancelled' && !cart.auditDrawCompleted) {
    const auditEnabled = Boolean(supermarket?.randomCartAuditEnabled);
    const rawPct = supermarket?.randomCartAuditPercent;
    const pct =
      typeof rawPct === 'number' && Number.isFinite(rawPct)
        ? Math.max(0, Math.min(50, Math.round(rawPct)))
        : 10;
    const isSelected = auditEnabled && pct > 0 ? crypto.randomInt(0, 100) < pct : false;
    cart.auditDrawCompleted = true;
    cart.auditSelected = isSelected;
    if (isSelected) {
      logAudit(
        user,
        'CART_AUDIT_SELECTED',
        'cart',
        cart.id,
        `Cart ${cart.shortCode} selected for random physical audit (${pct}%)`,
        cart.supermarketId,
        cart.branchId
      );
    }
    db.save();
  }

  res.json({
    cart,
    branch,
    supermarket: supermarket ? sanitizeSupermarketPublic(supermarket) : undefined,
    isOfflineCreated: Boolean(cart.isOfflineCreated),
    syncedAt: cart.syncedAt,
  });
});

app.post('/api/cashier/toggle-check', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (user.role === 'staff' && !user.permissions?.verifyCarts) {
    return res.status(403).json({ error: 'Permission denied: Staff cannot verify carts.' });
  }

  const { cartId, itemId, checked } = req.body;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (user.role === 'staff' && cart.branchId !== user.branchId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another branch.' });
  }
  if (user.role === 'owner' && cart.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another supermarket.' });
  }

  if (cart.status === 'completed') {
    return res.status(400).json({ error: 'Cart is already completed' });
  }

  const item = cart.items.find((i) => i.id === itemId);
  if (!item) return res.status(404).json({ error: 'Item not in cart' });

  item.verifiedByCashier = checked;
  db.save();
  res.json({ success: true, cart });
});

app.post('/api/cashier/flag', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (user.role === 'staff' && !user.permissions?.verifyCarts) {
    return res.status(403).json({ error: 'Permission denied: Staff cannot flag carts.' });
  }

  const { cartId, reason } = req.body;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (user.role === 'staff' && cart.branchId !== user.branchId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another branch.' });
  }
  if (user.role === 'owner' && cart.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another supermarket.' });
  }

  if (cart.status === 'completed') {
    return res.status(400).json({ error: 'Cart is already completed' });
  }

  cart.status = 'flagged';
  cart.mismatchNotes = reason;
  cart.updatedAt = new Date().toISOString();

  // Reverse any loyalty points previously earned on this cart
  const reversedPts = reversePointsForCart(
    data,
    cart,
    user,
    `Cart ${cart.shortCode} flagged: ${reason || 'Mismatch reported'}`
  );

  const branch = data.branches.find((b) => b.id === cart.branchId);
  const firstItem = cart.items[0];
  recordProductIssue(data, {
    supermarketId: cart.supermarketId,
    branchId: cart.branchId,
    branchName: branch?.name,
    issueType: 'cashier_flag',
    barcode: firstItem?.barcode || cart.shortCode,
    productId: firstItem?.productId,
    productName: firstItem ? `${firstItem.name} (Cart ${cart.shortCode})` : `Cart ${cart.shortCode}`,
    detail: reason || `Cart ${cart.shortCode} flagged by cashier ${user.name}`,
  });

  logAudit(
    user,
    'CART_FLAGGED',
    'cart',
    cart.id,
    `Cart ${cart.shortCode} flagged for mismatch: ${reason}${reversedPts > 0 ? ` (reversed ${reversedPts} pts)` : ''}`,
    cart.supermarketId,
    cart.branchId
  );
  db.save();

  res.json({ success: true, cart, reversedPoints: reversedPts });
});

app.post('/api/cashier/audit', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden: Shoppers cannot record till audits.' });
  }
  if (user.role === 'staff' && !user.permissions?.verifyCarts) {
    return res.status(403).json({ error: 'Permission denied: Staff cannot record cart audits.' });
  }

  const { cartId, result, missingCount, extraCount, note } = req.body || {};
  if (!cartId || typeof cartId !== 'string') {
    return res.status(400).json({ error: 'cartId is required.' });
  }
  if (result !== 'matches' && result !== 'missing' && result !== 'extra') {
    return res.status(400).json({ error: 'Audit result must be "matches", "missing", or "extra".' });
  }

  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (user.role === 'staff' && cart.branchId !== user.branchId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another branch.' });
  }
  if (user.role === 'owner' && cart.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another supermarket.' });
  }
  if (cart.status === 'completed' || cart.status === 'cancelled') {
    return res.status(400).json({ error: `Cart is already ${cart.status}` });
  }

  let parsedMissing: number | null = 0;
  let parsedExtra: number | null = 0;

  if (result === 'missing') {
    const n = Number(missingCount);
    if (!Number.isInteger(n) || n < 1 || n > 999) {
      return res.status(400).json({ error: 'Enter how many items are missing (integer 1 to 999).' });
    }
    parsedMissing = n;
    parsedExtra = 0;
  } else if (result === 'extra') {
    const n = Number(extraCount ?? missingCount ?? 1);
    if (!Number.isInteger(n) || n < 1 || n > 999) {
      return res.status(400).json({ error: 'Enter how many extra items were found (integer 1 to 999).' });
    }
    parsedExtra = n;
    parsedMissing = 0;
  }

  const cleanNote = sanitizePlainText(note, 200);
  const nowIso = new Date().toISOString();

  cart.auditDrawCompleted = true;
  if (typeof cart.auditSelected !== 'boolean') {
    cart.auditSelected = true;
  }
  cart.auditResult = result;
  cart.auditMissingCount = parsedMissing;
  cart.auditExtraCount = parsedExtra;
  cart.auditNote = cleanNote || null;
  cart.auditRecordedAt = nowIso;
  cart.auditRecordedByStaffId = user.id;
  cart.auditRecordedByStaffName = user.name;
  cart.updatedAt = nowIso;

  const summaryDesc =
    result === 'matches'
      ? 'Matches'
      : result === 'missing'
      ? `Items missing (${parsedMissing})`
      : `Items extra (${parsedExtra})`;

  logAudit(
    user,
    'CART_AUDIT_RECORDED',
    'cart',
    cart.id,
    `Audit result for ${cart.shortCode}: ${summaryDesc}${cleanNote ? ` — ${cleanNote}` : ''}`,
    cart.supermarketId,
    cart.branchId
  );
  db.save();

  return res.json({ success: true, cart });
});

app.post('/api/cashier/verify', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (user.role === 'staff' && !user.permissions?.verifyCarts) {
    return res.status(403).json({ error: 'Permission denied: Staff cannot verify carts.' });
  }

  const { cartId } = req.body;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (user.role === 'staff' && cart.branchId !== user.branchId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another branch.' });
  }
  if (user.role === 'owner' && cart.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another supermarket.' });
  }

  if (
    cart.status === 'completed' ||
    cart.status === 'verified' ||
    cart.status === 'cancelled' ||
    cart.status === 'flagged'
  ) {
    return res.status(400).json({ error: `Cart is already ${cart.status}` });
  }

  if (cart.auditSelected && !cart.auditResult) {
    return res.status(400).json({
      error: 'Random cart audit check is required before verification can complete.',
    });
  }

  const { verifiedCart, pointsEarned } = db.transaction((txData) => {
    const txCart = txData.carts.find((c) => c.id === cartId)!;
    txCart.status = 'verified';
    txCart.verifiedByStaffId = user.id;
    txCart.verifiedAt = new Date().toISOString();
    txCart.sharedInviteCode = null;
    txCart.sharedInviteExpiresAt = null;
    txCart.updatedAt = new Date().toISOString();

    // Re-evaluate cart totals (keeps applied coupon exact on verification)
    recalculateCart(txCart, txCart.branchId, txData.promotions, txData.coupons || []);

    // Award Loyalty Points strictly on cashier verification (or hold on audit mismatch until confirmed)
    const earned = awardPointsForVerifiedCart(txData, txCart, user);

    // Idempotently record coupon redemption stats ONLY once cashier verifies the cart
    if (txCart.appliedCouponCode && !txCart.couponRedemptionApplied) {
      const appliedCoupon = (txData.coupons || []).find(
        (c) =>
          (txCart.couponId && c.id === txCart.couponId) ||
          (c.supermarketId === txCart.supermarketId && c.code === txCart.appliedCouponCode)
      );
      if (appliedCoupon) {
        const couponPtsCredited = Math.min(txCart.couponBonusPoints || 0, earned);
        appliedCoupon.usedCount = (appliedCoupon.usedCount || 0) + 1;
        appliedCoupon.totalSavingKes = (appliedCoupon.totalSavingKes || 0) + (txCart.couponDiscountKes || 0);
        appliedCoupon.totalBonusPointsGiven = (appliedCoupon.totalBonusPointsGiven || 0) + couponPtsCredited;
        if (!appliedCoupon.redemptionsByShopper || typeof appliedCoupon.redemptionsByShopper !== 'object') {
          appliedCoupon.redemptionsByShopper = {};
        }
        appliedCoupon.redemptionsByShopper[txCart.shopperId] =
          (appliedCoupon.redemptionsByShopper[txCart.shopperId] || 0) + 1;
        appliedCoupon.updatedAt = new Date().toISOString();
        txCart.couponRedemptionApplied = true;
      }
    }

    logAudit(
      user,
      'CART_VERIFIED',
      'cart',
      txCart.id,
      `Cart ${txCart.shortCode} verified by ${user.name}${earned > 0 ? ` (+${earned} loyalty pts)` : ''}${
        txCart.loyaltyHoldStatus === 'held' ? ' [loyalty points held pending audit confirmation]' : ''
      }${txCart.appliedCouponCode ? ` [Coupon ${txCart.appliedCouponCode}]` : ''}`,
      txCart.supermarketId,
      txCart.branchId
    );

    return { verifiedCart: txCart, pointsEarned: earned };
  });

  res.json({
    success: true,
    cart: verifiedCart,
    loyaltyPointsEarned: pointsEarned,
    loyaltyHoldStatus: verifiedCart.loyaltyHoldStatus || 'none',
  });
});

app.post('/api/cashier/complete', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden: Shoppers cannot complete checkouts.' });
  }
  if (user.role === 'staff' && !user.permissions?.verifyCarts) {
    return res.status(403).json({ error: 'Permission denied: Staff cannot complete checkouts.' });
  }

  const { cartId } = req.body;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === cartId);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  if (user.role === 'staff' && cart.branchId !== user.branchId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another branch.' });
  }
  if (user.role === 'owner' && cart.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cart belongs to another supermarket.' });
  }

  // Idempotency: return clear 400 error if already completed or cancelled
  if (cart.status === 'completed') {
    return res.status(400).json({ error: 'Cart is already completed' });
  }
  if (cart.status === 'cancelled') {
    return res.status(400).json({ error: 'Cart is cancelled' });
  }
  if (cart.auditSelected && !cart.auditResult) {
    return res.status(400).json({
      error: 'Random cart audit check is required before checkout completion.',
    });
  }
  if (cart.status !== 'verified') {
    return res.status(400).json({
      error: 'Unverified carts cannot be completed or earn loyalty points. Verify the cart at the till first.',
    });
  }

  const { completedCart, pointsEarned } = db.transaction((txData) => {
    const txCart = txData.carts.find((c) => c.id === cartId)!;
    txCart.status = 'completed';
    txCart.updatedAt = new Date().toISOString();

    // Deduct branch stock atomically alongside checkout status and loyalty ledger
    txCart.items.forEach((item) => {
      const bp = txData.branchProducts.find(
        (b) => b.branchId === txCart.branchId && b.productId === item.productId
      );
      if (bp) {
        bp.stock = Math.max(0, bp.stock - item.quantity);
      }
    });

    // Never double-award points on completion; verify already awarded or held idempotently
    const earned = awardPointsForVerifiedCart(txData, txCart, user);

    logAudit(
      user,
      'CART_COMPLETED',
      'cart',
      txCart.id,
      `Cart ${txCart.shortCode} checkout finalized at till${(txCart.loyaltyPointsEarned || 0) > 0 ? ` (${txCart.loyaltyPointsEarned} loyalty pts)` : ''}`,
      txCart.supermarketId,
      txCart.branchId
    );
    return { completedCart: txCart, pointsEarned: earned };
  });

  // Record privacy-respecting cart completion timing (first scan -> till completion, zero PII)
  const firstScanTs = completedCart.items.reduce<number>((earliest, item) => {
    const t = Date.parse(item.scannedAt || '');
    if (Number.isFinite(t) && t < earliest) return t;
    return earliest;
  }, Date.parse(completedCart.createdAt) || Date.now());
  const completedTs = Date.parse(completedCart.updatedAt) || Date.now();
  const durationMs = Math.max(0, completedTs - firstScanTs);
  db.recordPilotEvent({
    supermarketId: completedCart.supermarketId,
    branchId: completedCart.branchId,
    eventType: 'cart_completed',
    durationMs,
    createdAt: completedCart.updatedAt,
  });

  res.json({
    success: true,
    cart: completedCart,
    loyaltyPointsEarned: completedCart.loyaltyPointsEarned || pointsEarned || 0,
    loyaltyHoldStatus: completedCart.loyaltyHoldStatus || 'none',
  });
});

// Cashier or Owner confirms and releases held loyalty points after resolving an audit mismatch
app.post(
  ['/api/cashier/cart-audits/:cartId/confirm-loyalty', '/api/owner/cart-audits/:cartId/confirm-loyalty'],
  requireAuth,
  (req, res) => {
    const user = (req as any).user as User;
    const isOwnerRoute = req.path.includes('/api/owner/');
    if (user.role === 'shopper') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (isOwnerRoute && user.role !== 'owner' && user.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: Only store owner or admin can confirm via owner endpoint.' });
    }
    if (user.role === 'staff' && !user.permissions?.verifyCarts) {
      return res.status(403).json({ error: 'Permission denied: Staff cannot confirm loyalty holds.' });
    }

    const data = db.getRaw();
    const cart = data.carts.find((c) => c.id === req.params.cartId);
    if (!cart) return res.status(404).json({ error: 'Cart not found' });

    if (user.role === 'staff' && cart.branchId !== user.branchId) {
      return res.status(403).json({ error: 'Forbidden: Cart belongs to another branch.' });
    }
    if (user.role === 'owner' && cart.supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Cart belongs to another supermarket.' });
    }

    if (cart.loyaltyHoldStatus !== 'held') {
      return res.status(400).json({ error: 'No held loyalty points pending confirmation on this cart.' });
    }

    const releasedPoints = releaseHeldLoyaltyPointsForCart(data, cart, user);
    db.save();

    return res.json({
      success: true,
      cart,
      pointsReleased: releasedPoints,
      loyaltyHoldStatus: cart.loyaltyHoldStatus,
    });
  }
);

// ==========================================
// 7. OWNER & STAFF MANAGEMENT & PERMISSIONS
// ==========================================

function normalizeAuditPercentValue(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.min(50, Math.round(raw)));
  }
  return 10;
}

app.get('/api/owner/overview', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'owner' && req.query.supermarketId && req.query.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot access overview for another supermarket.' });
  }
  const supermarketId = user.role === 'admin' ? (req.query.supermarketId as string) : user.supermarketId;
  const data = db.getRaw();

  const supermarket = data.supermarkets.find((s) => s.id === supermarketId);
  if (!supermarket) return res.status(404).json({ error: 'Supermarket not found' });

  const branches = data.branches.filter((b) => b.supermarketId === supermarketId);
  const staff = data.users.filter((u) => u.supermarketId === supermarketId && u.role === 'staff');
  const products = data.products.filter((p) => p.supermarketId === supermarketId);
  const promotions = data.promotions.filter((p) => p.supermarketId === supermarketId);
  const auditLogs = data.auditLogs.filter((l) => l.supermarketId === supermarketId).slice(0, 50);

  let lowStockCount = 0;
  branches.forEach((branch) => {
    products.forEach((p) => {
      const bp = data.branchProducts.find((b) => b.branchId === branch.id && b.productId === p.id);
      const stock = bp?.stock ?? 0;
      const thresh = bp?.lowStockThresholdOverride ?? p.lowStockThreshold ?? 10;
      if (stock <= thresh) lowStockCount++;
    });
  });

  res.json({
    supermarket: sanitizeSupermarketPublic(supermarket),
    auditSettings: {
      randomCartAuditEnabled: Boolean(supermarket.randomCartAuditEnabled),
      randomCartAuditPercent: normalizeAuditPercentValue(supermarket.randomCartAuditPercent),
    },
    branches,
    staff,
    productsCount: products.length,
    promotionsCount: promotions.length,
    lowStockCount,
    auditLogs,
  });
});

app.get('/api/owner/audit-settings', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'owner' && req.query.supermarketId && req.query.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const smId = user.role === 'admin' ? String(req.query.supermarketId || '') : user.supermarketId;
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === smId);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });
  return res.json({
    randomCartAuditEnabled: Boolean(sm.randomCartAuditEnabled),
    randomCartAuditPercent: normalizeAuditPercentValue(sm.randomCartAuditPercent),
  });
});

app.put('/api/owner/audit-settings', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const { supermarketId, enabled, percent } = req.body || {};
  if (user.role === 'owner' && supermarketId && supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot update audit settings for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? supermarketId : user.supermarketId;
  if (!targetSmId || !canAccessSupermarket(user, targetSmId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === targetSmId);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });

  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be a boolean.' });
  }
  const pctNum = Number(percent);
  if (!Number.isInteger(pctNum) || pctNum < 0 || pctNum > 50) {
    return res.status(400).json({ error: 'Audit percentage must be an integer between 0 and 50.' });
  }

  sm.randomCartAuditEnabled = enabled;
  sm.randomCartAuditPercent = pctNum;

  logAudit(
    user,
    'AUDIT_SETTINGS_UPDATED',
    'supermarket',
    sm.id,
    `Updated random cart audit: ${enabled ? 'ON' : 'OFF'} at ${pctNum}%`,
    sm.id,
    null
  );
  db.save();

  return res.json({
    randomCartAuditEnabled: sm.randomCartAuditEnabled,
    randomCartAuditPercent: sm.randomCartAuditPercent,
  });
});

function computeOwnerCartAuditReport(
  data: ReturnType<typeof db.getRaw>,
  sm: Supermarket,
  branchIdFilter?: string | null
): OwnerCartAuditReport {
  const smBranches = data.branches.filter((b) => b.supermarketId === sm.id);
  const branchNameById = new Map(smBranches.map((b) => [b.id, b.name]));
  const auditedCarts = data.carts
    .filter(
      (c) =>
        c.supermarketId === sm.id &&
        c.auditSelected &&
        c.auditResult &&
        (!branchIdFilter || c.branchId === branchIdFilter)
    )
    .sort(
      (a, b) =>
        new Date(b.auditRecordedAt || b.updatedAt).getTime() -
        new Date(a.auditRecordedAt || a.updatedAt).getTime()
    );

  let matchesCount = 0;
  let missingCount = 0;
  let extraCount = 0;
  let heldLoyaltyCount = 0;

  const branchBuckets = new Map<
    string,
    { branchId: string; branchName: string; auditedCount: number; matchCount: number; missingCount: number; extraCount: number }
  >();
  for (const br of smBranches) {
    if (!branchIdFilter || br.id === branchIdFilter) {
      branchBuckets.set(br.id, {
        branchId: br.id,
        branchName: br.name,
        auditedCount: 0,
        matchCount: 0,
        missingCount: 0,
        extraCount: 0,
      });
    }
  }

  const cashierBuckets = new Map<
    string,
    { staffId: string; cashierName: string; branchId: string; branchName: string; auditedCount: number; matchCount: number; missingCount: number; extraCount: number }
  >();

  const dateBuckets = new Map<string, { date: string; auditedCount: number; matchCount: number; mismatchCount: number }>();

  for (const c of auditedCarts) {
    const isMatch = c.auditResult === 'matches';
    const isMissing = c.auditResult === 'missing';
    const isExtra = c.auditResult === 'extra';
    if (isMatch) matchesCount += 1;
    if (isMissing) missingCount += 1;
    if (isExtra) extraCount += 1;
    if (c.loyaltyHoldStatus === 'held') heldLoyaltyCount += 1;

    const brName = branchNameById.get(c.branchId) || 'Branch';
    const bBucket = branchBuckets.get(c.branchId) || {
      branchId: c.branchId,
      branchName: brName,
      auditedCount: 0,
      matchCount: 0,
      missingCount: 0,
      extraCount: 0,
    };
    bBucket.auditedCount += 1;
    if (isMatch) bBucket.matchCount += 1;
    if (isMissing) bBucket.missingCount += 1;
    if (isExtra) bBucket.extraCount += 1;
    branchBuckets.set(c.branchId, bBucket);

    const staffId = c.auditRecordedByStaffId || c.verifiedByStaffId || 'unknown';
    const cashierUser = data.users.find((u) => u.id === staffId);
    const cashierName = c.auditRecordedByStaffName || cashierUser?.name || 'Cashier';
    const cashierKey = `${staffId}::${c.branchId}`;
    const cBucket = cashierBuckets.get(cashierKey) || {
      staffId,
      cashierName,
      branchId: c.branchId,
      branchName: brName,
      auditedCount: 0,
      matchCount: 0,
      missingCount: 0,
      extraCount: 0,
    };
    cBucket.auditedCount += 1;
    if (isMatch) cBucket.matchCount += 1;
    if (isMissing) cBucket.missingCount += 1;
    if (isExtra) cBucket.extraCount += 1;
    cashierBuckets.set(cashierKey, cBucket);

    const dayKey = (c.auditRecordedAt || c.updatedAt || c.createdAt).slice(0, 10);
    const dBucket = dateBuckets.get(dayKey) || {
      date: dayKey,
      auditedCount: 0,
      matchCount: 0,
      mismatchCount: 0,
    };
    dBucket.auditedCount += 1;
    if (isMatch) dBucket.matchCount += 1;
    else dBucket.mismatchCount += 1;
    dateBuckets.set(dayKey, dBucket);
  }

  const cartsAudited = auditedCarts.length;
  const mismatchCount = missingCount + extraCount;
  const matchRatePct = cartsAudited > 0 ? Math.round((matchesCount / cartsAudited) * 1000) / 10 : 0;

  return {
    settings: {
      randomCartAuditEnabled: Boolean(sm.randomCartAuditEnabled),
      randomCartAuditPercent: normalizeAuditPercentValue(sm.randomCartAuditPercent),
    },
    kpis: {
      cartsAudited,
      matchesCount,
      missingCount,
      extraCount,
      mismatchCount,
      matchRatePct,
      heldLoyaltyCount,
    },
    perBranch: Array.from(branchBuckets.values()).map((b) => ({
      ...b,
      mismatchCount: b.missingCount + b.extraCount,
      matchRatePct: b.auditedCount > 0 ? Math.round((b.matchCount / b.auditedCount) * 1000) / 10 : 0,
    })),
    perCashier: Array.from(cashierBuckets.values()).map((c) => ({
      ...c,
      mismatchCount: c.missingCount + c.extraCount,
    })),
    trendOverTime: Array.from(dateBuckets.values()).sort((a, b) => a.date.localeCompare(b.date)),
    recentAudits: auditedCarts.slice(0, 50).map((c) => ({
      cartId: c.id,
      shortCode: c.shortCode,
      branchId: c.branchId,
      branchName: branchNameById.get(c.branchId) || 'Branch',
      status: c.status,
      auditResult: (c.auditResult || 'matches') as 'matches' | 'missing' | 'extra',
      missingCount: typeof c.auditMissingCount === 'number' ? c.auditMissingCount : null,
      extraCount: typeof c.auditExtraCount === 'number' ? c.auditExtraCount : null,
      note: c.auditNote || '',
      auditedAt: c.auditRecordedAt || c.updatedAt,
      cashierName: c.auditRecordedByStaffName || 'Cashier',
      loyaltyHoldStatus: (c.loyaltyHoldStatus || 'none') as 'none' | 'held' | 'released',
      loyaltyHeldPoints: c.loyaltyHeldPoints || 0,
    })),
  };
}

app.get('/api/owner/cart-audits', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const reqSmId = typeof req.query.supermarketId === 'string' ? req.query.supermarketId : undefined;
  const branchId = typeof req.query.branchId === 'string' && req.query.branchId ? req.query.branchId : null;

  if (user.role === 'owner' && reqSmId && reqSmId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot access audit reports for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? reqSmId : user.supermarketId;
  if (!targetSmId) return res.status(400).json({ error: 'supermarketId is required' });

  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === targetSmId);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });

  if (branchId) {
    const branch = data.branches.find((b) => b.id === branchId && b.supermarketId === sm.id);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
  }

  return res.json(computeOwnerCartAuditReport(data, sm, branchId));
});

app.get('/api/owner/cart-audits/csv', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const reqSmId = typeof req.query.supermarketId === 'string' ? req.query.supermarketId : undefined;
  const branchId = typeof req.query.branchId === 'string' && req.query.branchId ? req.query.branchId : null;

  if (user.role === 'owner' && reqSmId && reqSmId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const targetSmId = user.role === 'admin' ? reqSmId : user.supermarketId;
  if (!targetSmId) return res.status(400).json({ error: 'supermarketId is required' });

  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === targetSmId);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });

  if (branchId) {
    const branch = data.branches.find((b) => b.id === branchId && b.supermarketId === sm.id);
    if (!branch) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
  }

  const report = computeOwnerCartAuditReport(data, sm, branchId);
  const safeCell = (raw: unknown) => {
    const str = String(raw ?? '');
    const trimmed = str.trimStart();
    const guarded =
      trimmed.startsWith('=') ||
      trimmed.startsWith('+') ||
      trimmed.startsWith('-') ||
      trimmed.startsWith('@') ||
      trimmed.startsWith('\t') ||
      trimmed.startsWith('\r')
        ? `'${str}`
        : str;
    return `"${guarded.replace(/"/g, '""')}"`;
  };

  const lines: string[] = [
    'section,label,branch,audited_count,matches_count,missing_count,extra_count,mismatch_count,match_rate_pct',
    [
      safeCell('summary'),
      safeCell(sm.name),
      safeCell(branchId || 'All branches'),
      report.kpis.cartsAudited,
      report.kpis.matchesCount,
      report.kpis.missingCount,
      report.kpis.extraCount,
      report.kpis.mismatchCount,
      report.kpis.matchRatePct,
    ].join(','),
  ];

  for (const br of report.perBranch) {
    lines.push(
      [
        safeCell('branch'),
        safeCell(br.branchName),
        safeCell(br.branchName),
        br.auditedCount,
        br.matchCount,
        br.missingCount,
        br.extraCount,
        br.mismatchCount,
        br.matchRatePct,
      ].join(',')
    );
  }

  for (const cs of report.perCashier) {
    lines.push(
      [
        safeCell('cashier'),
        safeCell(cs.cashierName),
        safeCell(cs.branchName),
        cs.auditedCount,
        cs.matchCount,
        cs.missingCount,
        cs.extraCount,
        cs.mismatchCount,
        cs.auditedCount > 0 ? Math.round((cs.matchCount / cs.auditedCount) * 1000) / 10 : 0,
      ].join(',')
    );
  }

  for (const td of report.trendOverTime) {
    lines.push(
      [
        safeCell('daily_trend'),
        safeCell(td.date),
        safeCell(branchId || 'All branches'),
        td.auditedCount,
        td.matchCount,
        0,
        0,
        td.mismatchCount,
        td.auditedCount > 0 ? Math.round((td.matchCount / td.auditedCount) * 1000) / 10 : 0,
      ].join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="cart_audit_report.csv"');
  return res.send(lines.join('\n'));
});

app.post('/api/owner/branches', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const {
    supermarketId,
    name,
    code,
    address,
    streetAddress,
    city,
    latitude,
    longitude,
    accuracy,
    locationAccuracyM,
    locationSource,
    locationCapturedAt,
    phone,
  } = req.body || {};
  if (user.role === 'owner' && supermarketId && supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot create branches for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? supermarketId : user.supermarketId;
  if (!targetSmId || !canAccessSupermarket(user, targetSmId)) {
    return res.status(403).json({ error: 'Forbidden: Cannot create branch for this supermarket.' });
  }

  if (!name || !code) return res.status(400).json({ error: 'Name and branch code are required' });

  const hasLat = latitude !== undefined && latitude !== null && latitude !== '';
  const hasLng = longitude !== undefined && longitude !== null && longitude !== '';
  let validGeo: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    source: 'device' | 'manual';
    timestamp: string;
  } | null = null;

  if (hasLat || hasLng) {
    if (!hasLat || !hasLng) {
      return res.status(400).json({ error: 'Both latitude and longitude are required when providing coordinates.' });
    }
    const geoRes = validateGeoCoordinatesInput({
      latitude,
      longitude,
      accuracy: locationAccuracyM ?? accuracy,
      source: locationSource,
      timestamp: locationCapturedAt,
    });
    if (!geoRes.valid) {
      return res.status(400).json({ error: (geoRes as { valid: false; error: string }).error });
    }
    validGeo = {
      latitude: geoRes.latitude,
      longitude: geoRes.longitude,
      accuracy: geoRes.accuracy,
      source: geoRes.source,
      timestamp: geoRes.timestamp,
    };
  }

  const cleanStreet = sanitizePlainText(streetAddress, 180);
  const cleanCity = sanitizePlainText(city, 100) || 'Nairobi';
  const cleanAddress = sanitizePlainText(address, 180) || [cleanStreet, cleanCity].filter(Boolean).join(', ') || 'Commercial District';

  const data = db.getRaw();
  const newBranch: Branch = {
    id: `br_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
    supermarketId: targetSmId,
    name: sanitizePlainText(name, 120),
    code: sanitizePlainText(code, 20).toUpperCase(),
    address: cleanAddress,
    streetAddress: cleanStreet || undefined,
    city: cleanCity,
    latitude: validGeo ? validGeo.latitude : null,
    longitude: validGeo ? validGeo.longitude : null,
    locationAccuracyM: validGeo ? validGeo.accuracy : null,
    locationSource: validGeo ? validGeo.source : null,
    locationCapturedAt: validGeo ? validGeo.timestamp : null,
    locationVerified: Boolean(validGeo),
    phone: sanitizePlainText(phone, 30) || '+254700000000',
    isActive: true,
  };

  data.branches.push(newBranch);

  // Initialize branch products for all existing catalogue items
  const smProducts = data.products.filter((p) => p.supermarketId === targetSmId);
  smProducts.forEach((p) => {
    data.branchProducts.push({
      id: `bp_${newBranch.id}_${p.id}`,
      branchId: newBranch.id,
      productId: p.id,
      priceOverride: null,
      stock: 50,
      lowStockThresholdOverride: null,
      aisleOverride: null,
      shelfOverride: null,
    });
  });

  logAudit(user, 'BRANCH_CREATED', 'branch', newBranch.id, `Created branch ${newBranch.name} (${newBranch.code})`, targetSmId, newBranch.id);
  db.save();

  res.json(newBranch);
});

// Owner can update branch location and full branch Store Info within their own supermarket chain (staff cannot edit)
app.put(
  ['/api/owner/branches/:branchId', '/api/owner/branches/:branchId/location', '/api/owner/branches/:branchId/info'],
  requireAuth,
  requireRole(['owner', 'admin']),
  (req, res) => {
    const user = (req as any).user as User;
    const data = db.getRaw();
    const branch = data.branches.find((b) => b.id === req.params.branchId);
    if (!branch) return res.status(404).json({ error: 'Branch not found' });

    if (!canAccessSupermarket(user, branch.supermarketId)) {
      return res.status(403).json({ error: 'Forbidden: Cannot edit branches for another supermarket.' });
    }

    const {
      name,
      address,
      streetAddress,
      city,
      phone,
      clearLocation,
      latitude,
      longitude,
      accuracy,
      locationAccuracyM,
      locationSource,
      locationCapturedAt,
      openingHours,
      holidayClosures,
      services,
      noticeEn,
      noticeSw,
    } = req.body || {};

    if (clearLocation === true) {
      branch.latitude = null;
      branch.longitude = null;
      branch.locationAccuracyM = null;
      branch.locationSource = null;
      branch.locationCapturedAt = null;
      branch.locationVerified = false;
    } else {
      const hasLat = latitude !== undefined && latitude !== null && latitude !== '';
      const hasLng = longitude !== undefined && longitude !== null && longitude !== '';
      if (hasLat || hasLng) {
        if (!hasLat || !hasLng) {
          return res.status(400).json({ error: 'Both latitude and longitude are required when updating location.' });
        }
        const geoRes = validateGeoCoordinatesInput({
          latitude,
          longitude,
          accuracy: locationAccuracyM ?? accuracy,
          source: locationSource,
          timestamp: locationCapturedAt,
        });
        if (!geoRes.valid) {
          return res.status(400).json({ error: (geoRes as { valid: false; error: string }).error });
        }
        branch.latitude = geoRes.latitude;
        branch.longitude = geoRes.longitude;
        branch.locationAccuracyM = geoRes.accuracy;
        branch.locationSource = geoRes.source;
        branch.locationCapturedAt = geoRes.timestamp;
        branch.locationVerified = true;
      }
    }

    if (openingHours !== undefined) {
      if (!openingHours || typeof openingHours !== 'object' || Array.isArray(openingHours)) {
        return res.status(400).json({ error: 'openingHours must be a weekday schedule object.' });
      }
      const nextHours: BranchOpeningHours = {};
      for (const day of WEEKDAY_ORDER) {
        const entry = (openingHours as Record<string, any>)[day];
        if (!entry) continue;
        if (typeof entry !== 'object') {
          return res.status(400).json({ error: `Invalid opening hours entry for ${day}.` });
        }
        const closed = Boolean(entry.closed);
        const open = sanitizePlainText(entry.open, 10) || '08:00';
        const close = sanitizePlainText(entry.close, 10) || '21:00';
        if (!closed && (!isValidTime24h(open) || !isValidTime24h(close))) {
          return res.status(400).json({
            error: `Invalid opening or closing time for ${day}. Use 24-hour HH:MM format.`,
          });
        }
        nextHours[day as WeekdayKey] = { open, close, closed };
      }
      branch.openingHours = nextHours;
    }

    if (holidayClosures !== undefined) {
      if (!Array.isArray(holidayClosures)) {
        return res.status(400).json({ error: 'holidayClosures must be an array.' });
      }
      if (holidayClosures.length > 30) {
        return res.status(400).json({ error: 'Too many holiday closure entries (max 30).' });
      }
      const nextHolidays: BranchHolidayClosure[] = [];
      for (const h of holidayClosures) {
        if (!h || typeof h !== 'object') {
          return res.status(400).json({ error: 'Invalid holiday closure item.' });
        }
        const dateStr = sanitizePlainText(h.date, 20);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
          return res.status(400).json({ error: 'Holiday closure date must use YYYY-MM-DD format.' });
        }
        const parsed = new Date(`${dateStr}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime())) {
          return res.status(400).json({ error: `Invalid holiday date: ${dateStr}` });
        }
        const cleanLabel = sanitizePlainText(h.label, 60);
        nextHolidays.push(cleanLabel ? { date: dateStr, label: cleanLabel } : { date: dateStr });
      }
      branch.holidayClosures = nextHolidays;
    }

    if (services !== undefined) {
      if (!Array.isArray(services)) {
        return res.status(400).json({ error: 'services must be an array of service names.' });
      }
      const uniqueServices: string[] = [];
      for (const s of services.slice(0, 15)) {
        const clean = sanitizePlainText(s, 36);
        if (clean && !uniqueServices.includes(clean)) {
          uniqueServices.push(clean);
        }
      }
      branch.services = uniqueServices;
    }

    if (noticeEn !== undefined) {
      const strippedFull = typeof noticeEn === 'string'
        ? noticeEn.replace(/<[^>]*>/g, ' ').replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ').trim()
        : '';
      if (strippedFull.length > 140) {
        return res.status(400).json({ error: 'English branch notice must be 140 characters or fewer.' });
      }
      branch.noticeEn = sanitizePlainText(strippedFull, 140);
    }

    if (noticeSw !== undefined) {
      const strippedFull = typeof noticeSw === 'string'
        ? noticeSw.replace(/<[^>]*>/g, ' ').replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ').trim()
        : '';
      if (strippedFull.length > 140) {
        return res.status(400).json({ error: 'Swahili branch notice must be 140 characters or fewer.' });
      }
      branch.noticeSw = sanitizePlainText(strippedFull, 140);
    }

    if (typeof name === 'string' && name.trim()) {
      branch.name = sanitizePlainText(name, 120);
    }
    if (typeof city === 'string' && city.trim()) {
      branch.city = sanitizePlainText(city, 100);
    }
    if (typeof streetAddress === 'string') {
      branch.streetAddress = sanitizePlainText(streetAddress, 180) || undefined;
    }
    if (typeof address === 'string' && address.trim()) {
      branch.address = sanitizePlainText(address, 180);
    } else if (branch.streetAddress || branch.city) {
      branch.address = [branch.streetAddress, branch.city].filter(Boolean).join(', ') || branch.address;
    }
    if (typeof phone === 'string' && phone.trim()) {
      branch.phone = sanitizePlainText(phone, 30);
    }

    branch.infoUpdatedAt = new Date().toISOString();

    const isInfoRoute = req.path.endsWith('/info') || openingHours !== undefined || noticeEn !== undefined || noticeSw !== undefined || services !== undefined || holidayClosures !== undefined;
    logAudit(
      user,
      isInfoRoute ? 'BRANCH_INFO_UPDATED' : 'BRANCH_LOCATION_UPDATED',
      'branch',
      branch.id,
      isInfoRoute
        ? `Updated store info for branch ${branch.name}`
        : branch.locationVerified
        ? `Updated location for branch ${branch.name} (${branch.latitude}, ${branch.longitude}, source=${branch.locationSource})`
        : `Cleared GPS location for branch ${branch.name}`,
      branch.supermarketId,
      branch.id
    );
    db.save();

    res.json(branch);
  }
);

// Create Staff Member with Preset or Custom Permissions
app.post('/api/owner/staff', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const { name, email, phone, password, branchId, permissions, preset } = req.body;
  if (user.role === 'owner' && req.body.supermarketId && req.body.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot create staff for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? req.body.supermarketId : user.supermarketId;

  if (!targetSmId || !canAccessSupermarket(user, targetSmId)) {
    return res.status(403).json({ error: 'Forbidden: Cannot create staff for another supermarket.' });
  }

  if (!name || !email || !phone || !password || !branchId) {
    return res.status(400).json({ error: 'Name, email, phone, password, and branchId are required' });
  }

  // Minimum password length of at least 8 characters
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanPhone = phone.replace(/[\s\-()]/g, '');
  const data = db.getRaw();

  // Verify that branchId belongs to the owner's supermarket
  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch || branch.supermarketId !== targetSmId) {
    return res.status(403).json({ error: 'Cannot assign staff to a branch of another supermarket.' });
  }

  if (data.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return res.status(400).json({ error: 'Email already exists across the platform' });
  }
  if (data.users.some((u) => u.phone.replace(/[\s\-()]/g, '') === cleanPhone)) {
    return res.status(400).json({ error: 'Phone number already exists across the platform' });
  }

  // Determine permissions based on preset or custom
  let finalPermissions: StaffPermissions = { ...STAFF_PRESETS.cashier };
  if (preset && STAFF_PRESETS[preset as keyof typeof STAFF_PRESETS]) {
    finalPermissions = { ...STAFF_PRESETS[preset as keyof typeof STAFF_PRESETS] };
  } else if (permissions) {
    finalPermissions = {
      viewStock: Boolean(permissions.viewStock),
      editStock: Boolean(permissions.editStock),
      viewPrices: Boolean(permissions.viewPrices),
      editPrices: Boolean(permissions.editPrices),
      managePromotions: Boolean(permissions.managePromotions),
      verifyCarts: Boolean(permissions.verifyCarts),
      viewReports: Boolean(permissions.viewReports),
    };
  }

  const newStaffId = `usr_staff_${Date.now()}`;
  const newStaff: User = {
    id: newStaffId,
    name: name.trim(),
    email: cleanEmail,
    phone: phone.trim(),
    role: 'staff',
    supermarketId: targetSmId,
    branchId,
    permissions: finalPermissions,
    status: 'active',
    failedAttempts: 0,
    lockedUntil: null,
    createdAt: new Date().toISOString(),
  };

  const { hash, salt } = hashPassword(password);
  data.users.push(newStaff);
  data.passwords[newStaffId] = { hash, salt };

  logAudit(
    user,
    'STAFF_CREATED',
    'staff',
    newStaff.id,
    `Created staff account for ${newStaff.name} with preset: ${preset || 'custom'}`,
    targetSmId,
    branchId
  );
  db.save();

  res.json(newStaff);
});

// Update Staff Member (Permissions, Preset, Status)
app.put('/api/owner/staff/:id', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const { permissions, preset, status, branchId } = req.body;
  const data = db.getRaw();
  const staff = data.users.find((u) => u.id === req.params.id);
  if (!staff) return res.status(404).json({ error: 'Staff not found' });

  if (staff.role !== 'staff' || !staff.supermarketId || !canAccessSupermarket(user, staff.supermarketId)) {
    return res.status(403).json({ error: 'Forbidden: Cannot edit staff belonging to another supermarket.' });
  }

  if (branchId) {
    const branch = data.branches.find((b) => b.id === branchId);
    if (!branch || branch.supermarketId !== staff.supermarketId) {
      return res.status(403).json({ error: 'Cannot assign staff to a branch of another supermarket.' });
    }
    staff.branchId = branchId;
  }

  // Allowed status values: only "active" and "suspended"
  if (status !== undefined) {
    if (status !== 'active' && status !== 'suspended') {
      return res.status(400).json({ error: 'Invalid status. Allowed values are "active" and "suspended".' });
    }
    staff.status = status;
  }

  if (preset && STAFF_PRESETS[preset as keyof typeof STAFF_PRESETS]) {
    staff.permissions = { ...STAFF_PRESETS[preset as keyof typeof STAFF_PRESETS] };
    logAudit(
      user,
      'STAFF_PERMISSIONS_UPDATED',
      'staff',
      staff.id,
      `Assigned preset "${preset}" to staff ${staff.name}`,
      staff.supermarketId,
      staff.branchId
    );
  } else if (permissions) {
    staff.permissions = {
      viewStock: Boolean(permissions.viewStock),
      editStock: Boolean(permissions.editStock),
      viewPrices: Boolean(permissions.viewPrices),
      editPrices: Boolean(permissions.editPrices),
      managePromotions: Boolean(permissions.managePromotions),
      verifyCarts: Boolean(permissions.verifyCarts),
      viewReports: Boolean(permissions.viewReports),
    };
    logAudit(
      user,
      'STAFF_PERMISSIONS_UPDATED',
      'staff',
      staff.id,
      `Customized permissions for staff ${staff.name}: Stock(${staff.permissions.editStock ? 'RW' : 'RO'}), Price(${staff.permissions.editPrices ? 'RW' : 'RO'}), Reports(${staff.permissions.viewReports})`,
      staff.supermarketId,
      staff.branchId
    );
  }
  // Revoke active sessions for this staff member when permissions or status change
  revokeUserSessions(staff.id);

  db.save();
  res.json(staff);
});

// Store Owner (or Admin) generates a 24-hour single-use temporary password for their own staff member
app.post('/api/owner/staff/:id/temp-password', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const caller = (req as any).user as User;
  const data = db.getRaw();
  const target = data.users.find((u) => u.id === req.params.id);
  if (!target) {
    return res.status(404).json({ error: 'Staff member not found.' });
  }

  if (target.role === 'admin') {
    return res.status(403).json({ error: 'System administrator account cannot be reset through this flow.' });
  }

  if (caller.role === 'owner') {
    if (target.role !== 'staff' || !target.supermarketId || target.supermarketId !== caller.supermarketId) {
      return res.status(403).json({
        error: 'Forbidden: Store owners can only generate temporary passwords for their own staff.',
      });
    }
  } else if (caller.role === 'admin') {
    if (target.role !== 'staff') {
      return res.status(403).json({
        error: 'Use admin user or shop reset controls for non-staff accounts.',
      });
    }
  }

  const tempPassword = generateTemporaryPassword();
  const { hash, salt } = hashPassword(tempPassword);
  data.passwords[target.id] = { hash, salt };
  target.mustChangePassword = true;
  target.tempPasswordExpiresAt = Date.now() + TEMP_PASSWORD_TTL_MS;
  target.tempPasswordConsumed = false;
  target.failedAttempts = 0;
  target.lockedUntil = null;

  revokeUserSessions(target.id);

  const whenIso = new Date().toISOString();
  logAudit(
    caller,
    'STAFF_TEMP_PASSWORD_GENERATED',
    'staff',
    target.id,
    `${caller.name} (${caller.role}) generated a 24h single-use temporary password for staff ${target.name} (${maskEmail(target.email)}) at ${whenIso}.`,
    target.supermarketId || null,
    target.branchId || null
  );
  db.save();

  res.json({
    success: true,
    tempPassword,
    expiresAt: target.tempPasswordExpiresAt,
    message: `Temporary password generated for ${target.name}. Share it securely and advise them to change it immediately at next sign-in.`,
  });
});

// Adjust Branch Product: Enforces backend branch access, supermarket product ownership, role permissions, and input validation
app.post('/api/owner/branch-product-override', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const { branchId, productId, priceOverride, stock, lowStockThresholdOverride, aisleOverride, shelfOverride } = req.body;
  const data = db.getRaw();

  // Block shoppers completely
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden: Shoppers cannot modify branch products.' });
  }

  // Caller must be able to access the branch (admin, owner of this chain, or staff of this branch)
  if (!canAccessBranch(user, branchId)) {
    return res.status(403).json({ error: 'Security violation: You do not have access to manage this branch.' });
  }

  const branch = data.branches.find((b) => b.id === branchId);
  if (!branch) {
    return res.status(404).json({ error: 'Branch not found.' });
  }

  const product = data.products.find((p) => p.id === productId);
  if (!product) {
    return res.status(404).json({ error: 'Product not found.' });
  }
  if (product.supermarketId !== branch.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Product does not belong to this supermarket chain.' });
  }

  // Staff permission checks
  if (user.role === 'staff') {
    if (priceOverride !== undefined && !user.permissions?.editPrices) {
      return res.status(403).json({ error: 'Security violation: Staff account lacks "editPrices" permission.' });
    }
    if (
      (stock !== undefined ||
        lowStockThresholdOverride !== undefined ||
        aisleOverride !== undefined ||
        shelfOverride !== undefined) &&
      !user.permissions?.editStock
    ) {
      return res.status(403).json({ error: 'Security violation: Staff account lacks "editStock" permission.' });
    }
  }

  // Number validation: price >= 0, stock >= 0 and integer. Reject negative or NaN.
  if (priceOverride !== undefined && priceOverride !== null && priceOverride !== '') {
    const numPrice = Number(priceOverride);
    if (isNaN(numPrice) || numPrice < 0) {
      return res.status(400).json({ error: 'Price override must be a non-negative number.' });
    }
  }

  if (stock !== undefined && stock !== null && stock !== '') {
    const numStock = Number(stock);
    if (isNaN(numStock) || numStock < 0 || !Number.isInteger(numStock)) {
      return res.status(400).json({ error: 'Stock must be a non-negative integer.' });
    }
  }

  if (lowStockThresholdOverride !== undefined && lowStockThresholdOverride !== null && lowStockThresholdOverride !== '') {
    const numThreshold = Number(lowStockThresholdOverride);
    if (isNaN(numThreshold) || numThreshold < 0 || !Number.isInteger(numThreshold)) {
      return res.status(400).json({ error: 'Low stock threshold override must be a non-negative integer.' });
    }
  }

  let bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === productId);
  if (!bp) {
    bp = {
      id: `bp_${branchId}_${productId}`,
      branchId,
      productId,
      priceOverride: null,
      stock: 50,
      lowStockThresholdOverride: null,
      aisleOverride: null,
      shelfOverride: null,
    };
    data.branchProducts.push(bp);
  }

  const previousPrice = bp.priceOverride ?? product.basePrice;
  const previousStock = bp.stock;
  if (priceOverride !== undefined) {
    bp.priceOverride = priceOverride === null || priceOverride === '' ? null : Number(priceOverride);
  }
  if (stock !== undefined) {
    bp.stock = stock === null || stock === '' ? 0 : Number(stock);
  }
  if (lowStockThresholdOverride !== undefined) {
    bp.lowStockThresholdOverride =
      lowStockThresholdOverride === null || lowStockThresholdOverride === '' ? null : Number(lowStockThresholdOverride);
  }
  if (aisleOverride !== undefined) {
    bp.aisleOverride = aisleOverride || null;
  }
  if (shelfOverride !== undefined) {
    bp.shelfOverride = shelfOverride || null;
  }

  const nextEffectivePrice = bp.priceOverride ?? product.basePrice;
  if (nextEffectivePrice !== previousPrice || bp.stock !== previousStock) {
    db.recordPriceHistory({
      supermarketId: product.supermarketId,
      branchId,
      productId: product.id,
      barcode: product.barcode,
      productName: product.name,
      oldPrice: previousPrice,
      newPrice: nextEffectivePrice,
      oldStock: previousStock,
      newStock: bp.stock,
      changedBy: user.id,
      changedByName: user.name,
      source: 'branch_override',
    });
  }
  if (nextEffectivePrice === 0) {
    recordProductIssue(data, {
      supermarketId: product.supermarketId,
      branchId,
      branchName: branch.name,
      issueType: 'zero_price',
      barcode: product.barcode,
      productId: product.id,
      productName: product.name,
      detail: `Price set to ${LOCALE_CONFIG.currencySymbol} 0 at ${branch.name}`,
    });
  } else if (
    previousPrice > 0 &&
    nextEffectivePrice !== previousPrice &&
    Math.abs(nextEffectivePrice - previousPrice) / previousPrice >= 0.5
  ) {
    recordProductIssue(data, {
      supermarketId: product.supermarketId,
      branchId,
      branchName: branch.name,
      issueType: 'price_change',
      barcode: product.barcode,
      productId: product.id,
      productName: product.name,
      detail: `Large price change from ${formatCurrency(previousPrice)} to ${formatCurrency(nextEffectivePrice)} at ${branch.name}`,
    });
  }

  logAudit(
    user,
    'BRANCH_PRODUCT_UPDATED',
    'price',
    productId,
    `Updated branch stock/price/location for "${product.name}": Price: ${bp.priceOverride ?? 'default'}, Stock: ${bp.stock}, Aisle: ${bp.aisleOverride || product.aisle}, Shelf: ${bp.shelfOverride || product.shelf}`,
    product.supermarketId,
    branchId
  );
  db.save();

  res.json({ success: true, branchProduct: bp });
});

// Add/Update Single Product for Owner (used from Catalogue & Needs Attention "Add product")
app.post('/api/owner/products', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'owner' && req.body?.supermarketId && req.body.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot add products for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? req.body?.supermarketId : user.supermarketId;
  if (!targetSmId || !canAccessSupermarket(user, targetSmId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const {
    barcode,
    name,
    brand,
    category = 'General',
    basePrice,
    aisle = '',
    shelf = '',
    branchId,
    branchPrice,
    stock = 50,
    lowStockThreshold = 10,
  } = req.body || {};

  const cleanBarcode = typeof barcode === 'string' ? barcode.trim() : '';
  const barcodeCheck = validateBarcode(cleanBarcode);
  if (!barcodeCheck.isValid) {
    return res.status(400).json({ error: barcodeCheck.error || 'Invalid barcode format or check digit.' });
  }

  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName || cleanName.length > 160) {
    return res.status(400).json({ error: 'Product name must be between 1 and 160 characters.' });
  }

  const parsedPrice = Number(basePrice);
  if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 10000000) {
    return res.status(400).json({ error: 'Base price must be a non-negative number.' });
  }

  const data = db.getRaw();
  if (branchId) {
    const branch = data.branches.find((b) => b.id === branchId);
    if (!branch || branch.supermarketId !== targetSmId) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
  }

  const nowIso = new Date().toISOString();
  let product = data.products.find((p) => p.supermarketId === targetSmId && p.barcode === cleanBarcode);
  let created = false;
  let previousBasePrice: number | null = null;
  if (!product) {
    created = true;
    const newProduct: Product = {
      id: `prod_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      supermarketId: targetSmId,
      barcode: cleanBarcode,
      barcodeFormat: (barcodeCheck.format === 'UNKNOWN' ? 'CODE_128' : barcodeCheck.format) as BarcodeFormat,
      name: cleanName,
      brand: typeof brand === 'string' ? brand.trim() : undefined,
      category: String(category || 'General').trim() || 'General',
      basePrice: parsedPrice,
      aisle: String(aisle || '').trim(),
      shelf: String(shelf || '').trim(),
      aisleShelf: [String(aisle || '').trim(), String(shelf || '').trim()].filter(Boolean).join(', '),
      lowStockThreshold: Math.max(0, Math.round(Number(lowStockThreshold) || 10)),
      unit: 'item',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    data.products.push(newProduct);
    product = newProduct;
  } else {
    previousBasePrice = product.basePrice;
    product.name = cleanName;
    if (typeof brand === 'string') product.brand = brand.trim() || undefined;
    product.category = String(category || product.category || 'General').trim();
    product.basePrice = parsedPrice;
    product.aisle = String(aisle ?? product.aisle ?? '').trim();
    product.shelf = String(shelf ?? product.shelf ?? '').trim();
    product.aisleShelf = [product.aisle, product.shelf].filter(Boolean).join(', ');
    product.updatedAt = nowIso;
    if (previousBasePrice !== parsedPrice) {
      db.recordPriceHistory({
        supermarketId: targetSmId,
        branchId: null,
        productId: product.id,
        barcode: product.barcode,
        productName: product.name,
        oldPrice: previousBasePrice,
        newPrice: parsedPrice,
        oldStock: null,
        newStock: null,
        changedBy: user.id,
        changedByName: user.name,
        source: 'product_update',
        changedAt: nowIso,
      });
    }
  }

  if (branchId) {
    let bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === product!.id);
    const parsedBranchPrice =
      branchPrice !== undefined && branchPrice !== null && branchPrice !== '' ? Number(branchPrice) : null;
    if (parsedBranchPrice !== null && (!Number.isFinite(parsedBranchPrice) || parsedBranchPrice < 0)) {
      return res.status(400).json({ error: 'Branch price must be a non-negative number.' });
    }
    const parsedStock = Math.max(0, Math.round(Number(stock) || 0));
    if (!bp) {
      bp = {
        id: `bp_${branchId}_${product.id}`,
        branchId,
        productId: product.id,
        priceOverride: parsedBranchPrice,
        stock: parsedStock,
        lowStockThresholdOverride: null,
        aisleOverride: product.aisle || null,
        shelfOverride: product.shelf || null,
      };
      data.branchProducts.push(bp);
    } else {
      const prevEffective = bp.priceOverride ?? (previousBasePrice ?? product.basePrice);
      const prevStock = bp.stock;
      bp.priceOverride = parsedBranchPrice;
      bp.stock = parsedStock;
      bp.aisleOverride = product.aisle || null;
      bp.shelfOverride = product.shelf || null;
      const nextEffective = bp.priceOverride ?? product.basePrice;
      if (nextEffective !== prevEffective || prevStock !== parsedStock) {
        db.recordPriceHistory({
          supermarketId: targetSmId,
          branchId,
          productId: product.id,
          barcode: product.barcode,
          productName: product.name,
          oldPrice: prevEffective,
          newPrice: nextEffective,
          oldStock: prevStock,
          newStock: parsedStock,
          changedBy: user.id,
          changedByName: user.name,
          source: 'product_update',
          changedAt: nowIso,
        });
      }
    }
  }

  // Mark any matching unmatched_scan and missing_barcode_report issues resolved now that product exists
  for (const iss of data.productIssues || []) {
    if (
      iss.supermarketId === targetSmId &&
      iss.barcode === cleanBarcode &&
      (iss.issueType === 'unmatched_scan' || iss.issueType === 'missing_barcode_report') &&
      !iss.resolvedAt
    ) {
      iss.resolvedAt = nowIso;
      iss.resolutionStatus = 'resolved';
      iss.resolvedByUserId = user.id;
    }
  }

  logAudit(
    user,
    created ? 'PRODUCT_CREATED' : 'PRODUCT_UPDATED',
    'product',
    product.id,
    `${created ? 'Created' : 'Updated'} product "${product.name}" (${product.barcode}) at ${formatCurrency(product.basePrice)}`,
    targetSmId,
    branchId || null
  );
  db.save();

  res.status(created ? 201 : 200).json({ success: true, created, product });
});

// Owner/Staff Product Issue Alerts ("Needs attention") — strictly scoped to owner's branches
app.get('/api/owner/issues', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (user.role === 'staff' && !user.permissions?.viewStock && !user.permissions?.editStock && !user.permissions?.editPrices && !user.permissions?.viewPrices) {
    return res.status(403).json({ error: 'Forbidden: Missing catalogue or stock permission.' });
  }

  if (user.role !== 'admin' && req.query.supermarketId && req.query.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot view issues for another supermarket.' });
  }

  const targetSmId = user.role === 'admin' ? (req.query.supermarketId as string) : user.supermarketId;
  if (!targetSmId) {
    return res.status(400).json({ error: 'Supermarket ID is required.' });
  }

  const branchFilter = typeof req.query.branchId === 'string' && req.query.branchId.trim() ? req.query.branchId.trim() : null;
  const data = db.getRaw();

  if (branchFilter) {
    const branch = data.branches.find((b) => b.id === branchFilter);
    if (!branch || branch.supermarketId !== targetSmId) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
    if (user.role === 'staff' && user.branchId && user.branchId !== branchFilter) {
      return res.status(403).json({ error: 'Forbidden: Staff can only access their assigned branch.' });
    }
  }

  const ownerBranches = data.branches.filter((b) => {
    if (b.supermarketId !== targetSmId) return false;
    if (user.role === 'staff' && user.branchId && b.id !== user.branchId) return false;
    if (branchFilter && b.id !== branchFilter) return false;
    return true;
  });

  const branchMap = new Map<string, Branch>(ownerBranches.map((b) => [b.id, b]));
  const alerts: ProductIssueAlert[] = [];
  const seenKey = new Set<string>();

  // 1. Active persisted issues (unmatched scans, cashier flags, unusual price changes, zero price)
  for (const iss of data.productIssues || []) {
    if (iss.supermarketId !== targetSmId) continue;
    if (!branchMap.has(iss.branchId)) continue;
    if (iss.resolvedAt || iss.dismissedAt) continue;

    const br = branchMap.get(iss.branchId);
    const key = `${iss.branchId}:${iss.issueType}:${iss.barcode}`;
    seenKey.add(key);
    alerts.push({
      id: iss.id,
      supermarketId: iss.supermarketId,
      branchId: iss.branchId,
      branchName: br?.name || iss.branchName || 'Branch',
      issueType: iss.issueType,
      barcode: iss.barcode,
      productId: iss.productId,
      productName: iss.productName,
      detail: iss.detail,
      notes: Array.isArray(iss.notes) ? iss.notes : undefined,
      occurrenceCount: iss.occurrenceCount || 1,
      lastSeenAt: iss.lastSeenAt,
      resolutionStatus: iss.resolutionStatus,
    });
  }

  // 2. Dynamic current zero-price and low-stock items on active branches
  const dismissedLiveSet = new Set<string>(
    (data.productIssues || [])
      .filter((i) => i.supermarketId === targetSmId && i.dismissedAt)
      .map((i) => `${i.branchId}:${i.issueType}:${i.barcode}`)
  );

  const smProducts = data.products.filter((p) => p.supermarketId === targetSmId);
  const nowIso = new Date().toISOString();

  for (const br of ownerBranches) {
    for (const p of smProducts) {
      const bp = data.branchProducts.find((b) => b.branchId === br.id && b.productId === p.id);
      const effectivePrice = bp?.priceOverride ?? p.basePrice;

      if (effectivePrice <= 0) {
        const key = `${br.id}:zero_price:${p.barcode}`;
        if (!seenKey.has(key) && !dismissedLiveSet.has(key)) {
          seenKey.add(key);
          alerts.push({
            id: `live_zp_${br.id}_${p.id}`,
            supermarketId: targetSmId,
            branchId: br.id,
            branchName: br.name,
            issueType: 'zero_price',
            barcode: p.barcode,
            productId: p.id,
            productName: p.name,
            detail: `Current price is ${formatCurrency(effectivePrice)} at ${br.name}`,
            occurrenceCount: 1,
            lastSeenAt: p.updatedAt || p.createdAt || nowIso,
            currentPrice: effectivePrice,
          });
        }
      }

      if (bp && typeof bp.stock === 'number') {
        const threshold = bp.lowStockThresholdOverride ?? p.lowStockThreshold ?? 10;
        if (bp.stock <= threshold) {
          const key = `${br.id}:low_stock:${p.barcode}`;
          if (!seenKey.has(key) && !dismissedLiveSet.has(key)) {
            seenKey.add(key);
            alerts.push({
              id: `live_ls_${br.id}_${p.id}`,
              supermarketId: targetSmId,
              branchId: br.id,
              branchName: br.name,
              issueType: 'low_stock',
              barcode: p.barcode,
              productId: p.id,
              productName: p.name,
              detail: `Low stock: ${bp.stock} left (threshold ${threshold}) at ${br.name}`,
              occurrenceCount: 1,
              lastSeenAt: p.updatedAt || p.createdAt || nowIso,
              currentStock: bp.stock,
              currentPrice: effectivePrice,
            });
          }
        }
      }
    }
  }

  alerts.sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());

  res.json({
    issues: alerts,
    totalCount: alerts.length,
  });
});

app.post('/api/owner/issues/dismiss', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const { issueId, branchId, barcode, issueType } = req.body || {};
  const data = db.getRaw();
  if (!Array.isArray(data.productIssues)) data.productIssues = [];

  const nowIso = new Date().toISOString();
  let target = issueId ? data.productIssues.find((i) => i.id === issueId) : undefined;

  if (target) {
    if (user.role !== 'admin' && target.supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Cannot dismiss issue for another supermarket.' });
    }
    target.dismissedAt = nowIso;
  } else if (branchId && barcode && issueType) {
    const branch = data.branches.find((b) => b.id === branchId);
    if (!branch || (user.role !== 'admin' && branch.supermarketId !== user.supermarketId)) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
    target = data.productIssues.find(
      (i) => i.branchId === branchId && i.barcode === barcode && i.issueType === issueType
    );
    if (target) {
      target.dismissedAt = nowIso;
    } else {
      const createdIssue: ProductIssueRecord = {
        id: `iss_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        supermarketId: branch.supermarketId,
        branchId,
        branchName: branch.name,
        issueType,
        barcode,
        detail: `${issueType} dismissed by management`,
        occurrenceCount: 1,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        dismissedAt: nowIso,
      };
      data.productIssues.push(createdIssue);
      target = createdIssue;
    }
  } else {
    return res.status(400).json({ error: 'issueId or (branchId, barcode, issueType) required.' });
  }

  if (!target) {
    return res.status(404).json({ error: 'Issue record not found.' });
  }

  logAudit(
    user,
    'PRODUCT_ISSUE_DISMISSED',
    'issue',
    target.barcode,
    `Dismissed ${target.issueType} alert for barcode ${target.barcode}`,
    target.supermarketId,
    target.branchId
  );
  db.save();
  res.json({ success: true });
});

app.post('/api/owner/issues/already-added', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const { issueId, branchId, barcode } = req.body || {};
  const data = db.getRaw();
  if (!Array.isArray(data.productIssues)) data.productIssues = [];

  const target = issueId
    ? data.productIssues.find((i) => i.id === issueId)
    : data.productIssues.find(
        (i) =>
          i.branchId === branchId &&
          i.barcode === barcode &&
          (i.issueType === 'missing_barcode_report' || i.issueType === 'unmatched_scan') &&
          !i.resolvedAt
      );

  if (!target) {
    return res.status(404).json({ error: 'Issue record not found.' });
  }
  if (user.role !== 'admin' && target.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot modify issue for another supermarket.' });
  }

  const nowIso = new Date().toISOString();
  target.resolvedAt = nowIso;
  target.resolutionStatus = 'already_added';
  target.resolvedByUserId = user.id;

  logAudit(
    user,
    'PRODUCT_ISSUE_ALREADY_ADDED',
    'issue',
    target.barcode,
    `Marked ${target.issueType} (${target.barcode}) as already added`,
    target.supermarketId,
    target.branchId
  );
  db.save();
  return res.json({ success: true });
});

// CSV Export Catalogue with distinct Aisle and Shelf columns
app.get('/api/owner/products/csv-export', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'owner' && req.query.supermarketId && req.query.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot export catalogue for another supermarket.' });
  }
  const supermarketId = user.role === 'admin' ? (req.query.supermarketId as string) : user.supermarketId;
  const branchId = (req.query.branchId as string) || null;
  if (branchId && !canAccessBranch(user, branchId)) {
    return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
  }
  const data = db.getRaw();

  const products = data.products.filter((p) => p.supermarketId === supermarketId);
  const rows = ['barcode,name,brand,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold'];

  products.forEach((p) => {
    let bpPrice = '';
    let bpStock = '';
    let bpThresh = p.lowStockThreshold || 10;
    let bpAisle = p.aisle || 'Aisle 1';
    let bpShelf = p.shelf || 'Shelf A';

    if (branchId) {
      const bp = data.branchProducts.find((b) => b.branchId === branchId && b.productId === p.id);
      if (bp) {
        bpPrice = bp.priceOverride !== null ? bp.priceOverride.toString() : '';
        bpStock = bp.stock.toString();
        if (bp.lowStockThresholdOverride !== null) bpThresh = bp.lowStockThresholdOverride;
        if (bp.aisleOverride) bpAisle = bp.aisleOverride;
        if (bp.shelfOverride) bpShelf = bp.shelfOverride;
      }
    }

    rows.push(
      [p.barcode, p.name, p.brand || '', p.category, p.basePrice, bpAisle, bpShelf, bpPrice, bpStock, bpThresh]
        .map(safeCsvCell)
        .join(',')
    );
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="smartcart_catalogue_${supermarketId}.csv"`);
  res.send(rows.join('\n'));
});

const MAX_CSV_BYTES = 512 * 1024;
const MAX_CSV_ROWS = 1000;

function validateAndParseProductsCsv(csvText: unknown): {
  fatalError?: string;
  validRows: CsvImportPreviewRow[];
  errors: CsvImportPreviewError[];
  totalRows: number;
  errorReportCsv: string;
} {
  if (typeof csvText !== 'string' || !csvText.trim()) {
    return { fatalError: 'csvText content is required', validRows: [], errors: [], totalRows: 0, errorReportCsv: '' };
  }
  if (Buffer.byteLength(csvText, 'utf8') > MAX_CSV_BYTES) {
    return {
      fatalError: `CSV file exceeds maximum allowed size (${Math.round(MAX_CSV_BYTES / 1024)} KB).`,
      validRows: [],
      errors: [],
      totalRows: 0,
      errorReportCsv: '',
    };
  }

  const lines = csvText.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return {
      fatalError: 'CSV must contain a header line and at least one data row',
      validRows: [],
      errors: [],
      totalRows: 0,
      errorReportCsv: '',
    };
  }

  if (lines.length - 1 > MAX_CSV_ROWS) {
    return {
      fatalError: `CSV exceeds maximum allowed ${MAX_CSV_ROWS} rows per import.`,
      validRows: [],
      errors: [],
      totalRows: lines.length - 1,
      errorReportCsv: '',
    };
  }

  const parseCSVLine = (text: string) => {
    const result: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (inQuotes && text[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === ',' && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += c;
      }
    }
    result.push(cur.trim());
    return result;
  };

  const header = parseCSVLine(lines[0]).map((h) => h.toLowerCase().trim().replace(/^"|"$/g, ''));
  const barcodeIdx = header.indexOf('barcode');
  const nameIdx = header.indexOf('name');
  const brandIdx = header.indexOf('brand');
  const catIdx = header.indexOf('category');
  const basePriceIdx = header.indexOf('base_price');
  const aisleIdx = header.indexOf('aisle');
  const shelfIdx = header.indexOf('shelf');
  const aisleShelfIdx = header.indexOf('aisle_shelf');
  const branchPriceIdx = header.indexOf('branch_price');
  const stockIdx = header.indexOf('stock');
  const threshIdx = header.indexOf('low_stock_threshold');

  if (barcodeIdx === -1 || nameIdx === -1 || basePriceIdx === -1) {
    return {
      fatalError: 'CSV missing required columns: "barcode", "name", and "base_price" must be present.',
      validRows: [],
      errors: [],
      totalRows: 0,
      errorReportCsv: '',
    };
  }

  const errors: CsvImportPreviewError[] = [];
  const validRows: CsvImportPreviewRow[] = [];
  const seenBarcodes = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    const cols = parseCSVLine(line);
    const rowNum = i + 1;

    const cleanCol = (idx: number) => (idx !== -1 ? (cols[idx] || '').replace(/^"|"$/g, '').trim() : '');
    const rawBarcode = cleanCol(barcodeIdx);
    const rawName = cleanCol(nameIdx);
    const rawBrand = cleanCol(brandIdx);
    const rawCat = catIdx !== -1 ? cleanCol(catIdx) || 'General' : 'General';
    const rawBasePrice = cleanCol(basePriceIdx);

    let rawAisle = '';
    let rawShelf = '';
    if (aisleIdx !== -1) rawAisle = cleanCol(aisleIdx);
    if (shelfIdx !== -1) rawShelf = cleanCol(shelfIdx);
    if (aisleShelfIdx !== -1 && (aisleIdx === -1 || shelfIdx === -1)) {
      const parts = (cols[aisleShelfIdx] || '').split(',');
      if (parts[0] && !rawAisle) rawAisle = parts[0].trim();
      if (parts[1] && !rawShelf) rawShelf = parts[1].trim();
    }

    const rawBranchPrice = cleanCol(branchPriceIdx);
    const rawStock = stockIdx !== -1 ? cleanCol(stockIdx) : '50';
    const rawThresh = threshIdx !== -1 ? cleanCol(threshIdx) : '10';

    const rawFieldsToCheck: Array<{ field: string; val: string }> = [
      { field: 'barcode', val: rawBarcode },
      { field: 'name', val: rawName },
      { field: 'brand', val: rawBrand },
      { field: 'category', val: rawCat },
      { field: 'aisle', val: rawAisle },
      { field: 'shelf', val: rawShelf },
      { field: 'base_price', val: rawBasePrice },
      { field: 'branch_price', val: rawBranchPrice },
      { field: 'stock', val: rawStock },
      { field: 'low_stock_threshold', val: rawThresh },
    ];
    const formulaHit = rawFieldsToCheck.find((f) => hasCsvFormulaPrefix(f.val));
    if (formulaHit) {
      errors.push({
        row: rowNum,
        barcode: rawBarcode || undefined,
        field: formulaHit.field,
        message: `Blocked potentially unsafe formula-like value in "${formulaHit.field}" (starts with =, +, -, or @).`,
      });
      continue;
    }

    if (!rawBarcode) {
      errors.push({ row: rowNum, field: 'barcode', message: 'Barcode cannot be empty' });
      continue;
    }

    const barcodeCheck = validateBarcode(rawBarcode);
    if (!barcodeCheck.isValid) {
      errors.push({
        row: rowNum,
        barcode: rawBarcode,
        field: 'barcode',
        message: barcodeCheck.error || 'Invalid barcode check digit or format',
      });
      continue;
    }

    if (seenBarcodes.has(rawBarcode)) {
      errors.push({ row: rowNum, barcode: rawBarcode, field: 'barcode', message: 'Duplicate barcode within CSV file' });
      continue;
    }
    seenBarcodes.add(rawBarcode);

    if (!rawName) {
      errors.push({ row: rowNum, barcode: rawBarcode, field: 'name', message: 'Product name cannot be empty' });
      continue;
    }
    if (rawName.length > 160) {
      errors.push({ row: rowNum, barcode: rawBarcode, field: 'name', message: 'Product name exceeds 160 characters' });
      continue;
    }
    if (rawCat.length > 80) {
      errors.push({ row: rowNum, barcode: rawBarcode, field: 'category', message: 'Category exceeds 80 characters' });
      continue;
    }
    if (rawBrand.length > 80) {
      errors.push({ row: rowNum, barcode: rawBarcode, field: 'brand', message: 'Brand exceeds 80 characters' });
      continue;
    }
    if (rawAisle.length > 40 || rawShelf.length > 40) {
      errors.push({ row: rowNum, barcode: rawBarcode, field: 'aisle', message: 'Aisle/Shelf exceeds 40 characters' });
      continue;
    }

    const basePrice = Number(rawBasePrice);
    if (rawBasePrice === '' || !Number.isFinite(basePrice) || basePrice < 0 || basePrice > 10000000) {
      errors.push({
        row: rowNum,
        barcode: rawBarcode,
        field: 'base_price',
        message: 'Base price must be a non-negative number',
      });
      continue;
    }

    let branchPrice: number | null = null;
    if (rawBranchPrice !== '') {
      const parsedBp = Number(rawBranchPrice);
      if (!Number.isFinite(parsedBp) || parsedBp < 0 || parsedBp > 10000000) {
        errors.push({
          row: rowNum,
          barcode: rawBarcode,
          field: 'branch_price',
          message: 'Branch price must be a non-negative number',
        });
        continue;
      }
      branchPrice = parsedBp;
    }

    const parsedStock = rawStock === '' ? 50 : Number(rawStock);
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      errors.push({
        row: rowNum,
        barcode: rawBarcode,
        field: 'stock',
        message: 'Stock must be a non-negative whole number',
      });
      continue;
    }

    const parsedThresh = rawThresh === '' ? 10 : Number(rawThresh);
    if (!Number.isInteger(parsedThresh) || parsedThresh < 0) {
      errors.push({
        row: rowNum,
        barcode: rawBarcode,
        field: 'low_stock_threshold',
        message: 'Low stock threshold must be a non-negative whole number',
      });
      continue;
    }

    validRows.push({
      row: rowNum,
      barcode: rawBarcode,
      barcodeFormat: (barcodeCheck.format === 'UNKNOWN' ? 'CODE_128' : barcodeCheck.format) as BarcodeFormat,
      name: rawName,
      brand: rawBrand || undefined,
      category: rawCat,
      basePrice,
      aisle: rawAisle,
      shelf: rawShelf,
      branchPrice,
      stock: parsedStock,
      threshold: parsedThresh,
    });
  }

  const errorReportCsv =
    'row,barcode,field,message\n' +
    errors.map((err) => [err.row, err.barcode || '', err.field || '', err.message].map(safeCsvCell).join(',')).join('\n');

  return {
    validRows,
    errors,
    totalRows: lines.length - 1,
    errorReportCsv,
  };
}

// Step 1: CSV Preview & Validation (dry-run, zero database writes)
app.post('/api/owner/products/csv-preview', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const { csvText, branchId } = req.body || {};
  if (user.role === 'owner' && req.body?.supermarketId && req.body.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot preview CSV for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? req.body?.supermarketId : user.supermarketId;
  if (!targetSmId || !canAccessSupermarket(user, targetSmId)) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const data = db.getRaw();
  if (branchId) {
    const branch = data.branches.find((b) => b.id === branchId);
    if (!branch || branch.supermarketId !== targetSmId) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
  }

  const parsed = validateAndParseProductsCsv(csvText);
  if (parsed.fatalError) {
    return res.status(400).json({ error: parsed.fatalError });
  }

  res.json({
    totalRows: parsed.totalRows,
    validCount: parsed.validRows.length,
    invalidCount: parsed.errors.length,
    validRows: parsed.validRows,
    invalidRows: parsed.errors,
    errorReportCsv: parsed.errorReportCsv,
  });
});

// Step 2: CSV Import Catalogue (supports skipInvalid=true to import only valid rows)
app.post('/api/owner/products/csv-import', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const { csvText, branchId, skipInvalid = false } = req.body || {};
  if (user.role === 'owner' && req.body?.supermarketId && req.body.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot import catalogue for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? req.body?.supermarketId : user.supermarketId;
  if (!targetSmId || !canAccessSupermarket(user, targetSmId)) {
    return res.status(403).json({ error: 'Forbidden: Cannot import catalogue for this supermarket.' });
  }

  const data = db.getRaw();
  const branch = branchId ? data.branches.find((b) => b.id === branchId) : undefined;
  if (branchId && (!branch || branch.supermarketId !== targetSmId)) {
    return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
  }

  const parsed = validateAndParseProductsCsv(csvText);
  if (parsed.fatalError) {
    return res.status(400).json({ error: parsed.fatalError });
  }

  const { validRows, errors, errorReportCsv } = parsed;

  if (!skipInvalid && errors.length > 0) {
    return res.status(422).json({
      success: false,
      message: `Encountered ${errors.length} validation error(s) in CSV. No products were imported.`,
      errors,
      errorReportCsv,
    });
  }

  if (validRows.length === 0) {
    return res.status(422).json({
      success: false,
      message: 'No valid rows found to import.',
      errors,
      errorReportCsv,
    });
  }

  const nowIso = new Date().toISOString();
  const pendingHistory: Array<Parameters<typeof db.recordPriceHistory>[0]> = [];

  const { createdCount, updatedCount } = db.transaction((txData) => {
    let localUpdated = 0;
    let localCreated = 0;

    validRows.forEach((row) => {
      let existingProd = txData.products.find(
        (p) => p.supermarketId === targetSmId && p.barcode === row.barcode
      );
      let prevBasePrice: number | null = null;

      if (existingProd) {
        prevBasePrice = existingProd.basePrice;
        existingProd.name = row.name;
        if (row.brand !== undefined) existingProd.brand = row.brand;
        existingProd.category = row.category;
        existingProd.basePrice = row.basePrice;
        existingProd.aisle = row.aisle;
        existingProd.shelf = row.shelf;
        existingProd.aisleShelf = [row.aisle, row.shelf].filter(Boolean).join(', ');
        existingProd.lowStockThreshold = row.threshold;
        existingProd.updatedAt = nowIso;
        localUpdated++;

        if (prevBasePrice !== row.basePrice) {
          pendingHistory.push({
            supermarketId: targetSmId,
            branchId: null,
            productId: existingProd.id,
            barcode: existingProd.barcode,
            productName: existingProd.name,
            oldPrice: prevBasePrice,
            newPrice: row.basePrice,
            oldStock: null,
            newStock: null,
            changedBy: user.id,
            changedByName: user.name,
            source: 'csv_import',
            changedAt: nowIso,
          });
        }

        if (branch && prevBasePrice > 0 && row.basePrice !== prevBasePrice && Math.abs(row.basePrice - prevBasePrice) / prevBasePrice >= 0.5) {
          recordProductIssue(txData, {
            supermarketId: targetSmId,
            branchId: branch.id,
            branchName: branch.name,
            issueType: 'price_change',
            barcode: existingProd.barcode,
            productId: existingProd.id,
            productName: existingProd.name,
            detail: `CSV updated price from ${formatCurrency(prevBasePrice)} to ${formatCurrency(row.basePrice)}`,
          });
        }
      } else {
        existingProd = {
          id: `prod_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
          supermarketId: targetSmId,
          barcode: row.barcode,
          barcodeFormat: row.barcodeFormat,
          name: row.name,
          brand: row.brand,
          category: row.category,
          basePrice: row.basePrice,
          aisle: row.aisle,
          shelf: row.shelf,
          aisleShelf: [row.aisle, row.shelf].filter(Boolean).join(', '),
          lowStockThreshold: row.threshold,
          unit: 'item',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        txData.products.push(existingProd);
        localCreated++;
      }

      if (existingProd.basePrice === 0 && branch) {
        recordProductIssue(txData, {
          supermarketId: targetSmId,
          branchId: branch.id,
          branchName: branch.name,
          issueType: 'zero_price',
          barcode: existingProd.barcode,
          productId: existingProd.id,
          productName: existingProd.name,
          detail: `Product imported with ${LOCALE_CONFIG.currencySymbol} 0 base price`,
        });
      }

      if (branchId) {
        const existingBp = txData.branchProducts.find((b) => b.branchId === branchId && b.productId === existingProd!.id);
        const stockNum = typeof row.stock === 'number' ? row.stock : 50;
        if (!existingBp) {
          const newBp: BranchProduct = {
            id: `bp_${branchId}_${existingProd.id}`,
            branchId,
            productId: existingProd.id,
            priceOverride: row.branchPrice,
            stock: stockNum,
            lowStockThresholdOverride: null,
            aisleOverride: row.aisle || null,
            shelfOverride: row.shelf || null,
          };
          txData.branchProducts.push(newBp);
        } else {
          const prevBranchEffective = existingBp.priceOverride ?? (prevBasePrice ?? existingProd.basePrice);
          const prevStock = existingBp.stock;
          if (row.branchPrice !== null) existingBp.priceOverride = row.branchPrice;
          existingBp.stock = stockNum;
          existingBp.aisleOverride = row.aisle || null;
          existingBp.shelfOverride = row.shelf || null;
          const nextBranchEffective = existingBp.priceOverride ?? existingProd.basePrice;
          if (nextBranchEffective !== prevBranchEffective || prevStock !== stockNum) {
            pendingHistory.push({
              supermarketId: targetSmId,
              branchId,
              productId: existingProd.id,
              barcode: existingProd.barcode,
              productName: existingProd.name,
              oldPrice: prevBranchEffective,
              newPrice: nextBranchEffective,
              oldStock: prevStock,
              newStock: stockNum,
              changedBy: user.id,
              changedByName: user.name,
              source: 'csv_import',
              changedAt: nowIso,
            });
          }
        }
      }

      // Resolve matching missing_barcode_report and unmatched_scan issues
      for (const iss of txData.productIssues || []) {
        if (
          iss.supermarketId === targetSmId &&
          iss.barcode === row.barcode &&
          (iss.issueType === 'unmatched_scan' || iss.issueType === 'missing_barcode_report') &&
          !iss.resolvedAt
        ) {
          iss.resolvedAt = nowIso;
          iss.resolutionStatus = 'resolved';
          iss.resolvedByUserId = user.id;
        }
      }
    });

    logAudit(
      user,
      'CATALOGUE_CSV_IMPORTED',
      'product',
      targetSmId,
      `CSV import: Created ${localCreated} new products, updated ${localUpdated} products${errors.length > 0 ? `, skipped ${errors.length} invalid row(s)` : ''}`,
      targetSmId,
      branchId || null
    );

    return { createdCount: localCreated, updatedCount: localUpdated };
  });

  for (const h of pendingHistory) {
    db.recordPriceHistory(h);
  }

  res.json({
    success: true,
    createdCount,
    updatedCount,
    importedCount: validRows.length,
    skippedCount: errors.length,
    totalProcessed: validRows.length,
    errors,
    errorReportCsv: errors.length > 0 ? errorReportCsv : '',
  });
});

// Owner Activity Log (chain-scoped, branch/date/search filters, sanitized, formula-safe CSV export)
function getFilteredOwnerAuditLogs(req: Request, user: User) {
  const data = db.getRaw();
  const branchId = typeof req.query.branchId === 'string' && req.query.branchId.trim() ? req.query.branchId.trim() : null;
  const startDate = typeof req.query.startDate === 'string' && req.query.startDate.trim() ? req.query.startDate.trim() : null;
  const endDate = typeof req.query.endDate === 'string' && req.query.endDate.trim() ? req.query.endDate.trim() : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  if (branchId) {
    const branch = data.branches.find((b) => b.id === branchId);
    if (!branch || branch.supermarketId !== user.supermarketId) {
      return { errorStatus: 403 as const, error: 'Forbidden: Branch does not belong to your supermarket.' };
    }
  }

  const startMs = startDate ? Date.parse(startDate) : NaN;
  const endMs = endDate ? Date.parse(endDate) + (endDate.length <= 10 ? 86400000 - 1 : 0) : NaN;

  const branchNameMap = new Map(
    data.branches.filter((b) => b.supermarketId === user.supermarketId).map((b) => [b.id, b.name])
  );

  const logs = (data.auditLogs || [])
    .filter((l) => {
      if (l.supermarketId !== user.supermarketId) return false;
      if (branchId && l.branchId !== branchId) return false;
      const ts = Date.parse(l.timestamp);
      if (!isNaN(startMs) && ts < startMs) return false;
      if (!isNaN(endMs) && ts > endMs) return false;
      if (search) {
        const branchName = (l.branchId ? branchNameMap.get(l.branchId) : '') || '';
        const haystack = `${l.action} ${l.userName} ${l.entityType} ${l.details} ${branchName}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    })
    .slice(0, 500)
    .map((l) => ({
      id: l.id,
      timestamp: l.timestamp,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      userId: l.userId,
      userName: l.userName,
      userRole: l.userRole,
      branchId: l.branchId || null,
      branchName: l.branchId ? branchNameMap.get(l.branchId) || '' : 'Chain-wide',
      details: l.details
        .replace(/\bSc![A-Za-z0-9]{8,}\b/g, '[redacted]')
        .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[email]'),
    }));

  return { logs };
}

app.get('/api/owner/audit-logs', requireAuth, requireRole(['owner']), (req, res) => {
  const user = (req as any).user as User;
  if (!user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: No supermarket linked to this account.' });
  }
  const result = getFilteredOwnerAuditLogs(req, user);
  if ('errorStatus' in result && result.errorStatus !== undefined) {
    return res.status(result.errorStatus).json({ error: result.error });
  }
  res.json({ logs: result.logs });
});

app.get('/api/owner/audit-logs/csv', requireAuth, requireRole(['owner']), (req, res) => {
  const user = (req as any).user as User;
  if (!user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const result = getFilteredOwnerAuditLogs(req, user);
  if ('errorStatus' in result && result.errorStatus !== undefined) {
    return res.status(result.errorStatus).json({ error: result.error });
  }

  const csv =
    'timestamp,actor,role,branch,action,entity_type,details\n' +
    result.logs
      .map((l) =>
        [l.timestamp, l.userName, l.userRole, l.branchName, l.action, l.entityType, l.details]
          .map(safeCsvCell)
          .join(',')
      )
      .join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="smartcart_staff_activity_${user.supermarketId}.csv"`);
  res.send(csv);
});

// Promotions CRUD
// Promotions CRUD with strict supermarket scoping and input validation
app.get('/api/owner/promotions', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden' });
  }

  if (user.role !== 'admin' && req.query.supermarketId && req.query.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot access promotions for another supermarket.' });
  }

  const supermarketId = user.role === 'admin' ? (req.query.supermarketId as string) : user.supermarketId;
  if (!supermarketId) {
    return res.status(400).json({ error: 'Supermarket ID is required' });
  }

  if (user.role !== 'admin' && user.supermarketId !== supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot access promotions for another supermarket' });
  }

  const data = db.getRaw();
  let promos = data.promotions.filter((p) => p.supermarketId === supermarketId);
  if (user.role === 'staff' && user.branchId) {
    promos = promos.filter((p) => !p.branchId || p.branchId === user.branchId);
  }
  res.json(promos);
});

app.post('/api/owner/promotions', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden: Shoppers cannot create promotions.' });
  }

  if (user.role !== 'admin' && req.body.supermarketId && req.body.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: You cannot manage promotions for another supermarket.' });
  }

  const targetSmId = user.role === 'admin' ? req.body.supermarketId : user.supermarketId;
  if (!targetSmId || (user.role !== 'admin' && user.supermarketId !== targetSmId)) {
    return res.status(403).json({ error: 'Forbidden: You do not have permission to manage promotions for this supermarket.' });
  }

  if (user.role === 'staff' && !user.permissions?.managePromotions) {
    return res.status(403).json({ error: 'Permission denied: Staff account lacks "managePromotions" permission.' });
  }

  const { name, type, discountPercent, fixedPrice, bundleQuantity, bundlePrice, productBarcodes, branchId, startDate, endDate } = req.body;

  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Promotion name is required.' });
  }

  if (!type || !['percent_off', 'fixed_price', 'bundle'].includes(type)) {
    return res.status(400).json({ error: 'Invalid promotion type. Allowed types: percent_off, fixed_price, bundle.' });
  }

  if (!Array.isArray(productBarcodes) || productBarcodes.length === 0) {
    return res.status(400).json({ error: 'At least one product barcode is required.' });
  }

  const data = db.getRaw();

  // Verify branchId belongs to target supermarket if provided
  if (branchId) {
    const branch = data.branches.find((b) => b.id === branchId);
    if (!branch || branch.supermarketId !== targetSmId) {
      return res.status(403).json({ error: 'Branch does not belong to this supermarket.' });
    }
    if (user.role === 'staff' && user.branchId && user.branchId !== branchId) {
      return res.status(403).json({ error: 'Staff can only create promotions for their own branch.' });
    }
  }

  // Validate all product barcodes belong to this supermarket
  const smProducts = data.products.filter((p) => p.supermarketId === targetSmId);
  const smBarcodes = new Set(smProducts.map((p) => p.barcode));
  for (const bc of productBarcodes) {
    if (!smBarcodes.has(bc)) {
      return res.status(400).json({ error: `Product barcode "${bc}" does not belong to this supermarket catalogue.` });
    }
  }

  // Validate discount percentage (1-100)
  if (type === 'percent_off') {
    const pct = Number(discountPercent);
    if (isNaN(pct) || pct < 1 || pct > 100) {
      return res.status(400).json({ error: 'Discount percent must be a number between 1 and 100.' });
    }
  }

  if (type === 'fixed_price') {
    const fp = Number(fixedPrice);
    if (isNaN(fp) || fp <= 0) {
      return res.status(400).json({ error: 'Fixed price must be a positive number.' });
    }
  }

  if (type === 'bundle') {
    const bq = Number(bundleQuantity);
    const bp = Number(bundlePrice);
    if (isNaN(bq) || bq < 2 || !Number.isInteger(bq) || isNaN(bp) || bp <= 0) {
      return res.status(400).json({ error: 'Bundle must specify quantity (at least 2) and positive bundle price.' });
    }
  }

  // Validate dates: valid ISO and endDate >= startDate
  const sDate = startDate ? new Date(startDate) : new Date();
  const eDate = endDate ? new Date(endDate) : new Date(Date.now() + 86400000 * 30);
  if (isNaN(sDate.getTime()) || isNaN(eDate.getTime())) {
    return res.status(400).json({ error: 'Invalid promotion start or end date format.' });
  }
  if (eDate < sDate) {
    return res.status(400).json({ error: 'Promotion end date must be after start date.' });
  }

  const newPromo: Promotion = {
    id: `promo_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    supermarketId: targetSmId,
    branchId: branchId || null,
    name: name.trim(),
    type,
    discountPercent: discountPercent ? Number(discountPercent) : undefined,
    fixedPrice: fixedPrice ? Number(fixedPrice) : undefined,
    bundleQuantity: bundleQuantity ? Number(bundleQuantity) : undefined,
    bundlePrice: bundlePrice ? Number(bundlePrice) : undefined,
    productBarcodes,
    startDate: sDate.toISOString(),
    endDate: eDate.toISOString(),
    isActive: true,
  };

  data.promotions.push(newPromo);
  logAudit(user, 'PROMOTION_CREATED', 'promotion', newPromo.id, `Created promo "${newPromo.name}" (${newPromo.type})`, targetSmId, branchId);
  db.save();

  res.json(newPromo);
});

app.put('/api/owner/promotions/:id/toggle', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'shopper') {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const data = db.getRaw();
  const promo = data.promotions.find((p) => p.id === req.params.id);
  if (!promo) return res.status(404).json({ error: 'Promotion not found' });

  if (user.role !== 'admin' && user.supermarketId !== promo.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: You cannot modify promotions for this supermarket.' });
  }

  if (user.role === 'staff') {
    if (!user.permissions?.managePromotions) {
      return res.status(403).json({ error: 'Permission denied: Staff cannot toggle promotions.' });
    }
    if (promo.branchId && promo.branchId !== user.branchId) {
      return res.status(403).json({ error: 'Forbidden: Staff can only toggle promotions for their own branch.' });
    }
  }

  promo.isActive = !promo.isActive;
  logAudit(user, 'PROMOTION_TOGGLED', 'promotion', promo.id, `Promotion "${promo.name}" set to ${promo.isActive ? 'active' : 'inactive'}`, promo.supermarketId);
  db.save();

  res.json(promo);
});

// ==========================================
// 7B. COUPONS & PROMO CODES (OWNER + ADMIN)
// ==========================================

function sanitizeCouponForResponse(c: Coupon, data: ReturnType<typeof db.getRaw>) {
  const sm = data.supermarkets.find((s) => s.id === c.supermarketId);
  const { redemptionsByShopper: _omitted, ...safe } = c;
  return {
    ...safe,
    supermarketName: sm?.name || c.supermarketName || '',
  };
}

function normalizeDateBoundaryIso(raw: string, boundary: 'start' | 'end'): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}${boundary === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.999Z'}`;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

// Owner/Admin list coupons for supermarket (staff blocked -> 403)
app.get('/api/owner/coupons', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'owner' && req.query.supermarketId && req.query.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot access coupons for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? (req.query.supermarketId as string) : user.supermarketId;
  if (!targetSmId) {
    return res.status(400).json({ error: 'Supermarket ID is required.' });
  }
  const data = db.getRaw();
  const list = (data.coupons || [])
    .filter((c) => c.supermarketId === targetSmId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((c) => sanitizeCouponForResponse(c, data));
  return res.json(list);
});

// Owner/Admin create coupon (staff blocked -> 403)
app.post('/api/owner/coupons', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'owner' && req.body?.supermarketId && req.body.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot manage coupons for another supermarket.' });
  }
  const targetSmId = user.role === 'admin' ? req.body?.supermarketId : user.supermarketId;
  if (!targetSmId) {
    return res.status(400).json({ error: 'Supermarket ID is required.' });
  }

  const data = db.getRaw();
  if (!Array.isArray(data.coupons)) data.coupons = [];

  const body = req.body || {};
  const code = normalizeCouponCode(body.code);
  if (!COUPON_CODE_REGEX.test(code)) {
    return res.status(400).json({ error: 'Coupon code must be 4–16 uppercase letters or digits (A–Z, 0–9).' });
  }
  if (data.coupons.some((c) => c.supermarketId === targetSmId && c.code === code)) {
    return res.status(409).json({ error: `A coupon with code "${code}" already exists for this supermarket.` });
  }

  const titleEn = stripHtmlTags(String(body.titleEn || '')).slice(0, 120);
  const titleSw = stripHtmlTags(String(body.titleSw || '')).slice(0, 120);
  if (!titleEn || !titleSw) {
    return res.status(400).json({ error: 'Both English and Swahili coupon titles are required.' });
  }

  const type = body.type as CouponType;
  if (!['percent_cart', 'fixed_kes_cart', 'bonus_points', 'percent_product'].includes(type)) {
    return res.status(400).json({ error: 'Invalid coupon type.' });
  }

  const value = Number(body.value);
  if (!Number.isFinite(value) || value <= 0) {
    return res.status(400).json({ error: 'Coupon value must be a positive number.' });
  }
  if ((type === 'percent_cart' || type === 'percent_product') && (value < 1 || value > 100)) {
    return res.status(400).json({ error: 'Percentage coupon value must be between 1 and 100.' });
  }
  if (type === 'fixed_kes_cart' && value > 1000000) {
    return res.status(400).json({ error: 'Fixed discount value is too large.' });
  }
  if (type === 'bonus_points' && (!Number.isInteger(value) || value < 1 || value > 100000)) {
    return res.status(400).json({ error: 'Bonus points must be a whole number between 1 and 100,000.' });
  }

  let targetProductId: string | null = null;
  let targetBarcode: string | null = null;
  if (type === 'percent_product') {
    const rawBc = typeof body.targetBarcode === 'string' ? body.targetBarcode.trim() : '';
    const rawPid = typeof body.targetProductId === 'string' ? body.targetProductId.trim() : '';
    const prod = data.products.find(
      (p) => p.supermarketId === targetSmId && ((rawBc && p.barcode === rawBc) || (rawPid && p.id === rawPid))
    );
    if (!prod) {
      return res.status(400).json({ error: 'Selected product was not found in this supermarket catalogue.' });
    }
    targetProductId = prod.id;
    targetBarcode = prod.barcode;
  }

  let branchIds: string[] | null = null;
  if (Array.isArray(body.branchIds) && body.branchIds.length > 0) {
    const validIds: string[] = [];
    for (const bid of body.branchIds) {
      if (typeof bid !== 'string' || !bid.trim()) continue;
      const br = data.branches.find((b) => b.id === bid.trim() && b.supermarketId === targetSmId);
      if (!br) {
        return res.status(403).json({ error: 'All chosen branches must belong to your supermarket.' });
      }
      validIds.push(br.id);
    }
    branchIds = validIds.length > 0 ? Array.from(new Set(validIds)) : null;
  }

  const minCartTotalKes = Math.max(0, Number(body.minCartTotalKes) || 0);
  const startDateIso =
    normalizeDateBoundaryIso(body.startDate || new Date().toISOString().slice(0, 10), 'start') ||
    new Date().toISOString();
  const endDateIso =
    normalizeDateBoundaryIso(
      body.endDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      'end'
    ) || new Date(Date.now() + 30 * 86400000).toISOString();

  if (new Date(endDateIso).getTime() < new Date(startDateIso).getTime()) {
    return res.status(400).json({ error: 'Coupon end date must be after the start date.' });
  }

  const maxTotalUses =
    body.maxTotalUses === null || body.maxTotalUses === undefined || body.maxTotalUses === ''
      ? null
      : Math.floor(Number(body.maxTotalUses));
  if (maxTotalUses !== null && (!Number.isFinite(maxTotalUses) || maxTotalUses < 1)) {
    return res.status(400).json({ error: 'Max total uses must be at least 1 or blank for unlimited.' });
  }

  const maxUsesPerShopper =
    body.maxUsesPerShopper === null || body.maxUsesPerShopper === undefined || body.maxUsesPerShopper === ''
      ? null
      : Math.floor(Number(body.maxUsesPerShopper));
  if (maxUsesPerShopper !== null && (!Number.isFinite(maxUsesPerShopper) || maxUsesPerShopper < 1)) {
    return res.status(400).json({ error: 'Max uses per shopper must be at least 1 or blank for unlimited.' });
  }

  const nowIso = new Date().toISOString();
  const newCoupon: Coupon = {
    id: `cpn_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    supermarketId: targetSmId,
    branchIds,
    code,
    titleEn,
    titleSw,
    type,
    value: Math.round(value),
    targetProductId,
    targetBarcode,
    minCartTotalKes: Math.round(minCartTotalKes),
    startDate: startDateIso,
    endDate: endDateIso,
    maxTotalUses,
    maxUsesPerShopper,
    status: body.status === 'paused' ? 'paused' : 'active',
    hiddenCodeOnly: Boolean(body.hiddenCodeOnly),
    usedCount: 0,
    totalSavingKes: 0,
    totalBonusPointsGiven: 0,
    redemptionsByShopper: {},
    createdByUserId: user.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  data.coupons.unshift(newCoupon);
  logAudit(
    user,
    'COUPON_CREATED',
    'coupon',
    newCoupon.id,
    `Created coupon ${newCoupon.code} (${newCoupon.type}, value=${newCoupon.value})`,
    targetSmId
  );
  db.save();

  return res.status(201).json(sanitizeCouponForResponse(newCoupon, data));
});

// Owner/Admin update coupon (staff blocked -> 403)
app.put('/api/owner/coupons/:id', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const coupon = (data.coupons || []).find((c) => c.id === req.params.id);
  if (!coupon) return res.status(404).json({ error: 'Coupon not found' });

  if (user.role !== 'admin' && coupon.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot update coupon for another supermarket.' });
  }

  const body = req.body || {};
  if (body.code !== undefined) {
    const nextCode = normalizeCouponCode(body.code);
    if (!COUPON_CODE_REGEX.test(nextCode)) {
      return res.status(400).json({ error: 'Coupon code must be 4–16 uppercase letters or digits (A–Z, 0–9).' });
    }
    if (
      nextCode !== coupon.code &&
      data.coupons.some((c) => c.supermarketId === coupon.supermarketId && c.code === nextCode && c.id !== coupon.id)
    ) {
      return res.status(409).json({ error: `A coupon with code "${nextCode}" already exists.` });
    }
    coupon.code = nextCode;
  }

  if (body.titleEn !== undefined) {
    const tEn = stripHtmlTags(String(body.titleEn)).slice(0, 120);
    if (!tEn) return res.status(400).json({ error: 'English title is required.' });
    coupon.titleEn = tEn;
  }
  if (body.titleSw !== undefined) {
    const tSw = stripHtmlTags(String(body.titleSw)).slice(0, 120);
    if (!tSw) return res.status(400).json({ error: 'Swahili title is required.' });
    coupon.titleSw = tSw;
  }

  if (body.type !== undefined) {
    if (!['percent_cart', 'fixed_kes_cart', 'bonus_points', 'percent_product'].includes(body.type)) {
      return res.status(400).json({ error: 'Invalid coupon type.' });
    }
    coupon.type = body.type;
  }

  if (body.value !== undefined) {
    const value = Number(body.value);
    if (!Number.isFinite(value) || value <= 0) {
      return res.status(400).json({ error: 'Coupon value must be positive.' });
    }
    if ((coupon.type === 'percent_cart' || coupon.type === 'percent_product') && (value < 1 || value > 100)) {
      return res.status(400).json({ error: 'Percentage discount must be between 1 and 100.' });
    }
    coupon.value = Math.round(value);
  }

  if (coupon.type === 'percent_product' && (body.targetBarcode !== undefined || body.targetProductId !== undefined)) {
    const rawBc = typeof body.targetBarcode === 'string' ? body.targetBarcode.trim() : '';
    const rawPid = typeof body.targetProductId === 'string' ? body.targetProductId.trim() : '';
    const prod = data.products.find(
      (p) => p.supermarketId === coupon.supermarketId && ((rawBc && p.barcode === rawBc) || (rawPid && p.id === rawPid))
    );
    if (!prod) {
      return res.status(400).json({ error: 'Selected product was not found in this supermarket catalogue.' });
    }
    coupon.targetProductId = prod.id;
    coupon.targetBarcode = prod.barcode;
  } else if (coupon.type !== 'percent_product') {
    coupon.targetProductId = null;
    coupon.targetBarcode = null;
  }

  if (body.branchIds !== undefined) {
    if (Array.isArray(body.branchIds) && body.branchIds.length > 0) {
      const validIds: string[] = [];
      for (const bid of body.branchIds) {
        if (typeof bid !== 'string' || !bid.trim()) continue;
        const br = data.branches.find((b) => b.id === bid.trim() && b.supermarketId === coupon.supermarketId);
        if (!br) return res.status(403).json({ error: 'Invalid branch selection for this supermarket.' });
        validIds.push(br.id);
      }
      coupon.branchIds = validIds.length > 0 ? Array.from(new Set(validIds)) : null;
    } else {
      coupon.branchIds = null;
    }
  }

  if (body.minCartTotalKes !== undefined) {
    coupon.minCartTotalKes = Math.max(0, Math.round(Number(body.minCartTotalKes) || 0));
  }
  if (body.startDate !== undefined) {
    const sIso = normalizeDateBoundaryIso(body.startDate, 'start');
    if (!sIso) return res.status(400).json({ error: 'Invalid start date.' });
    coupon.startDate = sIso;
  }
  if (body.endDate !== undefined) {
    const eIso = normalizeDateBoundaryIso(body.endDate, 'end');
    if (!eIso) return res.status(400).json({ error: 'Invalid end date.' });
    coupon.endDate = eIso;
  }
  if (new Date(coupon.endDate).getTime() < new Date(coupon.startDate).getTime()) {
    return res.status(400).json({ error: 'Coupon end date must be after start date.' });
  }
  if (body.maxTotalUses !== undefined) {
    coupon.maxTotalUses =
      body.maxTotalUses === null || body.maxTotalUses === '' ? null : Math.max(1, Math.floor(Number(body.maxTotalUses)));
  }
  if (body.maxUsesPerShopper !== undefined) {
    coupon.maxUsesPerShopper =
      body.maxUsesPerShopper === null || body.maxUsesPerShopper === ''
        ? null
        : Math.max(1, Math.floor(Number(body.maxUsesPerShopper)));
  }
  if (body.status === 'active' || body.status === 'paused') {
    coupon.status = body.status;
  }
  if (body.hiddenCodeOnly !== undefined) {
    coupon.hiddenCodeOnly = Boolean(body.hiddenCodeOnly);
  }

  coupon.updatedAt = new Date().toISOString();
  logAudit(
    user,
    'COUPON_UPDATED',
    'coupon',
    coupon.id,
    `Updated coupon ${coupon.code} (status=${coupon.status})`,
    coupon.supermarketId
  );
  db.save();

  return res.json(sanitizeCouponForResponse(coupon, data));
});

// Owner/Admin delete coupon (staff blocked -> 403)
app.delete('/api/owner/coupons/:id', requireAuth, requireRole(['owner', 'admin']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const idx = (data.coupons || []).findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Coupon not found' });

  const coupon = data.coupons[idx];
  if (user.role !== 'admin' && coupon.supermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot delete coupon for another supermarket.' });
  }

  data.coupons.splice(idx, 1);
  logAudit(
    user,
    'COUPON_DELETED',
    'coupon',
    coupon.id,
    `Deleted coupon ${coupon.code}`,
    coupon.supermarketId
  );
  db.save();

  return res.json({ success: true });
});

// ==========================================
// 8. PHASE 2 COMPREHENSIVE REPORTS (OWNER, STAFF, ADMIN)
// ==========================================

// Report computation helper
function computeReports(data: any, supermarketId?: string | null, branchId?: string | null, startDate?: string, endDate?: string) {
  let carts = data.carts.filter((c: Cart) => c.status === 'completed' || c.status === 'verified');

  if (supermarketId) {
    carts = carts.filter((c: Cart) => c.supermarketId === supermarketId);
  }
  if (branchId) {
    carts = carts.filter((c: Cart) => c.branchId === branchId);
  }
  if (startDate) {
    carts = carts.filter((c: Cart) => new Date(c.createdAt) >= new Date(startDate));
  }
  if (endDate) {
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);
    carts = carts.filter((c: Cart) => new Date(c.createdAt) <= end);
  }

  // 1. Busiest Hours (0-23)
  const hourCounts = new Array(24).fill(0);
  // 2. Busiest Days (0=Sun, 1=Mon... 6=Sat)
  const dayCounts = new Array(7).fill(0);

  // 3. Most Scanned Products
  const itemCounts: Record<string, {
    barcode: string;
    name: string;
    count: number;
    scanCount: number;
    quantityPurchased: number;
    totalValue: number;
    revenue: number;
    aisle: string;
    shelf: string;
  }> = {};

  let totalItems = 0;
  let totalRevenue = 0;

  carts.forEach((c: Cart) => {
    const d = new Date(c.createdAt);
    hourCounts[d.getHours()] += 1;
    dayCounts[d.getDay()] += 1;

    totalRevenue += c.finalTotal;

    c.items.forEach((item) => {
      totalItems += item.quantity;
      if (!itemCounts[item.barcode]) {
        itemCounts[item.barcode] = {
          barcode: item.barcode,
          name: item.name,
          count: 0,
          scanCount: 0,
          quantityPurchased: 0,
          totalValue: 0,
          revenue: 0,
          aisle: item.aisle || 'Aisle 1',
          shelf: item.shelf || 'Shelf A',
        };
      }
      itemCounts[item.barcode].count += item.quantity;
      itemCounts[item.barcode].scanCount += 1;
      itemCounts[item.barcode].quantityPurchased += item.quantity;
      itemCounts[item.barcode].totalValue += item.effectiveTotal;
      itemCounts[item.barcode].revenue += item.effectiveTotal;
    });
  });

  const topProducts = Object.values(itemCounts).sort((a, b) => b.count - a.count).slice(0, 10);

  // 4. Branch Comparison
  let relevantBranches = data.branches;
  if (supermarketId) relevantBranches = relevantBranches.filter((b: Branch) => b.supermarketId === supermarketId);
  if (branchId) relevantBranches = relevantBranches.filter((b: Branch) => b.id === branchId);

  const branchStats = relevantBranches.map((br: Branch) => {
    const brCarts = carts.filter((c: Cart) => c.branchId === br.id);
    const rev = brCarts.reduce((acc: number, cur: Cart) => acc + cur.finalTotal, 0);
    const items = brCarts.reduce((acc: number, cur: Cart) => acc + cur.items.reduce((sum: number, it: CartItem) => sum + it.quantity, 0), 0);
    return {
      branchId: br.id,
      branchName: br.name,
      cartsCount: brCarts.length,
      completedCarts: brCarts.length,
      revenue: rev,
      avgCartValue: brCarts.length > 0 ? Math.round(rev / brCarts.length) : 0,
      avgCartSize: brCarts.length > 0 ? Math.round((items / brCarts.length) * 10) / 10 : 0,
      totalItemsScanned: items,
    };
  });

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const busiestHours = hourCounts.map((count: number, hour: number) => ({ hour, count }));
  const busiestDays = dayNames.map((day: string, idx: number) => ({ day, count: dayCounts[idx] || 0 }));
  const avgCartValue = carts.length > 0 ? Math.round(totalRevenue / carts.length) : 0;
  const avgCartSize = carts.length > 0 ? Math.round((totalItems / carts.length) * 10) / 10 : 0;

  return {
    kpis: {
      totalCarts: carts.length,
      totalRevenue,
      totalItems,
      avgCartValue,
      avgCartSize,
    },
    totals: {
      completedCarts: carts.length,
      totalRevenue,
      totalItems,
      avgCartValue,
      avgCartSize,
    },
    hourCounts,
    dayCounts,
    busiestHours,
    busiestDays,
    topProducts,
    branchStats,
  };
}

// Get Reports JSON (Owner, Staff with permission, Admin)
app.get('/api/reports', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const { branchId, startDate, endDate, supermarketId } = req.query as Record<string, string>;

  // Security enforcement
  let targetSmId: string | null = null;
  let targetBranchId: string | null = null;

  if (user.role === 'admin') {
    targetSmId = supermarketId || null;
    targetBranchId = branchId || null;
  } else if (user.role === 'owner') {
    if (supermarketId && supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Cannot access reports for another supermarket.' });
    }
    targetSmId = user.supermarketId || null;
    if (branchId) {
      if (!canAccessBranch(user, branchId)) {
        return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
      }
      targetBranchId = branchId;
    }
  } else if (user.role === 'staff') {
    if (!user.permissions?.viewReports) {
      return res.status(403).json({ error: 'Permission denied: Staff cannot view branch reports.' });
    }
    if (supermarketId && supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Staff can only access reports for their own supermarket.' });
    }
    if (branchId && branchId !== user.branchId) {
      return res.status(403).json({ error: 'Forbidden: Staff can only access reports for their assigned branch.' });
    }
    targetSmId = user.supermarketId || null;
    targetBranchId = user.branchId || null;
  } else {
    return res.status(403).json({ error: 'Forbidden: Insufficient role privileges to view reports.' });
  }

  const reports = computeReports(data, targetSmId, targetBranchId, startDate, endDate);
  const scanMisses = db.getScanMisses(targetSmId, 100);
  res.json({
    ...reports,
    scanMisses,
  });
});

// CSV Export for each report type
app.get('/api/reports/csv', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const { reportType, type, branchId, startDate, endDate, supermarketId } = req.query as Record<string, string>;
  const resolvedType = reportType || type || 'branches';

  let targetSmId: string | null = null;
  let targetBranchId: string | null = null;

  if (user.role === 'admin') {
    targetSmId = supermarketId || null;
    targetBranchId = branchId || null;
  } else if (user.role === 'owner') {
    if (supermarketId && supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Cannot access reports for another supermarket.' });
    }
    targetSmId = user.supermarketId || null;
    if (branchId) {
      if (!canAccessBranch(user, branchId)) {
        return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
      }
      targetBranchId = branchId;
    }
  } else if (user.role === 'staff') {
    if (!user.permissions?.viewReports) {
      return res.status(403).json({ error: 'Permission denied: Staff cannot view reports.' });
    }
    if (supermarketId && supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Staff can only access reports for their own supermarket.' });
    }
    if (branchId && branchId !== user.branchId) {
      return res.status(403).json({ error: 'Forbidden: Staff can only access reports for their assigned branch.' });
    }
    targetSmId = user.supermarketId || null;
    targetBranchId = user.branchId || null;
  } else {
    return res.status(403).json({ error: 'Forbidden: Insufficient role privileges to view reports.' });
  }

  const reports = computeReports(data, targetSmId, targetBranchId, startDate, endDate);

  let csvContent = '';
  let filename = 'smartcart_report.csv';

  const safeCell = (raw: unknown) => {
    const str = String(raw ?? '');
    const trimmed = str.trimStart();
    const guarded =
      trimmed.startsWith('=') ||
      trimmed.startsWith('+') ||
      trimmed.startsWith('-') ||
      trimmed.startsWith('@') ||
      trimmed.startsWith('\t') ||
      trimmed.startsWith('\r')
        ? `'${str}`
        : str;
    return `"${guarded.replace(/"/g, '""')}"`;
  };

  if (resolvedType === 'busiest_hours' || resolvedType === 'traffic') {
    filename = 'busiest_hours_report.csv';
    csvContent = 'hour_of_day,carts_checked_out\n' + reports.hourCounts.map((count: number, hr: number) => `${hr}:00,${count}`).join('\n');
  } else if (resolvedType === 'busiest_days') {
    filename = 'busiest_days_report.csv';
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    csvContent = 'day_of_week,carts_checked_out\n' + reports.dayCounts.map((count: number, d: number) => `${days[d]},${count}`).join('\n');
  } else if (resolvedType === 'scan_misses') {
    filename = 'scan_misses_report.csv';
    const misses = db.getScanMisses(targetSmId, 500);
    csvContent =
      'supermarket_id,barcode,miss_count,last_seen\n' +
      misses.map((m) => [m.supermarketId, m.barcode, m.count, m.lastSeen].map(safeCell).join(',')).join('\n');
  } else if (resolvedType === 'most_scanned' || resolvedType === 'products') {
    filename = 'most_scanned_products.csv';
    if (user.role === 'admin') {
      csvContent =
        'name,aisle,shelf,scans_count,total_cart_value_kes\n' +
        reports.topProducts
          .map((p: any) => [p.name, p.aisle, p.shelf, p.count, p.totalValue].map(safeCell).join(','))
          .join('\n');
    } else {
      csvContent =
        'barcode,name,aisle,shelf,scans_count,total_revenue_kes\n' +
        reports.topProducts
          .map((p: any) => [p.barcode, p.name, p.aisle, p.shelf, p.count, p.totalValue].map(safeCell).join(','))
          .join('\n');
    }
  } else {
    filename = 'branch_comparison_report.csv';
    if (user.role === 'admin') {
      csvContent =
        'branch_id,branch_name,completed_carts,items_scanned,total_cart_value_kes,avg_cart_value_kes,avg_cart_size\n' +
        reports.branchStats
          .map((b: any) =>
            [b.branchId, b.branchName, b.cartsCount, b.totalItemsScanned, b.revenue, b.avgCartValue, b.avgCartSize]
              .map(safeCell)
              .join(',')
          )
          .join('\n');
    } else {
      csvContent =
        'branch_id,branch_name,completed_carts,items_scanned,total_revenue_kes,avg_cart_value_kes,avg_cart_size\n' +
        reports.branchStats
          .map((b: any) =>
            [b.branchId, b.branchName, b.cartsCount, b.totalItemsScanned, b.revenue, b.avgCartValue, b.avgCartSize]
              .map(safeCell)
              .join(',')
          )
          .join('\n');
    }
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csvContent);
});

// Owner-only Aggregated Analytics Endpoint (scoped strictly to owner's own supermarket, 60s cache, zero PII, rate limited)
app.get('/api/owner/analytics', ownerAnalyticsRateLimiter, requireAuth, requireRole(['owner']), (req, res) => {
  const user = (req as any).user as User;
  if (!user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: No supermarket associated with this owner account.' });
  }

  const range = normalizeAnalyticsRange(req.query.range);
  if (!range) {
    return res.status(400).json({ error: 'Invalid range. Allowed: today, 7d, 30d, 90d, year.' });
  }

  const requestedSmId =
    typeof req.query.supermarketId === 'string' && req.query.supermarketId.trim()
      ? req.query.supermarketId.trim()
      : null;
  if (requestedSmId && requestedSmId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot access analytics for another supermarket.' });
  }

  const branchId =
    typeof req.query.branchId === 'string' && req.query.branchId.trim()
      ? req.query.branchId.trim()
      : null;

  const data = db.getRaw();
  if (branchId) {
    const targetBranch = data.branches.find((b) => b.id === branchId);
    if (!targetBranch || targetBranch.supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
  }

  const payload = getOwnerAnalytics(data, {
    supermarketId: user.supermarketId,
    range,
    branchId,
  });
  return res.json(payload);
});

// Owner-only Aggregated Analytics CSV Export (strictly counts/totals only, formula-safe, zero PII)
app.get('/api/owner/analytics/csv', ownerAnalyticsRateLimiter, requireAuth, requireRole(['owner']), (req, res) => {
  const user = (req as any).user as User;
  if (!user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: No supermarket associated with this owner account.' });
  }

  const range = normalizeAnalyticsRange(req.query.range);
  if (!range) {
    return res.status(400).json({ error: 'Invalid range. Allowed: today, 7d, 30d, 90d, year.' });
  }

  const requestedSmId =
    typeof req.query.supermarketId === 'string' && req.query.supermarketId.trim()
      ? req.query.supermarketId.trim()
      : null;
  if (requestedSmId && requestedSmId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Cannot access analytics for another supermarket.' });
  }

  const branchId =
    typeof req.query.branchId === 'string' && req.query.branchId.trim()
      ? req.query.branchId.trim()
      : null;

  const data = db.getRaw();
  if (branchId) {
    const targetBranch = data.branches.find((b) => b.id === branchId);
    if (!targetBranch || targetBranch.supermarketId !== user.supermarketId) {
      return res.status(403).json({ error: 'Forbidden: Branch does not belong to your supermarket.' });
    }
  }

  const payload = getOwnerAnalytics(data, {
    supermarketId: user.supermarketId,
    range,
    branchId,
  });
  const csv = buildOwnerAnalyticsCsv(payload);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="smartcart_owner_analytics_${range}.csv"`
  );
  return res.send(csv);
});

// ==========================================
// 9. SYSTEM ADMIN ENDPOINTS & ANNOUNCEMENTS & SUPPORT
// ==========================================

function computeAdminCartAuditSummary(data: ReturnType<typeof db.getRaw>): AdminCartAuditSummary {
  const audited = data.carts.filter((c) => c.auditSelected && c.auditResult);
  const totalAuditedCarts = audited.length;
  const totalMatches = audited.filter((c) => c.auditResult === 'matches').length;
  const totalMissingMismatches = audited.filter((c) => c.auditResult === 'missing').length;
  const totalExtraMismatches = audited.filter((c) => c.auditResult === 'extra').length;
  const totalMismatches = totalMissingMismatches + totalExtraMismatches;
  const matchRatePct =
    totalAuditedCarts > 0 ? Math.round((totalMatches / totalAuditedCarts) * 1000) / 10 : 0;
  const heldLoyaltyCount = data.carts.filter((c) => c.loyaltyHoldStatus === 'held').length;
  const enabledSupermarketsCount = data.supermarkets.filter((s) => Boolean(s.randomCartAuditEnabled)).length;
  return {
    totalAuditedCarts,
    totalMatches,
    totalMissingMismatches,
    totalExtraMismatches,
    totalMismatches,
    matchRatePct,
    heldLoyaltyCount,
    enabledSupermarketsCount,
  };
}

app.get('/api/admin/audit-summary', requireAuth, requireRole(['admin']), (_req, res) => {
  const data = db.getRaw();
  return res.json(computeAdminCartAuditSummary(data));
});

app.get('/api/admin/metrics', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  const coupons = data.coupons || [];
  const missingReports = (data.productIssues || []).filter((i) => i.issueType === 'missing_barcode_report');
  const unresolvedMissingReports = missingReports.filter((i) => !i.resolvedAt && !i.dismissedAt);

  res.json({
    totalChains: data.supermarkets.length,
    totalBranches: data.branches.length,
    totalShoppers: data.users.filter((u) => u.role === 'shopper').length,
    totalStaff: data.users.filter((u) => u.role === 'staff' || u.role === 'owner').length,
    totalCarts: data.carts.length,
    totalItemsScanned: data.carts.reduce((acc, cur) => acc + cur.items.reduce((sum, it) => sum + it.quantity, 0), 0),
    missingBarcodeReportsCount: missingReports.length,
    unresolvedMissingBarcodeReportsCount: unresolvedMissingReports.length,
    totalCoupons: coupons.length,
    activeCoupons: coupons.filter((c) => c.status === 'active').length,
    pausedCoupons: coupons.filter((c) => c.status === 'paused').length,
    totalCouponUses: coupons.reduce((sum, c) => sum + (c.usedCount || 0), 0),
    totalCouponSavingsKes: coupons.reduce((sum, c) => sum + (c.totalSavingKes || 0), 0),
    totalCouponBonusPointsGiven: coupons.reduce((sum, c) => sum + (c.totalBonusPointsGiven || 0), 0),
    cartAuditSummary: computeAdminCartAuditSummary(data),
  });
});

// Admin-only Coupon Aggregates & Abuse Moderation (zero shopper PII)
app.get('/api/admin/coupons', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  const coupons = (data.coupons || [])
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((c) => sanitizeCouponForResponse(c, data));

  return res.json({
    summary: {
      totalCoupons: coupons.length,
      activeCoupons: coupons.filter((c) => c.status === 'active').length,
      pausedCoupons: coupons.filter((c) => c.status === 'paused').length,
      totalUses: coupons.reduce((sum, c) => sum + (c.usedCount || 0), 0),
      totalSavingKes: coupons.reduce((sum, c) => sum + (c.totalSavingKes || 0), 0),
      totalBonusPointsGiven: coupons.reduce((sum, c) => sum + (c.totalBonusPointsGiven || 0), 0),
    },
    coupons,
  });
});

app.put('/api/admin/coupons/:id/pause', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  const coupon = (data.coupons || []).find((c) => c.id === req.params.id);
  if (!coupon) return res.status(404).json({ error: 'Coupon not found' });

  const desiredStatus = req.body?.status === 'active' ? 'active' : 'paused';
  const reason = stripHtmlTags(String(req.body?.reason || '')).slice(0, 200);
  coupon.status = desiredStatus;
  coupon.updatedAt = new Date().toISOString();

  logAudit(
    adminUser,
    desiredStatus === 'paused' ? 'ADMIN_COUPON_PAUSED' : 'ADMIN_COUPON_RESUMED',
    'coupon',
    coupon.id,
    `Admin set coupon ${coupon.code} to ${desiredStatus}${reason ? `: ${reason}` : ''}`,
    coupon.supermarketId
  );
  db.save();

  return res.json(sanitizeCouponForResponse(coupon, data));
});

// Admin-only Aggregated Analytics Endpoint (60s server cache, strict zero-PII outputs, rate limited)
app.get('/api/admin/analytics', adminAnalyticsRateLimiter, requireAuth, requireRole(['admin']), (req, res) => {
  const range = normalizeAnalyticsRange(req.query.range);
  if (!range) {
    return res.status(400).json({ error: 'Invalid range. Allowed: today, 7d, 30d, 90d, year.' });
  }
  const supermarketId =
    typeof req.query.supermarketId === 'string' && req.query.supermarketId.trim()
      ? req.query.supermarketId.trim()
      : null;
  const branchId =
    typeof req.query.branchId === 'string' && req.query.branchId.trim()
      ? req.query.branchId.trim()
      : null;

  const data = db.getRaw();
  if (supermarketId && !data.supermarkets.some((s) => s.id === supermarketId)) {
    return res.status(404).json({ error: 'Supermarket not found' });
  }
  if (branchId && !data.branches.some((b) => b.id === branchId)) {
    return res.status(404).json({ error: 'Branch not found' });
  }

  const payload = getAdminAnalytics(data, { range, supermarketId, branchId });
  return res.json(payload);
});

// Admin-only Aggregated Analytics CSV Export (strictly counts/totals only, formula-safe, zero PII)
app.get('/api/admin/analytics/csv', adminAnalyticsRateLimiter, requireAuth, requireRole(['admin']), (req, res) => {
  const range = normalizeAnalyticsRange(req.query.range);
  if (!range) {
    return res.status(400).json({ error: 'Invalid range. Allowed: today, 7d, 30d, 90d, year.' });
  }
  const supermarketId =
    typeof req.query.supermarketId === 'string' && req.query.supermarketId.trim()
      ? req.query.supermarketId.trim()
      : null;
  const branchId =
    typeof req.query.branchId === 'string' && req.query.branchId.trim()
      ? req.query.branchId.trim()
      : null;

  const data = db.getRaw();
  if (supermarketId && !data.supermarkets.some((s) => s.id === supermarketId)) {
    return res.status(404).json({ error: 'Supermarket not found' });
  }
  if (branchId && !data.branches.some((b) => b.id === branchId)) {
    return res.status(404).json({ error: 'Branch not found' });
  }

  const payload = getAdminAnalytics(data, { range, supermarketId, branchId });
  const csv = buildAnalyticsCsv(payload);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="smartcart_admin_analytics_${range}.csv"`
  );
  return res.send(csv);
});

// Admin-only detailed application inspection (includes verification details, location flags, duplicate warnings, and masked ID)
app.get('/api/admin/supermarkets/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === req.params.id);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });
  return res.json(buildAdminSupermarketDetail(sm, data));
});

// Admin-only verification checklist & notes update
app.put('/api/admin/supermarkets/:id/checklist', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === req.params.id);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });

  const { checklist, adminNotes } = req.body || {};
  if (checklist && typeof checklist === 'object') {
    const current = sm.verificationChecklist || createDefaultVerificationChecklist();
    sm.verificationChecklist = {
      businessRegistrationSeen: Boolean(checklist.businessRegistrationSeen ?? current.businessRegistrationSeen),
      kraPinSeen: Boolean(checklist.kraPinSeen ?? current.kraPinSeen),
      permitSeen: Boolean(checklist.permitSeen ?? current.permitSeen),
      phoneCalled: Boolean(checklist.phoneCalled ?? current.phoneCalled),
      emailConfirmed: Boolean(checklist.emailConfirmed ?? current.emailConfirmed),
      locationChecked: Boolean(checklist.locationChecked ?? current.locationChecked),
    };
  }
  if (typeof adminNotes === 'string') {
    sm.adminNotes = sanitizePlainText(adminNotes, 1000) || null;
  }

  logAudit(
    adminUser,
    'SUPERMARKET_CHECKLIST_UPDATED',
    'supermarket',
    sm.id,
    `Updated verification checklist for ${sm.name} (complete=${isChecklistComplete(sm.verificationChecklist)})`,
    sm.id
  );
  db.save();
  return res.json(buildAdminSupermarketDetail(sm, data));
});

// Admin-only manual confirmation for email / phone verification
app.put('/api/admin/supermarkets/:id/verify-contact', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === req.params.id);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });

  const { emailVerified, phoneVerificationStatus } = req.body || {};
  const nowIso = new Date().toISOString();
  if (!sm.verificationChecklist) {
    sm.verificationChecklist = createDefaultVerificationChecklist();
  }

  if (typeof emailVerified === 'boolean') {
    sm.emailVerified = emailVerified;
    sm.emailConfirmedAt = emailVerified ? nowIso : null;
    sm.verificationChecklist.emailConfirmed = emailVerified;
  }
  if (phoneVerificationStatus === 'verified' || phoneVerificationStatus === 'not_verified') {
    sm.phoneVerificationStatus = phoneVerificationStatus;
    sm.phoneVerifiedAt = phoneVerificationStatus === 'verified' ? nowIso : null;
    if (phoneVerificationStatus === 'verified') {
      sm.verificationChecklist.phoneCalled = true;
    }
  }

  logAudit(
    adminUser,
    'SUPERMARKET_CONTACT_VERIFIED',
    'supermarket',
    sm.id,
    `Contact verification updated for ${sm.name} (emailVerified=${Boolean(sm.emailVerified)}, phone=${sm.phoneVerificationStatus || 'not_verified'})`,
    sm.id
  );
  db.save();
  return res.json(buildAdminSupermarketDetail(sm, data));
});

// Admin-only private document download (rate-limited + audit-logged, never publicly served)
app.get('/api/admin/supermarkets/:id/documents/:docId', adminDocDownloadLimiter, requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === req.params.id);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });

  const doc = (sm.applicationDocuments || []).find((d) => d.id === req.params.docId);
  if (!doc || !doc.storedFilename) {
    return res.status(404).json({ error: 'Document not found' });
  }

  const safePath = resolveSafeApplicationDocPath(doc.storedFilename);
  if (!safePath || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Document file is no longer available on disk.' });
  }

  logAudit(
    adminUser,
    'APPLICATION_DOCUMENT_DOWNLOADED',
    'supermarket',
    sm.id,
    `Admin ${adminUser.name} downloaded document ${doc.type} (${doc.originalName}) for ${sm.name}`,
    sm.id
  );
  db.save();

  res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${doc.originalName.replace(/["\r\n]/g, '')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(safePath);
});

app.put('/api/admin/supermarkets/:id/status', requireAuth, requireRole(['admin']), async (req, res) => {
  const user = (req as any).user as User;
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Only the System Administrator can approve or manage shops.' });
  }
  const { status, language, overrideReason, reason, rejectionReason, message, needsInfoMessage } = req.body || {};
  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';
  if (!['active', 'suspended', 'pending', 'needs_info', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status. Allowed: active, suspended, needs_info, rejected, pending.' });
  }
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === req.params.id);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });

  const prevStatus = sm.status;
  const cleanOverride = sanitizePlainText(overrideReason, 500);

  // Enforce completed 6-item checklist OR explicit written override reason before approving an application
  if (status === 'active' && (prevStatus === 'pending' || prevStatus === 'needs_info')) {
    const checklistDone = isChecklistComplete(sm.verificationChecklist);
    if (!checklistDone && cleanOverride.length < 3) {
      return res.status(400).json({
        error: 'Complete all verification checklist items before approving, or provide a written override reason.',
      });
    }
    if (!checklistDone && cleanOverride) {
      sm.overrideReason = cleanOverride;
    }
  }

  sm.status = status;

  const noteMessage =
    status === 'needs_info'
      ? sanitizePlainText(needsInfoMessage ?? message ?? reason, 500)
      : status === 'rejected'
        ? sanitizePlainText(rejectionReason ?? reason ?? message, 500)
        : '';

  if (status === 'needs_info') {
    sm.needsInfoMessage = noteMessage || null;
  } else if (status === 'active') {
    sm.needsInfoMessage = null;
    sm.rejectionReason = null;
    sm.rejectedAt = null;
  } else if (status === 'rejected') {
    sm.rejectionReason = noteMessage || null;
    sm.rejectedAt = new Date().toISOString();
  }

  if (status === 'active') {
    // Activate the shop's branches when approved by admin so shoppers can immediately select the store
    data.branches.forEach((b) => {
      if (b.supermarketId === sm.id && (prevStatus === 'pending' || prevStatus === 'needs_info' || !b.isActive)) {
        b.isActive = true;
      }
    });
  } else if (status === 'suspended' || status === 'pending' || status === 'needs_info' || status === 'rejected') {
    revokeSupermarketSessions(sm.id);
  }

  const auditNote =
    status === 'active' && sm.overrideReason
      ? `Supermarket ${sm.name} approved with checklist override: ${sm.overrideReason}`
      : noteMessage
        ? `Supermarket ${sm.name} -> ${status} (${noteMessage})`
        : `Supermarket ${sm.name} ${status} by admin`;

  logAudit(user, `SUPERMARKET_${status.toUpperCase()}`, 'supermarket', sm.id, auditNote, sm.id);
  db.save();

  if (status === 'active' || status === 'rejected' || status === 'suspended' || status === 'needs_info') {
    const ownerUser =
      data.users.find((u) => u.supermarketId === sm.id && u.role === 'owner') ||
      data.users.find((u) => u.email.toLowerCase() === sm.contactEmail.toLowerCase());
    const recipient = ownerUser?.email || sm.contactEmail;
    const statusEmail = buildSupermarketStatusEmail({
      lang: emailLang,
      ownerName: ownerUser?.name || `${sm.name} Owner`,
      chainName: sm.name,
      status,
      portalUrl: status === 'active' ? `${getAppBaseUrl(req)}/store/login` : undefined,
      noteMessage: noteMessage || undefined,
    });
    await sendEmail({
      to: recipient,
      ...statusEmail,
      enforceAddressRateLimit: false,
    });
  }

  res.json(buildAdminSupermarketDetail(sm, data));
});

app.get('/api/admin/users', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  res.json(data.users);
});

app.put('/api/admin/users/:id/status', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const { status, role } = req.body;
  const data = db.getRaw();
  const targetUser = data.users.find((u) => u.id === req.params.id);
  if (!targetUser) return res.status(404).json({ error: 'User not found' });

  // STRICT RULE: The admin account cannot be deleted, suspended or demoted by anyone
  if (targetUser.role === 'admin') {
    logAudit(
      adminUser,
      'ADMIN_SUSPENSION_BLOCKED',
      'user',
      targetUser.id,
      'Blocked attempt to suspend, demote, or modify the permanent system administrator account.'
    );
    return res.status(403).json({
      error: 'The system administrator account is permanent and cannot be deleted, suspended, or demoted by anyone.',
    });
  }

  // STRICT RULE: The admin role cannot be assigned to anyone else
  if (role === 'admin') {
    logAudit(
      adminUser,
      'ADMIN_PROMOTION_BLOCKED',
      'user',
      targetUser.id,
      `Blocked attempt to assign admin role to user ${targetUser.name}. Exactly ONE admin account is permitted.`
    );
    return res.status(403).json({
      error: 'The system administrator role cannot be assigned to any other account. Exactly ONE admin account is permitted.',
    });
  }

  if (status !== undefined && status !== 'active' && status !== 'suspended') {
    return res.status(400).json({ error: 'Invalid status. Allowed values are "active" and "suspended".' });
  }

  if (role !== undefined && !['shopper', 'staff', 'owner'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role. Allowed values are "shopper", "staff", and "owner".' });
  }

  const roleChanged = Boolean(role && role !== targetUser.role);
  const suspended = status === 'suspended';

  if (status !== undefined) {
    targetUser.status = status;
  }
  if (roleChanged) {
    targetUser.role = role;
    if (!isVoiceUnlockAllowedForRole(role) && data.voiceUnlockProfiles?.[targetUser.id]) {
      delete data.voiceUnlockProfiles[targetUser.id];
    }
  }

  if (suspended || roleChanged) {
    revokeUserSessions(targetUser.id);
  }

  logAudit(
    adminUser,
    `USER_${targetUser.status.toUpperCase()}`,
    'staff',
    targetUser.id,
    `User ${targetUser.name} updated (status=${targetUser.status}, role=${targetUser.role})`
  );
  db.save();
  res.json(targetUser);
});

app.post('/api/admin/users/:id/reset-password', requireAuth, requireRole(['admin']), async (req, res) => {
  const adminUser = (req as any).user as User;
  const { newPassword, language } = req.body || {};
  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';
  const data = db.getRaw();
  const targetUser = data.users.find((u) => u.id === req.params.id);
  if (!targetUser) return res.status(404).json({ error: 'User not found' });

  // Admin password cannot be reset via user management
  if (targetUser.role === 'admin') {
    return res.status(403).json({
      error: 'The system administrator password cannot be reset via user management. Password recovery works only through the registered email address with a time-limited link.',
    });
  }

  let customPassword = typeof newPassword === 'string' && newPassword.trim() ? newPassword.trim() : '';
  if (customPassword && customPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  let generatedPassword: string | undefined;
  let finalPassword = customPassword;
  if (!finalPassword) {
    generatedPassword = generateTemporaryPassword();
    finalPassword = generatedPassword;
    targetUser.mustChangePassword = true;
    targetUser.tempPasswordExpiresAt = Date.now() + TEMP_PASSWORD_TTL_MS;
    targetUser.tempPasswordConsumed = false;
  } else {
    targetUser.mustChangePassword = false;
    targetUser.tempPasswordExpiresAt = null;
    targetUser.tempPasswordConsumed = false;
  }

  const { hash, salt } = hashPassword(finalPassword);
  data.passwords[targetUser.id] = { hash, salt };
  targetUser.failedAttempts = 0;
  targetUser.lockedUntil = null;

  revokeUserSessions(targetUser.id);

  logAudit(
    adminUser,
    'USER_PASSWORD_RESET',
    targetUser.role === 'shopper' ? 'user' : 'staff',
    targetUser.id,
    `Admin ${adminUser.name} reset password for ${targetUser.role} account ${targetUser.name} (${maskEmail(targetUser.email)}) at ${new Date().toISOString()}`,
    targetUser.supermarketId || null,
    targetUser.branchId || null
  );
  db.save();

  const notice = buildPasswordChangedEmail({ lang: emailLang, name: targetUser.name });
  await sendEmail({
    to: targetUser.email,
    ...notice,
    enforceAddressRateLimit: false,
  });

  res.json({
    success: true,
    message: `Password reset for ${targetUser.name}`,
    ...(generatedPassword
      ? { generatedPassword, expiresAt: targetUser.tempPasswordExpiresAt }
      : {}),
  });
});

// Admin helper: reset primary shop owner password directly from the Supermarkets / Shops view
app.post('/api/admin/supermarkets/:id/reset-password', requireAuth, requireRole(['admin']), async (req, res) => {
  const adminUser = (req as any).user as User;
  const { newPassword, language } = req.body || {};
  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';
  const data = db.getRaw();
  const sm = data.supermarkets.find((s) => s.id === req.params.id);
  if (!sm) return res.status(404).json({ error: 'Supermarket not found' });

  const ownerUser =
    data.users.find((u) => u.supermarketId === sm.id && u.role === 'owner') ||
    data.users.find((u) => u.email.toLowerCase() === sm.contactEmail.toLowerCase() && u.role !== 'admin');

  if (!ownerUser) {
    return res.status(404).json({ error: 'No shop owner account found for this supermarket.' });
  }

  const customPassword = typeof newPassword === 'string' && newPassword.trim() ? newPassword.trim() : '';
  if (customPassword && customPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }

  let generatedPassword: string | undefined;
  let finalPassword = customPassword;
  if (!finalPassword) {
    generatedPassword = generateTemporaryPassword();
    finalPassword = generatedPassword;
    ownerUser.mustChangePassword = true;
    ownerUser.tempPasswordExpiresAt = Date.now() + TEMP_PASSWORD_TTL_MS;
    ownerUser.tempPasswordConsumed = false;
  } else {
    ownerUser.mustChangePassword = false;
    ownerUser.tempPasswordExpiresAt = null;
    ownerUser.tempPasswordConsumed = false;
  }

  const { hash, salt } = hashPassword(finalPassword);
  data.passwords[ownerUser.id] = { hash, salt };
  ownerUser.failedAttempts = 0;
  ownerUser.lockedUntil = null;

  revokeUserSessions(ownerUser.id);

  logAudit(
    adminUser,
    'SHOP_PASSWORD_RESET',
    'supermarket',
    sm.id,
    `Admin ${adminUser.name} reset shop owner password for "${sm.name}" (${maskEmail(ownerUser.email)}) at ${new Date().toISOString()}`,
    sm.id
  );
  db.save();

  const notice = buildPasswordChangedEmail({ lang: emailLang, name: ownerUser.name });
  await sendEmail({
    to: ownerUser.email,
    ...notice,
    enforceAddressRateLimit: false,
  });

  res.json({
    success: true,
    message: `Shop password reset for ${sm.name} (${ownerUser.email})`,
    ownerEmail: ownerUser.email,
    ...(generatedPassword
      ? { generatedPassword, expiresAt: ownerUser.tempPasswordExpiresAt }
      : {}),
  });
});

// Update the single System Administrator's credentials (email, name, and/or password)
app.put('/api/admin/account', requireAuth, requireRole(['admin']), async (req, res) => {
  const adminUser = (req as any).user as User;
  const { currentPassword, newEmail, newPassword, name, language } = req.body || {};
  const emailLang: EmailLanguage = language === 'sw' ? 'sw' : 'en';

  if (!currentPassword || typeof currentPassword !== 'string') {
    return res.status(400).json({ error: 'Current password is required to update administrator credentials.' });
  }

  const data = db.getRaw();
  const dbAdmin = data.users.find((u) => u.id === adminUser.id && u.role === 'admin');
  if (!dbAdmin) {
    return res.status(404).json({ error: 'System administrator account not found.' });
  }

  const userPwd = data.passwords[dbAdmin.id];
  if (!userPwd || !verifyPassword(currentPassword, userPwd.hash, userPwd.salt)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  let emailChanged = false;
  let passwordChanged = false;

  if (newEmail !== undefined && typeof newEmail === 'string' && newEmail.trim()) {
    const cleanEmail = normalizeAndValidateEmail(newEmail);
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Please enter a valid email address format.' });
    }
    if (data.users.some((u) => u.id !== dbAdmin.id && u.email.toLowerCase() === cleanEmail)) {
      return res.status(400).json({ error: 'This email is already in use by another account.' });
    }
    if (dbAdmin.email.toLowerCase() !== cleanEmail) {
      dbAdmin.email = cleanEmail;
      emailChanged = true;
    }
  }

  if (newPassword !== undefined && typeof newPassword === 'string' && newPassword.length > 0) {
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    }
    const { hash, salt } = hashPassword(newPassword);
    data.passwords[dbAdmin.id] = { hash, salt };
    dbAdmin.mustChangePassword = false;
    dbAdmin.failedAttempts = 0;
    dbAdmin.lockedUntil = null;
    passwordChanged = true;
  }

  if (name !== undefined && typeof name === 'string' && name.trim()) {
    dbAdmin.name = name.trim();
  }

  if (emailChanged || passwordChanged) {
    // Revoke any other active admin sessions on credential change
    dbAdmin.sessionVersion = (dbAdmin.sessionVersion ?? 1) + 1;
    const currentSession = (req as any).session as SessionRecord | undefined;
    if (currentSession) {
      currentSession.sessionVersion = dbAdmin.sessionVersion;
    }
    for (const [tok, sess] of sessions.entries()) {
      if (sess.userId === dbAdmin.id && (!currentSession || tok !== currentSession.token)) {
        sessions.delete(tok);
      }
    }
  }

  logAudit(
    dbAdmin,
    'ADMIN_ACCOUNT_UPDATED',
    'user',
    dbAdmin.id,
    `System Administrator updated account credentials${emailChanged ? ` (email changed to ${dbAdmin.email})` : ''}${passwordChanged ? ' (password updated)' : ''}.`
  );
  db.save();

  if (passwordChanged) {
    const notice = buildPasswordChangedEmail({ lang: emailLang, name: dbAdmin.name });
    await sendEmail({
      to: dbAdmin.email,
      ...notice,
      enforceAddressRateLimit: false,
    });
  }

  res.json({
    success: true,
    message: 'System Administrator credentials updated successfully.',
    user: {
      ...dbAdmin,
      mustChangePassword: dbAdmin.mustChangePassword ?? false,
      isPermanentAdmin: dbAdmin.isPermanentAdmin ?? true,
    },
  });
});

// Announcements: Filters out expired announcements
app.get('/api/announcements', (req, res) => {
  const user = getAuthUser(req);
  const data = db.getRaw();
  const now = new Date();

  const list = (data.announcements || []).filter((a) => {
    // Expiry check
    if (a.expiryDate && new Date(a.expiryDate) < now) return false;
    // Supermarket scope
    if (user?.role === 'admin') return true;
    if (!a.targetSupermarketId) return true;
    return a.targetSupermarketId === user?.supermarketId;
  });

  res.json(list);
});

app.post('/api/admin/announcements', requireAuth, requireRole(['admin']), (req, res) => {
  const user = (req as any).user as User;
  const { title, message, targetSupermarketId, priority, expiryDate } = req.body;
  if (!title || !message) return res.status(400).json({ error: 'Title and message are required' });

  const data = db.getRaw();
  const newAnc: Announcement = {
    id: `anc_${Date.now()}`,
    title: title.trim(),
    message: message.trim(),
    targetSupermarketId: targetSupermarketId || null,
    priority: priority || 'normal',
    expiryDate: expiryDate ? new Date(expiryDate).toISOString() : null,
    readByUserIds: [],
    createdAt: new Date().toISOString(),
    authorName: user.name,
  };

  data.announcements.unshift(newAnc);
  db.save();

  res.json(newAnc);
});

// Mark announcement as read
app.post('/api/announcements/:id/read', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  const anc = (data.announcements || []).find((a) => a.id === req.params.id);
  if (!anc) return res.status(404).json({ error: 'Announcement not found' });

  if (anc.targetSupermarketId && user.role !== 'admin' && anc.targetSupermarketId !== user.supermarketId) {
    return res.status(403).json({ error: 'Forbidden: Announcement is for another supermarket.' });
  }

  if (!anc.readByUserIds) anc.readByUserIds = [];
  if (!anc.readByUserIds.includes(user.id)) {
    anc.readByUserIds.push(user.id);
    db.save();
  }

  res.json({ success: true, announcement: anc });
});

// Support & Complaints Inbox (includes admin-only enrichment for password reset requests)
app.get('/api/support', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const { status, category } = req.query as Record<string, string>;
  const data = db.getRaw();

  let tickets = data.supportTickets || [];

  if (user.role !== 'admin') {
    tickets = tickets.filter((t) => t.userId === user.id);
  }

  if (status) tickets = tickets.filter((t) => t.status === status);
  if (category) tickets = tickets.filter((t) => t.category === category);

  if (user.role === 'admin') {
    tickets = tickets.map((t) => {
      if (t.category !== 'password_reset' || !t.passwordResetDetails) return t;
      const details = { ...t.passwordResetDetails };
      const matched =
        details.matchedUserId
          ? data.users.find((u) => u.id === details.matchedUserId && u.role !== 'admin')
          : null;

      if (matched) {
        const sm = matched.supermarketId
          ? data.supermarkets.find((s) => s.id === matched.supermarketId)
          : null;
        const pointsBal = getLedgerBalance(data, matched.id);
        const lastCart = data.carts
          .filter((c) => c.shopperId === matched.id && c.status === 'completed')
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
        const lastBranch = lastCart ? data.branches.find((b) => b.id === lastCart.branchId) : null;
        const lastSm = lastCart ? data.supermarkets.find((s) => s.id === lastCart.supermarketId) : null;

        details.matchedAccount = true;
        details.matchedRole = matched.role as Exclude<User['role'], 'admin'>;
        details.matchedSupermarketId = sm?.id || null;
        details.matchedSupermarketName = sm?.name || null;
        details.maskedEmail = maskEmail(matched.email);
        details.maskedPhone = maskPhone(matched.phone);
        details.identityHintPointsBalance = pointsBal;
        details.identityHintLastPurchase = lastCart
          ? `${lastSm?.name || 'Store'} (${lastBranch?.name || 'Branch'}) · ${new Date(lastCart.updatedAt).toLocaleDateString()} · KES ${lastCart.finalTotal.toLocaleString()}`
          : 'No completed carts yet';
      } else {
        details.matchedAccount = false;
        details.matchedUserId = null;
        details.matchedRole = null;
        details.maskedEmail = null;
        details.maskedPhone = null;
        details.identityHintPointsBalance = null;
        details.identityHintLastPurchase = null;
      }

      return { ...t, passwordResetDetails: details };
    });
  }

  res.json(tickets);
});

app.post('/api/support', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const { subject, message, category, supermarketId } = req.body;

  const allowedCategories = ['general', 'technical', 'billing', 'catalogue', 'scanner', 'cashier', 'stock', 'other'];

  if (!subject || typeof subject !== 'string' || subject.trim().length < 3 || subject.trim().length > 100) {
    return res.status(400).json({ error: 'Ticket subject must be between 3 and 100 characters.' });
  }

  if (!message || typeof message !== 'string' || message.trim().length < 10 || message.trim().length > 2000) {
    return res.status(400).json({ error: 'Ticket message must be between 10 and 2000 characters.' });
  }

  const cleanCategory = (category || 'other').toString().trim().toLowerCase();
  if (!allowedCategories.includes(cleanCategory)) {
    return res.status(400).json({ error: `Invalid category. Allowed categories: ${allowedCategories.join(', ')}` });
  }

  const data = db.getRaw();
  const newTicket: SupportTicket = {
    id: `tkt_${Date.now()}`,
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    userPhone: user.phone,
    supermarketId: supermarketId || user.supermarketId || null,
    category: cleanCategory as any,
    subject: subject.trim(),
    message: message.trim(),
    status: 'open',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (!data.supportTickets) data.supportTickets = [];
  data.supportTickets.unshift(newTicket);
  db.save();

  res.json(newTicket);
});

app.put('/api/support/:id/reply', requireAuth, requireRole(['admin']), (req, res) => {
  const { reply, status } = req.body;
  const data = db.getRaw();
  const ticket = data.supportTickets.find((t) => t.id === req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

  if (reply) ticket.reply = reply;
  if (status) ticket.status = status;
  ticket.updatedAt = new Date().toISOString();
  db.save();

  res.json(ticket);
});

// User Feedback Submission (shopper, staff, owner) -> stored safely in Admin inbox
app.post(
  '/api/feedback',
  requireAuth,
  requireRole(['shopper', 'staff', 'owner']),
  feedbackRateLimiter,
  (req, res) => {
    const user = (req as any).user as User;
    const { rating, category, note } = req.body || {};

    const numRating = Number(rating);
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      return res.status(400).json({ error: 'Rating must be a whole number between 1 and 5.' });
    }

    const allowedFeedbackCats: FeedbackCategory[] = ['bug', 'idea', 'praise', 'other'];
    const cleanFeedbackCat = String(category || '').trim().toLowerCase() as FeedbackCategory;
    if (!allowedFeedbackCats.includes(cleanFeedbackCat)) {
      return res.status(400).json({ error: 'Category must be one of: bug, idea, praise, other.' });
    }

    const rawNote = typeof note === 'string' ? note : '';
    const sanitizedNote = stripHtmlTags(rawNote).slice(0, 500);
    if (!sanitizedNote) {
      return res.status(400).json({ error: 'Feedback note cannot be empty (max 500 characters).' });
    }

    const nowIso = new Date().toISOString();
    const data = db.getRaw();
    if (!Array.isArray(data.supportTickets)) data.supportTickets = [];

    const entry: SupportTicket = {
      id: `fbk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      userPhone: user.phone,
      userRole: user.role,
      supermarketId: user.supermarketId || null,
      category: 'feedback',
      feedbackCategory: cleanFeedbackCat,
      rating: numRating,
      subject: `Feedback (${cleanFeedbackCat}, ${numRating}/5)`,
      message: sanitizedNote,
      status: 'open',
      isRead: false,
      readAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    data.supportTickets.unshift(entry);
    db.save();

    res.status(201).json({
      success: true,
      feedback: {
        id: entry.id,
        rating: entry.rating,
        feedbackCategory: entry.feedbackCategory,
        message: entry.message,
        createdAt: entry.createdAt,
      },
    });
  }
);

app.put('/api/admin/feedback/:id/read', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  const ticket = (data.supportTickets || []).find((t) => t.id === req.params.id && t.category === 'feedback');
  if (!ticket) {
    return res.status(404).json({ error: 'Feedback entry not found.' });
  }
  const nextRead = req.body?.isRead !== false;
  ticket.isRead = nextRead;
  ticket.readAt = nextRead ? new Date().toISOString() : null;
  ticket.status = nextRead ? 'resolved' : 'open';
  ticket.updatedAt = new Date().toISOString();
  db.save();
  res.json({ success: true, ticket });
});

app.get('/api/admin/feedback/export', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  const feedbacks = (data.supportTickets || []).filter((t) => t.category === 'feedback');
  const total = feedbacks.length;
  const unread = feedbacks.filter((f) => !f.isRead).length;
  const byCategory: Record<FeedbackCategory, number> = { bug: 0, idea: 0, praise: 0, other: 0 };
  const byRating: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let ratingSum = 0;
  let ratingCount = 0;

  for (const fb of feedbacks) {
    const cat = fb.feedbackCategory || 'other';
    if (cat in byCategory) byCategory[cat] += 1;
    if (typeof fb.rating === 'number' && fb.rating >= 1 && fb.rating <= 5) {
      byRating[fb.rating] = (byRating[fb.rating] || 0) + 1;
      ratingSum += fb.rating;
      ratingCount += 1;
    }
  }

  const averageRating = ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 100) / 100 : 0;

  if (String(req.query.format || '').toLowerCase() === 'csv') {
    const lines = [
      'metric,key,count',
      ['summary', 'total_feedback', total].map(safeCsvCell).join(','),
      ['summary', 'unread_feedback', unread].map(safeCsvCell).join(','),
      ['summary', 'average_rating', averageRating].map(safeCsvCell).join(','),
      ...(['bug', 'idea', 'praise', 'other'] as FeedbackCategory[]).map((c) =>
        ['category', c, byCategory[c]].map(safeCsvCell).join(',')
      ),
      ...[1, 2, 3, 4, 5].map((r) => ['rating', `${r}_stars`, byRating[r] || 0].map(safeCsvCell).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="smartcart_feedback_aggregate_summary.csv"');
    return res.send(lines.join('\n'));
  }

  res.json({
    total,
    unread,
    averageRating,
    byCategory,
    byRating,
  });
});

// Admin System Health (zero secrets / env vars)
app.get('/api/admin/health', requireAuth, requireRole(['admin']), (_req, res) => {
  const data = db.getRaw();
  const dbPath = getDbFilePath();
  const dbStorage = db.getStorageStatus();
  let dbSizeBytes = 0;
  let freeDiskBytes: number | null = null;

  try {
    if (fs.existsSync(dbPath)) {
      dbSizeBytes = fs.statSync(dbPath).size;
    }
  } catch {
    dbSizeBytes = 0;
  }

  try {
    if (typeof (fs as any).statfsSync === 'function') {
      const stats = (fs as any).statfsSync(path.dirname(dbPath));
      if (stats && Number.isFinite(stats.bavail) && Number.isFinite(stats.bsize)) {
        freeDiskBytes = Number(stats.bavail) * Number(stats.bsize);
      }
    }
  } catch {
    freeDiskBytes = null;
  }

  const isProd = process.env.NODE_ENV === 'production';
  const normalizedPath = dbPath.replace(/\\/g, '/');
  const isTempDir = normalizedPath.startsWith('/tmp/') || normalizedPath.startsWith('/var/tmp/');
  const isOnPersistentMount = normalizedPath === '/var/data' || normalizedPath.startsWith('/var/data/');
  const isDbWritable = dbStorage.isDbWritable;
  const inMemoryOnly = dbStorage.inMemoryOnly;
  const isPersistentStorageLikely =
    isDbWritable && !inMemoryOnly && !isTempDir && (!isProd || isOnPersistentMount);
  const storageStatusLabel = isPersistentStorageLikely ? 'Persistent storage' : 'Storage not persistent';
  const storageWarning =
    !isDbWritable || inMemoryOnly
      ? dbStorage.storageWarning ||
        'Storage not persistent: DB_PATH is not writable. Running with an in-memory database; attach a persistent disk or change DB_PATH.'
      : isProd && !isOnPersistentMount
        ? 'Storage not persistent: DB_PATH is not on /var/data in production. Mount a persistent disk at /var/data and set DB_PATH=/var/data/smartcart-db.json.'
        : isTempDir
          ? 'Storage not persistent: Database is stored in a temporary directory; mount a persistent disk volume for production.'
          : null;

  const now = Date.now();
  const cutoff24h = now - 24 * 60 * 60 * 1000;
  const errorsLast24h = serverErrorTimestamps.filter((ts) => ts >= cutoff24h).length;

  const todayUtc = new Date(now).toISOString().slice(0, 10);
  const aiUsageToday = (data.aiUsageLogs || []).filter(
    (entry) => Number.isFinite(entry.createdAt) && new Date(entry.createdAt).toISOString().slice(0, 10) === todayUtc
  ).length;
  const aiDailyCap = getAiGlobalDailyCap();
  const emailStats = getEmailDailyStats();
  const backupTelemetry = getBackupTelemetry();
  const backupsList = listBackups();

  res.json({
    uptimeSeconds: Math.floor((now - SERVER_STARTED_AT) / 1000),
    appVersion: cachedPackageVersion,
    nodeVersion: process.version,
    dbSizeBytes,
    freeDiskBytes,
    isDbWritable,
    inMemoryOnly,
    isPersistentStorageLikely,
    isPersistentDiskPath: isOnPersistentMount,
    isProductionMode: isProd,
    storageStatusLabel,
    storageWarning,
    lastBackupAt: backupTelemetry.lastBackupAt,
    lastBackupStatus: backupTelemetry.lastBackupStatus,
    backupsEnabled: backupTelemetry.backupsEnabled,
    lastBackupMessage: backupTelemetry.lastBackupMessage || null,
    backupCount: backupsList.length,
    backupKeepCount: getBackupKeepCount(),
    backupIntervalHours: getBackupIntervalHours(),
    errorsLast24h,
    emailUsageToday: emailStats.usedToday,
    emailDailyCap: emailStats.dailyCap,
    aiUsageToday,
    aiDailyCap,
    activeSessionsCount: sessions.size,
  });
});

// Admin Backups: List, Create, Download (rate-limited & audit-logged), Restore (requires admin password, clears sessions)
app.get('/api/admin/backups', requireAuth, requireRole(['admin']), (_req, res) => {
  res.json({
    backups: listBackups(),
    keepCount: getBackupKeepCount(),
    intervalHours: getBackupIntervalHours(),
    telemetry: getBackupTelemetry(),
  });
});

app.post('/api/admin/backups', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  try {
    const metadata = createBackup('manual');
    if (!metadata) {
      const tel = getBackupTelemetry();
      return res.status(tel.lastBackupStatus === 'disabled' ? 503 : 500).json({
        error: tel.lastBackupMessage || 'Backups are disabled because backup storage is not writable.',
        status: tel.lastBackupStatus,
        backups: listBackups(),
      });
    }
    logAudit(
      adminUser,
      'ADMIN_BACKUP_CREATED',
      'security',
      metadata.filename,
      `Admin ${adminUser.name} created database backup ${metadata.filename} (${metadata.sizeBytes} bytes).`
    );
    db.save();
    res.status(201).json({ success: true, backup: metadata, backups: listBackups() });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to create database backup.' });
  }
});

app.get(
  '/api/admin/backups/:filename/download',
  adminBackupDownloadLimiter,
  requireAuth,
  requireRole(['admin']),
  (req, res) => {
    const adminUser = (req as any).user as User;
    const safePath = resolveSafeBackupPath(req.params.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      return res.status(404).json({ error: 'Backup file not found.' });
    }

    logAudit(
      adminUser,
      'ADMIN_BACKUP_DOWNLOADED',
      'security',
      path.basename(safePath),
      `Admin ${adminUser.name} downloaded full database backup ${path.basename(safePath)} (contains password hashes).`
    );
    db.save();

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(safePath)}"`);
    res.send(fs.readFileSync(safePath, 'utf-8'));
  }
);

app.post('/api/admin/backups/restore', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const { password, backupJson } = req.body || {};

  if (!password || typeof password !== 'string') {
    return res.status(400).json({ error: 'Admin password confirmation is required to restore a backup.' });
  }

  const currentData = db.getRaw();
  const adminPass = currentData.passwords?.[adminUser.id];
  if (!adminPass || !verifyPassword(password, adminPass.hash, adminPass.salt)) {
    return res.status(401).json({ error: 'Invalid administrator password.' });
  }

  if (backupJson === undefined || backupJson === null || backupJson === '') {
    return res.status(400).json({ error: 'Backup JSON payload is required.' });
  }

  let parsedPayload: unknown = backupJson;
  if (typeof backupJson === 'string') {
    try {
      parsedPayload = JSON.parse(backupJson);
    } catch {
      return res.status(400).json({ error: 'Corrupt backup file: Invalid JSON syntax.' });
    }
  }

  const validation = validateDatabaseBackupPayload(parsedPayload);
  if (!validation.valid) {
    return res.status(400).json({ error: 'error' in validation ? validation.error : 'Invalid backup format.' });
  }

  // Save a safety pre-restore backup before replacing live database state (skip gracefully if backups disabled)
  const preRestoreMeta = createBackup('pre-restore');
  const backupTel = getBackupTelemetry();
  if (!preRestoreMeta && backupTel.lastBackupStatus !== 'disabled') {
    return res.status(500).json({
      error: `Unable to save safety pre-restore backup before restoring: ${backupTel.lastBackupMessage || 'unknown error'}`,
    });
  }

  db.restoreDatabaseData(validation.data);

  logAudit(
    adminUser,
    'ADMIN_BACKUP_RESTORED',
    'security',
    adminUser.id,
    `Admin ${adminUser.name} restored database from backup (pre-restore snapshot: ${preRestoreMeta ? preRestoreMeta.filename : 'disabled - non-writable storage'}). All active sessions cleared.`
  );
  db.save();

  // Clear all active user & admin sessions so everyone must re-authenticate cleanly
  sessions.clear();
  clearAnalyticsCache();

  res.json({
    success: true,
    preRestoreBackup: preRestoreMeta,
    sessionsCleared: true,
    message: 'Database restored successfully. All active sessions have been signed out.',
  });
});

// Admin updates identity verification checklist on a password reset support request
app.put('/api/support/:id/verify-identity', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const { phoneConfirmed, lastPurchaseOrPointsConfirmed } = req.body || {};
  const data = db.getRaw();
  const ticket = (data.supportTickets || []).find((t) => t.id === req.params.id);
  if (!ticket || ticket.category !== 'password_reset' || !ticket.passwordResetDetails) {
    return res.status(404).json({ error: 'Password reset request not found.' });
  }
  if (ticket.status === 'completed' || ticket.status === 'rejected') {
    return res.status(400).json({ error: `Request is already ${ticket.status}.` });
  }

  const nextPhone = Boolean(phoneConfirmed);
  const nextSecondary = Boolean(lastPurchaseOrPointsConfirmed);
  const nowIso = new Date().toISOString();
  ticket.passwordResetDetails.identityChecked = {
    phoneConfirmed: nextPhone,
    lastPurchaseOrPointsConfirmed: nextSecondary,
    verifiedByUserId: adminUser.id,
    verifiedByName: adminUser.name,
    verifiedAt: nowIso,
  };
  if (nextPhone && nextSecondary) {
    ticket.status = 'verified';
  } else if (ticket.status === 'verified') {
    ticket.status = 'open';
  }
  ticket.updatedAt = nowIso;

  logAudit(
    adminUser,
    'PASSWORD_RESET_IDENTITY_CHECKED',
    'user',
    ticket.passwordResetDetails.matchedUserId || ticket.id,
    `Admin ${adminUser.name} updated identity checklist on password reset request ${ticket.id} (phoneConfirmed=${nextPhone}, purchaseOrPointsConfirmed=${nextSecondary}).`
  );
  db.save();

  res.json(ticket);
});

// Admin generates a one-time 24h temporary password for a matching non-admin account from a support request
app.post('/api/support/:id/generate-temp-password', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const { phoneConfirmed, lastPurchaseOrPointsConfirmed } = req.body || {};
  const data = db.getRaw();
  const ticket = (data.supportTickets || []).find((t) => t.id === req.params.id);
  if (!ticket || ticket.category !== 'password_reset' || !ticket.passwordResetDetails) {
    return res.status(404).json({ error: 'Password reset request not found.' });
  }

  if (ticket.status === 'completed' || ticket.status === 'rejected') {
    return res.status(400).json({ error: `Cannot generate password for ${ticket.status} request.` });
  }

  const existingChecklist = ticket.passwordResetDetails.identityChecked;
  const isPhoneOk = phoneConfirmed !== undefined ? Boolean(phoneConfirmed) : Boolean(existingChecklist?.phoneConfirmed);
  const isSecondaryOk =
    lastPurchaseOrPointsConfirmed !== undefined
      ? Boolean(lastPurchaseOrPointsConfirmed)
      : Boolean(existingChecklist?.lastPurchaseOrPointsConfirmed);

  if (!isPhoneOk || !isSecondaryOk) {
    return res.status(400).json({
      error: 'Complete both identity verification checks (phone number and last purchase or points balance) before generating a temporary password.',
    });
  }

  const targetId = ticket.passwordResetDetails.matchedUserId;
  if (!targetId) {
    return res.status(400).json({ error: 'No matching account found for this request.' });
  }

  const targetUser = data.users.find((u) => u.id === targetId);
  if (!targetUser) {
    return res.status(404).json({ error: 'Matched user account no longer exists.' });
  }

  // Strictly block resetting system admin account through this flow
  if (targetUser.role === 'admin') {
    return res.status(403).json({
      error: 'The system administrator account cannot be reset through this flow.',
    });
  }

  const tempPassword = generateTemporaryPassword();
  const { hash, salt } = hashPassword(tempPassword);
  data.passwords[targetUser.id] = { hash, salt };
  targetUser.mustChangePassword = true;
  targetUser.tempPasswordExpiresAt = Date.now() + TEMP_PASSWORD_TTL_MS;
  targetUser.tempPasswordConsumed = false;
  targetUser.failedAttempts = 0;
  targetUser.lockedUntil = null;

  revokeUserSessions(targetUser.id);

  const nowIso = new Date().toISOString();
  ticket.status = 'completed';
  ticket.updatedAt = nowIso;
  ticket.passwordResetDetails.identityChecked = {
    phoneConfirmed: true,
    lastPurchaseOrPointsConfirmed: true,
    verifiedByUserId: adminUser.id,
    verifiedByName: adminUser.name,
    verifiedAt: nowIso,
  };
  ticket.passwordResetDetails.tempPasswordExpiresAt = targetUser.tempPasswordExpiresAt;
  ticket.passwordResetDetails.resolvedByUserId = adminUser.id;
  ticket.passwordResetDetails.resolvedByName = adminUser.name;
  ticket.passwordResetDetails.resolvedAt = nowIso;

  logAudit(
    adminUser,
    'PASSWORD_RESET_TEMP_GENERATED',
    targetUser.role === 'owner' ? 'supermarket' : 'user',
    targetUser.id,
    `Admin ${adminUser.name} verified identity and generated a 24h temporary password for ${targetUser.role} account ${targetUser.name} (${maskEmail(targetUser.email)}) for request ${ticket.id} at ${nowIso}.`,
    targetUser.supermarketId || null,
    targetUser.branchId || null
  );
  db.save();

  res.json({
    success: true,
    tempPassword,
    expiresAt: targetUser.tempPasswordExpiresAt,
    ticket,
  });
});

// Admin rejects a password reset request with a reason
app.put('/api/support/:id/reject', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const { reason } = req.body || {};
  if (!reason || typeof reason !== 'string' || reason.trim().length < 3 || reason.trim().length > 300) {
    return res.status(400).json({ error: 'Rejection reason is required (3-300 characters).' });
  }

  const data = db.getRaw();
  const ticket = (data.supportTickets || []).find((t) => t.id === req.params.id);
  if (!ticket || ticket.category !== 'password_reset' || !ticket.passwordResetDetails) {
    return res.status(404).json({ error: 'Password reset request not found.' });
  }

  if (ticket.status === 'completed') {
    return res.status(400).json({ error: 'Completed request cannot be rejected.' });
  }

  const nowIso = new Date().toISOString();
  ticket.status = 'rejected';
  ticket.updatedAt = nowIso;
  ticket.passwordResetDetails.rejectionReason = reason.trim();
  ticket.passwordResetDetails.resolvedByUserId = adminUser.id;
  ticket.passwordResetDetails.resolvedByName = adminUser.name;
  ticket.passwordResetDetails.resolvedAt = nowIso;

  logAudit(
    adminUser,
    'PASSWORD_RESET_REQUEST_REJECTED',
    'user',
    ticket.passwordResetDetails.matchedUserId || ticket.id,
    `Admin ${adminUser.name} rejected password reset request ${ticket.id} at ${nowIso}: ${reason.trim()}`
  );
  db.save();

  res.json({ success: true, ticket });
});

// Platform Audit Logs (Admin: everything, Owner: chain-scoped)
app.get('/api/audit-logs', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  if (user.role === 'admin') {
    return res.json(data.auditLogs.slice(0, 150));
  }
  if (user.role === 'owner') {
    return res.json(data.auditLogs.filter((l) => l.supermarketId === user.supermarketId).slice(0, 150));
  }
  res.status(403).json({ error: 'Forbidden' });
});

// ==========================================
// 11. LOYALTY LEDGER, REWARDS CATALOGUE & REDEMPTION APIS
// ==========================================

function ensureLoyaltyContainers(data: ReturnType<typeof db.getRaw>) {
  if (!data.loyaltySettings) data.loyaltySettings = createDefaultLoyaltySettings();
  if (!Array.isArray(data.loyaltyLedger)) data.loyaltyLedger = [];
  if (!data.loyaltyBalances || typeof data.loyaltyBalances !== 'object') data.loyaltyBalances = {};
  if (!Array.isArray(data.loyaltyTransactions)) data.loyaltyTransactions = [];
  if (!Array.isArray(data.rewards)) data.rewards = [];
  if (!Array.isArray(data.rewardRedemptions)) data.rewardRedemptions = [];
}

function getLedgerBalance(data: ReturnType<typeof db.getRaw>, userId: string): number {
  ensureLoyaltyContainers(data);
  return data.loyaltyLedger
    .filter((e) => e.userId === userId)
    .reduce((sum, e) => sum + e.amount, 0);
}

function getStoredBalance(data: ReturnType<typeof db.getRaw>, userId: string): number {
  ensureLoyaltyContainers(data);
  return data.loyaltyBalances[userId] ?? 0;
}

function getLifetimeEarnedPoints(data: ReturnType<typeof db.getRaw>, userId: string): number {
  ensureLoyaltyContainers(data);
  const netEarned = data.loyaltyLedger
    .filter((e) => e.userId === userId && (e.type === 'earn' || e.type === 'reversal' || (e.type === 'adjustment' && e.amount > 0)))
    .reduce((sum, e) => sum + e.amount, 0);
  return Math.max(0, netEarned);
}

function computeTierFromLifetime(lifetimePoints: number, settings: LoyaltySettings): {
  tier: 'Bronze' | 'Silver' | 'Gold';
  nextTier: 'Silver' | 'Gold' | null;
  pointsToNextTier: number;
  tierBonusPerCart: number;
} {
  const silverThresh = Math.max(1, settings.tierThresholds?.silver ?? 500);
  const goldThresh = Math.max(silverThresh + 1, settings.tierThresholds?.gold ?? 1500);
  if (lifetimePoints >= goldThresh) {
    return {
      tier: 'Gold',
      nextTier: null,
      pointsToNextTier: 0,
      tierBonusPerCart: settings.tierBonuses?.gold ?? 5,
    };
  }
  if (lifetimePoints >= silverThresh) {
    return {
      tier: 'Silver',
      nextTier: 'Gold',
      pointsToNextTier: goldThresh - lifetimePoints,
      tierBonusPerCart: settings.tierBonuses?.silver ?? 2,
    };
  }
  return {
    tier: 'Bronze',
    nextTier: 'Silver',
    pointsToNextTier: silverThresh - lifetimePoints,
    tierBonusPerCart: settings.tierBonuses?.bronze ?? 0,
  };
}

function appendLedgerEntry(
  data: ReturnType<typeof db.getRaw>,
  params: {
    userId: string;
    type: LoyaltyLedgerEntryType;
    amount: number;
    reason: string;
    cartId?: string | null;
    cartShortCode?: string | null;
    redemptionId?: string | null;
    supermarketId?: string | null;
    supermarketName?: string | null;
    branchId?: string | null;
    branchName?: string | null;
    amountSpent?: number | null;
    createdByUserId?: string | null;
  }
): LoyaltyLedgerEntry {
  ensureLoyaltyContainers(data);
  const currentBal = getLedgerBalance(data, params.userId);
  const nextBalance = currentBal + params.amount;
  if (nextBalance < 0) {
    throw new Error('Loyalty points balance cannot go negative.');
  }

  const entry: LoyaltyLedgerEntry = {
    id: `led_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    userId: params.userId,
    type: params.type,
    amount: params.amount,
    balanceAfter: nextBalance,
    reason: params.reason,
    cartId: params.cartId ?? null,
    cartShortCode: params.cartShortCode ?? null,
    redemptionId: params.redemptionId ?? null,
    supermarketId: params.supermarketId ?? null,
    supermarketName: params.supermarketName ?? null,
    branchId: params.branchId ?? null,
    branchName: params.branchName ?? null,
    amountSpent: params.amountSpent ?? null,
    createdByUserId: params.createdByUserId ?? null,
    createdAt: new Date().toISOString(),
  };

  data.loyaltyLedger.unshift(entry);
  data.loyaltyBalances[params.userId] = nextBalance;
  return entry;
}

function getEarnedWindowTotals(data: ReturnType<typeof db.getRaw>, userId: string): {
  earnedToday: number;
  earnedThisMonth: number;
} {
  ensureLoyaltyContainers(data);
  const now = new Date();
  const todayPrefix = now.toISOString().slice(0, 10); // YYYY-MM-DD
  const monthPrefix = now.toISOString().slice(0, 7); // YYYY-MM

  let earnedToday = 0;
  let earnedThisMonth = 0;

  for (const e of data.loyaltyLedger) {
    if (e.userId !== userId) continue;
    if (e.type !== 'earn' && e.type !== 'reversal') continue;
    if (e.createdAt.startsWith(monthPrefix)) {
      earnedThisMonth += e.amount;
    }
    if (e.createdAt.startsWith(todayPrefix)) {
      earnedToday += e.amount;
    }
  }

  return {
    earnedToday: Math.max(0, earnedToday),
    earnedThisMonth: Math.max(0, earnedThisMonth),
  };
}

function applyPointsExpiryIfEnabled(data: ReturnType<typeof db.getRaw>, userId: string): number {
  ensureLoyaltyContainers(data);
  const settings = data.loyaltySettings;
  if (!settings.pointsExpiryEnabled || !settings.pointsExpiryDays || settings.pointsExpiryDays <= 0) {
    return 0;
  }

  const cutoffMs = Date.now() - settings.pointsExpiryDays * 86400 * 1000;
  const expiredAlready = Math.abs(
    data.loyaltyLedger
      .filter((e) => e.userId === userId && e.type === 'expiry')
      .reduce((s, e) => s + e.amount, 0)
  );
  const spentOrReversed = Math.abs(
    data.loyaltyLedger
      .filter((e) => e.userId === userId && e.amount < 0 && e.type !== 'expiry')
      .reduce((s, e) => s + e.amount, 0)
  );
  const oldEarned = data.loyaltyLedger
    .filter((e) => e.userId === userId && e.amount > 0 && new Date(e.createdAt).getTime() < cutoffMs)
    .reduce((s, e) => s + e.amount, 0);

  const unspentExpired = Math.max(0, oldEarned - spentOrReversed - expiredAlready);
  const currentBal = getLedgerBalance(data, userId);
  const toExpire = Math.min(currentBal, unspentExpired);

  if (toExpire > 0) {
    appendLedgerEntry(data, {
      userId,
      type: 'expiry',
      amount: -toExpire,
      reason: `Points expired after ${settings.pointsExpiryDays} days`,
      createdByUserId: 'system',
    });
    db.save();
  }
  return toExpire;
}

function awardPointsForVerifiedCart(
  data: ReturnType<typeof db.getRaw>,
  cart: Cart,
  verifierUser: User
): number {
  ensureLoyaltyContainers(data);

  // Never award from unverified carts
  if (cart.status !== 'verified' && cart.status !== 'completed') {
    return 0;
  }

  // Strict idempotency: a cart can be evaluated & awarded at most once
  if (
    cart.loyaltyEvaluated ||
    data.loyaltyLedger.some((e) => e.cartId === cart.id && e.type === 'earn') ||
    data.loyaltyTransactions.some((tx) => tx.cartId === cart.id)
  ) {
    return 0;
  }

  cart.loyaltyEvaluated = true;

  // Only registered active shopper accounts accrue points (frozen if suspended; guests cannot farm)
  const shopperUser = data.users.find((u) => u.id === cart.shopperId);
  if (!shopperUser || shopperUser.role !== 'shopper' || shopperUser.status !== 'active') {
    cart.loyaltyPointsEarned = 0;
    return 0;
  }

  const settings = data.loyaltySettings;
  const qualifiesBasePoints = cart.finalTotal >= Math.max(0, settings.minCartValueKes);
  const couponBonusPts = Math.max(0, Number(cart.couponBonusPoints) || 0);

  if (!qualifiesBasePoints && couponBonusPts <= 0) {
    cart.loyaltyPointsEarned = 0;
    return 0;
  }

  const lifetimeBefore = getLifetimeEarnedPoints(data, shopperUser.id);
  const tierInfo = computeTierFromLifetime(lifetimeBefore, settings);
  const spendPoints = qualifiesBasePoints
    ? Math.floor(cart.finalTotal / Math.max(1, settings.pointsPerKesAmount))
    : 0;
  const baseCartBonus = qualifiesBasePoints
    ? Math.max(0, settings.bonusPointsPerVerifiedCart) + Math.max(0, tierInfo.tierBonusPerCart)
    : 0;
  const rawPoints = Math.max(0, spendPoints + baseCartBonus + couponBonusPts);

  const { earnedToday, earnedThisMonth } = getEarnedWindowTotals(data, shopperUser.id);
  const dailyRemaining = Math.max(0, settings.dailyCapPoints - earnedToday);
  const monthlyRemaining = Math.max(0, settings.monthlyCapPoints - earnedThisMonth);
  const awardedPoints = Math.max(0, Math.min(rawPoints, dailyRemaining, monthlyRemaining));

  // If cart was selected for audit and cashier recorded a mismatch, hold loyalty points until cashier or owner confirms
  if (
    cart.auditSelected &&
    (cart.auditResult === 'missing' || cart.auditResult === 'extra') &&
    cart.loyaltyHoldStatus !== 'released'
  ) {
    cart.loyaltyHoldStatus = 'held';
    cart.loyaltyHeldPoints = awardedPoints;
    cart.loyaltyPointsEarned = 0;

    logAudit(
      verifierUser,
      'LOYALTY_POINTS_HELD',
      'loyalty',
      cart.id,
      `Held ${awardedPoints} loyalty pts for cart ${cart.shortCode} pending audit confirmation (${cart.auditResult})`,
      cart.supermarketId,
      cart.branchId
    );
    return 0;
  }

  if (awardedPoints <= 0) {
    cart.loyaltyPointsEarned = 0;
    return 0;
  }

  const sm = data.supermarkets.find((s) => s.id === cart.supermarketId);
  const br = data.branches.find((b) => b.id === cart.branchId);
  const createdAt = cart.verifiedAt || new Date().toISOString();

  appendLedgerEntry(data, {
    userId: shopperUser.id,
    type: 'earn',
    amount: awardedPoints,
    reason: `Verified cart ${cart.shortCode} at ${br?.name || 'branch'} (KES ${cart.finalTotal.toLocaleString()})`,
    cartId: cart.id,
    cartShortCode: cart.shortCode,
    supermarketId: cart.supermarketId,
    supermarketName: sm?.name || 'Supermarket',
    branchId: cart.branchId,
    branchName: br?.name || 'Branch',
    amountSpent: cart.finalTotal,
    createdByUserId: verifierUser.id,
  });

  data.loyaltyTransactions.unshift({
    id: `lpt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ownerKey: shopperUser.id,
    userId: shopperUser.id,
    supermarketId: cart.supermarketId,
    supermarketName: sm?.name || 'Supermarket',
    branchId: cart.branchId,
    branchName: br?.name || 'Branch',
    cartId: cart.id,
    cartShortCode: cart.shortCode,
    amountSpent: cart.finalTotal,
    pointsEarned: awardedPoints,
    createdAt,
  });

  cart.loyaltyPointsEarned = awardedPoints;
  if (!cart.loyaltyHoldStatus) {
    cart.loyaltyHoldStatus = 'none';
  }

  logAudit(
    verifierUser,
    'LOYALTY_POINTS_EARNED',
    'loyalty',
    cart.id,
    `Awarded ${awardedPoints} pts to ${shopperUser.email} for verified cart ${cart.shortCode}`,
    cart.supermarketId,
    cart.branchId
  );

  return awardedPoints;
}

function releaseHeldLoyaltyPointsForCart(
  data: ReturnType<typeof db.getRaw>,
  cart: Cart,
  actorUser: User
): number {
  ensureLoyaltyContainers(data);
  if (cart.loyaltyHoldStatus !== 'held') {
    return 0;
  }
  const nowIso = new Date().toISOString();
  cart.loyaltyHoldStatus = 'released';
  cart.loyaltyReleasedAt = nowIso;
  cart.loyaltyReleasedByUserId = actorUser.id;
  cart.updatedAt = nowIso;

  // Idempotency guard: if earn entry already exists on ledger, do not double-award
  if (
    data.loyaltyLedger.some((e) => e.cartId === cart.id && e.type === 'earn') ||
    data.loyaltyTransactions.some((tx) => tx.cartId === cart.id)
  ) {
    return 0;
  }

  const shopperUser = data.users.find((u) => u.id === cart.shopperId);
  const heldPts = Math.max(0, Number(cart.loyaltyHeldPoints) || 0);
  if (!shopperUser || shopperUser.role !== 'shopper' || shopperUser.status !== 'active' || heldPts <= 0) {
    cart.loyaltyPointsEarned = 0;
    logAudit(
      actorUser,
      'LOYALTY_HOLD_RELEASED',
      'loyalty',
      cart.id,
      `Confirmed audit hold resolution for cart ${cart.shortCode} (0 pts released)`,
      cart.supermarketId,
      cart.branchId
    );
    return 0;
  }

  const settings = data.loyaltySettings;
  const { earnedToday, earnedThisMonth } = getEarnedWindowTotals(data, shopperUser.id);
  const dailyRemaining = Math.max(0, settings.dailyCapPoints - earnedToday);
  const monthlyRemaining = Math.max(0, settings.monthlyCapPoints - earnedThisMonth);
  const pointsToAward = Math.max(0, Math.min(heldPts, dailyRemaining, monthlyRemaining));

  if (pointsToAward > 0) {
    const sm = data.supermarkets.find((s) => s.id === cart.supermarketId);
    const br = data.branches.find((b) => b.id === cart.branchId);
    appendLedgerEntry(data, {
      userId: shopperUser.id,
      type: 'earn',
      amount: pointsToAward,
      reason: `Confirmed loyalty for cart ${cart.shortCode} at ${br?.name || 'branch'} (KES ${cart.finalTotal.toLocaleString()})`,
      cartId: cart.id,
      cartShortCode: cart.shortCode,
      supermarketId: cart.supermarketId,
      supermarketName: sm?.name || 'Supermarket',
      branchId: cart.branchId,
      branchName: br?.name || 'Branch',
      amountSpent: cart.finalTotal,
      createdByUserId: actorUser.id,
    });

    data.loyaltyTransactions.unshift({
      id: `lpt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      ownerKey: shopperUser.id,
      userId: shopperUser.id,
      supermarketId: cart.supermarketId,
      supermarketName: sm?.name || 'Supermarket',
      branchId: cart.branchId,
      branchName: br?.name || 'Branch',
      cartId: cart.id,
      cartShortCode: cart.shortCode,
      amountSpent: cart.finalTotal,
      pointsEarned: pointsToAward,
      createdAt: nowIso,
    });

    cart.loyaltyPointsEarned = pointsToAward;
  } else {
    cart.loyaltyPointsEarned = 0;
  }

  logAudit(
    actorUser,
    'LOYALTY_HOLD_RELEASED',
    'loyalty',
    cart.id,
    `Confirmed & released ${pointsToAward} held loyalty pts for cart ${cart.shortCode} (${shopperUser.email})`,
    cart.supermarketId,
    cart.branchId
  );

  return pointsToAward;
}

function reverseCouponRedemptionForCart(
  data: ReturnType<typeof db.getRaw>,
  cart: Cart,
  netPointsBeforeReverse: number
) {
  if (!cart.appliedCouponCode || !cart.couponRedemptionApplied || cart.couponRedemptionReversed) {
    return;
  }
  const coupon = (data.coupons || []).find(
    (c) =>
      (cart.couponId && c.id === cart.couponId) ||
      (c.supermarketId === cart.supermarketId && c.code === cart.appliedCouponCode)
  );
  if (coupon) {
    coupon.usedCount = Math.max(0, (coupon.usedCount || 0) - 1);
    coupon.totalSavingKes = Math.max(0, (coupon.totalSavingKes || 0) - (cart.couponDiscountKes || 0));
    const bonusReversed = Math.min(cart.couponBonusPoints || 0, Math.max(0, netPointsBeforeReverse));
    coupon.totalBonusPointsGiven = Math.max(0, (coupon.totalBonusPointsGiven || 0) - bonusReversed);
    if (coupon.redemptionsByShopper && coupon.redemptionsByShopper[cart.shopperId]) {
      const nextCount = coupon.redemptionsByShopper[cart.shopperId] - 1;
      if (nextCount <= 0) {
        delete coupon.redemptionsByShopper[cart.shopperId];
      } else {
        coupon.redemptionsByShopper[cart.shopperId] = nextCount;
      }
    }
    coupon.updatedAt = new Date().toISOString();
  }
  cart.couponRedemptionReversed = true;
}

function reversePointsForCart(
  data: ReturnType<typeof db.getRaw>,
  cart: Cart,
  actorUser: User,
  reason: string
): number {
  ensureLoyaltyContainers(data);
  const cartEntries = data.loyaltyLedger.filter((e) => e.cartId === cart.id);
  const netAwarded = cartEntries
    .filter((e) => e.type === 'earn' || e.type === 'reversal')
    .reduce((s, e) => s + e.amount, 0);

  reverseCouponRedemptionForCart(data, cart, netAwarded);

  if (netAwarded <= 0) return 0;

  const currentBal = getLedgerBalance(data, cart.shopperId);
  const deduct = Math.min(currentBal, netAwarded);

  if (deduct > 0) {
    const sm = data.supermarkets.find((s) => s.id === cart.supermarketId);
    const br = data.branches.find((b) => b.id === cart.branchId);
    appendLedgerEntry(data, {
      userId: cart.shopperId,
      type: 'reversal',
      amount: -deduct,
      reason,
      cartId: cart.id,
      cartShortCode: cart.shortCode,
      supermarketId: cart.supermarketId,
      supermarketName: sm?.name || 'Supermarket',
      branchId: cart.branchId,
      branchName: br?.name || 'Branch',
      createdByUserId: actorUser.id,
    });
  }

  cart.loyaltyPointsEarned = 0;

  logAudit(
    actorUser,
    'LOYALTY_POINTS_REVERSED',
    'loyalty',
    cart.id,
    `Reversed ${deduct} pts for cart ${cart.shortCode}${deduct < netAwarded ? ` (shortfall ${netAwarded - deduct} already redeemed)` : ''}: ${reason}`,
    cart.supermarketId,
    cart.branchId
  );

  return deduct;
}

function generateRedemptionReference(existing: RewardRedemptionOrder[]): string {
  const used = new Set(existing.map((r) => r.referenceCode.toUpperCase()));
  for (let i = 0; i < 50; i++) {
    const code = `RW-${crypto.randomInt(100000, 1000000)}`;
    if (!used.has(code)) return code;
  }
  return `RW-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function buildLoyaltySummary(data: ReturnType<typeof db.getRaw>, userId: string, isFrozen = false): LoyaltyPointsSummary {
  ensureLoyaltyContainers(data);
  const settings = data.loyaltySettings;
  const ledgerBalance = getLedgerBalance(data, userId);
  const storedBalance = getStoredBalance(data, userId);
  const lifetimePoints = getLifetimeEarnedPoints(data, userId);
  const tierInfo = computeTierFromLifetime(lifetimePoints, settings);
  const { earnedToday, earnedThisMonth } = getEarnedWindowTotals(data, userId);

  const history = data.loyaltyTransactions
    .filter((tx) => tx.ownerKey === userId || tx.userId === userId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const ledger = data.loyaltyLedger
    .filter((e) => e.userId === userId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const storeMap = new Map<
    string,
    { supermarketId: string; supermarketName: string; points: number; completedCheckouts: number }
  >();

  for (const tx of history) {
    const cur = storeMap.get(tx.supermarketId);
    if (cur) {
      cur.points += tx.pointsEarned;
      cur.completedCheckouts += 1;
    } else {
      storeMap.set(tx.supermarketId, {
        supermarketId: tx.supermarketId,
        supermarketName: tx.supermarketName,
        points: tx.pointsEarned,
        completedCheckouts: 1,
      });
    }
  }

  return {
    totalPoints: ledgerBalance,
    storedBalance,
    ledgerBalance,
    lifetimePoints,
    earnedToday,
    earnedThisMonth,
    tier: tierInfo.tier,
    nextTier: tierInfo.nextTier,
    pointsToNextTier: tierInfo.pointsToNextTier,
    tierBonusPerCart: tierInfo.tierBonusPerCart,
    earnRateKes: settings.pointsPerKesAmount,
    bonusPointsPerVerifiedCart: settings.bonusPointsPerVerifiedCart,
    minCartValueKes: settings.minCartValueKes,
    dailyCapPoints: settings.dailyCapPoints,
    monthlyCapPoints: settings.monthlyCapPoints,
    maxOpenRedemptionsPerShopper: settings.maxOpenRedemptionsPerShopper,
    isFrozen,
    bySupermarket: Array.from(storeMap.values()).sort((a, b) => b.points - a.points),
    history: history.slice(0, 50),
    ledger: ledger.slice(0, 80),
  };
}

// Shopper Loyalty Points summary & ledger (never allows guest points farming)
app.get('/api/shopper/loyalty-points', (req, res) => {
  const user = getAuthUser(req);
  const data = db.getRaw();
  ensureLoyaltyContainers(data);

  if (!user || user.role !== 'shopper') {
    return res.json(buildLoyaltySummary(data, '__guest__', false));
  }

  applyPointsExpiryIfEnabled(data, user.id);
  const summary = buildLoyaltySummary(data, user.id, user.status === 'suspended');
  res.json(summary);
});

// Explicitly block client-supplied points claims / forged receipt claims
app.post(['/api/shopper/loyalty/claim', '/api/shopper/receipts/import'], requireAuth, (req, res) => {
  const user = (req as any).user as User;
  logAudit(
    user,
    'LOYALTY_FORGED_CLAIM_BLOCKED',
    'loyalty',
    user.id,
    'Blocked attempt to claim loyalty points directly from client or supplied receipt.'
  );
  res.status(403).json({
    error: 'Loyalty points can only be awarded when a cashier verifies your cart at the supermarket till.',
  });
});

// Public / Shopper Rewards Catalogue (active items only)
app.get('/api/rewards', (req, res) => {
  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  const activeRewards = data.rewards.filter((r) => r.status === 'active');
  res.json(activeRewards);
});

// Shopper: view own redemption orders
app.get('/api/shopper/rewards/redemptions', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  const orders = data.rewardRedemptions
    .filter((r) => r.shopperId === user.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  res.json(orders);
});

// Shopper: Atomic Reward Redemption (check balance, check stock, reserve points, create order in one step)
app.post('/api/shopper/rewards/redeem', redemptionRateLimiter, requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  if (user.status !== 'active') {
    return res.status(403).json({ error: 'Account suspended. Loyalty points are frozen and cannot be redeemed.' });
  }

  const {
    rewardId,
    size,
    color,
    fulfillmentMethod,
    branchId,
    contactPhone,
    deliveryAddress,
  } = req.body || {};

  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  const settings = data.loyaltySettings;

  // Validate reward
  const reward = data.rewards.find((r) => r.id === rewardId && r.status === 'active');
  if (!reward) {
    return res.status(404).json({ error: 'Reward item is unavailable or not found.' });
  }

  // Validate size & stock for that size
  const cleanSize = typeof size === 'string' ? size.trim() : '';
  if (!cleanSize || !reward.sizes.includes(cleanSize)) {
    return res.status(400).json({ error: 'Please choose a valid size for this reward.' });
  }
  const availableStock = Number(reward.stockBySize?.[cleanSize] ?? 0);
  if (availableStock <= 0) {
    return res.status(400).json({ error: `Size "${cleanSize}" is currently out of stock.` });
  }

  // Validate colour
  const cleanColor = typeof color === 'string' && color.trim()
    ? color.trim()
    : (reward.colors[0] || 'Default');
  if (reward.colors.length > 0 && !reward.colors.includes(cleanColor)) {
    return res.status(400).json({ error: 'Please select an available colour.' });
  }

  // Validate fulfillment & minimal personal data
  if (fulfillmentMethod !== 'collection' && fulfillmentMethod !== 'delivery') {
    return res.status(400).json({ error: 'Choose either branch collection or delivery.' });
  }

  const cleanPhone = typeof contactPhone === 'string' && contactPhone.trim()
    ? contactPhone.trim()
    : (user.phone || '').trim();
  if (cleanPhone.length < 6) {
    return res.status(400).json({ error: 'A valid contact phone number is required.' });
  }

  let resolvedBranch: Branch | undefined;
  let resolvedSm: Supermarket | undefined;
  let cleanAddress: string | null = null;

  if (fulfillmentMethod === 'collection') {
    resolvedBranch = data.branches.find((b) => b.id === branchId && b.isActive);
    if (!resolvedBranch) {
      return res.status(400).json({ error: 'Please select an active participating branch for collection.' });
    }
    resolvedSm = data.supermarkets.find((s) => s.id === resolvedBranch!.supermarketId && s.status === 'active');
    if (!resolvedSm) {
      return res.status(400).json({ error: 'Selected supermarket is not active.' });
    }
  } else {
    const rawAddr = typeof deliveryAddress === 'string' ? deliveryAddress.trim() : '';
    if (rawAddr.length < 5) {
      return res.status(400).json({ error: 'Please enter your delivery address.' });
    }
    cleanAddress = rawAddr.slice(0, 240);
  }

  // Check max open redemptions per shopper
  const openRedemptionsCount = data.rewardRedemptions.filter(
    (o) =>
      o.shopperId === user.id &&
      (o.status === 'requested' || o.status === 'approved' || o.status === 'ready' || o.status === 'dispatched')
  ).length;

  if (openRedemptionsCount >= Math.max(1, settings.maxOpenRedemptionsPerShopper)) {
    return res.status(429).json({
      error: `You have reached the limit of ${settings.maxOpenRedemptionsPerShopper} open reward redemptions. Wait for existing orders to finish before placing another.`,
    });
  }

  // Apply expiry if enabled before checking balance
  applyPointsExpiryIfEnabled(data, user.id);

  // Critical atomic section (synchronous): verify balance >= cost, reserve points, create order
  const ledgerBalance = getLedgerBalance(data, user.id);
  const storedBalance = getStoredBalance(data, user.id);
  const effectiveBalance = Math.min(ledgerBalance, storedBalance);

  if (effectiveBalance < reward.pointsCost) {
    return res.status(400).json({
      error: `Not enough points. You need ${reward.pointsCost - effectiveBalance} more points.`,
      pointsNeeded: reward.pointsCost - effectiveBalance,
    });
  }

  const now = new Date().toISOString();
  const orderId = `red_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const referenceCode = generateRedemptionReference(data.rewardRedemptions);

  appendLedgerEntry(data, {
    userId: user.id,
    type: 'redemption_reserve',
    amount: -reward.pointsCost,
    reason: `Reserved for ${reward.name} (${cleanSize}, ${cleanColor}) · Ref ${referenceCode}`,
    redemptionId: orderId,
    branchId: resolvedBranch?.id ?? null,
    branchName: resolvedBranch?.name ?? null,
    supermarketId: resolvedSm?.id ?? null,
    supermarketName: resolvedSm?.name ?? null,
    createdByUserId: user.id,
  });

  const newOrder: RewardRedemptionOrder = {
    id: orderId,
    referenceCode,
    shopperId: user.id,
    shopperName: user.name,
    shopperEmail: user.email,
    rewardId: reward.id,
    rewardName: reward.name,
    rewardImageUrl: reward.imageUrl,
    pointsCost: reward.pointsCost,
    unitCostKes: reward.unitCostKes,
    size: cleanSize,
    color: cleanColor,
    fulfillmentMethod,
    branchId: resolvedBranch?.id ?? null,
    branchName: resolvedBranch?.name ?? null,
    supermarketName: resolvedSm?.name ?? null,
    contactPhone: cleanPhone,
    deliveryAddress: cleanAddress,
    status: 'requested',
    stockDecreased: false,
    pointsRefunded: false,
    notificationMessage: `Redemption ${referenceCode} requested. ${reward.pointsCost} points reserved awaiting admin review.`,
    createdAt: now,
    updatedAt: now,
  };

  data.rewardRedemptions.unshift(newOrder);

  logAudit(
    user,
    'REWARD_REDEMPTION_REQUESTED',
    'redemption',
    orderId,
    `Shopper ${user.email} redeemed ${reward.pointsCost} pts for ${reward.name} (${cleanSize}, ${cleanColor}) [${fulfillmentMethod}] Ref ${referenceCode}`
  );
  db.save();

  res.json({
    success: true,
    order: newOrder,
    summary: buildLoyaltySummary(data, user.id, false),
  });
});

// Admin: Get & Update Loyalty Settings
app.get('/api/admin/loyalty/settings', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  res.json(data.loyaltySettings);
});

app.put('/api/admin/loyalty/settings', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  ensureLoyaltyContainers(data);

  const body = req.body || {};
  const next: LoyaltySettings = {
    pointsPerKesAmount: Math.max(1, Math.round(Number(body.pointsPerKesAmount ?? data.loyaltySettings.pointsPerKesAmount))),
    bonusPointsPerVerifiedCart: Math.max(0, Math.round(Number(body.bonusPointsPerVerifiedCart ?? data.loyaltySettings.bonusPointsPerVerifiedCart))),
    minCartValueKes: Math.max(0, Math.round(Number(body.minCartValueKes ?? data.loyaltySettings.minCartValueKes))),
    dailyCapPoints: Math.max(0, Math.round(Number(body.dailyCapPoints ?? data.loyaltySettings.dailyCapPoints))),
    monthlyCapPoints: Math.max(0, Math.round(Number(body.monthlyCapPoints ?? data.loyaltySettings.monthlyCapPoints))),
    maxOpenRedemptionsPerShopper: Math.max(1, Math.round(Number(body.maxOpenRedemptionsPerShopper ?? data.loyaltySettings.maxOpenRedemptionsPerShopper))),
    pointsExpiryEnabled: Boolean(body.pointsExpiryEnabled ?? data.loyaltySettings.pointsExpiryEnabled),
    pointsExpiryDays: Math.max(1, Math.round(Number(body.pointsExpiryDays ?? data.loyaltySettings.pointsExpiryDays))),
    tierThresholds: {
      silver: Math.max(10, Math.round(Number(body.tierThresholds?.silver ?? data.loyaltySettings.tierThresholds.silver))),
      gold: Math.max(20, Math.round(Number(body.tierThresholds?.gold ?? data.loyaltySettings.tierThresholds.gold))),
    },
    tierBonuses: {
      bronze: Math.max(0, Math.round(Number(body.tierBonuses?.bronze ?? data.loyaltySettings.tierBonuses.bronze))),
      silver: Math.max(0, Math.round(Number(body.tierBonuses?.silver ?? data.loyaltySettings.tierBonuses.silver))),
      gold: Math.max(0, Math.round(Number(body.tierBonuses?.gold ?? data.loyaltySettings.tierBonuses.gold))),
    },
  };

  if (next.tierThresholds.gold <= next.tierThresholds.silver) {
    next.tierThresholds.gold = next.tierThresholds.silver + 100;
  }

  data.loyaltySettings = next;
  logAudit(
    adminUser,
    'LOYALTY_SETTINGS_UPDATED',
    'loyalty',
    'settings',
    `Admin updated loyalty rules: 1 pt/KES ${next.pointsPerKesAmount}, bonus=${next.bonusPointsPerVerifiedCart}, minCart=KES ${next.minCartValueKes}, dailyCap=${next.dailyCapPoints}, monthlyCap=${next.monthlyCapPoints}, maxOpen=${next.maxOpenRedemptionsPerShopper}`
  );
  db.save();

  res.json(next);
});

// Admin: Reversal of points for an already verified/completed cart
app.post('/api/admin/carts/:id/reverse-points', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  const cart = data.carts.find((c) => c.id === req.params.id);
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
    ? req.body.reason.trim()
    : 'Admin fraud / audit reversal';

  const reversed = reversePointsForCart(data, cart, adminUser, reason);
  cart.status = 'flagged';
  cart.mismatchNotes = reason;
  cart.updatedAt = new Date().toISOString();
  db.save();

  res.json({ success: true, cart, reversedPoints: reversed });
});

// Admin: Rewards Catalogue CRUD (admin only; owners/staff/shoppers get 403)
app.get('/api/admin/rewards', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  res.json(data.rewards);
});

app.post('/api/admin/rewards', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const { name, nameSw, description, descriptionSw, imageUrl, pointsCost, unitCostKes, colors, sizes, stockBySize, status } = req.body || {};

  if (!name || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Reward name is required.' });
  }
  const cost = Number(pointsCost);
  if (!Number.isFinite(cost) || cost < 1) {
    return res.status(400).json({ error: 'Points cost must be at least 1.' });
  }

  const parsedSizes: string[] = Array.isArray(sizes) && sizes.length > 0
    ? sizes.map((s: any) => String(s).trim()).filter(Boolean)
    : ['S', 'M', 'L', 'XL', 'XXL'];
  const parsedColors: string[] = Array.isArray(colors) && colors.length > 0
    ? colors.map((c: any) => String(c).trim()).filter(Boolean)
    : ['Emerald Green'];

  const normalizedStock: Record<string, number> = {};
  for (const sz of parsedSizes) {
    normalizedStock[sz] = Math.max(0, Math.round(Number(stockBySize?.[sz] ?? 0)));
  }

  const now = new Date().toISOString();
  const item: RewardItem = {
    id: `rew_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    name: name.trim(),
    nameSw: typeof nameSw === 'string' && nameSw.trim() ? nameSw.trim() : undefined,
    description: typeof description === 'string' ? description.trim() : '',
    descriptionSw: typeof descriptionSw === 'string' && descriptionSw.trim() ? descriptionSw.trim() : undefined,
    imageUrl: typeof imageUrl === 'string' && imageUrl.trim() ? imageUrl.trim() : '/images/rewards/smartcart-tshirt.svg',
    pointsCost: Math.round(cost),
    unitCostKes: Math.max(0, Math.round(Number(unitCostKes || 0))),
    colors: parsedColors,
    sizes: parsedSizes,
    stockBySize: normalizedStock,
    status: status === 'hidden' ? 'hidden' : 'active',
    createdAt: now,
    updatedAt: now,
  };

  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  data.rewards.unshift(item);

  logAudit(adminUser, 'REWARD_CREATED', 'reward', item.id, `Created reward "${item.name}" (${item.pointsCost} pts)`);
  db.save();

  res.json(item);
});

app.put('/api/admin/rewards/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  const reward = data.rewards.find((r) => r.id === req.params.id);
  if (!reward) return res.status(404).json({ error: 'Reward not found.' });

  const { name, nameSw, description, descriptionSw, imageUrl, pointsCost, unitCostKes, colors, sizes, stockBySize, status } = req.body || {};

  if (name !== undefined && typeof name === 'string' && name.trim()) reward.name = name.trim();
  if (nameSw !== undefined) reward.nameSw = typeof nameSw === 'string' && nameSw.trim() ? nameSw.trim() : undefined;
  if (description !== undefined && typeof description === 'string') reward.description = description.trim();
  if (descriptionSw !== undefined) reward.descriptionSw = typeof descriptionSw === 'string' && descriptionSw.trim() ? descriptionSw.trim() : undefined;
  if (imageUrl !== undefined && typeof imageUrl === 'string' && imageUrl.trim()) reward.imageUrl = imageUrl.trim();
  if (pointsCost !== undefined) {
    const cost = Number(pointsCost);
    if (!Number.isFinite(cost) || cost < 1) return res.status(400).json({ error: 'Points cost must be at least 1.' });
    reward.pointsCost = Math.round(cost);
  }
  if (unitCostKes !== undefined) reward.unitCostKes = Math.max(0, Math.round(Number(unitCostKes || 0)));
  if (Array.isArray(colors) && colors.length > 0) {
    reward.colors = colors.map((c: any) => String(c).trim()).filter(Boolean);
  }
  if (Array.isArray(sizes) && sizes.length > 0) {
    reward.sizes = sizes.map((s: any) => String(s).trim()).filter(Boolean);
  }
  if (stockBySize && typeof stockBySize === 'object') {
    const nextStock: Record<string, number> = {};
    for (const sz of reward.sizes) {
      nextStock[sz] = Math.max(0, Math.round(Number(stockBySize[sz] ?? reward.stockBySize[sz] ?? 0)));
    }
    reward.stockBySize = nextStock;
  }
  if (status === 'active' || status === 'hidden') {
    reward.status = status;
  }
  reward.updatedAt = new Date().toISOString();

  logAudit(adminUser, 'REWARD_UPDATED', 'reward', reward.id, `Updated reward "${reward.name}" (${reward.pointsCost} pts, status=${reward.status})`);
  db.save();

  res.json(reward);
});

app.delete('/api/admin/rewards/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  const idx = data.rewards.findIndex((r) => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Reward not found.' });

  const reward = data.rewards[idx];
  const hasOpenOrders = data.rewardRedemptions.some(
    (o) => o.rewardId === reward.id && (o.status === 'requested' || o.status === 'approved' || o.status === 'ready' || o.status === 'dispatched')
  );
  if (hasOpenOrders) {
    return res.status(400).json({ error: 'Cannot delete a reward that has open redemption orders. Hide it instead.' });
  }

  data.rewards.splice(idx, 1);
  logAudit(adminUser, 'REWARD_DELETED', 'reward', reward.id, `Deleted reward "${reward.name}"`);
  db.save();

  res.json({ success: true });
});

function computeAdminLoyaltyTotals(data: ReturnType<typeof db.getRaw>) {
  ensureLoyaltyContainers(data);
  let pointsIssued = 0;
  let pointsReversed = 0;
  let pointsExpired = 0;
  for (const e of data.loyaltyLedger) {
    if (e.type === 'earn' || (e.type === 'adjustment' && e.amount > 0)) {
      pointsIssued += e.amount;
    } else if (e.type === 'reversal') {
      pointsReversed += Math.abs(e.amount);
    } else if (e.type === 'expiry') {
      pointsExpired += Math.abs(e.amount);
    }
  }

  const pointsRedeemed = data.rewardRedemptions
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.pointsCost, 0);

  const pointsOutstanding = Object.values(data.loyaltyBalances).reduce((s, b) => s + Math.max(0, b), 0);

  const currentMonthPrefix = new Date().toISOString().slice(0, 7);
  const fulfilledThisMonth = data.rewardRedemptions.filter(
    (o) => o.status === 'completed' && (o.updatedAt || o.createdAt).startsWith(currentMonthPrefix)
  );
  const fulfilledCostThisMonthKes = fulfilledThisMonth.reduce((sum, o) => sum + (o.unitCostKes || 0), 0);

  return {
    pointsIssued: Math.max(0, pointsIssued - pointsReversed),
    pointsRedeemed,
    pointsOutstanding,
    pointsExpired,
    fulfilledCountThisMonth: fulfilledThisMonth.length,
    fulfilledCostThisMonthKes,
  };
}

// Admin: Rewards Orders Queue + Totals
app.get('/api/admin/redemptions', requireAuth, requireRole(['admin']), (req, res) => {
  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  const statusFilter = (req.query.status as string) || '';
  const q = ((req.query.q as string) || '').trim().toLowerCase();

  let orders = [...data.rewardRedemptions];
  if (statusFilter && statusFilter !== 'all') {
    orders = orders.filter((o) => o.status === statusFilter);
  }
  if (q) {
    orders = orders.filter(
      (o) =>
        o.referenceCode.toLowerCase().includes(q) ||
        o.shopperName.toLowerCase().includes(q) ||
        o.shopperEmail.toLowerCase().includes(q) ||
        o.contactPhone.toLowerCase().includes(q) ||
        o.rewardName.toLowerCase().includes(q)
    );
  }

  orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({
    orders,
    totals: computeAdminLoyaltyTotals(data),
  });
});

// Admin: Approve, Reject/Cancel, Mark Ready/Dispatched, or Complete a Redemption Order
app.put('/api/admin/redemptions/:id/status', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const { status, reason } = req.body || {};
  const allowed: RedemptionStatus[] = ['approved', 'ready', 'dispatched', 'completed', 'cancelled'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid redemption status.' });
  }

  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  const order = data.rewardRedemptions.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Redemption order not found.' });

  if (order.status === 'completed' || order.status === 'cancelled') {
    return res.status(400).json({ error: `Order ${order.referenceCode} is already ${order.status} and cannot be changed.` });
  }

  const reward = data.rewards.find((r) => r.id === order.rewardId);
  const now = new Date().toISOString();

  if (status === 'approved') {
    if (order.status !== 'requested') {
      return res.status(400).json({ error: 'Only requested orders can be approved.' });
    }
    if (!reward) {
      return res.status(404).json({ error: 'Reward item no longer exists in catalogue.' });
    }
    const curStock = Number(reward.stockBySize?.[order.size] ?? 0);
    if (curStock <= 0) {
      return res.status(400).json({ error: `Size "${order.size}" is out of stock; cannot approve.` });
    }
    reward.stockBySize[order.size] = curStock - 1;
    reward.updatedAt = now;
    order.stockDecreased = true;
    order.status = 'approved';
    order.notificationMessage = `Your reward ${order.referenceCode} (${order.rewardName}, ${order.size}) has been approved!`;
  } else if (status === 'ready') {
    if (order.status !== 'approved') {
      return res.status(400).json({ error: 'Approve the order before marking it ready for collection.' });
    }
    order.status = 'ready';
    order.notificationMessage = `Your reward ${order.referenceCode} is ready for collection${order.branchName ? ` at ${order.branchName}` : ''}.`;
  } else if (status === 'dispatched') {
    if (order.status !== 'approved') {
      return res.status(400).json({ error: 'Approve the order before marking it dispatched.' });
    }
    order.status = 'dispatched';
    order.notificationMessage = `Your reward ${order.referenceCode} has been dispatched for delivery.`;
  } else if (status === 'completed') {
    if (order.status !== 'approved' && order.status !== 'ready' && order.status !== 'dispatched') {
      return res.status(400).json({ error: 'Order must be approved before marking completed.' });
    }
    order.status = 'completed';
    order.notificationMessage = `Reward ${order.referenceCode} fulfilled and completed. Thank you for shopping with Smart Cart!`;
  } else if (status === 'cancelled') {
    const cleanReason = typeof reason === 'string' && reason.trim()
      ? reason.trim()
      : 'Rejected / cancelled by platform administrator';

    // Refund reserved points ONCE
    if (!order.pointsRefunded) {
      appendLedgerEntry(data, {
        userId: order.shopperId,
        type: 'redemption_refund',
        amount: order.pointsCost,
        reason: `Refund for cancelled reward ${order.referenceCode}: ${cleanReason}`,
        redemptionId: order.id,
        createdByUserId: adminUser.id,
      });
      order.pointsRefunded = true;
    }

    // Restore stock ONCE if it had been decreased upon approval
    if (order.stockDecreased && reward) {
      reward.stockBySize[order.size] = Number(reward.stockBySize?.[order.size] ?? 0) + 1;
      reward.updatedAt = now;
      order.stockDecreased = false;
    }

    order.status = 'cancelled';
    order.rejectionReason = cleanReason;
    order.notificationMessage = `Order ${order.referenceCode} was cancelled (${cleanReason}). ${order.pointsCost} points returned to your balance.`;
  }

  order.updatedAt = now;

  logAudit(
    adminUser,
    `REDEMPTION_${status.toUpperCase()}`,
    'redemption',
    order.id,
    `Order ${order.referenceCode} (${order.shopperEmail}, ${order.rewardName} ${order.size}) -> ${status}${order.rejectionReason ? `: ${order.rejectionReason}` : ''}`
  );
  db.save();

  res.json({
    success: true,
    order,
    totals: computeAdminLoyaltyTotals(data),
  });
});

// Admin: CSV exports for each loyalty metric & orders queue
app.get('/api/admin/redemptions/export-csv', requireAuth, requireRole(['admin']), (req, res) => {
  const adminUser = (req as any).user as User;
  const data = db.getRaw();
  ensureLoyaltyContainers(data);
  const type = ((req.query.type as string) || 'orders').toLowerCase();
  const esc = safeCsvCell;

  let csv = '';
  let filename = 'loyalty_orders.csv';

  if (type === 'issued') {
    filename = 'loyalty_points_issued.csv';
    const rows = data.loyaltyLedger.filter((e) => e.type === 'earn' || e.type === 'reversal' || e.type === 'adjustment');
    csv =
      'entry_id,user_id,type,points_amount,balance_after,cart_code,supermarket,branch,reason,created_at\n' +
      rows
        .map((e) =>
          [e.id, e.userId, e.type, e.amount, e.balanceAfter, e.cartShortCode || '', e.supermarketName || '', e.branchName || '', e.reason, e.createdAt]
            .map(esc)
            .join(',')
        )
        .join('\n');
  } else if (type === 'redeemed') {
    filename = 'loyalty_points_redeemed.csv';
    const rows = data.rewardRedemptions.filter((o) => o.status !== 'cancelled');
    csv =
      'reference_code,shopper_name,shopper_email,reward_name,size,color,points_cost,fulfillment_method,status,created_at\n' +
      rows
        .map((o) =>
          [o.referenceCode, o.shopperName, o.shopperEmail, o.rewardName, o.size, o.color, o.pointsCost, o.fulfillmentMethod, o.status, o.createdAt]
            .map(esc)
            .join(',')
        )
        .join('\n');
  } else if (type === 'outstanding') {
    filename = 'loyalty_points_outstanding.csv';
    const shoppers = data.users.filter((u) => u.role === 'shopper');
    csv =
      'user_id,name,email,status,stored_balance,ledger_balance,lifetime_earned\n' +
      shoppers
        .map((u) =>
          [
            u.id,
            u.name,
            u.email,
            u.status,
            getStoredBalance(data, u.id),
            getLedgerBalance(data, u.id),
            getLifetimeEarnedPoints(data, u.id),
          ]
            .map(esc)
            .join(',')
        )
        .join('\n');
  } else if (type === 'fulfilled_cost') {
    filename = 'loyalty_fulfilled_cost_this_month.csv';
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const rows = data.rewardRedemptions.filter(
      (o) => o.status === 'completed' && (o.updatedAt || o.createdAt).startsWith(monthPrefix)
    );
    csv =
      'reference_code,reward_name,size,color,unit_cost_kes,points_cost,shopper_email,completed_at\n' +
      rows
        .map((o) =>
          [o.referenceCode, o.rewardName, o.size, o.color, o.unitCostKes, o.pointsCost, o.shopperEmail, o.updatedAt]
            .map(esc)
            .join(',')
        )
        .join('\n');
  } else {
    filename = 'loyalty_redemption_orders.csv';
    csv =
      'reference_code,shopper_name,shopper_email,contact_phone,reward_name,size,color,points_cost,unit_cost_kes,fulfillment,branch,delivery_address,status,rejection_reason,created_at,updated_at\n' +
      data.rewardRedemptions
        .map((o) =>
          [
            o.referenceCode,
            o.shopperName,
            o.shopperEmail,
            o.contactPhone,
            o.rewardName,
            o.size,
            o.color,
            o.pointsCost,
            o.unitCostKes,
            o.fulfillmentMethod,
            o.branchName || '',
            o.deliveryAddress || '',
            o.status,
            o.rejectionReason || '',
            o.createdAt,
            o.updatedAt,
          ]
            .map(esc)
            .join(',')
        )
        .join('\n');
  }

  logAudit(adminUser, 'LOYALTY_CSV_EXPORTED', 'loyalty', type, `Exported loyalty CSV report: ${type}`);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
});

// ==========================================
// 12. PROTECTED GEMINI AI ASSISTANT & GOOGLE MAPS GROUNDING
// ==========================================

const AI_MAX_MESSAGE_LENGTH = 1000;
const AI_MAX_HISTORY_TURNS = 10;
const AI_MAX_HISTORY_INPUT = 50;

function getAiUserHourlyCap(): number {
  const parsed = Number(process.env.AI_USER_HOURLY_CAP);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 20;
}

function getAiUserDailyCap(): number {
  const parsed = Number(process.env.AI_USER_DAILY_CAP);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 50;
}

function getAiGlobalDailyCap(): number {
  const parsed = Number(process.env.AI_DAILY_CAP);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 500;
}

function validateAiLanguage(raw: unknown): 'en' | 'sw' | null {
  if (raw === undefined || raw === null) return 'en';
  if (raw === 'en' || raw === 'sw') return raw;
  return null;
}

function validateOptionalCoordinates(
  rawLat: unknown,
  rawLng: unknown
): { valid: boolean; lat?: number; lng?: number; error?: string } {
  const hasLat = rawLat !== undefined && rawLat !== null;
  const hasLng = rawLng !== undefined && rawLng !== null;
  if (!hasLat && !hasLng) return { valid: true };
  if (hasLat !== hasLng) {
    return { valid: false, error: 'Both lat and lng coordinates must be provided together.' };
  }
  if (typeof rawLat === 'boolean' || typeof rawLng === 'boolean' || rawLat === '' || rawLng === '') {
    return { valid: false, error: 'Coordinates lat and lng must be valid finite numbers.' };
  }
  const lat = typeof rawLat === 'number' ? rawLat : Number(rawLat);
  const lng = typeof rawLng === 'number' ? rawLng : Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { valid: false, error: 'Coordinates lat and lng must be valid finite numbers.' };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { valid: false, error: 'Coordinates out of range (lat -90..90, lng -180..180).' };
  }
  return { valid: true, lat, lng };
}

function consumeAiQuota(
  user: User,
  endpoint: '/api/ai/chat' | '/api/ai/maps-grounding',
  lang: 'en' | 'sw',
  hasCoords: boolean
): { allowed: boolean; error?: string } {
  const data = db.getRaw();
  if (!Array.isArray(data.aiUsageLogs)) {
    data.aiUsageLogs = [];
  }

  const now = Date.now();
  const oneHourAgo = now - 60 * 60 * 1000;
  const todayUtc = new Date(now).toISOString().slice(0, 10);
  const cutoffPrune = now - 48 * 60 * 60 * 1000;

  // Prune entries older than 48h to keep file storage bounded
  if (data.aiUsageLogs.length > 500) {
    data.aiUsageLogs = data.aiUsageLogs.filter((entry) => entry.createdAt >= cutoffPrune);
  }

  let userHourlyCount = 0;
  let userDailyCount = 0;
  let globalDailyCount = 0;

  for (const entry of data.aiUsageLogs) {
    const ts = Number(entry.createdAt);
    if (!Number.isFinite(ts)) continue;
    const isToday = new Date(ts).toISOString().slice(0, 10) === todayUtc;
    if (isToday) {
      globalDailyCount += 1;
      if (entry.userId === user.id) {
        userDailyCount += 1;
      }
    }
    if (ts >= oneHourAgo && entry.userId === user.id) {
      userHourlyCount += 1;
    }
  }

  const globalCap = getAiGlobalDailyCap();
  if (globalDailyCount >= globalCap) {
    return {
      allowed: false,
      error:
        lang === 'sw'
          ? 'Kiwango cha juu cha matumizi ya msaidizi wa AI kwa siku nzima kimefikiwa. Tafadhali jaribu tena kesho.'
          : 'Daily platform AI usage capacity has been reached. Please try again tomorrow.',
    };
  }

  const userDailyCap = getAiUserDailyCap();
  if (userDailyCount >= userDailyCap) {
    return {
      allowed: false,
      error:
        lang === 'sw'
          ? 'Umefikia kikomo chako cha maombi ya AI kwa leo. Tafadhali jaribu tena kesho.'
          : 'You have reached your daily AI assistant quota. Please try again tomorrow.',
    };
  }

  const userHourlyCap = getAiUserHourlyCap();
  if (userHourlyCount >= userHourlyCap) {
    return {
      allowed: false,
      error:
        lang === 'sw'
          ? 'Umetuma maombi mengi kwa saa moja. Tafadhali subiri kidogo kabla ya kuuliza tena.'
          : 'Hourly AI request limit reached. Please wait a little before asking again.',
    };
  }

  data.aiUsageLogs.push({
    id: `ai_${now}_${crypto.randomBytes(3).toString('hex')}`,
    userId: user.id,
    userRole: user.role,
    endpoint,
    language: lang,
    hasCoords,
    createdAt: now,
  });
  if (data.aiUsageLogs.length > 5000) {
    data.aiUsageLogs.splice(0, data.aiUsageLogs.length - 5000);
  }
  db.save();

  console.log(
    `[AI USAGE] user=${user.id} role=${user.role} endpoint=${endpoint} hour=${userHourlyCount + 1}/${userHourlyCap} day=${userDailyCount + 1}/${userDailyCap} globalDay=${globalDailyCount + 1}/${globalCap}`
  );
  return { allowed: true };
}

app.post('/api/ai/maps-grounding', requireAuth, async (req, res) => {
  const user = (req as any).user as User;
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'AI store finder is currently unavailable. GEMINI_API_KEY is not configured on the server.',
    });
  }

  const { query, lat, lng, language } = req.body || {};
  const validLang = validateAiLanguage(language);
  if (!validLang) {
    return res.status(400).json({ error: 'Invalid language. Must be "en" or "sw".' });
  }

  if (!query || typeof query !== 'string' || query.trim().length < 2) {
    return res.status(400).json({ error: 'A location query is required (minimum 2 characters).' });
  }

  if (query.trim().length > AI_MAX_MESSAGE_LENGTH) {
    return res.status(400).json({
      error: `Query exceeds maximum length of ${AI_MAX_MESSAGE_LENGTH} characters.`,
    });
  }

  const coordCheck = validateOptionalCoordinates(lat, lng);
  if (!coordCheck.valid) {
    return res.status(400).json({ error: coordCheck.error });
  }

  const quota = consumeAiQuota(
    user,
    '/api/ai/maps-grounding',
    validLang,
    coordCheck.lat !== undefined && coordCheck.lng !== undefined
  );
  if (!quota.allowed) {
    return res.status(429).json({ error: quota.error });
  }

  try {
    const config: any = {
      tools: [{ googleMaps: {} }],
      systemInstruction:
        validLang === 'sw'
          ? 'Wewe ni msaidizi wa Smart Cart wa kutafuta maduka makubwa karibu na mtumiaji. Jibu kwa Kiswahili ukitumia matokeo halisi ya Google Maps.'
          : "You are Smart Cart's live store locator assistant. Help shoppers find nearby supermarket branches, directions, and store details using real Google Maps data.",
    };

    if (coordCheck.lat !== undefined && coordCheck.lng !== undefined) {
      config.toolConfig = {
        retrievalConfig: {
          latLng: {
            latitude: coordCheck.lat,
            longitude: coordCheck.lng,
          },
        },
      };
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: query.trim(),
      config,
    });

    const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const places = rawChunks
      .filter((c: any) => c?.maps?.uri || c?.maps?.title)
      .map((c: any) => ({
        title: c.maps.title || 'View on Google Maps',
        uri: c.maps.uri || '',
        placeId: c.maps.placeId || '',
        reviewSnippets: (c.maps.placeAnswerSources?.reviewSnippets || [])
          .map((s: any) => s?.content || s?.text || '')
          .filter(Boolean),
      }));

    res.json({
      text: response.text || '',
      places,
    });
  } catch (err: any) {
    console.error(`[Smart Cart AI Maps Error] user=${user.id} status=${err?.status || 'unknown'}`);
    res.status(502).json({
      error:
        validLang === 'sw'
          ? 'Huduma ya kutafuta maduka haipatikani kwa sasa. Tafadhali jaribu tena baadaye.'
          : 'Unable to reach store finder service right now. Please try again shortly.',
    });
  }
});

app.post('/api/ai/chat', requireAuth, async (req, res) => {
  const user = (req as any).user as User;
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'AI assistant is currently unavailable. GEMINI_API_KEY is not configured on the server.',
    });
  }

  const {
    message,
    history = [],
    branchId,
    language,
    fastMode = false,
    useMapsGrounding = false,
    lat,
    lng,
  } = req.body || {};

  const validLang = validateAiLanguage(language);
  if (!validLang) {
    return res.status(400).json({ error: 'Invalid language. Must be "en" or "sw".' });
  }

  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'message is required.' });
  }

  const trimmedMessage = message.trim();
  if (trimmedMessage.length > AI_MAX_MESSAGE_LENGTH) {
    return res.status(400).json({
      error: `Message exceeds maximum length of ${AI_MAX_MESSAGE_LENGTH} characters.`,
    });
  }

  if (history !== undefined && !Array.isArray(history)) {
    return res.status(400).json({ error: 'history must be an array.' });
  }

  if (Array.isArray(history) && history.length > AI_MAX_HISTORY_INPUT) {
    return res.status(400).json({
      error: `Conversation history exceeds allowed maximum (${AI_MAX_HISTORY_INPUT} items).`,
    });
  }

  if (Array.isArray(history)) {
    for (const item of history) {
      if (typeof item?.text === 'string' && item.text.length > AI_MAX_MESSAGE_LENGTH) {
        return res.status(400).json({
          error: `History message entry exceeds maximum length of ${AI_MAX_MESSAGE_LENGTH} characters.`,
        });
      }
    }
  }

  const coordCheck = validateOptionalCoordinates(lat, lng);
  if (!coordCheck.valid) {
    return res.status(400).json({ error: coordCheck.error });
  }

  const quota = consumeAiQuota(
    user,
    '/api/ai/chat',
    validLang,
    coordCheck.lat !== undefined && coordCheck.lng !== undefined
  );
  if (!quota.allowed) {
    return res.status(429).json({ error: quota.error });
  }

  const data = db.getRaw();

  const activeBranch = branchId ? data.branches.find((b) => b.id === branchId) : undefined;
  const activeSupermarket = activeBranch
    ? data.supermarkets.find((s) => s.id === activeBranch.supermarketId && s.status === 'active')
    : user.supermarketId
    ? data.supermarkets.find((s) => s.id === user.supermarketId)
    : undefined;

  let storeContext = '';
  if (activeBranch && activeSupermarket) {
    const branchProducts = data.products
      .filter((p) => p.supermarketId === activeSupermarket.id)
      .slice(0, 18)
      .map((p) => {
        const bp = data.branchProducts.find((b) => b.branchId === activeBranch.id && b.productId === p.id);
        const price = bp?.priceOverride ?? p.basePrice;
        const stock = bp?.stock ?? 50;
        const aisle = bp?.aisleOverride || p.aisle || '1';
        const shelf = bp?.shelfOverride || p.shelf || 'A';
        return `${p.name} (Barcode ${p.barcode}, KES ${price}, Aisle ${aisle} Shelf ${shelf}, Stock ${stock})`;
      });
    const activePromos = data.promotions
      .filter((pr) => pr.isActive && pr.supermarketId === activeSupermarket.id)
      .slice(0, 6)
      .map((pr) => pr.name);

    storeContext = `\nActive Branch Context: ${activeSupermarket.name} — ${activeBranch.name} (${activeBranch.address}, ${activeBranch.city}).\nSample Branch Catalogue: ${branchProducts.join('; ')}.\nActive Promotions: ${activePromos.join(', ') || 'None'}.`;
  }

  const roleNote = `Signed-in User Role: ${user.role} (${user.name}).`;

  const systemInstruction = [
    validLang === 'sw'
      ? 'Wewe ni Msaidizi wa Smart Cart. Jibu kwa Kiswahili au lugha aliyotumia mtumiaji, kwa ufupi na kwa uwazi.'
      : 'You are the Smart Cart Assistant — helpful, concise, and accurate.',
    'Smart Cart is a scan-as-you-shop supermarket platform with NO in-app payments; shoppers present their cart code to a cashier at the till.',
    roleNote,
    storeContext,
  ]
    .filter(Boolean)
    .join('\n');

  const formattedHistory: Content[] = Array.isArray(history)
    ? history
        .filter((m: any) => (m?.role === 'user' || m?.role === 'model') && typeof m?.text === 'string' && m.text.trim())
        .slice(-AI_MAX_HISTORY_TURNS)
        .map((m: any) => ({
          role: m.role === 'model' ? 'model' : 'user',
          parts: [{ text: m.text.trim().slice(0, AI_MAX_MESSAGE_LENGTH) }],
        }))
    : [];

  try {
    const model = useMapsGrounding
      ? 'gemini-4-hydrogen'
      : fastMode
      ? 'gemini-3.1-flash-lite'
      : 'gemini-4-hydrogen';

    const config: any = {
      systemInstruction,
    };

    if (useMapsGrounding) {
      config.tools = [{ googleMaps: {} }];
      if (coordCheck.lat !== undefined && coordCheck.lng !== undefined) {
        config.toolConfig = {
          retrievalConfig: {
            latLng: { latitude: coordCheck.lat, longitude: coordCheck.lng },
          },
        };
      }
    }

    const chat = ai.chats.create({
      model,
      history: formattedHistory,
      config,
    });

    const response = await chat.sendMessage({ message: trimmedMessage });

    const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const places = rawChunks
      .filter((c: any) => c?.maps?.uri || c?.maps?.title)
      .map((c: any) => ({
        title: c.maps.title || 'Google Maps Place',
        uri: c.maps.uri || '',
        reviewSnippets: (c.maps.placeAnswerSources?.reviewSnippets || [])
          .map((s: any) => s?.content || s?.text || '')
          .filter(Boolean),
      }));

    res.json({
      reply: response.text || '',
      model,
      places,
    });
  } catch (err: any) {
    console.error(`[Smart Cart AI Chat Error] user=${user.id} status=${err?.status || 'unknown'}`);
    res.status(502).json({
      error:
        validLang === 'sw'
          ? 'Msaidizi wa AI hapatikani kwa sasa. Tafadhali jaribu tena baadaye.'
          : 'AI assistant service is temporarily unavailable. Please try again shortly.',
    });
  }
});

// ==========================================
// VITE DEV SERVER OR PRODUCTION SERVE
// ==========================================

function validateProductionStartup() {
  if (process.env.NODE_ENV !== 'production') return;

  const requiredVars = ['ADMIN_SETUP_KEY', 'ID_ENCRYPTION_KEY', 'TRUST_PROXY'] as const;
  for (const name of requiredVars) {
    const val = process.env[name];
    if (!val || !val.trim()) {
      console.error(`[Startup Config] Missing required production environment variable: ${name}`);
    }
  }
  if (!process.env.DB_PATH?.trim() && !process.env.DATA_DIR?.trim()) {
    console.error('[Startup Config] Missing required production environment variable: DB_PATH');
  }

  let fatal = false;
  const adminSetupKey = process.env.ADMIN_SETUP_KEY?.trim() || '';
  if (!adminSetupKey || adminSetupKey.length < 24) {
    console.error(
      '[Startup Config] Refusing to start in production: ADMIN_SETUP_KEY must be set and at least 24 characters long.'
    );
    fatal = true;
  }

  const idEncryptionKey = process.env.ID_ENCRYPTION_KEY?.trim() || '';
  if (!idEncryptionKey || idEncryptionKey.length < 32) {
    console.error(
      '[Startup Config] Refusing to start in production: ID_ENCRYPTION_KEY must be set and at least 32 characters long.'
    );
    fatal = true;
  }

  if (process.env.DEMO_MODE === 'true') {
    console.error(
      '[Startup Config] Refusing to start in production: DEMO_MODE must not be "true" in production.'
    );
    fatal = true;
  }

  if (fatal) {
    process.exit(1);
  }
}

function bootstrapEnvAdmin() {
  const envEmail = process.env.ADMIN_EMAIL?.trim();
  const envPassword = process.env.ADMIN_PASSWORD;
  if (!envEmail && !envPassword) return;

  if (!envEmail || !envPassword) {
    console.warn(
      '[Startup Config] Ignoring partial admin environment bootstrap: both ADMIN_EMAIL and ADMIN_PASSWORD must be set together.'
    );
    return;
  }

  const cleanEmail = envEmail.toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanEmail)) {
    console.error('[Startup Config] Invalid ADMIN_EMAIL format.');
    if (process.env.NODE_ENV === 'production') process.exit(1);
    return;
  }

  if (envPassword.length < 8) {
    console.error('[Startup Config] ADMIN_PASSWORD must be at least 8 characters long.');
    if (process.env.NODE_ENV === 'production') process.exit(1);
    return;
  }

  if (db.hasAdmin()) {
    // Strictly preserve single-admin invariant: never create a second admin account
    return;
  }

  const data = db.getRaw();
  if (data.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    console.error('[Startup Config] Cannot bootstrap ADMIN_EMAIL because a non-admin account already uses that email.');
    return;
  }

  const adminId = `usr_sys_admin_${Date.now()}`;
  const newAdmin: User = {
    id: adminId,
    name: process.env.ADMIN_NAME?.trim() || 'System Administrator',
    email: cleanEmail,
    phone: '',
    role: 'admin',
    status: 'active',
    failedAttempts: 0,
    lockedUntil: null,
    mustChangePassword: false,
    isPermanentAdmin: true,
    createdAt: new Date().toISOString(),
  };

  const { hash, salt } = hashPassword(envPassword);
  data.users.push(newAdmin);
  data.passwords[adminId] = { hash, salt };

  logAudit(
    newAdmin,
    'SYSTEM_ADMIN_ENV_INITIALIZED',
    'user',
    adminId,
    `Single System Administrator account bootstrapped from environment configuration (${cleanEmail}).`
  );
  db.save();
  console.log(`[Startup Config] Single System Administrator account initialized for ${cleanEmail}.`);
}

// =============================================================================
// Phase 1, 2, 4, 5 & 6 Routes: Scan Misses, Price History, Pilot Metrics,
// Retention Cleanup, Cross-Supermarket Compare, Onboarding, & Per-Store Loyalty
// =============================================================================

// Manager view of unknown barcodes scanned in this store (sorted by count DESC)
app.get(
  '/api/owner/scan-misses',
  requireAuth,
  requireStoreScope,
  validateRequest({ query: dateRangeQuerySchema }),
  (req, res) => {
    const user = (req as any).user as User;
    if (user.role === 'staff' && !user.permissions?.viewReports && !user.permissions?.editPrices && !user.permissions?.editStock) {
      return res.status(403).json({ error: 'Permission denied: Staff cannot view scan misses.' });
    }
    const scopedSmId = (req as any).scopedSupermarketId as string | null;
    const limit = Number((req as any).validatedQuery?.limit || 100);
    const misses = db.getScanMisses(scopedSmId, limit);
    return res.json({ supermarketId: scopedSmId, misses });
  }
);

// Store-scoped price & stock change history
app.get(
  '/api/owner/price-history',
  requireAuth,
  requireStoreScope,
  validateRequest({ query: priceHistoryQuerySchema }),
  (req, res) => {
    const user = (req as any).user as User;
    if (user.role === 'staff' && !user.permissions?.editPrices && !user.permissions?.viewPrices && !user.permissions?.viewReports) {
      return res.status(403).json({ error: 'Permission denied: Staff cannot view price history.' });
    }
    const scopedSmId = (req as any).scopedSupermarketId as string | null;
    const q = (req as any).validatedQuery || {};
    const history = db.getPriceHistory(scopedSmId, {
      productId: q.productId,
      barcode: q.barcode,
      limit: q.limit || 100,
    });
    return res.json({ supermarketId: scopedSmId, history });
  }
);

// Privacy-respecting Pilot Metrics (Store-scoped for owners/staff)
app.get(
  '/api/owner/pilot-metrics',
  requireAuth,
  requireStoreScope,
  validateRequest({ query: dateRangeQuerySchema }),
  (req, res) => {
    const user = (req as any).user as User;
    if (user.role === 'staff' && !user.permissions?.viewReports) {
      return res.status(403).json({ error: 'Permission denied: Staff cannot view pilot metrics.' });
    }
    const scopedSmId = (req as any).scopedSupermarketId as string | null;
    const q = (req as any).validatedQuery || {};
    const branchId = user.role === 'staff' ? user.branchId || null : q.branchId || null;
    const metrics = db.getPilotMetrics({
      supermarketId: scopedSmId,
      branchId,
      startDate: q.startDate || null,
      endDate: q.endDate || null,
    });
    return res.json({
      supermarketId: scopedSmId,
      branchId,
      startDate: q.startDate || null,
      endDate: q.endDate || null,
      metrics,
    });
  }
);

// Privacy-respecting Pilot Metrics (Platform-wide for system admin)
app.get(
  '/api/admin/pilot-metrics',
  requireAuth,
  requireRole(['admin']),
  validateRequest({ query: dateRangeQuerySchema }),
  (req, res) => {
    const q = (req as any).validatedQuery || {};
    const metrics = db.getPilotMetrics({
      supermarketId: q.supermarketId || null,
      branchId: q.branchId || null,
      startDate: q.startDate || null,
      endDate: q.endDate || null,
    });
    return res.json({
      supermarketId: q.supermarketId || null,
      branchId: q.branchId || null,
      startDate: q.startDate || null,
      endDate: q.endDate || null,
      metrics,
    });
  }
);

// Cross-supermarket price comparison for a barcode (public active prices only, zero stock/cost)
app.get(
  '/api/shopper/compare-supermarkets',
  priceCheckRateLimiter,
  validateRequest({ query: compareSupermarketsQuerySchema }),
  (req, res) => {
    const barcode = String((req as any).validatedQuery?.barcode || '').trim();
    const valResult = validateBarcode(barcode);
    if (!valResult.isValid) {
      return res.status(400).json({ error: valResult.error || 'Invalid barcode format.', code: 'INVALID_BARCODE' });
    }

    const data = db.getRaw();
    const activeSupermarkets = new Map(
      data.supermarkets.filter((s) => s.status === 'active').map((s) => [s.id, s])
    );

    const offers: Array<{
      supermarketId: string;
      supermarketName: string;
      productName: string;
      priceKes: number;
      minBranchPriceKes: number;
      maxBranchPriceKes: number;
      lastUpdatedAt: string;
    }> = [];

    for (const product of data.products) {
      if (product.barcode !== barcode) continue;
      const sm = activeSupermarkets.get(product.supermarketId);
      if (!sm) continue;

      const activeBranchIds = new Set(
        data.branches.filter((b) => b.supermarketId === sm.id && b.isActive).map((b) => b.id)
      );
      if (activeBranchIds.size === 0) continue;

      const branchPrices: number[] = [];
      for (const bId of activeBranchIds) {
        const bp = data.branchProducts.find((entry) => entry.branchId === bId && entry.productId === product.id);
        branchPrices.push(bp?.priceOverride ?? product.basePrice);
      }
      const minPrice = Math.min(...branchPrices);
      const maxPrice = Math.max(...branchPrices);

      offers.push({
        supermarketId: sm.id,
        supermarketName: sm.name,
        productName: product.name,
        priceKes: minPrice,
        minBranchPriceKes: minPrice,
        maxBranchPriceKes: maxPrice,
        lastUpdatedAt: product.updatedAt || product.createdAt || new Date().toISOString(),
      });
    }

    offers.sort((a, b) => a.priceKes - b.priceKes || a.supermarketName.localeCompare(b.supermarketName));

    return res.json({
      barcode,
      comparedAt: new Date().toISOString(),
      supermarketCount: offers.length,
      offers,
    });
  }
);

// Self-serve single-flow supermarket onboarding (System Admin creates supermarket + first branch + first owner atomically)
app.post(
  '/api/admin/onboard-supermarket',
  requireAuth,
  requireRole(['admin']),
  validateRequest({ body: adminOnboardSupermarketBodySchema }),
  (req, res) => {
    const admin = (req as any).user as User;
    const {
      supermarketName,
      code,
      contactEmail,
      contactPhone,
      branchName,
      branchAddress,
      city,
      ownerName,
      ownerEmail,
      ownerPhone,
    } = req.body;

    const cleanOwnerEmail = String(ownerEmail).trim().toLowerCase();
    const cleanContactEmail = String(contactEmail).trim().toLowerCase();
    const normalizedCode = (
      code ||
      supermarketName
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 6)
        .toUpperCase() ||
      'STORE'
    ).toUpperCase();

    const data = db.getRaw();
    if (data.users.some((u) => u.email.toLowerCase() === cleanOwnerEmail)) {
      return res.status(409).json({
        error: 'An account with this owner email already exists.',
        code: 'EMAIL_IN_USE',
      });
    }

    // Generate cryptographically random one-time temporary password (never logged)
    const tempPassword = `Sc!${crypto.randomBytes(6).toString('base64url')}9A`;
    const { hash, salt } = hashPassword(tempPassword);
    const nowIso = new Date().toISOString();

    const created = db.transaction((txData) => {
      const smId = `sm_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const branchId = `br_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const ownerId = `usr_owner_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

      const supermarket: Supermarket = {
        id: smId,
        name: supermarketName,
        code: normalizedCode,
        currency: LOCALE_CONFIG.currencyCode,
        status: 'active',
        contactEmail: cleanContactEmail,
        contactPhone,
        createdAt: nowIso,
      };
      const branch: Branch = {
        id: branchId,
        supermarketId: smId,
        name: branchName,
        code: `${normalizedCode}-01`,
        city,
        address: branchAddress || `${branchName}, ${city}`,
        latitude: -1.2921,
        longitude: 36.8219,
        phone: contactPhone,
        isActive: true,
      };
      const owner: User = {
        id: ownerId,
        name: ownerName,
        email: cleanOwnerEmail,
        phone: ownerPhone,
        role: 'owner',
        supermarketId: smId,
        branchId,
        status: 'active',
        failedAttempts: 0,
        lockedUntil: null,
        mustChangePassword: true,
        createdAt: nowIso,
      };

      txData.supermarkets.push(supermarket);
      txData.branches.push(branch);
      txData.users.push(owner);
      txData.passwords[ownerId] = { hash, salt };

      logAudit(
        admin,
        'SUPERMARKET_ONBOARDED',
        'supermarket',
        smId,
        `Onboarded supermarket "${supermarketName}" (${normalizedCode}) with initial branch "${branchName}" and owner ${cleanOwnerEmail}.`,
        smId,
        branchId
      );

      return { supermarket, branch, owner };
    });

    const inviteUrl = `${getAppBaseUrl(req)}/store/login?email=${encodeURIComponent(cleanOwnerEmail)}`;

    return res.status(201).json({
      success: true,
      supermarket: sanitizeSupermarketPublic(created.supermarket),
      branch: created.branch,
      owner: {
        id: created.owner.id,
        name: created.owner.name,
        email: created.owner.email,
        role: created.owner.role,
        supermarketId: created.owner.supermarketId,
        mustChangePassword: created.owner.mustChangePassword,
      },
      oneTimeCredentials: {
        email: cleanOwnerEmail,
        temporaryPassword: tempPassword,
        inviteUrl,
        note: 'This temporary password is displayed once. The store owner must change it on first sign-in.',
      },
    });
  }
);

// Per-store loyalty balance for the signed-in customer (earned at each supermarket)
app.get('/api/shopper/loyalty/store-balances', requireAuth, requireRole(['shopper']), (req, res) => {
  const user = (req as any).user as User;
  const data = db.getRaw();
  ensureLoyaltyContainers(data);

  const byStore = new Map<
    string,
    { supermarketId: string; supermarketName: string; balance: number; earned: number; lastActivityAt: string }
  >();

  for (const entry of data.loyaltyLedger) {
    if (entry.userId !== user.id || !entry.supermarketId) continue;
    const sm = data.supermarkets.find((s) => s.id === entry.supermarketId);
    const existing = byStore.get(entry.supermarketId) || {
      supermarketId: entry.supermarketId,
      supermarketName: entry.supermarketName || sm?.name || 'Supermarket',
      balance: 0,
      earned: 0,
      lastActivityAt: entry.createdAt,
    };
    existing.balance += entry.amount;
    if (entry.amount > 0) existing.earned += entry.amount;
    if (entry.createdAt > existing.lastActivityAt) existing.lastActivityAt = entry.createdAt;
    byStore.set(entry.supermarketId, existing);
  }

  const stores = Array.from(byStore.values())
    .map((s) => ({ ...s, balance: Math.max(0, s.balance) }))
    .sort((a, b) => b.balance - a.balance || a.supermarketName.localeCompare(b.supermarketName));

  return res.json({
    totalBalance: getStoredBalance(data, user.id),
    stores,
  });
});

// Store-scoped customer loyalty balances (owner/staff see ONLY points earned at their own supermarket)
app.get('/api/owner/loyalty/customers', requireAuth, requireStoreScope, (req, res) => {
  const user = (req as any).user as User;
  if (user.role === 'staff' && !user.permissions?.viewReports && !user.permissions?.verifyCarts) {
    return res.status(403).json({ error: 'Permission denied: Staff cannot view store loyalty balances.' });
  }
  const scopedSmId = (req as any).scopedSupermarketId as string | null;
  if (!scopedSmId) {
    return res.status(400).json({ error: 'supermarketId is required.' });
  }

  const data = db.getRaw();
  ensureLoyaltyContainers(data);

  const byCustomer = new Map<
    string,
    { userId: string; customerName: string; balanceAtStore: number; totalEarnedAtStore: number; lastActivityAt: string }
  >();

  for (const entry of data.loyaltyLedger) {
    if (entry.supermarketId !== scopedSmId) continue;
    const customer = data.users.find((u) => u.id === entry.userId);
    const existing = byCustomer.get(entry.userId) || {
      userId: entry.userId,
      customerName: customer?.name || 'Shopper',
      balanceAtStore: 0,
      totalEarnedAtStore: 0,
      lastActivityAt: entry.createdAt,
    };
    existing.balanceAtStore += entry.amount;
    if (entry.amount > 0) existing.totalEarnedAtStore += entry.amount;
    if (entry.createdAt > existing.lastActivityAt) existing.lastActivityAt = entry.createdAt;
    byCustomer.set(entry.userId, existing);
  }

  const customers = Array.from(byCustomer.values())
    .map((c) => ({ ...c, balanceAtStore: Math.max(0, c.balanceAtStore) }))
    .sort((a, b) => b.balanceAtStore - a.balanceAtStore);

  return res.json({
    supermarketId: scopedSmId,
    customerCount: customers.length,
    customers,
  });
});

// Data minimization & scheduled retention cleanup (prunes abandoned carts, anonymizes old receipts, purges expired codes/sessions)
export function runRetentionCleanup(options?: {
  nowMs?: number;
  cartRetentionDays?: number;
  receiptRetentionDays?: number;
}): {
  prunedAbandonedCarts: number;
  anonymizedOldReceipts: number;
  purgedResetCodes: number;
  purgedSessions: number;
} {
  const nowMs = options?.nowMs ?? Date.now();
  const cartRetentionDays = Math.max(
    1,
    Number(options?.cartRetentionDays ?? process.env.CART_RETENTION_DAYS ?? 90) || 90
  );
  const receiptRetentionDays = Math.max(
    30,
    Number(options?.receiptRetentionDays ?? process.env.RECEIPT_RETENTION_DAYS ?? 365) || 365
  );

  const abandonedCutoff = nowMs - cartRetentionDays * 24 * 60 * 60 * 1000;
  const receiptCutoff = nowMs - receiptRetentionDays * 24 * 60 * 60 * 1000;

  let prunedAbandonedCarts = 0;
  let anonymizedOldReceipts = 0;
  let purgedResetCodes = 0;
  let purgedSessions = 0;

  for (const [token, session] of sessions.entries()) {
    if (session.expiresAt <= nowMs) {
      sessions.delete(token);
      purgedSessions += 1;
    }
  }

  const data = db.getRaw();
  let dirty = false;

  // 1. Prune expired password reset codes
  if (data.resetCodes && typeof data.resetCodes === 'object') {
    for (const key of Object.keys(data.resetCodes)) {
      const rec = data.resetCodes[key];
      if (!rec || rec.expiresAt <= nowMs || rec.used) {
        delete data.resetCodes[key];
        purgedResetCodes += 1;
        dirty = true;
      }
    }
  }

  // 2. Remove stale abandoned active/cancelled carts older than CART_RETENTION_DAYS
  const beforeCarts = data.carts.length;
  data.carts = data.carts.filter((cart) => {
    const ts = Date.parse(cart.updatedAt || cart.createdAt || '');
    if (!Number.isFinite(ts)) return true;
    if ((cart.status === 'active' || cart.status === 'cancelled') && ts < abandonedCutoff) {
      return false;
    }
    return true;
  });
  prunedAbandonedCarts = beforeCarts - data.carts.length;
  if (prunedAbandonedCarts > 0) dirty = true;

  // 3. Anonymize shopper identifiers on completed receipts older than RECEIPT_RETENTION_DAYS while preserving store sales totals
  for (const cart of data.carts) {
    if (cart.status !== 'completed' && cart.status !== 'verified') continue;
    const ts = Date.parse(cart.updatedAt || cart.createdAt || '');
    if (!Number.isFinite(ts) || ts >= receiptCutoff) continue;
    if (cart.shopperId !== 'anonymized_retention' || cart.shopperPhone) {
      cart.shopperId = 'anonymized_retention';
      cart.shopperName = 'Archived Shopper';
      cart.shopperPhone = '';
      anonymizedOldReceipts += 1;
      dirty = true;
    }
  }

  if (dirty) {
    db.save();
  }

  return {
    prunedAbandonedCarts,
    anonymizedOldReceipts,
    purgedResetCodes,
    purgedSessions,
  };
}

// Global Express error handler: consistent JSON error shape, never leaks stack traces in production
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  recordServerErrorTimestamp();
  const statusCode =
    typeof err?.status === 'number' && err.status >= 400 && err.status < 600
      ? err.status
      : typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;

  logger.error(
    {
      method: req.method,
      path: req.path,
      statusCode,
      errorMessage: sanitizeErrorForLog(err),
    },
    'Unhandled route error'
  );
  if (statusCode >= 500) {
    captureExceptionToMonitoring(err, { method: req.method, route: req.path, statusCode });
  }

  const isProd = process.env.NODE_ENV === 'production';
  const safeMessage =
    statusCode >= 500
      ? 'An unexpected server error occurred. Please try again.'
      : typeof err?.message === 'string' && !isProd
        ? err.message
        : 'Request could not be processed.';

  if (res.headersSent) return;
  res.status(statusCode).json({
    error: safeMessage,
    code: statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  validateProductionStartup();
  bootstrapEnvAdmin();
  startBackupScheduler();
  runRetentionCleanup();
  const retentionInterval = setInterval(() => {
    try {
      const summary = runRetentionCleanup();
      logger.info({ retention: summary }, 'Scheduled retention cleanup completed');
    } catch (err) {
      logger.error({ errorMessage: sanitizeErrorForLog(err) }, 'Scheduled retention cleanup failed');
    }
  }, 24 * 60 * 60 * 1000);
  retentionInterval.unref();

  // Explicitly serve /public assets (sw.js, offline.html, manifest.json, icons)
  app.use(
    express.static(path.resolve(process.cwd(), 'public'), {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js')) {
          res.setHeader('Service-Worker-Allowed', '/');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    })
  );

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexFile = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get(
      ['/login', '/store/login', '/staff/login', '/admin/login', '/admin/dashboard', '/about', '/receipts', '*'],
      (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          return next();
        }
        res.sendFile(indexFile);
      }
    );
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT) || 3000;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Smart Cart] Full-Stack Server running at http://0.0.0.0:${PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`[Smart Cart] Received ${signal}, shutting down gracefully...`);
    server.closeIdleConnections?.();
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => {
      db.close();
      process.exit(0);
    }, 8000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (process.env.SMARTCART_NO_AUTOSTART !== 'true') {
  startServer();
}
