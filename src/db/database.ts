import * as SQLite from 'expo-sqlite';
import { CURRENT_DB_VERSION, MIGRATIONS } from './migrations';
import { rdaTargets } from '../lib/rda';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let dbInstance: SQLite.SQLiteDatabase | null = null;

async function openAndMigrate(): Promise<SQLite.SQLiteDatabase> {
  // enableChangeListener powers automatic backups and live screen refreshes.
  const db = await SQLite.openDatabaseAsync('fitness.db', { enableChangeListener: true });
  await db.execAsync('PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const oldVersion = row?.user_version ?? 0;
  let version = oldVersion;
  for (const migration of MIGRATIONS) {
    if (migration.version > version) {
      await db.execAsync(migration.sql);
      await db.execAsync(`PRAGMA user_version = ${migration.version};`);
      version = migration.version;
    }
  }
  if (version < CURRENT_DB_VERSION) {
    await db.execAsync(`PRAGMA user_version = ${CURRENT_DB_VERSION};`);
  }
  // Fresh installs and v1 upgrades get RDA default targets for macros and micros.
  if (oldVersion < 2) {
    const rda = rdaTargets();
    const existing = await db.getFirstAsync<{ micros_json: string }>(
      'SELECT micros_json FROM targets WHERE id = 1',
    );
    if (!existing) {
      await db.runAsync(
        'INSERT INTO targets (id, kcal, protein, carbs, fat, micros_json) VALUES (1, ?, ?, ?, ?, ?)',
        rda.kcal,
        rda.protein,
        rda.carbs,
        rda.fat,
        JSON.stringify(rda.micros),
      );
    } else {
      let currentMicros: Record<string, number> = {};
      try {
        currentMicros = JSON.parse(existing.micros_json ?? '{}') ?? {};
      } catch {
        currentMicros = {};
      }
      if (Object.keys(currentMicros).length === 0) {
        await db.runAsync(
          'UPDATE targets SET micros_json = ? WHERE id = 1',
          JSON.stringify(rda.micros),
        );
      }
    }
  }
  dbInstance = db;
  return db;
}

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) dbPromise = openAndMigrate();
  return dbPromise;
}

/** Already-open database for tiny reads that must render in the same frame. */
export function getDbSync(): SQLite.SQLiteDatabase {
  if (!dbInstance) throw new Error('Database is not ready yet');
  return dbInstance;
}

export async function initDb(): Promise<void> {
  await getDb();
}

export type Database = SQLite.SQLiteDatabase;
