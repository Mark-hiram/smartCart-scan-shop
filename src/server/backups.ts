// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { db, getDbFilePath, validateDatabaseBackupPayload } from './db';
import { BackupMetadata } from '../types';

const BACKUP_FILE_REGEX = /^[A-Za-z0-9._-]+\.json$/;

export interface BackupStatusTelemetry {
  lastBackupAt: string | null;
  lastBackupStatus: 'ok' | 'failed' | 'never';
  lastBackupMessage?: string;
}

const telemetry: BackupStatusTelemetry = {
  lastBackupAt: null,
  lastBackupStatus: 'never',
};

let backupTimer: NodeJS.Timeout | null = null;

export function getBackupKeepCount(): number {
  const raw = process.env.BACKUP_KEEP;
  const parsed = raw ? parseInt(raw, 10) : NaN;
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 7;
}

export function getBackupIntervalHours(): number {
  const raw = process.env.BACKUP_INTERVAL_HOURS;
  const parsed = raw ? parseFloat(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24;
}

export function getBackupsDir(): string {
  const dbPath = getDbFilePath();
  return path.join(path.dirname(dbPath), 'backups');
}

export function ensureBackupsDir(): string {
  const dir = getBackupsDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function resolveSafeBackupPath(filename: string): string | null {
  if (typeof filename !== 'string' || !filename.trim()) return null;
  const base = path.basename(filename.trim());
  if (base !== filename.trim() || !BACKUP_FILE_REGEX.test(base)) {
    return null;
  }
  const dir = getBackupsDir();
  const resolved = path.resolve(dir, base);
  if (!resolved.startsWith(path.resolve(dir) + path.sep)) {
    return null;
  }
  return resolved;
}

function parseReasonFromFilename(filename: string): 'manual' | 'scheduled' | 'pre-restore' {
  if (filename.includes('-pre-restore-')) return 'pre-restore';
  if (filename.includes('-scheduled-')) return 'scheduled';
  return 'manual';
}

export function listBackups(): BackupMetadata[] {
  const dir = getBackupsDir();
  if (!fs.existsSync(dir)) return [];

  const entries = fs.readdirSync(dir);
  const backups: BackupMetadata[] = [];

  for (const entry of entries) {
    if (!BACKUP_FILE_REGEX.test(entry)) continue;
    const fullPath = path.join(dir, entry);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) continue;
      backups.push({
        filename: entry,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
        reason: parseReasonFromFilename(entry),
      });
    } catch {
      // Skip unreadable file entries
    }
  }

  backups.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  if (backups.length > 0 && !telemetry.lastBackupAt) {
    telemetry.lastBackupAt = backups[0].createdAt;
    telemetry.lastBackupStatus = 'ok';
  }

  return backups;
}

export function pruneOldBackups(keepCount: number = getBackupKeepCount()): number {
  const backups = listBackups();
  if (backups.length <= keepCount) return 0;

  let deleted = 0;
  const toRemove = backups.slice(keepCount);
  for (const item of toRemove) {
    const safePath = resolveSafeBackupPath(item.filename);
    if (!safePath) continue;
    try {
      fs.unlinkSync(safePath);
      deleted += 1;
    } catch {
      // Ignore unlink failures
    }
  }
  return deleted;
}

export function createBackup(
  reason: 'manual' | 'scheduled' | 'pre-restore' = 'manual',
  keepOverride?: number
): BackupMetadata {
  const dir = ensureBackupsDir();
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const suffix = crypto.randomBytes(3).toString('hex');
  const filename = `smartcart-backup-${reason}-${stamp}-${suffix}.json`;
  const targetPath = path.join(dir, filename);
  const tempPath = `${targetPath}.${Date.now()}.${suffix}.tmp`;

  try {
    const payload = JSON.stringify(db.getRaw(), null, 2);
    if (!payload || payload.trim().length < 2) {
      throw new Error('Serialized backup payload is empty.');
    }

    // Verify JSON round-trip & schema validity before persisting
    const roundTrip = JSON.parse(payload);
    const validation = validateDatabaseBackupPayload(roundTrip);
    if (!validation.valid) {
      throw new Error(`Backup verification failed: ${'error' in validation ? validation.error : 'invalid schema'}`);
    }

    fs.writeFileSync(tempPath, payload, 'utf-8');
    fs.renameSync(tempPath, targetPath);

    const stat = fs.statSync(targetPath);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error('Verified backup file is empty on disk.');
    }

    const keep =
      typeof keepOverride === 'number' && Number.isInteger(keepOverride) && keepOverride >= 1
        ? keepOverride
        : getBackupKeepCount();
    pruneOldBackups(keep);

    telemetry.lastBackupAt = stat.mtime.toISOString();
    telemetry.lastBackupStatus = 'ok';
    telemetry.lastBackupMessage = `Created ${filename} (${stat.size} bytes)`;

    return {
      filename,
      createdAt: stat.mtime.toISOString(),
      sizeBytes: stat.size,
      reason,
    };
  } catch (err: any) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // Ignore cleanup error
    }
    telemetry.lastBackupStatus = 'failed';
    telemetry.lastBackupMessage = err?.message || 'Backup creation failed';
    throw err;
  }
}

export function getBackupTelemetry(): BackupStatusTelemetry {
  if (!telemetry.lastBackupAt) {
    const existing = listBackups();
    if (existing.length > 0) {
      telemetry.lastBackupAt = existing[0].createdAt;
      telemetry.lastBackupStatus = 'ok';
    }
  }
  return { ...telemetry };
}

export function startBackupScheduler(): void {
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }

  ensureBackupsDir();
  const existing = listBackups();
  const intervalHours = getBackupIntervalHours();
  const intervalMs = Math.min(intervalHours * 60 * 60 * 1000, 2147483647);

  // Create initial baseline backup if none exist yet or latest backup is older than interval
  const shouldCreateInitial =
    existing.length === 0 ||
    Date.now() - new Date(existing[0].createdAt).getTime() >= intervalMs;

  if (shouldCreateInitial) {
    try {
      createBackup('scheduled');
    } catch (err) {
      console.error('[Backup Scheduler] Initial scheduled backup failed:', err);
    }
  }

  backupTimer = setInterval(() => {
    try {
      createBackup('scheduled');
    } catch (err) {
      console.error('[Backup Scheduler] Scheduled backup failed:', err);
    }
  }, intervalMs);
  backupTimer.unref();
}
