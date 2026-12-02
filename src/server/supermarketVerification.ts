// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Request } from 'express';
import {
  AdminSupermarketDetail,
  ApplicationDocType,
  ApplicationDocumentMeta,
  DuplicateWarning,
  Supermarket,
  VerificationChecklist,
} from '../types';
import { db, DatabaseSchema, getDbFilePath } from './db';
import {
  haversineDistanceKm,
  isOutsideKenyaBounds,
  maskSensitiveValue,
  normalizeKenyanPhone,
  sanitizePlainText,
} from '../utils/supermarketValidation';

export const MAX_APPLICATION_DOC_BYTES = 5 * 1024 * 1024; // 5 MB per file
export const REJECTED_APP_RETENTION_DAYS = 90;
export const REJECTED_APP_RETENTION_MS = REJECTED_APP_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export const ALLOWED_DOC_TYPES: ApplicationDocType[] = [
  'business_registration',
  'single_business_permit',
  'kra_pin_certificate',
];

let fallbackEncryptionKey: Buffer | null = null;
let missingKeyWarned = false;

/**
 * Encryption / hashing strategy for applicant National ID or passport numbers:
 * - Encrypted payload (`nationalIdEncrypted`): AES-256-GCM using `ID_ENCRYPTION_KEY` (or a per-process CSPRNG key in dev/test).
 * - Keyed hash (`nationalIdHash`): HMAC-SHA256 for duplicate detection without decrypting or storing plaintext.
 * - Display (`nationalIdLast4`, `nationalIdMasked`): Last 4 characters masked (e.g. "••••5678") for Admin display only.
 */
function getIdCryptoKey(): Buffer {
  const envKey = process.env.ID_ENCRYPTION_KEY?.trim();
  if (envKey && envKey.length >= 16) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }
  if (!fallbackEncryptionKey) {
    fallbackEncryptionKey = crypto.randomBytes(32);
    if (process.env.NODE_ENV === 'production' && !missingKeyWarned) {
      missingKeyWarned = true;
      console.warn(
        '[SupermarketVerification] ID_ENCRYPTION_KEY is not set; using an ephemeral process key for National ID protection.'
      );
    }
  }
  return fallbackEncryptionKey;
}

export function protectNationalIdNumber(rawNormalized: string): {
  nationalIdLast4: string;
  nationalIdMasked: string;
  nationalIdHash: string;
  nationalIdEncrypted: string;
} {
  const key = getIdCryptoKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(rawNormalized, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const encryptedPayload = `${iv.toString('base64')}.${authTag.toString('base64')}.${encrypted.toString('base64')}`;

  const hash = crypto.createHmac('sha256', key).update(rawNormalized, 'utf8').digest('hex');
  const last4 = rawNormalized.slice(-4);
  const masked = maskSensitiveValue(rawNormalized, 4, 0) || `••••${last4}`;

  return {
    nationalIdLast4: last4,
    nationalIdMasked: masked,
    nationalIdHash: hash,
    nationalIdEncrypted: encryptedPayload,
  };
}

export function createDefaultVerificationChecklist(): VerificationChecklist {
  return {
    businessRegistrationSeen: false,
    kraPinSeen: false,
    permitSeen: false,
    phoneCalled: false,
    emailConfirmed: false,
    locationChecked: false,
  };
}

export function isChecklistComplete(checklist?: VerificationChecklist | null): boolean {
  if (!checklist) return false;
  return Boolean(
    checklist.businessRegistrationSeen &&
      checklist.kraPinSeen &&
      checklist.permitSeen &&
      checklist.phoneCalled &&
      checklist.emailConfirmed &&
      checklist.locationChecked
  );
}

export function getApplicationDocsDir(): string {
  return path.join(path.dirname(getDbFilePath()), 'private_app_docs');
}

export function resolveSafeApplicationDocPath(storedFilename: string): string | null {
  if (typeof storedFilename !== 'string' || !storedFilename.trim()) return null;
  const trimmed = storedFilename.trim();
  const base = path.basename(trimmed);
  if (base !== trimmed || !/^[a-zA-Z0-9._-]+\.(pdf|jpg|png)$/.test(base)) {
    return null;
  }
  const docsDir = path.resolve(getApplicationDocsDir());
  const resolved = path.resolve(docsDir, base);
  if (!resolved.startsWith(docsDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function detectMagicFileType(
  buffer: Buffer
): { mimeType: 'application/pdf' | 'image/jpeg' | 'image/png'; ext: 'pdf' | 'jpg' | 'png' } | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null;

  // PDF: %PDF-
  if (
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return { mimeType: 'application/pdf', ext: 'pdf' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }

  return null;
}

function isExtensionAndMimeConsistent(
  originalName: string,
  declaredMime: string | undefined,
  detected: { mimeType: string; ext: 'pdf' | 'jpg' | 'png' }
): boolean {
  const lowerName = (originalName || '').toLowerCase();
  if (lowerName.includes('.')) {
    const ext = path.extname(lowerName);
    if (detected.ext === 'pdf' && ext !== '.pdf') return false;
    if (detected.ext === 'jpg' && ext !== '.jpg' && ext !== '.jpeg') return false;
    if (detected.ext === 'png' && ext !== '.png') return false;
  }
  const cleanMime = (declaredMime || '').toLowerCase().split(';')[0].trim();
  if (cleanMime && cleanMime !== 'application/octet-stream') {
    if (detected.ext === 'pdf' && cleanMime !== 'application/pdf') return false;
    if (detected.ext === 'jpg' && cleanMime !== 'image/jpeg' && cleanMime !== 'image/jpg') return false;
    if (detected.ext === 'png' && cleanMime !== 'image/png') return false;
  }
  return true;
}

export interface IncomingDocCandidate {
  type: ApplicationDocType;
  originalName: string;
  declaredMime?: string;
  buffer: Buffer;
}

export function validateAndSaveApplicationDocuments(
  candidates: IncomingDocCandidate[]
): { valid: true; storedDocs: ApplicationDocumentMeta[] } | { valid: false; error: string } {
  if (!candidates || candidates.length === 0) {
    return { valid: true, storedDocs: [] };
  }

  const seenTypes = new Set<string>();
  const validatedBuffers: Array<{
    type: ApplicationDocType;
    originalName: string;
    mimeType: string;
    ext: 'pdf' | 'jpg' | 'png';
    buffer: Buffer;
  }> = [];

  for (const item of candidates) {
    if (!ALLOWED_DOC_TYPES.includes(item.type)) {
      return { valid: false, error: `Unsupported document type: ${String(item.type)}` };
    }
    if (seenTypes.has(item.type)) {
      return { valid: false, error: `Duplicate document type submitted: ${item.type}` };
    }
    seenTypes.add(item.type);

    if (!Buffer.isBuffer(item.buffer) || item.buffer.length === 0) {
      return { valid: false, error: `Uploaded document "${item.originalName}" is empty.` };
    }
    if (item.buffer.length > MAX_APPLICATION_DOC_BYTES) {
      return {
        valid: false,
        error: `Document "${item.originalName}" exceeds the 5 MB file size limit.`,
      };
    }

    const detected = detectMagicFileType(item.buffer);
    if (!detected) {
      return {
        valid: false,
        error: `Document "${item.originalName}" must be a valid PDF, JPG, or PNG file (verified by file signature).`,
      };
    }
    if (!isExtensionAndMimeConsistent(item.originalName, item.declaredMime, detected)) {
      return {
        valid: false,
        error: `Document "${item.originalName}" file extension or MIME type does not match its file contents.`,
      };
    }

    validatedBuffers.push({
      type: item.type,
      originalName: sanitizePlainText(path.basename(item.originalName || `${item.type}.${detected.ext}`), 120) || `${item.type}.${detected.ext}`,
      mimeType: detected.mimeType,
      ext: detected.ext,
      buffer: item.buffer,
    });
  }

  const docsDir = getApplicationDocsDir();
  const writtenFiles: string[] = [];
  const storedDocs: ApplicationDocumentMeta[] = [];

  try {
    if (!fs.existsSync(docsDir)) {
      fs.mkdirSync(docsDir, { recursive: true });
    }
    const nowIso = new Date().toISOString();

    for (const item of validatedBuffers) {
      const storedFilename = `appdoc_${Date.now()}_${crypto.randomBytes(12).toString('hex')}.${item.ext}`;
      const safePath = resolveSafeApplicationDocPath(storedFilename);
      if (!safePath) {
        throw new Error('Failed to resolve safe document storage path.');
      }
      fs.writeFileSync(safePath, item.buffer, { mode: 0o600 });
      writtenFiles.push(safePath);

      storedDocs.push({
        id: `doc_${crypto.randomBytes(8).toString('hex')}`,
        type: item.type,
        originalName: item.originalName,
        mimeType: item.mimeType,
        sizeBytes: item.buffer.length,
        storedFilename,
        uploadedAt: nowIso,
      });
    }

    return { valid: true, storedDocs };
  } catch (err: any) {
    for (const f of writtenFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore rollback error
      }
    }
    console.warn('[SupermarketVerification] Document storage failed:', err?.message || 'write error');
    return {
      valid: false,
      error: 'Could not store uploaded documents on server storage.',
    };
  }
}

/**
 * Pure Node multipart/form-data parser for supermarket application uploads so no external dependency is needed.
 */
export async function parseMultipartApplicationRequest(req: Request): Promise<{
  fields: Record<string, unknown>;
  files: IncomingDocCandidate[];
}> {
  const contentType = String(req.headers['content-type'] || '');
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) {
    throw new Error('Invalid multipart boundary');
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const maxRawBytes = 24 * 1024 * 1024;

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  await new Promise<void>((resolve, reject) => {
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxRawBytes) {
        reject(new Error('Upload payload exceeds maximum allowed size (24 MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve());
    req.on('error', (err) => reject(err));
  });

  const bodyBuf = Buffer.concat(chunks);
  const fields: Record<string, unknown> = {};
  const files: IncomingDocCandidate[] = [];

  let pos = bodyBuf.indexOf(boundaryBuf);
  while (pos !== -1) {
    pos += boundaryBuf.length;
    if (bodyBuf[pos] === 0x2d && bodyBuf[pos + 1] === 0x2d) {
      break; // closing --
    }
    if (bodyBuf[pos] === 0x0d && bodyBuf[pos + 1] === 0x0a) {
      pos += 2;
    }

    const nextPos = bodyBuf.indexOf(boundaryBuf, pos);
    if (nextPos === -1) break;

    let partBuf = bodyBuf.subarray(pos, nextPos);
    if (partBuf.length >= 2 && partBuf[partBuf.length - 2] === 0x0d && partBuf[partBuf.length - 1] === 0x0a) {
      partBuf = partBuf.subarray(0, partBuf.length - 2);
    }

    const headerEnd = partBuf.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd === -1) {
      pos = nextPos;
      continue;
    }

    const headerStr = partBuf.subarray(0, headerEnd).toString('utf8');
    const contentBuf = partBuf.subarray(headerEnd + 4);

    const nameMatch = headerStr.match(/name="([^"]+)"/i);
    const filenameMatch = headerStr.match(/filename="([^"]*)"/i);
    const partMimeMatch = headerStr.match(/Content-Type:\s*([^\r\n;]+)/i);

    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (filenameMatch) {
        const docType = fieldName as ApplicationDocType;
        files.push({
          type: docType,
          originalName: filenameMatch[1] || `${fieldName}.bin`,
          declaredMime: partMimeMatch ? partMimeMatch[1].trim() : undefined,
          buffer: Buffer.from(contentBuf),
        });
      } else {
        const valStr = contentBuf.toString('utf8');
        if (valStr === 'true') fields[fieldName] = true;
        else if (valStr === 'false') fields[fieldName] = false;
        else fields[fieldName] = valStr;
      }
    }

    pos = nextPos;
  }

  return { fields, files };
}

/**
 * Strips all verification/sensitive fields before returning supermarket objects to non-admin callers
 * (public, shopper, staff, owner, analytics).
 */
export function sanitizeSupermarketPublic(sm: Supermarket): Supermarket {
  return {
    id: sm.id,
    name: sm.name,
    code: sm.code,
    contactEmail: sm.contactEmail,
    contactPhone: sm.contactPhone,
    status: sm.status,
    city: sm.city,
    streetAddress: sm.streetAddress,
    latitude: typeof sm.latitude === 'number' ? sm.latitude : null,
    longitude: typeof sm.longitude === 'number' ? sm.longitude : null,
    locationAccuracyM: typeof sm.locationAccuracyM === 'number' ? sm.locationAccuracyM : null,
    locationSource: sm.locationSource ?? null,
    locationCapturedAt: sm.locationCapturedAt ?? null,
    locationVerified: Boolean(sm.locationVerified),
    notes: sm.notes,
    firstBranchName: sm.firstBranchName,
    initialProductCount: sm.initialProductCount,
    applicationDate: sm.applicationDate,
    logo: sm.logo,
    currency: sm.currency,
    acceptedTermsAt: sm.acceptedTermsAt,
    acceptedTermsVersion: sm.acceptedTermsVersion,
    acceptedPrivacyAt: sm.acceptedPrivacyAt,
    acceptedPrivacyVersion: sm.acceptedPrivacyVersion,
    createdAt: sm.createdAt,
  };
}

export function computeApplicationDuplicateWarnings(
  sm: Supermarket,
  data: DatabaseSchema
): DuplicateWarning[] {
  const warnings: DuplicateWarning[] = [];
  const normEmail = (sm.contactEmail || '').trim().toLowerCase();
  const normPhoneObj = normalizeKenyanPhone(sm.contactPhone || '');
  const normPhone = normPhoneObj.normalized || (sm.contactPhone || '').replace(/[\s\-()]/g, '');
  const normReg = (sm.registrationNumber || '').trim().toUpperCase();
  const normKra = (sm.kraPin || '').trim().toUpperCase();
  const idHash = sm.nationalIdHash || null;
  const hasCoords = typeof sm.latitude === 'number' && typeof sm.longitude === 'number';

  for (const other of data.supermarkets) {
    if (other.id === sm.id) continue;

    if (normReg && other.registrationNumber && other.registrationNumber.trim().toUpperCase() === normReg) {
      warnings.push({
        field: 'registrationNumber',
        message: `Registration number matches "${other.name}" (${other.status}).`,
        matchedSupermarketId: other.id,
        matchedSupermarketName: other.name,
      });
    }
    if (normKra && other.kraPin && other.kraPin.trim().toUpperCase() === normKra) {
      warnings.push({
        field: 'kraPin',
        message: `KRA PIN matches "${other.name}" (${other.status}).`,
        matchedSupermarketId: other.id,
        matchedSupermarketName: other.name,
      });
    }
    if (normEmail && (other.contactEmail || '').trim().toLowerCase() === normEmail) {
      warnings.push({
        field: 'email',
        message: `Official email matches "${other.name}" (${other.status}).`,
        matchedSupermarketId: other.id,
        matchedSupermarketName: other.name,
      });
    }
    const otherPhoneObj = normalizeKenyanPhone(other.contactPhone || '');
    const otherPhone = otherPhoneObj.normalized || (other.contactPhone || '').replace(/[\s\-()]/g, '');
    if (normPhone && otherPhone && normPhone === otherPhone) {
      warnings.push({
        field: 'phone',
        message: `Contact phone matches "${other.name}" (${other.status}).`,
        matchedSupermarketId: other.id,
        matchedSupermarketName: other.name,
      });
    }
    if (idHash && other.nationalIdHash && other.nationalIdHash === idHash) {
      warnings.push({
        field: 'nationalId',
        message: `Authorised person National ID/Passport matches "${other.name}" (${other.status}).`,
        matchedSupermarketId: other.id,
        matchedSupermarketName: other.name,
      });
    }
    if (
      hasCoords &&
      typeof other.latitude === 'number' &&
      typeof other.longitude === 'number' &&
      haversineDistanceKm(sm.latitude as number, sm.longitude as number, other.latitude, other.longitude) <= 0.1
    ) {
      warnings.push({
        field: 'location',
        message: `Coordinates match or are within 100m of "${other.name}" (${other.status}).`,
        matchedSupermarketId: other.id,
        matchedSupermarketName: other.name,
      });
    }
  }

  return warnings;
}

export function sanitizeSupermarketAdminList(sm: Supermarket, data: DatabaseSchema): Supermarket {
  const duplicates = computeApplicationDuplicateWarnings(sm, data);
  const hasCoords = typeof sm.latitude === 'number' && typeof sm.longitude === 'number';
  const outsideKenya = hasCoords ? isOutsideKenyaBounds(sm.latitude as number, sm.longitude as number) : false;
  const dupLocation = duplicates.some((w) => w.field === 'location');

  return {
    ...sanitizeSupermarketPublic(sm),
    registeredBusinessName: sm.registeredBusinessName,
    businessType: sm.businessType,
    registrationNumberMasked: maskSensitiveValue(sm.registrationNumber, 4, 2),
    kraPinMasked: maskSensitiveValue(sm.kraPin, 3, 2),
    permitNumberMasked: maskSensitiveValue(sm.permitNumber, 4, 2),
    yearStarted: sm.yearStarted,
    branchCount: sm.branchCount,
    headOfficeAddress: sm.headOfficeAddress,
    ownerName: sm.ownerName,
    applicantRole: sm.applicantRole,
    nationalIdLast4: sm.nationalIdLast4 ?? null,
    nationalIdMasked: sm.nationalIdMasked ?? null,
    locationFlagOutsideKenya: outsideKenya,
    locationFlagDuplicate: dupLocation,
    duplicateFlagCount: duplicates.length,
    documentCount: Array.isArray(sm.applicationDocuments) ? sm.applicationDocuments.length : 0,
    emailVerified: Boolean(sm.emailVerified),
    emailConfirmationProviderConfigured: Boolean(sm.emailConfirmationProviderConfigured),
    phoneVerificationStatus: sm.phoneVerificationStatus || 'not_verified',
    verificationChecklist: sm.verificationChecklist || createDefaultVerificationChecklist(),
    needsInfoMessage: sm.needsInfoMessage ?? null,
    rejectionReason: sm.rejectionReason ?? null,
    rejectedAt: sm.rejectedAt ?? null,
    sensitiveDataPurgedAt: sm.sensitiveDataPurgedAt ?? null,
  };
}

export function buildAdminSupermarketDetail(sm: Supermarket, data: DatabaseSchema): AdminSupermarketDetail {
  const duplicateWarnings = computeApplicationDuplicateWarnings(sm, data);
  const hasCoords = typeof sm.latitude === 'number' && typeof sm.longitude === 'number';
  const outsideKenya = hasCoords ? isOutsideKenyaBounds(sm.latitude as number, sm.longitude as number) : false;
  const dupLocation = duplicateWarnings.some((w) => w.field === 'location');
  const branches = data.branches.filter((b) => b.supermarketId === sm.id);

  const safeDocs = (sm.applicationDocuments || []).map((doc) => ({
    id: doc.id,
    type: doc.type,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    uploadedAt: doc.uploadedAt,
  }));

  return {
    ...sanitizeSupermarketPublic(sm),
    registeredBusinessName: sm.registeredBusinessName,
    businessType: sm.businessType,
    registrationNumber: sm.registrationNumber,
    registrationNumberMasked: maskSensitiveValue(sm.registrationNumber, 4, 2),
    kraPin: sm.kraPin,
    kraPinMasked: maskSensitiveValue(sm.kraPin, 3, 2),
    permitNumber: sm.permitNumber,
    permitNumberMasked: maskSensitiveValue(sm.permitNumber, 4, 2),
    yearStarted: sm.yearStarted,
    branchCount: sm.branchCount,
    headOfficeAddress: sm.headOfficeAddress,
    ownerName: sm.ownerName,
    applicantRole: sm.applicantRole,
    nationalIdLast4: sm.nationalIdLast4 ?? null,
    nationalIdMasked: sm.nationalIdMasked ?? null,
    locationFlagOutsideKenya: outsideKenya,
    locationFlagDuplicate: dupLocation,
    duplicateFlagCount: duplicateWarnings.length,
    documentCount: safeDocs.length,
    applicationDocuments: safeDocs,
    emailVerified: Boolean(sm.emailVerified),
    emailConfirmationProviderConfigured: Boolean(sm.emailConfirmationProviderConfigured),
    emailConfirmedAt: sm.emailConfirmedAt ?? null,
    phoneVerificationStatus: sm.phoneVerificationStatus || 'not_verified',
    phoneVerifiedAt: sm.phoneVerifiedAt ?? null,
    declarationAcceptedAt: sm.declarationAcceptedAt ?? null,
    verificationChecklist: sm.verificationChecklist || createDefaultVerificationChecklist(),
    needsInfoMessage: sm.needsInfoMessage ?? null,
    rejectionReason: sm.rejectionReason ?? null,
    rejectedAt: sm.rejectedAt ?? null,
    overrideReason: sm.overrideReason ?? null,
    adminNotes: sm.adminNotes ?? null,
    sensitiveDataPurgedAt: sm.sensitiveDataPurgedAt ?? null,
    duplicateWarnings,
    branches,
  };
}

/**
 * Deletes uploaded documents and purges National ID fields for rejected applications older than 90 days.
 */
export function runRejectedApplicationRetentionCleanup(nowMs: number = Date.now()): {
  purgedApplications: number;
  deletedFiles: number;
} {
  let purgedApplications = 0;
  let deletedFiles = 0;

  try {
    const data = db.getRaw();
    let changed = false;

    for (const sm of data.supermarkets) {
      if (sm.status !== 'rejected' || sm.sensitiveDataPurgedAt) {
        continue;
      }
      const refIso = sm.rejectedAt || sm.applicationDate || sm.createdAt;
      const refMs = Date.parse(refIso);
      if (!Number.isFinite(refMs)) continue;

      if (nowMs - refMs >= REJECTED_APP_RETENTION_MS) {
        if (Array.isArray(sm.applicationDocuments)) {
          for (const doc of sm.applicationDocuments) {
            if (doc?.storedFilename) {
              const safePath = resolveSafeApplicationDocPath(doc.storedFilename);
              if (safePath && fs.existsSync(safePath)) {
                try {
                  fs.unlinkSync(safePath);
                  deletedFiles += 1;
                } catch {
                  // Continue purging metadata even if file already removed
                }
              }
            }
          }
        }

        sm.applicationDocuments = [];
        sm.nationalIdEncrypted = null;
        sm.nationalIdHash = null;
        sm.nationalIdLast4 = null;
        sm.nationalIdMasked = null;
        sm.sensitiveDataPurgedAt = new Date(nowMs).toISOString();
        purgedApplications += 1;
        changed = true;
      }
    }

    if (changed) {
      db.save();
    }
  } catch (err: any) {
    console.warn('[RetentionCleanup] Cleanup skipped:', err?.message || 'unknown error');
  }

  return { purgedApplications, deletedFiles };
}
