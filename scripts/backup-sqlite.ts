#!/usr/bin/env tsx
// Consistent SQLite backup script using SQLite online backup API (safe under WAL mode)
// Usage: npx tsx scripts/backup-sqlite.ts [--keep=7]

import fs from 'node:fs';
import path from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { resolveStoragePaths } from '../src/server/db';

export async function runSqliteBackup(options?: {
  sqlitePath?: string;
  backupsDir?: string;
  keep?: number;
}): Promise<{ backupFile: string; keptCount: number; prunedCount: number }> {
  const paths = resolveStoragePaths(process.env);
  const sqlitePath = path.resolve(options?.sqlitePath || paths.sqliteFile);
  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`SQLite database not found at ${sqlitePath}`);
  }

  const baseDir = process.env.DATA_DIR?.trim()
    ? path.resolve(process.env.DATA_DIR.trim())
    : path.dirname(sqlitePath);
  const backupsDir = path.resolve(options?.backupsDir || path.join(baseDir, 'backups'));
  fs.mkdirSync(backupsDir, { recursive: true });

  const envKeep = Number(process.env.BACKUP_KEEP);
  const keep = Math.max(1, Math.min(365, Math.floor(options?.keep ?? (Number.isFinite(envKeep) && envKeep > 0 ? envKeep : 7))));

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupsDir, `smartcart-${stamp}.sqlite`);

  const source = new BetterSqlite3(sqlitePath, { readonly: true });
  try {
    await source.backup(backupFile);
  } finally {
    source.close();
  }

  // Verify the backup passes SQLite integrity_check
  const verifyDb = new BetterSqlite3(backupFile, { readonly: true });
  try {
    const check = verifyDb.pragma('integrity_check', { simple: true });
    if (check !== 'ok') {
      fs.unlinkSync(backupFile);
      throw new Error(`Backup integrity check failed: ${String(check)}`);
    }
  } finally {
    verifyDb.close();
  }

  // Prune older SQLite backups beyond `keep`
  const entries = fs
    .readdirSync(backupsDir)
    .filter((f) => /^smartcart-.*\.sqlite$/.test(f))
    .map((name) => {
      const full = path.join(backupsDir, name);
      return { name, full, mtimeMs: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  let prunedCount = 0;
  for (const stale of entries.slice(keep)) {
    try {
      fs.unlinkSync(stale.full);
      prunedCount += 1;
    } catch {
      // ignore unlink error
    }
  }

  return {
    backupFile,
    keptCount: Math.min(entries.length, keep),
    prunedCount,
  };
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]).endsWith(path.join('scripts', 'backup-sqlite.ts'));

if (isDirectRun) {
  const keepArg = process.argv.find((a) => a.startsWith('--keep='));
  const keep = keepArg ? Number(keepArg.split('=')[1]) : undefined;
  runSqliteBackup({ keep })
    .then((result) => {
      console.log(
        JSON.stringify({
          ok: true,
          backupFile: result.backupFile,
          keptCount: result.keptCount,
          prunedCount: result.prunedCount,
        })
      );
    })
    .catch((err) => {
      console.error('[backup-sqlite] Failed:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
