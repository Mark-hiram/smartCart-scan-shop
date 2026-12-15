// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-mobile-api-test-'));
const ADMIN_SETUP_KEY = `MobileAdminKey_${crypto.randomBytes(12).toString('hex')}`;
const ID_ENCRYPTION_KEY = `MobileIdEncKey_${crypto.randomBytes(16).toString('hex')}`;

let serverProcA: ChildProcess | null = null;
let serverProcB: ChildProcess | null = null;

function killProc(proc: ChildProcess | null) {
  if (!proc?.pid) return;
  try {
    process.kill(-proc.pid, 'SIGKILL');
  } catch {
    try {
      proc.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
}

async function waitForServer(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/healthz`);
      if (res.ok) return;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${baseUrl}`);
}

async function api(
  baseUrl: string,
  pathname: string,
  options: Omit<RequestInit, 'headers'> & {
    token?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; data: any; headers: Headers; rawText: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;

  const res = await fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers,
  });
  const rawText = await res.text();
  let data: any = rawText;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    // non-JSON
  }
  return { status: res.status, data, headers: res.headers, rawText };
}

function makeEan13(base12: string): string {
  const digits = base12.split('').map(Number);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += digits[i] * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${base12}${check}`;
}

async function runTests() {
  let exitCode = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`  PASS: ${name}`);
    } catch (err: any) {
      exitCode = 1;
      console.error(`  FAIL: ${name} -> ${err?.message || err}`);
      if (err?.stack) console.error(err.stack);
    }
  };

  const portA = 5100 + crypto.randomInt(0, 100);
  const baseUrlA = `http://127.0.0.1:${portA}`;
  const dbPathA = path.join(TMP_DIR, 'db_a.json');

  const portB = 5250 + crypto.randomInt(0, 100);
  const baseUrlB = `http://127.0.0.1:${portB}`;
  const dbPathB = path.join(TMP_DIR, 'db_b.json');

  console.log(`\n[mobile-api-test] Starting test server A on port ${portA}...`);
  serverProcA = spawn('npx', ['tsx', 'server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(portA),
      DB_PATH: dbPathA,
      ADMIN_SETUP_KEY,
      ID_ENCRYPTION_KEY,
      DEMO_MODE: 'false',
      NODE_ENV: 'test',
      TRUST_PROXY: '1',
      SESSION_HOURS: '12',
      MOBILE_ALLOWED_ORIGINS: '',
      MOBILE_MIN_APP_VERSION: '1.0.0',
      MOBILE_CURRENT_APP_VERSION: '1.0.0',
      MOBILE_MAINTENANCE_MESSAGE: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(baseUrlA);

    // Bootstrap Admin + Approved Supermarket + Branch + Product + Shopper
    const adminEmail = 'mob-admin@smartcart.local';
    const adminPass = `MobAdm_${crypto.randomBytes(6).toString('hex')}!9`;
    const setupRes = await api(baseUrlA, '/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({
        email: adminEmail,
        name: 'Mobile Test Admin',
        setupKey: ADMIN_SETUP_KEY,
      }),
    });
    assert.equal(setupRes.status, 200, `Admin setup failed: ${setupRes.rawText}`);

    const adminFirstLogin = await api(baseUrlA, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ identifier: adminEmail, password: setupRes.data.tempPassword, portal: 'admin' }),
    });
    assert.equal(adminFirstLogin.status, 200, `Admin first login failed: ${adminFirstLogin.rawText}`);
    const adminChg = await api(baseUrlA, '/api/admin/change-first-password', {
      method: 'POST',
      token: adminFirstLogin.data.token,
      body: JSON.stringify({ currentPassword: setupRes.data.tempPassword, newPassword: adminPass }),
    });
    assert.equal(adminChg.status, 200, `Admin password change failed: ${adminChg.rawText}`);

    const adminLogin = await api(baseUrlA, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ identifier: adminEmail, password: adminPass, portal: 'admin' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token as string;
    assert.ok(adminToken.startsWith('tok_'), 'Admin web login must issue tok_ session');

    const ownerEmail = 'mob-owner@savannamart.ke';
    const ownerPass = `OwnMob_${crypto.randomBytes(6).toString('hex')}!9`;
    const applyRes = await api(baseUrlA, '/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.11' },
      body: JSON.stringify({
        chainName: 'Savanna Mart Mobile',
        contactEmail: ownerEmail,
        contactPhone: '+254712345601',
        firstBranchName: 'Westlands Flagship',
        city: 'Nairobi',
        streetAddress: 'Woodvale Grove',
        ownerName: 'Peter Kariuki',
        password: ownerPass,
        latitude: -1.2647,
        longitude: 36.8049,
        locationAccuracyM: 12,
        locationSource: 'device',
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyRes.status, 200, `Supermarket apply failed: ${applyRes.rawText}`);
    const smId = applyRes.data.supermarket.id;

    const approveRes = await api(baseUrlA, `/api/admin/supermarkets/${smId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: JSON.stringify({ status: 'active', overrideReason: 'Mobile API test activation' }),
    });
    assert.equal(approveRes.status, 200, `Supermarket approve failed: ${approveRes.rawText}`);

    const ownerLogin = await api(baseUrlA, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.11' },
      body: JSON.stringify({ identifier: ownerEmail, password: ownerPass, portal: 'management' }),
    });
    assert.equal(ownerLogin.status, 200, `Owner login failed: ${ownerLogin.rawText}`);
    const ownerToken = ownerLogin.data.token as string;
    assert.ok(ownerToken.startsWith('tok_'));

    const branchesRes = await api(baseUrlA, `/api/v1/branches?supermarketId=${smId}`);
    assert.equal(branchesRes.status, 200);
    const branchId = branchesRes.data[0].id as string;

    const staffPass = `StfMob_${crypto.randomBytes(6).toString('hex')}!9`;
    const staffEmail = 'cashier-mob@savannamart.ke';
    await api(baseUrlA, '/api/owner/staff', {
      method: 'POST',
      token: ownerToken,
      body: JSON.stringify({
        name: 'Grace Cashier',
        email: staffEmail,
        phone: '+254712345602',
        password: staffPass,
        branchId,
        preset: 'cashier',
      }),
    });
    const staffLogin = await api(baseUrlA, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.12' },
      body: JSON.stringify({ identifier: staffEmail, password: staffPass, portal: 'staff' }),
    });
    const staffToken = staffLogin.data.token as string;
    assert.ok(staffToken.startsWith('tok_'));

    const bcMilk = makeEan13('616220000101');
    await api(baseUrlA, '/api/owner/products', {
      method: 'POST',
      token: ownerToken,
      body: JSON.stringify({
        barcode: bcMilk,
        barcodeFormat: 'EAN_13',
        name: 'Mobile Fresh Milk 1L',
        category: 'Dairy',
        basePrice: 145,
        aisle: '1',
        shelf: 'B',
      }),
    });

    await check('1. /api/v1/app-config returns expected non-secret configuration', async () => {
      const cfg = await api(baseUrlA, '/api/v1/app-config');
      assert.equal(cfg.status, 200);
      assert.equal(cfg.data.minSupportedAppVersion, '1.0.0');
      assert.equal(cfg.data.currentAppVersion, '1.0.0');
      assert.equal(cfg.data.maintenanceMessage, '');
      assert.deepEqual(cfg.data.supportedLanguages, ['en', 'sw']);
      assert.ok(typeof cfg.data.privacyVersion === 'string' && cfg.data.privacyVersion.length > 0);
      assert.ok(typeof cfg.data.termsVersion === 'string' && cfg.data.termsVersion.length > 0);
      const serialized = cfg.rawText.toLowerCase();
      assert.equal(serialized.includes('secret'), false);
      assert.equal(serialized.includes('key'), false);
      assert.equal(serialized.includes('password'), false);
      assert.equal(serialized.includes(ADMIN_SETUP_KEY.toLowerCase()), false);
      assert.equal(serialized.includes(ID_ENCRYPTION_KEY.toLowerCase()), false);
    });

    const shopperEmail = 'wanjiku-mob@example.com';
    const shopperPass = `ShpMob_${crypto.randomBytes(6).toString('hex')}!9`;
    let mobileToken = '';
    let shopperId = '';

    await check('2. /api/v1/auth/register & login issue mobile bearer tokens for shopper and work across /api/v1 shopper routes', async () => {
      const reg = await api(baseUrlA, '/api/v1/auth/register', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.10' },
        body: JSON.stringify({
          name: 'Wanjiku Mobile',
          email: shopperEmail,
          phone: '+254712345699',
          password: shopperPass,
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(reg.status, 200);
      assert.ok(reg.data.token.startsWith('mob_'), 'v1 register must issue mob_ bearer token');
      shopperId = reg.data.user.id;

      const loginRes = await api(baseUrlA, '/api/v1/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          identifier: shopperEmail,
          password: shopperPass,
          portal: 'shopper',
        }),
      });
      assert.equal(loginRes.status, 200);
      mobileToken = loginRes.data.token;
      assert.ok(mobileToken.startsWith('mob_'), 'v1 shopper login must issue mob_ bearer token');

      const meRes = await api(baseUrlA, '/api/v1/auth/me', { token: mobileToken });
      assert.equal(meRes.status, 200);
      assert.equal(meRes.data.user.email, shopperEmail);

      const selRes = await api(baseUrlA, '/api/v1/shopper/select-branch', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({ branchId }),
      });
      assert.equal(selRes.status, 200);

      const catalogRes = await api(baseUrlA, `/api/v1/shopper/branch-products/${branchId}`, {
        token: mobileToken,
      });
      assert.equal(catalogRes.status, 200);
      assert.ok(catalogRes.data.products.length >= 1);

      const searchRes = await api(baseUrlA, `/api/v1/shopper/search?branchId=${branchId}&q=Milk`, {
        token: mobileToken,
      });
      assert.equal(searchRes.status, 200);
      assert.equal(searchRes.data.products.length, 1);

      const pcRes = await api(baseUrlA, '/api/v1/shopper/price-check', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({ branchId, barcode: bcMilk }),
      });
      assert.equal(pcRes.status, 200);
      assert.equal(pcRes.data.finalPrice, 145);

      const addRes = await api(baseUrlA, '/api/v1/shopper/cart/add', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({ branchId, barcode: bcMilk, quantity: 2 }),
      });
      assert.equal(addRes.status, 200);
      assert.equal(addRes.data.finalTotal, 290);

      // Offline delta append merge must preserve existing online items instead of replacing them
      const syncAppendRes = await api(baseUrlA, '/api/v1/shopper/cart/sync', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({
          branchId,
          cartId: addRes.data.id,
          syncMode: 'append',
          items: [{ barcode: bcMilk, quantity: 1 }],
        }),
      });
      assert.equal(syncAppendRes.status, 200);
      assert.equal(syncAppendRes.data.finalTotal, 435);

      const loyRes = await api(baseUrlA, '/api/v1/shopper/loyalty-points', { token: mobileToken });
      assert.equal(loyRes.status, 200);
      assert.equal(typeof loyRes.data.totalPoints, 'number');

      const exportRes = await api(baseUrlA, '/api/v1/shopper/account/export', { token: mobileToken });
      assert.equal(exportRes.status, 200);
      assert.equal(exportRes.data.profile.email, shopperEmail);
    });

    await check('2b. Offline sync idempotency: replayed batchId ignores duplicate, new batchId adds, remembers last 200', async () => {
      const batchCartRes = await api(baseUrlA, '/api/v1/shopper/cart/new', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({ branchId }),
      });
      assert.equal(batchCartRes.status, 200);
      const batchCartId = batchCartRes.data.id as string;

      // Batch 1 adds quantity 2 of bcMilk (145 * 2 = 290)
      const firstBatch = await api(baseUrlA, '/api/v1/shopper/cart/sync', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({
          branchId,
          cartId: batchCartId,
          syncMode: 'append',
          batchId: 'mob-batch-001',
          items: [{ barcode: bcMilk, quantity: 2 }],
        }),
      });
      assert.equal(firstBatch.status, 200);
      assert.equal(firstBatch.data.items[0].quantity, 2);
      assert.equal(firstBatch.data.finalTotal, 290);
      assert.equal(firstBatch.data.appliedSyncBatchIds, undefined, 'Must not expose appliedSyncBatchIds');

      // Replaying the exact same batchId must NOT change quantities
      const replayBatch = await api(baseUrlA, '/api/v1/shopper/cart/sync', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({
          branchId,
          cartId: batchCartId,
          syncMode: 'append',
          batchId: 'mob-batch-001',
          items: [{ barcode: bcMilk, quantity: 2 }],
        }),
      });
      assert.equal(replayBatch.status, 200);
      assert.equal(replayBatch.data.items[0].quantity, 2, 'Replayed batch must not change quantity');
      assert.equal(replayBatch.data.finalTotal, 290);

      // Sending a new batchId still adds
      const secondBatch = await api(baseUrlA, '/api/v1/shopper/cart/sync', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({
          branchId,
          cartId: batchCartId,
          syncMode: 'append',
          batchId: 'mob-batch-002',
          items: [{ barcode: bcMilk, quantity: 1 }],
        }),
      });
      assert.equal(secondBatch.status, 200);
      assert.equal(secondBatch.data.items[0].quantity, 3, 'New batchId must add quantity');
      assert.equal(secondBatch.data.finalTotal, 435);

      // Fill 200 subsequent batches so mob-batch-002 falls outside the 200 window while win-001 stays inside
      for (let i = 1; i <= 200; i++) {
        const fill = await api(baseUrlA, '/api/v1/shopper/cart/sync', {
          method: 'POST',
          token: mobileToken,
          body: JSON.stringify({
            branchId,
            cartId: batchCartId,
            syncMode: 'append',
            batchId: `win-${String(i).padStart(3, '0')}`,
            items: i === 1 ? [{ barcode: bcMilk, quantity: 1 }] : [],
          }),
        });
        assert.equal(fill.status, 200);
      }

      // Replay win-001 (the 200th most recent batch) -> still remembered and ignored
      const replay200th = await api(baseUrlA, '/api/v1/shopper/cart/sync', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({
          branchId,
          cartId: batchCartId,
          syncMode: 'append',
          batchId: 'win-001',
          items: [{ barcode: bcMilk, quantity: 1 }],
        }),
      });
      assert.equal(replay200th.status, 200);
      assert.equal(replay200th.data.items[0].quantity, 4, '200th newest batchId must still be ignored');

      // Replaying mob-batch-002 (201+ batches ago) is outside the 200-entry history
      const evictedBatch = await api(baseUrlA, '/api/v1/shopper/cart/sync', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({
          branchId,
          cartId: batchCartId,
          syncMode: 'append',
          batchId: 'mob-batch-002',
          items: [{ barcode: bcMilk, quantity: 1 }],
        }),
      });
      assert.equal(evictedBatch.status, 200);
      assert.equal(evictedBatch.data.items[0].quantity, 5, 'Batch older than last 200 was evicted');
    });

    await check('2c. Shopping list update builds items from allow-list only and drops extra fields', async () => {
      const createList = await api(baseUrlA, '/api/v1/shopper/shopping-lists', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({
          title: 'Allow-list Verification',
          branchId,
          sourceType: 'blank',
          items: [{ id: 'li_init', productName: 'Milk', quantity: 1, completed: false }],
        }),
      });
      assert.equal(createList.status, 200);
      const listId = createList.data.id as string;

      const longName = 'Milk '.repeat(40); // > 120 chars
      const longNote = 'Check expiry '.repeat(30); // > 200 chars

      const updateRes = await api(baseUrlA, `/api/v1/shopper/shopping-lists/${listId}`, {
        method: 'PUT',
        token: mobileToken,
        body: JSON.stringify({
          title: 'Updated Allow-list',
          items: [
            {
              id: 'li_clean_1',
              productName: 'Fresha Milk 1L',
              barcode: bcMilk,
              quantity: 2,
              completed: true,
              aisle: 'Aisle 3',
              note: 'Cold section',
              // Extra disallowed fields that must be dropped:
              isAdmin: true,
              priceOverride: 1,
              estimatedPrice: 9999,
              shelf: 'S9',
              category: 'Injected',
              evilField: { nested: 'payload' },
            },
            {
              id: 12345, // invalid type -> server generates string id
              productName: longName,
              barcode: 99999, // invalid type -> omitted
              quantity: 'not-a-number', // invalid type -> defaults to 1
              completed: 'false', // invalid non-boolean -> false (not truthy!)
              aisle: 'A'.repeat(100), // truncated to 48
              note: longNote, // truncated to 200
              extraProp: 'should_not_persist',
            },
          ],
        }),
      });
      assert.equal(updateRes.status, 200);
      assert.equal(updateRes.data.items.length, 2);

      const first = updateRes.data.items[0];
      assert.deepEqual(Object.keys(first).sort(), [
        'aisle',
        'barcode',
        'completed',
        'id',
        'note',
        'productName',
        'quantity',
      ]);
      assert.equal(first.id, 'li_clean_1');
      assert.equal(first.productName, 'Fresha Milk 1L');
      assert.equal(first.barcode, bcMilk);
      assert.equal(first.quantity, 2);
      assert.equal(first.completed, true);
      assert.equal(first.aisle, 'Aisle 3');
      assert.equal(first.note, 'Cold section');
      assert.equal('isAdmin' in first, false);
      assert.equal('priceOverride' in first, false);
      assert.equal('estimatedPrice' in first, false);
      assert.equal('shelf' in first, false);
      assert.equal('category' in first, false);
      assert.equal('evilField' in first, false);

      const second = updateRes.data.items[1];
      assert.equal(typeof second.id, 'string');
      assert.ok(second.id.startsWith('li_'));
      assert.ok(second.productName.length <= 120);
      assert.equal('barcode' in second, false);
      assert.equal(second.quantity, 1);
      assert.equal(second.completed, false);
      assert.equal(second.aisle.length, 48);
      assert.equal(second.note.length, 200);
      assert.equal('extraProp' in second, false);
    });

    await check('3. Admin, owner, and staff portals stay web-only and refuse mobile tokens & /api/v1 non-shopper paths', async () => {
      for (const portal of ['admin', 'management', 'staff'] as const) {
        const identifier = portal === 'admin' ? adminEmail : portal === 'management' ? ownerEmail : staffEmail;
        const password = portal === 'admin' ? adminPass : portal === 'management' ? ownerPass : staffPass;
        const v1Deny = await api(baseUrlA, '/api/v1/auth/login', {
          method: 'POST',
          headers: { 'x-forwarded-for': '203.0.113.55' },
          body: JSON.stringify({ identifier, password, portal }),
        });
        assert.equal(v1Deny.status, 403, `/api/v1/auth/login must refuse ${portal}`);

        const webMobDeny = await api(baseUrlA, '/api/auth/login', {
          method: 'POST',
          headers: { 'x-forwarded-for': '203.0.113.56' },
          body: JSON.stringify({ identifier, password, portal, clientType: 'mobile' }),
        });
        assert.equal(webMobDeny.status, 403, `clientType=mobile must be refused on ${portal}`);
      }

      // Mobile bearer token rejected on admin, owner, cashier, reports, and audit logs
      for (const forbiddenPath of [
        '/api/admin/metrics',
        '/api/owner/overview',
        '/api/cashier/lookup/SC-1234',
        '/api/reports',
        '/api/audit-logs',
      ]) {
        const res = await api(baseUrlA, forbiddenPath, { token: mobileToken });
        assert.equal(res.status, 403, `Mobile token must get 403 on ${forbiddenPath}`);
      }

      // /api/v1 does not expose admin, owner, or cashier routes
      for (const hiddenV1Path of [
        '/api/v1/admin/metrics',
        '/api/v1/owner/overview',
        '/api/v1/cashier/lookup/SC-1234',
      ]) {
        const res = await api(baseUrlA, hiddenV1Path, { token: adminToken });
        assert.equal(res.status, 404, `Non-shopper route ${hiddenV1Path} must return 404`);
      }

      // Existing web tokens still work on admin, owner, staff portals
      assert.equal((await api(baseUrlA, '/api/admin/metrics', { token: adminToken })).status, 200);
      assert.equal((await api(baseUrlA, '/api/owner/overview', { token: ownerToken })).status, 200);
      assert.equal((await api(baseUrlA, `/api/cashier/lookup/SC-0000`, { token: staffToken })).status, 404);
    });

    await check('4. Revoked tokens & sessionVersion bump immediately invalidate shopper bearer tokens across all endpoints', async () => {
      // Logout revokes token 1
      const tokenBefore = mobileToken;
      const logoutRes = await api(baseUrlA, '/api/v1/auth/logout', {
        method: 'POST',
        token: tokenBefore,
      });
      assert.equal(logoutRes.status, 200);
      assert.equal((await api(baseUrlA, '/api/v1/auth/me', { token: tokenBefore })).status, 401);
      assert.equal((await api(baseUrlA, '/api/v1/shopper/cart', { token: tokenBefore })).status, 401);

      // Sign in fresh mobile session, then admin resets shopper password -> sessionVersion bumps -> token rejected
      const freshLogin = await api(baseUrlA, '/api/v1/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.12' },
        body: JSON.stringify({ identifier: shopperEmail, password: shopperPass, portal: 'shopper' }),
      });
      assert.equal(freshLogin.status, 200);
      const tokenV1 = freshLogin.data.token as string;

      const resetPass = `ShpNew_${crypto.randomBytes(6).toString('hex')}!9`;
      const adminReset = await api(baseUrlA, `/api/admin/users/${shopperId}/reset-password`, {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({ newPassword: resetPass }),
      });
      assert.equal(adminReset.status, 200);

      assert.equal((await api(baseUrlA, '/api/v1/auth/me', { token: tokenV1 })).status, 401);
      assert.equal((await api(baseUrlA, '/api/v1/shopper/cart', { token: tokenV1 })).status, 401);
      assert.equal((await api(baseUrlA, '/api/v1/shopper/loyalty-points', { token: tokenV1 })).status, 401);

      // Log back in with reset password so subsequent tests have an active session
      const relogin = await api(baseUrlA, '/api/v1/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.13' },
        body: JSON.stringify({ identifier: shopperEmail, password: resetPass, portal: 'shopper' }),
      });
      assert.equal(relogin.status, 200);
      mobileToken = relogin.data.token;
    });

    await check('5. Per-device push tokens register, list safely, revoke, enforce shopper-only & rate limit', async () => {
      const regAndroid = await api(baseUrlA, '/api/v1/shopper/push-tokens', {
        method: 'POST',
        token: mobileToken,
        body: JSON.stringify({
          token: 'fcm_android_token_sample_1234567890',
          deviceId: 'pixel7-dev-01',
          platform: 'android',
        }),
      });
      assert.equal(regAndroid.status, 201);

      const listRes = await api(baseUrlA, '/api/v1/shopper/push-tokens', { token: mobileToken });
      assert.equal(listRes.status, 200);
      assert.equal(listRes.data.devices.length, 1);
      assert.equal(listRes.data.devices[0].deviceId, 'pixel7-dev-01');
      assert.equal(listRes.rawText.includes('fcm_android_token_sample'), false, 'Never return raw push token in listing');

      // Staff/owner blocked from push token endpoints
      assert.equal(
        (
          await api(baseUrlA, '/api/shopper/push-tokens', {
            method: 'POST',
            token: ownerToken,
            body: JSON.stringify({ token: 'fcm_owner_token_1234567890', deviceId: 'dev-owner', platform: 'android' }),
          })
        ).status,
        403
      );

      const delRes = await api(baseUrlA, '/api/v1/shopper/push-tokens/pixel7-dev-01', {
        method: 'DELETE',
        token: mobileToken,
      });
      assert.equal(delRes.status, 200);
      assert.equal(delRes.data.revokedCount, 1);

      // Rate limit check (15/hour) -> 16th call triggers 429
      const rateShopper = await api(baseUrlA, '/api/v1/auth/register', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.90' },
        body: JSON.stringify({
          name: 'Push Rater',
          email: 'push-rater@example.com',
          phone: '+254712345691',
          password: shopperPass,
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      const rateTok = rateShopper.data.token;
      for (let i = 0; i < 15; i++) {
        const ok = await api(baseUrlA, '/api/v1/shopper/push-tokens', {
          method: 'POST',
          token: rateTok,
          body: JSON.stringify({
            token: `fcm_rate_token_sample_${i}_1234567890`,
            deviceId: `dev-${i}`,
            platform: 'android',
          }),
        });
        assert.equal(ok.status, 201);
      }
      const rateBlocked = await api(baseUrlA, '/api/v1/shopper/push-tokens', {
        method: 'POST',
        token: rateTok,
        body: JSON.stringify({
          token: 'fcm_rate_token_blocked_1234567890',
          deviceId: 'dev-16',
          platform: 'android',
        }),
      });
      assert.equal(rateBlocked.status, 429);
    });

    await check('6. CORS allows native (no Origin) & same-origin, refuses unknown origins when MOBILE_ALLOWED_ORIGINS is empty', async () => {
      // Native mobile client (no Origin header)
      const nativeRes = await api(baseUrlA, '/api/v1/app-config');
      assert.equal(nativeRes.status, 200);
      assert.equal(nativeRes.headers.get('access-control-allow-origin'), null);

      // Same-origin browser request allowed
      const sameOrigin = await api(baseUrlA, '/api/v1/app-config', {
        headers: { Origin: baseUrlA },
      });
      assert.equal(sameOrigin.status, 200);
      assert.equal(sameOrigin.headers.get('access-control-allow-origin'), baseUrlA);

      // Unknown origin refused (403) on GET & OPTIONS preflight
      const unknownGet = await api(baseUrlA, '/api/v1/app-config', {
        headers: { Origin: 'https://evil-attacker.example.com' },
      });
      assert.equal(unknownGet.status, 403);
      assert.equal(unknownGet.headers.get('access-control-allow-origin'), null);

      const unknownOpts = await api(baseUrlA, '/api/v1/shopper/cart', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil-attacker.example.com' },
      });
      assert.equal(unknownOpts.status, 403);
      assert.equal(unknownOpts.headers.get('access-control-allow-origin'), null);
    });

    await check('6b. Shopper-only DELETE /api/v1/shopper/account deletes account with password confirmation & revokes tokens', async () => {
      const delEmail = 'delete-me-mob@example.com';
      const delPass = `DelMob_${crypto.randomBytes(6).toString('hex')}!9`;
      const regDel = await api(baseUrlA, '/api/v1/auth/register', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.91' },
        body: JSON.stringify({
          name: 'Delete Tester',
          email: delEmail,
          phone: '+254712345692',
          password: delPass,
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(regDel.status, 200);
      const delTok = regDel.data.token as string;

      // Owner cannot call shopper account delete
      const ownerDeny = await api(baseUrlA, '/api/shopper/account', {
        method: 'DELETE',
        token: ownerToken,
        headers: { 'x-forwarded-for': '198.51.100.92' },
        body: JSON.stringify({ password: ownerPass }),
      });
      assert.equal(ownerDeny.status, 403);

      // Wrong password rejected
      const badPwd = await api(baseUrlA, '/api/v1/shopper/account', {
        method: 'DELETE',
        token: delTok,
        headers: { 'x-forwarded-for': '198.51.100.93' },
        body: JSON.stringify({ password: 'WrongPassword!123' }),
      });
      assert.equal(badPwd.status, 401);

      // Valid password deletes account and invalidates token
      const delOk = await api(baseUrlA, '/api/v1/shopper/account', {
        method: 'DELETE',
        token: delTok,
        headers: { 'x-forwarded-for': '198.51.100.93' },
        body: JSON.stringify({ password: delPass }),
      });
      assert.equal(delOk.status, 200);
      assert.equal((await api(baseUrlA, '/api/v1/auth/me', { token: delTok })).status, 401);
    });

    // Server B tests: short expiry (SESSION_HOURS=0.0001 -> ~360ms) + explicit MOBILE_ALLOWED_ORIGINS
    console.log(`\n[mobile-api-test] Starting test server B on port ${portB} (short session + CORS allow-list)...`);
    serverProcB = spawn('npx', ['tsx', 'server.ts'], {
      cwd: process.cwd(),
      detached: true,
      env: {
        ...process.env,
        PORT: String(portB),
        DB_PATH: dbPathB,
        ADMIN_SETUP_KEY,
        ID_ENCRYPTION_KEY,
        DEMO_MODE: 'false',
        NODE_ENV: 'test',
        TRUST_PROXY: '1',
        SESSION_HOURS: '0.0001',
        MOBILE_ALLOWED_ORIGINS: 'https://trusted-mobile.smartcart.ke',
        MOBILE_MAINTENANCE_MESSAGE: 'none',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForServer(baseUrlB);

    await check('7. Expired mobile bearer tokens fail with 401 across shopper endpoints', async () => {
      const reg = await api(baseUrlB, '/api/v1/auth/register', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.30' },
        body: JSON.stringify({
          name: 'Expiry Tester',
          email: 'expiry-mob@example.com',
          phone: '+254712345680',
          password: shopperPass,
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(reg.status, 200);
      const shortToken = reg.data.token as string;
      assert.ok(shortToken.startsWith('mob_'));

      // Wait ~550ms (> 360ms expiry)
      await new Promise((r) => setTimeout(r, 550));

      assert.equal((await api(baseUrlB, '/api/v1/auth/me', { token: shortToken })).status, 401);
      assert.equal((await api(baseUrlB, '/api/v1/shopper/cart', { token: shortToken })).status, 401);
      assert.equal((await api(baseUrlB, '/api/v1/shopper/loyalty-points', { token: shortToken })).status, 401);
    });

    await check('8. Configured MOBILE_ALLOWED_ORIGINS allows listed origin while refusing unlisted origins', async () => {
      const allowed = await api(baseUrlB, '/api/v1/app-config', {
        headers: { Origin: 'https://trusted-mobile.smartcart.ke' },
      });
      assert.equal(allowed.status, 200);
      assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://trusted-mobile.smartcart.ke');

      const refused = await api(baseUrlB, '/api/v1/app-config', {
        headers: { Origin: 'https://unlisted.example.org' },
      });
      assert.equal(refused.status, 403);
      assert.equal(refused.headers.get('access-control-allow-origin'), null);

      const noneMsgCfg = await api(baseUrlB, '/api/v1/app-config');
      assert.equal(noneMsgCfg.status, 200);
      assert.equal(noneMsgCfg.data.maintenanceMessage, '');
    });

    console.log('\n[mobile-api-test] Finished.');
  } finally {
    killProc(serverProcA);
    killProc(serverProcB);
    try {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  process.exit(exitCode);
}

runTests().catch((err) => {
  console.error(err);
  killProc(serverProcA);
  killProc(serverProcB);
  process.exit(1);
});
