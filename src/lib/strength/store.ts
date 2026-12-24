import { DEFAULT_BODY_KG, summarizeStrength } from './score';
import type { LiftSession, WorkoutSet } from './types';

export type StrengthSqlValue = string | number | null;

/** Deleting all data clears all three v4 tables, including preferences. */
export const CLEAR_STRENGTH_TABLES_SQL =
  'DELETE FROM workout_sets; DELETE FROM lift_sessions; DELETE FROM lift_prefs;';

export interface StrengthTransaction {
  runAsync(source: string, ...params: StrengthSqlValue[]): Promise<unknown>;
  execAsync(source: string): Promise<void>;
}

export interface StrengthDatabase {
  getFirstAsync<T>(source: string, ...params: StrengthSqlValue[]): Promise<T | null>;
  withExclusiveTransactionAsync(task: (txn: StrengthTransaction) => Promise<void>): Promise<void>;
}

export class ImportCancelledError extends Error {
  constructor() {
    super('Import cancelled');
    this.name = 'ImportCancelledError';
  }
}

export class EmptyStrengthImportError extends Error {
  constructor() {
    super('No usable workouts to import');
    this.name = 'EmptyStrengthImportError';
  }
}

export interface ReplaceStrengthProgress {
  setsWritten: number;
  totalSets: number;
  sessionsWritten: number;
  totalSessions: number;
}

export interface ReplaceStrengthOptions {
  onProgress?: (progress: ReplaceStrengthProgress) => void;
  isCancelled?: () => boolean;
}

export interface ReplaceStrengthResult {
  bodyKg: number;
  setsStored: number;
  sessionsStored: number;
}

const SET_BATCH = 70;
const SESSION_BATCH = 80;

const INSERT_SET_PREFIX =
  'INSERT INTO workout_sets (workout, workout_title, ended, exercise, set_index, set_type, weight_kg, reps, seconds, distance_km, rpe, note) VALUES ';
const INSERT_SESSION_PREFIX =
  'INSERT INTO lift_sessions (exercise, workout, date, kind, score, weight_kg, reps, seconds, sets, hard_sets, body_kg) VALUES ';

function valueGroups(rows: number, columns: number): string {
  return Array.from({ length: rows }, () => `(${Array.from({ length: columns }, () => '?').join(',')})`).join(',');
}

function setParams(set: WorkoutSet): StrengthSqlValue[] {
  return [
    set.workout,
    set.workoutTitle,
    set.ended,
    set.exercise,
    set.setIndex,
    set.setType,
    set.weightKg,
    set.reps,
    set.seconds,
    set.distanceKm,
    set.rpe,
    set.note,
  ];
}

function sessionParams(session: LiftSession): StrengthSqlValue[] {
  return [
    session.exercise,
    session.workout,
    session.date,
    session.kind,
    session.score,
    session.weightKg,
    session.reps,
    session.seconds,
    session.sets,
    session.hardSets,
    session.bodyKg,
  ];
}

function throwIfCancelled(isCancelled?: () => boolean): void {
  if (isCancelled?.()) throw new ImportCancelledError();
}

/**
 * X2/X3: atomically replace workout_sets and lift_sessions in one exclusive
 * transaction. lift_prefs is never touched. The body weight for added lifts is
 * the latest saved weigh-in, or 75 kg when none exists.
 */
export async function replaceStrengthData(
  db: StrengthDatabase,
  sets: readonly WorkoutSet[],
  options: ReplaceStrengthOptions = {},
): Promise<ReplaceStrengthResult> {
  if (sets.length === 0) throw new EmptyStrengthImportError();
  const weight = await db.getFirstAsync<{ kg: number }>('SELECT kg FROM weights ORDER BY date DESC LIMIT 1');
  const storedKg = weight && typeof weight.kg === 'number' && Number.isFinite(weight.kg) ? weight.kg : null;
  const bodyKg = storedKg ?? DEFAULT_BODY_KG;
  const { sessions } = summarizeStrength([...sets], bodyKg);

  const totalSets = sets.length;
  const totalSessions = sessions.length;
  let setsWritten = 0;
  let sessionsWritten = 0;
  const report = () => {
    options.onProgress?.({ setsWritten, totalSets, sessionsWritten, totalSessions });
  };

  await db.withExclusiveTransactionAsync(async (txn) => {
    throwIfCancelled(options.isCancelled);
    await txn.execAsync('DELETE FROM workout_sets; DELETE FROM lift_sessions;');

    for (let i = 0; i < sets.length; i += SET_BATCH) {
      throwIfCancelled(options.isCancelled);
      const batch = sets.slice(i, i + SET_BATCH);
      const params: StrengthSqlValue[] = [];
      for (const set of batch) params.push(...setParams(set));
      await txn.runAsync(`${INSERT_SET_PREFIX}${valueGroups(batch.length, 12)}`, ...params);
      setsWritten += batch.length;
      report();
    }

    for (let i = 0; i < sessions.length; i += SESSION_BATCH) {
      throwIfCancelled(options.isCancelled);
      const batch = sessions.slice(i, i + SESSION_BATCH);
      const params: StrengthSqlValue[] = [];
      for (const session of batch) params.push(...sessionParams(session));
      await txn.runAsync(`${INSERT_SESSION_PREFIX}${valueGroups(batch.length, 11)}`, ...params);
      sessionsWritten += batch.length;
      report();
    }

    throwIfCancelled(options.isCancelled);
  });

  return { bodyKg, setsStored: totalSets, sessionsStored: totalSessions };
}
