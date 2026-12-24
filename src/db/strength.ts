import { getDb } from './database';
import {
  replaceStrengthData,
  type ReplaceStrengthOptions,
  type ReplaceStrengthResult,
  type StrengthDatabase,
  type StrengthSqlValue,
  type StrengthTransaction,
} from '@/lib/strength/store';
import type {
  LiftKind,
  LiftPreferences,
  LiftSession,
  WorkoutSet,
} from '@/lib/strength/types';

function adapterForDb(db: Awaited<ReturnType<typeof getDb>>): StrengthDatabase {
  return {
    getFirstAsync: <T,>(source: string, ...params: StrengthSqlValue[]) =>
      db.getFirstAsync<T>(source, ...params),
    withExclusiveTransactionAsync: (task) =>
      db.withExclusiveTransactionAsync(async (txn) => {
        const transaction: StrengthTransaction = {
          runAsync: (source, ...params) => txn.runAsync(source, ...params),
          execAsync: (source) => txn.execAsync(source),
        };
        await task(transaction);
      }),
  };
}

/** Distinct start_time keys of saved workouts (including exercises left out of totals). */
export async function listSavedWorkoutKeys(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ workout: string }>(
    'SELECT DISTINCT workout FROM workout_sets ORDER BY workout ASC',
  );
  return rows.map((row) => row.workout);
}

interface StrengthMetadataRow {
  workouts: number | null;
  latest: string | null;
}

interface LiftSessionRow {
  exercise: string;
  workout: string;
  date: string;
  kind: string;
  score: number | null;
  weight_kg: number | null;
  reps: number | null;
  seconds: number | null;
  sets: number;
  hard_sets: number;
  body_kg: number | null;
}

interface LiftPrefRow {
  exercise: string;
  pin_order: number | null;
  muscle: string | null;
}

export interface StrengthScreenData {
  workoutCount: number;
  anchor: string | null;
  sessions: LiftSession[];
  prefs: LiftPreferences[];
}

/** X3/X7: Strength screen reads only lift_sessions, lift_prefs and workout metadata. */
export async function loadStrengthScreenData(): Promise<StrengthScreenData> {
  const db = await getDb();
  const [meta, sessionRows, prefRows] = await Promise.all([
    db.getFirstAsync<StrengthMetadataRow>(
      'SELECT COUNT(DISTINCT workout) AS workouts, MAX(workout) AS latest FROM workout_sets',
    ),
    db.getAllAsync<LiftSessionRow>(
      `SELECT exercise, workout, date, kind, score, weight_kg, reps, seconds,
              sets, hard_sets, body_kg
         FROM lift_sessions`,
    ),
    db.getAllAsync<LiftPrefRow>(
      'SELECT exercise, pin_order, muscle FROM lift_prefs ORDER BY exercise ASC',
    ),
  ]);
  const workoutCount = meta?.workouts ?? 0;
  const latest = meta?.latest ?? null;
  return {
    workoutCount,
    anchor: latest ? latest.slice(0, 10) : null,
    sessions: sessionRows.map((row) => ({
      exercise: row.exercise,
      workout: row.workout,
      date: row.date,
      kind: row.kind as LiftKind,
      score: row.score,
      weightKg: row.weight_kg,
      reps: row.reps,
      seconds: row.seconds,
      sets: row.sets,
      hardSets: row.hard_sets,
      bodyKg: row.body_kg,
    })),
    prefs: prefRows.map((row) => ({
      exercise: row.exercise,
      pinOrder: row.pin_order,
      muscle: row.muscle,
    })),
  };
}

/** X2/X3: replace workout sets and lift sessions atomically; lift_prefs stays. */
export async function replaceWorkoutData(
  sets: readonly WorkoutSet[],
  options: ReplaceStrengthOptions = {},
): Promise<ReplaceStrengthResult> {
  const db = await getDb();
  return replaceStrengthData(adapterForDb(db), sets, options);
}
