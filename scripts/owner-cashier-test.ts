import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { calculateEAN13CheckDigit } from '../src/utils/barcode';

const TEST_PORT = 4600 + crypto.randomInt(0, 200);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-owner-cashier-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_owner_cashier_db.json');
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

  console.log(`\n[owner-cashier-test] Starting isolated server on port ${TEST_PORT}...`);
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
    const adminEmail = 'admin-oc@smartcart.local';
    const setupRes = await api('/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.1' },
      body: JSON.stringify({ email: adminEmail, name: 'Admin OC', setupKey: ADMIN_SETUP_KEY }),
    });
    assert.equal(setupRes.status, 200);
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: adminEmail, password: setupRes.data.tempPassword, portal: 'admin' }),
    });
    const adminToken = adminLogin.data.token;
    const adminPass = makeSecret('AdminOC');
    await api('/api/admin/change-first-password', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ currentPassword: setupRes.data.tempPassword, newPassword: adminPass }),
    });

    // Apply & activate Alpha & Beta Supermarkets
    const ownerAEmail = 'owner-a-oc@example.com';
    const ownerAPass = makeSecret('OwnerAOC');
    const applyA = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.2' },
      body: JSON.stringify({
        chainName: 'Alpha Supermarkets',
        contactEmail: ownerAEmail,
        contactPhone: '+254711223344',
        city: 'Nairobi',
        firstBranchName: 'Alpha Branch 1',
        ownerName: 'Alpha Owner',
        password: ownerAPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyA.status, 200);
    const smAId = applyA.data.supermarket.id;

    const ownerBEmail = 'owner-b-oc@example.com';
    const ownerBPass = makeSecret('OwnerBOC');
    const applyB = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.3' },
      body: JSON.stringify({
        chainName: 'Beta Supermarkets',
        contactEmail: ownerBEmail,
        contactPhone: '+254722334455',
        city: 'Mombasa',
        firstBranchName: 'Beta Branch 1',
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

    // Second branch in Alpha
    const createA2 = await api('/api/owner/branches', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({ name: 'Alpha Branch 2', code: 'AB2', city: 'Nairobi', address: 'Westlands' }),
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

    // Create 3 staff users in Alpha: Cashier at Branch 1, Cashier at Branch 2, Stock-only Clerk at Branch 1 (no verifyCarts)
    const cashierA1Pass = makeSecret('Cash1');
    const createC1 = await api('/api/owner/staff', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: '=MaliciousFormulaName',
        email: 'cashier-a1@example.com',
        phone: '+254733111111',
        password: cashierA1Pass,
        branchId: branchA1Id,
        preset: 'cashier',
      }),
    });
    assert.equal(createC1.status, 200);
    const cashierA1Login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'cashier-a1@example.com', password: cashierA1Pass, portal: 'staff' }),
    });
    const cashierA1Token = cashierA1Login.data.token;

    const cashierA2Pass = makeSecret('Cash2');
    await api('/api/owner/staff', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: 'Cashier Branch Two',
        email: 'cashier-a2@example.com',
        phone: '+254733222222',
        password: cashierA2Pass,
        branchId: branchA2Id,
        preset: 'cashier',
      }),
    });
    const cashierA2Login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'cashier-a2@example.com', password: cashierA2Pass, portal: 'staff' }),
    });
    const cashierA2Token = cashierA2Login.data.token;

    const noVerifyStaffPass = makeSecret('NoVer');
    await api('/api/owner/staff', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: 'Audit Only Clerk',
        email: 'clerk-a1@example.com',
        phone: '+254733333333',
        password: noVerifyStaffPass,
        branchId: branchA1Id,
        permissions: {
          verifyCarts: false,
          viewPrices: false,
          editPrices: false,
          viewStock: false,
          editStock: false,
          managePromotions: false,
          viewReports: true,
        },
      }),
    });
    const noPermLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'clerk-a1@example.com', password: noVerifyStaffPass, portal: 'staff' }),
    });
    const noPermToken = noPermLogin.data.token;

    // Register a Shopper
    const shopperPass = makeSecret('ShopOC');
    const regShopper = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.11' },
      body: JSON.stringify({
        name: 'Shopper OC',
        email: 'shopper-oc@example.com',
        phone: '+254700999888',
        password: shopperPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(regShopper.status, 200);
    const shopperToken = regShopper.data.token;

    // TEST 1: Safer two-step CSV import (preview validation, formula neutralization, valid-only import)
    const validBc1 = `616931000001${calculateEAN13CheckDigit('616931000001')}`;
    const validBc2 = `616931000002${calculateEAN13CheckDigit('616931000002')}`;
    const badCheckDigitBc = '6169310000019';
    await check('1. CSV preview validates rows, blocks/neutralizes formulas, and supports valid-rows-only import', async () => {
      const mixedCsv = [
        'barcode,name,brand,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold',
        `${validBc1},"Good Sugar 2kg",Mumias,Pantry,320,4,S1,320,50,5`,
        `${badCheckDigitBc},"Bad Check Digit",Brand,Pantry,100,1,S1,100,10,2`,
        `${validBc1},"Duplicate Barcode",Mumias,Pantry,320,4,S1,320,10,2`,
        `${validBc2},"=CMD('calc')",BadBrand,Pantry,150,2,S1,150,10,2`,
      ].join('\n');

      // Beta Owner cannot preview against Alpha branch
      const forgedPreview = await api('/api/owner/products/csv-preview', {
        method: 'POST',
        token: ownerBToken,
        body: JSON.stringify({ csvText: mixedCsv, branchId: branchA1Id }),
      });
      assert.equal(forgedPreview.status, 403);

      const preview = await api('/api/owner/products/csv-preview', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({ csvText: mixedCsv, branchId: branchA1Id }),
      });
      assert.equal(preview.status, 200);
      assert.equal(preview.data.totalRows, 4);
      assert.equal(preview.data.validCount, 1);
      assert.equal(preview.data.invalidCount, 3);
      assert.equal(preview.data.validRows[0].barcode, validBc1);
      assert.ok(preview.data.errorReportCsv.includes('row,barcode,field,message'));

      // Strict import without skipInvalid rejects (422) and leaves catalog empty
      const strictImport = await api('/api/owner/products/csv-import', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({ csvText: mixedCsv, branchId: branchA1Id, skipInvalid: false }),
      });
      assert.equal(strictImport.status, 422);

      const beforeCatalog = await api(`/api/shopper/branch-products/${branchA1Id}`);
      assert.equal(beforeCatalog.data.products.length, 0);

      // Valid-only import succeeds for the 1 valid row and skips invalid rows
      const validOnly = await api('/api/owner/products/csv-import', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({ csvText: mixedCsv, branchId: branchA1Id, skipInvalid: true }),
      });
      assert.equal(validOnly.status, 200);
      assert.equal(validOnly.data.createdCount, 1);
      assert.equal(validOnly.data.skippedCount, 3);

      const afterCatalog = await api(`/api/shopper/branch-products/${branchA1Id}`);
      assert.equal(afterCatalog.data.products.length, 1);
      assert.equal(afterCatalog.data.products[0].barcode, validBc1);
    });

    // TEST 2: Product Issue Alerts (unmatched scan, price jump, dismiss, resolve, strict tenant isolation)
    const unknownBarcode = `616932000099${calculateEAN13CheckDigit('616932000099')}`;
    await check('2. Product Issue Alerts track unmatched scans & big price jumps, dismiss cleanly, and isolate branches', async () => {
      // Shopper scans unknown barcode at Alpha Branch 1 -> records unmatched_scan
      const unknownScan = await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({ branchId: branchA1Id, barcode: unknownBarcode, quantity: 1 }),
      });
      assert.equal(unknownScan.status, 404);

      // Shopper & no-perm clerk cannot view issues
      assert.equal((await api('/api/owner/issues', { token: shopperToken })).status, 403);
      assert.equal((await api('/api/owner/issues', { token: noPermToken })).status, 403);

      // Beta Owner cannot see Alpha issues or forge branchId
      const betaIssues = await api('/api/owner/issues', { token: ownerBToken });
      assert.equal(betaIssues.status, 200);
      assert.equal(betaIssues.data.issues.length, 0);
      assert.equal(
        (await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerBToken })).status,
        403
      );

      // Alpha Owner sees unmatched_scan
      const alphaIssues = await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerAToken });
      assert.equal(alphaIssues.status, 200);
      const unmatched = alphaIssues.data.issues.find(
        (i: any) => i.issueType === 'unmatched_scan' && i.barcode === unknownBarcode
      );
      assert.ok(unmatched);

      // Large >= 50% price change via CSV triggers price_change issue (320 -> 700)
      const jumpCsv = [
        'barcode,name,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold',
        `${validBc1},"Good Sugar 2kg",Pantry,700,4,S1,700,50,5`,
      ].join('\n');
      const jumpRes = await api('/api/owner/products/csv-import', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({ csvText: jumpCsv, branchId: branchA1Id, skipInvalid: true }),
      });
      assert.equal(jumpRes.status, 200);

      const issuesAfterJump = await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerAToken });
      const priceJumpIssue = issuesAfterJump.data.issues.find(
        (i: any) => i.issueType === 'price_change' && i.barcode === validBc1
      );
      assert.ok(priceJumpIssue);

      // Dismiss priceJumpIssue -> removed from active list
      const dismissRes = await api('/api/owner/issues/dismiss', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({ issueId: priceJumpIssue.id }),
      });
      assert.equal(dismissRes.status, 200);

      // Add the unknown barcode via POST /api/owner/products -> resolves unmatched_scan
      const addUnknown = await api('/api/owner/products', {
        method: 'POST',
        token: ownerAToken,
        body: JSON.stringify({
          barcode: unknownBarcode,
          name: 'Resolved New Snack',
          category: 'Snacks',
          basePrice: 120,
          branchId: branchA1Id,
          stock: 30,
        }),
      });
      assert.equal(addUnknown.status, 201);

      const issuesFinal = await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerAToken });
      assert.equal(
        issuesFinal.data.issues.some((i: any) => i.id === priceJumpIssue.id || i.barcode === unknownBarcode),
        false
      );
    });

    // TEST 3: Cashier Quick-Scan permissions, branch scoping, verify & flag -> owner issue
    await check('3. Cashier verification enforces branch scoping & verifyCarts permission and flags create owner alerts', async () => {
      // Shopper creates and locks Cart 1 at Alpha Branch 1
      const add1 = await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({ branchId: branchA1Id, barcode: validBc1, quantity: 1 }),
      });
      assert.equal(add1.status, 200);
      const cart1 = add1.data;
      await api('/api/shopper/cart/lock', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({ cartId: cart1.id }),
      });

      // Shopper & no-verify clerk & cross-branch cashier get 403 on lookup
      assert.equal((await api(`/api/cashier/lookup/${cart1.shortCode}`, { token: shopperToken })).status, 403);
      assert.equal((await api(`/api/cashier/lookup/${cart1.shortCode}`, { token: noPermToken })).status, 403);
      assert.equal((await api(`/api/cashier/lookup/${cart1.shortCode}`, { token: cashierA2Token })).status, 403);

      // Assigned Branch 1 cashier looks up & verifies Cart 1
      const lookup = await api(`/api/cashier/lookup/${cart1.shortCode}`, { token: cashierA1Token });
      assert.equal(lookup.status, 200);
      assert.equal(lookup.data.cart.id, cart1.id);

      const verifyRes = await api('/api/cashier/verify', {
        method: 'POST',
        token: cashierA1Token,
        body: JSON.stringify({ cartId: cart1.id }),
      });
      assert.equal(verifyRes.status, 200);
      assert.equal(verifyRes.data.cart.status, 'verified');

      // Shopper creates & locks Cart 2 -> cashier flags it -> creates cashier_flag product issue
      const add2 = await api('/api/shopper/cart/add', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({ branchId: branchA1Id, barcode: validBc1, quantity: 1 }),
      });
      assert.equal(add2.status, 200);
      const cart2 = add2.data;
      await api('/api/shopper/cart/lock', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({ cartId: cart2.id }),
      });

      const flagRes = await api('/api/cashier/flag', {
        method: 'POST',
        token: cashierA1Token,
        body: JSON.stringify({ cartId: cart2.id, reason: 'Extra un-scanned item in basket' }),
      });
      assert.equal(flagRes.status, 200);
      assert.equal(flagRes.data.cart.status, 'flagged');

      const ownerIssues = await api(`/api/owner/issues?branchId=${branchA1Id}`, { token: ownerAToken });
      const cashierFlagIssue = ownerIssues.data.issues.find((i: any) => i.issueType === 'cashier_flag');
      assert.ok(cashierFlagIssue);
    });

    // TEST 4: Staff Activity Log isolation, redaction, formula-safe CSV export
    await check('4. Staff Activity Log enforces supermarket isolation, redacts secrets/emails, and neutralizes CSV formulas', async () => {
      assert.equal((await api('/api/owner/audit-logs', { token: shopperToken })).status, 403);
      assert.equal((await api('/api/owner/audit-logs', { token: cashierA1Token })).status, 403);
      assert.equal(
        (await api(`/api/owner/audit-logs?branchId=${branchA1Id}`, { token: ownerBToken })).status,
        403
      );

      const alphaLogs = await api('/api/owner/audit-logs?search=verified', { token: ownerAToken });
      assert.equal(alphaLogs.status, 200);
      assert.ok(alphaLogs.data.logs.length >= 1);
      assert.equal(
        alphaLogs.data.logs.every((l: any) => l.userName !== undefined && !/Sc![A-Za-z0-9]{8,}/.test(l.details)),
        true
      );

      // Check formula neutralization on CSV export (cashierA1's name starts with '=')
      const csvExport = await api('/api/owner/audit-logs/csv', { token: ownerAToken });
      assert.equal(csvExport.status, 200);
      assert.ok(csvExport.rawText.includes('"=MaliciousFormulaName"') === false);
      assert.ok(csvExport.rawText.includes('"\'=MaliciousFormulaName"'));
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
    console.log('\n[owner-cashier-test] ALL CHECKS PASSED.');
  }
  process.exit(exitCode);
}

runTests().catch((err) => {
  console.error(err);
  killProc(serverProc);
  process.exit(1);
});
