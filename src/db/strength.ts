import { getDb } from './database';
import {
  replaceStrengthData,
  type ReplaceStrengthOptions,
  type ReplaceStrengthResult,
  type StrengthDatabase,
  type StrengthSqlValue,
  type StrengthTransaction,
} from '@/lib/strength/store';
import { createSerialQueue, planTogglePin } from '@/lib/strength/prefs';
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
  first: string | null;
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
  firstWorkout: string | null;
  sessions: LiftSession[];
  prefs: LiftPreferences[];
}

/** X14: all preference rows for JSON backups (deliberate unpins and overrides included). */
export async function listLiftPrefs(): Promise<LiftPreferences[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<LiftPrefRow>(
    'SELECT exercise, pin_order, muscle FROM lift_prefs ORDER BY pin_order IS NULL, pin_order ASC, exercise ASC',
  );
  return rows.map(mapLiftPref);
}

/** X3/X7: Strength screen reads only lift_sessions, lift_prefs and workout metadata. */
export async function loadStrengthScreenData(): Promise<StrengthScreenData> {
  const db = await getDb();
  const [meta, sessionRows, prefRows] = await Promise.all([
    db.getFirstAsync<StrengthMetadataRow>(
      'SELECT COUNT(DISTINCT workout) AS workouts, MAX(workout) AS latest, MIN(workout) AS first FROM workout_sets',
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
  const first = meta?.first ?? null;
  return {
    workoutCount,
    anchor: latest ? latest.slice(0, 10) : null,
    firstWorkout: first ? first.slice(0, 10) : null,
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

function mapLiftSession(row: LiftSessionRow): LiftSession {
  return {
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
  };
}

function mapLiftPref(row: LiftPrefRow): LiftPreferences {
  return {
    exercise: row.exercise,
    pinOrder: row.pin_order,
    muscle: row.muscle,
  };
}

interface WorkoutSetRow {
  workout: string;
  workout_title: string;
  ended: string | null;
  exercise: string;
  set_index: number | null;
  set_type: string;
  weight_kg: number | null;
  reps: number | null;
  seconds: number | null;
  distance_km: number | null;
  rpe: number | null;
  note: string;
}

export interface LiftDetailData {
  exercise: string;
  anchor: string | null;
  firstWorkout: string | null;
  sessions: LiftSession[];
  sets: WorkoutSet[];
  pref: LiftPreferences | null;
}

/** X8: indexed exercise-only reads for one lift plus the file's latest date. */
export async function loadLiftDetailData(exercise: string): Promise<LiftDetailData> {
  const db = await getDb();
  const [meta, sessionRows, setRows, prefRows] = await Promise.all([
    db.getFirstAsync<{ latest: string | null; first: string | null }>(
      'SELECT MAX(workout) AS latest, MIN(workout) AS first FROM workout_sets',
    ),
    db.getAllAsync<LiftSessionRow>(
      `SELECT exercise, workout, date, kind, score, weight_kg, reps, seconds,
              sets, hard_sets, body_kg
         FROM lift_sessions
        WHERE exercise = ?
        ORDER BY date ASC, workout ASC`,
      exercise,
    ),
    db.getAllAsync<WorkoutSetRow>(
      `SELECT workout, workout_title, ended, exercise, set_index, set_type,
              weight_kg, reps, seconds, distance_km, rpe, note
         FROM workout_sets
        WHERE exercise = ?
        ORDER BY workout DESC, COALESCE(set_index, 0) ASC, id ASC`,
      exercise,
    ),
    db.getAllAsync<LiftPrefRow>(
      'SELECT exercise, pin_order, muscle FROM lift_prefs WHERE exercise = ?',
      exercise,
    ),
  ]);
  const latest = meta?.latest ?? null;
  const first = meta?.first ?? null;
  return {
    exercise,
    anchor: latest ? latest.slice(0, 10) : null,
    firstWorkout: first ? first.slice(0, 10) : null,
    sessions: sessionRows.map(mapLiftSession),
    sets: setRows.map((row) => ({
      workout: row.workout,
      workoutTitle: row.workout_title,
      ended: row.ended,
      date: row.workout.slice(0, 10),
      exercise: row.exercise,
      setIndex: row.set_index,
      setType: row.set_type as WorkoutSet['setType'],
      weightKg: row.weight_kg,
      reps: row.reps,
      seconds: row.seconds,
      distanceKm: row.distance_km,
      rpe: row.rpe,
      note: row.note,
    })),
    pref: prefRows.length > 0 ? mapLiftPref(prefRows[0]) : null,
  };
}

export interface LiftPinResult {
  pinned: boolean;
  blocked: boolean;
}

async function toggleLiftPinNow(exercise: string): Promise<LiftPinResult> {
  const db = await getDb();
  const rows = await db.getAllAsync<LiftPrefRow>(
    'SELECT exercise, pin_order, muscle FROM lift_prefs ORDER BY exercise ASC',
  );
  const plan = planTogglePin(rows.map(mapLiftPref), exercise);
  if (plan.blocked) return { pinned: false, blocked: true };
  const updated = plan.prefs.find((pref) => pref.exercise === exercise);
  await db.runAsync(
    `INSERT INTO lift_prefs (exercise, pin_order, muscle) VALUES (?, ?, ?)
       ON CONFLICT(exercise) DO UPDATE SET pin_order = excluded.pin_order`,
    exercise,
    updated?.pinOrder ?? null,
    updated?.muscle ?? null,
  );
  return { pinned: plan.pinned, blocked: false };
}

const enqueuePinToggle = createSerialQueue();

/** X8/X9: persist pin toggle; max 6 main lifts, other preference preserved. */
export function toggleLiftPin(exercise: string): Promise<LiftPinResult> {
  return enqueuePinToggle(() => toggleLiftPinNow(exercise));
}

/** X8: persist a main muscle override without changing pin_order. */
export async function setLiftMuscle(
  exercise: string,
  muscle: string | null,
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO lift_prefs (exercise, pin_order, muscle) VALUES (?, NULL, ?)
       ON CONFLICT(exercise) DO UPDATE SET muscle = excluded.muscle`,
    exercise,
    muscle,
  );
}
