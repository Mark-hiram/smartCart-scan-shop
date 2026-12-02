// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import crypto from 'crypto';
import type { Request } from 'express';
import { WebAuthnCredentialRecord } from '../types';

export function bufferToBase64Url(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function base64UrlToBuffer(value: string): Buffer {
  const clean = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  return Buffer.from(clean + pad, 'base64');
}

export function resolveRequestRpIdAndOrigin(req: Request): {
  rpId: string;
  origin: string;
} {
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const rawHost = forwardedHost || String(req.headers.host || 'localhost:3000').trim();
  const originHeader = String(req.headers.origin || '').trim();

  let rpId = rawHost.split(':')[0].toLowerCase() || 'localhost';
  if (originHeader) {
    try {
      const u = new URL(originHeader);
      if (u.hostname) {
        rpId = u.hostname.toLowerCase();
      }
      return { rpId, origin: u.origin };
    } catch {
      // ignore invalid origin header
    }
  }

  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto || (rpId === 'localhost' || rpId === '127.0.0.1' ? 'http' : 'https');
  return { rpId, origin: `${proto}://${rawHost}` };
}

function isOriginAllowedForRpId(originStr: string, expectedRpId: string, expectedOrigin: string): boolean {
  try {
    const parsed = new URL(originStr);
    const hostname = parsed.hostname.toLowerCase();
    if (hostname !== expectedRpId.toLowerCase()) {
      return false;
    }
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(isLocalHost && parsed.protocol === 'http:')) {
      return false;
    }
    if (expectedOrigin) {
      try {
        const expUrl = new URL(expectedOrigin);
        if (expUrl.hostname.toLowerCase() !== hostname) {
          return false;
        }
      } catch {
        // ignore invalid expectedOrigin
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Minimal deterministic CBOR decoder supporting WebAuthn attestationObject & COSE_Key structures.
 */
function decodeCborValue(buf: Buffer, offset = 0): { value: any; nextOffset: number } {
  if (offset >= buf.length) {
    throw new Error('Unexpected end of CBOR buffer');
  }
  const initialByte = buf[offset];
  const majorType = initialByte >> 5;
  const additionalInfo = initialByte & 0x1f;
  let pos = offset + 1;

  const readUint = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) {
      const val = buf.readUInt8(pos);
      pos += 1;
      return val;
    }
    if (info === 25) {
      const val = buf.readUInt16BE(pos);
      pos += 2;
      return val;
    }
    if (info === 26) {
      const val = buf.readUInt32BE(pos);
      pos += 4;
      return val;
    }
    if (info === 27) {
      const high = buf.readUInt32BE(pos);
      const low = buf.readUInt32BE(pos + 4);
      pos += 8;
      return high * 4294967296 + low;
    }
    throw new Error(`Unsupported CBOR length encoding: ${info}`);
  };

  if (majorType === 0) {
    return { value: readUint(additionalInfo), nextOffset: pos };
  }
  if (majorType === 1) {
    return { value: -1 - readUint(additionalInfo), nextOffset: pos };
  }
  if (majorType === 2) {
    const len = readUint(additionalInfo);
    const slice = Buffer.from(buf.subarray(pos, pos + len));
    return { value: slice, nextOffset: pos + len };
  }
  if (majorType === 3) {
    const len = readUint(additionalInfo);
    const str = buf.subarray(pos, pos + len).toString('utf8');
    return { value: str, nextOffset: pos + len };
  }
  if (majorType === 4) {
    const count = readUint(additionalInfo);
    const arr: any[] = [];
    for (let i = 0; i < count; i += 1) {
      const item = decodeCborValue(buf, pos);
      arr.push(item.value);
      pos = item.nextOffset;
    }
    return { value: arr, nextOffset: pos };
  }
  if (majorType === 5) {
    const count = readUint(additionalInfo);
    const obj: Record<string, any> = {};
    for (let i = 0; i < count; i += 1) {
      const k = decodeCborValue(buf, pos);
      pos = k.nextOffset;
      const v = decodeCborValue(buf, pos);
      pos = v.nextOffset;
      obj[String(k.value)] = v.value;
    }
    return { value: obj, nextOffset: pos };
  }
  if (majorType === 6) {
    readUint(additionalInfo);
    return decodeCborValue(buf, pos);
  }
  if (majorType === 7) {
    if (additionalInfo === 20) return { value: false, nextOffset: pos };
    if (additionalInfo === 21) return { value: true, nextOffset: pos };
    if (additionalInfo === 22) return { value: null, nextOffset: pos };
    if (additionalInfo === 23) return { value: undefined, nextOffset: pos };
    throw new Error(`Unsupported CBOR simple value: ${additionalInfo}`);
  }
  throw new Error(`Unsupported CBOR major type: ${majorType}`);
}

function coseKeyToSpkiBase64(cose: Record<string, any>): {
  publicKeySpkiBase64: string;
  alg: number;
} {
  const kty = Number(cose['1']);
  const alg = Number(cose['3']);

  if (kty === 2) {
    // EC2 key (require P-256 / ES256)
    const crv = Number(cose['-1']);
    const x = cose['-2'];
    const y = cose['-3'];
    if (crv !== 1 || alg !== -7 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y)) {
      throw new Error('Unsupported EC WebAuthn key parameters (expected ES256 P-256)');
    }
    const keyObj = crypto.createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: bufferToBase64Url(x),
        y: bufferToBase64Url(y),
      },
      format: 'jwk',
    });
    const spki = keyObj.export({ type: 'spki', format: 'der' }) as Buffer;
    return { publicKeySpkiBase64: spki.toString('base64'), alg: -7 };
  }

  if (kty === 3) {
    // RSA key (RS256)
    const n = cose['-1'];
    const e = cose['-2'];
    if (alg !== -257 || !Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new Error('Unsupported RSA WebAuthn key parameters (expected RS256)');
    }
    const keyObj = crypto.createPublicKey({
      key: {
        kty: 'RSA',
        n: bufferToBase64Url(n),
        e: bufferToBase64Url(e),
      },
      format: 'jwk',
    });
    const spki = keyObj.export({ type: 'spki', format: 'der' }) as Buffer;
    return { publicKeySpkiBase64: spki.toString('base64'), alg: -257 };
  }

  throw new Error(`Unsupported COSE key type: ${kty}`);
}

export interface ParsedWebAuthnRegistration {
  credentialId: string;
  publicKeySpkiBase64: string;
  alg: number;
  counter: number;
}

export function verifyWebAuthnRegistration(params: {
  clientDataJSON: string;
  attestationObject: string;
  expectedChallenge: string;
  expectedRpId: string;
  expectedOrigin: string;
}): ParsedWebAuthnRegistration {
  const clientDataBuf = base64UrlToBuffer(params.clientDataJSON);
  const clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };

  if (clientData.type !== 'webauthn.create') {
    throw new Error('Invalid WebAuthn clientData type for registration');
  }
  if (!clientData.challenge || clientData.challenge !== params.expectedChallenge) {
    throw new Error('WebAuthn registration challenge mismatch');
  }
  if (!clientData.origin || !isOriginAllowedForRpId(clientData.origin, params.expectedRpId, params.expectedOrigin)) {
    throw new Error('WebAuthn registration origin mismatch');
  }

  const attBuf = base64UrlToBuffer(params.attestationObject);
  const decodedAtt = decodeCborValue(attBuf, 0).value as { authData?: Buffer };
  if (!decodedAtt || !Buffer.isBuffer(decodedAtt.authData)) {
    throw new Error('Missing authData in WebAuthn attestationObject');
  }

  const authData = decodedAtt.authData;
  if (authData.length < 55) {
    throw new Error('Malformed WebAuthn authData');
  }

  const rpIdHash = authData.subarray(0, 32);
  const expectedRpHash = crypto.createHash('sha256').update(params.expectedRpId.toLowerCase()).digest();
  if (!crypto.timingSafeEqual(rpIdHash, expectedRpHash)) {
    throw new Error('WebAuthn RP ID hash mismatch');
  }

  const flags = authData[32];
  const hasUserPresence = (flags & 0x01) !== 0;
  const hasUserVerified = (flags & 0x04) !== 0;
  const hasAttestedCredentialData = (flags & 0x40) !== 0;

  if (!hasUserPresence || !hasUserVerified || !hasAttestedCredentialData) {
    throw new Error('WebAuthn authenticator must verify the user (UP/UV/AT flags required)');
  }

  const counter = authData.readUInt32BE(33);
  const credIdLength = authData.readUInt16BE(53);
  const credStart = 55;
  const credEnd = credStart + credIdLength;
  if (credEnd > authData.length) {
    throw new Error('Malformed WebAuthn credentialId length');
  }

  const credentialId = bufferToBase64Url(Buffer.from(authData.subarray(credStart, credEnd)));
  const coseDecoded = decodeCborValue(authData, credEnd).value as Record<string, any>;
  const { publicKeySpkiBase64, alg } = coseKeyToSpkiBase64(coseDecoded);

  return {
    credentialId,
    publicKeySpkiBase64,
    alg,
    counter,
  };
}

export function verifyWebAuthnAssertion(params: {
  credentialRecord: WebAuthnCredentialRecord;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
  expectedChallenge: string;
  expectedRpId: string;
  expectedOrigin: string;
}): { verified: true; nextCounter: number } {
  const clientDataBuf = base64UrlToBuffer(params.clientDataJSON);
  const clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
    type?: string;
    challenge?: string;
    origin?: string;
  };

  if (clientData.type !== 'webauthn.get') {
    throw new Error('Invalid WebAuthn clientData type for authentication');
  }
  if (!clientData.challenge || clientData.challenge !== params.expectedChallenge) {
    throw new Error('WebAuthn authentication challenge mismatch');
  }
  if (!clientData.origin || !isOriginAllowedForRpId(clientData.origin, params.expectedRpId, params.expectedOrigin)) {
    throw new Error('WebAuthn authentication origin mismatch');
  }

  const authData = base64UrlToBuffer(params.authenticatorData);
  if (authData.length < 37) {
    throw new Error('Malformed WebAuthn authenticatorData');
  }

  const rpIdHash = authData.subarray(0, 32);
  const expectedRpHash = crypto.createHash('sha256').update(params.expectedRpId.toLowerCase()).digest();
  if (!crypto.timingSafeEqual(rpIdHash, expectedRpHash)) {
    throw new Error('WebAuthn RP ID hash mismatch');
  }

  const flags = authData[32];
  const hasUserPresence = (flags & 0x01) !== 0;
  const hasUserVerified = (flags & 0x04) !== 0;
  if (!hasUserPresence || !hasUserVerified) {
    throw new Error('Fingerprint or biometric user verification is required');
  }

  const nextCounter = authData.readUInt32BE(33);
  if (params.credentialRecord.counter > 0 && nextCounter <= params.credentialRecord.counter) {
    throw new Error('WebAuthn signature counter did not advance');
  }

  const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
  const signedPayload = Buffer.concat([authData, clientDataHash]);
  const signatureBuf = base64UrlToBuffer(params.signature);

  const publicKey = crypto.createPublicKey({
    key: Buffer.from(params.credentialRecord.publicKeySpkiBase64, 'base64'),
    format: 'der',
    type: 'spki',
  });

  const ok = crypto.verify('sha256', signedPayload, publicKey, signatureBuf);
  if (!ok) {
    throw new Error('Invalid biometric signature');
  }

  return { verified: true, nextCounter };
}

export function isVoiceUnlockAllowedForRole(role: string): boolean {
  return role === 'shopper' || role === 'staff';
}

export function isVoiceUnlockAllowedForPortal(portal: string): boolean {
  return portal === 'shopper' || portal === 'staff';
}

const COMMON_VOICE_PASSPHRASES = new Set([
  'open sesame please',
  'open sesame now',
  'open the door',
  'open the app',
  'open smart cart',
  'unlock my phone',
  'unlock the phone',
  'unlock my app',
  'unlock smart cart',
  'unlock the cart',
  'unlock my account',
  'let me in now',
  'let me in please',
  'hello smart cart',
  'hello world test',
  'hello how are you',
  'good morning world',
  'good morning everyone',
  'welcome to smart cart',
  'welcome to smartcart',
  'one two three',
  'one two three four',
  'one two three four five',
  'zero one two three',
  '123 456 789',
  'password one two',
  'my voice is my password',
  'my secret passphrase',
  'secret voice phrase',
  'voice unlock phrase',
  'smart cart unlock',
  'i love shopping',
  'test test test',
  'qwerty asdf zxcv',
  'abcd efgh ijkl',
  'fungua smart cart',
  'fungua programu sasa',
  'habari za asubuhi',
  'habari ya asubuhi',
  'karibu smart cart',
  'jambo smart cart',
  'neno la siri',
  'fungua akaunti yangu',
]);

export function normalizeVoicePassphrase(phrase: string): string {
  return String(phrase || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateVoicePassphrase(phrase: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeVoicePassphrase(phrase);
  const words = normalized.split(' ').filter(Boolean);

  if (normalized.length < 12) {
    return {
      valid: false,
      normalized,
      error: 'Voice unlock phrase must be at least 12 characters long.',
    };
  }
  if (words.length < 3) {
    return {
      valid: false,
      normalized,
      error: 'Voice unlock phrase must contain at least 3 words.',
    };
  }
  if (normalized.length > 120) {
    return {
      valid: false,
      normalized,
      error: 'Voice unlock phrase is too long (maximum 120 characters).',
    };
  }
  if (new Set(words).size < 2) {
    return {
      valid: false,
      normalized,
      error: 'Voice unlock phrase is too repetitive. Please choose a less predictable phrase.',
    };
  }
  if (COMMON_VOICE_PASSPHRASES.has(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'That phrase is too common and easy to guess. Please choose a unique phrase.',
    };
  }
  return { valid: true, normalized };
}

export function extractVoiceTranscriptCandidates(
  spokenTranscript?: string,
  alternatives?: string[]
): string[] {
  const seen = new Set<string>();
  const rawList = [spokenTranscript || '', ...(Array.isArray(alternatives) ? alternatives : [])];
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const norm = normalizeVoicePassphrase(item);
    const words = norm.split(' ').filter(Boolean);
    if (norm.length >= 12 && words.length >= 3) {
      seen.add(norm);
    }
  }
  return Array.from(seen).slice(0, 8);
}
