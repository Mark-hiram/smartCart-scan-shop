import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

import { isVoiceUnlockAllowedForPortalClient } from '../src/utils/quickUnlock';
import { validateVoicePassphrase } from '../src/server/unlockAuth';

const TEST_PORT = 3850 + crypto.randomInt(0, 140);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-unlock-test-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_unlock_db.json');
const ADMIN_SETUP_KEY = `UnlockSetupKey_${crypto.randomBytes(10).toString('hex')}`;
const ID_ENCRYPTION_KEY = `TestIdEncKey_${crypto.randomBytes(16).toString('hex')}`;

let serverProc: ChildProcess | null = null;

function b64u(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromB64u(str: string): Buffer {
  const clean = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  return Buffer.from(clean + pad, 'base64');
}

function encodeCborUint(major: number, val: number): Buffer {
  if (val < 24) return Buffer.from([(major << 5) | val]);
  if (val < 256) return Buffer.from([(major << 5) | 24, val]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(val, 1);
  return b;
}

function encodeCborInt(val: number): Buffer {
  if (val >= 0) return encodeCborUint(0, val);
  return encodeCborUint(1, -1 - val);
}

function encodeCborBytes(buf: Buffer): Buffer {
  return Buffer.concat([encodeCborUint(2, buf.length), buf]);
}

function encodeCborText(str: string): Buffer {
  const raw = Buffer.from(str, 'utf8');
  return Buffer.concat([encodeCborUint(3, raw.length), raw]);
}

function encodeCborMap(entries: Array<[Buffer, Buffer]>): Buffer {
  const header = encodeCborUint(5, entries.length);
  return Buffer.concat([header, ...entries.flatMap(([k, v]) => [k, v])]);
}

function createFakeWebAuthnP256Key() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const xBuf = fromB64u(jwk.x);
  const yBuf = fromB64u(jwk.y);
  const credentialIdBuf = crypto.randomBytes(32);
  const credentialId = b64u(credentialIdBuf);

  const coseKey = encodeCborMap([
    [encodeCborInt(1), encodeCborInt(2)],   // kty: EC2
    [encodeCborInt(3), encodeCborInt(-7)],  // alg: ES256
    [encodeCborInt(-1), encodeCborInt(1)],  // crv: P-256
    [encodeCborInt(-2), encodeCborBytes(xBuf)],
    [encodeCborInt(-3), encodeCborBytes(yBuf)],
  ]);

  return {
    credentialId,
    credentialIdBuf,
    privateKey,
    coseKey,
  };
}

function buildAttestationPayload(params: {
  challenge: string;
  rpId: string;
  origin: string;
  keyData: ReturnType<typeof createFakeWebAuthnP256Key>;
  counter?: number;
  flags?: number;
}) {
  const clientDataJSON = b64u(
    Buffer.from(
      JSON.stringify({
        type: 'webauthn.create',
        challenge: params.challenge,
        origin: params.origin,
      }),
      'utf8'
    )
  );

  const rpIdHash = crypto.createHash('sha256').update(params.rpId).digest();
  const flagsBuf = Buffer.from([params.flags ?? 0x45]); // UP | UV | AT
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(params.counter ?? 1, 0);
  const aaguid = Buffer.alloc(16, 0);
  const credLenBuf = Buffer.alloc(2);
  credLenBuf.writeUInt16BE(params.keyData.credentialIdBuf.length, 0);

  const authData = Buffer.concat([
    rpIdHash,
    flagsBuf,
    counterBuf,
    aaguid,
    credLenBuf,
    params.keyData.credentialIdBuf,
    params.keyData.coseKey,
  ]);

  const attestationObject = b64u(
    encodeCborMap([
      [encodeCborText('fmt'), encodeCborText('none')],
      [encodeCborText('attStmt'), encodeCborMap([])],
      [encodeCborText('authData'), encodeCborBytes(authData)],
    ])
  );

  return {
    id: params.keyData.credentialId,
    rawId: params.keyData.credentialId,
    type: 'public-key',
    response: {
      clientDataJSON,
      attestationObject,
      transports: ['internal'],
    },
  };
}

function buildAssertionPayload(params: {
  challenge: string;
  rpId: string;
  origin: string;
  keyData: ReturnType<typeof createFakeWebAuthnP256Key>;
  counter: number;
  flags?: number;
  tamperSignature?: boolean;
}) {
  const clientDataRaw = Buffer.from(
    JSON.stringify({
      type: 'webauthn.get',
      challenge: params.challenge,
      origin: params.origin,
    }),
    'utf8'
  );
  const rpIdHash = crypto.createHash('sha256').update(params.rpId).digest();
  const flagsBuf = Buffer.from([params.flags ?? 0x05]); // UP | UV
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(params.counter, 0);
  const authData = Buffer.concat([rpIdHash, flagsBuf, counterBuf]);

  const clientDataHash = crypto.createHash('sha256').update(clientDataRaw).digest();
  const signedPayload = Buffer.concat([authData, clientDataHash]);
  const signature = crypto.sign('sha256', signedPayload, params.keyData.privateKey);
  if (params.tamperSignature) {
    signature[signature.length - 1] ^= 0xff;
  }

  return {
    id: params.keyData.credentialId,
    rawId: params.keyData.credentialId,
    type: 'public-key',
    response: {
      clientDataJSON: b64u(clientDataRaw),
      authenticatorData: b64u(authData),
      signature: b64u(signature),
      userHandle: null,
    },
  };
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
  throw new Error('Timed out waiting for unlock test server');
}

async function api(
  pathname: string,
  options: Omit<RequestInit, 'headers'> & {
    token?: string;
    headers?: Record<string, string>;
  } = {},
  baseUrl = BASE_URL
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Origin: baseUrl,
    ...(options.headers || {}),
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const res = await fetch(`${baseUrl}${pathname}`, { ...options, headers });
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // non-JSON
  }
  return { status: res.status, data };
}

function startTestServer(port: number): { proc: ChildProcess; logsRef: { text: string } } {
  const logsRef = { text: '' };
  const proc = spawn('npx', ['tsx', 'server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: TEST_DB_PATH,
      ADMIN_SETUP_KEY,
      ID_ENCRYPTION_KEY,
      DEMO_MODE: 'false',
      TRUST_PROXY: 'true',
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout?.on('data', (d) => (logsRef.text += d.toString()));
  proc.stderr?.on('data', (d) => (logsRef.text += d.toString()));
  return { proc, logsRef };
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
  let exitCode = 0;
  let passed = 0;
  let failed = 0;
  let logsRef = { text: '' };

  const check = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      passed += 1;
      console.log(`  PASS: ${name}`);
    } catch (err: any) {
      failed += 1;
      console.error(`  FAIL: ${name} -> ${err?.message || err}`);
      throw err;
    }
  };

  console.log(`[unlock-test] Starting isolated test server on port ${TEST_PORT}...`);
  const firstRun = startTestServer(TEST_PORT);
  serverProc = firstRun.proc;
  logsRef = firstRun.logsRef;

  try {
    await waitForServer(BASE_URL);

    // Setup admin + shopper + owner + staff
    const adminPass = `Adm_${crypto.randomBytes(6).toString('hex')}!9`;
    const adminEmail = 'unlock-admin@smartcart.local';
    const setupRes = await api('/api/admin/setup', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.10' },
      body: JSON.stringify({ email: adminEmail, name: 'Admin Unlock', setupKey: ADMIN_SETUP_KEY, password: adminPass }),
    });
    assert.equal(setupRes.status, 200);

    const admLogin = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.10' },
      body: JSON.stringify({ identifier: adminEmail, password: adminPass, portal: 'admin' }),
    });
    assert.equal(admLogin.status, 200);
    const adminToken = admLogin.data.token as string;
    const adminUserId = admLogin.data.user.id as string;

    const shopperEmail = 'bio-shopper@example.com';
    const shopperPass = `Shopper_${crypto.randomBytes(6).toString('hex')}!9`;
    const regShopper = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.11' },
      body: JSON.stringify({
        name: 'Biometric Shopper',
        email: shopperEmail,
        phone: '+254711000111',
        password: shopperPass,
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    assert.equal(regShopper.status, 200);
    const shopperToken = regShopper.data.token as string;

    // 1. WebAuthn P-256 fingerprint registration + verification + anti-replay/rollback + portal isolation
    const shopperKey = createFakeWebAuthnP256Key();

    await check('1. WebAuthn fingerprint passkey enrollment & cryptographic P-256 assertion sign-in', async () => {
      const regOpts = await api('/api/auth/unlock/webauthn/register-options', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({}),
      });
      assert.equal(regOpts.status, 200);
      assert.equal(typeof regOpts.data.challenge, 'string');
      assert.equal(regOpts.data.rp.id, '127.0.0.1');

      const attCred = buildAttestationPayload({
        challenge: regOpts.data.challenge,
        rpId: regOpts.data.rp.id,
        origin: BASE_URL,
        keyData: shopperKey,
        counter: 1,
      });

      const regVerify = await api('/api/auth/unlock/webauthn/register-verify', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({
          challenge: regOpts.data.challenge,
          credential: attCred,
          deviceLabel: 'Pixel Fingerprint Sensor',
        }),
      });
      assert.equal(regVerify.status, 200);
      assert.equal(regVerify.data.hasFingerprintUnlock, true);

      const statusRes = await api('/api/auth/unlock/status', { token: shopperToken });
      assert.equal(statusRes.status, 200);
      assert.equal(statusRes.data.hasFingerprintUnlock, true);
      assert.equal(statusRes.data.voiceUnlockAllowed, true);
      assert.equal(statusRes.data.credentialCount, 1);
      assert.equal(statusRes.data.credentials[0].deviceLabel, 'Pixel Fingerprint Sensor');
      // Never leak public key bytes or secrets
      assert.equal('publicKeySpkiBase64' in statusRes.data.credentials[0], false);

      // Sign in with WebAuthn assertion
      const authOpts = await api('/api/auth/unlock/webauthn/auth-options', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.12' },
        body: JSON.stringify({ identifier: shopperEmail, portal: 'shopper' }),
      });
      assert.equal(authOpts.status, 200);

      const assertion = buildAssertionPayload({
        challenge: authOpts.data.challenge,
        rpId: authOpts.data.rpId,
        origin: BASE_URL,
        keyData: shopperKey,
        counter: 2,
      });

      const authVerify = await api('/api/auth/unlock/webauthn/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.12' },
        body: JSON.stringify({
          identifier: shopperEmail,
          portal: 'shopper',
          challenge: authOpts.data.challenge,
          credential: assertion,
        }),
      });
      assert.equal(authVerify.status, 200);
      assert.ok(typeof authVerify.data.token === 'string' && authVerify.data.token.startsWith('tok_'));
      assert.equal(authVerify.data.user.hasFingerprintUnlock, true);

      // Verify issued token works on /api/auth/me
      const me = await api('/api/auth/me', { token: authVerify.data.token });
      assert.equal(me.status, 200);
      assert.equal(me.data.user.email, shopperEmail);

      // Single-use challenge replay fails
      const replay = await api('/api/auth/unlock/webauthn/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.13' },
        body: JSON.stringify({
          identifier: shopperEmail,
          portal: 'shopper',
          challenge: authOpts.data.challenge,
          credential: assertion,
        }),
      });
      assert.equal(replay.status, 401);
    });

    await check('2. WebAuthn rejects tampered signature, counter rollback, and cross-portal spoofing', async () => {
      // Cross-portal auth-options rejected
      for (const badPortal of ['staff', 'management', 'admin']) {
        const crossOpts = await api('/api/auth/unlock/webauthn/auth-options', {
          method: 'POST',
          headers: { 'x-forwarded-for': '198.51.100.14' },
          body: JSON.stringify({ identifier: shopperEmail, portal: badPortal }),
        });
        assert.equal(crossOpts.status, 401);
      }

      // Counter rollback (counter=2 <= stored counter=2) rejected
      const optsRollback = await api('/api/auth/unlock/webauthn/auth-options', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.15' },
        body: JSON.stringify({ identifier: shopperEmail, portal: 'shopper' }),
      });
      assert.equal(optsRollback.status, 200);
      const badCounterRes = await api('/api/auth/unlock/webauthn/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.15' },
        body: JSON.stringify({
          identifier: shopperEmail,
          portal: 'shopper',
          challenge: optsRollback.data.challenge,
          credential: buildAssertionPayload({
            challenge: optsRollback.data.challenge,
            rpId: optsRollback.data.rpId,
            origin: BASE_URL,
            keyData: shopperKey,
            counter: 2,
          }),
        }),
      });
      assert.equal(badCounterRes.status, 401);

      // Tampered signature (with valid higher counter=3) rejected
      const optsSig = await api('/api/auth/unlock/webauthn/auth-options', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.16' },
        body: JSON.stringify({ identifier: shopperEmail, portal: 'shopper' }),
      });
      const badSigRes = await api('/api/auth/unlock/webauthn/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.16' },
        body: JSON.stringify({
          identifier: shopperEmail,
          portal: 'shopper',
          challenge: optsSig.data.challenge,
          credential: buildAssertionPayload({
            challenge: optsSig.data.challenge,
            rpId: optsSig.data.rpId,
            origin: BASE_URL,
            keyData: shopperKey,
            counter: 3,
            tamperSignature: true,
          }),
        }),
      });
      assert.equal(badSigRes.status, 401);
    });

    // 3. Voice Unlock policy (>=12 chars, >=3 words, blocks common & repetitive phrases, portal & lockout)
    await check('3. Voice passphrase requires >=12 chars, >=3 words, rejects common/repetitive phrases, tolerates speech punctuation', async () => {
      // Wrong password rejected
      const badPass = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: shopperToken,
        headers: { 'x-forwarded-for': '198.51.100.18' },
        body: JSON.stringify({
          currentPassword: 'WrongPassword!123',
          passphrase: 'nairobi sunrise market',
          language: 'en',
        }),
      });
      assert.equal(badPass.status, 401);

      // Reject phrases failing >=12 chars, >=3 words, non-repetitive, or common-phrase blocklist
      const allInvalidPassphrases = [
        'abc',                  // too short, <3 words
        'a b c d e',            // 5 words, <12 chars (9 chars)
        'nairobi sunrise',      // >=12 chars (15 chars), <3 words
        'supermarketbasket',    // >=12 chars (17 chars), 1 word
        'hello hello hello',    // repetitive
        'open sesame please',   // common blocklist
        'open the door',        // common blocklist
        'unlock my phone',      // common blocklist
        'fungua smart cart',    // common Swahili blocklist
      ];
      for (const badPhrase of allInvalidPassphrases) {
        assert.equal(validateVoicePassphrase(badPhrase).valid, false, `Expected validateVoicePassphrase to reject "${badPhrase}"`);
      }

      const httpInvalidPassphrases = [
        'a b c d e',
        'nairobi sunrise',
        'hello hello hello',
        'open sesame please',
      ];
      for (let idx = 0; idx < httpInvalidPassphrases.length; idx += 1) {
        const badPhrase = httpInvalidPassphrases[idx];
        const res = await api('/api/auth/unlock/voice/enroll', {
          method: 'POST',
          token: shopperToken,
          headers: { 'x-forwarded-for': `198.51.100.${110 + idx}` },
          body: JSON.stringify({
            currentPassword: shopperPass,
            passphrase: badPhrase,
            language: 'en',
          }),
        });
        assert.equal(res.status, 400, `Expected 400 for weak/common phrase "${badPhrase}", got ${res.status}`);
      }

      // Valid enrollment (>= 12 chars, >= 3 words, non-common)
      const enrollOk = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: shopperToken,
        headers: { 'x-forwarded-for': '198.51.100.119' },
        body: JSON.stringify({
          currentPassword: shopperPass,
          passphrase: 'Nairobi Sunrise Market',
          language: 'en',
        }),
      });
      assert.equal(enrollOk.status, 200);
      assert.equal(enrollOk.data.hasVoiceUnlock, true);

      // Verify spoken transcript with speech punctuation & spacing differences works
      const verifyOk = await api('/api/auth/unlock/voice/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.20' },
        body: JSON.stringify({
          identifier: '+254711000111',
          portal: 'shopper',
          spokenTranscript: '  nairobi   sunrise, market! ',
        }),
      });
      assert.equal(verifyOk.status, 200);
      assert.ok(typeof verifyOk.data.token === 'string');
      assert.equal(verifyOk.data.user.hasVoiceUnlock, true);

      // Disallowed portal ('management' or 'admin') refused with 403 even with matching phrase
      const crossPortal = await api('/api/auth/unlock/voice/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({
          identifier: shopperEmail,
          portal: 'management',
          spokenTranscript: 'nairobi sunrise market',
        }),
      });
      assert.equal(crossPortal.status, 403);

      // Delete methods removes both biometric and voice unlock cleanly
      const delAll = await api('/api/auth/unlock/methods/all', {
        method: 'DELETE',
        token: shopperToken,
      });
      assert.equal(delAll.status, 200);
      assert.equal(delAll.data.hasFingerprintUnlock, false);
      assert.equal(delAll.data.hasVoiceUnlock, false);

      // Deleted voice phrase fails after removal
      const afterDel = await api('/api/auth/unlock/voice/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.22' },
        body: JSON.stringify({
          identifier: shopperEmail,
          portal: 'shopper',
          spokenTranscript: 'nairobi sunrise market',
        }),
      });
      assert.equal(afterDel.status, 401);
    });

    // 4. Lockout after 5 failed voice attempts & Admin WebAuthn unlock still works
    await check('4. Repeated failed voice attempts trigger lockout (429), and admin WebAuthn works on /admin', async () => {
      const admKey = createFakeWebAuthnP256Key();
      const admRegOpts = await api('/api/auth/unlock/webauthn/register-options', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({}),
      });
      assert.equal(admRegOpts.status, 200);

      const admRegVerify = await api('/api/auth/unlock/webauthn/register-verify', {
        method: 'POST',
        token: adminToken,
        body: JSON.stringify({
          challenge: admRegOpts.data.challenge,
          credential: buildAttestationPayload({
            challenge: admRegOpts.data.challenge,
            rpId: admRegOpts.data.rp.id,
            origin: BASE_URL,
            keyData: admKey,
            counter: 1,
          }),
          deviceLabel: 'Admin Mac TouchID',
        }),
      });
      assert.equal(admRegVerify.status, 200);

      const admAuthOpts = await api('/api/auth/unlock/webauthn/auth-options', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.30' },
        body: JSON.stringify({ identifier: adminEmail, portal: 'admin' }),
      });
      assert.equal(admAuthOpts.status, 200);

      const admAuthVerify = await api('/api/auth/unlock/webauthn/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.30' },
        body: JSON.stringify({
          identifier: adminEmail,
          portal: 'admin',
          challenge: admAuthOpts.data.challenge,
          credential: buildAssertionPayload({
            challenge: admAuthOpts.data.challenge,
            rpId: admAuthOpts.data.rpId,
            origin: BASE_URL,
            keyData: admKey,
            counter: 5,
          }),
        }),
      });
      assert.equal(admAuthVerify.status, 200);
      assert.equal(admAuthVerify.data.user.role, 'admin');

      // Re-enroll voice on shopper and trigger 5 bad attempts -> 6th attempt returns 429 locked
      const lockShopperEmail = 'lockout-voice@example.com';
      const lockShopperPass = `Lock_${crypto.randomBytes(6).toString('hex')}!9`;
      const regLock = await api('/api/auth/register', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.31' },
        body: JSON.stringify({
          name: 'Lockout Test User',
          email: lockShopperEmail,
          phone: '+254711000222',
          password: lockShopperPass,
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(regLock.status, 200);
      const enrollLockRes = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: regLock.data.token,
        body: JSON.stringify({
          currentPassword: lockShopperPass,
          passphrase: 'blue ocean morning',
          language: 'en',
        }),
      });
      assert.equal(enrollLockRes.status, 200);

      for (let i = 0; i < 5; i += 1) {
        const failRes = await api('/api/auth/unlock/voice/verify', {
          method: 'POST',
          headers: { 'x-forwarded-for': `198.51.100.${40 + i}` },
          body: JSON.stringify({
            identifier: lockShopperEmail,
            portal: 'shopper',
            spokenTranscript: `wrong voice phrase ${i}`,
          }),
        });
        assert.equal(failRes.status, 401);
      }

      const lockedRes = await api('/api/auth/unlock/voice/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.46' },
        body: JSON.stringify({
          identifier: lockShopperEmail,
          portal: 'shopper',
          spokenTranscript: 'blue ocean morning',
        }),
      });
      assert.equal(lockedRes.status, 429);
    });

    // 5. Admin & Owner voice unlock refused (403), Staff allowed, WebAuthn available for Owner
    const ownerEmail = 'unlock-owner@smartcart.local';
    const ownerPass = `Owner_${crypto.randomBytes(6).toString('hex')}!9`;
    const staffEmail = 'unlock-staff@smartcart.local';
    const staffPass = `Staff_${crypto.randomBytes(6).toString('hex')}!9`;
    let ownerUserId = '';

    await check('5. Voice unlock refused (403) for admin & owner portals; WebAuthn works for owner; voice & WebAuthn work for staff', async () => {
      // Apply & approve supermarket owner
      const applyRes = await api('/api/supermarket/apply', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.50' },
        body: JSON.stringify({
          chainName: 'Savanna Mart',
          ownerName: 'Savanna Owner',
          contactEmail: ownerEmail,
          contactPhone: '+254711000333',
          city: 'Nairobi',
          firstBranchName: 'Kilimani',
          password: ownerPass,
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(applyRes.status, 200);
      const smId = applyRes.data.supermarket.id as string;

      const approveRes = await api(`/api/admin/supermarkets/${smId}/status`, {
        method: 'PUT',
        token: adminToken,
        body: JSON.stringify({ status: 'active', overrideReason: 'Automated test suite approval' }),
      });
      assert.equal(approveRes.status, 200);

      const ownerLogin = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.51' },
        body: JSON.stringify({ identifier: ownerEmail, password: ownerPass, portal: 'management' }),
      });
      assert.equal(ownerLogin.status, 200);
      const ownerToken = ownerLogin.data.token as string;
      ownerUserId = ownerLogin.data.user.id as string;

      // Unlock status reports voiceUnlockAllowed === false for admin & owner
      const admStatus = await api('/api/auth/unlock/status', { token: adminToken });
      assert.equal(admStatus.status, 200);
      assert.equal(admStatus.data.voiceUnlockAllowed, false);
      assert.equal(admStatus.data.hasVoiceUnlock, false);

      const ownerStatus = await api('/api/auth/unlock/status', { token: ownerToken });
      assert.equal(ownerStatus.status, 200);
      assert.equal(ownerStatus.data.voiceUnlockAllowed, false);
      assert.equal(ownerStatus.data.hasVoiceUnlock, false);

      // Voice enroll returns 403 for admin and owner
      const admVoiceEnroll = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: adminToken,
        headers: { 'x-forwarded-for': '198.51.100.120' },
        body: JSON.stringify({
          currentPassword: adminPass,
          passphrase: 'golden acacia river ridge',
          language: 'en',
        }),
      });
      assert.equal(admVoiceEnroll.status, 403);

      const ownerVoiceEnroll = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: ownerToken,
        headers: { 'x-forwarded-for': '198.51.100.121' },
        body: JSON.stringify({
          currentPassword: ownerPass,
          passphrase: 'golden acacia river ridge',
          language: 'en',
        }),
      });
      assert.equal(ownerVoiceEnroll.status, 403);

      // Voice verify returns 403 for admin and management portals
      const admVoiceVerify = await api('/api/auth/unlock/voice/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.52' },
        body: JSON.stringify({
          identifier: adminEmail,
          portal: 'admin',
          spokenTranscript: 'golden acacia river ridge',
        }),
      });
      assert.equal(admVoiceVerify.status, 403);

      const ownerVoiceVerify = await api('/api/auth/unlock/voice/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.53' },
        body: JSON.stringify({
          identifier: ownerEmail,
          portal: 'management',
          spokenTranscript: 'golden acacia river ridge',
        }),
      });
      assert.equal(ownerVoiceVerify.status, 403);

      // Owner WebAuthn (fingerprint/face) still works
      const ownerKey = createFakeWebAuthnP256Key();
      const ownerRegOpts = await api('/api/auth/unlock/webauthn/register-options', {
        method: 'POST',
        token: ownerToken,
        headers: { 'x-forwarded-for': '198.51.100.122' },
        body: JSON.stringify({}),
      });
      assert.equal(ownerRegOpts.status, 200);
      const ownerRegVerify = await api('/api/auth/unlock/webauthn/register-verify', {
        method: 'POST',
        token: ownerToken,
        headers: { 'x-forwarded-for': '198.51.100.123' },
        body: JSON.stringify({
          challenge: ownerRegOpts.data.challenge,
          credential: buildAttestationPayload({
            challenge: ownerRegOpts.data.challenge,
            rpId: ownerRegOpts.data.rp.id,
            origin: BASE_URL,
            keyData: ownerKey,
            counter: 1,
          }),
          deviceLabel: 'Owner Phone Biometrics',
        }),
      });
      assert.equal(ownerRegVerify.status, 200);
      assert.equal(ownerRegVerify.data.hasFingerprintUnlock, true);

      const ownerAuthOpts = await api('/api/auth/unlock/webauthn/auth-options', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.54' },
        body: JSON.stringify({ identifier: ownerEmail, portal: 'management' }),
      });
      assert.equal(ownerAuthOpts.status, 200);
      const ownerAuthVerify = await api('/api/auth/unlock/webauthn/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.54' },
        body: JSON.stringify({
          identifier: ownerEmail,
          portal: 'management',
          challenge: ownerAuthOpts.data.challenge,
          credential: buildAssertionPayload({
            challenge: ownerAuthOpts.data.challenge,
            rpId: ownerAuthOpts.data.rpId,
            origin: BASE_URL,
            keyData: ownerKey,
            counter: 2,
          }),
        }),
      });
      assert.equal(ownerAuthVerify.status, 200);
      assert.equal(ownerAuthVerify.data.user.role, 'owner');

      // Staff account created by owner can use voice unlock with a strong phrase
      const ownerOverview = await api('/api/owner/overview', { token: ownerToken });
      assert.equal(ownerOverview.status, 200);
      const branchId = ownerOverview.data.branches[0].id as string;

      const createStaff = await api('/api/owner/staff', {
        method: 'POST',
        token: ownerToken,
        body: JSON.stringify({
          name: 'Cashier Staff',
          email: staffEmail,
          phone: '+254711000444',
          password: staffPass,
          branchId,
          preset: 'cashier',
        }),
      });
      assert.equal(createStaff.status, 200);

      const staffLogin = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.55' },
        body: JSON.stringify({ identifier: staffEmail, password: staffPass, portal: 'staff' }),
      });
      assert.equal(staffLogin.status, 200);
      const staffToken = staffLogin.data.token as string;

      const staffStatus = await api('/api/auth/unlock/status', { token: staffToken });
      assert.equal(staffStatus.status, 200);
      assert.equal(staffStatus.data.voiceUnlockAllowed, true);

      const staffEnroll = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: staffToken,
        headers: { 'x-forwarded-for': '198.51.100.124' },
        body: JSON.stringify({
          currentPassword: staffPass,
          passphrase: 'purple mango river basket',
          language: 'en',
        }),
      });
      assert.equal(staffEnroll.status, 200);
      assert.equal(staffEnroll.data.hasVoiceUnlock, true);

      const staffVerify = await api('/api/auth/unlock/voice/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.56' },
        body: JSON.stringify({
          identifier: staffEmail,
          portal: 'staff',
          spokenTranscript: 'Purple mango, river basket.',
        }),
      });
      assert.equal(staffVerify.status, 200);
      assert.equal(staffVerify.data.user.role, 'staff');
    });

    // 6. Existing/seeded voice profiles on admin & owner accounts stop working and are removed
    await check('6. Legacy voice unlock profiles for admin & owner accounts stop working and are removed on startup', async () => {
      await killProc(serverProc);
      serverProc = null;

      // Inject legacy voiceUnlockProfiles for admin & owner directly into persisted DB
      const makeLegacyVoiceHash = (phrase: string) => {
        const salt = crypto.randomBytes(16).toString('hex');
        const hash = crypto.scryptSync(phrase, salt, 64).toString('hex');
        return { hash, salt };
      };
      const rawDb = JSON.parse(fs.readFileSync(TEST_DB_PATH, 'utf8'));
      rawDb.voiceUnlockProfiles = rawDb.voiceUnlockProfiles || {};
      const legacyAdminHash = makeLegacyVoiceHash('legacy admin secret phrase');
      const legacyOwnerHash = makeLegacyVoiceHash('legacy owner secret phrase');
      rawDb.voiceUnlockProfiles[adminUserId] = {
        userId: adminUserId,
        phraseHash: legacyAdminHash.hash,
        phraseSalt: legacyAdminHash.salt,
        language: 'en',
        updatedAt: new Date().toISOString(),
        failedAttempts: 0,
        lockedUntil: null,
      };
      rawDb.voiceUnlockProfiles[ownerUserId] = {
        userId: ownerUserId,
        phraseHash: legacyOwnerHash.hash,
        phraseSalt: legacyOwnerHash.salt,
        language: 'en',
        updatedAt: new Date().toISOString(),
        failedAttempts: 0,
        lockedUntil: null,
      };
      fs.writeFileSync(TEST_DB_PATH, JSON.stringify(rawDb, null, 2), 'utf8');

      // Restart server on a fresh port reading the DB with legacy admin/owner voice profiles
      const restartPort = TEST_PORT + 1;
      const restartBaseUrl = `http://127.0.0.1:${restartPort}`;
      const secondRun = startTestServer(restartPort);
      serverProc = secondRun.proc;
      logsRef = secondRun.logsRef;
      await waitForServer(restartBaseUrl);

      // Verify persisted DB on disk purged admin & owner profiles while keeping staff profile
      const purgedDb = JSON.parse(fs.readFileSync(TEST_DB_PATH, 'utf8'));
      assert.equal(Boolean(purgedDb.voiceUnlockProfiles?.[adminUserId]), false);
      assert.equal(Boolean(purgedDb.voiceUnlockProfiles?.[ownerUserId]), false);

      // Admin login & unlock status show no voice profile and voiceUnlockAllowed === false
      const admRelogin = await api(
        '/api/auth/login',
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '198.51.100.60' },
          body: JSON.stringify({ identifier: adminEmail, password: adminPass, portal: 'admin' }),
        },
        restartBaseUrl
      );
      assert.equal(admRelogin.status, 200);
      assert.equal(admRelogin.data.user.hasVoiceUnlock, false);

      const admStatus = await api('/api/auth/unlock/status', { token: admRelogin.data.token }, restartBaseUrl);
      assert.equal(admStatus.status, 200);
      assert.equal(admStatus.data.hasVoiceUnlock, false);
      assert.equal(admStatus.data.voiceUnlockAllowed, false);

      // Legacy admin/owner phrases fail even if tried across portals
      const admLegacyTry = await api(
        '/api/auth/unlock/voice/verify',
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '198.51.100.61' },
          body: JSON.stringify({
            identifier: adminEmail,
            portal: 'admin',
            spokenTranscript: 'legacy admin secret phrase',
          }),
        },
        restartBaseUrl
      );
      assert.equal(admLegacyTry.status, 403);

      const ownerLegacySpoofPortal = await api(
        '/api/auth/unlock/voice/verify',
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '198.51.100.62' },
          body: JSON.stringify({
            identifier: ownerEmail,
            portal: 'shopper',
            spokenTranscript: 'legacy owner secret phrase',
          }),
        },
        restartBaseUrl
      );
      assert.equal(ownerLegacySpoofPortal.status, 401);

      // Staff voice unlock still works cleanly after restart
      const staffVerifyAfter = await api(
        '/api/auth/unlock/voice/verify',
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '198.51.100.63' },
          body: JSON.stringify({
            identifier: staffEmail,
            portal: 'staff',
            spokenTranscript: 'purple mango river basket',
          }),
        },
        restartBaseUrl
      );
      assert.equal(staffVerifyAfter.status, 200);
      assert.equal(staffVerifyAfter.data.user.role, 'staff');
    });

    // 7. Client portal gating & exact setup screen warning note
    await check('7. UI hides voice unlock for admin & management portals and shows required voice warning note', async () => {
      assert.equal(isVoiceUnlockAllowedForPortalClient('admin'), false);
      assert.equal(isVoiceUnlockAllowedForPortalClient('management'), false);
      assert.equal(isVoiceUnlockAllowedForPortalClient('shopper', 'shopper'), true);
      assert.equal(isVoiceUnlockAllowedForPortalClient('staff', 'staff'), true);
      assert.equal(isVoiceUnlockAllowedForPortalClient('shopper', 'admin'), false);
      assert.equal(isVoiceUnlockAllowedForPortalClient('shopper', 'owner'), false);

      const expectedWarning =
        'Voice unlock is a spoken passphrase, not voice recognition. Anyone who hears it could use it. Use fingerprint or face unlock where you can.';
      const i18nSrc = fs.readFileSync(path.join(process.cwd(), 'src/utils/i18n.tsx'), 'utf8');
      assert.ok(i18nSrc.includes(expectedWarning), 'i18n.tsx must include the exact English voice unlock security note');

      const modalSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/UnlockSettingsModal.tsx'), 'utf8');
      assert.ok(modalSrc.includes('voiceSecurityWarningNote'), 'UnlockSettingsModal must render voiceSecurityWarningNote');
      assert.ok(modalSrc.includes('{voiceAllowed && ('), 'UnlockSettingsModal must hide voice unlock UI when !voiceAllowed');
      assert.ok(modalSrc.includes('minLength={12}'), 'UnlockSettingsModal must enforce minLength=12 on passphrase input');

      const barSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/QuickUnlockBar.tsx'), 'utf8');
      assert.ok(barSrc.includes('isVoiceUnlockAllowedForPortalClient'), 'QuickUnlockBar must gate voice unlock by portal');

      const overlaySrc = fs.readFileSync(path.join(process.cwd(), 'src/components/QuickLockOverlay.tsx'), 'utf8');
      assert.ok(overlaySrc.includes('isVoiceUnlockAllowedForPortalClient'), 'QuickLockOverlay must gate voice unlock by portal');
    });

    console.log(`\n[unlock-test] Summary: ${passed} PASSED, ${failed} FAILED.`);
  } catch (err) {
    console.error('\n[unlock-test] FAILURE:', err);
    console.error('--- Server Logs ---\n' + logsRef.text);
    exitCode = 1;
  } finally {
    await killProc(serverProc);
    try {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
    process.exit(exitCode);
  }
}

runTests();
