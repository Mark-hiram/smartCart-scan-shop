import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { calculateEAN13CheckDigit } from '../src/utils/barcode';
import { translations } from '../src/utils/i18n';
import {
  enqueueBarcodeScan,
  getOfflineQueue,
  getPendingQueueCount,
  isIndexedDBAvailable,
  isNetworkOfflineError,
  isRetryableHttpStatus,
  syncOfflineQueue,
} from '../src/utils/offlineQueue';

function installMockIndexedDB(): () => void {
  type StoreDef = { keyPath: string; rows: Map<string, any>; indexes: Map<string, string | string[]> };
  const databases = new Map<string, { version: number; stores: Map<string, StoreDef> }>();

  const prevIdb = (globalThis as any).indexedDB;
  const prevKeyRange = (globalThis as any).IDBKeyRange;

  const MockKeyRange = {
    only(value: unknown) {
      return { __only: value };
    },
  };

  function resolveKeyPath(obj: any, keyPath: string | string[]): string {
    if (Array.isArray(keyPath)) {
      return JSON.stringify(keyPath.map((k) => obj?.[k]));
    }
    return String(obj?.[keyPath] ?? '');
  }

  function makeRequest<T>(executor: () => T, onDone?: () => void) {
    const req: any = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      } finally {
        onDone?.();
      }
    });
    return req;
  }

  function makeDatabase(dbRecord: { version: number; stores: Map<string, StoreDef> }) {
    return {
      get objectStoreNames() {
        const names = Array.from(dbRecord.stores.keys());
        return {
          contains: (name: string) => names.includes(name),
        };
      },
      createObjectStore(name: string, opts: { keyPath: string }) {
        const storeDef: StoreDef = { keyPath: opts.keyPath, rows: new Map(), indexes: new Map() };
        dbRecord.stores.set(name, storeDef);
        return wrapStore(storeDef, () => {});
      },
      transaction(storeName: string) {
        const tx: any = {
          oncomplete: null,
          onerror: null,
          objectStore(name = storeName) {
            const def = dbRecord.stores.get(name);
            if (!def) throw new Error(`Missing object store ${name}`);
            return wrapStore(def, scheduleComplete);
          },
        };
        let pendingOps = 0;
        let scheduled = false;
        function scheduleComplete() {
          pendingOps += 1;
          queueMicrotask(() => {
            pendingOps -= 1;
            if (pendingOps === 0 && !scheduled) {
              scheduled = true;
              queueMicrotask(() => tx.oncomplete?.({ target: tx }));
            }
          });
        }
        return tx;
      },
      close() {},
      onversionchange: null,
    };
  }

  function wrapStore(def: StoreDef, notifyOp: () => void) {
    return {
      get indexNames() {
        const names = Array.from(def.indexes.keys());
        return { contains: (name: string) => names.includes(name) };
      },
      createIndex(name: string, keyPath: string | string[]) {
        def.indexes.set(name, keyPath);
      },
      index(name: string) {
        const idxPath = def.indexes.get(name);
        if (!idxPath) throw new Error(`Missing index ${name}`);
        return {
          getAll(range?: { __only?: unknown }) {
            return makeRequest(() => {
              const all = Array.from(def.rows.values()).map((r) => structuredClone(r));
              if (!range || !('__only' in range)) return all;
              const target = Array.isArray(idxPath)
                ? JSON.stringify(range.__only)
                : String(range.__only);
              return all.filter((row) => resolveKeyPath(row, idxPath) === target);
            }, notifyOp);
          },
        };
      },
      put(val: any) {
        return makeRequest(() => {
          const key = resolveKeyPath(val, def.keyPath);
          def.rows.set(key, structuredClone(val));
          return key;
        }, notifyOp);
      },
      get(key: string) {
        return makeRequest(() => {
          const hit = def.rows.get(String(key));
          return hit ? structuredClone(hit) : undefined;
        }, notifyOp);
      },
      delete(key: string) {
        return makeRequest(() => {
          def.rows.delete(String(key));
          return undefined;
        }, notifyOp);
      },
      getAll() {
        return makeRequest(
          () => Array.from(def.rows.values()).map((r) => structuredClone(r)),
          notifyOp
        );
      },
    };
  }

  const mockIdb = {
    open(name: string, version = 1) {
      const req: any = {
        result: null,
        error: null,
        transaction: null,
        onupgradeneeded: null,
        onsuccess: null,
        onblocked: null,
        onerror: null,
      };
      queueMicrotask(() => {
        let record = databases.get(name);
        const needsUpgrade = !record || record.version < version;
        if (!record) {
          record = { version, stores: new Map() };
          databases.set(name, record);
        } else if (record.version < version) {
          record.version = version;
        }
        const db = makeDatabase(record);
        req.result = db;
        if (needsUpgrade) {
          req.onupgradeneeded?.({ target: req });
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };

  Object.defineProperty(globalThis, 'indexedDB', { value: mockIdb, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'IDBKeyRange', { value: MockKeyRange, configurable: true, writable: true });

  return () => {
    if (prevIdb === undefined) {
      delete (globalThis as any).indexedDB;
    } else {
      Object.defineProperty(globalThis, 'indexedDB', { value: prevIdb, configurable: true, writable: true });
    }
    if (prevKeyRange === undefined) {
      delete (globalThis as any).IDBKeyRange;
    } else {
      Object.defineProperty(globalThis, 'IDBKeyRange', { value: prevKeyRange, configurable: true, writable: true });
    }
  };
}

const TEST_PORT = 4400 + crypto.randomInt(0, 200);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-shopper-improvements-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_shopper_imp_db.json');
const ADMIN_SETUP_KEY = `TestAdminKey_${crypto.randomBytes(12).toString('hex')}`;
const ID_ENCRYPTION_KEY = `TestIdEncKey_${crypto.randomBytes(16).toString('hex')}`;

const makeSecret = (prefix: string) => `${prefix}_${crypto.randomBytes(8).toString('hex')}!9`;

let serverProc: ChildProcess | null = null;

async function waitForServer(url: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/healthz`);
      if (res.ok) return;
    } catch {
      // booting
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for test server');
}

async function api(
  pathname: string,
  options: Omit<RequestInit, 'headers'> & {
    token?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<{ status: number; data: any; rawText: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;

  const res = await fetch(`${BASE_URL}${pathname}`, {
    ...options,
    headers,
  });
  const rawText = await res.text();
  let data: any = rawText;
  try {
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    // non-json response
  }
  return { status: res.status, data, rawText };
}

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

function assertNoForbiddenInventoryKeys(obj: unknown, pathLabel = 'root') {
  const forbidden = new Set([
    'stock',
    'isLowStock',
    'lowStockThreshold',
    'lowStockThresholdOverride',
    'cost',
    'costPrice',
    'wholesalePrice',
  ]);
  if (Array.isArray(obj)) {
    obj.forEach((entry, idx) => assertNoForbiddenInventoryKeys(entry, `${pathLabel}[${idx}]`));
    return;
  }
  if (obj && typeof obj === 'object') {
    for (const [key, val] of Object.entries(obj)) {
      if (forbidden.has(key)) {
        throw new Error(`Forbidden inventory/cost key "${key}" exposed at ${pathLabel}.${key}`);
      }
      assertNoForbiddenInventoryKeys(val, `${pathLabel}.${key}`);
    }
  }
}

async function runTests() {
  let exitCode = 0;

  const check = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`  PASS: ${name}`);
    } catch (err: any) {
      console.error(`  FAIL: ${name} -> ${err?.message || err}`);
      exitCode = 1;
      throw err;
    }
  };

  console.log('\n[shopper-improvements-test] Part 1: Swahili/English i18n key parity...');
  await check('EN and SW translation dictionaries have identical non-empty keys', () => {
    const enKeys = Object.keys(translations.en).sort();
    const swKeys = Object.keys(translations.sw).sort();
    assert.deepEqual(enKeys, swKeys);
    for (const key of swKeys) {
      const val = (translations.sw as Record<string, string>)[key];
      assert.ok(typeof val === 'string' && val.trim().length > 0, `Empty SW translation for ${key}`);
    }
  });

  console.log(`\n[shopper-improvements-test] Part 2: Starting isolated server on port ${TEST_PORT}...`);
  serverProc = spawn('npx', ['tsx', 'server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB_PATH,
      ADMIN_SETUP_KEY,
      ID_ENCRYPTION_KEY,
      DEMO_MODE: 'false',
      TRUST_PROXY: 'true',
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(BASE_URL);

    // Setup Admin
    const adminEmail = 'admin-si@smartcart.local';
    const setupRes = await api('/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.1' },
      body: JSON.stringify({ email: adminEmail, name: 'Admin SI', setupKey: ADMIN_SETUP_KEY }),
    });
    assert.equal(setupRes.status, 200);
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: adminEmail, password: setupRes.data.tempPassword, portal: 'admin' }),
    });
    const adminToken = adminLogin.data.token;
    const adminPass = makeSecret('AdminSI');
    await api('/api/admin/change-first-password', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ currentPassword: setupRes.data.tempPassword, newPassword: adminPass }),
    });

    // Apply & activate Alpha & Beta Supermarkets
    const ownerAEmail = 'owner-a-si@example.com';
    const ownerAPass = makeSecret('OwnerASI');
    const applyA = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.2' },
      body: JSON.stringify({
        chainName: 'Alpha Mart',
        contactEmail: ownerAEmail,
        contactPhone: '+254711001100',
        city: 'Nairobi',
        firstBranchName: 'Alpha West',
        ownerName: 'Alpha Owner',
        password: ownerAPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyA.status, 200);
    const smAId = applyA.data.supermarket.id;

    const ownerBEmail = 'owner-b-si@example.com';
    const ownerBPass = makeSecret('OwnerBSI');
    const applyB = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.3' },
      body: JSON.stringify({
        chainName: 'Beta Stores',
        contactEmail: ownerBEmail,
        contactPhone: '+254722002200',
        city: 'Kisumu',
        firstBranchName: 'Beta Central',
        ownerName: 'Beta Owner',
        password: ownerBPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyB.status, 200);
    const smBId = applyB.data.supermarket.id;

    await api(`/api/admin/supermarkets/${smAId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: JSON.stringify({ status: 'active', overrideReason: 'Automated test suite approval' }),
    });
    await api(`/api/admin/supermarkets/${smBId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: JSON.stringify({ status: 'active', overrideReason: 'Automated test suite approval' }),
    });

    const ownerALogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: ownerAEmail, password: ownerAPass, portal: 'management' }),
    });
    const ownerAToken = ownerALogin.data.token;
    const ownerAOverview = await api('/api/owner/overview', { token: ownerAToken });
    const branchA1Id = ownerAOverview.data.branches[0].id;

    const ownerBLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: ownerBEmail, password: ownerBPass, portal: 'management' }),
    });
    const ownerBToken = ownerBLogin.data.token;
    const ownerBOverview = await api('/api/owner/overview', { token: ownerBToken });
    const branchB1Id = ownerBOverview.data.branches[0].id;

    // Seed 26 products in Alpha (to test 20-item search limit!) + shared barcode in Beta
    const milkBarcode = `616911000001${calculateEAN13CheckDigit('616911000001')}`;
    const honeyBarcode = `616911000002${calculateEAN13CheckDigit('616911000002')}`;
    const csvRows = [
      'barcode,name,brand,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold',
      `${milkBarcode},"Alpha Milk 1L",Brookside,Dairy,150,1,A,150,40,5`,
      `${honeyBarcode},"Organic Honey 500g",NaturesBest,Pantry,450,4,B,450,20,5`,
    ];
    for (let i = 3; i <= 26; i += 1) {
      const base12 = `616911000${String(i).padStart(3, '0')}`;
      const bc = `${base12}${calculateEAN13CheckDigit(base12)}`;
      csvRows.push(`${bc},"Searchable Snack ${i}",KenyaBrand,Snacks,${50 + i},2,S1,${50 + i},30,5`);
    }
    const importA = await api('/api/owner/products/csv-import', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({ csvText: csvRows.join('\n'), branchId: branchA1Id }),
    });
    assert.equal(importA.status, 200);

    // Promo ONLY in Alpha A1
    const promoA = await api('/api/owner/promotions', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: 'Alpha Milk Weekend Deal',
        type: 'percent_off',
        discountPercent: 20,
        productBarcodes: [milkBarcode],
        branchId: branchA1Id,
      }),
    });
    assert.equal(promoA.status, 200);

    // Beta only carries Milk (at KES 135), NOT Organic Honey, and has its own promo
    const csvBeta = [
      'barcode,name,brand,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold',
      `${milkBarcode},"Alpha Milk 1L",Brookside,Dairy,135,2,C,135,25,5`,
    ].join('\n');
    const importB = await api('/api/owner/products/csv-import', {
      method: 'POST',
      token: ownerBToken,
      body: JSON.stringify({ csvText: csvBeta, branchId: branchB1Id }),
    });
    assert.equal(importB.status, 200);

    const promoB = await api('/api/owner/promotions', {
      method: 'POST',
      token: ownerBToken,
      body: JSON.stringify({
        name: 'Beta Exclusive Promo',
        type: 'percent_off',
        discountPercent: 10,
        productBarcodes: [milkBarcode],
        branchId: branchB1Id,
      }),
    });
    assert.equal(promoB.status, 200);

    // Create cashier in Alpha
    const staffEmail = 'cashier-si@example.com';
    const staffPass = makeSecret('StaffSI');
    await api('/api/owner/staff', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: 'Alpha Cashier',
        email: staffEmail,
        phone: '+254733001122',
        password: staffPass,
        branchId: branchA1Id,
        preset: 'cashier',
      }),
    });
    const staffLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: staffEmail, password: staffPass, portal: 'staff' }),
    });
    const staffToken = staffLogin.data.token;

    // Register 2 shoppers
    const shopper1Pass = makeSecret('Shop1');
    const regS1 = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.11' },
      body: JSON.stringify({
        name: 'Grace Shopper',
        email: 'grace-si@example.com',
        phone: '+254701112233',
        password: shopper1Pass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(regS1.status, 200);
    const shopper1Token = regS1.data.token;

    const shopper2Pass = makeSecret('Shop2');
    const regS2 = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.12' },
      body: JSON.stringify({
        name: 'Peter Shopper',
        email: 'peter-si@example.com',
        phone: '+254701445566',
        password: shopper2Pass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(regS2.status, 200);
    const shopper2Token = regS2.data.token;

    // TEST 1: Product Search by Name authorization, 20-item limit, zero stock/cost, rate limit
    await check('1. Product Search requires signed-in shopper, caps at 20 results, hides stock/cost, and rate limits', async () => {
      const noAuth = await api(`/api/shopper/search?branchId=${branchA1Id}&q=Snack`);
      assert.equal(noAuth.status, 401);

      for (const badToken of [ownerAToken, staffToken, adminToken]) {
        const forbidden = await api(`/api/shopper/search?branchId=${branchA1Id}&q=Snack`, {
          token: badToken,
          headers: { 'x-forwarded-for': '198.51.100.50' },
        });
        assert.equal(forbidden.status, 403);
      }

      const hit = await api(`/api/shopper/search?branchId=${branchA1Id}&q=Searchable`, {
        token: shopper1Token,
        headers: { 'x-forwarded-for': '198.51.100.51' },
      });
      assert.equal(hit.status, 200);
      assert.equal(hit.data.products.length, 20);
      assertNoForbiddenInventoryKeys(hit.data, 'shopperSearch');

      const brandHit = await api(`/api/shopper/search?branchId=${branchA1Id}&q=Brookside`, {
        token: shopper1Token,
        headers: { 'x-forwarded-for': '198.51.100.52' },
      });
      assert.equal(brandHit.status, 200);
      assert.equal(brandHit.data.products.length, 1);
      assert.equal(brandHit.data.products[0].barcode, milkBarcode);
      assert.equal(brandHit.data.products[0].effectivePrice, 150);
      assert.equal(brandHit.data.products[0].finalPrice, 120); // 20% off in Alpha A1

      let hit429 = false;
      for (let i = 0; i < 30; i += 1) {
        const rl = await api(`/api/shopper/search?branchId=${branchA1Id}&q=Milk`, {
          token: shopper2Token,
          headers: { 'x-forwarded-for': '198.51.100.59' },
        });
        if (rl.status === 429) {
          hit429 = true;
          break;
        }
      }
      assert.equal(hit429, true);
    });

    // TEST 2: Promotions are strictly branch-scoped (never leak across supermarkets)
    await check('2. Branch deals and promotions never leak between supermarkets', async () => {
      const catA = await api(`/api/shopper/branch-products/${branchA1Id}`);
      assert.equal(catA.status, 200);
      const promosA = catA.data.products.map((p: any) => p.activePromotion).filter(Boolean);
      assert.equal(
        promosA.some((p: any) => p.name === 'Alpha Milk Weekend Deal'),
        true
      );
      assert.equal(
        promosA.some((p: any) => p.name === 'Beta Exclusive Promo'),
        false
      );

      const catB = await api(`/api/shopper/branch-products/${branchB1Id}`);
      assert.equal(catB.status, 200);
      const promosB = catB.data.products.map((p: any) => p.activePromotion).filter(Boolean);
      assert.equal(
        promosB.some((p: any) => p.name === 'Beta Exclusive Promo'),
        true
      );
      assert.equal(
        promosB.some((p: any) => p.name === 'Alpha Milk Weekend Deal'),
        false
      );
    });

    // TEST 3: Buy Again from receipt uses live server prices and skips unavailable items
    await check('3. Buy Again builds shopping list using live server prices and marks missing items not available', async () => {
      // Shopper 1 buys Milk + Honey at Alpha A1
      await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper1Token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: milkBarcode, quantity: 1 }),
      });
      const addHoney = await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper1Token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: honeyBarcode, quantity: 2 }),
      });
      assert.equal(addHoney.status, 200);
      const cartId = addHoney.data.id;

      // Lock and verify cart to produce a valid completed/verified receipt
      const lockRes = await api('/api/shopper/cart/lock', {
        method: 'POST',
        token: shopper1Token,
        body: JSON.stringify({ cartId }),
      });
      assert.equal(lockRes.status, 200);

      const verifyRes = await api('/api/cashier/verify', {
        method: 'POST',
        token: staffToken,
        body: JSON.stringify({ cartId }),
      });
      assert.equal(verifyRes.status, 200);

      // Other shopper cannot buy-again another shopper's receipt
      const otherShopperRes = await api(`/api/shopper/receipts/${cartId}/buy-again`, {
        method: 'POST',
        token: shopper2Token,
        body: JSON.stringify({ branchId: branchA1Id }),
      });
      assert.equal(otherShopperRes.status, 403);

      // Update Alpha Milk price from 150 -> 200, then call buy-again on Beta (where Honey is NOT sold and Milk is KES 135 w/ 10% promo = 121.5)
      const buyAgainBeta = await api(`/api/shopper/receipts/${cartId}/buy-again`, {
        method: 'POST',
        token: shopper1Token,
        body: JSON.stringify({ branchId: branchB1Id }),
      });
      assert.equal(buyAgainBeta.status, 200);
      assert.equal(buyAgainBeta.data.noPaymentInApp, true);
      assert.equal(buyAgainBeta.data.availableItems.length, 1);
      assert.equal(buyAgainBeta.data.availableItems[0].barcode, milkBarcode);
      assert.equal(buyAgainBeta.data.availableItems[0].currentPrice, 135);
      assert.equal(buyAgainBeta.data.availableItems[0].finalPrice, 122);
      assert.equal(buyAgainBeta.data.unavailableItems.length, 1);
      assert.equal(buyAgainBeta.data.unavailableItems[0].barcode, honeyBarcode);
      assert.equal(buyAgainBeta.data.unavailableItems[0].status, 'not available');
      assert.ok(buyAgainBeta.data.shoppingList);
      assert.equal(buyAgainBeta.data.shoppingList.items.length, 1);
      assert.equal(buyAgainBeta.data.shoppingList.items[0].estimatedPrice, 122);
    });

    // TEST 4: IndexedDB barcode scan queue persists during unstable network & syncs cleanly when restored
    await check('4. IndexedDB queue stores barcode scans when unstable and syncs FIFO on recovery', async () => {
      const restoreIdb = installMockIndexedDB();
      try {
        assert.equal(isIndexedDBAvailable(), true);
        assert.equal(isRetryableHttpStatus(503), true);
        assert.equal(isRetryableHttpStatus(404), false);
        assert.equal(isNetworkOfflineError(new TypeError('Failed to fetch')), true);

        const shopperCallerId = regS1.data.user.id;
        // Start from a clean cart on Alpha A1
        const clearRes = await api('/api/shopper/cart/new', {
          method: 'POST',
          token: shopper1Token,
          body: JSON.stringify({ branchId: branchA1Id }),
        });
        assert.equal(clearRes.status, 200);

        const q1 = await enqueueBarcodeScan({
          branchId: branchA1Id,
          callerId: shopperCallerId,
          barcode: milkBarcode,
          productName: 'Alpha Milk 1L',
          quantity: 2,
        });
        const q2 = await enqueueBarcodeScan({
          branchId: branchA1Id,
          callerId: shopperCallerId,
          barcode: honeyBarcode,
          productName: 'Organic Honey 500g',
          quantity: 1,
        });
        assert.ok(q1.clientScanId);
        assert.ok(q2.seq > q1.seq);
        assert.equal(await getPendingQueueCount(branchA1Id, shopperCallerId), 2);

        const getShopperHeaders = () => ({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${shopper1Token}`,
        });

        const seenSyncPayloads: Array<{ url: string; body: any }> = [];

        // Attempt 1: Gateway returns 503 Service Unavailable -> both scans stay queued, retryCount increments, batchId persisted
        const pass503 = await syncOfflineQueue({
          branchId: branchA1Id,
          callerId: shopperCallerId,
          getHeaders: getShopperHeaders,
          fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = typeof input === 'string' ? input : input.toString();
            const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
            seenSyncPayloads.push({ url, body: parsedBody });
            return new Response(JSON.stringify({ error: 'Upstream unavailable' }), {
              status: 503,
              headers: { 'Content-Type': 'application/json' },
            });
          }) as typeof fetch,
        });
        assert.equal(pass503.syncedCount, 0);
        assert.equal(pass503.failedCount, 1);
        assert.equal(pass503.remaining.length, 2);
        assert.equal(pass503.remaining[0].retryCount, 1);
        assert.equal(pass503.remaining[0].lastError, 'HTTP 503');
        const firstBatchId = seenSyncPayloads[0]?.body?.batchId;
        assert.ok(typeof firstBatchId === 'string' && firstBatchId.length > 0);
        assert.equal(seenSyncPayloads[0]?.url, '/api/shopper/cart/sync');
        assert.equal(seenSyncPayloads[0]?.body?.syncMode, 'append');
        assert.equal(pass503.remaining[0].batchId, firstBatchId);
        assert.equal(pass503.remaining[1].batchId, firstBatchId);

        // Attempt 2: Transient TypeError drop -> both scans stay queued, retryCount increments to 2, same batchId reused
        const passDrop = await syncOfflineQueue({
          branchId: branchA1Id,
          callerId: shopperCallerId,
          getHeaders: getShopperHeaders,
          fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = typeof input === 'string' ? input : input.toString();
            const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
            seenSyncPayloads.push({ url, body: parsedBody });
            throw new TypeError('Failed to fetch');
          }) as typeof fetch,
        });
        assert.equal(passDrop.syncedCount, 0);
        assert.equal(passDrop.failedCount, 1);
        assert.equal(passDrop.connectivityLost, true);
        assert.equal(passDrop.remaining.length, 2);
        assert.equal(passDrop.remaining[0].retryCount, 2);
        assert.equal(seenSyncPayloads[1]?.body?.batchId, firstBatchId);

        // Attempt 3: Connection restored -> replays same batchId cleanly to real backend
        const passOnline = await syncOfflineQueue({
          branchId: branchA1Id,
          callerId: shopperCallerId,
          getHeaders: getShopperHeaders,
          fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) => {
            const url = typeof input === 'string' ? input : input.toString();
            const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
            seenSyncPayloads.push({ url, body: parsedBody });
            const fullUrl = url.startsWith('http') ? url : `${BASE_URL}${url}`;
            return fetch(fullUrl, init);
          }) as typeof fetch,
        });
        assert.equal(passOnline.syncedCount, 2);
        assert.equal(passOnline.failedCount, 0);
        assert.equal(passOnline.remaining.length, 0);
        assert.equal(seenSyncPayloads[2]?.body?.batchId, firstBatchId);
        assert.equal(await getPendingQueueCount(branchA1Id, shopperCallerId), 0);
        assert.equal((await getOfflineQueue(branchA1Id, shopperCallerId)).length, 0);

        // Verify server cart has authoritative locked promo prices (2 * 120 + 1 * 450 = 690)
        const cartRes = await api(`/api/shopper/cart?branchId=${branchA1Id}`, {
          token: shopper1Token,
        });
        assert.equal(cartRes.status, 200);
        assert.equal(cartRes.data.items.length, 2);
        assert.equal(cartRes.data.finalTotal, 690);

        // Replaying the exact same batchId directly against server must NOT change cart quantities
        const replaySameBatch = await api('/api/shopper/cart/sync', {
          method: 'POST',
          token: shopper1Token,
          body: JSON.stringify({
            branchId: branchA1Id,
            cartId: cartRes.data.id,
            syncMode: 'append',
            batchId: firstBatchId,
            items: [
              { barcode: milkBarcode, quantity: 2 },
              { barcode: honeyBarcode, quantity: 1 },
            ],
          }),
        });
        assert.equal(replaySameBatch.status, 200);
        assert.equal(replaySameBatch.data.finalTotal, 690);
      } finally {
        restoreIdb();
      }
    });
  } finally {
    killProc(serverProc);
    try {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup
    }
  }

  if (exitCode === 0) {
    console.log('\n[shopper-improvements-test] ALL CHECKS PASSED.');
  }
  process.exit(exitCode);
}

runTests().catch((err) => {
  console.error(err);
  killProc(serverProc);
  process.exit(1);
});
