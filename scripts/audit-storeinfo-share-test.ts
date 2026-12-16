// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { getEastAfricaOpenStatus, createDefaultOpeningHours } from '../src/utils/storeHours';
import { buildShoppingListShareText, buildCartShareText } from '../src/utils/shareUtils';
import { buildReceiptPdfBytes, OFFICIAL_RECEIPT_DISCLAIMER } from '../src/utils/receiptPdf';
import { translations } from '../src/utils/i18n';
import type { Branch } from '../src/types';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-audit-store-share-'));
const ADMIN_SETUP_KEY = `AuditAdminKey_${crypto.randomBytes(12).toString('hex')}`;
const ID_ENCRYPTION_KEY = `AuditEncKey_${crypto.randomBytes(16).toString('hex')}`;

let serverProc: ChildProcess | null = null;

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
      // retry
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

  const port = 5300 + crypto.randomInt(0, 150);
  const baseUrl = `http://127.0.0.1:${port}`;
  const dbPath = path.join(TMP_DIR, 'audit-db.json');

  console.log(`\n[audit-storeinfo-share-test] Starting test server on port ${port}...`);
  serverProc = spawn('npx', ['tsx', 'server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      ADMIN_SETUP_KEY,
      ID_ENCRYPTION_KEY,
      DEMO_MODE: 'false',
      NODE_ENV: 'test',
      TRUST_PROXY: '1',
      SESSION_HOURS: '12',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(baseUrl);

    // 1. Setup Admin + 2 Supermarkets (A and B) + Owner A, Owner B + Branch A1, A2, B1 + Staff A + Shopper 1, 2
    const adminEmail = 'audit-admin@smartcart.local';
    const adminPass = `AdmAud_${crypto.randomBytes(6).toString('hex')}!9`;
    const setupRes = await api(baseUrl, '/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.50' },
      body: JSON.stringify({
        email: adminEmail,
        name: 'Audit Test Admin',
        setupKey: ADMIN_SETUP_KEY,
      }),
    });
    assert.equal(setupRes.status, 200, setupRes.rawText);

    const adminFirst = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.50' },
      body: JSON.stringify({ identifier: adminEmail, password: setupRes.data.tempPassword, portal: 'admin' }),
    });
    assert.equal(adminFirst.status, 200);

    const adminChg = await api(baseUrl, '/api/admin/change-first-password', {
      method: 'POST',
      token: adminFirst.data.token,
      body: JSON.stringify({ currentPassword: setupRes.data.tempPassword, newPassword: adminPass }),
    });
    assert.equal(adminChg.status, 200);

    const adminLogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.50' },
      body: JSON.stringify({ identifier: adminEmail, password: adminPass, portal: 'admin' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token as string;

    // Owner A & Supermarket A
    const ownerAEmail = 'owner-a@nairimart.ke';
    const ownerAPass = `OwnA_${crypto.randomBytes(6).toString('hex')}!9`;
    const applyA = await api(baseUrl, '/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.51' },
      body: JSON.stringify({
        chainName: 'Nairi Mart',
        contactEmail: ownerAEmail,
        contactPhone: '+254711000111',
        firstBranchName: 'Kilimani Flagship',
        city: 'Nairobi',
        streetAddress: 'Argwings Kodhek Rd',
        ownerName: 'Amina Owner',
        password: ownerAPass,
        latitude: -1.2921,
        longitude: 36.7879,
        locationAccuracyM: 10,
        locationSource: 'device',
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyA.status, 200, applyA.rawText);
    const smAId = applyA.data.supermarket.id as string;
    await api(baseUrl, `/api/admin/supermarkets/${smAId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: JSON.stringify({ status: 'active', overrideReason: 'Test activation A' }),
    });
    const ownerALogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.51' },
      body: JSON.stringify({ identifier: ownerAEmail, password: ownerAPass, portal: 'management' }),
    });
    assert.equal(ownerALogin.status, 200);
    const ownerAToken = ownerALogin.data.token as string;

    const branchesARes = await api(baseUrl, `/api/branches?supermarketId=${smAId}`);
    assert.equal(branchesARes.status, 200);
    const branchA1Id = branchesARes.data[0].id as string;

    // Create second branch under Supermarket A
    const branchA2Res = await api(baseUrl, '/api/owner/branches', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: 'Westlands Branch',
        code: 'NAI-WST',
        city: 'Nairobi',
        streetAddress: 'Ring Road Westlands',
        phone: '+254711000222',
      }),
    });
    assert.equal(branchA2Res.status, 200, branchA2Res.rawText);
    const branchA2Id = branchA2Res.data.id as string;

    // Owner B & Supermarket B
    const ownerBEmail = 'owner-b@riftgrocer.ke';
    const ownerBPass = `OwnB_${crypto.randomBytes(6).toString('hex')}!9`;
    const applyB = await api(baseUrl, '/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.52' },
      body: JSON.stringify({
        chainName: 'Rift Grocer',
        contactEmail: ownerBEmail,
        contactPhone: '+254722000111',
        firstBranchName: 'Eldoret Plaza',
        city: 'Eldoret',
        streetAddress: 'Uganda Rd',
        ownerName: 'Brian Owner',
        password: ownerBPass,
        latitude: 0.5143,
        longitude: 35.2698,
        locationAccuracyM: 12,
        locationSource: 'device',
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyB.status, 200);
    const smBId = applyB.data.supermarket.id as string;
    await api(baseUrl, `/api/admin/supermarkets/${smBId}/status`, {
      method: 'PUT',
      token: adminToken,
      body: JSON.stringify({ status: 'active', overrideReason: 'Test activation B' }),
    });
    const ownerBLogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.52' },
      body: JSON.stringify({ identifier: ownerBEmail, password: ownerBPass, portal: 'management' }),
    });
    const ownerBToken = ownerBLogin.data.token as string;
    const branchesBRes = await api(baseUrl, `/api/branches?supermarketId=${smBId}`);
    const branchB1Id = branchesBRes.data[0].id as string;

    // Staff for Branch A1
    const staffEmail = 'cashier-a1@nairimart.ke';
    const staffPass = `StfA_${crypto.randomBytes(6).toString('hex')}!9`;
    const createStaff = await api(baseUrl, '/api/owner/staff', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        name: 'Faith Cashier',
        email: staffEmail,
        phone: '+254711000333',
        password: staffPass,
        branchId: branchA1Id,
        preset: 'cashier',
      }),
    });
    assert.equal(createStaff.status, 200);
    const staffLogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.53' },
      body: JSON.stringify({ identifier: staffEmail, password: staffPass, portal: 'staff' }),
    });
    assert.equal(staffLogin.status, 200);
    const staffAToken = staffLogin.data.token as string;

    // Product in Supermarket A
    const bcTea = makeEan13('616330000101');
    const prodRes = await api(baseUrl, '/api/owner/products', {
      method: 'POST',
      token: ownerAToken,
      body: JSON.stringify({
        barcode: bcTea,
        barcodeFormat: 'EAN_13',
        name: 'Kericho Gold Tea 250g',
        category: 'Beverages',
        basePrice: 350,
        aisle: 'Aisle 3',
        shelf: 'Top Shelf',
        branchPrices: { [branchA1Id]: 350, [branchA2Id]: 360 },
      }),
    });
    assert.ok(prodRes.status === 200 || prodRes.status === 201, prodRes.rawText);

    // Shoppers 1 & 2
    const shopper1Email = 'shopper1-aud@smartcart.ke';
    const shopper1Pass = `Shp1_${crypto.randomBytes(6).toString('hex')}!9`;
    const reg1 = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.54' },
      body: JSON.stringify({
        name: 'Wanjiku Shopper',
        email: shopper1Email,
        phone: '+254711000444',
        password: shopper1Pass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(reg1.status, 200);
    const shopper1Token = reg1.data.token as string;

    const shopper2Email = 'shopper2-aud@smartcart.ke';
    const shopper2Pass = `Shp2_${crypto.randomBytes(6).toString('hex')}!9`;
    const reg2 = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.55' },
      body: JSON.stringify({
        name: 'Otieno Shopper',
        email: shopper2Email,
        phone: '+254711000555',
        password: shopper2Pass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(reg2.status, 200);
    const shopper2Token = reg2.data.token as string;

    // --------------------------------------------------------
    // TEST SUITE 1: RANDOM CART AUDIT
    // --------------------------------------------------------
    await check('Owner configures random cart audit settings (valid 0..50, rejects invalid & non-owner)', async () => {
      const badHigh = await api(baseUrl, '/api/owner/audit-settings', {
        method: 'PUT',
        token: ownerAToken,
        body: JSON.stringify({ enabled: true, percent: 55 }),
      });
      assert.equal(badHigh.status, 400);

      const badStaff = await api(baseUrl, '/api/owner/audit-settings', {
        method: 'PUT',
        token: staffAToken,
        body: JSON.stringify({ enabled: true, percent: 10 }),
      });
      assert.equal(badStaff.status, 403);

      const badShopper = await api(baseUrl, '/api/owner/audit-settings', {
        method: 'PUT',
        token: shopper1Token,
        body: JSON.stringify({ enabled: true, percent: 10 }),
      });
      assert.equal(badShopper.status, 403);

      // Start at 0% -> verify cart is never selected
      const zeroOk = await api(baseUrl, '/api/owner/audit-settings', {
        method: 'PUT',
        token: ownerAToken,
        body: JSON.stringify({ enabled: true, percent: 0 }),
      });
      assert.equal(zeroOk.status, 200, zeroOk.rawText);
      assert.equal(zeroOk.data.randomCartAuditEnabled, true);
      assert.equal(zeroOk.data.randomCartAuditPercent, 0);
    });

    const createFinishedCartForShopper = async (tok: string): Promise<{ id: string; shortCode: string }> => {
      const newCartRes = await api(baseUrl, '/api/shopper/cart/new', {
        method: 'POST',
        token: tok,
        body: JSON.stringify({ branchId: branchA1Id }),
      });
      assert.equal(newCartRes.status, 200, newCartRes.rawText);

      const scanRes = await api(baseUrl, '/api/shopper/cart/add', {
        method: 'POST',
        token: tok,
        body: JSON.stringify({
          barcode: bcTea,
          branchId: branchA1Id,
          cartId: newCartRes.data.id,
          quantity: 1,
        }),
      });
      assert.equal(scanRes.status, 200, scanRes.rawText);
      const cartData = scanRes.data;
      assert.equal(cartData.auditSelected, undefined, 'Shopper scan response must NEVER expose auditSelected');
      assert.equal(cartData.auditResult, undefined, 'Shopper scan response must NEVER expose auditResult');

      const finRes = await api(baseUrl, '/api/shopper/cart/finish', {
        method: 'POST',
        token: tok,
        body: JSON.stringify({ cartId: cartData.id }),
      });
      assert.equal(finRes.status, 200, finRes.rawText);
      assert.equal(finRes.data.cart.auditSelected, undefined, 'Shopper finish response must NEVER expose auditSelected');
      assert.equal(finRes.data.summary.auditSelected, undefined, 'Shopper finish summary must NEVER expose auditSelected');
      return { id: cartData.id, shortCode: cartData.shortCode };
    };

    let selectedCart: { id: string; shortCode: string } | null = null;
    let unselectedCart: { id: string; shortCode: string } | null = null;

    await check('Random draw runs server-side on first cashier lookup, persists without re-roll, and never tells shopper', async () => {
      // With 0%, verify first cart is not selected
      const c0 = await createFinishedCartForShopper(shopper1Token);
      const lookup0a = await api(baseUrl, `/api/cashier/lookup/${c0.shortCode}`, { token: staffAToken });
      assert.equal(lookup0a.status, 200, lookup0a.rawText);
      assert.equal(lookup0a.data.cart.auditSelected, false);
      unselectedCart = c0;

      // Enable 50% and create carts until one is selected on cashier lookup
      const set50 = await api(baseUrl, '/api/owner/audit-settings', {
        method: 'PUT',
        token: ownerAToken,
        body: JSON.stringify({ enabled: true, percent: 50 }),
      });
      assert.equal(set50.status, 200);

      for (let attempt = 0; attempt < 25; attempt++) {
        const candidate = await createFinishedCartForShopper(shopper1Token);
        const l1 = await api(baseUrl, `/api/cashier/lookup/${candidate.shortCode}`, { token: staffAToken });
        assert.equal(l1.status, 200);
        // Repeat lookup MUST return exact same auditSelected (never re-rolls!)
        const l2 = await api(baseUrl, `/api/cashier/lookup/${candidate.shortCode}`, { token: staffAToken });
        assert.equal(l2.status, 200);
        assert.equal(l2.data.cart.auditSelected, l1.data.cart.auditSelected, 'Repeat lookup must not re-roll');

        // Confirm shopper GET cart STILL hides auditSelected even after cashier drew it!
        const shpCart = await api(baseUrl, `/api/shopper/cart?cartId=${candidate.id}`, { token: shopper1Token });
        assert.equal(shpCart.status, 200);
        assert.equal(shpCart.data.auditSelected, undefined, 'Shopper GET cart must never expose auditSelected');
        assert.equal(shpCart.data.auditResult, undefined, 'Shopper GET cart must never expose auditResult');

        if (l1.data.cart.auditSelected === true) {
          selectedCart = candidate;
          break;
        } else {
          // Verify unselected cart cleanly to keep queue tidy
          await api(baseUrl, '/api/cashier/verify', {
            method: 'POST',
            token: staffAToken,
            body: JSON.stringify({ cartId: candidate.id }),
          });
        }
      }
      assert.ok(selectedCart, 'Expected at least one cart selected at 50% audit rate within 25 draws');
    });

    await check('Selected cart blocks verification/completion until cashier records audit; mismatch holds loyalty without altering prices', async () => {
      assert.ok(selectedCart);
      assert.ok(unselectedCart);

      // Verify unselected cart passes immediately
      const verUnselected = await api(baseUrl, '/api/cashier/verify', {
        method: 'POST',
        token: staffAToken,
        body: JSON.stringify({ cartId: unselectedCart.id }),
      });
      assert.equal(verUnselected.status, 200, verUnselected.rawText);

      // Selected cart CANNOT verify/complete before audit is recorded
      const blockedVerify = await api(baseUrl, '/api/cashier/verify', {
        method: 'POST',
        token: staffAToken,
        body: JSON.stringify({ cartId: selectedCart.id }),
      });
      assert.equal(blockedVerify.status, 400);

      // Invalid missing count rejected
      const badAudit = await api(baseUrl, '/api/cashier/audit', {
        method: 'POST',
        token: staffAToken,
        body: JSON.stringify({ cartId: selectedCart.id, result: 'missing', missingCount: 0 }),
      });
      assert.equal(badAudit.status, 400);

      // Shopper cannot call cashier audit endpoint
      const shpAudit = await api(baseUrl, '/api/cashier/audit', {
        method: 'POST',
        token: shopper1Token,
        body: JSON.stringify({ cartId: selectedCart.id, result: 'matches' }),
      });
      assert.equal(shpAudit.status, 403);

      // Record "Items missing from cart" (count 1) with HTML note
      const recAudit = await api(baseUrl, '/api/cashier/audit', {
        method: 'POST',
        token: staffAToken,
        body: JSON.stringify({
          cartId: selectedCart.id,
          result: 'missing',
          missingCount: 1,
          note: '<b>Missing</b> 1 yoghurt cup at bottom of bag',
        }),
      });
      assert.equal(recAudit.status, 200, recAudit.rawText);
      const auditedCart = recAudit.data.cart;
      assert.equal(auditedCart.auditResult, 'missing');
      assert.equal(auditedCart.auditMissingCount, 1);
      assert.ok(!String(auditedCart.auditNote).includes('<b>'), 'HTML tags must be stripped from audit note');
      assert.equal(auditedCart.finalTotal, 350, 'Audit must NEVER alter prices or finalTotal');

      // Now verification completes, but loyalty points remain HELD
      const loyBefore = await api(baseUrl, '/api/shopper/loyalty-points', { token: shopper1Token });
      assert.equal(loyBefore.status, 200);
      const pointsBefore = loyBefore.data.totalPoints as number;

      const verifyNow = await api(baseUrl, '/api/cashier/verify', {
        method: 'POST',
        token: staffAToken,
        body: JSON.stringify({ cartId: selectedCart.id }),
      });
      assert.equal(verifyNow.status, 200, verifyNow.rawText);
      assert.equal(verifyNow.data.cart.status, 'verified');
      assert.equal(verifyNow.data.loyaltyHoldStatus, 'held');

      const completeNow = await api(baseUrl, '/api/cashier/complete', {
        method: 'POST',
        token: staffAToken,
        body: JSON.stringify({ cartId: selectedCart.id }),
      });
      assert.equal(completeNow.status, 200, completeNow.rawText);

      const loyDuringHold = await api(baseUrl, '/api/shopper/loyalty-points', { token: shopper1Token });
      assert.equal(loyDuringHold.status, 200);
      assert.equal(loyDuringHold.data.totalPoints, pointsBefore, 'Held loyalty points must NOT credit before confirmation');

      // Shopper past receipts & summary hide auditSelected / auditResult cleanly
      const receiptsRes = await api(baseUrl, '/api/shopper/receipts', { token: shopper1Token });
      assert.equal(receiptsRes.status, 200);
      const auditedReceipt = receiptsRes.data.receipts.find((r: any) => r.id === selectedCart!.id);
      assert.ok(auditedReceipt);
      assert.equal(auditedReceipt.auditSelected, undefined);
      assert.equal(auditedReceipt.auditResult, undefined);
      assert.equal(auditedReceipt.loyaltyHoldStatus, 'held');

      // Cross-store owner CANNOT release loyalty
      const crossRelease = await api(baseUrl, `/api/owner/cart-audits/${selectedCart.id}/confirm-loyalty`, {
        method: 'POST',
        token: ownerBToken,
      });
      assert.equal(crossRelease.status, 403);

      // Cashier or Owner confirms and releases held loyalty points ONCE
      const releaseRes = await api(baseUrl, `/api/cashier/cart-audits/${selectedCart.id}/confirm-loyalty`, {
        method: 'POST',
        token: staffAToken,
      });
      assert.equal(releaseRes.status, 200, releaseRes.rawText);
      assert.equal(releaseRes.data.cart.loyaltyHoldStatus, 'released');

      const loyAfterRelease = await api(baseUrl, '/api/shopper/loyalty-points', { token: shopper1Token });
      assert.equal(loyAfterRelease.status, 200);
      assert.ok(
        loyAfterRelease.data.totalPoints > pointsBefore,
        'Shopper loyalty balance must increase after cashier/owner confirms held points'
      );

      // Re-confirming returns 400 (cannot double credit)
      const doubleRelease = await api(baseUrl, `/api/owner/cart-audits/${selectedCart.id}/confirm-loyalty`, {
        method: 'POST',
        token: ownerAToken,
      });
      assert.equal(doubleRelease.status, 400);
    });

    await check('Owner audit report (counts only + CSV + branch isolation) and Admin platform counts work safely', async () => {
      const repA = await api(baseUrl, '/api/owner/cart-audits', { token: ownerAToken });
      assert.equal(repA.status, 200, repA.rawText);
      assert.ok(repA.data.kpis.cartsAudited >= 1);
      assert.ok(repA.data.kpis.mismatchCount >= 1);
      assert.ok(Array.isArray(repA.data.perBranch));
      assert.ok(Array.isArray(repA.data.perCashier));
      assert.ok(Array.isArray(repA.data.trendOverTime));
      const repText = repA.rawText.toLowerCase();
      assert.ok(!repText.includes('suspect'), 'Must never label cashiers as suspects');
      assert.ok(!repText.includes('shopper1-aud'), 'Owner audit report must not leak shopper emails');

      // Owner B only sees Owner B branches (0 audited carts)
      const repB = await api(baseUrl, '/api/owner/cart-audits', { token: ownerBToken });
      assert.equal(repB.status, 200);
      assert.equal(repB.data.kpis.cartsAudited, 0);

      // CSV export returns safe CSV
      const csvRes = await api(baseUrl, '/api/owner/cart-audits/csv', { token: ownerAToken });
      assert.equal(csvRes.status, 200);
      assert.ok(csvRes.headers.get('content-type')?.includes('text/csv'));
      assert.ok(csvRes.rawText.includes('section,label,branch,audited_count'));

      // Admin platform summary counts only (no PII)
      const admSum = await api(baseUrl, '/api/admin/audit-summary', { token: adminToken });
      assert.equal(admSum.status, 200, admSum.rawText);
      assert.ok(admSum.data.totalAuditedCarts >= 1);
      assert.ok(!admSum.rawText.includes('cashier-a1'), 'Admin audit summary must return counts only without PII');
    });

    // --------------------------------------------------------
    // TEST SUITE 2: STORE INFO PAGE & EAST AFRICA TIME HOURS
    // --------------------------------------------------------
    await check('Owner updates branch Store Info; staff/shopper/cross-owner rejected; plain-text sanitization & chain isolation enforced', async () => {
      // Staff and shopper get 403
      const stfPut = await api(baseUrl, `/api/owner/branches/${branchA1Id}/info`, {
        method: 'PUT',
        token: staffAToken,
        body: JSON.stringify({ noticeEn: 'Staff cannot edit' }),
      });
      assert.equal(stfPut.status, 403);

      const shpPut = await api(baseUrl, `/api/owner/branches/${branchA1Id}/info`, {
        method: 'PUT',
        token: shopper1Token,
        body: JSON.stringify({ noticeEn: 'Shopper cannot edit' }),
      });
      assert.equal(shpPut.status, 403);

      // Cross-owner B gets 403 on Branch A1
      const crossPut = await api(baseUrl, `/api/owner/branches/${branchA1Id}/info`, {
        method: 'PUT',
        token: ownerBToken,
        body: JSON.stringify({ noticeEn: 'Cross owner blocked' }),
      });
      assert.equal(crossPut.status, 403);

      // Over 140 chars rejected
      const tooLong = await api(baseUrl, `/api/owner/branches/${branchA1Id}/info`, {
        method: 'PUT',
        token: ownerAToken,
        body: JSON.stringify({ noticeEn: 'x'.repeat(141) }),
      });
      assert.equal(tooLong.status, 400);

      // Valid update with HTML tag that gets stripped to plain text
      const validHours = createDefaultOpeningHours();
      validHours.mon = { open: '07:30', close: '21:30', closed: false };
      validHours.sun = { open: '09:00', close: '20:00', closed: false };

      const updRes = await api(baseUrl, `/api/owner/branches/${branchA1Id}/info`, {
        method: 'PUT',
        token: ownerAToken,
        body: JSON.stringify({
          openingHours: validHours,
          holidayClosures: [{ date: '2026-12-25', label: '<b>Christmas</b> Day' }],
          phone: '+254711000999',
          streetAddress: 'Argwings Kodhek Rd, Kilimani',
          city: 'Nairobi',
          services: ['Parking', 'Bakery', 'Pharmacy'],
          noticeEn: '<script>alert(1)</script>Closed Monday for stocktake',
          noticeSw: 'Imefungwa Jumatatu kwa hesabu ya bidhaa',
        }),
      });
      assert.equal(updRes.status, 200, updRes.rawText);
      assert.ok(!updRes.data.noticeEn.includes('<script>'));
      assert.ok(updRes.data.noticeEn.includes('Closed Monday for stocktake'));
      assert.equal(updRes.data.holidayClosures[0].label, 'Christmas Day');
      assert.deepEqual(updRes.data.services, ['Parking', 'Bakery', 'Pharmacy']);

      // Public branch info endpoint returns ONLY Supermarket A branches
      const infoRes = await api(baseUrl, `/api/branches/${branchA1Id}/info`);
      assert.equal(infoRes.status, 200, infoRes.rawText);
      assert.equal(infoRes.data.branch.id, branchA1Id);
      const returnedIds = (infoRes.data.supermarketBranches as Branch[]).map((b) => b.id);
      assert.ok(returnedIds.includes(branchA1Id));
      assert.ok(returnedIds.includes(branchA2Id));
      assert.ok(!returnedIds.includes(branchB1Id), 'Must NEVER include branches from another supermarket');

      const chainInfoRes = await api(baseUrl, `/api/shopper/supermarkets/${smAId}/branches-info`);
      assert.equal(chainInfoRes.status, 200);
      assert.ok(
        chainInfoRes.data.branches.every((b: Branch) => b.supermarketId === smAId),
        'All returned branches must belong strictly to requested supermarket'
      );
    });

    await check('East Africa Time (Africa/Nairobi UTC+3) open/closed logic handles weekday hours, holidays & midnight rollover', () => {
      const hours = createDefaultOpeningHours();
      hours.mon = { open: '08:00', close: '21:00', closed: false };
      hours.tue = { open: '08:00', close: '21:00', closed: false };
      hours.sun = { open: '09:00', close: '18:00', closed: true };
      const branchFixture: Pick<Branch, 'openingHours' | 'holidayClosures'> = {
        openingHours: hours,
        holidayClosures: [{ date: '2026-12-25', label: 'Christmas Day' }],
      };

      // Monday 2026-12-14 07:00 UTC = 10:00 EAT -> Open
      const monOpen = getEastAfricaOpenStatus(branchFixture, new Date('2026-12-14T07:00:00Z'));
      assert.equal(monOpen.isOpen, true);
      assert.equal(monOpen.reason, 'open');

      // Monday 2026-12-14 19:00 UTC = 22:00 EAT -> Closed after hours
      const monClosed = getEastAfricaOpenStatus(branchFixture, new Date('2026-12-14T19:00:00Z'));
      assert.equal(monClosed.isOpen, false);
      assert.equal(monClosed.reason, 'closed_hours');

      // Sunday 2026-12-13 10:00 UTC = 13:00 EAT -> Closed day
      const sunClosed = getEastAfricaOpenStatus(branchFixture, new Date('2026-12-13T10:00:00Z'));
      assert.equal(sunClosed.isOpen, false);
      assert.equal(sunClosed.reason, 'closed_day');

      // Thursday 2026-12-24 22:30 UTC = Friday 2026-12-25 01:30 EAT (Christmas Day holiday!)
      const holidayMidnight = getEastAfricaOpenStatus(branchFixture, new Date('2026-12-24T22:30:00Z'));
      assert.equal(holidayMidnight.isOpen, false);
      assert.equal(holidayMidnight.reason, 'closed_holiday');
      assert.equal(holidayMidnight.holidayToday?.label, 'Christmas Day');
    });

    // --------------------------------------------------------
    // TEST SUITE 3: WHATSAPP SHARE & PDF RECEIPTS
    // --------------------------------------------------------
    await check('WhatsApp share helpers omit loyalty, email, phone, and default-hide cart code', () => {
      const listText = buildShoppingListShareText({
        title: 'Weekend Groceries',
        items: [
          { productName: 'Milk 1L', quantity: 2 },
          { productName: 'Bread 400g', quantity: 1 },
        ],
      });
      assert.ok(listText.includes('Weekend Groceries'));
      assert.ok(listText.includes('2x Milk 1L'));
      assert.ok(!listText.includes('KES'), 'Shopping list share should contain item names & quantities only');

      const cartShareDefault = buildCartShareText(
        {
          shortCode: 'SC-9988',
          branchName: 'Kilimani Flagship',
          finalTotal: 1450,
          items: [{ name: 'Kericho Gold Tea 250g', quantity: 2 }],
        },
        { includeCartCode: false }
      );
      assert.ok(cartShareDefault.includes('Kilimani Flagship'));
      assert.ok(cartShareDefault.includes('2x Kericho Gold Tea 250g'));
      assert.ok(cartShareDefault.includes('KES 1,450'));
      assert.ok(!cartShareDefault.includes('SC-9988'), 'Cart code MUST be excluded when includeCartCode is false');
      assert.ok(!cartShareDefault.toLowerCase().includes('loyalty'));

      const cartShareWithCode = buildCartShareText(
        {
          shortCode: 'SC-9988',
          branchName: 'Kilimani Flagship',
          finalTotal: 1450,
          items: [{ name: 'Kericho Gold Tea 250g', quantity: 2 }],
        },
        { includeCartCode: true }
      );
      assert.ok(cartShareWithCode.includes('SC-9988'), 'Cart code MUST be included when opted in');
    });

    await check('Server cart receipt endpoint enforces owner/shared-member RBAC and on-device PDF builder embeds official disclaimer', async () => {
      assert.ok(selectedCart);
      // Cart owner can fetch receipt data
      const ownerRec = await api(baseUrl, `/api/shopper/carts/${selectedCart.id}/receipt`, {
        token: shopper1Token,
      });
      assert.equal(ownerRec.status, 200, ownerRec.rawText);
      assert.equal(ownerRec.data.storeName, 'Nairi Mart');
      assert.equal(ownerRec.data.branchName, 'Kilimani Flagship');
      assert.equal(ownerRec.data.noPaymentInApp, true);
      assert.equal(ownerRec.data.receiptDisclaimer, OFFICIAL_RECEIPT_DISCLAIMER);

      // Unrelated shopper 2, staff, and cross-store owner get 403
      const s2Rec = await api(baseUrl, `/api/shopper/carts/${selectedCart.id}/receipt`, {
        token: shopper2Token,
      });
      assert.equal(s2Rec.status, 403);

      const stfRec = await api(baseUrl, `/api/shopper/carts/${selectedCart.id}/receipt`, {
        token: staffAToken,
      });
      assert.equal(stfRec.status, 403);

      // Build PDF bytes on-device and verify structure + required disclaimer
      const pdfBytes = buildReceiptPdfBytes(ownerRec.data);
      const pdfText = Buffer.from(pdfBytes).toString('latin1');
      assert.ok(pdfText.startsWith('%PDF-1.4'), 'Output must start with PDF header');
      assert.ok(pdfText.trimEnd().endsWith('%%EOF'), 'Output must end with %%EOF');
      assert.ok(pdfText.includes('Nairi Mart'));
      assert.ok(pdfText.includes('Kilimani Flagship'));
      assert.ok(pdfText.includes('Kericho Gold Tea 250g'));
      assert.ok(pdfText.includes('KES 350'));
      assert.ok(pdfText.includes('Loyalty Points Earned:'));
      assert.ok(
        pdfText.includes('This is not a payment receipt. Pay at the till.'),
        'PDF receipt MUST include exact official no-payment disclaimer'
      );
    });

    // --------------------------------------------------------
    // TEST SUITE 4: I18N KEY PARITY
    // --------------------------------------------------------
    await check('English and Swahili translation objects have exact matching keys', () => {
      const enKeys = Object.keys(translations.en).sort();
      const swKeys = Object.keys(translations.sw).sort();
      const missingInSw = enKeys.filter((k) => !swKeys.includes(k));
      const missingInEn = swKeys.filter((k) => !enKeys.includes(k));
      assert.deepEqual(missingInSw, [], `Missing keys in sw: ${missingInSw.join(', ')}`);
      assert.deepEqual(missingInEn, [], `Missing keys in en: ${missingInEn.join(', ')}`);
    });
  } finally {
    killProc(serverProc);
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  }

  console.log(`\n[audit-storeinfo-share-test] Completed with exitCode=${exitCode}`);
  process.exit(exitCode);
}

runTests().catch((err) => {
  console.error(err);
  killProc(serverProc);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  process.exit(1);
});
