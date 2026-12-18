// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import pino from 'pino';
import crypto from 'crypto';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-admin-setup-key"]',
  'headers.authorization',
  'headers.cookie',
  'password',
  'currentPassword',
  'newPassword',
  'tempPassword',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'totpSecret',
  'apiKey',
  'setupKey',
  'nationalId',
  'nationalIdNumber',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.tempPassword',
  '*.token',
  '*.secret',
  '*.totpSecret',
  '*.apiKey',
  '*.setupKey',
  '*.nationalId',
];

const isTestEnv = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';

export const logger = pino({
  level: process.env.LOG_LEVEL || (isTestEnv ? 'silent' : 'info'),
  redact: {
    paths: REDACT_PATHS,
    censor: '[REDACTED]',
  },
  base: {
    service: 'smartcart-api',
    env: process.env.NODE_ENV || 'development',
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

interface ParsedSentryDsn {
  envelopeUrl: string;
  publicKey: string;
}

function parseSentryDsn(raw?: string): ParsedSentryDsn | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const publicKey = parsed.username;
    const projectId = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (!publicKey || !projectId || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) {
      return null;
    }
    return {
      envelopeUrl: `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

export function isSentryEnabled(): boolean {
  return parseSentryDsn(process.env.SENTRY_DSN) !== null;
}

/**
 * Optional Sentry error reporter via Sentry Envelope API.
 * Strictly a no-op when SENTRY_DSN is unset. Never sends passwords, tokens, or secrets.
 */
export function captureExceptionToMonitoring(
  err: unknown,
  context?: { route?: string; method?: string; statusCode?: number }
): void {
  const dsn = parseSentryDsn(process.env.SENTRY_DSN);
  if (!dsn) return;

  const eventId = crypto.randomBytes(16).toString('hex');
  const message =
    err instanceof Error ? `${err.name}: ${err.message}` : typeof err === 'string' ? err : 'Unhandled server error';

  const header = JSON.stringify({
    event_id: eventId,
    sent_at: new Date().toISOString(),
    dsn: process.env.SENTRY_DSN?.trim(),
  });
  const itemHeader = JSON.stringify({ type: 'event' });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'node',
    level: 'error',
    environment: process.env.NODE_ENV || 'development',
    message,
    tags: {
      route: context?.route || 'unknown',
      method: context?.method || 'unknown',
      statusCode: String(context?.statusCode || 500),
    },
  });

  const envelope = `${header}\n${itemHeader}\n${payload}`;
  fetch(dsn.envelopeUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=smartcart/1.0`,
    },
    body: envelope,
  }).catch(() => {
    // Monitoring dispatch must never crash request handling
  });
}
