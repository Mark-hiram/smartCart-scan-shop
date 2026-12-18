import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Express } from 'express';
import type { Database as DatabaseClass } from '../src/server/db';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-vitest-'));

// Configure isolated test environment BEFORE dynamically importing server.ts
process.env.SMARTCART_NO_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
process.env.TRUST_PROXY = '1';
process.env.DATA_DIR = TMP_DIR;
delete process.env.DB_PATH;

const makePwd = (prefix: string) => `${prefix}_${crypto.randomBytes(6).toString('hex')}!9`;

interface TestContext {
  app: Express;
  db: DatabaseClass;
  ownerAToken: string;
  ownerBToken: string;
  staffAToken: string;
  staffBToken: string;
  shopperAToken: string;
  shopperBToken: string;
  shopperAId: string;
  shopperBId: string;
  shopperAEmail: string;
  shopperAPwd: string;
  smAId: string;
  smBId: string;
  branchAId: string;
  branchBId: string;
  productAId: string;
  productBId: string;
  barcodeA: string;
  barcodeB: string;
  staffBId: string;
  cartBId: string;
  cartBShortCode: string;
  listBId: string;
}

const ctx = {} as TestContext;

beforeAll(async () => {
  const serverMod = await import('../server');
  const dbMod = await import('../src/server/db');
  ctx.app = serverMod.app;
  ctx.db = dbMod.db;

  const data = ctx.db.getRaw();
  const nowIso = new Date().toISOString();

  ctx.smAId = 'sm_tenant_a';
  ctx.smBId = 'sm_tenant_b';
  ctx.branchAId = 'br_tenant_a_1';
  ctx.branchBId = 'br_tenant_b_1';

  data.supermarkets.push(
    {
      id: ctx.smAId,
      name: 'Alpha Fresh Market',
      code: 'ALPHA',
      contactEmail: 'contact@alpha.example.com',
      contactPhone: '+254700000001',
      currency: 'KES',
      logo: '',
      status: 'active',
      createdAt: nowIso,
    },
    {
      id: ctx.smBId,
      name: 'Beta Value Mart',
      code: 'BETA',
      contactEmail: 'contact@beta.example.com',
      contactPhone: '+254700000002',
      currency: 'KES',
      logo: '',
      status: 'active',
      createdAt: nowIso,
    }
  );

  data.branches.push(
    {
      id: ctx.branchAId,
      supermarketId: ctx.smAId,
      name: 'Alpha Westlands',
      code: 'ALP-WST',
      address: 'Westlands Rd',
      city: 'Nairobi',
      latitude: -1.2647,
      longitude: 36.8019,
      phone: '+254700000011',
      isActive: true,
    },
    {
      id: ctx.branchBId,
      supermarketId: ctx.smBId,
      name: 'Beta Kilimani',
      code: 'BET-KLM',
      address: 'Argwings Kodhek Rd',
      city: 'Nairobi',
      latitude: -1.2896,
      longitude: 36.7879,
      phone: '+254700000022',
      isActive: true,
    }
  );

  ctx.barcodeA = '6161100110011';
  ctx.barcodeB = '6162200220022';
  ctx.productAId = 'prod_a_milk';
  ctx.productBId = 'prod_b_sugar';

  data.products.push(
    {
      id: ctx.productAId,
      supermarketId: ctx.smAId,
      barcode: ctx.barcodeA,
      barcodeFormat: 'EAN_13',
      name: 'Alpha Fresh Milk 500ml',
      category: 'Dairy',
      unit: '500ml',
      basePrice: 80,
      aisle: 'Aisle 1',
      shelf: 'Shelf A',
      aisleShelf: 'Aisle 1, Shelf A',
      lowStockThreshold: 5,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: ctx.productBId,
      supermarketId: ctx.smBId,
      barcode: ctx.barcodeB,
      barcodeFormat: 'EAN_13',
      name: 'Beta Sugar 2kg',
      category: 'Pantry',
      unit: '2kg',
      basePrice: 320,
      aisle: 'Aisle 3',
      shelf: 'Shelf B',
      aisleShelf: 'Aisle 3, Shelf B',
      lowStockThreshold: 5,
      createdAt: nowIso,
      updatedAt: nowIso,
    }
  );

  data.branchProducts.push(
    {
      id: 'bp_a_1',
      branchId: ctx.branchAId,
      productId: ctx.productAId,
      priceOverride: 85,
      stock: 40,
      lowStockThresholdOverride: null,
    },
    {
      id: 'bp_b_1',
      branchId: ctx.branchBId,
      productId: ctx.productBId,
      priceOverride: 340,
      stock: 25,
      lowStockThresholdOverride: null,
    }
  );

  const seedUser = (params: {
    id: string;
    name: string;
    email: string;
    phone: string;
    role: 'owner' | 'staff' | 'shopper';
    supermarketId?: string;
    branchId?: string;
    password: string;
  }) => {
    data.users.push({
      id: params.id,
      name: params.name,
      email: params.email,
      phone: params.phone,
      role: params.role,
      supermarketId: params.supermarketId,
      branchId: params.branchId,
      permissions:
        params.role === 'staff'
          ? {
              viewStock: true,
              editStock: false,
              viewPrices: true,
              editPrices: false,
              managePromotions: false,
              verifyCarts: true,
              viewReports: true,
            }
          : undefined,
      status: 'active',
      sessionVersion: 1,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: nowIso,
    });
    data.passwords[params.id] = dbMod.hashPassword(params.password);
  };

  const ownerAPwd = makePwd('OwnerA');
  const ownerBPwd = makePwd('OwnerB');
  const staffAPwd = makePwd('StaffA');
  const staffBPwd = makePwd('StaffB');
  const shopperAPwd = makePwd('ShopperA');
  const shopperBPwd = makePwd('ShopperB');

  ctx.staffBId = 'usr_staff_b';
  ctx.shopperAId = 'usr_shopper_a';
  ctx.shopperBId = 'usr_shopper_b';
  ctx.shopperAEmail = 'shopper.a@example.com';
  ctx.shopperAPwd = shopperAPwd;

  seedUser({
    id: 'usr_owner_a',
    name: 'Owner Alpha',
    email: 'owner.a@example.com',
    phone: '+254700100101',
    role: 'owner',
    supermarketId: ctx.smAId,
    password: ownerAPwd,
  });
  seedUser({
    id: 'usr_owner_b',
    name: 'Owner Beta',
    email: 'owner.b@example.com',
    phone: '+254700100102',
    role: 'owner',
    supermarketId: ctx.smBId,
    password: ownerBPwd,
  });
  seedUser({
    id: 'usr_staff_a',
    name: 'Cashier Alpha',
    email: 'staff.a@example.com',
    phone: '+254700100103',
    role: 'staff',
    supermarketId: ctx.smAId,
    branchId: ctx.branchAId,
    password: staffAPwd,
  });
  seedUser({
    id: ctx.staffBId,
    name: 'Cashier Beta',
    email: 'staff.b@example.com',
    phone: '+254700100104',
    role: 'staff',
    supermarketId: ctx.smBId,
    branchId: ctx.branchBId,
    password: staffBPwd,
  });
  seedUser({
    id: ctx.shopperAId,
    name: 'Shopper Alice',
    email: ctx.shopperAEmail,
    phone: '+254700100105',
    role: 'shopper',
    password: shopperAPwd,
  });
  seedUser({
    id: ctx.shopperBId,
    name: 'Shopper Brian',
    email: 'shopper.b@example.com',
    phone: '+254700100106',
    role: 'shopper',
    password: shopperBPwd,
  });

  ctx.db.save();

  const login = async (identifier: string, password: string, portal: string, ip: string) => {
    const res = await request(ctx.app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ identifier, password, portal });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };

  ctx.ownerAToken = await login('owner.a@example.com', ownerAPwd, 'management', '198.51.100.11');
  ctx.ownerBToken = await login('owner.b@example.com', ownerBPwd, 'management', '198.51.100.12');
  ctx.staffAToken = await login('staff.a@example.com', staffAPwd, 'staff', '198.51.100.13');
  ctx.staffBToken = await login('staff.b@example.com', staffBPwd, 'staff', '198.51.100.14');
  ctx.shopperAToken = await login(ctx.shopperAEmail, shopperAPwd, 'shopper', '198.51.100.15');
  ctx.shopperBToken = await login('shopper.b@example.com', shopperBPwd, 'shopper', '198.51.100.16');

  // Create a cart at Store B owned by Shopper B
  const cartBRes = await request(ctx.app)
    .post('/api/shopper/cart/add')
    .set('Authorization', `Bearer ${ctx.shopperBToken}`)
    .send({ branchId: ctx.branchBId, barcode: ctx.barcodeB, quantity: 2 });
  expect(cartBRes.status).toBe(200);
  ctx.cartBId = cartBRes.body.id;
  ctx.cartBShortCode = cartBRes.body.shortCode;

  // Create a shopping list owned by Shopper B
  const listBRes = await request(ctx.app)
    .post('/api/shopper/shopping-lists')
    .set('Authorization', `Bearer ${ctx.shopperBToken}`)
    .send({
      name: 'Brian Private List',
      items: [{ productName: 'Sugar', quantity: 1 }],
    });
  expect(listBRes.status).toBe(200);
  ctx.listBId = listBRes.body.id;
});

afterAll(() => {
  ctx.db?.close();
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

describe('Tenant Isolation (Store A vs Store B & Customer A vs Customer B)', () => {
  it('blocks Store A owner from reading or modifying Store B products, branches, staff, carts, and reports', async () => {
    const overview = await request(ctx.app)
      .get('/api/owner/overview')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(overview.status).toBe(200);
    expect(overview.body.supermarket.id).toBe(ctx.smAId);
    expect(overview.body.productsCount).toBe(1);
    expect(overview.body.branches.some((b: any) => b.supermarketId === ctx.smBId)).toBe(false);
    expect(overview.body.staff.some((s: any) => s.supermarketId === ctx.smBId)).toBe(false);

    const overviewB = await request(ctx.app)
      .get(`/api/owner/overview?supermarketId=${ctx.smBId}`)
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(overviewB.status).toBe(403);

    const overrideProdB = await request(ctx.app)
      .post('/api/owner/branch-product-override')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`)
      .send({ branchId: ctx.branchBId, productId: ctx.productBId, priceOverride: 1, stock: 999 });
    expect(overrideProdB.status).toBe(403);

    const modifyStaffB = await request(ctx.app)
      .put(`/api/owner/staff/${ctx.staffBId}`)
      .set('Authorization', `Bearer ${ctx.ownerAToken}`)
      .send({ status: 'suspended' });
    expect(modifyStaffB.status).toBe(403);

    const reportsB = await request(ctx.app)
      .get(`/api/reports?supermarketId=${ctx.smBId}`)
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(reportsB.status).toBe(403);

    const reportsBranchB = await request(ctx.app)
      .get(`/api/reports?branchId=${ctx.branchBId}`)
      .set('Authorization', `Bearer ${ctx.ownerAToken}`);
    expect(reportsBranchB.status).toBe(403);

    const verifyCartB = await request(ctx.app)
      .post('/api/cashier/verify')
      .set('Authorization', `Bearer ${ctx.ownerAToken}`)
      .send({ cartId: ctx.cartBId });
    expect(verifyCartB.status).toBe(403);
  });

  it('blocks Store A staff from reading or verifying Store B carts and Store B reports', async () => {
    const lookupCartB = await request(ctx.app)
      .get(`/api/cashier/lookup/${ctx.cartBShortCode}`)
      .set('Authorization', `Bearer ${ctx.staffAToken}`);
    expect(lookupCartB.status).toBe(403);

    const verifyCartB = await request(ctx.app)
      .post('/api/cashier/verify')
      .set('Authorization', `Bearer ${ctx.staffAToken}`)
      .send({ cartId: ctx.cartBId });
    expect(verifyCartB.status).toBe(403);

    const staffReportsOtherSm = await request(ctx.app)
      .get(`/api/reports?supermarketId=${ctx.smBId}`)
      .set('Authorization', `Bearer ${ctx.staffAToken}`);
    expect(staffReportsOtherSm.status).toBe(403);

    const staffReportsOtherBranch = await request(ctx.app)
      .get(`/api/reports?branchId=${ctx.branchBId}`)
      .set('Authorization', `Bearer ${ctx.staffAToken}`);
    expect(staffReportsOtherBranch.status).toBe(403);
  });

  it('blocks Shopper A from reading or modifying Shopper B carts and shopping lists', async () => {
    const readCartB = await request(ctx.app)
      .get(`/api/shopper/cart?cartId=${ctx.cartBId}`)
      .set('Authorization', `Bearer ${ctx.shopperAToken}`);
    expect(readCartB.status).toBe(403);

    const addToCartB = await request(ctx.app)
      .post('/api/shopper/cart/add')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({ branchId: ctx.branchBId, barcode: ctx.barcodeB, quantity: 1, cartId: ctx.cartBId });
    expect(addToCartB.status).toBe(403);

    const updateListB = await request(ctx.app)
      .put(`/api/shopper/shopping-lists/${ctx.listBId}`)
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({ name: 'Hijacked List', items: [] });
    expect([403, 404]).toContain(updateListB.status);

    const deleteListB = await request(ctx.app)
      .delete(`/api/shopper/shopping-lists/${ctx.listBId}`)
      .set('Authorization', `Bearer ${ctx.shopperAToken}`);
    expect([403, 404]).toContain(deleteListB.status);
  });
});

describe('Server-Side Pricing & Quantity Validation', () => {
  it('ignores client-sent prices, discounts, and totals on cart add and uses branch override price', async () => {
    const addRes = await request(ctx.app)
      .post('/api/shopper/cart/add')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({
        branchId: ctx.branchAId,
        barcode: ctx.barcodeA,
        quantity: 2,
        price: 1,
        lockedPrice: 1,
        discount: 9999,
        finalTotal: 0,
      });

    expect(addRes.status).toBe(200);
    // Branch A override for Alpha Milk is KES 85 (base 80) * 2 = 170
    expect(addRes.body.items[0].lockedPrice).toBe(85);
    expect(addRes.body.subtotal).toBe(170);
    expect(addRes.body.finalTotal).toBe(170);
  });

  it('rejects negative or non-integer quantities on cart add', async () => {
    const negRes = await request(ctx.app)
      .post('/api/shopper/cart/add')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({ branchId: ctx.branchAId, barcode: ctx.barcodeA, quantity: -5 });
    expect(negRes.status).toBe(400);

    const floatRes = await request(ctx.app)
      .post('/api/shopper/cart/add')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .send({ branchId: ctx.branchAId, barcode: ctx.barcodeA, quantity: 1.5 });
    expect(floatRes.status).toBe(400);
  });

  it('never crosses supermarket boundaries on /api/shopper/cart/re-add', async () => {
    // Shopper B tries to re-add their Store B cart (containing Beta Sugar) into Store A branch
    const reAddRes = await request(ctx.app)
      .post('/api/shopper/cart/re-add')
      .set('Authorization', `Bearer ${ctx.shopperBToken}`)
      .send({ pastCartId: ctx.cartBId, targetBranchId: ctx.branchAId });

    expect(reAddRes.status).toBe(200);
    // Beta Sugar does not exist in Store A's catalogue, so it must NOT be added from Store B's catalogue
    expect(reAddRes.body.cart.items.length).toBe(0);
    expect(reAddRes.body.cart.finalTotal).toBe(0);
  });
});

describe('Composite Rate Limiting (IP + Normalized Identifier)', () => {
  it('uses stricter per-IP+account limit on admin portal with generic 429 response', async () => {
    const sharedIp = '203.0.113.55';
    for (let i = 0; i < 5; i++) {
      const res = await request(ctx.app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', sharedIp)
        .send({ identifier: 'admin-target@example.com', password: 'WrongPassword1!', portal: 'admin' });
      expect([401, 429]).toContain(res.status);
    }

    const sixth = await request(ctx.app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', sharedIp)
      .send({ identifier: 'admin-target@example.com', password: 'WrongPassword1!', portal: 'admin' });
    expect(sixth.status).toBe(429);
    expect(String(sixth.body.error || '').toLowerCase()).not.toContain('not found');
  });

  it('keeps shopper login looser across distinct shoppers sharing store Wi-Fi IP', async () => {
    const storeWifiIp = '203.0.113.88';
    // Shopper 1 fails 6 times on store Wi-Fi
    for (let i = 0; i < 6; i++) {
      await request(ctx.app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', storeWifiIp)
        .send({ identifier: 'wifi-shopper-1@example.com', password: 'WrongPassword1!', portal: 'shopper' });
    }

    // Shopper A on the SAME store Wi-Fi IP can still sign in cleanly
    const shopperASignIn = await request(ctx.app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', storeWifiIp)
      .send({ identifier: ctx.shopperAEmail, password: ctx.shopperAPwd, portal: 'shopper' });
    expect(shopperASignIn.status).toBe(200);
    expect(shopperASignIn.body.token).toBeTruthy();
  });
});

describe('Token Revocation (sessionVersion) & CSRF Verification', () => {
  it('increments sessionVersion on logout and invalidates all active tokens for that user', async () => {
    const ip = '203.0.113.91';
    const session1 = await request(ctx.app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ identifier: ctx.shopperAEmail, password: ctx.shopperAPwd, portal: 'shopper' });
    const session2 = await request(ctx.app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ identifier: ctx.shopperAEmail, password: ctx.shopperAPwd, portal: 'shopper' });

    const token1 = session1.body.token as string;
    const token2 = session2.body.token as string;
    expect(token1).toBeTruthy();
    expect(token2).toBeTruthy();

    const logoutRes = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token1}`)
      .send({});
    expect(logoutRes.status).toBe(200);

    // Both token1 and token2 must now be rejected because sessionVersion incremented
    const me1 = await request(ctx.app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token1}`);
    const me2 = await request(ctx.app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token2}`);
    expect(me1.status).toBe(401);
    expect(me2.status).toBe(401);

    // Refresh ctx.shopperAToken for any subsequent assertions
    const relogin = await request(ctx.app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ identifier: ctx.shopperAEmail, password: ctx.shopperAPwd, portal: 'shopper' });
    ctx.shopperAToken = relogin.body.token;
  });

  it('blocks cross-site Origin and Referer on state-changing routes while allowing same-origin', async () => {
    const badOrigin = await request(ctx.app)
      .post('/api/shopper/shopping-lists')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .set('Origin', 'https://evil-phishing.example')
      .send({ name: 'Bad Origin List', items: [] });
    expect(badOrigin.status).toBe(403);

    const badReferer = await request(ctx.app)
      .post('/api/shopper/shopping-lists')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .set('Referer', 'https://evil-phishing.example/attack')
      .send({ name: 'Bad Referer List', items: [] });
    expect(badReferer.status).toBe(403);

    const sameOrigin = await request(ctx.app)
      .post('/api/shopper/shopping-lists')
      .set('Authorization', `Bearer ${ctx.shopperAToken}`)
      .set('Host', '127.0.0.1:3000')
      .set('Referer', 'http://127.0.0.1:3000/shopper')
      .send({ name: 'Same Origin List', items: [] });
    expect(sameOrigin.status).toBe(200);
  });
});

describe('SQLite Storage, Atomic Checkout Transactions & One-Time JSON Migration', () => {
  it('commits cashier verify + complete atomically and persists across SQLite reopen', async () => {
    const verifyRes = await request(ctx.app)
      .post('/api/cashier/verify')
      .set('Authorization', `Bearer ${ctx.staffBToken}`)
      .send({ cartId: ctx.cartBId });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.cart.status).toBe('verified');

    const completeRes = await request(ctx.app)
      .post('/api/cashier/complete')
      .set('Authorization', `Bearer ${ctx.staffBToken}`)
      .send({ cartId: ctx.cartBId });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.cart.status).toBe('completed');

    // Reopen the SQLite file with a brand-new Database instance to prove on-disk persistence
    const { Database } = await import('../src/server/db');
    const reopened = new Database({ sqliteFile: ctx.db.getFilePath(), legacyJsonCandidates: [] });
    try {
      const persistedCart = reopened.getRaw().carts.find((c) => c.id === ctx.cartBId);
      const persistedStock = reopened
        .getRaw()
        .branchProducts.find((bp) => bp.branchId === ctx.branchBId && bp.productId === ctx.productBId)?.stock;
      expect(persistedCart?.status).toBe('completed');
      expect(persistedStock).toBe(23); // started at 25, bought 2
    } finally {
      reopened.close();
    }
  });

  it('rolls back db.transaction() completely when an error is thrown mid-transaction', () => {
    const beforeCount = ctx.db.getRaw().announcements.length;
    expect(() =>
      ctx.db.transaction((txData) => {
        txData.announcements.push({
          id: 'anc_should_rollback',
          title: 'Temp',
          message: 'Must not persist',
          targetSupermarketId: null,
          priority: 'normal',
          authorName: 'test',
          createdAt: new Date().toISOString(),
        });
        throw new Error('Simulated mid-checkout failure');
      })
    ).toThrow('Simulated mid-checkout failure');

    expect(ctx.db.getRaw().announcements.length).toBe(beforeCount);
    expect(ctx.db.getRaw().announcements.some((a) => a.id === 'anc_should_rollback')).toBe(false);
  });

  it('migrates a legacy smartcart.json file once into SQLite without overwriting on repeat runs', async () => {
    const { createInitialDatabase, migrateJsonFileToSqlite, Database } = await import('../src/server/db');
    const migDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-mig-'));
    try {
      const legacyJson = path.join(migDir, 'smartcart.json');
      const sqlitePath = path.join(migDir, 'smartcart.sqlite');
      const seed = createInitialDatabase();
      seed.supermarkets.push({
        id: 'sm_migrated_1',
        name: 'Migrated Grocers',
        code: 'MIGR',
        contactEmail: 'migrated@example.com',
        contactPhone: '+254700000099',
        currency: 'KES',
        logo: '',
        status: 'active',
        createdAt: new Date().toISOString(),
      });
      fs.writeFileSync(legacyJson, JSON.stringify(seed, null, 2), 'utf-8');

      const first = migrateJsonFileToSqlite(legacyJson, sqlitePath);
      expect(first.migrated).toBe(true);
      expect(fs.existsSync(sqlitePath)).toBe(true);
      expect(fs.existsSync(`${legacyJson}.migrated.bak`)).toBe(true);

      const loaded = new Database({ sqliteFile: sqlitePath, legacyJsonCandidates: [] });
      try {
        expect(loaded.getRaw().supermarkets.some((s) => s.id === 'sm_migrated_1')).toBe(true);
      } finally {
        loaded.close();
      }

      // Writing a new file at legacyJson must NOT overwrite already-initialized SQLite
      fs.writeFileSync(legacyJson, JSON.stringify(createInitialDatabase()), 'utf-8');
      const second = migrateJsonFileToSqlite(legacyJson, sqlitePath);
      expect(second.migrated).toBe(false);
    } finally {
      fs.rmSync(migDir, { recursive: true, force: true });
    }
  });
});
