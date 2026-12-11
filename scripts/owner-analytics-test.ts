import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { calculateEAN13CheckDigit } from '../src/utils/barcode';

const TEST_PORT = 4450 + crypto.randomInt(0, 300);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-owner-analytics-test-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_owner_analytics_db.json');
const ADMIN_SETUP_KEY = `TestAdminKey_${crypto.randomBytes(12).toString('hex')}`;
const ID_ENCRYPTION_KEY = `TestIdEncKey_${crypto.randomBytes(16).toString('hex')}`;

const makeTestSecret = (prefix: string) => `${prefix}_${crypto.randomBytes(8).toString('hex')}!9`;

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
  throw new Error('Timed out waiting for test server to boot');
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
    // CSV or text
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

  console.log('\n[owner-analytics-test] Starting isolated test server...');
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

    // 1. Bootstrap Admin
    const adminEmail = 'sysadmin-ownan@smartcart.local';
    const setupRes = await api('/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.1' },
      body: JSON.stringify({ email: adminEmail, name: 'Sys Admin', setupKey: ADMIN_SETUP_KEY }),
    });
    assert.equal(setupRes.status, 200);
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: adminEmail, password: setupRes.data.tempPassword, portal: 'admin' }),
    });
    let adminToken = adminLogin.data.token;
    const adminPass = makeTestSecret('AdminOwnAn');
    await api('/api/admin/change-first-password', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ currentPassword: setupRes.data.tempPassword, newPassword: adminPass }),
    });

    // 2. Apply & Approve Supermarket A (2 branches) and Supermarket B (1 branch)
    const ownerAEmail = 'owner-a-secret@example.com';
    const ownerAPhone = '+254711001100';
    const ownerAPass = makeTestSecret('OwnerAAn');
    const applyA = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.2' },
      body: JSON.stringify({
        chainName: 'Alpha Supermarkets',
        contactEmail: ownerAEmail,
        contactPhone: ownerAPhone,
        city: 'Nairobi',
        firstBranchName: 'Alpha Westlands',
        ownerName: 'Alpha PrivateOwner',
        password: ownerAPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyA.status, 200);
    const smAId = applyA.data.supermarket.id;

    const ownerBEmail = 'owner-b-secret@example.com';
    const ownerBPhone = '+254722002200';
    const ownerBPass = makeTestSecret('OwnerBAn');
    const applyB = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.3' },
      body: JSON.stringify({
        chainName: 'Beta Grocers',
        contactEmail: ownerBEmail,
        contactPhone: ownerBPhone,
        city: 'Mombasa',
        firstBranchName: 'Beta Nyali',
        ownerName: 'Beta PrivateOwner',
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

    const createA2 = await api('/api/owner/branches', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({ name: 'Alpha Kilimani', code: 'ALP-2', city: 'Nairobi', address: 'Kilimani Rd' }),
    });
    assert.equal(createA2.status, 200);
    const branchA2Id = createA2.data.id;

    const ownerBLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: ownerBEmail, password: ownerBPass, portal: 'management' }),
    });
    const ownerBToken = ownerBLogin.data.token;
    const ownerBOverview = await api('/api/owner/overview', { token: ownerBToken });
    const branchB1Id = ownerBOverview.data.branches[0].id;

    // 3. Seed distinct products & staff per supermarket
    const alphaMilkBc = `616771000001${calculateEAN13CheckDigit('616771000001')}`;
    const alphaBreadBc = `616771000002${calculateEAN13CheckDigit('616771000002')}`;
    const betaJuiceBc = `616772000003${calculateEAN13CheckDigit('616772000003')}`;

    await api('/api/owner/products/csv-import', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        branchId: branchA1Id,
        csvText: [
          'barcode,name,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold',
          `${alphaMilkBc},"Alpha Fresh Milk 1L",Dairy,200,1,A,200,50,5`,
          `${alphaBreadBc},"Alpha Brown Bread",Bakery,100,2,B,100,50,5`,
        ].join('\n'),
      }),
    });

    await api('/api/owner/products/csv-import', {
      method: 'POST',
      token: ownerBToken,
      body: JSON.stringify({
        branchId: branchB1Id,
        csvText: [
          'barcode,name,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold',
          `${betaJuiceBc},"Beta Mango Juice 1L",Beverages,500,1,A,500,50,5`,
        ].join('\n'),
      }),
    });

    const cashierAEmail = 'cashier-a-secret@example.com';
    const cashierAPass = makeTestSecret('CashierA');
    await api('/api/owner/staff', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: 'Cashier Alpha Secret',
        email: cashierAEmail,
        phone: '+254733001100',
        password: cashierAPass,
        branchId: branchA1Id,
        preset: 'cashier',
      }),
    });
    const cashierALogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: cashierAEmail, password: cashierAPass, portal: 'staff' }),
    });
    const cashierAToken = cashierALogin.data.token;

    const cashierBEmail = 'cashier-b-secret@example.com';
    const cashierBPass = makeTestSecret('CashierB');
    await api('/api/owner/staff', {
      method: 'POST',
      token: ownerBToken,
      body: JSON.stringify({
        name: 'Cashier Beta Secret',
        email: cashierBEmail,
        phone: '+254733002200',
        password: cashierBPass,
        branchId: branchB1Id,
        preset: 'cashier',
      }),
    });
    const cashierBLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: cashierBEmail, password: cashierBPass, portal: 'staff' }),
    });
    const cashierBToken = cashierBLogin.data.token;

    // 4. Register Shoppers
    const shopperAEmail = 'shopper-alpha-pii@example.com';
    const shopperAPhone = '+254700881122';
    const regShopperA = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.4' },
      body: JSON.stringify({
        name: 'Amina PrivateName',
        email: shopperAEmail,
        phone: shopperAPhone,
        password: makeTestSecret('ShopperA'),
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(regShopperA.status, 200);
    const shopperAToken = regShopperA.data.token;
    const shopperAId = regShopperA.data.user.id;

    // 5. Seed Supermarket A transactions across Branch A1 & A2:
    // Cart A1: 2x Alpha Milk (400) + 1x Alpha Bread (100) = KES 500 -> finished & verified (awards points)
    const cA1 = await api(`/api/shopper/cart?branchId=${branchA1Id}`, { token: shopperAToken });
    await api('/api/shopper/cart/add', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ branchId: branchA1Id, barcode: alphaMilkBc, quantity: 2, cartId: cA1.data.id }),
    });
    await api('/api/shopper/cart/add', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ branchId: branchA1Id, barcode: alphaBreadBc, quantity: 1, cartId: cA1.data.id }),
    });
    // Failed scan in Branch A1
    await api('/api/shopper/cart/add', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ branchId: branchA1Id, barcode: '0000000000000', quantity: 1, cartId: cA1.data.id }),
    });
    await api('/api/shopper/cart/finish', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ cartId: cA1.data.id }),
    });
    const verA1 = await api('/api/cashier/verify', {
      method: 'POST',
      token: cashierAToken,
      body: JSON.stringify({ cartId: cA1.data.id }),
    });
    assert.equal(verA1.status, 200);
    const earnedPtsA = verA1.data.loyaltyPointsEarned;
    assert.ok(earnedPtsA > 0);

    // Cart A2 (Branch A2): 1x Alpha Milk (200) -> stays active (not finished)
    const cA2 = await api(`/api/shopper/cart?branchId=${branchA2Id}`, { token: shopperAToken });
    await api('/api/shopper/cart/add', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ branchId: branchA2Id, barcode: alphaMilkBc, quantity: 1, cartId: cA2.data.id }),
    });

    // Seed Supermarket B transaction (Branch B1): 3x Beta Juice = KES 1500 -> verified
    const cB1 = await api(`/api/shopper/cart?branchId=${branchB1Id}`, { token: shopperAToken });
    await api('/api/shopper/cart/add', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ branchId: branchB1Id, barcode: betaJuiceBc, quantity: 3, cartId: cB1.data.id }),
    });
    await api('/api/shopper/cart/finish', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ cartId: cB1.data.id }),
    });
    await api('/api/cashier/verify', {
      method: 'POST',
      token: cashierBToken,
      body: JSON.stringify({ cartId: cB1.data.id }),
    });

    // ---- ASSERTION 1: RBAC — signed-out 401; shopper/staff/admin 403 ----
    await check('1. Signed-out gets 401; shopper, staff, and admin are refused with 403 on owner analytics endpoints', async () => {
      for (const endpoint of ['/api/owner/analytics?range=30d', '/api/owner/analytics/csv?range=30d']) {
        assert.equal((await api(endpoint)).status, 401, `${endpoint} signed-out -> 401`);
        assert.equal((await api(endpoint, { token: shopperAToken })).status, 403, `${endpoint} shopper -> 403`);
        assert.equal((await api(endpoint, { token: cashierAToken })).status, 403, `${endpoint} staff -> 403`);
        assert.equal((await api(endpoint, { token: adminToken })).status, 403, `${endpoint} admin -> 403`);
        assert.equal((await api(endpoint, { token: ownerAToken })).status, 200, `${endpoint} ownerA -> 200`);
      }
    });

    // ---- ASSERTION 2: Cross-supermarket / branch forgery rejected with 403 ----
    await check('2. Owner A forging Supermarket B or Branch B ID is rejected with 403', async () => {
      for (const base of ['/api/owner/analytics', '/api/owner/analytics/csv']) {
        const forgedSm = await api(`${base}?range=30d&supermarketId=${smBId}`, { token: ownerAToken });
        assert.equal(forgedSm.status, 403, `${base} forged supermarketId -> 403`);

        const forgedBr = await api(`${base}?range=30d&branchId=${branchB1Id}`, { token: ownerAToken });
        assert.equal(forgedBr.status, 403, `${base} forged branchId -> 403`);

        const nonexistentBr = await api(`${base}?range=30d&branchId=br-does-not-exist`, { token: ownerAToken });
        assert.equal(nonexistentBr.status, 403, `${base} foreign/unknown branchId -> 403`);
      }
    });

    // ---- ASSERTION 3: Owner sees ONLY their own supermarket data & counts match seeded dataset ----
    await check('3. Owner analytics counts match seeded dataset and isolate Supermarket A from Supermarket B', async () => {
      const resA = await api('/api/owner/analytics?range=30d', { token: ownerAToken });
      assert.equal(resA.status, 200);
      const dataA = resA.data;

      assert.equal(dataA.meta.supermarketName, 'Alpha Supermarkets');
      assert.equal(dataA.kpis.cartsStarted.value, 2);
      assert.equal(dataA.kpis.cartsFinished.value, 1);
      assert.equal(dataA.kpis.itemsScanned.value, 4); // 2 Milk + 1 Bread + 1 Milk
      // Avg cart value KES: (500 + 200) / 2 = 350
      assert.equal(dataA.kpis.averageCartValueKes.value, 350);
      assert.equal(dataA.scanOutcomes.successes, 3);
      assert.equal(dataA.scanOutcomes.failures, 1);
      assert.equal(dataA.kpis.loyaltyPointsIssued.value, earnedPtsA);

      assert.equal(dataA.branchComparison.length, 2);
      assert.ok(dataA.branchComparison.some((b: any) => b.branchName === 'Alpha Westlands' && b.cartsStarted === 1));
      assert.ok(dataA.branchComparison.some((b: any) => b.branchName === 'Alpha Kilimani' && b.cartsStarted === 1));

      assert.equal(dataA.mostScannedProducts[0].productName, 'Alpha Fresh Milk 1L');
      assert.equal(dataA.mostScannedProducts[0].unitsScanned, 3);
      assert.equal(dataA.mostScannedProducts.some((p: any) => p.productName.includes('Beta')), false);

      // Branch A2 filter isolates to Branch A2 only (1 cart, 0 finished, 1 item, 200 KES)
      const resA2 = await api(`/api/owner/analytics?range=30d&branchId=${branchA2Id}`, { token: ownerAToken });
      assert.equal(resA2.status, 200);
      assert.equal(resA2.data.kpis.cartsStarted.value, 1);
      assert.equal(resA2.data.kpis.cartsFinished.value, 0);
      assert.equal(resA2.data.kpis.itemsScanned.value, 1);
      assert.equal(resA2.data.kpis.averageCartValueKes.value, 200);

      // Owner B sees ONLY Beta Grocers (1 cart, 3 items, 1500 KES, 0 Alpha data)
      const resB = await api('/api/owner/analytics?range=30d', { token: ownerBToken });
      assert.equal(resB.status, 200);
      assert.equal(resB.data.meta.supermarketName, 'Beta Grocers');
      assert.equal(resB.data.kpis.cartsStarted.value, 1);
      assert.equal(resB.data.kpis.cartsFinished.value, 1);
      assert.equal(resB.data.kpis.itemsScanned.value, 3);
      assert.equal(resB.data.kpis.averageCartValueKes.value, 1500);
      assert.equal(resB.data.branchComparison.length, 1);
      assert.equal(resB.data.branchComparison[0].branchName, 'Beta Nyali');

      // Invalid range returns 400
      const invalidRange = await api('/api/owner/analytics?range=999d', { token: ownerAToken });
      assert.equal(invalidRange.status, 400);
    });

    // ---- ASSERTION 4: Zero PII, secrets, cross-store data, or payment words in JSON & CSV ----
    await check('4. Owner analytics JSON and CSV exclude all shopper PII, barcodes, foreign store data, and payment words', async () => {
      const resA = await api('/api/owner/analytics?range=30d', { token: ownerAToken });
      const csvA = await api('/api/owner/analytics/csv?range=30d', { token: ownerAToken });
      assert.equal(csvA.status, 200);
      assert.ok(csvA.rawText.startsWith('section,metric,period_or_category,value,unit'));
      assert.ok(csvA.rawText.includes('"Alpha Westlands"'));
      assert.ok(csvA.rawText.includes('"Alpha Fresh Milk 1L"'));

      const forbiddenLiterals = [
        shopperAEmail,
        shopperAPhone,
        'Amina PrivateName',
        shopperAId,
        ownerAEmail,
        ownerBEmail,
        cashierAEmail,
        cashierBEmail,
        'Alpha PrivateOwner',
        'Beta PrivateOwner',
        'Beta Grocers',
        'Beta Nyali',
        'Beta Mango Juice 1L',
        alphaMilkBc,
        betaJuiceBc,
        'revenue',
        'payment',
      ];

      const jsonText = JSON.stringify(resA.data).toLowerCase();
      const csvText = csvA.rawText.toLowerCase();

      for (const word of forbiddenLiterals) {
        assert.equal(jsonText.includes(word.toLowerCase()), false, `JSON must not leak "${word}"`);
        assert.equal(csvText.includes(word.toLowerCase()), false, `CSV must not leak "${word}"`);
      }
    });

    console.log('\n[owner-analytics-test] All Owner Analytics assertions PASSED.');
  } finally {
    killProc(serverProc);
    try {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup
    }
  }

  process.exit(exitCode);
}

runTests().catch((err) => {
  console.error('[owner-analytics-test] Aborted:', err);
  killProc(serverProc);
  try {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  } catch {
    // ignore cleanup
  }
  process.exit(1);
});
