import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Express } from 'express';
import type { Database as DatabaseClass } from '../src/server/db';
import { REDACT_PATHS } from '../src/server/logger';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-ops-growth-'));

process.env.SMARTCART_NO_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
process.env.TRUST_PROXY = '1';
process.env.DATA_DIR = TMP_DIR;
delete process.env.DB_PATH;

const makePwd = (prefix: string) => `${prefix}_${crypto.randomBytes(6).toString('hex')}!9`;

interface TestCtx {
  app: Express;
  db: DatabaseClass;
  runRetentionCleanup: typeof import('../server').runRetentionCleanup;
  adminToken: string;
  ownerAToken: string;
  ownerBToken: string;
  staffAToken: string;
  shopperAToken: string;
  shopperAId: string;
  smAId: string;
  smBId: string;
  branchAId: string;
  branchBId: string;
  productAId: string;
  productBId: string;
  sharedBarcode: string;
  missBarcodeHigh: string;
  missBarcodeLow: string;
}

const ctx = {} as TestCtx;

beforeAll(async () => {
  const serverMod = await import('../server');
  const dbMod = await import('../src/server/db');
  ctx.app = serverMod.app;
  ctx.db = dbMod.db;
  ctx.runRetentionCleanup = serverMod.runRetentionCleanup;

  const data = ctx.db.getRaw();
  const nowIso = new Date().toISOString();

  ctx.smAId = 'sm_ops_a';
  ctx.smBId = 'sm_ops_b';
  ctx.branchAId = 'br_ops_a_1';
  ctx.branchBId = 'br_ops_b_1';
  ctx.sharedBarcode = '6161100110014'; // valid EAN-13 (check digit 4)
  ctx.missBarcodeHigh = '6161100999990';
  ctx.missBarcodeLow = '6161100888885';

  // Ensure valid EAN-13 check digits for our test barcodes
  const makeEan13 = (base12: string) => {
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number(base12[i]) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    return `${base12}${check}`;
  };
  ctx.sharedBarcode = makeEan13('616999888777');
  ctx.missBarcodeHigh = makeEan13('616110099991');
  ctx.missBarcodeLow = makeEan13('616110088881');

  data.supermarkets.push(
    {
      id: ctx.smAId,
      name: 'Kilimani Fresh Mart',
      code: 'KILI',
      currency: 'KES',
      contactEmail: 'ops@kili.example.com',
      contactPhone: '+254700100001',
      status: 'active',
      createdAt: nowIso,
    },
    {
      id: ctx.smBId,
      name: 'Mombasa Coastal Grocers',
      code: 'COAST',
      currency: 'KES',
      contactEmail: 'ops@coast.example.com',
      contactPhone: '+254700100002',
      status: 'active',
      createdAt: nowIso,
    }
  );

  data.branches.push(
    {
      id: ctx.branchAId,
      supermarketId: ctx.smAId,
      name: 'Kilimani Main',
      code: 'KILI-01',
      address: 'Argwings Kodhek Rd',
      city: 'Nairobi',
      latitude: -1.2921,
      longitude: 36.8219,
      phone: '+254700100011',
      isActive: true,
    },
    {
      id: ctx.branchBId,
      supermarketId: ctx.smBId,
      name: 'Nyali Branch',
      code: 'COAST-01',
      address: 'Links Rd',
      city: 'Mombasa',
      latitude: -4.0435,
      longitude: 39.6682,
      phone: '+254700100022',
      isActive: true,
    }
  );

  ctx.productAId = 'prod_ops_a_1';
  ctx.productBId = 'prod_ops_b_1';
  data.products.push(
    {
      id: ctx.productAId,
      supermarketId: ctx.smAId,
      barcode: ctx.sharedBarcode,
      barcodeFormat: 'EAN_13',
      name: 'Brookside Fresh Milk 1L',
      category: 'Dairy',
      basePrice: 120,
      aisle: 'Aisle 2',
      shelf: 'Shelf B',
      aisleShelf: 'Aisle 2, Shelf B',
      lowStockThreshold: 10,
      unit: '1L',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: ctx.productBId,
      supermarketId: ctx.smBId,
      barcode: ctx.sharedBarcode,
      barcodeFormat: 'EAN_13',
      name: 'Brookside Fresh Milk 1L',
      category: 'Dairy',
      basePrice: 135,
      aisle: 'Aisle 4',
      shelf: 'Shelf A',
      aisleShelf: 'Aisle 4, Shelf A',
      lowStockThreshold: 10,
      unit: '1L',
      createdAt: nowIso,
      updatedAt: nowIso,
    }
  );

  data.branchProducts.push(
    {
      id: `bp_${ctx.branchAId}_${ctx.productAId}`,
      branchId: ctx.branchAId,
      productId: ctx.productAId,
      priceOverride: 115,
      stock: 40,
      lowStockThresholdOverride: null,
      aisleOverride: null,
      shelfOverride: null,
    },
    {
      id: `bp_${ctx.branchBId}_${ctx.productBId}`,
      branchId: ctx.branchBId,
      productId: ctx.productBId,
      priceOverride: null,
      stock: 25,
      lowStockThresholdOverride: null,
      aisleOverride: null,
      shelfOverride: null,
    }
  );

  const adminPwd = makePwd('Admin');
  const ownerAPwd = makePwd('OwnerA');
  const ownerBPwd = makePwd('OwnerB');
  const staffAPwd = makePwd('StaffA');
  const shopperAPwd = makePwd('ShopperA');

  const seedUser = (u: any, pwd: string) => {
    data.users.push(u);
    data.passwords[u.id] = dbMod.hashPassword(pwd);
  };

  seedUser(
    {
      id: 'usr_ops_admin',
      name: 'Platform Admin',
      email: 'ops-admin@smartcart.test',
      phone: '+254700999000',
      role: 'admin',
      status: 'active',
      failedAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      isPermanentAdmin: true,
      createdAt: nowIso,
    },
    adminPwd
  );
  seedUser(
    {
      id: 'usr_ops_owner_a',
      name: 'Owner A',
      email: 'owner-a@kili.test',
      phone: '+254700999001',
      role: 'owner',
      supermarketId: ctx.smAId,
      branchId: ctx.branchAId,
      status: 'active',
      failedAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      createdAt: nowIso,
    },
    ownerAPwd
  );
  seedUser(
    {
      id: 'usr_ops_owner_b',
      name: 'Owner B',
      email: 'owner-b@coast.test',
      phone: '+254700999002',
      role: 'owner',
      supermarketId: ctx.smBId,
      branchId: ctx.branchBId,
      status: 'active',
      failedAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      createdAt: nowIso,
    },
    ownerBPwd
  );
  seedUser(
    {
      id: 'usr_ops_staff_a',
      name: 'Cashier A',
      email: 'staff-a@kili.test',
      phone: '+254700999003',
      role: 'staff',
      supermarketId: ctx.smAId,
      branchId: ctx.branchAId,
      status: 'active',
      permissions: {
        verifyCarts: true,
        manageProducts: true,
        managePromos: false,
        viewReports: true,
        manageBranches: false,
        manageStaff: false,
      },
      failedAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      createdAt: nowIso,
    },
    staffAPwd
  );
  ctx.shopperAId = 'usr_ops_shopper_a';
  seedUser(
    {
      id: ctx.shopperAId,
      name: 'Amina Shopper',
      email: 'amina@shopper.test',
      phone: '+254700999004',
      role: 'shopper',
      status: 'active',
      failedAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      createdAt: nowIso,
    },
    shopperAPwd
  );
  ctx.db.save();

  const login = async (email: string, password: string, portal: string) => {
    const res = await request(ctx.app)
      .post('/api/auth/login')
      .send({ identifier: email, password, portal });
    expect(res.status, `login failed for ${email}: ${JSON.stringify(res.body)}`).toBe(200);
    return res.body.token as string;
  };

  ctx.adminToken = await login('ops-admin@smartcart.test', adminPwd, 'admin');
  ctx.ownerAToken = await login('owner-a@kili.test', ownerAPwd, 'management');
  ctx.ownerBToken = await login('owner-b@coast.test', ownerBPwd, 'management');
  ctx.staffAToken = await login('staff-a@kili.test', staffAPwd, 'staff');
  ctx.shopperAToken = await login('amina@shopper.test', shopperAPwd, 'shopper');
});

afterAll(() => {
  try {
    ctx.db.close();
  } catch {
    // ignore
  }
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

describe('SQLite Table Migrations', () => {
  it('creates scan_misses, product_price_history, and pilot_events tables', () => {
    const tables = ctx.db.listTableNames();
    expect(tables).toContain('scan_misses');
    expect(tables).toContain('product_price_history');
    expect(tables).toContain('pilot_events');
  });
});

describe('Phase 1: Catalogue Version, Unknown Barcodes & Scan Misses Tenant Isolation', () => {
  it('returns catalogVersion, catalogUpdatedAt, and ETag on branch products', async () => {
    const res = await request(ctx.app).get(`/api/shopper/branch-products/${ctx.branchAId}`);
    expect(res.status).toBe(200);
    expect(typeof res.body.catalogVersion).toBe('string');
    expect(res.body.catalogVersion.startsWith(`${ctx.branchAId}:`)).toBe(true);
    expect(typeof res.body.catalogUpdatedAt).toBe('string');
    expect(res.headers.etag).toBeTruthy();
  });

  it('logs unknown barcodes to scan_misses sorted by count and enforces store isolation', async () => {
    // Trigger 2 misses for missBarcodeHigh and 1 miss for missBarcodeLow at Store A
    for (let i = 0; i < 2; i++) {
      const r = await request(ctx.app)
        .post('/api/shopper/scan-lookup')
        .send({ branchId: ctx.branchAId, barcode: ctx.missBarcodeHigh, inputMethod: 'camera' });
      expect(r.status).toBe(404);
      expect(r.body.error).toMatch(/not found in this store/i);
    }
    const lowRes = await request(ctx.app)
      .post('/api/shopper/scan-lookup')
      .send({ branchId: ctx.branchAId, barcode: ctx.missBarcodeLow, inputMethod: 'manual' });
    expect(lowRes.status).toBe(404);

    // Store A owner sees both misses sorted descending by count
    const ownerARes = await request(ctx.app)
      .get('/api/owner/scan-misses')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(ownerARes.status).toBe(200);
    expect(ownerARes.body.misses.length).toBeGreaterThanOrEqual(2);
    expect(ownerARes.body.misses[0].barcode).toBe(ctx.missBarcodeHigh);
    expect(ownerARes.body.misses[0].count).toBe(2);
    expect(ownerARes.body.misses[1].barcode).toBe(ctx.missBarcodeLow);
    expect(ownerARes.body.misses[1].count).toBe(1);

    // Store B owner cannot read Store A scan misses (403 on explicit cross-store query, empty for own store)
    const crossRes = await request(ctx.app)
      .get(`/api/owner/scan-misses?supermarketId=${ctx.smAId}`)
      .set('Authorization', `Bearer ${ctx.ownerBToken}`);
    expect(crossRes.status).toBe(403);

    const ownerBRes = await request(ctx.app)
      .get('/api/owner/scan-misses')
      .set('Authorization', `Bearer ${ctx.ownerBToken}`);
    expect(ownerBRes.status).toBe(200);
    expect(ownerBRes.body.misses.length).toBe(0);

    // CSV export of scan_misses works for Store A owner
    const csvRes = await request(ctx.app)
      .get('/api/reports/csv?reportType=scan_misses')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('barcode,miss_count');
    expect(csvRes.text).toContain(ctx.missBarcodeHigh);
  });
});

describe('Phase 2: Price History, Locked Cart Prices, and Transactional CSV Import', () => {
  it('records price & stock history while preserving locked prices on existing carts and enforces tenant isolation', async () => {
    // 1. Shopper scans item at current branch price (115 KES)
    const addRes = await request(ctx.app)
      .post('/api/shopper/cart/add')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({ branchId: ctx.branchAId, barcode: ctx.sharedBarcode, quantity: 2, inputMethod: 'camera' });
    expect(addRes.status).toBe(200);
    const cartId = addRes.body.id as string;
    expect(addRes.body.items[0].lockedPrice).toBe(115);

    // 2. Owner A changes branch price to 140 KES and stock to 60
    const overrideRes = await request(ctx.app)
      .post('/api/owner/branch-product-override')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`)
      .send({ branchId: ctx.branchAId, productId: ctx.productAId, priceOverride: 140, stock: 60 });
    expect(overrideRes.status).toBe(200);

    // 3. Past cart keeps original lockedPrice (115 KES)
    const summaryRes = await request(ctx.app)
      .get(`/api/shopper/cart/summary?cartId=${cartId}`)
      .set('Authorization', `Bearer ${ctx.shopperAToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.cart.items[0].lockedPrice).toBe(115);

    // 4. Price history table contains the 115 -> 140 change for Store A
    const histRes = await request(ctx.app)
      .get(`/api/owner/price-history?barcode=${ctx.sharedBarcode}`)
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.history.length).toBeGreaterThanOrEqual(1);
    expect(histRes.body.history[0].oldPrice).toBe(115);
    expect(histRes.body.history[0].newPrice).toBe(140);
    expect(histRes.body.history[0].oldStock).toBe(40);
    expect(histRes.body.history[0].newStock).toBe(60);

    // 5. Tenant isolation: Store B owner blocked from reading Store A price history
    const crossHist = await request(ctx.app)
      .get(`/api/owner/price-history?supermarketId=${ctx.smAId}`)
      .set('Authorization', `Bearer ${ctx.ownerBToken}`);
    expect(crossHist.status).toBe(403);

    const ownBHist = await request(ctx.app)
      .get('/api/owner/price-history')
      .set('Authorization', `Bearer ${ctx.ownerBToken}`);
    expect(ownBHist.status).toBe(200);
    expect(ownBHist.body.history.every((h: any) => h.supermarketId === ctx.smBId)).toBe(true);
  });

  it('rejects oversized CSV files and imports valid CSV atomically while logging price history', async () => {
    const hugeCsv = 'barcode,name,base_price\n' + 'a'.repeat(600 * 1024);
    const bigRes = await request(ctx.app)
      .post('/api/owner/products/csv-import')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`)
      .send({ csvText: hugeCsv, branchId: ctx.branchAId });
    expect(bigRes.status).toBe(400);

    const validCsv = [
      'barcode,name,category,base_price,branch_price,stock,aisle,shelf',
      `${ctx.sharedBarcode},Brookside Fresh Milk 1L,Dairy,130,125,80,Aisle 2,Shelf B`,
    ].join('\n');
    const importRes = await request(ctx.app)
      .post('/api/owner/products/csv-import')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`)
      .send({ csvText: validCsv, branchId: ctx.branchAId });
    expect(importRes.status).toBe(200);
    expect(importRes.body.updatedCount).toBe(1);

    const histAfterCsv = await request(ctx.app)
      .get(`/api/owner/price-history?barcode=${ctx.sharedBarcode}`)
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(histAfterCsv.status).toBe(200);
    expect(histAfterCsv.body.history.some((h: any) => h.source === 'csv_import')).toBe(true);
  });
});

describe('Phase 3: Helmet CSP, Zod Validation, Pino Redaction & SQLite Backup/Restore', () => {
  it('sets Helmet security headers including Content-Security-Policy and X-Content-Type-Options', async () => {
    const res = await request(ctx.app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("media-src 'self' blob:");
    expect(res.headers['content-security-policy']).toContain('frame-ancestors');
    expect(res.headers['content-security-policy']).toContain('https://aistudio.google.com');
    expect(res.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('returns consistent Zod 400 validation error shape without stack traces', async () => {
    const res = await request(ctx.app)
      .post('/api/shopper/cart/add')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({ branchId: ctx.branchAId, barcode: ctx.sharedBarcode, quantity: -5 });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(res.body.stack).toBeUndefined();
  });

  it('redacts sensitive credential paths in Pino logger configuration', () => {
    expect(REDACT_PATHS).toContain('password');
    expect(REDACT_PATHS).toContain('totpSecret');
    expect(REDACT_PATHS).toContain('req.headers.authorization');
    expect(REDACT_PATHS).toContain('req.headers.cookie');
  });

  it('runs consistent SQLite backup and restore scripts cleanly', async () => {
    const { runSqliteBackup } = await import('../scripts/backup-sqlite');
    const { runSqliteRestore } = await import('../scripts/restore-sqlite');
    const liveDbPath = ctx.db.getFilePath();
    const backupsDir = path.join(TMP_DIR, 'cli-backups');
    const backupResult = await runSqliteBackup({ sqlitePath: liveDbPath, backupsDir, keep: 3 });
    expect(fs.existsSync(backupResult.backupFile)).toBe(true);
    expect(backupResult.keptCount).toBeGreaterThanOrEqual(1);
    expect(fs.statSync(backupResult.backupFile).size).toBeGreaterThan(0);

    const restoreTarget = path.join(TMP_DIR, 'restored-target.sqlite');
    const restoreResult = await runSqliteRestore({
      backupFile: backupResult.backupFile,
      targetSqlitePath: restoreTarget,
    });
    expect(fs.existsSync(restoreResult.restoredTo)).toBe(true);
  });
});

describe('Phase 4: Data Retention Cleanup & Legal/Runbook Docs', () => {
  it('prunes old abandoned carts, anonymizes old completed receipts, and purges expired reset codes', () => {
    const data = ctx.db.getRaw();
    const oldAbandonedDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();
    const oldCompletedDate = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString();

    data.carts.push(
      {
        id: 'cart_old_abandoned',
        shortCode: 'SC-OLD1',
        shopperId: ctx.shopperAId,
        shopperName: 'Amina Shopper',
        shopperPhone: '+254700999004',
        supermarketId: ctx.smAId,
        branchId: ctx.branchAId,
        status: 'active',
        items: [],
        subtotal: 0,
        totalDiscount: 0,
        finalTotal: 0,
        createdAt: oldAbandonedDate,
        updatedAt: oldAbandonedDate,
      },
      {
        id: 'cart_old_completed',
        shortCode: 'SC-OLD2',
        shopperId: ctx.shopperAId,
        shopperName: 'Amina Shopper',
        shopperPhone: '+254700999004',
        supermarketId: ctx.smAId,
        branchId: ctx.branchAId,
        status: 'completed',
        items: [],
        subtotal: 500,
        totalDiscount: 0,
        finalTotal: 500,
        createdAt: oldCompletedDate,
        updatedAt: oldCompletedDate,
      }
    );
    data.resetCodes['expired_key'] = {
      codeHash: 'deadbeef',
      expiresAt: Date.now() - 60_000,
      attempts: 0,
      used: false,
      userId: ctx.shopperAId,
    } as any;
    ctx.db.save();

    const summary = ctx.runRetentionCleanup({ cartRetentionDays: 90, receiptRetentionDays: 365 });
    expect(summary.prunedAbandonedCarts).toBeGreaterThanOrEqual(1);
    expect(summary.anonymizedOldReceipts).toBeGreaterThanOrEqual(1);
    expect(summary.purgedResetCodes).toBeGreaterThanOrEqual(1);

    const after = ctx.db.getRaw();
    expect(after.carts.find((c) => c.id === 'cart_old_abandoned')).toBeUndefined();
    const anonymized = after.carts.find((c) => c.id === 'cart_old_completed');
    expect(anonymized).toBeDefined();
    expect(anonymized?.shopperId).toBe('anonymized_retention');
    expect(anonymized?.shopperPhone).toBe('');
    expect(anonymized?.finalTotal).toBe(500);
  });

  it('includes PRIVACY.md, TERMS.md, and docs/RUNBOOK.md with required notices', () => {
    const privacyText = fs.readFileSync(path.resolve(process.cwd(), 'PRIVACY.md'), 'utf-8');
    const termsText = fs.readFileSync(path.resolve(process.cwd(), 'TERMS.md'), 'utf-8');
    const runbookText = fs.readFileSync(path.resolve(process.cwd(), 'docs/RUNBOOK.md'), 'utf-8');
    expect(privacyText).toMatch(/draft/i);
    expect(privacyText).toMatch(/legal/i);
    expect(termsText).toMatch(/draft/i);
    expect(runbookText).toContain('product_price_history');
    expect(runbookText).toContain('npm run db:restore');
  });
});

describe('Phase 5: Privacy-Respecting Pilot Instrumentation & Tenant Isolation', () => {
  it('tracks scan & checkout funnel counters, filters by date, and enforces tenant isolation', async () => {
    // Complete a cart at Store A to trigger cart_completed with durationMs
    const addRes = await request(ctx.app)
      .post('/api/shopper/cart/add')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({ branchId: ctx.branchAId, barcode: ctx.sharedBarcode, quantity: 1, inputMethod: 'manual' });
    expect(addRes.status).toBe(200);
    const cart = addRes.body;

    // Verify and complete cart as Store A staff
    const verifyRes = await request(ctx.app)
      .post('/api/cashier/verify')
      .set('Authorization', `Bearer ${ctx.staffAToken}`)
      .send({ cartId: cart.id, verifiedItemIds: cart.items.map((i: any) => i.id) });
    expect(verifyRes.status).toBe(200);

    const completeRes = await request(ctx.app)
      .post('/api/cashier/complete')
      .set('Authorization', `Bearer ${ctx.staffAToken}`)
      .send({ cartId: cart.id });
    expect(completeRes.status).toBe(200);

    const today = new Date().toISOString().slice(0, 10);
    const ownerMetricsRes = await request(ctx.app)
      .get(`/api/owner/pilot-metrics?startDate=${today}&endDate=${today}`)
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(ownerMetricsRes.status).toBe(200);
    expect(ownerMetricsRes.body.metrics.scanSuccesses).toBeGreaterThanOrEqual(1);
    expect(ownerMetricsRes.body.metrics.manualEntries).toBeGreaterThanOrEqual(1);
    expect(ownerMetricsRes.body.metrics.cartsStarted).toBeGreaterThanOrEqual(1);
    expect(ownerMetricsRes.body.metrics.cartsCompleted).toBeGreaterThanOrEqual(1);
    expect(typeof ownerMetricsRes.body.metrics.avgTimeToCompleteMs).toBe('number');

    // Cross-store blocked (403)
    const crossMetricsRes = await request(ctx.app)
      .get(`/api/owner/pilot-metrics?supermarketId=${ctx.smAId}`)
      .set('Authorization', `Bearer ${ctx.ownerBToken}`);
    expect(crossMetricsRes.status).toBe(403);

    // Admin sees platform-wide metrics
    const adminMetricsRes = await request(ctx.app)
      .get('/api/admin/pilot-metrics')
      .set('Authorization', `Bearer ${ctx.adminToken}`);
    expect(adminMetricsRes.status).toBe(200);
    expect(adminMetricsRes.body.metrics.cartsCompleted).toBeGreaterThanOrEqual(1);
  });
});

describe('Phase 6: Shopping Lists Pricing, Cross-Supermarket Compare, Onboarding & Per-Store Loyalty', () => {
  it('enriches shopping list items with store availability and branch price when branchId is provided', async () => {
    const createRes = await request(ctx.app)
      .post('/api/shopper/shopping-lists')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({
        title: 'Weekly Groceries',
        branchId: ctx.branchAId,
        items: [
          { productName: 'Brookside Fresh Milk 1L', barcode: ctx.sharedBarcode, quantity: 2 },
          { productName: 'Rare Dragonfruit', quantity: 1 },
        ],
      });
    expect(createRes.status).toBe(200);

    const listRes = await request(ctx.app)
      .get(`/api/shopper/shopping-lists?branchId=${ctx.branchAId}`)
      .set('Authorization', `Bearer ${ctx.shopperAToken}`);
    expect(listRes.status).toBe(200);
    const list = listRes.body.find((l: any) => l.title === 'Weekly Groceries');
    expect(list).toBeDefined();
    const milkItem = list.items.find((it: any) => it.barcode === ctx.sharedBarcode);
    const rareItem = list.items.find((it: any) => it.productName === 'Rare Dragonfruit');
    expect(milkItem.inStore).toBe(true);
    expect(milkItem.currentPriceKes).toBe(125);
    expect(rareItem.inStore).toBe(false);
    expect(rareItem.currentPriceKes).toBeNull();
  });

  it('compares active supermarket prices for a barcode with lastUpdatedAt and no stock/cost leaks', async () => {
    const res = await request(ctx.app).get(
      `/api/shopper/compare-supermarkets?barcode=${encodeURIComponent(ctx.sharedBarcode)}`
    );
    expect(res.status).toBe(200);
    expect(res.body.supermarketCount).toBe(2);
    expect(res.body.offers[0].supermarketName).toBe('Kilimani Fresh Mart');
    expect(res.body.offers[0].priceKes).toBe(125);
    expect(res.body.offers[1].supermarketName).toBe('Mombasa Coastal Grocers');
    expect(res.body.offers[1].priceKes).toBe(135);
    expect(typeof res.body.offers[0].lastUpdatedAt).toBe('string');
    expect(res.body.offers[0].stock).toBeUndefined();
  });

  it('onboards a supermarket, first branch, and first owner in one atomic flow with forced password change', async () => {
    const onboardEmail = `new-owner-${Date.now()}@savannah.test`;
    const res = await request(ctx.app)
      .post('/api/admin/onboard-supermarket')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send({
        supermarketName: 'Savannah Supermart',
        code: 'SAVN',
        contactEmail: 'hello@savannah.test',
        contactPhone: '+254711222333',
        branchName: 'Karen Hub',
        branchAddress: 'Karen Rd, Nairobi',
        city: 'Nairobi',
        ownerName: 'Grace Wanjiku',
        ownerEmail: onboardEmail,
        ownerPhone: '+254711222334',
      });
    expect(res.status).toBe(201);
    expect(res.body.supermarket.name).toBe('Savannah Supermart');
    expect(res.body.branch.name).toBe('Karen Hub');
    expect(res.body.owner.mustChangePassword).toBe(true);
    expect(typeof res.body.oneTimeCredentials.temporaryPassword).toBe('string');
    expect(res.body.oneTimeCredentials.inviteUrl).toContain('/store/login');

    // Logging in with temporary password requires password change before accessing owner endpoints
    const loginRes = await request(ctx.app).post('/api/auth/login').send({
      identifier: onboardEmail,
      password: res.body.oneTimeCredentials.temporaryPassword,
      portal: 'management',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.mustChangePassword).toBe(true);

    const blockedRes = await request(ctx.app)
      .get('/api/owner/scan-misses')
      .set('Authorization', `Bearer ${loginRes.body.token}`);
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.mustChangePassword).toBe(true);
  });

  it('tracks loyalty balances per customer per store and enforces strict store visibility isolation', async () => {
    const shopperBalRes = await request(ctx.app)
      .get('/api/shopper/loyalty/store-balances')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`);
    expect(shopperBalRes.status).toBe(200);
    expect(Array.isArray(shopperBalRes.body.stores)).toBe(true);
    const storeABal = shopperBalRes.body.stores.find((s: any) => s.supermarketId === ctx.smAId);
    expect(storeABal).toBeDefined();
    expect(storeABal.balance).toBeGreaterThan(0);

    // Owner A sees shopper's balance at Store A
    const ownerALoyalty = await request(ctx.app)
      .get('/api/owner/loyalty/customers')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(ownerALoyalty.status).toBe(200);
    expect(ownerALoyalty.body.customers.some((c: any) => c.userId === ctx.shopperAId)).toBe(true);

    // Owner B cannot view Store A's loyalty balances (403 on cross-store query, empty on own store)
    const crossLoyalty = await request(ctx.app)
      .get(`/api/owner/loyalty/customers?supermarketId=${ctx.smAId}`)
      .set('Authorization', `Bearer ${ctx.ownerBToken}`);
    expect(crossLoyalty.status).toBe(403);

    const ownerBLoyalty = await request(ctx.app)
      .get('/api/owner/loyalty/customers')
      .set('Authorization', `Bearer ${ctx.ownerBToken}`);
    expect(ownerBLoyalty.status).toBe(200);
    expect(ownerBLoyalty.body.customers.length).toBe(0);
  });
});
