import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { calculateEAN13CheckDigit } from '../src/utils/barcode';
import { translations } from '../src/utils/i18n';

const TEST_PORT = 4850 + crypto.randomInt(0, 200);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-features-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_features_db.json');
const ADMIN_SETUP_KEY = `TestAdminKey_${crypto.randomBytes(12).toString('hex')}`;
const ID_ENCRYPTION_KEY = `TestIdEncKey_${crypto.randomBytes(16).toString('hex')}`;

const makeSecret = (prefix: string) => `${prefix}_${crypto.randomBytes(8).toString('hex')}!9`;
const makeEan13 = (twelveDigits: string) => `${twelveDigits}${calculateEAN13CheckDigit(twelveDigits)}`;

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
    // non-json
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

async function registerAndLoginShopper(
  name: string,
  email: string,
  phone: string,
  ip: string
): Promise<{ userId: string; token: string }> {
  const password = makeSecret('Shopper');
  const regRes = await api('/api/auth/register', {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
    body: JSON.stringify({
      name,
      email,
      phone,
      password,
      acceptedTerms: true,
      acceptedPrivacy: true,
    }),
  });
  assert.equal(regRes.status, 200, `Register failed for ${email}: ${regRes.rawText}`);
  return { userId: regRes.data.user.id, token: regRes.data.token };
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

  console.log(`\n[features-test] Starting isolated server on port ${TEST_PORT}...`);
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

    // ---------------------------------------------------------
    // PART A: Static UI, Badge Animation, i18n Parity & Privacy
    // ---------------------------------------------------------
    await check('Cart badge pulse bounce animation & prefers-reduced-motion in CSS and BottomNav', () => {
      const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
      assert.ok(css.includes('@keyframes cartBadgePulseBounce'), 'Missing @keyframes cartBadgePulseBounce');
      assert.ok(css.includes('.animate-cart-badge-pulse'), 'Missing .animate-cart-badge-pulse class');
      assert.ok(css.includes('prefers-reduced-motion: reduce'), 'Missing prefers-reduced-motion rule');
      assert.ok(
        css.includes('.animate-cart-badge-pulse') && css.indexOf('.animate-cart-badge-pulse', css.indexOf('prefers-reduced-motion')) !== -1,
        'Reduced motion block must disable .animate-cart-badge-pulse'
      );

      const bottomNav = fs.readFileSync(path.join(process.cwd(), 'src/components/BottomNav.tsx'), 'utf8');
      assert.ok(bottomNav.includes('animate-cart-badge-pulse'), 'BottomNav must apply animate-cart-badge-pulse');
      assert.ok(bottomNav.includes('prevCountRef'), 'BottomNav must track previous count to animate on increases');
    });

    await check('100% EN / SW translation key parity and Privacy Notice disclosures', () => {
      const enKeys = Object.keys(translations.en).sort();
      const swKeys = Object.keys(translations.sw).sort();
      assert.deepEqual(enKeys, swKeys, 'EN and SW translation dictionaries must have identical keys');

      const legalDoc = fs.readFileSync(path.join(process.cwd(), 'src/views/LegalDocumentView.tsx'), 'utf8');
      assert.ok(legalDoc.includes('Missing-barcode reports:'), 'Privacy Notice must cover Missing-barcode reports (EN)');
      assert.ok(legalDoc.includes('Shared Family Carts:'), 'Privacy Notice must cover Shared Family Carts (EN)');
      assert.ok(legalDoc.includes('Ripoti za msimbo pau unaokosekana:'), 'Privacy Notice must cover Missing-barcode reports (SW)');
      assert.ok(legalDoc.includes('Toroli ya Pamoja ya Familia (Shared Family Cart):'), 'Privacy Notice must cover Shared Family Carts (SW)');
    });

    // ---------------------------------------------------------
    // SETUP: Single Admin, Two Supermarkets, Staff, Products
    // ---------------------------------------------------------
    const adminEmail = 'admin-features@smartcart.local';
    const setupRes = await api('/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.1' },
      body: JSON.stringify({ email: adminEmail, name: 'Admin Features', setupKey: ADMIN_SETUP_KEY }),
    });
    assert.equal(setupRes.status, 200);
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: adminEmail, password: setupRes.data.tempPassword, portal: 'admin' }),
    });
    const adminToken = adminLogin.data.token;
    const adminPass = makeSecret('AdminFeat');
    await api('/api/admin/change-first-password', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ currentPassword: setupRes.data.tempPassword, newPassword: adminPass }),
    });

    const ownerAEmail = 'owner-a-feat@example.com';
    const ownerAPass = makeSecret('OwnerAF');
    const applyA = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.2' },
      body: JSON.stringify({
        chainName: 'Savanna Mart',
        contactEmail: ownerAEmail,
        contactPhone: '+254711000111',
        city: 'Nairobi',
        firstBranchName: 'Savanna Kilimani',
        ownerName: 'Amina Owner',
        password: ownerAPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyA.status, 200);
    const smAId = applyA.data.supermarket.id;

    const ownerBEmail = 'owner-b-feat@example.com';
    const ownerBPass = makeSecret('OwnerBF');
    const applyB = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.3' },
      body: JSON.stringify({
        chainName: 'Coast Grocer',
        contactEmail: ownerBEmail,
        contactPhone: '+254722000222',
        city: 'Mombasa',
        firstBranchName: 'Coast Nyali',
        ownerName: 'Juma Owner',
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
      body: JSON.stringify({ status: 'active', overrideReason: 'Test activation' }),
    });
    await api(`/api/admin/supermarkets/${smBId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: JSON.stringify({ status: 'active', overrideReason: 'Test activation' }),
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
      body: JSON.stringify({ name: 'Savanna Westlands', code: 'SW2', city: 'Nairobi', address: 'Westlands' }),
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

    // Create Cashier Staff for Branch A1
    const staffEmail = 'cashier-feat@example.com';
    const staffPass = makeSecret('StaffF');
    const staffRes = await api('/api/owner/staff', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: 'Grace Cashier',
        email: staffEmail,
        phone: '+254733000333',
        password: staffPass,
        branchId: branchA1Id,
        preset: 'cashier',
      }),
    });
    assert.equal(staffRes.status, 200);
    const staffLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: staffEmail, password: staffPass, portal: 'staff' }),
    });
    assert.equal(staffLogin.status, 200);
    const staffToken = staffLogin.data.token;

    // Add products to Savanna Mart
    const bcMilk = makeEan13('616110000101');
    const bcBread = makeEan13('616110000202');
    const prodMilk = await api('/api/owner/products', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        barcode: bcMilk,
        barcodeFormat: 'EAN_13',
        name: 'Fresh Milk 1L',
        category: 'Dairy',
        basePrice: 150,
        aisle: '1',
        shelf: 'A',
      }),
    });
    assert.ok(prodMilk.status === 200 || prodMilk.status === 201);
    const milkProductId = prodMilk.data.product?.id ?? prodMilk.data.id;
    assert.ok(milkProductId, 'Expected milk product ID from /api/owner/products');

    const prodBread = await api('/api/owner/products', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        barcode: bcBread,
        barcodeFormat: 'EAN_13',
        name: 'Brown Bread 400g',
        category: 'Bakery',
        basePrice: 100,
        aisle: '2',
        shelf: 'B',
      }),
    });
    assert.ok(prodBread.status === 200 || prodBread.status === 201);

    // Register Shoppers
    const shopper1 = await registerAndLoginShopper('Wanjiku Kamau', 'wanjiku@example.com', '+254744111001', '198.51.100.21');
    const shopper2 = await registerAndLoginShopper('Brian Ochieng', 'brian@example.com', '+254744111002', '198.51.100.22');
    const shopper3 = await registerAndLoginShopper('Faith Njeri', 'faith@example.com', '+254744111003', '198.51.100.23');

    // ---------------------------------------------------------
    // PART B: Feature 1 — Missing-Barcode Report
    // ---------------------------------------------------------
    await check('Missing-barcode report rejects invalid barcodes, >200 char notes, and spoofed branchId', async () => {
      const sel = await api('/api/shopper/select-branch', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({ branchId: branchA1Id }),
      });
      assert.equal(sel.status, 200);

      // Invalid check-digit EAN-13
      const badBc = await api('/api/shopper/missing-barcode-report', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({ barcode: '6161100009999', branchId: branchA1Id }),
      });
      assert.equal(badBc.status, 400);

      // Over 200 chars note
      const validMissing1 = makeEan13('616220000101');
      const longNote = 'x'.repeat(201);
      const longRes = await api('/api/shopper/missing-barcode-report', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({ barcode: validMissing1, branchId: branchA1Id, note: longNote }),
      });
      assert.equal(longRes.status, 400);

      // Spoofed branchId (Shopper 1 has Branch A1 active, tries to submit for Branch B1)
      const spoofRes = await api('/api/shopper/missing-barcode-report', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({ barcode: validMissing1, branchId: branchB1Id, note: 'Yogurt' }),
      });
      assert.equal(spoofRes.status, 403);
    });

    const missingBarcode1 = makeEan13('616220000101');
    const missingBarcode2 = makeEan13('616220000202');
    const missingBarcode3 = makeEan13('616220000303');

    await check('Missing-barcode report merges repeats, enforces isolation, and auto-resolves', async () => {
      // Two reports for missingBarcode1 from Shopper 1 & Shopper 2 at Branch A1
      const r1 = await api('/api/shopper/missing-barcode-report', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({ barcode: missingBarcode1, branchId: branchA1Id, note: '<b>Mango Juice 500ml</b>' }),
      });
      assert.equal(r1.status, 201);
      assert.equal(r1.data.occurrenceCount, 1);

      await api('/api/shopper/select-branch', {
        method: 'POST',
        token: shopper2.token,
        headers: { 'x-forwarded-for': '198.51.100.22' },
        body: JSON.stringify({ branchId: branchA1Id }),
      });
      const r2 = await api('/api/shopper/missing-barcode-report', {
        method: 'POST',
        token: shopper2.token,
        headers: { 'x-forwarded-for': '198.51.100.22' },
        body: JSON.stringify({ barcode: missingBarcode1, branchId: branchA1Id, note: 'Near drinks aisle' }),
      });
      assert.equal(r2.status, 201);
      assert.equal(r2.data.occurrenceCount, 2);
      assert.equal(r1.data.reportId, r2.data.reportId, 'Repeats must merge into one row per barcode & branch');

      // RBAC: Shopper cannot read owner issues, Owner B cannot read Owner A issues
      const shopperIssues = await api('/api/owner/issues', { token: shopper1.token });
      assert.equal(shopperIssues.status, 403);
      const ownerBIssues = await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerBToken });
      assert.equal(ownerBIssues.status, 403);

      // Owner A sees merged report in Branch A1 with sanitized notes (not in Branch A2)
      const ownerA1Issues = await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerAToken });
      assert.equal(ownerA1Issues.status, 200);
      const foundIss = ownerA1Issues.data.issues.find((i: any) => i.barcode === missingBarcode1);
      assert.ok(foundIss);
      assert.equal(foundIss.issueType, 'missing_barcode_report');
      assert.equal(foundIss.occurrenceCount, 2);
      assert.equal(foundIss.notes.length, 2);
      assert.ok(!foundIss.notes[0].text.includes('<b>'), 'HTML tags must be stripped from notes');

      const ownerA2Issues = await api(`/api/owner/issues?branchId=${branchA2Id}`, { token: ownerAToken });
      assert.ok(!ownerA2Issues.data.issues.some((i: any) => i.barcode === missingBarcode1));

      // Admin metrics shows aggregate counts only, zero shopper PII
      const adminMetrics = await api('/api/admin/metrics', { token: adminToken });
      assert.equal(adminMetrics.status, 200);
      assert.ok(adminMetrics.data.missingBarcodeReportsCount >= 1);
      assert.ok(adminMetrics.data.unresolvedMissingBarcodeReportsCount >= 1);
      assert.ok(!JSON.stringify(adminMetrics.data).includes('wanjiku@example.com'));

      // Adding product auto-resolves the open missing-barcode report
      const addResolvedProd = await api('/api/owner/products', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          barcode: missingBarcode1,
          barcodeFormat: 'EAN_13',
          name: 'Mango Juice 500ml',
          category: 'Beverages',
          basePrice: 120,
          aisle: '4',
          shelf: 'C',
        }),
      });
      assert.ok(addResolvedProd.status === 200 || addResolvedProd.status === 201);

      const afterAddIssues = await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerAToken });
      assert.ok(
        !afterAddIssues.data.issues.some((i: any) => i.barcode === missingBarcode1 && i.issueType === 'missing_barcode_report'),
        'Adding product must auto-resolve missing-barcode report'
      );

      // Report missingBarcode2 & test "Already added"; missingBarcode3 & test "Dismiss"
      const r3 = await api('/api/shopper/missing-barcode-report', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({ barcode: missingBarcode2, branchId: branchA1Id }),
      });
      assert.equal(r3.status, 201);
      const alreadyRes = await api('/api/owner/issues/already-added', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({ issueId: r3.data.reportId }),
      });
      assert.equal(alreadyRes.status, 200);

      const r4 = await api('/api/shopper/missing-barcode-report', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({ barcode: missingBarcode3, branchId: branchA1Id }),
      });
      assert.equal(r4.status, 201);
      const dismissRes = await api('/api/owner/issues/dismiss', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({ issueId: r4.data.reportId }),
      });
      assert.equal(dismissRes.status, 200);

      const afterActions = await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerAToken });
      assert.ok(!afterActions.data.issues.some((i: any) => i.barcode === missingBarcode2));
      assert.ok(!afterActions.data.issues.some((i: any) => i.barcode === missingBarcode3));
    });

    await check('Missing-barcode report rate limiter blocks after 20/day for a single shopper/IP', async () => {
      const rateShopper = await registerAndLoginShopper('Rate Tester', 'rate-mb@example.com', '+254744111099', '198.51.100.99');
      await api('/api/shopper/select-branch', {
        method: 'POST',
        token: rateShopper.token,
        headers: { 'x-forwarded-for': '198.51.100.99' },
        body: JSON.stringify({ branchId: branchA1Id }),
      });
      const rateBc = makeEan13('616330000101');
      for (let i = 0; i < 20; i++) {
        const res = await api('/api/shopper/missing-barcode-report', {
          method: 'POST',
          token: rateShopper.token,
          headers: { 'x-forwarded-for': '198.51.100.99' },
          body: JSON.stringify({ barcode: rateBc, branchId: branchA1Id }),
        });
        assert.equal(res.status, 201, `Expected 201 on attempt ${i + 1}, got ${res.status}`);
      }
      const blocked = await api('/api/shopper/missing-barcode-report', {
        method: 'POST',
        token: rateShopper.token,
        headers: { 'x-forwarded-for': '198.51.100.99' },
        body: JSON.stringify({ barcode: rateBc, branchId: branchA1Id }),
      });
      assert.equal(blocked.status, 429);
    });

    // ---------------------------------------------------------
    // PART C: Feature 2 — Coupons & Promo Codes
    // ---------------------------------------------------------
    const now = Date.now();
    const startOk = new Date(now - 3600_000).toISOString();
    const endOk = new Date(now + 7 * 86400_000).toISOString();
    const endExpired = new Date(now - 60_000).toISOString();
    const startPast = new Date(now - 2 * 86400_000).toISOString();

    let couponSave10Id = '';
    let couponFlat50Id = '';
    let couponPts40Id = '';
    let couponMilk20Id = '';

    await check('Owner coupon CRUD enforces RBAC (staff blocked, cross-store blocked) & validates codes', async () => {
      // Staff blocked from coupon management
      const staffCreate = await api('/api/owner/coupons', {
        method: 'POST',
        token: staffToken,
        body: JSON.stringify({
          code: 'STAFF1',
          titleEn: 'Staff test',
          titleSw: 'Jaribio',
          type: 'percent_cart',
          value: 10,
          startDate: startOk,
          endDate: endOk,
        }),
      });
      assert.equal(staffCreate.status, 403);

      const staffList = await api('/api/owner/coupons', { token: staffToken });
      assert.equal(staffList.status, 403);

      // Invalid code format rejected
      const badCode = await api('/api/owner/coupons', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          code: 'BAD-!',
          titleEn: 'Bad',
          titleSw: 'Mbaya',
          type: 'percent_cart',
          value: 10,
          startDate: startOk,
          endDate: endOk,
        }),
      });
      assert.equal(badCode.status, 400);

      // Create SAVE10 (10% off cart, min KES 200, max 2 uses total, 1 per shopper)
      const c1 = await api('/api/owner/coupons', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          code: 'save10',
          titleEn: '10% Off Entire Basket',
          titleSw: 'Punguzo la 10% kwa Toroli',
          type: 'percent_cart',
          value: 10,
          minCartTotalKes: 200,
          startDate: startOk,
          endDate: endOk,
          maxTotalUses: 2,
          maxUsesPerShopper: 1,
          hiddenCodeOnly: false,
        }),
      });
      assert.equal(c1.status, 201);
      couponSave10Id = c1.data.id;
      assert.equal(c1.data.code, 'SAVE10');

      // Owner B cannot edit or delete Owner A's coupon
      const crossEdit = await api(`/api/owner/coupons/${couponSave10Id}`, {
        method: 'PUT',
        token: ownerBToken,
        body: JSON.stringify({ status: 'paused' }),
      });
      assert.equal(crossEdit.status, 403);

      // Branch-specific FLAT50 (Branch A1 only)
      const c2 = await api('/api/owner/coupons', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          code: 'FLAT50',
          titleEn: 'KES 50 Off Kilimani',
          titleSw: 'Punguzo la KES 50 Kilimani',
          type: 'fixed_kes_cart',
          value: 50,
          branchIds: [branchA1Id],
          minCartTotalKes: 0,
          startDate: startOk,
          endDate: endOk,
          hiddenCodeOnly: false,
        }),
      });
      assert.equal(c2.status, 201);
      couponFlat50Id = c2.data.id;

      // Secret Bonus Points PTS40 (hiddenCodeOnly: true)
      const c3 = await api('/api/owner/coupons', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          code: 'PTS40',
          titleEn: '40 Bonus Loyalty Points',
          titleSw: 'Pointi 40 za Ziada',
          type: 'bonus_points',
          value: 40,
          minCartTotalKes: 0,
          startDate: startOk,
          endDate: endOk,
          hiddenCodeOnly: true,
        }),
      });
      assert.equal(c3.status, 201);
      couponPts40Id = c3.data.id;

      // Target product MILK20 (20% off Milk)
      const c4 = await api('/api/owner/coupons', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          code: 'MILK20',
          titleEn: '20% Off Milk',
          titleSw: 'Punguzo 20% Maziwa',
          type: 'percent_product',
          value: 20,
          targetProductId: milkProductId,
          startDate: startOk,
          endDate: endOk,
        }),
      });
      assert.equal(c4.status, 201);
      couponMilk20Id = c4.data.id;

      // Expired & Paused coupons
      await api('/api/owner/coupons', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          code: 'OLD2025',
          titleEn: 'Expired',
          titleSw: 'Imekwisha',
          type: 'percent_cart',
          value: 15,
          startDate: startPast,
          endDate: endExpired,
        }),
      });
      const pausedCreate = await api('/api/owner/coupons', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          code: 'PAUSE99',
          titleEn: 'Paused deal',
          titleSw: 'Imesimamishwa',
          type: 'percent_cart',
          value: 15,
          startDate: startOk,
          endDate: endOk,
        }),
      });
      await api(`/api/owner/coupons/${pausedCreate.data.id}`, {
        method: 'PUT',
        token: ownerAToken,
        body: JSON.stringify({ status: 'paused' }),
      });

      // Public branch coupon listing excludes hiddenCodeOnly, expired, paused, and other-branch coupons
      const listA1 = await api(`/api/shopper/coupons?branchId=${branchA1Id}`);
      assert.equal(listA1.status, 200);
      const codesA1 = listA1.data.map((c: any) => c.code);
      assert.ok(codesA1.includes('SAVE10'));
      assert.ok(codesA1.includes('FLAT50'));
      assert.ok(codesA1.includes('MILK20'));
      assert.ok(!codesA1.includes('PTS40'), 'hiddenCodeOnly coupon must NOT appear in public Deals');
      assert.ok(!codesA1.includes('OLD2025'));
      assert.ok(!codesA1.includes('PAUSE99'));

      const listA2 = await api(`/api/shopper/coupons?branchId=${branchA2Id}`);
      const codesA2 = listA2.data.map((c: any) => c.code);
      assert.ok(codesA2.includes('SAVE10'));
      assert.ok(!codesA2.includes('FLAT50'), 'Branch A1-only coupon must NOT appear in Branch A2');
    });

    await check('Shopper coupon apply/remove/recalculate, generic error across all failure modes, & rate limit', async () => {
      // Cart in Branch A1 with 1 Bread (KES 100 -> below SAVE10 minCartTotalKes 200)
      const cInit = await api(`/api/shopper/cart?branchId=${branchA1Id}`, { token: shopper1.token });
      const cartId = cInit.data.id;

      await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: bcBread, quantity: 1, cartId }),
      });

      // Below minimum spend, unknown code, expired, paused, wrong target product -> ALL identical generic error
      for (const badAttempt of ['SAVE10', 'UNKNOWN99', 'OLD2025', 'PAUSE99', 'MILK20']) {
        const res = await api('/api/shopper/cart/coupon', {
          method: 'POST',
          token: shopper1.token,
          headers: { 'x-forwarded-for': '198.51.100.31' },
          body: JSON.stringify({ cartId, code: badAttempt }),
        });
        assert.equal(res.status, 400, `Expected 400 for ${badAttempt}`);
        assert.equal(res.data.error, "This code can't be used", `Must return generic error for ${badAttempt}`);
      }

      // Add 1 Milk (KES 150) -> total now 250 (>= 200)
      const withMilk = await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: bcMilk, quantity: 1, cartId }),
      });
      assert.equal(withMilk.data.finalTotal, 250);

      // Apply MILK20 -> 20% of 150 = KES 30 off -> finalTotal 220
      const milkApplied = await api('/api/shopper/cart/coupon', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.31' },
        body: JSON.stringify({ cartId, code: 'MILK20' }),
      });
      assert.equal(milkApplied.status, 200);
      assert.equal(milkApplied.data.couponDiscountKes, 30);
      assert.equal(milkApplied.data.finalTotal, 220);

      // Add 1 more Milk (now 2x150 = 300 Milk + 100 Bread = 400) -> recalculates coupon automatically to 60 off
      const milkAdded = await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: bcMilk, quantity: 1, cartId }),
      });
      assert.equal(milkAdded.data.couponDiscountKes, 60);
      assert.equal(milkAdded.data.finalTotal, 340);

      // Remove coupon -> restores 400
      const removed = await api('/api/shopper/cart/coupon', {
        method: 'DELETE',
        token: shopper1.token,
        body: JSON.stringify({ cartId }),
      });
      assert.equal(removed.status, 200);
      assert.equal(removed.data.appliedCouponCode, null);
      assert.equal(removed.data.finalTotal, 400);

      // Apply SAVE10 -> 10% of 400 = KES 40 off -> finalTotal 360
      const saveApplied = await api('/api/shopper/cart/coupon', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.31' },
        body: JSON.stringify({ cartId, code: 'SAVE10' }),
      });
      assert.equal(saveApplied.status, 200);
      assert.equal(saveApplied.data.couponDiscountKes, 40);
      assert.equal(saveApplied.data.finalTotal, 360);

      // Coupon stats must NOT increment until cashier verifies
      const ownerCouponsBefore = await api('/api/owner/coupons', { token: ownerAToken });
      const saveStatsBefore = ownerCouponsBefore.data.find((c: any) => c.id === couponSave10Id);
      assert.equal(saveStatsBefore.usedCount, 0);

      // Finish cart & Cashier Verify + Complete
      const fin = await api('/api/shopper/cart/finish', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ cartId }),
      });
      assert.equal(fin.status, 200);
      assert.equal(fin.data.summary.appliedCouponCode, 'SAVE10');
      assert.equal(fin.data.summary.couponDiscountKes, 40);

      const verifyRes = await api('/api/cashier/verify', {
        method: 'POST',
        token: staffToken,
        body: JSON.stringify({ cartId }),
      });
      assert.equal(verifyRes.status, 200);
      const completeRes = await api('/api/cashier/complete', {
        method: 'POST',
        token: staffToken,
        body: JSON.stringify({ cartId }),
      });
      assert.equal(completeRes.status, 200);

      // Now SAVE10 stats incremented once
      const ownerCouponsAfter = await api('/api/owner/coupons', { token: ownerAToken });
      const saveStatsAfter = ownerCouponsAfter.data.find((c: any) => c.id === couponSave10Id);
      assert.equal(saveStatsAfter.usedCount, 1);
      assert.equal(saveStatsAfter.totalSavingKes, 40);

      // Shopper 1 tries SAVE10 again on new cart -> blocked (maxUsesPerShopper = 1) with generic error
      const newCart = await api('/api/shopper/cart/new', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ branchId: branchA1Id }),
      });
      await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: bcMilk, quantity: 2, cartId: newCart.data.id }),
      });
      const reuseAttempt = await api('/api/shopper/cart/coupon', {
        method: 'POST',
        token: shopper1.token,
        headers: { 'x-forwarded-for': '198.51.100.32' },
        body: JSON.stringify({ cartId: newCart.data.id, code: 'SAVE10' }),
      });
      assert.equal(reuseAttempt.status, 400);
      assert.equal(reuseAttempt.data.error, "This code can't be used");

      // Rate-limit check on a dedicated shopper/IP
      const rateCouponShopper = await registerAndLoginShopper('Coupon Rater', 'rate-cp@example.com', '+254744111088', '198.51.100.88');
      const rcCart = await api(`/api/shopper/cart?branchId=${branchA1Id}`, { token: rateCouponShopper.token });
      for (let i = 0; i < 12; i++) {
        const res = await api('/api/shopper/cart/coupon', {
          method: 'POST',
          token: rateCouponShopper.token,
          headers: { 'x-forwarded-for': '198.51.100.88' },
          body: JSON.stringify({ cartId: rcCart.data.id, code: 'NOPE' }),
        });
        assert.equal(res.status, 400);
      }
      const blockedCoupon = await api('/api/shopper/cart/coupon', {
        method: 'POST',
        token: rateCouponShopper.token,
        headers: { 'x-forwarded-for': '198.51.100.88' },
        body: JSON.stringify({ cartId: rcCart.data.id, code: 'NOPE' }),
      });
      assert.equal(blockedCoupon.status, 429);
    });

    await check('Bonus points coupon & Admin pause/reversal reverse stats and log audit events', async () => {
      // Shopper 2 adds Milk (KES 150) & applies secret PTS40 coupon
      const s2Cart = await api('/api/shopper/cart/new', {
        method: 'POST',
        token: shopper2.token,
        body: JSON.stringify({ branchId: branchA1Id }),
      });
      const c2Id = s2Cart.data.id;
      await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper2.token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: bcMilk, quantity: 1, cartId: c2Id }),
      });
      const applyPts = await api('/api/shopper/cart/coupon', {
        method: 'POST',
        token: shopper2.token,
        headers: { 'x-forwarded-for': '198.51.100.41' },
        body: JSON.stringify({ cartId: c2Id, code: 'PTS40' }),
      });
      assert.equal(applyPts.status, 200);
      assert.equal(applyPts.data.couponBonusPoints, 40);

      await api('/api/shopper/cart/finish', {
        method: 'POST',
        token: shopper2.token,
        body: JSON.stringify({ cartId: c2Id }),
      });
      const v2 = await api('/api/cashier/verify', {
        method: 'POST',
        token: staffToken,
        body: JSON.stringify({ cartId: c2Id }),
      });
      assert.equal(v2.status, 200);
      assert.ok(v2.data.loyaltyPointsEarned >= 40, 'Should include 40 bonus points from PTS40');

      // Admin reverses loyalty points -> coupon redemption stats must reverse too
      const revRes = await api(`/api/admin/carts/${c2Id}/reverse-points`, {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({ reason: 'Audit test reversal' }),
      });
      assert.equal(revRes.status, 200);

      const adminCoupons = await api('/api/admin/coupons', { token: adminToken });
      assert.equal(adminCoupons.status, 200);
      const ptsCoupon = adminCoupons.data.coupons.find((c: any) => c.id === couponPts40Id);
      assert.equal(ptsCoupon.usedCount, 0, 'Reversal must decrement coupon usedCount');
      assert.equal(ptsCoupon.totalBonusPointsGiven, 0, 'Reversal must decrement bonus points total');

      // Admin pauses FLAT50 with reason
      const pauseRes = await api(`/api/admin/coupons/${couponFlat50Id}/pause`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ status: 'paused', reason: 'Promo review' }),
      });
      assert.equal(pauseRes.status, 200);
      assert.equal(pauseRes.data.status, 'paused');

      // Audit logs record admin pause
      const logs = await api('/api/audit-logs', { token: adminToken });
      assert.ok(
        logs.data.some((l: any) => l.action === 'ADMIN_COUPON_PAUSED' && l.entityId === couponFlat50Id),
        'Audit logs must record ADMIN_COUPON_PAUSED'
      );
    });

    // ---------------------------------------------------------
    // PART D: Feature 3 — Shared Family Cart
    // ---------------------------------------------------------
    await check('Shared Family Cart: guest blocked, invite/join max 5, PII stripped, ownership guards, & owner-only points', async () => {
      // Guest rejected on share and join
      const guestCart = await api(`/api/shopper/cart?branchId=${branchA1Id}`, {
        headers: { 'x-guest-id': 'g_test_shared' },
      });
      const guestShare = await api(`/api/shopper/cart/${guestCart.data.id}/share`, {
        method: 'POST',
        headers: { 'x-guest-id': 'g_test_shared' },
      });
      assert.equal(guestShare.status, 401);

      const guestJoin = await api('/api/shopper/cart/join', {
        method: 'POST',
        headers: { 'x-guest-id': 'g_test_shared' },
        body: JSON.stringify({ inviteCode: 'FAM-123456' }),
      });
      assert.equal(guestJoin.status, 401);

      // Shopper 1 starts fresh cart at Branch A1 and creates 2-hour share invite
      const ownerCartRes = await api('/api/shopper/cart/new', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ branchId: branchA1Id }),
      });
      const sharedCartId = ownerCartRes.data.id;

      await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: bcMilk, quantity: 1, cartId: sharedCartId }),
      });

      const shareRes = await api(`/api/shopper/cart/${sharedCartId}/share`, {
        method: 'POST',
        token: shopper1.token,
      });
      assert.equal(shareRes.status, 200);
      const inviteCode = shareRes.data.inviteCode;
      assert.ok(inviteCode && inviteCode.startsWith('FAM-'));

      // Shopper 2 joins from another branch or clean state
      const join2 = await api('/api/shopper/cart/join', {
        method: 'POST',
        token: shopper2.token,
        headers: { 'x-forwarded-for': '198.51.100.52' },
        body: JSON.stringify({ inviteCode }),
      });
      assert.equal(join2.status, 200);
      assert.equal(join2.data.cart.id, sharedCartId);
      assert.equal(join2.data.cart.isSharedCart, true);
      assert.equal(join2.data.cart.isCartOwner, false);
      // Privacy check: Shopper 2 must NOT see Shopper 1's phone, email, or full name
      assert.equal(join2.data.cart.shopperPhone, '', 'Non-owner must never receive owner phone');
      assert.equal(join2.data.cart.shopperName, 'Wanjiku', 'Owner name must be first-name only to members');
      assert.ok(!JSON.stringify(join2.data.cart).includes('wanjiku@example.com'));
      assert.ok(!JSON.stringify(join2.data.cart).includes('+254744111001'));

      // Non-member Shopper 3 cannot access the shared cart
      const nonMemberRead = await api(`/api/shopper/cart?cartId=${sharedCartId}`, {
        token: shopper3.token,
      });
      assert.equal(nonMemberRead.status, 403);

      // Shopper 2 adds Bread to the shared cart
      const addByS2 = await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopper2.token,
        body: JSON.stringify({ branchId: branchA1Id, barcode: bcBread, quantity: 2, cartId: sharedCartId }),
      });
      assert.equal(addByS2.status, 200);
      const milkItem = addByS2.data.items.find((i: any) => i.barcode === bcMilk);
      const breadItem = addByS2.data.items.find((i: any) => i.barcode === bcBread);
      assert.equal(milkItem.addedByName, 'Wanjiku');
      assert.equal(breadItem.addedByName, 'Brian');

      // Shopper 2 can edit own item (Bread), blocked (403) from editing Shopper 1's item (Milk)
      const s2EditOwn = await api('/api/shopper/cart/quantity', {
        method: 'PUT',
        token: shopper2.token,
        body: JSON.stringify({ cartId: sharedCartId, itemId: breadItem.id, quantity: 3 }),
      });
      assert.equal(s2EditOwn.status, 200);

      const s2EditOther = await api('/api/shopper/cart/quantity', {
        method: 'PUT',
        token: shopper2.token,
        body: JSON.stringify({ cartId: sharedCartId, itemId: milkItem.id, quantity: 5 }),
      });
      assert.equal(s2EditOther.status, 403);

      // Member blocked from changing budget, clearing, or finishing cart
      const s2Budget = await api('/api/shopper/cart/budget', {
        method: 'POST',
        token: shopper2.token,
        body: JSON.stringify({ cartId: sharedCartId, budgetLimit: 500 }),
      });
      assert.equal(s2Budget.status, 403);

      const s2Finish = await api('/api/shopper/cart/finish', {
        method: 'POST',
        token: shopper2.token,
        body: JSON.stringify({ cartId: sharedCartId }),
      });
      assert.equal(s2Finish.status, 403);

      const s2Clear = await api(`/api/shopper/cart/${sharedCartId}`, {
        method: 'DELETE',
        token: shopper2.token,
      });
      assert.equal(s2Clear.status, 403);

      // Test max 5 members cap (currently 2: Shopper 1 & Shopper 2 -> add 3 more -> 6th rejected)
      const s3 = shopper3;
      const s4 = await registerAndLoginShopper('Kiprop Too', 'kiprop@example.com', '+254744111004', '198.51.100.54');
      const s5 = await registerAndLoginShopper('Zainab Ali', 'zainab@example.com', '+254744111005', '198.51.100.55');
      const s6 = await registerAndLoginShopper('David Mwangi', 'david@example.com', '+254744111006', '198.51.100.56');

      for (const [idx, sp] of [s3, s4, s5].entries()) {
        const jRes = await api('/api/shopper/cart/join', {
          method: 'POST',
          token: sp.token,
          headers: { 'x-forwarded-for': `198.51.100.${60 + idx}` },
          body: JSON.stringify({ inviteCode }),
        });
        assert.equal(jRes.status, 200, `Member #${idx + 3} should join cleanly`);
      }

      const sixthRejected = await api('/api/shopper/cart/join', {
        method: 'POST',
        token: s6.token,
        headers: { 'x-forwarded-for': '198.51.100.65' },
        body: JSON.stringify({ inviteCode }),
      });
      assert.equal(sixthRejected.status, 400, '6th member must be rejected when cart already has 5 shoppers');

      // Member s5 leaves, owner finishes cart -> summary includes breakdown; points go ONLY to owner
      const leaveRes = await api(`/api/shopper/cart/${sharedCartId}/leave`, {
        method: 'POST',
        token: s5.token,
      });
      assert.equal(leaveRes.status, 200);

      const s2LoyaltyBefore = await api('/api/shopper/loyalty-points', { token: shopper2.token });
      const s1LoyaltyBefore = await api('/api/shopper/loyalty-points', { token: shopper1.token });

      // Total is 1*150 (Milk) + 3*100 (Bread) = 450; apply SAVE10 (shopper 2 already didn't use SAVE10, owner already used it, so let's skip coupon here)
      const ownerFinish = await api('/api/shopper/cart/finish', {
        method: 'POST',
        token: shopper1.token,
        body: JSON.stringify({ cartId: sharedCartId }),
      });
      assert.equal(ownerFinish.status, 200);
      assert.equal(ownerFinish.data.summary.isSharedCart, true);
      assert.ok(Array.isArray(ownerFinish.data.summary.memberItemBreakdown));
      const wBreakdown = ownerFinish.data.summary.memberItemBreakdown.find((b: any) => b.name === 'Wanjiku');
      const bBreakdown = ownerFinish.data.summary.memberItemBreakdown.find((b: any) => b.name === 'Brian');
      assert.equal(wBreakdown?.itemCount, 1);
      assert.equal(bBreakdown?.itemCount, 3);

      // Joining a closed cart must fail
      const joinClosed = await api('/api/shopper/cart/join', {
        method: 'POST',
        token: s6.token,
        headers: { 'x-forwarded-for': '198.51.100.66' },
        body: JSON.stringify({ inviteCode }),
      });
      assert.equal(joinClosed.status, 400);

      // Cashier verifies & completes shared cart
      const vShared = await api('/api/cashier/verify', {
        method: 'POST',
        token: staffToken,
        body: JSON.stringify({ cartId: sharedCartId }),
      });
      assert.equal(vShared.status, 200);
      assert.ok(vShared.data.loyaltyPointsEarned > 0);

      const cShared = await api('/api/cashier/complete', {
        method: 'POST',
        token: staffToken,
        body: JSON.stringify({ cartId: sharedCartId }),
      });
      assert.equal(cShared.status, 200);

      const s1LoyaltyAfter = await api('/api/shopper/loyalty-points', { token: shopper1.token });
      const s2LoyaltyAfter = await api('/api/shopper/loyalty-points', { token: shopper2.token });
      assert.ok(s1LoyaltyAfter.data.totalPoints > s1LoyaltyBefore.data.totalPoints, 'Cart owner must earn loyalty points');
      assert.equal(s2LoyaltyAfter.data.totalPoints, s2LoyaltyBefore.data.totalPoints, 'Joined member must earn 0 points from shared cart');

      // Shared cart join rate-limit test
      const rateJoinShopper = await registerAndLoginShopper('Join Rater', 'rate-join@example.com', '+254744111077', '198.51.100.77');
      for (let i = 0; i < 12; i++) {
        const jr = await api('/api/shopper/cart/join', {
          method: 'POST',
          token: rateJoinShopper.token,
          headers: { 'x-forwarded-for': '198.51.100.77' },
          body: JSON.stringify({ inviteCode: 'FAM-000000' }),
        });
        assert.equal(jr.status, 400);
      }
      const blockedJoin = await api('/api/shopper/cart/join', {
        method: 'POST',
        token: rateJoinShopper.token,
        headers: { 'x-forwarded-for': '198.51.100.77' },
        body: JSON.stringify({ inviteCode: 'FAM-000000' }),
      });
      assert.equal(blockedJoin.status, 429);
    });

    console.log('\n[features-test] All checks passed!');
  } finally {
    killProc(serverProc);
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
  killProc(serverProc);
  process.exit(1);
});
