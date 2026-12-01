import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const TEST_PORT = 3850 + crypto.randomInt(0, 140);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'smartcart-unlock-test-'));
const TEST_DB_PATH = path.join(TMP_DIR, 'smartcart_unlock_db.json');
const ADMIN_SETUP_KEY = `UnlockSetupKey_${crypto.randomBytes(10).toString('hex')}`;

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
  } = {}
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Origin: BASE_URL,
    ...(options.headers || {}),
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const res = await fetch(`${BASE_URL}${pathname}`, { ...options, headers });
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // non-JSON
  }
  return { status: res.status, data };
}

function killProc(proc: ChildProcess | null) {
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
}

async function runTests() {
  let exitCode = 0;
  let passed = 0;
  let failed = 0;
  let logs = '';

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
  serverProc = spawn('npx', ['tsx', 'server.ts'], {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB_PATH,
      ADMIN_SETUP_KEY,
      DEMO_MODE: 'false',
      TRUST_PROXY: 'true',
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverProc.stdout?.on('data', (d) => (logs += d.toString()));
  serverProc.stderr?.on('data', (d) => (logs += d.toString()));

  try {
    await waitForServer(BASE_URL);

    // Setup admin + shopper + owner + pending staff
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

    // 3. Voice Unlock enrollment (requires current password), spoken verify, lockout, & removal
    await check('3. Voice passphrase requires current password, tolerates speech punctuation, enforces portal & lockout', async () => {
      // Wrong password rejected
      const badPass = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({
          currentPassword: 'WrongPassword!123',
          passphrase: 'nairobi sunrise market',
          language: 'en',
        }),
      });
      assert.equal(badPass.status, 401);

      // Too short phrase rejected
      const shortPhrase = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: shopperToken,
        body: JSON.stringify({
          currentPassword: shopperPass,
          passphrase: 'abc',
          language: 'en',
        }),
      });
      assert.equal(shortPhrase.status, 400);

      // Valid enrollment
      const enrollOk = await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: shopperToken,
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

      // Cross-portal attempt rejected even with matching phrase
      const crossPortal = await api('/api/auth/unlock/voice/verify', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.21' },
        body: JSON.stringify({
          identifier: shopperEmail,
          portal: 'management',
          spokenTranscript: 'nairobi sunrise market',
        }),
      });
      assert.equal(crossPortal.status, 401);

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

    // 4. Lockout after 5 failed voice attempts & Admin unlock works for admin portal
    await check('4. Repeated failed voice attempts trigger account lockout (429), and admin can enroll & unlock /admin', async () => {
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
      await api('/api/auth/unlock/voice/enroll', {
        method: 'POST',
        token: regLock.data.token,
        body: JSON.stringify({
          currentPassword: lockShopperPass,
          passphrase: 'blue ocean morning',
          language: 'en',
        }),
      });

      for (let i = 0; i < 5; i += 1) {
        const failRes = await api('/api/auth/unlock/voice/verify', {
          method: 'POST',
          headers: { 'x-forwarded-for': `198.51.100.${40 + i}` },
          body: JSON.stringify({
            identifier: lockShopperEmail,
            portal: 'shopper',
            spokenTranscript: `wrong phrase ${i}`,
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

    console.log(`\n[unlock-test] Summary: ${passed} PASSED, ${failed} FAILED.`);
  } catch (err) {
    console.error('\n[unlock-test] FAILURE:', err);
    console.error('--- Server Logs ---\n' + logs);
    exitCode = 1;
  } finally {
    killProc(serverProc);
    try {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
    process.exit(exitCode);
  }
}

runTests();
