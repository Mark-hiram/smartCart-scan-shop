// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import BetterSqlite3 from 'better-sqlite3';
import {
  User,
  Supermarket,
  Branch,
  Product,
  BranchProduct,
  Promotion,
  Coupon,
  Cart,
  AuditLog,
  Announcement,
  SupportTicket,
  ShoppingList,
  LoyaltyTransaction,
  LoyaltySettings,
  LoyaltyLedgerEntry,
  RewardItem,
  RewardRedemptionOrder,
  AiUsageRecord,
  ScanTelemetryEvent,
  SecurityTelemetryEvent,
  ProductIssueRecord,
  WebAuthnCredentialRecord,
  VoiceUnlockProfileRecord,
  PushTokenRecord,
} from '../types';

export interface StoragePathConfig {
  sqliteFile: string;
  legacyJsonCandidates: string[];
}

export function resolveStoragePaths(env: NodeJS.ProcessEnv = process.env): StoragePathConfig {
  const rawDbPath = env.DB_PATH?.trim();
  const rawDataDir = env.DATA_DIR?.trim();

  if (rawDbPath) {
    const resolvedDbPath = path.resolve(rawDbPath);
    if (resolvedDbPath.endsWith('.sqlite') || resolvedDbPath.endsWith('.db')) {
      const dir = path.dirname(resolvedDbPath);
      return {
        sqliteFile: resolvedDbPath,
        legacyJsonCandidates: [
          path.join(dir, 'smartcart.json'),
          path.join(dir, 'smartcart_db.json'),
        ],
      };
    }
    const sqliteFile = `${resolvedDbPath.replace(/\.json$/i, '')}.sqlite`;
    return {
      sqliteFile,
      legacyJsonCandidates: [
        resolvedDbPath,
        path.join(path.dirname(resolvedDbPath), 'smartcart.json'),
        path.join(path.dirname(resolvedDbPath), 'smartcart_db.json'),
      ],
    };
  }

  if (rawDataDir) {
    const resolvedDir = path.resolve(rawDataDir);
    return {
      sqliteFile: path.join(resolvedDir, 'smartcart.sqlite'),
      legacyJsonCandidates: [
        path.join(resolvedDir, 'smartcart.json'),
        path.join(resolvedDir, 'smartcart_db.json'),
      ],
    };
  }

  const cwd = process.cwd();
  return {
    sqliteFile: path.resolve(cwd, 'smartcart.sqlite'),
    legacyJsonCandidates: [
      path.resolve(cwd, 'smartcart.json'),
      path.resolve(cwd, 'smartcart_db.json'),
    ],
  };
}

const RESOLVED_PATHS = resolveStoragePaths();
const DB_FILE = RESOLVED_PATHS.sqliteFile;

export function getDbFilePath(): string {
  return DB_FILE;
}

export interface ResetCodeRecord {
  codeHash?: string;
  codeSalt?: string;
  tokenHash?: string;
  userId?: string;
  identifier?: string;
  email?: string;
  expiresAt: number;
  failedAttempts?: number;
  used?: boolean;
}

export interface DatabaseSchema {
  users: User[];
  passwords: Record<string, { hash: string; salt: string }>; // userId -> hash, salt
  resetCodes: Record<string, ResetCodeRecord>; // identifier/tokenHashKey -> hashed reset record
  aiUsageLogs: AiUsageRecord[];
  supermarkets: Supermarket[];
  branches: Branch[];
  products: Product[];
  branchProducts: BranchProduct[];
  promotions: Promotion[];
  coupons: Coupon[];
  carts: Cart[];
  auditLogs: AuditLog[];
  announcements: Announcement[];
  supportTickets: SupportTicket[];
  shoppingLists: ShoppingList[];
  loyaltyTransactions: LoyaltyTransaction[];
  loyaltySettings: LoyaltySettings;
  loyaltyLedger: LoyaltyLedgerEntry[];
  loyaltyBalances: Record<string, number>;
  rewards: RewardItem[];
  rewardRedemptions: RewardRedemptionOrder[];
  favourites: Record<string, string[]>; // userId -> array of barcodes
  biometricCredentials: Record<string, WebAuthnCredentialRecord[]>; // userId -> WebAuthn credentials
  voiceUnlockProfiles: Record<string, VoiceUnlockProfileRecord>; // userId -> salted scrypt voice passphrase hash
  scanEvents: ScanTelemetryEvent[];
  securityEvents: SecurityTelemetryEvent[];
  productIssues: ProductIssueRecord[];
  shopperSelectedBranches: Record<string, string>; // callerId -> verified selected branchId
  pushTokens: Record<string, PushTokenRecord[]>; // userId -> per-device push tokens
}

const SCHEMA_KEYS: ReadonlyArray<keyof DatabaseSchema> = [
  'users',
  'passwords',
  'resetCodes',
  'aiUsageLogs',
  'supermarkets',
  'branches',
  'products',
  'branchProducts',
  'promotions',
  'coupons',
  'carts',
  'auditLogs',
  'announcements',
  'supportTickets',
  'shoppingLists',
  'loyaltyTransactions',
  'loyaltySettings',
  'loyaltyLedger',
  'loyaltyBalances',
  'rewards',
  'rewardRedemptions',
  'favourites',
  'biometricCredentials',
  'voiceUnlockProfiles',
  'scanEvents',
  'securityEvents',
  'productIssues',
  'shopperSelectedBranches',
  'pushTokens',
];

export function createDefaultLoyaltySettings(): LoyaltySettings {
  return {
    pointsPerKesAmount: 25,
    bonusPointsPerVerifiedCart: 5,
    minCartValueKes: 100,
    dailyCapPoints: 500,
    monthlyCapPoints: 5000,
    maxOpenRedemptionsPerShopper: 3,
    pointsExpiryEnabled: false,
    pointsExpiryDays: 365,
    tierThresholds: {
      silver: 500,
      gold: 1500,
    },
    tierBonuses: {
      bronze: 0,
      silver: 2,
      gold: 5,
    },
  };
}

export function createSeedRewards(): RewardItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'rew_smartcart_tshirt',
      name: 'Smart Cart T-shirt',
      nameSw: 'Fulana ya Smart Cart',
      description: 'Soft 100% combed cotton crew-neck T-shirt featuring the official Smart Cart mark.',
      descriptionSw: 'Fulana laini ya pamba halisi yenye nembo rasmi ya Smart Cart.',
      imageUrl: '/images/rewards/smartcart-tshirt.svg',
      pointsCost: 250,
      unitCostKes: 850,
      colors: ['Emerald Green', 'Crisp White', 'Charcoal Slate'],
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      stockBySize: { S: 8, M: 15, L: 15, XL: 10, XXL: 6 },
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rew_smartcart_hoodie',
      name: 'Smart Cart Hoodie',
      nameSw: 'Sweta la Kofia la Smart Cart',
      description: 'Heavyweight fleece pullover hoodie branded with the Smart Cart emblem.',
      descriptionSw: 'Sweta zito la joto lenye nembo rasmi ya Smart Cart.',
      imageUrl: '/images/rewards/smartcart-hoodie.svg',
      pointsCost: 550,
      unitCostKes: 1850,
      colors: ['Midnight Navy', 'Emerald Green'],
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      stockBySize: { S: 5, M: 10, L: 10, XL: 8, XXL: 4 },
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rew_smartcart_cap',
      name: 'Smart Cart Cap',
      nameSw: 'Kofia ya Smart Cart',
      description: 'Breathable cotton twill cap embroidered with the Smart Cart logo.',
      descriptionSw: 'Kofia imara ya pamba yenye nembo ya Smart Cart iliyodariziwa.',
      imageUrl: '/images/rewards/smartcart-cap.svg',
      pointsCost: 150,
      unitCostKes: 550,
      colors: ['Emerald Green', 'Midnight Black'],
      sizes: ['One Size', 'S', 'M', 'L', 'XL', 'XXL'],
      stockBySize: { 'One Size': 20, S: 8, M: 12, L: 12, XL: 8, XXL: 4 },
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash, salt: actualSalt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const check = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(check, 'hex'));
}

export function createInitialDatabase(): DatabaseSchema {
  return {
    users: [],
    passwords: {},
    resetCodes: {},
    aiUsageLogs: [],
    supermarkets: [],
    branches: [],
    products: [],
    branchProducts: [],
    promotions: [],
    coupons: [],
    carts: [],
    auditLogs: [],
    announcements: [],
    supportTickets: [],
    shoppingLists: [],
    loyaltyTransactions: [],
    loyaltySettings: createDefaultLoyaltySettings(),
    loyaltyLedger: [],
    loyaltyBalances: {},
    rewards: createSeedRewards(),
    rewardRedemptions: [],
    favourites: {},
    biometricCredentials: {},
    voiceUnlockProfiles: {},
    scanEvents: [],
    securityEvents: [],
    productIssues: [],
    shopperSelectedBranches: {},
    pushTokens: {},
  };
}

const LEGACY_DEMO_USER_IDS = new Set([
  'usr_admin',
  'usr_owner_naivas',
  'usr_staff_westlands',
  'usr_staff_kilimani',
  'usr_manager_westlands',
  'usr_owner_quickmart',
  'usr_staff_cbd',
  'usr_shopper',
]);

const LEGACY_DEMO_SUPERMARKET_IDS = new Set(['sm_naivas', 'sm_quickmart']);
const LEGACY_DEMO_BRANCH_IDS = new Set(['br_westlands', 'br_kilimani', 'br_cbd', 'br_mombasa']);
const LEGACY_DEMO_CART_IDS = new Set(['cart_demo_1', 'cart_past_1', 'cart_past_2']);
const LEGACY_DEMO_PROMO_IDS = new Set(['promo_milk_discount', 'promo_flour_bundle', 'promo_juice_fixed']);
const LEGACY_DEMO_LIST_IDS = new Set(['list_weekend_family']);
const LEGACY_DEMO_ANNOUNCEMENT_IDS = new Set(['anc_1', 'anc_2']);
const LEGACY_DEMO_TICKET_IDS = new Set(['tkt_1', 'tkt_2', 'tkt_3']);
const LEGACY_DEMO_LOG_IDS = new Set(['log_1', 'log_2', 'log_3']);

function findNearestExistingDir(startPath: string): string | null {
  let current = path.resolve(startPath);
  while (true) {
    if (fs.existsSync(current)) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

function isPathWritableSafe(targetDir: string, targetFile?: string): boolean {
  try {
    const checkDir = fs.existsSync(targetDir) ? targetDir : findNearestExistingDir(targetDir);
    if (!checkDir) return false;
    const dirStat = fs.statSync(checkDir);
    if (!dirStat.isDirectory() || (dirStat.mode & 0o222) === 0) {
      return false;
    }
    fs.accessSync(checkDir, fs.constants.W_OK);
    if (targetFile && fs.existsSync(targetFile)) {
      const fileStat = fs.statSync(targetFile);
      if ((fileStat.mode & 0o222) === 0) {
        return false;
      }
      fs.accessSync(targetFile, fs.constants.W_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function normalizeAndSanitizeSchema(raw: any): { schema: DatabaseSchema; changed: boolean } {
  const parsed: any = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : createInitialDatabase();
  let needsSave = false;

  const arrayDefaults: Array<keyof DatabaseSchema> = [
    'users',
    'aiUsageLogs',
    'supermarkets',
    'branches',
    'products',
    'branchProducts',
    'promotions',
    'coupons',
    'carts',
    'auditLogs',
    'announcements',
    'supportTickets',
    'shoppingLists',
    'loyaltyTransactions',
    'loyaltyLedger',
    'rewardRedemptions',
    'scanEvents',
    'securityEvents',
    'productIssues',
  ];
  for (const key of arrayDefaults) {
    if (!Array.isArray(parsed[key])) {
      parsed[key] = [];
      needsSave = true;
    }
  }

  if (!parsed.loyaltySettings || typeof parsed.loyaltySettings !== 'object' || Array.isArray(parsed.loyaltySettings)) {
    parsed.loyaltySettings = createDefaultLoyaltySettings();
    needsSave = true;
  }
  if (!Array.isArray(parsed.rewards) || parsed.rewards.length === 0) {
    parsed.rewards = createSeedRewards();
    needsSave = true;
  }
  if (parsed.loyaltyCards !== undefined) {
    delete parsed.loyaltyCards;
    needsSave = true;
  }

  const recordDefaults: Array<keyof DatabaseSchema> = [
    'passwords',
    'resetCodes',
    'loyaltyBalances',
    'favourites',
    'biometricCredentials',
    'voiceUnlockProfiles',
    'shopperSelectedBranches',
    'pushTokens',
  ];
  for (const key of recordDefaults) {
    if (!parsed[key] || typeof parsed[key] !== 'object' || Array.isArray(parsed[key])) {
      parsed[key] = {};
      needsSave = true;
    }
  }

  // Strip any legacy plaintext reset code/token records on load
  for (const key of Object.keys(parsed.resetCodes)) {
    const rec = parsed.resetCodes[key];
    if (!rec || (!rec.codeHash && !rec.tokenHash) || rec.code !== undefined || rec.token !== undefined) {
      delete parsed.resetCodes[key];
      needsSave = true;
    }
  }

  if (Array.isArray(parsed.users) && parsed.voiceUnlockProfiles) {
    for (const u of parsed.users) {
      if ((u?.role === 'admin' || u?.role === 'owner') && parsed.voiceUnlockProfiles[u.id]) {
        delete parsed.voiceUnlockProfiles[u.id];
        needsSave = true;
      }
    }
  }

  // Purge legacy demo users & hardcoded seed admin
  if (Array.isArray(parsed.users)) {
    const before = parsed.users.length;
    parsed.users = parsed.users.filter(
      (u: any) => !LEGACY_DEMO_USER_IDS.has(u.id) && u.email !== 'admin@smartcart.com'
    );
    if (parsed.users.length !== before) needsSave = true;
  }
  if (parsed.passwords) {
    for (const id of LEGACY_DEMO_USER_IDS) {
      if (parsed.passwords[id]) {
        delete parsed.passwords[id];
        needsSave = true;
      }
    }
  }

  // Enforce strictly at most ONE system admin
  const adminUsers = (parsed.users || []).filter((u: any) => u.role === 'admin');
  if (adminUsers.length > 1) {
    const primaryAdmin = adminUsers.find((u: any) => u.isPermanentAdmin) || adminUsers[0];
    parsed.users = parsed.users.filter((u: any) => u.role !== 'admin' || u.id === primaryAdmin.id);
    needsSave = true;
  }

  // Purge legacy demo entities if present from an older DB file
  const filterOut = (key: keyof DatabaseSchema, ids: Set<string>) => {
    const arr = parsed[key];
    if (Array.isArray(arr)) {
      const before = arr.length;
      parsed[key] = arr.filter((item: any) => !ids.has(item.id));
      if (parsed[key].length !== before) needsSave = true;
    }
  };

  filterOut('supermarkets', LEGACY_DEMO_SUPERMARKET_IDS);
  filterOut('branches', LEGACY_DEMO_BRANCH_IDS);
  filterOut('carts', LEGACY_DEMO_CART_IDS);
  filterOut('promotions', LEGACY_DEMO_PROMO_IDS);
  filterOut('shoppingLists', LEGACY_DEMO_LIST_IDS);
  filterOut('announcements', LEGACY_DEMO_ANNOUNCEMENT_IDS);
  filterOut('supportTickets', LEGACY_DEMO_TICKET_IDS);
  filterOut('auditLogs', LEGACY_DEMO_LOG_IDS);

  if (Array.isArray(parsed.products)) {
    const before = parsed.products.length;
    parsed.products = parsed.products.filter(
      (p: any) => !LEGACY_DEMO_SUPERMARKET_IDS.has(p.supermarketId)
    );
    if (parsed.products.length !== before) needsSave = true;
  }
  if (Array.isArray(parsed.branchProducts)) {
    const before = parsed.branchProducts.length;
    parsed.branchProducts = parsed.branchProducts.filter(
      (bp: any) => !LEGACY_DEMO_BRANCH_IDS.has(bp.branchId)
    );
    if (parsed.branchProducts.length !== before) needsSave = true;
  }
  if (parsed.favourites && parsed.favourites['usr_shopper']) {
    delete parsed.favourites['usr_shopper'];
    needsSave = true;
  }

  return { schema: parsed as DatabaseSchema, changed: needsSave };
}

export interface ScanMissRecord {
  supermarketId: string;
  barcode: string;
  count: number;
  lastSeen: string;
}

export interface ProductPriceHistoryRecord {
  id: string;
  supermarketId: string;
  branchId: string | null;
  productId: string;
  barcode: string;
  productName: string;
  oldPrice: number;
  newPrice: number;
  oldStock: number | null;
  newStock: number | null;
  changedBy: string;
  changedByName: string;
  source: string;
  changedAt: string;
}

export type PilotEventType =
  | 'scan_attempt'
  | 'scan_success'
  | 'manual_entry'
  | 'scan_miss'
  | 'cart_started'
  | 'cart_completed';

export interface PilotMetricsSummary {
  supermarketId: string | null;
  branchId: string | null;
  startDate: string | null;
  endDate: string | null;
  scanAttempts: number;
  scanSuccesses: number;
  manualEntries: number;
  scanMisses: number;
  cartsStarted: number;
  cartsCompleted: number;
  scanSuccessRatePercent: number;
  avgTimeToCompleteMs: number | null;
  avgTimeToCompleteSeconds: number | null;
  dailyBreakdown: Array<{
    date: string;
    scanAttempts: number;
    scanSuccesses: number;
    manualEntries: number;
    scanMisses: number;
    cartsStarted: number;
    cartsCompleted: number;
  }>;
}

function initSqliteTables(sqlite: BetterSqlite3.Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS store_collections (
      collection_name TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS scan_misses (
      supermarket_id TEXT NOT NULL,
      barcode TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 1,
      last_seen TEXT NOT NULL,
      PRIMARY KEY (supermarket_id, barcode)
    );
    CREATE INDEX IF NOT EXISTS idx_scan_misses_sm_count
      ON scan_misses (supermarket_id, count DESC, last_seen DESC);
    CREATE TABLE IF NOT EXISTS product_price_history (
      id TEXT PRIMARY KEY,
      supermarket_id TEXT NOT NULL,
      branch_id TEXT,
      product_id TEXT NOT NULL,
      barcode TEXT NOT NULL,
      product_name TEXT NOT NULL,
      old_price REAL NOT NULL,
      new_price REAL NOT NULL,
      old_stock INTEGER,
      new_stock INTEGER,
      changed_by TEXT NOT NULL,
      changed_by_name TEXT NOT NULL,
      source TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_price_history_sm_time
      ON product_price_history (supermarket_id, changed_at DESC);
    CREATE TABLE IF NOT EXISTS pilot_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supermarket_id TEXT,
      branch_id TEXT,
      event_type TEXT NOT NULL,
      duration_ms INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pilot_events_sm_time
      ON pilot_events (supermarket_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_pilot_events_type_time
      ON pilot_events (event_type, created_at DESC);
  `);
}

function writeFullSchemaToSqlite(
  sqlite: BetterSqlite3.Database,
  data: DatabaseSchema,
  metaEntries?: Record<string, string>
): void {
  const nowIso = new Date().toISOString();
  const upsertCollection = sqlite.prepare(`
    INSERT INTO store_collections (collection_name, payload, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(collection_name) DO UPDATE SET
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `);
  const upsertMeta = sqlite.prepare(`
    INSERT INTO meta (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `);

  const runAtomic = sqlite.transaction(() => {
    for (const key of SCHEMA_KEYS) {
      upsertCollection.run(key, JSON.stringify(data[key]), nowIso);
    }
    upsertMeta.run('initialized', '1', nowIso);
    upsertMeta.run('schema_version', '3', nowIso);
    if (metaEntries) {
      for (const [k, v] of Object.entries(metaEntries)) {
        upsertMeta.run(k, v, nowIso);
      }
    }
  });
  runAtomic();
}

function readFullSchemaFromSqlite(sqlite: BetterSqlite3.Database): DatabaseSchema | null {
  const rows = sqlite
    .prepare('SELECT collection_name, payload FROM store_collections')
    .all() as Array<{ collection_name: string; payload: string }>;

  if (rows.length === 0) {
    return null;
  }

  const assembled: Record<string, unknown> = {};
  for (const row of rows) {
    assembled[row.collection_name] = JSON.parse(row.payload);
  }
  return normalizeAndSanitizeSchema(assembled).schema;
}

/**
 * One-time migration utility from a legacy JSON store file into SQLite.
 * Safe to invoke multiple times: if SQLite already contains initialized data, it does nothing.
 */
export function migrateJsonFileToSqlite(
  jsonFilePath: string,
  sqliteFilePath: string
): { migrated: boolean; reason: string } {
  const resolvedJson = path.resolve(jsonFilePath);
  const resolvedSqlite = path.resolve(sqliteFilePath);

  if (!fs.existsSync(resolvedJson)) {
    return { migrated: false, reason: 'Legacy JSON file does not exist.' };
  }

  const dir = path.dirname(resolvedSqlite);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const sqlite = new BetterSqlite3(resolvedSqlite);
  try {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = NORMAL');
    initSqliteTables(sqlite);

    const existingInit = sqlite
      .prepare("SELECT value FROM meta WHERE key = 'initialized'")
      .get() as { value: string } | undefined;
    if (existingInit?.value === '1') {
      return { migrated: false, reason: 'SQLite database is already initialized.' };
    }

    const rawText = fs.readFileSync(resolvedJson, 'utf-8');
    const parsed = JSON.parse(rawText);
    const { schema } = normalizeAndSanitizeSchema(parsed);

    writeFullSchemaToSqlite(sqlite, schema, {
      migrated_from_json: resolvedJson,
      migrated_at: new Date().toISOString(),
    });

    try {
      const backupPath = `${resolvedJson}.migrated.bak`;
      if (!fs.existsSync(backupPath)) {
        fs.renameSync(resolvedJson, backupPath);
      }
    } catch {
      // Leave legacy file in place if rename fails; meta.initialized prevents duplicate migration
    }

    return { migrated: true, reason: `Migrated legacy JSON store from ${resolvedJson} into ${resolvedSqlite}.` };
  } finally {
    sqlite.close();
  }
}

export class Database {
  private readonly sqliteFile: string;
  private readonly legacyJsonCandidates: string[];
  private sqlite: BetterSqlite3.Database;
  private data: DatabaseSchema;
  private storageWritable = true;
  private inMemoryOnly = false;
  private storageWarningLogged = false;
  private storageWarningMessage: string | null = null;
  private inTransactionDepth = 0;

  constructor(config?: Partial<StoragePathConfig>) {
    this.sqliteFile = config?.sqliteFile || DB_FILE;
    this.legacyJsonCandidates = config?.legacyJsonCandidates || RESOLVED_PATHS.legacyJsonCandidates;
    const { sqlite, data } = this.initialize();
    this.sqlite = sqlite;
    this.data = data;
  }

  private markStorageNotWritable(phase: 'load' | 'save' | 'restore', err?: unknown): void {
    this.storageWritable = false;
    this.inMemoryOnly = true;
    this.storageWarningMessage = `Storage not persistent: DB_PATH (${this.sqliteFile}) is not writable. Running with an in-memory database; attach a persistent disk or change DB_PATH.`;
    if (!this.storageWarningLogged) {
      this.storageWarningLogged = true;
      const reason = err instanceof Error ? ` (${err.message})` : '';
      console.warn(
        `[Database] Storage not persistent during ${phase}: ${this.sqliteFile} is not writable${reason}. Running with an in-memory SQLite database; changes will not persist across restarts.`
      );
    }
  }

  private openMemorySqlite(): BetterSqlite3.Database {
    const mem = new BetterSqlite3(':memory:');
    initSqliteTables(mem);
    return mem;
  }

  private initialize(): { sqlite: BetterSqlite3.Database; data: DatabaseSchema } {
    const dir = path.dirname(this.sqliteFile);
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (!isPathWritableSafe(dir, this.sqliteFile)) {
        this.markStorageNotWritable('load');
        const mem = this.openMemorySqlite();
        const initial = this.readLegacyJsonIfReadable() || createInitialDatabase();
        writeFullSchemaToSqlite(mem, initial);
        return { sqlite: mem, data: initial };
      }

      const sqlite = new BetterSqlite3(this.sqliteFile);
      sqlite.pragma('journal_mode = WAL');
      sqlite.pragma('synchronous = NORMAL');
      sqlite.pragma('busy_timeout = 5000');
      initSqliteTables(sqlite);

      const existing = readFullSchemaFromSqlite(sqlite);
      if (existing) {
        const { schema, changed } = normalizeAndSanitizeSchema(existing);
        if (changed) {
          writeFullSchemaToSqlite(sqlite, schema);
        }
        return { sqlite, data: schema };
      }

      // First-run SQLite initialization: check for one-time migration from legacy JSON file
      for (const candidate of this.legacyJsonCandidates) {
        if (candidate && fs.existsSync(candidate)) {
          try {
            const rawText = fs.readFileSync(candidate, 'utf-8');
            const parsed = JSON.parse(rawText);
            const { schema } = normalizeAndSanitizeSchema(parsed);
            writeFullSchemaToSqlite(sqlite, schema, {
              migrated_from_json: candidate,
              migrated_at: new Date().toISOString(),
            });
            try {
              const backupPath = `${candidate}.migrated.bak`;
              if (!fs.existsSync(backupPath)) {
                fs.renameSync(candidate, backupPath);
              }
            } catch {
              // Ignore rename error; meta.initialized guards against re-migration
            }
            console.log(`[Database] One-time migration completed from ${candidate} to SQLite (${this.sqliteFile}).`);
            return { sqlite, data: schema };
          } catch (migrationErr) {
            console.warn(
              `[Database] Skipping unreadable legacy JSON candidate ${candidate}: ${
                migrationErr instanceof Error ? migrationErr.message : String(migrationErr)
              }`
            );
          }
        }
      }

      const fresh = createInitialDatabase();
      writeFullSchemaToSqlite(sqlite, fresh);
      return { sqlite, data: fresh };
    } catch (e) {
      this.markStorageNotWritable('load', e);
      const mem = this.openMemorySqlite();
      const fresh = createInitialDatabase();
      writeFullSchemaToSqlite(mem, fresh);
      return { sqlite: mem, data: fresh };
    }
  }

  private readLegacyJsonIfReadable(): DatabaseSchema | null {
    for (const candidate of this.legacyJsonCandidates) {
      try {
        if (candidate && fs.existsSync(candidate)) {
          const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
          return normalizeAndSanitizeSchema(parsed).schema;
        }
      } catch {
        // ignore unreadable legacy file
      }
    }
    return null;
  }

  private saveDirect(data: DatabaseSchema, phase: 'load' | 'save' | 'restore' = 'save'): void {
    if (this.inMemoryOnly) {
      try {
        writeFullSchemaToSqlite(this.sqlite, data);
      } catch {
        // in-memory fallback already marked
      }
      return;
    }

    const dir = path.dirname(this.sqliteFile);
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (!isPathWritableSafe(dir, this.sqliteFile)) {
        this.markStorageNotWritable(phase);
        this.sqlite = this.openMemorySqlite();
        writeFullSchemaToSqlite(this.sqlite, data);
        return;
      }
      writeFullSchemaToSqlite(this.sqlite, data);
      this.storageWritable = true;
      this.inMemoryOnly = false;
      this.storageWarningMessage = null;
    } catch (e) {
      this.markStorageNotWritable(phase, e);
      try {
        this.sqlite = this.openMemorySqlite();
        writeFullSchemaToSqlite(this.sqlite, data);
      } catch {
        // ignore secondary fallback error
      }
    }
  }

  public save(): void {
    // When inside db.transaction(), defer persistence until the outer transaction commits atomically
    if (this.inTransactionDepth > 0) {
      return;
    }
    this.saveDirect(this.data, 'save');
  }

  /**
   * Executes a state mutation atomically.
   * Commits all changes to SQLite in a single ACID transaction, or rolls back
   * both SQLite and in-memory state if an error is thrown.
   */
  public transaction<T>(fn: (data: DatabaseSchema) => T): T {
    if (this.inTransactionDepth > 0) {
      return fn(this.data);
    }

    const snapshot = structuredClone(this.data);
    this.inTransactionDepth += 1;
    try {
      const result = fn(this.data);
      this.inTransactionDepth -= 1;
      this.saveDirect(this.data, 'save');
      return result;
    } catch (err) {
      this.inTransactionDepth = Math.max(0, this.inTransactionDepth - 1);
      this.data = snapshot;
      throw err;
    }
  }

  public getRaw(): DatabaseSchema {
    return this.data;
  }

  public getFilePath(): string {
    return this.sqliteFile;
  }

  public getStorageStatus(): {
    isDbWritable: boolean;
    inMemoryOnly: boolean;
    storageWarning: string | null;
  } {
    const dir = path.dirname(this.sqliteFile);
    const currentlyWritable = fs.existsSync(dir) && isPathWritableSafe(dir, this.sqliteFile);
    const isDbWritable = this.storageWritable && !this.inMemoryOnly && currentlyWritable;
    const storageWarning = isDbWritable
      ? null
      : this.storageWarningMessage ||
        `Storage not persistent: DB_PATH (${this.sqliteFile}) is not writable. Running with an in-memory database; attach a persistent disk or change DB_PATH.`;
    return {
      isDbWritable,
      inMemoryOnly: this.inMemoryOnly || !isDbWritable,
      storageWarning,
    };
  }

  public getAdmin(): User | null {
    return this.data.users.find((u) => u.role === 'admin') || null;
  }

  public hasAdmin(): boolean {
    return this.data.users.some((u) => u.role === 'admin');
  }

  public restoreDatabaseData(validated: DatabaseSchema): void {
    this.data = validated;
    this.saveDirect(validated, 'restore');
  }

  public recordScanMiss(supermarketId: string, barcode: string, seenAt = new Date().toISOString()): void {
    const cleanSm = supermarketId.trim();
    const cleanBarcode = barcode.trim();
    if (!cleanSm || !cleanBarcode) return;
    try {
      this.sqlite
        .prepare(
          `INSERT INTO scan_misses (supermarket_id, barcode, count, last_seen)
           VALUES (?, ?, 1, ?)
           ON CONFLICT(supermarket_id, barcode) DO UPDATE SET
             count = scan_misses.count + 1,
             last_seen = excluded.last_seen`
        )
        .run(cleanSm, cleanBarcode, seenAt);
    } catch {
      // Non-fatal telemetry write error
    }
  }

  public getScanMisses(supermarketId?: string | null, limit = 100): ScanMissRecord[] {
    const safeLimit = Math.min(500, Math.max(1, Math.floor(limit)));
    try {
      if (supermarketId) {
        const rows = this.sqlite
          .prepare(
            `SELECT supermarket_id, barcode, count, last_seen
             FROM scan_misses
             WHERE supermarket_id = ?
             ORDER BY count DESC, last_seen DESC
             LIMIT ?`
          )
          .all(supermarketId, safeLimit) as Array<{
          supermarket_id: string;
          barcode: string;
          count: number;
          last_seen: string;
        }>;
        return rows.map((r) => ({
          supermarketId: r.supermarket_id,
          barcode: r.barcode,
          count: Number(r.count),
          lastSeen: r.last_seen,
        }));
      }
      const rows = this.sqlite
        .prepare(
          `SELECT supermarket_id, barcode, count, last_seen
           FROM scan_misses
           ORDER BY count DESC, last_seen DESC
           LIMIT ?`
        )
        .all(safeLimit) as Array<{
        supermarket_id: string;
        barcode: string;
        count: number;
        last_seen: string;
      }>;
      return rows.map((r) => ({
        supermarketId: r.supermarket_id,
        barcode: r.barcode,
        count: Number(r.count),
        lastSeen: r.last_seen,
      }));
    } catch {
      return [];
    }
  }

  public recordPriceHistory(entry: Omit<ProductPriceHistoryRecord, 'id' | 'changedAt'> & { changedAt?: string }): ProductPriceHistoryRecord {
    const record: ProductPriceHistoryRecord = {
      id: `ph_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      supermarketId: entry.supermarketId,
      branchId: entry.branchId ?? null,
      productId: entry.productId,
      barcode: entry.barcode,
      productName: entry.productName,
      oldPrice: Number(entry.oldPrice),
      newPrice: Number(entry.newPrice),
      oldStock: entry.oldStock ?? null,
      newStock: entry.newStock ?? null,
      changedBy: entry.changedBy,
      changedByName: entry.changedByName,
      source: entry.source,
      changedAt: entry.changedAt || new Date().toISOString(),
    };
    try {
      this.sqlite
        .prepare(
          `INSERT INTO product_price_history (
             id, supermarket_id, branch_id, product_id, barcode, product_name,
             old_price, new_price, old_stock, new_stock,
             changed_by, changed_by_name, source, changed_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          record.id,
          record.supermarketId,
          record.branchId,
          record.productId,
          record.barcode,
          record.productName,
          record.oldPrice,
          record.newPrice,
          record.oldStock,
          record.newStock,
          record.changedBy,
          record.changedByName,
          record.source,
          record.changedAt
        );
    } catch {
      // Ignore write failures in read-only degraded mode
    }
    return record;
  }

  public getPriceHistory(
    supermarketId?: string | null,
    options?: { productId?: string; barcode?: string; limit?: number }
  ): ProductPriceHistoryRecord[] {
    const safeLimit = Math.min(500, Math.max(1, Math.floor(options?.limit ?? 100)));
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (supermarketId) {
      conditions.push('supermarket_id = ?');
      params.push(supermarketId);
    }
    if (options?.productId) {
      conditions.push('product_id = ?');
      params.push(options.productId);
    }
    if (options?.barcode) {
      conditions.push('barcode = ?');
      params.push(options.barcode);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(safeLimit);

    try {
      const rows = this.sqlite
        .prepare(
          `SELECT id, supermarket_id, branch_id, product_id, barcode, product_name,
                  old_price, new_price, old_stock, new_stock,
                  changed_by, changed_by_name, source, changed_at
           FROM product_price_history
           ${whereClause}
           ORDER BY changed_at DESC
           LIMIT ?`
        )
        .all(...params) as Array<Record<string, any>>;

      return rows.map((r) => ({
        id: String(r.id),
        supermarketId: String(r.supermarket_id),
        branchId: r.branch_id ? String(r.branch_id) : null,
        productId: String(r.product_id),
        barcode: String(r.barcode),
        productName: String(r.product_name),
        oldPrice: Number(r.old_price),
        newPrice: Number(r.new_price),
        oldStock: r.old_stock === null || r.old_stock === undefined ? null : Number(r.old_stock),
        newStock: r.new_stock === null || r.new_stock === undefined ? null : Number(r.new_stock),
        changedBy: String(r.changed_by),
        changedByName: String(r.changed_by_name),
        source: String(r.source),
        changedAt: String(r.changed_at),
      }));
    } catch {
      return [];
    }
  }

  public recordPilotEvent(entry: {
    supermarketId?: string | null;
    branchId?: string | null;
    eventType: PilotEventType;
    durationMs?: number | null;
    createdAt?: string;
  }): void {
    const duration =
      typeof entry.durationMs === 'number' && Number.isFinite(entry.durationMs) && entry.durationMs >= 0
        ? Math.round(entry.durationMs)
        : null;
    try {
      this.sqlite
        .prepare(
          `INSERT INTO pilot_events (supermarket_id, branch_id, event_type, duration_ms, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          entry.supermarketId ?? null,
          entry.branchId ?? null,
          entry.eventType,
          duration,
          entry.createdAt || new Date().toISOString()
        );
    } catch {
      // Non-fatal telemetry write
    }
  }

  public getPilotMetrics(options?: {
    supermarketId?: string | null;
    branchId?: string | null;
    startDate?: string | null;
    endDate?: string | null;
  }): PilotMetricsSummary {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (options?.supermarketId) {
      conditions.push('supermarket_id = ?');
      params.push(options.supermarketId);
    }
    if (options?.branchId) {
      conditions.push('branch_id = ?');
      params.push(options.branchId);
    }
    if (options?.startDate) {
      const startIso = options.startDate.length === 10 ? `${options.startDate}T00:00:00.000Z` : options.startDate;
      conditions.push('created_at >= ?');
      params.push(startIso);
    }
    if (options?.endDate) {
      const endIso = options.endDate.length === 10 ? `${options.endDate}T23:59:59.999Z` : options.endDate;
      conditions.push('created_at <= ?');
      params.push(endIso);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const counts: Record<PilotEventType, number> = {
      scan_attempt: 0,
      scan_success: 0,
      manual_entry: 0,
      scan_miss: 0,
      cart_started: 0,
      cart_completed: 0,
    };
    let avgDurationMs: number | null = null;
    const dailyMap = new Map<
      string,
      {
        date: string;
        scanAttempts: number;
        scanSuccesses: number;
        manualEntries: number;
        scanMisses: number;
        cartsStarted: number;
        cartsCompleted: number;
      }
    >();

    try {
      const aggRows = this.sqlite
        .prepare(
          `SELECT event_type, COUNT(*) AS cnt
           FROM pilot_events
           ${whereClause}
           GROUP BY event_type`
        )
        .all(...params) as Array<{ event_type: string; cnt: number }>;

      for (const row of aggRows) {
        if (row.event_type in counts) {
          counts[row.event_type as PilotEventType] = Number(row.cnt);
        }
      }

      const durConds = [...conditions, "event_type = 'cart_completed'", 'duration_ms IS NOT NULL'];
      const durRow = this.sqlite
        .prepare(
          `SELECT AVG(duration_ms) AS avg_ms
           FROM pilot_events
           WHERE ${durConds.join(' AND ')}`
        )
        .get(...params) as { avg_ms: number | null } | undefined;
      if (durRow && durRow.avg_ms !== null && Number.isFinite(Number(durRow.avg_ms))) {
        avgDurationMs = Math.round(Number(durRow.avg_ms));
      }

      const dayRows = this.sqlite
        .prepare(
          `SELECT substr(created_at, 1, 10) AS day_key, event_type, COUNT(*) AS cnt
           FROM pilot_events
           ${whereClause}
           GROUP BY day_key, event_type
           ORDER BY day_key ASC`
        )
        .all(...params) as Array<{ day_key: string; event_type: string; cnt: number }>;

      for (const row of dayRows) {
        if (!dailyMap.has(row.day_key)) {
          dailyMap.set(row.day_key, {
            date: row.day_key,
            scanAttempts: 0,
            scanSuccesses: 0,
            manualEntries: 0,
            scanMisses: 0,
            cartsStarted: 0,
            cartsCompleted: 0,
          });
        }
        const bucket = dailyMap.get(row.day_key)!;
        const c = Number(row.cnt);
        if (row.event_type === 'scan_attempt') bucket.scanAttempts = c;
        else if (row.event_type === 'scan_success') bucket.scanSuccesses = c;
        else if (row.event_type === 'manual_entry') bucket.manualEntries = c;
        else if (row.event_type === 'scan_miss') bucket.scanMisses = c;
        else if (row.event_type === 'cart_started') bucket.cartsStarted = c;
        else if (row.event_type === 'cart_completed') bucket.cartsCompleted = c;
      }
    } catch {
      // Return empty aggregate safely
    }

    const scanSuccessRatePercent =
      counts.scan_attempt > 0
        ? Math.round((counts.scan_success / counts.scan_attempt) * 1000) / 10
        : 0;

    return {
      supermarketId: options?.supermarketId ?? null,
      branchId: options?.branchId ?? null,
      startDate: options?.startDate ?? null,
      endDate: options?.endDate ?? null,
      scanAttempts: counts.scan_attempt,
      scanSuccesses: counts.scan_success,
      manualEntries: counts.manual_entry,
      scanMisses: counts.scan_miss,
      cartsStarted: counts.cart_started,
      cartsCompleted: counts.cart_completed,
      scanSuccessRatePercent,
      avgTimeToCompleteMs: avgDurationMs,
      avgTimeToCompleteSeconds: avgDurationMs !== null ? Math.round(avgDurationMs / 100) / 10 : null,
      dailyBreakdown: Array.from(dailyMap.values()),
    };
  }

  public listTableNames(): string[] {
    try {
      const rows = this.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all() as Array<{ name: string }>;
      return rows.map((r) => r.name);
    } catch {
      return [];
    }
  }

  public async backupToFile(destinationPath: string): Promise<string> {
    const resolvedDest = path.resolve(destinationPath);
    const destDir = path.dirname(resolvedDest);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    if (fs.existsSync(resolvedDest)) {
      fs.unlinkSync(resolvedDest);
    }
    // Use SQLite online backup API for a consistent snapshot even during WAL writes
    await this.sqlite.backup(resolvedDest);
    return resolvedDest;
  }

  public close(): void {
    try {
      if (this.sqlite && this.sqlite.open) {
        this.sqlite.close();
      }
    } catch {
      // ignore close errors during shutdown
    }
  }
}

export function validateDatabaseBackupPayload(
  raw: unknown
): { valid: true; data: DatabaseSchema } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Backup payload must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const requiredArrays = [
    'users',
    'supermarkets',
    'branches',
    'products',
    'branchProducts',
    'promotions',
    'carts',
    'auditLogs',
    'announcements',
    'supportTickets',
  ];
  for (const key of requiredArrays) {
    if (!Array.isArray(obj[key])) {
      return { valid: false, error: `Invalid or missing array field "${key}" in backup.` };
    }
  }
  if (!obj.passwords || typeof obj.passwords !== 'object' || Array.isArray(obj.passwords)) {
    return { valid: false, error: 'Invalid or missing "passwords" map in backup.' };
  }

  const users = obj.users as User[];
  const admins = users.filter((u) => u && typeof u === 'object' && u.role === 'admin');
  if (admins.length > 1) {
    return { valid: false, error: 'Backup violates the single-admin platform rule (multiple admins found).' };
  }

  const normalized: DatabaseSchema = {
    users,
    passwords: obj.passwords as Record<string, { hash: string; salt: string }>,
    resetCodes:
      obj.resetCodes && typeof obj.resetCodes === 'object' && !Array.isArray(obj.resetCodes)
        ? (obj.resetCodes as Record<string, ResetCodeRecord>)
        : {},
    aiUsageLogs: Array.isArray(obj.aiUsageLogs) ? (obj.aiUsageLogs as AiUsageRecord[]) : [],
    supermarkets: obj.supermarkets as Supermarket[],
    branches: obj.branches as Branch[],
    products: obj.products as Product[],
    branchProducts: obj.branchProducts as BranchProduct[],
    promotions: obj.promotions as Promotion[],
    coupons: Array.isArray(obj.coupons) ? (obj.coupons as Coupon[]) : [],
    carts: obj.carts as Cart[],
    auditLogs: obj.auditLogs as AuditLog[],
    announcements: obj.announcements as Announcement[],
    supportTickets: obj.supportTickets as SupportTicket[],
    shoppingLists: Array.isArray(obj.shoppingLists) ? (obj.shoppingLists as ShoppingList[]) : [],
    loyaltyTransactions: Array.isArray(obj.loyaltyTransactions) ? (obj.loyaltyTransactions as LoyaltyTransaction[]) : [],
    loyaltySettings:
      obj.loyaltySettings && typeof obj.loyaltySettings === 'object' && !Array.isArray(obj.loyaltySettings)
        ? (obj.loyaltySettings as LoyaltySettings)
        : createDefaultLoyaltySettings(),
    loyaltyLedger: Array.isArray(obj.loyaltyLedger) ? (obj.loyaltyLedger as LoyaltyLedgerEntry[]) : [],
    loyaltyBalances:
      obj.loyaltyBalances && typeof obj.loyaltyBalances === 'object' && !Array.isArray(obj.loyaltyBalances)
        ? (obj.loyaltyBalances as Record<string, number>)
        : {},
    rewards:
      Array.isArray(obj.rewards) && obj.rewards.length > 0
        ? (obj.rewards as RewardItem[])
        : createSeedRewards(),
    rewardRedemptions: Array.isArray(obj.rewardRedemptions) ? (obj.rewardRedemptions as RewardRedemptionOrder[]) : [],
    favourites:
      obj.favourites && typeof obj.favourites === 'object' && !Array.isArray(obj.favourites)
        ? (obj.favourites as Record<string, string[]>)
        : {},
    biometricCredentials:
      obj.biometricCredentials && typeof obj.biometricCredentials === 'object' && !Array.isArray(obj.biometricCredentials)
        ? (obj.biometricCredentials as Record<string, WebAuthnCredentialRecord[]>)
        : {},
    voiceUnlockProfiles:
      obj.voiceUnlockProfiles && typeof obj.voiceUnlockProfiles === 'object' && !Array.isArray(obj.voiceUnlockProfiles)
        ? (obj.voiceUnlockProfiles as Record<string, VoiceUnlockProfileRecord>)
        : {},
    scanEvents: Array.isArray(obj.scanEvents) ? (obj.scanEvents as ScanTelemetryEvent[]) : [],
    securityEvents: Array.isArray(obj.securityEvents) ? (obj.securityEvents as SecurityTelemetryEvent[]) : [],
    productIssues: Array.isArray(obj.productIssues) ? (obj.productIssues as ProductIssueRecord[]) : [],
    shopperSelectedBranches:
      obj.shopperSelectedBranches && typeof obj.shopperSelectedBranches === 'object' && !Array.isArray(obj.shopperSelectedBranches)
        ? (obj.shopperSelectedBranches as Record<string, string>)
        : {},
    pushTokens:
      obj.pushTokens && typeof obj.pushTokens === 'object' && !Array.isArray(obj.pushTokens)
        ? (obj.pushTokens as Record<string, PushTokenRecord[]>)
        : {},
  };

  for (const u of users) {
    if ((u?.role === 'admin' || u?.role === 'owner') && normalized.voiceUnlockProfiles[u.id]) {
      delete normalized.voiceUnlockProfiles[u.id];
    }
  }

  return { valid: true, data: normalized };
}

const MAX_TELEMETRY_EVENTS = 20000;

export function recordScanEvent(
  data: DatabaseSchema,
  event: ScanTelemetryEvent
): void {
  if (!Array.isArray(data.scanEvents)) data.scanEvents = [];
  data.scanEvents.push(event);
  if (data.scanEvents.length > MAX_TELEMETRY_EVENTS) {
    data.scanEvents = data.scanEvents.slice(-MAX_TELEMETRY_EVENTS);
  }
}

export function recordSecurityEvent(
  data: DatabaseSchema,
  event: SecurityTelemetryEvent
): void {
  if (!Array.isArray(data.securityEvents)) data.securityEvents = [];
  data.securityEvents.push(event);
  if (data.securityEvents.length > MAX_TELEMETRY_EVENTS) {
    data.securityEvents = data.securityEvents.slice(-MAX_TELEMETRY_EVENTS);
  }
}

export const db = new Database();
