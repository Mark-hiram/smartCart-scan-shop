import assert from 'node:assert/strict';
import { spawn, execSync, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer as createViteServer } from 'vite';
import { calculateEAN13CheckDigit } from '../src/utils/barcode';
import { LEGAL_CONFIG, LEGAL_DOCUMENTS_LAST_UPDATED, LEGAL_DOCUMENTS_VERSION } from '../src/config/legal';
import { readTestDb } from './test-db-helper';

const TEST_PORT = 4750 + crypto.randomInt(0, 300);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-terms-privacy-test-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_terms_privacy_db.json');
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
    // HTML / non-JSON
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

  // Build Vite dist if missing so /privacy and /terms SPA shell checks work on a clean checkout
  if (!fs.existsSync(path.join(process.cwd(), 'dist', 'index.html'))) {
    console.log('\n[terms-privacy-test] Building frontend dist bundle...');
    execSync('npm run build', { cwd: process.cwd(), stdio: 'inherit' });
  }
  console.log('\n[terms-privacy-test] Starting isolated test server...');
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

    // ---- ASSERTION 1: Public /privacy & /terms pages load without sign-in and include KDPA + EN/SW + Lawyer note ----
    await check('1. Public /privacy and /terms load without sign-in with KDPA 2019, ODPC, no-payment, version/date, and EN/SW text', async () => {
      // Verify server serves SPA routes without authentication
      const privHttp = await api('/privacy');
      const termsHttp = await api('/terms');
      assert.equal(privHttp.status, 200);
      assert.equal(termsHttp.status, 200);

      // Verify single-source config & lawyer review comment
      assert.ok(LEGAL_DOCUMENTS_VERSION);
      assert.ok(LEGAL_DOCUMENTS_LAST_UPDATED);
      const legalConfigSrc = fs.readFileSync(path.join(process.cwd(), 'src/config/legal.ts'), 'utf-8');
      assert.match(legalConfigSrc, /qualified Kenyan lawyer/i);

      // Render LegalDocumentView cleanly via Vite SSR (no sign-in needed)
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'custom',
      });
      try {
        const { LegalDocumentView } = await vite.ssrLoadModule('/src/views/LegalDocumentView.tsx');
        const { LanguageProvider } = await vite.ssrLoadModule('/src/utils/i18n.tsx');

        const renderDoc = (mode: 'privacy' | 'terms', initialLang: 'en' | 'sw') => {
          (globalThis as any).window = {
            localStorage: {
              getItem: (k: string) => (k === 'smartcart_lang' ? initialLang : null),
              setItem: () => {},
            },
          };
          const el = React.createElement(
            LanguageProvider,
            null,
            React.createElement(LegalDocumentView, {
              mode,
              onBackHome: () => {},
              onSwitchDocument: () => {},
            })
          );
          return renderToStaticMarkup(el);
        };

        const privEnHtml = renderDoc('privacy', 'en');
        assert.ok(privEnHtml.includes(LEGAL_CONFIG.ownerName));
        assert.ok(privEnHtml.includes(LEGAL_CONFIG.contactEmail));
        assert.ok(privEnHtml.includes(LEGAL_CONFIG.lastUpdated));
        assert.ok(privEnHtml.includes(`v${LEGAL_CONFIG.privacyVersion}`));
        assert.ok(privEnHtml.includes('Kenya Data Protection Act, 2019'));
        assert.ok(privEnHtml.includes('Office of the Data Protection Commissioner (ODPC)'));
        assert.ok(privEnHtml.includes('does not process'));
        assert.ok(privEnHtml.includes('never sell'));

        const privSwHtml = renderDoc('privacy', 'sw');
        assert.ok(privSwHtml.includes('Ilani ya Faragha'));
        assert.ok(privSwHtml.includes('Sheria ya Ulinzi wa Data ya Kenya (2019)'));
        assert.ok(privSwHtml.includes('Kamishna wa Ulinzi wa Data'));

        const termsEnHtml = renderDoc('terms', 'en');
        assert.ok(termsEnHtml.includes('Terms of Use'));
        assert.ok(termsEnHtml.includes(`v${LEGAL_CONFIG.termsVersion}`));
        assert.ok(termsEnHtml.includes('Republic of Kenya'));
      } finally {
        await vite.close();
      }
    });

    // Bootstrap Admin + Active Store for shopper data creation
    const adminEmail = 'sysadmin-tp@smartcart.local';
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
    const adminToken = adminLogin.data.token;
    const adminPass = makeTestSecret('AdminTP');
    await api('/api/admin/change-first-password', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ currentPassword: setupRes.data.tempPassword, newPassword: adminPass }),
    });

    // ---- ASSERTION 2: Sign-up requires acceptance & records timestamp + version ----
    await check('2. Shopper register and supermarket apply require Terms & Privacy acceptance and record timestamp + version', async () => {
      const missingReg = await api('/api/auth/register', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.10' },
        body: JSON.stringify({
          name: 'No Consent Shopper',
          email: 'noconsent@example.com',
          phone: '+254700999888',
          password: makeTestSecret('NoCon'),
        }),
      });
      assert.equal(missingReg.status, 400);

      const falseReg = await api('/api/auth/register', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.11' },
        body: JSON.stringify({
          name: 'False Consent Shopper',
          email: 'falseconsent@example.com',
          phone: '+254700999777',
          password: makeTestSecret('FalseCon'),
          acceptedTerms: true,
          acceptedPrivacy: false,
        }),
      });
      assert.equal(falseReg.status, 400);

      const missingApply = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.12' },
        body: JSON.stringify({
          chainName: 'Unconsented Store',
          contactEmail: 'unconsented-owner@example.com',
          contactPhone: '+254711999111',
          city: 'Nairobi',
          password: makeTestSecret('UnconOwn'),
        }),
      });
      assert.equal(missingApply.status, 400);

      // Valid supermarket apply records acceptance
      const ownerPass = makeTestSecret('OwnerTP');
      const applyOk = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.13' },
        body: JSON.stringify({
          chainName: 'LegalMart',
          contactEmail: 'owner-tp@example.com',
          contactPhone: '+254711999222',
          city: 'Nairobi',
          firstBranchName: 'LegalMart CBD',
          ownerName: 'Legal Owner',
          password: ownerPass,
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(applyOk.status, 200);
      assert.ok(applyOk.data.supermarket.acceptedTermsAt);
      assert.equal(applyOk.data.supermarket.acceptedTermsVersion, LEGAL_CONFIG.termsVersion);
      assert.ok(applyOk.data.supermarket.acceptedPrivacyAt);
      assert.equal(applyOk.data.supermarket.acceptedPrivacyVersion, LEGAL_CONFIG.privacyVersion);

      await api(`/api/admin/supermarkets/${applyOk.data.supermarket.id}/status`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ status: 'active', overrideReason: 'Automated test suite approval' }),
      });
    });

    // Seed Branch + Product for Shopper A & Shopper B carts
    const owner2Pass = makeTestSecret('OwnerTP2');
    const apply2 = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.14' },
      body: JSON.stringify({
        chainName: 'ConsentMart',
        contactEmail: 'owner2-tp@example.com',
        contactPhone: '+254711999333',
        city: 'Nairobi',
        firstBranchName: 'ConsentMart Westlands',
        ownerName: 'Consent Owner',
        password: owner2Pass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(apply2.status, 200);
    await api(`/api/admin/supermarkets/${apply2.data.supermarket.id}/status`, {
      method: 'PUT',
      token: adminToken,
      body: JSON.stringify({ status: 'active', overrideReason: 'Automated test suite approval' }),
    });
    const owner2Login = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'owner2-tp@example.com', password: owner2Pass, portal: 'management' }),
    });
    const owner2Token = owner2Login.data.token;
    const overview2 = await api('/api/owner/overview', { token: owner2Token });
    const branchId = overview2.data.branches[0].id;

    const prodBarcode = `616881000001${calculateEAN13CheckDigit('616881000001')}`;
    await api('/api/owner/products/csv-import', {
      method: 'POST',
      token: owner2Token,
      body: JSON.stringify({
        branchId,
        csvText: `barcode,name,category,base_price,aisle,shelf,branch_price,stock,low_stock_threshold\n${prodBarcode},"Consent Milk 1L",Dairy,150,1,A,150,50,5`,
      }),
    });

    // Register Shopper A and Shopper B with accepted consent
    const shopperAPass = makeTestSecret('ShopperATP');
    const shopperAEmail = 'shopper-a-tp@example.com';
    const shopperAPhone = '+254700101010';
    const regA = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.21' },
      body: JSON.stringify({
        name: 'Amina Consent',
        email: shopperAEmail,
        phone: shopperAPhone,
        password: shopperAPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(regA.status, 200);
    assert.ok(regA.data.user.acceptedTermsAt);
    assert.equal(regA.data.user.acceptedTermsVersion, LEGAL_CONFIG.termsVersion);
    assert.ok(regA.data.user.acceptedPrivacyAt);
    assert.equal(regA.data.user.acceptedPrivacyVersion, LEGAL_CONFIG.privacyVersion);
    const shopperAToken = regA.data.token;
    const shopperAId = regA.data.user.id;

    const shopperBPass = makeTestSecret('ShopperBTP');
    const shopperBEmail = 'shopper-b-tp@example.com';
    const regB = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.22' },
      body: JSON.stringify({
        name: 'Brian Intact',
        email: shopperBEmail,
        phone: '+254700202020',
        password: shopperBPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(regB.status, 200);
    const shopperBToken = regB.data.token;

    // Seed data for Shopper A & Shopper B
    const cartA = await api(`/api/shopper/cart?branchId=${branchId}`, { token: shopperAToken });
    await api('/api/shopper/cart/add', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ branchId, barcode: prodBarcode, quantity: 2, cartId: cartA.data.id }),
    });
    await api('/api/shopper/shopping-lists', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({ title: 'Amina Private List', branchId, sourceType: 'blank', items: [] }),
    });
    const ticketRes = await api('/api/support', {
      method: 'POST',
      token: shopperAToken,
      body: JSON.stringify({
        subject: 'Amina Help',
        message: 'Check privacy request for export verification.',
        category: 'general',
      }),
    });
    assert.equal(ticketRes.status, 200);

    const cartB = await api(`/api/shopper/cart?branchId=${branchId}`, { token: shopperBToken });
    await api('/api/shopper/cart/add', {
      method: 'POST',
      token: shopperBToken,
      body: JSON.stringify({ branchId, barcode: prodBarcode, quantity: 3, cartId: cartB.data.id }),
    });
    await api('/api/shopper/shopping-lists', {
      method: 'POST',
      token: shopperBToken,
      body: JSON.stringify({ title: 'Brian Private List', branchId, sourceType: 'blank', items: [] }),
    });

    // ---- ASSERTION 3: Export returns strictly Shopper's own data ----
    await check('3. Shopper can export only their own data in JSON (no access for other roles/unauth; zero cross-user leak)', async () => {
      assert.equal((await api('/api/shopper/account/export')).status, 401);
      assert.equal((await api('/api/shopper/account/export', { token: owner2Token })).status, 403);
      assert.equal((await api('/api/shopper/account/export', { token: adminToken })).status, 403);

      const expA = await api('/api/shopper/account/export', { token: shopperAToken });
      assert.equal(expA.status, 200);
      assert.equal(expA.data.profile.email, shopperAEmail);
      assert.equal(expA.data.carts.length, 1);
      assert.equal(expA.data.shoppingLists.length, 1);
      assert.equal(expA.data.shoppingLists[0].title, 'Amina Private List');
      assert.equal(expA.data.supportTickets.length, 1);

      const expAStr = JSON.stringify(expA.data);
      assert.equal(expAStr.includes(shopperBEmail), false);
      assert.equal(expAStr.includes('Brian Private List'), false);
    });

    // ---- ASSERTION 4: Account deletion requires password, spares admin, anonymises history, revokes sessions, leaves Shopper B intact ----
    await check('4. Delete account verifies password, blocks admin self-delete, anonymises PII, revokes session & login, and spares Shopper B', async () => {
      // Unauth -> 401
      assert.equal((await api('/api/shopper/account/delete', { method: 'POST', body: JSON.stringify({ password: shopperAPass }) })).status, 401);

      // Admin cannot be deleted this way -> 403
      const delAdmin = await api('/api/shopper/account/delete', {
        method: 'POST',
        token: adminToken,
        headers: { 'x-forwarded-for': '198.51.100.31' },
        body: JSON.stringify({ password: adminPass }),
      });
      assert.equal(delAdmin.status, 403);

      // Wrong password rejected -> 401
      const wrongPass = await api('/api/shopper/account/delete', {
        method: 'POST',
        token: shopperAToken,
        headers: { 'x-forwarded-for': '198.51.100.32' },
        body: JSON.stringify({ password: 'WrongPassword123!' }),
      });
      assert.equal(wrongPass.status, 401);

      // Missing password -> 400
      const noPass = await api('/api/shopper/account/delete', {
        method: 'POST',
        token: shopperAToken,
        headers: { 'x-forwarded-for': '198.51.100.33' },
        body: JSON.stringify({}),
      });
      assert.equal(noPass.status, 400);

      // Valid password deletes Shopper A
      const delOk = await api('/api/shopper/account/delete', {
        method: 'POST',
        token: shopperAToken,
        headers: { 'x-forwarded-for': '198.51.100.34' },
        body: JSON.stringify({ password: shopperAPass }),
      });
      assert.equal(delOk.status, 200);

      // Existing session immediately revoked
      assert.equal((await api('/api/auth/me', { token: shopperAToken })).status, 401);

      // Deleted account cannot sign back in via email or phone
      const loginEmail = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.35' },
        body: JSON.stringify({ identifier: shopperAEmail, password: shopperAPass, portal: 'shopper' }),
      });
      assert.equal(loginEmail.status, 401);

      const loginPhone = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.36' },
        body: JSON.stringify({ identifier: shopperAPhone, password: shopperAPass, portal: 'shopper' }),
      });
      assert.equal(loginPhone.status, 401);

      // Verify DB scrubbed PII, anonymised cart & ticket, and logged audit action
      const dbAfter = readTestDb(TEST_DB_PATH);
      assert.equal(dbAfter.users.some((u: any) => u.id === shopperAId), false);
      assert.equal(dbAfter.passwords[shopperAId], undefined);
      const anonCart = dbAfter.carts.find((c: any) => c.id === cartA.data.id);
      assert.ok(anonCart);
      assert.equal(anonCart.shopperName, 'Deleted Shopper');
      assert.equal(anonCart.shopperPhone, '');
      assert.equal(anonCart.shopperId === shopperAId, false);
      assert.equal(dbAfter.shoppingLists.some((l: any) => l.userId === shopperAId), false);
      const delAudit = dbAfter.auditLogs.find((a: any) => a.action === 'SHOPPER_ACCOUNT_DELETED');
      assert.ok(delAudit);
      assert.equal(String(delAudit.details).includes(shopperAEmail), false);

      // Admin & Shopper B completely unaffected
      assert.equal((await api('/api/auth/me', { token: adminToken })).status, 200);
      assert.equal((await api('/api/auth/me', { token: shopperBToken })).status, 200);
      const expB = await api('/api/shopper/account/export', { token: shopperBToken });
      assert.equal(expB.status, 200);
      assert.equal(expB.data.profile.email, shopperBEmail);
      assert.equal(expB.data.carts.length, 1);
      assert.equal(expB.data.carts[0].items[0].quantity, 3);
      assert.equal(expB.data.shoppingLists.length, 1);
      assert.equal(expB.data.shoppingLists[0].title, 'Brian Private List');
    });

    console.log('\n[terms-privacy-test] All Terms & Privacy assertions PASSED.');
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
  console.error('[terms-privacy-test] Aborted:', err);
  killProc(serverProc);
  try {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  } catch {
    // ignore cleanup
  }
  process.exit(1);
});
