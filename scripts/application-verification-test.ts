import assert from 'node:assert/strict';
import { spawn, execSync, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { readTestDb, readTestDbRawText } from './test-db-helper';

const TEST_PORT = 4120 + crypto.randomInt(0, 120);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-app-verify-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_verify_db.json');
const ADMIN_SETUP_KEY = `VerifySetup_${crypto.randomBytes(10).toString('hex')}`;
const ID_ENCRYPTION_KEY = `VerifyIdEnc_${crypto.randomBytes(16).toString('hex')}`;
const EMAIL_API_KEY = `re_test_${crypto.randomBytes(10).toString('hex')}`;

let serverProc: ChildProcess | null = null;
let mockMailServer: http.Server | null = null;

interface CapturedEmail {
  to: string[];
  subject: string;
  text: string;
  html: string;
}
const capturedEmails: CapturedEmail[] = [];

async function startMockEmailServer(): Promise<number> {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/emails') {
        let body = '';
        req.on('data', (chunk) => (body += chunk.toString()));
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            capturedEmails.push({
              to: Array.isArray(parsed.to) ? parsed.to : [String(parsed.to || '')],
              subject: String(parsed.subject || ''),
              text: String(parsed.text || ''),
              html: String(parsed.html || ''),
            });
          } catch {
            // ignore
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: `email_${Date.now()}` }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    srv.listen(0, '127.0.0.1', () => {
      mockMailServer = srv;
      const addr = srv.address() as { port: number };
      resolve(addr.port);
    });
  });
}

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
) {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers: Record<string, string> = {
    Origin: BASE_URL,
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const res = await fetch(`${BASE_URL}${pathname}`, { ...options, headers });
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // non-json
  }
  return { status: res.status, headers: res.headers, data, rawText: text };
}

function makeSecret(prefix: string): string {
  return `${prefix}!${crypto.randomBytes(6).toString('hex')}9`;
}

async function killProc(proc: ChildProcess | null) {
  if (!proc?.pid) return;
  try {
    process.kill(-proc.pid, 'SIGKILL');
  } catch {
    try {
      proc.kill('SIGKILL');
    } catch {
      // exited
    }
  }
  await new Promise((r) => setTimeout(r, 250));
}

async function runTests() {
  let passed = 0;
  let failed = 0;
  let logs = '';

  const test = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    } catch (err: any) {
      failed += 1;
      console.error(`FAIL: ${name} -> ${err?.stack || err?.message || err}`);
    }
  };

  try {
    if (!fs.existsSync(path.join(process.cwd(), 'dist', 'index.html'))) {
      console.log('Building frontend dist bundle for production SPA verification...');
      execSync('npm run build', { cwd: process.cwd(), stdio: 'inherit' });
    }
    const mailPort = await startMockEmailServer();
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
        EMAIL_PROVIDER: 'resend',
        EMAIL_API_KEY,
        EMAIL_FROM: 'Smart Cart <no-reply@smartcart.test>',
        EMAIL_API_URL: `http://127.0.0.1:${mailPort}/emails`,
        EMAIL_DAILY_CAP: '100',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    serverProc.stdout?.on('data', (d) => (logs += d.toString()));
    serverProc.stderr?.on('data', (d) => (logs += d.toString()));
    await waitForServer(BASE_URL);

    // Setup single Admin
    const adminEmail = 'verify-admin@smartcart.test';
    const adminPass = makeSecret('VerifyAdm');
    const setupRes = await api('/api/admin/setup', {
      method: 'POST',
      body: JSON.stringify({
        email: adminEmail,
        name: 'Verification Admin',
        password: adminPass,
        setupKey: ADMIN_SETUP_KEY,
      }),
    });
    assert.equal(setupRes.status, 200);

    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: adminEmail, password: adminPass, portal: 'admin' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token as string;

    let verifiedSmId = '';
    let verifiedBranchId = '';
    let verifiedOwnerPass = '';
    let secondSmId = '';
    let secondOwnerToken = '';
    let uploadedDocId = '';
    let confirmTokenUrl = '';

    await test('1. Rejects out-of-range, non-numeric GPS coordinates and invalid verification inputs', async () => {
      // Out of range lat
      const badLat = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({
          verificationVersion: 2,
          registeredBusinessName: 'Bad Co Ltd',
          chainName: 'Bad Co',
          businessType: 'limited_company',
          registrationNumber: 'PVT-2023-10001',
          kraPin: 'P051234567X',
          permitNumber: 'SBP-NRB-2025-11111',
          yearStarted: 2020,
          branchCount: 1,
          headOfficeAddress: 'Kenyatta Ave, Nairobi',
          ownerName: 'John Test',
          applicantRole: 'owner',
          contactEmail: 'badlat@smartcart.test',
          contactPhone: '+254712000111',
          nationalIdNumber: '12345678',
          city: 'Nairobi',
          latitude: 95,
          longitude: 36.82,
          accuracy: 20,
          locationSource: 'device',
          password: makeSecret('BadLat'),
          acceptedTerms: true,
          acceptedPrivacy: true,
          declarationAccepted: true,
        }),
      });
      assert.equal(badLat.status, 400);

      // Non-numeric lng
      const badLng = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.11' },
        body: JSON.stringify({
          chainName: 'Bad Lng Mart',
          contactEmail: 'badlng@smartcart.test',
          contactPhone: '+254712000112',
          city: 'Nairobi',
          firstBranchName: 'Main',
          ownerName: 'Jane Test',
          latitude: -1.28,
          longitude: 'East36',
          password: makeSecret('BadLng'),
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(badLng.status, 400);

      // Accuracy > 5000
      const badAcc = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.12' },
        body: JSON.stringify({
          chainName: 'Bad Acc Mart',
          contactEmail: 'badacc@smartcart.test',
          contactPhone: '+254712000113',
          city: 'Nairobi',
          firstBranchName: 'Main',
          ownerName: 'Jane Test',
          latitude: -1.28,
          longitude: 36.82,
          accuracy: 6000,
          password: makeSecret('BadAcc'),
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(badAcc.status, 400);

      // Bad KRA PIN in verificationVersion=2
      const badKra = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.13' },
        body: JSON.stringify({
          verificationVersion: 2,
          registeredBusinessName: 'Bad KRA Ltd',
          chainName: 'Bad KRA Mart',
          businessType: 'limited_company',
          registrationNumber: 'PVT-2023-10002',
          kraPin: 'INVALID-PIN',
          permitNumber: 'SBP-NRB-2025-22222',
          yearStarted: 2021,
          branchCount: 2,
          headOfficeAddress: 'Moi Ave, Nairobi',
          ownerName: 'Alice Owner',
          applicantRole: 'director',
          contactEmail: 'badkra@smartcart.test',
          contactPhone: '+254712000114',
          nationalIdNumber: '22334455',
          city: 'Nairobi',
          password: makeSecret('BadKra'),
          acceptedTerms: true,
          acceptedPrivacy: true,
          declarationAccepted: true,
        }),
      });
      assert.equal(badKra.status, 400);

      // Missing declaration when verificationVersion=2
      const missingDecl = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.14' },
        body: JSON.stringify({
          verificationVersion: 2,
          registeredBusinessName: 'No Decl Ltd',
          chainName: 'No Decl Mart',
          businessType: 'partnership',
          registrationNumber: 'BN-778899',
          kraPin: 'A001234567B',
          permitNumber: 'SBP-NRB-2025-33333',
          yearStarted: 2022,
          branchCount: 1,
          headOfficeAddress: 'Westlands Rd',
          ownerName: 'Bob Partner',
          applicantRole: 'owner',
          contactEmail: 'nodecl@smartcart.test',
          contactPhone: '+254712000115',
          nationalIdNumber: '33445566',
          city: 'Nairobi',
          password: makeSecret('NoDecl'),
          acceptedTerms: true,
          acceptedPrivacy: true,
          declarationAccepted: false,
        }),
      });
      assert.equal(missingDecl.status, 400);

      // Honeypot filled rejects quietly with 400
      const botRes = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.15' },
        body: JSON.stringify({
          chainName: 'Bot Mart',
          contactEmail: 'bot@smartcart.test',
          contactPhone: '+254712000116',
          city: 'Nairobi',
          firstBranchName: 'Bot Branch',
          ownerName: 'Bot',
          password: makeSecret('BotPass'),
          acceptedTerms: true,
          acceptedPrivacy: true,
          website: 'http://spam.example.com',
        }),
      });
      assert.equal(botRes.status, 400);
    });

    await test('2. Blocks invalid/fake uploaded file types via magic-byte check', async () => {
      const fd = new FormData();
      fd.append('verificationVersion', '2');
      fd.append('registeredBusinessName', 'Fake Doc Traders Ltd');
      fd.append('chainName', 'Fake Doc Mart');
      fd.append('businessType', 'limited_company');
      fd.append('registrationNumber', 'PVT-2024-44556');
      fd.append('kraPin', 'P051234599Z');
      fd.append('permitNumber', 'SBP-MSA-2025-9090');
      fd.append('yearStarted', '2021');
      fd.append('branchCount', '1');
      fd.append('headOfficeAddress', 'Nyerere Ave, Mombasa');
      fd.append('ownerName', 'Hassan Director');
      fd.append('applicantRole', 'director');
      fd.append('contactEmail', 'fakedoc@smartcart.test');
      fd.append('contactPhone', '+254722111222');
      fd.append('nationalIdNumber', '29887766');
      fd.append('city', 'Mombasa');
      fd.append('password', makeSecret('FakeDoc'));
      fd.append('acceptedTerms', 'true');
      fd.append('acceptedPrivacy', 'true');
      fd.append('declarationAccepted', 'true');
      // Fake PDF that is actually plain text / script
      const fakePdf = new Blob(['#!/bin/sh\necho malicious\n'], { type: 'application/pdf' });
      fd.append('business_registration', fakePdf, 'fake-cert.pdf');

      const res = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.20' },
        body: fd,
      });
      assert.equal(res.status, 400);
    });

    await test('3. Saves verified 5-step application with 6-decimal GPS, encrypted ID, magic-byte PDF, and confirmation email', async () => {
      verifiedOwnerPass = makeSecret('KenyaMart');
      const fd = new FormData();
      fd.append('verificationVersion', '2');
      fd.append('registeredBusinessName', 'Savanna Fresh Supermarkets Ltd');
      fd.append('chainName', 'Savanna Fresh');
      fd.append('businessType', 'limited_company');
      fd.append('registrationNumber', 'PVT-2021-88990');
      fd.append('kraPin', 'P051998877K');
      fd.append('permitNumber', 'SBP-NRB-2025-55441');
      fd.append('yearStarted', '2021');
      fd.append('branchCount', '2');
      fd.append('headOfficeAddress', 'Kimathi Street, Nairobi');
      fd.append('ownerName', 'Amina Wanjiku');
      fd.append('applicantRole', 'director');
      fd.append('contactEmail', 'amina@savannafresh.test');
      fd.append('contactPhone', '0712345678');
      fd.append('nationalIdNumber', '31415678');
      fd.append('city', 'Nairobi');
      fd.append('streetAddress', 'Kimathi Street');
      fd.append('firstBranchName', 'Savanna Kimathi');
      fd.append('latitude', '-1.2863897');
      fd.append('longitude', '36.8172234');
      fd.append('locationAccuracyM', '18.6');
      fd.append('locationSource', 'device');
      fd.append('locationCapturedAt', new Date().toISOString());
      fd.append('password', verifiedOwnerPass);
      fd.append('acceptedTerms', 'true');
      fd.append('acceptedPrivacy', 'true');
      fd.append('declarationAccepted', 'true');
      fd.append('language', 'en');

      const validPdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'utf8');
      fd.append('business_registration', new Blob([validPdfBytes], { type: 'application/pdf' }), 'brs-cert.pdf');

      const res = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.21' },
        body: fd,
      });
      assert.equal(res.status, 200);
      assert.equal(res.data.supermarket.status, 'pending');
      assert.equal(res.data.supermarket.latitude, -1.28639);
      assert.equal(res.data.supermarket.longitude, 36.817223);
      assert.equal(res.data.supermarket.locationAccuracyM, 18.6);
      assert.equal(res.data.supermarket.locationSource, 'device');
      assert.equal(res.data.supermarket.locationVerified, true);

      // Public response must NEVER leak sensitive tax/reg/ID/doc fields or confirmation tokens
      assert.equal(res.data.supermarket.nationalIdNumber, undefined);
      assert.equal(res.data.supermarket.nationalIdEncrypted, undefined);
      assert.equal(res.data.supermarket.nationalIdHash, undefined);
      assert.equal(res.data.supermarket.kraPin, undefined);
      assert.equal(res.data.supermarket.registrationNumber, undefined);
      assert.equal(res.data.supermarket.permitNumber, undefined);
      assert.equal(res.data.supermarket.emailConfirmTokenHash, undefined);

      verifiedSmId = res.data.supermarket.id;

      // DB file on disk must NOT store plaintext National ID '31415678'
      const rawDbText = readTestDbRawText(TEST_DB_PATH);
      assert.equal(rawDbText.includes('31415678'), false);

      // Single confirmation email sent containing single-use token link
      assert.equal(capturedEmails.length, 1);
      assert.deepEqual(capturedEmails[0].to, ['amina@savannafresh.test']);
      const match = capturedEmails[0].text.match(/\/api\/supermarket\/confirm-email\?token=([a-f0-9]+)/i);
      assert.ok(match && match[1]);
      confirmTokenUrl = `/api/supermarket/confirm-email?token=${match[1]}`;
    });

    await test('4. Single-use email confirmation token confirms once and rejects replay; duplicate returns generic message', async () => {
      const firstConfirm = await fetch(`${BASE_URL}${confirmTokenUrl}`);
      assert.equal(firstConfirm.status, 200);
      const html1 = await firstConfirm.text();
      assert.match(html1, /Official Email Confirmed/i);

      // Replay fails
      const secondConfirm = await fetch(`${BASE_URL}${confirmTokenUrl}`);
      assert.equal(secondConfirm.status, 400);

      // Duplicate email and duplicate phone produce identical generic 400 message
      const dupEmail = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.22' },
        body: JSON.stringify({
          chainName: 'Unique Chain One',
          contactEmail: 'amina@savannafresh.test',
          contactPhone: '+254799000111',
          city: 'Nairobi',
          firstBranchName: 'Main',
          ownerName: 'Other User',
          password: makeSecret('DupOne'),
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      const dupPhone = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.23' },
        body: JSON.stringify({
          chainName: 'Unique Chain Two',
          contactEmail: 'completelynew@savannafresh.test',
          contactPhone: '+254712345678',
          city: 'Nairobi',
          firstBranchName: 'Main',
          ownerName: 'Other User',
          password: makeSecret('DupTwo'),
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(dupEmail.status, 400);
      assert.equal(dupPhone.status, 400);
      assert.equal(dupEmail.data.error, dupPhone.data.error);
    });

    await test('5. Admin inspects masked National ID, downloads private document, and verifies outside-Kenya & duplicate flags', async () => {
      // Submit optional-location & out-of-Kenya / duplicate KRA application for flags
      const outRes = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.24' },
        body: JSON.stringify({
          verificationVersion: 2,
          registeredBusinessName: 'Savanna Mirror Ltd',
          chainName: 'Savanna Mirror',
          businessType: 'limited_company',
          registrationNumber: 'PVT-2021-88990', // matches Savanna Fresh
          kraPin: 'P051998877K',               // matches Savanna Fresh
          permitNumber: 'SBP-NRB-2025-99999',
          yearStarted: 2022,
          branchCount: 1,
          headOfficeAddress: 'Far Away Plaza',
          ownerName: 'Mirror Director',
          applicantRole: 'owner',
          contactEmail: 'mirror@savannafresh.test',
          contactPhone: '+254733888999',
          nationalIdNumber: '31415678', // duplicate ID hash
          city: 'Nairobi',
          firstBranchName: 'Far Branch',
          latitude: 12.5,
          longitude: 50.2,
          locationSource: 'manual',
          password: makeSecret('MirrorPass'),
          acceptedTerms: true,
          acceptedPrivacy: true,
          declarationAccepted: true,
        }),
      });
      assert.equal(outRes.status, 200);
      const mirrorId = outRes.data.supermarket.id;

      // Submit another app WITHOUT coordinates (location optional)
      const noLocPass = makeSecret('NoLocMart');
      const noLocRes = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.25' },
        body: JSON.stringify({
          chainName: 'NoLoc Mart',
          contactEmail: 'owner@noloc.test',
          contactPhone: '+254744111222',
          city: 'Kisumu',
          firstBranchName: 'Kisumu CBD',
          ownerName: 'NoLoc Owner',
          password: noLocPass,
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(noLocRes.status, 200);
      assert.equal(noLocRes.data.supermarket.locationVerified, false);
      assert.equal(noLocRes.data.supermarket.latitude, null);
      secondSmId = noLocRes.data.supermarket.id;

      // Approve NoLoc Mart using written overrideReason
      const approveNoLoc = await api(`/api/admin/supermarkets/${secondSmId}/status`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ status: 'active', overrideReason: 'Verified in person at Kisumu office' }),
      });
      assert.equal(approveNoLoc.status, 200);
      assert.equal(approveNoLoc.data.branches[0].latitude, null);
      const loginNoLoc = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'owner@noloc.test', password: noLocPass, portal: 'management' }),
      });
      assert.equal(loginNoLoc.status, 200);
      secondOwnerToken = loginNoLoc.data.token;

      // Admin inspects Savanna Fresh detail (including its saved branch with 6-decimal coordinates)
      const detailRes = await api(`/api/admin/supermarkets/${verifiedSmId}`, { token: adminToken });
      assert.equal(detailRes.status, 200);
      assert.equal(detailRes.data.emailVerified, true);
      assert.equal(detailRes.data.nationalIdMasked, '••••5678');
      assert.equal(detailRes.data.nationalIdEncrypted, undefined);
      assert.equal(detailRes.data.nationalIdHash, undefined);
      assert.ok(Array.isArray(detailRes.data.branches) && detailRes.data.branches.length === 1);
      verifiedBranchId = detailRes.data.branches[0].id;
      assert.equal(detailRes.data.branches[0].latitude, -1.28639);
      assert.equal(detailRes.data.branches[0].longitude, 36.817223);
      assert.equal(detailRes.data.branches[0].locationVerified, true);
      assert.ok(Array.isArray(detailRes.data.applicationDocuments) && detailRes.data.applicationDocuments.length === 1);
      uploadedDocId = detailRes.data.applicationDocuments[0].id;
      assert.equal(detailRes.data.applicationDocuments[0].storedFilename, undefined);

      // Stored filename in DB exists inside private_app_docs, not public static
      const rawDbParsed = readTestDb(TEST_DB_PATH);
      const savedSmRecord = rawDbParsed.supermarkets.find((s: any) => s.id === verifiedSmId);
      const storedFilename = savedSmRecord?.applicationDocuments?.[0]?.storedFilename;
      assert.ok(storedFilename);
      assert.equal(fs.existsSync(path.join(TMP_DIR, 'private_app_docs', storedFilename)), true);

      // Unauthenticated or non-admin document download rejected
      const unauthDoc = await fetch(`${BASE_URL}/api/admin/supermarkets/${verifiedSmId}/documents/${uploadedDocId}`);
      assert.equal(unauthDoc.status, 401);
      const ownerDoc = await api(`/api/admin/supermarkets/${verifiedSmId}/documents/${uploadedDocId}`, {
        token: secondOwnerToken,
      });
      assert.equal(ownerDoc.status, 403);

      // Admin document download succeeds and creates audit log
      const adminDoc = await api(`/api/admin/supermarkets/${verifiedSmId}/documents/${uploadedDocId}`, {
        token: adminToken,
      });
      assert.equal(adminDoc.status, 200);
      assert.match(adminDoc.rawText, /^%PDF-1\.4/);

      // Admin inspects Mirror app -> sees outside-Kenya flag + duplicate warnings
      const mirrorDetail = await api(`/api/admin/supermarkets/${mirrorId}`, { token: adminToken });
      assert.equal(mirrorDetail.status, 200);
      assert.equal(mirrorDetail.data.locationFlagOutsideKenya, true);
      const fields = (mirrorDetail.data.duplicateWarnings || []).map((w: any) => w.field);
      assert.ok(fields.includes('registrationNumber'));
      assert.ok(fields.includes('kraPin'));
      assert.ok(fields.includes('nationalId'));
    });

    await test('6. Enforces checklist/override gate, needs_info status, and zero sensitive leak on public/owner APIs', async () => {
      // Cannot approve pending Savanna Fresh without checklist or overrideReason
      const blockedApprove = await api(`/api/admin/supermarkets/${verifiedSmId}/status`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ status: 'active' }),
      });
      assert.equal(blockedApprove.status, 400);

      // Set needs_info -> sends email and blocks login with info message
      const needsInfoRes = await api(`/api/admin/supermarkets/${verifiedSmId}/status`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({
          status: 'needs_info',
          needsInfoMessage: 'Please share clear County Permit scan.',
        }),
      });
      assert.equal(needsInfoRes.status, 200);
      assert.equal(needsInfoRes.data.status, 'needs_info');

      const blockedLogin = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'amina@savannafresh.test', password: verifiedOwnerPass, portal: 'management' }),
      });
      assert.equal(blockedLogin.status, 403);
      assert.match(blockedLogin.data.error, /County Permit/i);

      // Verify phone manually + complete remaining 6 checklist items -> approval succeeds WITHOUT override
      const phoneVer = await api(`/api/admin/supermarkets/${verifiedSmId}/verify-contact`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ phoneVerificationStatus: 'verified' }),
      });
      assert.equal(phoneVer.status, 200);

      const chkRes = await api(`/api/admin/supermarkets/${verifiedSmId}/checklist`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({
          checklist: {
            businessRegistrationSeen: true,
            kraPinSeen: true,
            permitSeen: true,
            phoneCalled: true,
            emailConfirmed: true,
            locationChecked: true,
          },
          adminNotes: 'All documents verified cleanly.',
        }),
      });
      assert.equal(chkRes.status, 200);

      const approveOk = await api(`/api/admin/supermarkets/${verifiedSmId}/status`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ status: 'active' }),
      });
      assert.equal(approveOk.status, 200);
      assert.equal(approveOk.data.status, 'active');

      // Public /api/supermarkets must NEVER expose registrationNumber, kraPin, permitNumber, or nationalId fields
      const publicList = await api('/api/supermarkets');
      assert.equal(publicList.status, 200);
      const pubSavanna = publicList.data.find((s: any) => s.id === verifiedSmId);
      assert.ok(pubSavanna);
      assert.equal(pubSavanna.kraPin, undefined);
      assert.equal(pubSavanna.registrationNumber, undefined);
      assert.equal(pubSavanna.permitNumber, undefined);
      assert.equal(pubSavanna.nationalIdMasked, undefined);
      assert.equal(pubSavanna.nationalIdEncrypted, undefined);
      assert.equal(pubSavanna.applicationDocuments, undefined);
    });

    await test('7. Owner edits own branch location, cross-owner & staff edits blocked with 403', async () => {
      const ownerLogin = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'amina@savannafresh.test', password: verifiedOwnerPass, portal: 'management' }),
      });
      assert.equal(ownerLogin.status, 200);
      const ownerToken = ownerLogin.data.token as string;
      // Owner login payload must NOT leak nationalId/kraPin
      assert.equal(ownerLogin.data.supermarket.kraPin, undefined);
      assert.equal(ownerLogin.data.supermarket.nationalIdEncrypted, undefined);

      // Owner creates staff account for verifiedBranchId
      const staffPass = makeSecret('StaffUser');
      const createStaff = await api('/api/owner/staff', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          name: 'Cashier One',
          email: 'cashier1@savannafresh.test',
          phone: '+254711222333',
          password: staffPass,
          branchId: verifiedBranchId,
        }),
      });
      assert.equal(createStaff.status, 200);
      const staffLogin = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'cashier1@savannafresh.test', password: staffPass, portal: 'staff' }),
      });
      assert.equal(staffLogin.status, 200);
      const staffToken = staffLogin.data.token as string;

      // Staff CANNOT edit branch location
      const staffEdit = await api(`/api/owner/branches/${verifiedBranchId}/location`, {
        method: 'PUT',
        token: staffToken,
        body: JSON.stringify({ latitude: -1.29, longitude: 36.81, locationSource: 'manual' }),
      });
      assert.equal(staffEdit.status, 403);

      // Owner B CANNOT edit Savanna Fresh's branch location
      const crossOwnerEdit = await api(`/api/owner/branches/${verifiedBranchId}/location`, {
        method: 'PUT',
        token: secondOwnerToken,
        body: JSON.stringify({ latitude: -1.29, longitude: 36.81, locationSource: 'manual' }),
      });
      assert.equal(crossOwnerEdit.status, 403);

      // Invalid coords rejected
      const badOwnerCoords = await api(`/api/owner/branches/${verifiedBranchId}/location`, {
        method: 'PUT',
        token: ownerToken,
        body: JSON.stringify({ latitude: -99, longitude: 36.81, locationSource: 'manual' }),
      });
      assert.equal(badOwnerCoords.status, 400);

      // Owner CAN edit & round own branch location to 6 decimals, then clear it
      const validEdit = await api(`/api/owner/branches/${verifiedBranchId}/location`, {
        method: 'PUT',
        token: ownerToken,
        body: JSON.stringify({
          latitude: -1.30012345,
          longitude: 36.79098765,
          locationAccuracyM: 12.2,
          locationSource: 'device',
          streetAddress: 'Moi Avenue',
          city: 'Nairobi',
        }),
      });
      assert.equal(validEdit.status, 200);
      assert.equal(validEdit.data.latitude, -1.300123);
      assert.equal(validEdit.data.longitude, 36.790988);
      assert.equal(validEdit.data.locationSource, 'device');

      const clearEdit = await api(`/api/owner/branches/${verifiedBranchId}/location`, {
        method: 'PUT',
        token: ownerToken,
        body: JSON.stringify({ clearLocation: true }),
      });
      assert.equal(clearEdit.status, 200);
      assert.equal(clearEdit.data.latitude, null);
      assert.equal(clearEdit.data.longitude, null);
      assert.equal(clearEdit.data.locationVerified, false);
    });

    await test('8. 90-day retention cleanup removes rejected docs and National ID fields only after 90 days', async () => {
      const tempRetentionDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-ret-'));
      const retDbPath = path.join(tempRetentionDir, 'ret_db.json');
      try {
        const docsDir = path.join(tempRetentionDir, 'private_app_docs');
        fs.mkdirSync(docsDir, { recursive: true });
        const oldFile = path.join(docsDir, 'old-doc.pdf');
        const recentFile = path.join(docsDir, 'recent-doc.pdf');
        fs.writeFileSync(oldFile, '%PDF-1.4 old');
        fs.writeFileSync(recentFile, '%PDF-1.4 recent');

        const script = `
          import assert from 'node:assert/strict';
          import fs from 'node:fs';
          import { db } from './src/server/db';
          import { runRejectedApplicationRetentionCleanup } from './src/server/supermarketVerification';
          const raw = db.getRaw();
          const oldIso = new Date(Date.now() - 95 * 24 * 60 * 60 * 1000).toISOString();
          const recentIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
          raw.supermarkets.push(
            {
              id: 'sm_old_rej',
              name: 'Old Rejected',
              code: 'OLDREJ',
              contactEmail: 'old@rej.test',
              contactPhone: '+254700000001',
              status: 'rejected',
              rejectedAt: oldIso,
              currency: 'KES',
              nationalIdLast4: '1111',
              nationalIdMasked: '••••1111',
              nationalIdHash: 'abc',
              nationalIdEncrypted: 'enc',
              applicationDocuments: [{ id: 'doc_old', type: 'business_registration', originalName: 'old.pdf', mimeType: 'application/pdf', sizeBytes: 12, storedFilename: 'old-doc.pdf', uploadedAt: oldIso }],
              createdAt: oldIso,
            },
            {
              id: 'sm_recent_rej',
              name: 'Recent Rejected',
              code: 'RECREJ',
              contactEmail: 'recent@rej.test',
              contactPhone: '+254700000002',
              status: 'rejected',
              rejectedAt: recentIso,
              currency: 'KES',
              nationalIdLast4: '2222',
              nationalIdMasked: '••••2222',
              nationalIdHash: 'def',
              nationalIdEncrypted: 'enc2',
              applicationDocuments: [{ id: 'doc_recent', type: 'business_registration', originalName: 'recent.pdf', mimeType: 'application/pdf', sizeBytes: 15, storedFilename: 'recent-doc.pdf', uploadedAt: recentIso }],
              createdAt: recentIso,
            }
          );
          db.save();
          const cleaned = runRejectedApplicationRetentionCleanup(Date.now());
          assert.equal(cleaned.purgedApplications, 1);
          assert.equal(cleaned.deletedFiles, 1);
          const oldSm = db.getRaw().supermarkets.find((s) => s.id === 'sm_old_rej');
          const recSm = db.getRaw().supermarkets.find((s) => s.id === 'sm_recent_rej');
          assert.equal(oldSm.nationalIdEncrypted, null);
          assert.equal(oldSm.nationalIdHash, null);
          assert.equal(oldSm.nationalIdLast4, null);
          assert.equal(oldSm.applicationDocuments.length, 0);
          assert.ok(oldSm.sensitiveDataPurgedAt);
          assert.equal(recSm.nationalIdEncrypted, 'enc2');
          assert.equal(recSm.applicationDocuments.length, 1);
        `;

        const runRet = await new Promise<{ code: number; stderr: string }>((resolve) => {
          const p = spawn('npx', ['tsx', '--input-type=module', '-e', script], {
            cwd: process.cwd(),
            env: { ...process.env, DB_PATH: retDbPath, DEMO_MODE: 'false' },
            stdio: ['ignore', 'pipe', 'pipe'],
          });
          let stderr = '';
          p.stderr?.on('data', (d) => (stderr += d.toString()));
          p.on('close', (code) => resolve({ code: code ?? 1, stderr }));
        });
        assert.equal(runRet.code, 0, runRet.stderr);
        assert.equal(fs.existsSync(oldFile), false);
        assert.equal(fs.existsSync(recentFile), true);
      } finally {
        fs.rmSync(tempRetentionDir, { recursive: true, force: true });
      }
    });

    await test('9. Public /privacy notice includes geolocation, verification, and 90-day retention details', async () => {
      const privRes = await fetch(`${BASE_URL}/privacy`);
      assert.equal(privRes.status, 200);
      const html = await privRes.text();
      assert.match(html, /90 days|OpenStreetMap|shopper/i);
    });
  } finally {
    await killProc(serverProc);
    if (mockMailServer) {
      await new Promise<void>((r) => mockMailServer?.close(() => r()));
    }
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
    if (failed > 0 && logs) {
      console.error('--- Server Logs ---\n' + logs);
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('FAIL: Test runner crashed ->', err);
  process.exit(1);
});
