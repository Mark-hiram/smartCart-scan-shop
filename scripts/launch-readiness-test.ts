// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import assert from 'node:assert/strict';
import { spawn, spawnSync, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { protectNationalIdNumber } from '../src/server/supermarketVerification';

const TEST_PORT = 4920 + crypto.randomInt(0, 150);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-launch-test-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_launch_db.json');
const ADMIN_SETUP_KEY = `LaunchAdminKey_${crypto.randomBytes(12).toString('hex')}`;
const ID_ENCRYPTION_KEY = `LaunchIdEncKey_${crypto.randomBytes(16).toString('hex')}`;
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
    // plain text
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
  let passed = 0;
  let failed = 0;

  const check = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      passed += 1;
      console.log(`  PASS: ${name}`);
    } catch (err: any) {
      failed += 1;
      console.error(`  FAIL: ${name} -> ${err?.message || err}`);
    }
  };

  console.log('\n[launch-readiness-test] Running production readiness & launch safeguards suite...\n');

  await check('1. Production startup refuses to boot when ID_ENCRYPTION_KEY is missing or < 32 chars', () => {
    const missingEncRes = spawnSync('npx', ['tsx', 'server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DEMO_MODE: 'false',
        TRUST_PROXY: '1',
        DB_PATH: path.join(TMP_DIR, 'missing_enc.json'),
        ADMIN_SETUP_KEY,
        ID_ENCRYPTION_KEY: '',
      },
      encoding: 'utf-8',
      timeout: 15000,
    });
    assert.notEqual(missingEncRes.status, 0);
    assert.match(
      missingEncRes.stderr,
      /ID_ENCRYPTION_KEY must be set and at least 32 characters long/
    );

    const shortEncRes = spawnSync('npx', ['tsx', 'server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DEMO_MODE: 'false',
        TRUST_PROXY: '1',
        DB_PATH: path.join(TMP_DIR, 'short_enc.json'),
        ADMIN_SETUP_KEY,
        ID_ENCRYPTION_KEY: 'too-short-31-characters-only!!',
      },
      encoding: 'utf-8',
      timeout: 15000,
    });
    assert.notEqual(shortEncRes.status, 0);
    assert.match(
      shortEncRes.stderr,
      /ID_ENCRYPTION_KEY must be set and at least 32 characters long/
    );
  });

  await check('2. Ephemeral fallback key remains active only in non-production and warning was removed', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/server/supermarketVerification.ts'),
      'utf-8'
    );
    assert.equal(src.includes('missingKeyWarned'), false);
    assert.equal(src.includes('temporary per-process key was generated'), false);

    const prevNodeEnv = process.env.NODE_ENV;
    const prevKey = process.env.ID_ENCRYPTION_KEY;
    try {
      process.env.NODE_ENV = 'test';
      delete process.env.ID_ENCRYPTION_KEY;
      const protectedId = protectNationalIdNumber('12345678');
      assert.equal(protectedId.nationalIdLast4, '5678');
      assert.equal(protectedId.nationalIdHash.length, 64);
      assert.equal(protectedId.nationalIdEncrypted.split('.').length, 3);
      assert.equal(protectedId.nationalIdEncrypted.includes('12345678'), false);

      process.env.NODE_ENV = 'production';
      assert.throws(() => protectNationalIdNumber('12345678'), /ID_ENCRYPTION_KEY/);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevKey === undefined) delete process.env.ID_ENCRYPTION_KEY;
      else process.env.ID_ENCRYPTION_KEY = prevKey;
    }
  });

  await check('3. render.yaml configures Render disk, commands, defaults, and keeps all secrets sync: false', () => {
    const yaml = fs.readFileSync(path.join(process.cwd(), 'render.yaml'), 'utf-8');
    assert.match(yaml, /buildCommand:\s*npm install && npm run build/);
    assert.match(yaml, /startCommand:\s*npm start/);
    assert.match(yaml, /healthCheckPath:\s*\/healthz/);
    assert.match(yaml, /mountPath:\s*\/var\/data/);
    assert.match(yaml, /sizeGB:\s*1\b/);

    const expectedDefaults: Array<[string, string]> = [
      ['NODE_ENV', 'production'],
      ['DEMO_MODE', '"?false"?'],
      ['TRUST_PROXY', '"?1"?'],
      ['SESSION_HOURS', '"?12"?'],
      ['DB_PATH', '/var/data/smartcart-db\\.json'],
      ['BACKUP_INTERVAL_HOURS', '"?24"?'],
      ['BACKUP_KEEP', '"?7"?'],
      ['AI_DAILY_CAP', '"?200"?'],
      ['AI_USER_HOURLY_CAP', '"?10"?'],
      ['AI_USER_DAILY_CAP', '"?30"?'],
      ['EMAIL_PROVIDER', 'none'],
      ['EMAIL_DAILY_CAP', '"?0"?'],
    ];

    for (const [key, pattern] of expectedDefaults) {
      const re = new RegExp(`key:\\s*${key}\\s*\\n\\s*value:\\s*${pattern}`, 'm');
      assert.match(yaml, re, `Expected render.yaml default for ${key}`);
    }

    const secretKeys = ['ADMIN_SETUP_KEY', 'ID_ENCRYPTION_KEY', 'EMAIL_API_KEY', 'GEMINI_API_KEY'];
    for (const secretKey of secretKeys) {
      const syncFalseRe = new RegExp(`key:\\s*${secretKey}\\s*\\n\\s*sync:\\s*false`, 'm');
      assert.match(yaml, syncFalseRe, `Expected ${secretKey} to use sync: false`);

      const inlineValueRe = new RegExp(`key:\\s*${secretKey}\\s*\\n\\s*value:`, 'm');
      assert.equal(inlineValueRe.test(yaml), false, `Secret ${secretKey} must NOT have an inline value`);
    }

    assert.equal(/\bsk-[A-Za-z0-9]{10,}|AIza[0-9A-Za-z_-]{20,}|re_[A-Za-z0-9_]{10,}/.test(yaml), false);
  });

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
      TRUST_PROXY: '1',
      SESSION_HOURS: '12',
      BACKUP_INTERVAL_HOURS: '24',
      BACKUP_KEEP: '7',
      AI_DAILY_CAP: '200',
      AI_USER_HOURLY_CAP: '10',
      AI_USER_DAILY_CAP: '30',
      EMAIL_PROVIDER: 'none',
      EMAIL_DAILY_CAP: '0',
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(BASE_URL);

    await check('4. Admin health flags red non-persistent warning in production when DB_PATH is outside /var/data', async () => {
      const adminEmail = 'launch-admin@smartcart.local';
      const setupRes = await api('/api/admin/setup', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.45' },
        body: JSON.stringify({
          email: adminEmail,
          name: 'Launch Admin',
          setupKey: ADMIN_SETUP_KEY,
        }),
      });
      assert.equal(setupRes.status, 200);

      const loginRes = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.45' },
        body: JSON.stringify({
          identifier: adminEmail,
          password: setupRes.data.tempPassword,
          portal: 'admin',
        }),
      });
      assert.equal(loginRes.status, 200);
      const token = loginRes.data.token as string;

      const newPass = makeSecret('LaunchPass');
      const pwRes = await api('/api/admin/change-first-password', {
        method: 'POST',
        token,
        body: JSON.stringify({
          currentPassword: setupRes.data.tempPassword,
          newPassword: newPass,
        }),
      });
      assert.equal(pwRes.status, 200);

      const healthRes = await api('/api/admin/health', { token });
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.data.isProductionMode, true);
      assert.equal(healthRes.data.isPersistentDiskPath, false);
      assert.equal(healthRes.data.isPersistentStorageLikely, false);
      assert.equal(healthRes.data.storageStatusLabel, 'Storage not persistent');
      assert.match(String(healthRes.data.storageWarning || ''), /\/var\/data/);
      assert.equal(healthRes.data.aiDailyCap, 200);
      assert.equal(healthRes.data.emailDailyCap, 0);

      const adminViewSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/views/AdminView.tsx'),
        'utf-8'
      );
      assert.match(adminViewSrc, /role="alert"[\s\S]{0,160}bg-rose-50/);
    });

    await check('5. Documentation files (README.md, LAUNCH_CHECKLIST.md, docs/ENDPOINTS.md) exist and cover key sections', () => {
      const readme = fs.readFileSync(path.join(process.cwd(), 'README.md'), 'utf-8');
      const checklist = fs.readFileSync(path.join(process.cwd(), 'LAUNCH_CHECKLIST.md'), 'utf-8');
      const endpoints = fs.readFileSync(path.join(process.cwd(), 'docs/ENDPOINTS.md'), 'utf-8');

      assert.match(readme, /ID_ENCRYPTION_KEY/);
      assert.match(readme, /ADMIN_SETUP_KEY/);
      assert.match(readme, /render\.yaml/);
      assert.match(readme, /test:launch/);
      assert.match(checklist, /\/var\/data/);
      assert.match(checklist, /photoCredits\.ts/);
      assert.match(checklist, /ODPC/);
      assert.match(endpoints, /\/healthz/);
      assert.match(endpoints, /\/api\/admin\/health/);
      assert.match(endpoints, /\/api\/ai\/chat/);
    });
  } finally {
    killProc(serverProc);
    try {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }

  console.log(`\n[launch-readiness-test] Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('[launch-readiness-test] Fatal error:', err);
  killProc(serverProc);
  process.exit(1);
});
