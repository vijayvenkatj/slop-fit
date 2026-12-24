import { getDb } from './database';
import {
  replaceStrengthData,
  type ReplaceStrengthOptions,
  type ReplaceStrengthResult,
  type StrengthDatabase,
  type StrengthSqlValue,
  type StrengthTransaction,
} from '@/lib/strength/store';
import type { WorkoutSet } from '@/lib/strength/types';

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

/** X2/X3: replace workout sets and lift sessions atomically; lift_prefs stays. */
export async function replaceWorkoutData(
  sets: readonly WorkoutSet[],
  options: ReplaceStrengthOptions = {},
): Promise<ReplaceStrengthResult> {
  const db = await getDb();
  return replaceStrengthData(adapterForDb(db), sets, options);
}
