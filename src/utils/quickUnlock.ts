// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import { Branch, PortalType, Supermarket, User } from '../types';

export interface UnlockSessionPayload {
  token: string;
  user: User;
  supermarket?: Supermarket | null;
  branch?: Branch | null;
}

export interface UnlockCredentialSummary {
  credentialId: string;
  deviceLabel: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface UnlockStatusResponse {
  hasFingerprintUnlock: boolean;
  hasVoiceUnlock: boolean;
  voiceUnlockAllowed?: boolean;
  credentialCount: number;
  credentials: UnlockCredentialSummary[];
  voiceLanguage: 'en' | 'sw' | null;
  voiceUpdatedAt: string | null;
}

export function isVoiceUnlockAllowedForPortalClient(portal: PortalType | 'admin', role?: string): boolean {
  if (portal === 'admin' || portal === 'management') return false;
  if (role && role !== 'shopper' && role !== 'staff') return false;
  return portal === 'shopper' || portal === 'staff';
}

export interface DeviceUnlockHint {
  identifier: string;
  displayName: string;
  portal: PortalType | 'admin';
  hasFingerprint: boolean;
  hasVoice: boolean;
  updatedAt: string;
}

const HINT_KEY_PREFIX = 'smartcart_unlock_hint_v1_';

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials) &&
    typeof navigator.credentials.create === 'function' &&
    typeof navigator.credentials.get === 'function'
  );
}

export async function isPlatformAuthenticatorAvailable(): Promise<boolean> {
  if (!isWebAuthnSupported()) return false;
  try {
    if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return true;
  } catch {
    return false;
  }
}

export function base64UrlToUint8Array(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function arrayBufferToBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function loadDeviceUnlockHint(portal: PortalType | 'admin'): DeviceUnlockHint | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${HINT_KEY_PREFIX}${portal}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.identifier !== 'string' || !parsed.identifier.trim()) return null;
    return {
      identifier: parsed.identifier,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : parsed.identifier,
      portal,
      hasFingerprint: Boolean(parsed.hasFingerprint),
      hasVoice: isVoiceUnlockAllowedForPortalClient(portal) ? Boolean(parsed.hasVoice) : false,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveDeviceUnlockHint(
  portal: PortalType | 'admin',
  hint: Omit<DeviceUnlockHint, 'portal' | 'updatedAt'>
): void {
  if (typeof window === 'undefined') return;
  const allowVoice = isVoiceUnlockAllowedForPortalClient(portal);
  const safeHasVoice = allowVoice && Boolean(hint.hasVoice);
  try {
    if (!hint.hasFingerprint && !safeHasVoice) {
      localStorage.removeItem(`${HINT_KEY_PREFIX}${portal}`);
      return;
    }
    const payload: DeviceUnlockHint = {
      identifier: hint.identifier,
      displayName: hint.displayName,
      portal,
      hasFingerprint: Boolean(hint.hasFingerprint),
      hasVoice: safeHasVoice,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${HINT_KEY_PREFIX}${portal}`, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

export function clearDeviceUnlockHint(portal: PortalType | 'admin'): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(`${HINT_KEY_PREFIX}${portal}`);
  } catch {
    // Ignore storage errors
  }
}

export async function getUnlockStatus(token: string): Promise<UnlockStatusResponse> {
  const res = await fetch('/api/auth/unlock/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Could not load quick unlock settings.');
  }
  return data;
}

export async function enrollFingerprintCredential(
  token: string,
  deviceLabel?: string
): Promise<{ success: true; credentialId: string; hasFingerprintUnlock: boolean }> {
  if (!isWebAuthnSupported()) {
    throw new Error('Fingerprint / biometric passkeys are not supported on this browser or device.');
  }

  const optRes = await fetch('/api/auth/unlock/webauthn/register-options', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({}),
  });
  const options = await optRes.json().catch(() => ({}));
  if (!optRes.ok) {
    throw new Error(options?.error || 'Could not start fingerprint setup.');
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(options.challenge) as BufferSource,
    rp: options.rp,
    user: {
      id: base64UrlToUint8Array(options.user.id) as BufferSource,
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams,
    authenticatorSelection: options.authenticatorSelection,
    timeout: options.timeout || 60000,
    excludeCredentials: Array.isArray(options.excludeCredentials)
      ? options.excludeCredentials.map((c: { id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }) => ({
          id: base64UrlToUint8Array(c.id) as BufferSource,
          type: c.type || 'public-key',
          transports: c.transports,
        }))
      : [],
  };

  let created: Credential | null = null;
  try {
    created = await navigator.credentials.create({ publicKey });
  } catch (err: any) {
    if (err?.name === 'NotAllowedError') {
      throw new Error('Fingerprint prompt was cancelled or timed out.');
    }
    if (err?.name === 'InvalidStateError') {
      throw new Error('This device passkey is already registered for your account.');
    }
    throw new Error(err?.message || 'Biometric registration failed on this device.');
  }

  if (!created || !(created instanceof PublicKeyCredential)) {
    throw new Error('Device did not return a valid passkey.');
  }

  const response = created.response as AuthenticatorAttestationResponse;
  const serializedCredential = {
    id: created.id,
    rawId: arrayBufferToBase64Url(created.rawId),
    type: created.type,
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      attestationObject: arrayBufferToBase64Url(response.attestationObject),
      transports: typeof response.getTransports === 'function' ? response.getTransports() : ['internal'],
    },
  };

  const verifyRes = await fetch('/api/auth/unlock/webauthn/register-verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      challenge: options.challenge,
      credential: serializedCredential,
      deviceLabel,
    }),
  });
  const verifyData = await verifyRes.json().catch(() => ({}));
  if (!verifyRes.ok) {
    throw new Error(verifyData?.error || 'Could not save device fingerprint.');
  }
  return verifyData;
}

export async function verifyFingerprintUnlock(
  identifier: string,
  portal: PortalType | 'admin'
): Promise<UnlockSessionPayload> {
  if (!isWebAuthnSupported()) {
    throw new Error('Fingerprint / biometric unlock is not supported on this browser.');
  }

  const cleanIdentifier = identifier.trim();
  if (!cleanIdentifier) {
    throw new Error('Please enter your email or phone number first.');
  }

  const optRes = await fetch('/api/auth/unlock/webauthn/auth-options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: cleanIdentifier, portal }),
  });
  const options = await optRes.json().catch(() => ({}));
  if (!optRes.ok) {
    throw new Error(options?.error || 'Fingerprint unlock is not set up for this account.');
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToUint8Array(options.challenge) as BufferSource,
    rpId: options.rpId,
    timeout: options.timeout || 60000,
    userVerification: options.userVerification || 'required',
    allowCredentials: Array.isArray(options.allowCredentials)
      ? options.allowCredentials.map((c: { id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }) => ({
          id: base64UrlToUint8Array(c.id) as BufferSource,
          type: c.type || 'public-key',
          transports: c.transports,
        }))
      : [],
  };

  let assertion: Credential | null = null;
  try {
    assertion = await navigator.credentials.get({ publicKey });
  } catch (err: any) {
    if (err?.name === 'NotAllowedError') {
      throw new Error('Fingerprint verification was cancelled or timed out.');
    }
    throw new Error(err?.message || 'Could not read device fingerprint.');
  }

  if (!assertion || !(assertion instanceof PublicKeyCredential)) {
    throw new Error('Device did not return a valid biometric assertion.');
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
  const serializedAssertion = {
    id: assertion.id,
    rawId: arrayBufferToBase64Url(assertion.rawId),
    type: assertion.type,
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
      signature: arrayBufferToBase64Url(response.signature),
      userHandle: response.userHandle ? arrayBufferToBase64Url(response.userHandle) : null,
    },
  };

  const verifyRes = await fetch('/api/auth/unlock/webauthn/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: cleanIdentifier,
      portal,
      challenge: options.challenge,
      credential: serializedAssertion,
    }),
  });
  const data = await verifyRes.json().catch(() => ({}));
  if (!verifyRes.ok) {
    throw new Error(data?.error || 'Fingerprint unlock failed.');
  }
  return data;
}

export async function enrollVoiceUnlock(
  token: string,
  currentPassword: string,
  passphrase: string,
  language: 'en' | 'sw'
): Promise<{ success: true; hasVoiceUnlock: boolean; voiceLanguage: 'en' | 'sw' }> {
  const res = await fetch('/api/auth/unlock/voice/enroll', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ currentPassword, passphrase, language }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Could not save voice unlock phrase.');
  }
  return data;
}

export async function verifyVoiceUnlock(
  identifier: string,
  portal: PortalType | 'admin',
  spokenTranscript: string,
  alternatives?: string[]
): Promise<UnlockSessionPayload> {
  const cleanIdentifier = identifier.trim();
  if (!cleanIdentifier) {
    throw new Error('Please enter your email or phone number first.');
  }
  const res = await fetch('/api/auth/unlock/voice/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: cleanIdentifier,
      portal,
      spokenTranscript,
      alternatives,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Voice passphrase verification failed.');
  }
  return data;
}

export async function removeUnlockMethod(
  token: string,
  method: 'fingerprint' | 'voice' | 'all',
  credentialId?: string
): Promise<{ success: true; hasFingerprintUnlock: boolean; hasVoiceUnlock: boolean }> {
  const qs = credentialId ? `?credentialId=${encodeURIComponent(credentialId)}` : '';
  const res = await fetch(`/api/auth/unlock/methods/${method}${qs}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Could not remove unlock method.');
  }
  return data;
}
