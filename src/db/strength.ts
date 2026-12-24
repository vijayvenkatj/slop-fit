import { getDb, getDbSync } from './database';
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
  LiftPreferences,
  LiftSession,
  WorkoutSet,
} from '@/lib/strength/types';
import {
  parseJson,
  parsePrefRows,
  parseSessionRows,
  parseSetRows,
  parseSummarySessionRows,
  PREF_JSON,
  SESSION_JSON,
  SESSION_SUMMARY_JSON,
  SET_JSON,
} from '@/lib/strength/rows';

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

interface LiftPrefRow {
  exercise: string;
  pin_order: number | null;
  muscle: string | null;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const SESSION_COLUMNS = `SELECT exercise, workout, date, kind, score,
       weight_kg AS weightKg, reps, seconds,
       sets, hard_sets AS hardSets, body_kg AS bodyKg
  FROM lift_sessions`;
const LIFT_SESSIONS_SQL = `${SESSION_COLUMNS}
 WHERE exercise = ?
 ORDER BY date ASC, workout ASC`;
const LIFT_SETS_SQL = `SELECT workout, workout_title AS workoutTitle, ended, exercise,
       substr(workout, 1, 10) AS date,
       set_index AS setIndex, set_type AS setType,
       weight_kg AS weightKg, reps, seconds,
       distance_km AS distanceKm, rpe, note
  FROM workout_sets
 WHERE exercise = ? AND set_type != 'warmup'
 ORDER BY workout DESC, COALESCE(set_index, 0) ASC, id ASC`;
const LIFT_PREF_SQL = 'SELECT exercise, pin_order, muscle FROM lift_prefs WHERE exercise = ?';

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

function mapStrengthScreenData(
  meta: StrengthMetadataRow | null,
  sessions: LiftSession[],
  prefRows: readonly LiftPrefRow[],
): StrengthScreenData {
  const workoutCount = meta?.workouts ?? 0;
  const latest = meta?.latest ?? null;
  const first = meta?.first ?? null;
  return {
    workoutCount,
    anchor: latest ? latest.slice(0, 10) : null,
    firstWorkout: first ? first.slice(0, 10) : null,
    sessions,
    prefs: prefRows.map(mapLiftPref),
  };
}

/** X3/X7: Strength screen reads only lift_sessions, lift_prefs and workout metadata. */
export async function loadStrengthScreenData(): Promise<StrengthScreenData> {
  const db = await getDb();
  const [meta, sessionRows, prefRows] = await Promise.all([
    db.getFirstAsync<StrengthMetadataRow>(
      'SELECT COUNT(DISTINCT workout) AS workouts, MAX(workout) AS latest, MIN(workout) AS first FROM workout_sets',
    ),
    db.getAllAsync<LiftSession>(SESSION_COLUMNS),
    db.getAllAsync<LiftPrefRow>(
      'SELECT exercise, pin_order, muscle FROM lift_prefs ORDER BY exercise ASC',
    ),
  ]);
  return mapStrengthScreenData(meta, sessionRows, prefRows);
}

/** Cheap check for the Import CSV header, without reading the saved results. */
export function hasSavedStrengthWorkoutsSync(): boolean {
  const row = getDbSync().getFirstSync<{ found: number }>(
    'SELECT EXISTS(SELECT 1 FROM workout_sets) AS found',
  );
  return (row?.found ?? 0) === 1;
}

/** X13: same reads synchronously so an opened Strength side renders from one JS frame. */
export function loadStrengthScreenDataSync(): StrengthScreenData {
  const db = getDbSync();
  const row = db.getFirstSync<{
    workouts: number | null;
    latest: string | null;
    first: string | null;
    sessions: string | null;
    prefs: string | null;
  }>(`WITH meta AS (
    SELECT COUNT(DISTINCT workout) AS workouts, MAX(workout) AS latest, MIN(workout) AS first
    FROM workout_sets
  )
  SELECT meta.workouts, meta.latest, meta.first,
    (SELECT json_group_array(${SESSION_SUMMARY_JSON}) FROM lift_sessions) AS sessions,
    (SELECT json_group_array(${PREF_JSON}) FROM lift_prefs) AS prefs
  FROM meta`);
  const workoutCount = row?.workouts ?? 0;
  const latest = row?.latest ?? null;
  const first = row?.first ?? null;
  return {
    workoutCount,
    anchor: latest ? latest.slice(0, 10) : null,
    firstWorkout: first ? first.slice(0, 10) : null,
    sessions: parseSummarySessionRows(parseJson(row?.sessions)),
    prefs: parsePrefRows(parseJson(row?.prefs)),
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

function mapLiftPref(row: LiftPrefRow): LiftPreferences {
  return {
    exercise: row.exercise,
    pinOrder: row.pin_order,
    muscle: row.muscle,
  };
}

export interface LiftDetailData {
  exercise: string;
  anchor: string | null;
  firstWorkout: string | null;
  sessions: LiftSession[];
  sets: WorkoutSet[];
  pref: LiftPreferences | null;
}

function mapLiftDetailData(
  exercise: string,
  meta: { latest: string | null; first: string | null } | null,
  sessions: LiftSession[],
  sets: WorkoutSet[],
  prefRows: readonly LiftPrefRow[],
): LiftDetailData {
  const latest = meta?.latest ?? null;
  const first = meta?.first ?? null;
  return {
    exercise,
    anchor: latest ? latest.slice(0, 10) : null,
    firstWorkout: first ? first.slice(0, 10) : null,
    sessions,
    sets,
    pref: prefRows.length > 0 ? mapLiftPref(prefRows[0]) : null,
  };
}

/** X8: indexed exercise-only reads for one lift plus the file's latest date. */
export async function loadLiftDetailData(exercise: string): Promise<LiftDetailData> {
  const db = await getDb();
  const [meta, sessionRows, setRows, prefRows] = await Promise.all([
    db.getFirstAsync<{ latest: string | null; first: string | null }>(
      'SELECT MAX(workout) AS latest, MIN(workout) AS first FROM workout_sets',
    ),
    db.getAllAsync<LiftSession>(LIFT_SESSIONS_SQL, exercise),
    db.getAllAsync<WorkoutSet>(LIFT_SETS_SQL, exercise),
    db.getAllAsync<LiftPrefRow>(LIFT_PREF_SQL, exercise),
  ]);
  return mapLiftDetailData(exercise, meta, sessionRows, setRows, prefRows);
}

/** X13: synchronous indexed reads so an opened lift renders from one JS frame. */
export function loadLiftDetailDataSync(exercise: string): LiftDetailData {
  const db = getDbSync();
  const row = db.getFirstSync<{
    latest: string | null;
    first: string | null;
    sessions: string | null;
    sets: string | null;
    pref: string | null;
  }>(
    `WITH meta AS (
      SELECT MAX(workout) AS latest, MIN(workout) AS first FROM workout_sets
    )
    SELECT meta.latest, meta.first,
      (SELECT json_group_array(${SESSION_JSON}) FROM lift_sessions WHERE exercise = ?) AS sessions,
      (SELECT json_group_array(${SET_JSON}) FROM workout_sets WHERE exercise = ? AND set_type != 'warmup') AS sets,
      (SELECT json_group_array(${PREF_JSON}) FROM lift_prefs WHERE exercise = ?) AS pref
    FROM meta`,
    exercise,
    exercise,
    exercise,
  );
  const sessions = parseSessionRows(parseJson(row?.sessions)).sort(
    (a, b) => compareText(a.date, b.date) || compareText(a.workout, b.workout),
  );
  const sets = parseSetRows(parseJson(row?.sets));
  const prefs = parsePrefRows(parseJson(row?.pref));
  const latest = row?.latest ?? null;
  const first = row?.first ?? null;
  return {
    exercise,
    anchor: latest ? latest.slice(0, 10) : null,
    firstWorkout: first ? first.slice(0, 10) : null,
    sessions,
    sets,
    pref: prefs.length > 0 ? prefs[0] : null,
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
