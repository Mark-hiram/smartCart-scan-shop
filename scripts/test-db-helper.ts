// Copyright (c) 2026 SmartCart Owner. All rights reserved.

import BetterSqlite3 from 'better-sqlite3';
import { resolveStoragePaths } from '../src/server/db';

export function resolveTestSqlitePath(dbPathOrJson: string): string {
  return resolveStoragePaths({ DB_PATH: dbPathOrJson }).sqliteFile;
}

export function readTestDb(dbPath: string): Record<string, any> {
  const sqliteFile = resolveTestSqlitePath(dbPath);
  const sqlite = new BetterSqlite3(sqliteFile, { readonly: true });
  try {
    const rows = sqlite
      .prepare('SELECT collection_name, payload FROM store_collections')
      .all() as Array<{ collection_name: string; payload: string }>;
    const out: Record<string, any> = {};
    for (const row of rows) {
      out[row.collection_name] = JSON.parse(row.payload);
    }
    return out;
  } finally {
    sqlite.close();
  }
}

export function readTestDbRawText(dbPath: string): string {
  const sqliteFile = resolveTestSqlitePath(dbPath);
  const sqlite = new BetterSqlite3(sqliteFile, { readonly: true });
  try {
    const rows = sqlite
      .prepare('SELECT collection_name, payload FROM store_collections')
      .all() as Array<{ collection_name: string; payload: string }>;
    return rows.map((row) => `${row.collection_name}:${row.payload}`).join('\n');
  } finally {
    sqlite.close();
  }
}

export function writeTestDb(dbPath: string, data: Record<string, any>): void {
  const sqliteFile = resolveTestSqlitePath(dbPath);
  const sqlite = new BetterSqlite3(sqliteFile);
  try {
    const nowIso = new Date().toISOString();
    const upsert = sqlite.prepare(`
      INSERT INTO store_collections (collection_name, payload, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(collection_name) DO UPDATE SET
        payload = excluded.payload,
        updated_at = excluded.updated_at
    `);
    const tx = sqlite.transaction((entries: Array<[string, any]>) => {
      for (const [name, value] of entries) {
        upsert.run(name, JSON.stringify(value), nowIso);
      }
    });
    tx(Object.entries(data));
  } finally {
    sqlite.close();
  }
}
