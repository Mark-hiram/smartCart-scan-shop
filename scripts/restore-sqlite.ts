#!/usr/bin/env tsx
// Restore SQLite database from a chosen backup file with integrity verification & pre-restore safety snapshot
// Usage: npx tsx scripts/restore-sqlite.ts <path-to-backup.sqlite>

import fs from 'node:fs';
import path from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { resolveStoragePaths } from '../src/server/db';

export async function runSqliteRestore(options: {
  backupFile: string;
  targetSqlitePath?: string;
}): Promise<{ restoredTo: string; safetyBackup: string | null }> {
  const resolvedBackup = path.resolve(options.backupFile);
  if (!fs.existsSync(resolvedBackup)) {
    throw new Error(`Backup file not found: ${resolvedBackup}`);
  }

  // 1. Verify the backup file is a valid SQLite database with required tables
  const verifyDb = new BetterSqlite3(resolvedBackup, { readonly: true });
  try {
    const integrity = verifyDb.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      throw new Error(`Backup integrity_check failed: ${String(integrity)}`);
    }
    const tables = (
      verifyDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Array<{ name: string }>
    ).map((r) => r.name);
    if (!tables.includes('store_collections') || !tables.includes('meta')) {
      throw new Error('Selected file is not a valid SmartCart SQLite backup (missing core tables).');
    }
  } finally {
    verifyDb.close();
  }

  const paths = resolveStoragePaths(process.env);
  const targetPath = path.resolve(options.targetSqlitePath || paths.sqliteFile);
  const targetDir = path.dirname(targetPath);
  fs.mkdirSync(targetDir, { recursive: true });

  // 2. Save a pre-restore safety copy of the current DB if it exists
  let safetyBackup: string | null = null;
  if (fs.existsSync(targetPath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safetyDir = path.join(targetDir, 'backups');
    fs.mkdirSync(safetyDir, { recursive: true });
    safetyBackup = path.join(safetyDir, `pre-restore-${stamp}.sqlite`);
    const currentDb = new BetterSqlite3(targetPath, { readonly: true });
    try {
      await currentDb.backup(safetyBackup);
    } finally {
      currentDb.close();
    }
  }

  // 3. Atomically copy backup into a temporary sibling file and swap into place
  const tempTarget = `${targetPath}.restore-${Date.now()}.tmp`;
  const sourceDb = new BetterSqlite3(resolvedBackup, { readonly: true });
  try {
    await sourceDb.backup(tempTarget);
  } finally {
    sourceDb.close();
  }

  // Remove stale WAL/SHM files before swapping the main DB file
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${targetPath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.unlinkSync(sidecar);
    }
  }

  fs.renameSync(tempTarget, targetPath);
  return { restoredTo: targetPath, safetyBackup };
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]).endsWith(path.join('scripts', 'restore-sqlite.ts'));

if (isDirectRun) {
  const backupArg = process.argv[2];
  if (!backupArg) {
    console.error('Usage: npx tsx scripts/restore-sqlite.ts <path-to-backup.sqlite>');
    process.exit(1);
  }

  runSqliteRestore({ backupFile: backupArg })
    .then((result) => {
      console.log(
        JSON.stringify({
          ok: true,
          restoredTo: result.restoredTo,
          safetyBackup: result.safetyBackup,
        })
      );
    })
    .catch((err) => {
      console.error('[restore-sqlite] Failed:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
