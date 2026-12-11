import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const TEST_PORT = 4800 + crypto.randomInt(0, 200);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-admin-platform-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_admin_platform_db.json');
const ADMIN_SETUP_KEY = `TestAdminKey_${crypto.randomBytes(12).toString('hex')}`;
const ID_ENCRYPTION_KEY = `TestIdEncKey_${crypto.randomBytes(16).toString('hex')}`;
const TEST_GEMINI_KEY = `FakeGeminiSecret_${crypto.randomBytes(8).toString('hex')}`;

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

  console.log(`\n[admin-platform-test] Starting isolated server on port ${TEST_PORT} (BACKUP_KEEP=2)...`);
  serverProc = spawn('npx', ['tsx', 'server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB_PATH,
      ADMIN_SETUP_KEY,
      ID_ENCRYPTION_KEY,
      GEMINI_API_KEY: TEST_GEMINI_KEY,
      BACKUP_KEEP: '2',
      BACKUP_INTERVAL_HOURS: '24',
      DEMO_MODE: 'false',
      TRUST_PROXY: 'true',
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(BASE_URL);

    // Setup Admin
    const adminEmail = 'admin-plat@smartcart.local';
    const setupRes = await api('/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.1' },
      body: JSON.stringify({ email: adminEmail, name: 'Platform Admin', setupKey: ADMIN_SETUP_KEY }),
    });
    assert.equal(setupRes.status, 200);
    const adminLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: adminEmail, password: setupRes.data.tempPassword, portal: 'admin' }),
    });
    let adminToken = adminLogin.data.token;
    const adminPass = makeSecret('AdminPlat');
    await api('/api/admin/change-first-password', {
      method: 'POST',
      token: adminToken,
      body: JSON.stringify({ currentPassword: setupRes.data.tempPassword, newPassword: adminPass }),
    });

    // Apply & activate Owner
    const ownerEmail = 'owner-plat@example.com';
    const ownerPass = makeSecret('OwnerPlat');
    const applyRes = await api('/api/supermarket/apply', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.2' },
      body: JSON.stringify({
        chainName: 'Platform Mart',
        contactEmail: ownerEmail,
        contactPhone: '+254711000999',
        city: 'Nairobi',
        firstBranchName: 'Platform Branch',
        ownerName: 'Platform Owner',
        password: ownerPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(applyRes.status, 200);
    await api(`/api/admin/supermarkets/${applyRes.data.supermarket.id}/status`, {
      method: 'PUT',
      token: adminToken,
      body: JSON.stringify({ status: 'active', overrideReason: 'Automated test suite approval' }),
    });
    const ownerLogin = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: ownerEmail, password: ownerPass, portal: 'management' }),
    });
    const ownerToken = ownerLogin.data.token;

    // Register Shopper
    const shopperPass = makeSecret('ShopPlat');
    const regShopper = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.11' },
      body: JSON.stringify({
        name: 'Shopper Plat',
        email: 'shopper-plat@example.com',
        phone: '+254700123456',
        password: shopperPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(regShopper.status, 200);
    const shopperToken = regShopper.data.token;

    // TEST 1: Feedback button workflow (sanitization, rate limit, privacy, mark-read, aggregate CSV export)
    let createdFeedbackId = '';
    await check('1. Feedback strips HTML, rate-limits, restricts inbox to admin, and exports aggregate CSV', async () => {
      assert.equal((await api('/api/feedback', { method: 'POST', body: JSON.stringify({ rating: 5, category: 'idea', note: 'Hi' }) })).status, 401);
      assert.equal(
        (await api('/api/feedback', { method: 'POST', token: adminToken, body: JSON.stringify({ rating: 5, category: 'idea', note: 'Hi' }) })).status,
        403
      );

      // Invalid rating & empty note
      assert.equal(
        (await api('/api/feedback', { method: 'POST', token: shopperToken, body: JSON.stringify({ rating: 6, category: 'idea', note: 'Bad' }) })).status,
        400
      );
      assert.equal(
        (await api('/api/feedback', { method: 'POST', token: shopperToken, body: JSON.stringify({ rating: 4, category: 'bug', note: '   ' }) })).status,
        400
      );

      const goodFb = await api('/api/feedback', {
        method: 'POST',
        token: shopperToken,
        headers: { 'x-forwarded-for': '198.51.100.70' },
        body: JSON.stringify({
          rating: 5,
          category: 'idea',
          note: '<script>alert("xss")</script>Add dark receipt preview please!',
        }),
      });
      assert.equal(goodFb.status, 201);
      createdFeedbackId = goodFb.data.feedback.id;
      assert.equal(goodFb.data.feedback.message.includes('<script>'), false);
      assert.ok(goodFb.data.feedback.message.includes('Add dark receipt preview please!'));

      // Non-admin cannot mark read or export aggregates
      assert.equal((await api(`/api/admin/feedback/${createdFeedbackId}/read`, { method: 'PUT', token: shopperToken })).status, 403);
      assert.equal((await api('/api/admin/feedback/export', { token: ownerToken })).status, 403);

      // Admin marks read and exports aggregate CSV (zero PII)
      const markRead = await api(`/api/admin/feedback/${createdFeedbackId}/read`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ isRead: true }),
      });
      assert.equal(markRead.status, 200);
      assert.equal(markRead.data.ticket.isRead, true);

      const exportCsv = await api('/api/admin/feedback/export?format=csv', { token: adminToken });
      assert.equal(exportCsv.status, 200);
      assert.ok(exportCsv.rawText.includes('metric,key,count'));
      assert.equal(exportCsv.rawText.includes('shopper-plat@example.com'), false);
      assert.equal(exportCsv.rawText.includes('Add dark receipt preview'), false);

      // Owner submits feedback > 5 times from same user/IP -> triggers 429 rate limit
      let hit429 = false;
      for (let i = 0; i < 8; i += 1) {
        const res = await api('/api/feedback', {
          method: 'POST',
          token: ownerToken,
          headers: { 'x-forwarded-for': '198.51.100.71' },
          body: JSON.stringify({ rating: 4, category: 'praise', note: `Feedback item ${i}` }),
        });
        if (res.status === 429) {
          hit429 = true;
          break;
        }
      }
      assert.equal(hit429, true);
    });

    // TEST 2: System Health (admin-only, zero secrets)
    await check('2. System Health returns operational metrics to admin only with zero leaked secrets', async () => {
      assert.equal((await api('/api/admin/health')).status, 401);
      assert.equal((await api('/api/admin/health', { token: shopperToken })).status, 403);
      assert.equal((await api('/api/admin/health', { token: ownerToken })).status, 403);

      const health = await api('/api/admin/health', { token: adminToken });
      assert.equal(health.status, 200);
      assert.equal(typeof health.data.uptimeSeconds, 'number');
      assert.equal(typeof health.data.dbSizeBytes, 'number');
      assert.equal(health.data.isDbWritable, true);
      assert.equal(health.data.backupKeepCount, 2);
      assert.equal(typeof health.data.activeSessionsCount, 'number');
      // Verify zero secrets appear anywhere in JSON response
      assert.equal(health.rawText.includes(ADMIN_SETUP_KEY), false);
      assert.equal(health.rawText.includes(TEST_GEMINI_KEY), false);
      assert.equal(health.rawText.includes('ADMIN_SETUP_KEY'), false);
      assert.equal(health.rawText.includes('GEMINI_API_KEY'), false);
    });

    // TEST 3: Backups (admin-only, pruning to BACKUP_KEEP, corrupt JSON reject, valid restore invalidates all sessions)
    await check('3. Backups enforce admin role, prune to BACKUP_KEEP, reject corrupt restores, and clear all sessions on restore', async () => {
      assert.equal((await api('/api/admin/backups')).status, 401);
      assert.equal((await api('/api/admin/backups', { token: shopperToken })).status, 403);
      assert.equal((await api('/api/admin/backups', { method: 'POST', token: ownerToken })).status, 403);

      // Create 4 manual backups -> retention prunes to 2
      let latestFilename = '';
      for (let i = 0; i < 4; i += 1) {
        const cr = await api('/api/admin/backups', { method: 'POST', token: adminToken });
        assert.equal(cr.status, 201);
        latestFilename = cr.data.backup.filename;
        await new Promise((r) => setTimeout(r, 15));
      }
      const listRes = await api('/api/admin/backups', { token: adminToken });
      assert.equal(listRes.status, 200);
      assert.equal(listRes.data.backups.length, 2);

      // Download backup JSON
      const dl = await api(`/api/admin/backups/${latestFilename}/download`, { token: adminToken });
      assert.equal(dl.status, 200);
      assert.ok(Array.isArray(dl.data.users));

      // Wrong admin password rejected (401)
      const badPassRestore = await api('/api/admin/backups/restore', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({ password: 'WrongPassword123!', backupJson: dl.rawText }),
      });
      assert.equal(badPassRestore.status, 401);

      // Corrupt JSON syntax rejected (400) and live session remains valid
      const corruptRestore = await api('/api/admin/backups/restore', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({ password: adminPass, backupJson: '{corrupt-json' }),
      });
      assert.equal(corruptRestore.status, 400);
      assert.equal((await api('/api/admin/health', { token: adminToken })).status, 200);

      // Invalid schema rejected (400)
      const invalidSchemaRestore = await api('/api/admin/backups/restore', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({ password: adminPass, backupJson: JSON.stringify({ wrong: true }) }),
      });
      assert.equal(invalidSchemaRestore.status, 400);

      // Valid restore succeeds, saves pre-restore backup, and clears ALL active sessions
      const validRestore = await api('/api/admin/backups/restore', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({ password: adminPass, backupJson: dl.rawText }),
      });
      assert.equal(validRestore.status, 200);
      assert.equal(validRestore.data.sessionsCleared, true);
      assert.ok(validRestore.data.preRestoreBackup?.filename?.includes('pre-restore'));

      // Both old adminToken AND old shopperToken MUST now return 401
      assert.equal((await api('/api/admin/health', { token: adminToken })).status, 401);
      assert.equal((await api('/api/shopper/receipts', { token: shopperToken })).status, 401);

      // Admin can sign in fresh cleanly after restore
      const relogin = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: adminEmail, password: adminPass, portal: 'admin' }),
      });
      assert.equal(relogin.status, 200);
      assert.equal((await api('/api/admin/health', { token: relogin.data.token })).status, 200);
    });
  } finally {
    killProc(serverProc);
    serverProc = null;
  }

  // PART 2: Non-writable DB_PATH & Backups Disabled Resilience Tests
  const roDir = path.join(TMP_DIR, 'readonly_storage');
  const roDbPath = path.join(roDir, 'smartcart_readonly_db.json');
  const RO_PORT = TEST_PORT + 1;
  const RO_BASE_URL = `http://127.0.0.1:${RO_PORT}`;
  const RO_ADMIN_SETUP_KEY = `RoAdminKey_${crypto.randomBytes(12).toString('hex')}`;
  let roProc: ChildProcess | null = null;
  let roLogs = '';

  const roApi = async (
    pathname: string,
    options: Omit<RequestInit, 'headers'> & { token?: string; headers?: Record<string, string> } = {}
  ) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };
    if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
    const res = await fetch(`${RO_BASE_URL}${pathname}`, { ...options, headers });
    const rawText = await res.text();
    let data: any = rawText;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      // non-json
    }
    return { status: res.status, data, rawText };
  };

  try {
    fs.mkdirSync(roDir, { recursive: true });
    fs.chmodSync(roDir, 0o555);

    console.log(`\n[admin-platform-test] Starting read-only DB_PATH test server on port ${RO_PORT}...`);
    roProc = spawn('npx', ['tsx', 'server.ts'], {
      cwd: process.cwd(),
      detached: true,
      env: {
        ...process.env,
        PORT: String(RO_PORT),
        DB_PATH: roDbPath,
        ADMIN_SETUP_KEY: RO_ADMIN_SETUP_KEY,
        ID_ENCRYPTION_KEY,
        DEMO_MODE: 'false',
        TRUST_PROXY: 'true',
        NODE_ENV: 'production',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    roProc.stdout?.on('data', (chunk) => { roLogs += chunk.toString(); });
    roProc.stderr?.on('data', (chunk) => { roLogs += chunk.toString(); });

    await waitForServer(RO_BASE_URL);

    await check('4. Server starts and /healthz returns ok when DB_PATH is in a non-writable folder', async () => {
      const hz = await roApi('/healthz');
      assert.equal(hz.status, 200);
      assert.equal(hz.data?.ok, true);
      assert.ok(roLogs.includes('Storage not persistent'));
      assert.ok(roLogs.includes('Backups disabled:'));
    });

    const roAdminEmail = 'admin-ro@smartcart.local';
    const roSetup = await roApi('/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.21' },
      body: JSON.stringify({ email: roAdminEmail, name: 'RO Admin', setupKey: RO_ADMIN_SETUP_KEY }),
    });
    assert.equal(roSetup.status, 200);
    const roLogin = await roApi('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: roAdminEmail, password: roSetup.data.tempPassword, portal: 'admin' }),
    });
    const roAdminToken = roLogin.data.token;
    const roAdminPass = makeSecret('RoAdmin');
    await roApi('/api/admin/change-first-password', {
      method: 'POST',
      token: roAdminToken,
      body: JSON.stringify({ currentPassword: roSetup.data.tempPassword, newPassword: roAdminPass }),
    });

    await check('5. Backups report "disabled" without crashing when backup directory is non-writable', async () => {
      const listRes = await roApi('/api/admin/backups', { token: roAdminToken });
      assert.equal(listRes.status, 200);
      assert.equal(listRes.data.telemetry?.lastBackupStatus, 'disabled');
      assert.equal(listRes.data.telemetry?.backupsEnabled, false);

      const createRes = await roApi('/api/admin/backups', { method: 'POST', token: roAdminToken });
      assert.equal(createRes.status, 503);
      assert.equal(createRes.data.status, 'disabled');
      assert.ok(String(createRes.data.error || '').includes('Backups disabled'));
    });

    await check('6. Admin health endpoint reports "Storage not persistent" warning for non-writable DB_PATH', async () => {
      const health = await roApi('/api/admin/health', { token: roAdminToken });
      assert.equal(health.status, 200);
      assert.equal(health.data.isDbWritable, false);
      assert.equal(health.data.inMemoryOnly, true);
      assert.equal(health.data.isPersistentStorageLikely, false);
      assert.equal(health.data.storageStatusLabel, 'Storage not persistent');
      assert.ok(String(health.data.storageWarning || '').includes('Storage not persistent'));
      assert.equal(health.data.lastBackupStatus, 'disabled');
      assert.equal(health.data.backupsEnabled, false);
    });
  } finally {
    killProc(roProc);
    try {
      if (fs.existsSync(roDir)) fs.chmodSync(roDir, 0o755);
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup
    }
  }

  if (exitCode === 0) {
    console.log('\n[admin-platform-test] ALL CHECKS PASSED.');
  }
  process.exit(exitCode);
}

runTests().catch((err) => {
  console.error(err);
  killProc(serverProc);
  process.exit(1);
});
