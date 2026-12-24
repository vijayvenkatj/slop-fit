import type { LiftPreferences, LiftSession, WorkoutSet } from './types';

export const SESSION_JSON = `json_array(exercise, workout, date, kind, score,
       weight_kg, reps, seconds, sets, hard_sets, body_kg)`;
/** Overview and All lifts never show the stored body weight; read one column fewer. */
export const SESSION_SUMMARY_JSON = `json_array(exercise, workout, date, kind, score,
       weight_kg, reps, seconds, sets, hard_sets)`;
export const PREF_JSON = 'json_array(exercise, pin_order, muscle)';
export const SET_JSON = `json_array(workout, workout_title, ended, exercise, set_index,
       set_type, weight_kg, reps, seconds, distance_km, rpe, note, id)`;

export function parseJson(json: string | null | undefined): unknown[][] {
  if (!json) return [];
  const parsed = JSON.parse(json);
  return Array.isArray(parsed) ? (parsed as unknown[][]) : [];
}

export function mapSessionRow(row: unknown[]): LiftSession {
  return {
    exercise: row[0] as string,
    workout: row[1] as string,
    date: row[2] as string,
    kind: row[3] as LiftSession['kind'],
    score: row[4] as number | null,
    weightKg: row[5] as number | null,
    reps: row[6] as number | null,
    seconds: row[7] as number | null,
    sets: row[8] as number,
    hardSets: row[9] as number,
    bodyKg: row[10] as number | null,
  };
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function parseSessionRows(rows: readonly unknown[][]): LiftSession[] {
  const out: LiftSession[] = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) out[i] = mapSessionRow(rows[i]);
  return out;
}

export function parseSummarySessionRows(rows: readonly unknown[][]): LiftSession[] {
  const out: LiftSession[] = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    out[i] = {
      exercise: row[0] as string,
      workout: row[1] as string,
      date: row[2] as string,
      kind: row[3] as LiftSession['kind'],
      score: row[4] as number | null,
      weightKg: row[5] as number | null,
      reps: row[6] as number | null,
      seconds: row[7] as number | null,
      sets: row[8] as number,
      hardSets: row[9] as number,
      bodyKg: null,
    };
  }
  return out;
}

export function parsePrefRows(rows: readonly unknown[][]): LiftPreferences[] {
  const out: LiftPreferences[] = new Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    out[i] = {
      exercise: row[0] as string,
      pinOrder: row[1] as number | null,
      muscle: row[2] as string | null,
    };
  }
  out.sort((a, b) => compareText(a.exercise, b.exercise));
  return out;
}

/** Sorted like LIFT_SETS_SQL: newest workout, set index then insertion order. */
export function parseSetRows(rows: readonly unknown[][]): WorkoutSet[] {
  const sorted = rows.slice().sort((a, b) => {
    const workoutOrder = compareText(b[0] as string, a[0] as string);
    if (workoutOrder !== 0) return workoutOrder;
    const indexOrder = ((a[4] as number | null) ?? 0) - ((b[4] as number | null) ?? 0);
    if (indexOrder !== 0) return indexOrder;
    return (a[12] as number) - (b[12] as number);
  });
  const out: WorkoutSet[] = new Array(sorted.length);
  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i];
    const workout = row[0] as string;
    out[i] = {
      workout,
      workoutTitle: row[1] as string,
      ended: row[2] as string | null,
      date: workout.slice(0, 10),
      exercise: row[3] as string,
      setIndex: row[4] as number | null,
      setType: row[5] as WorkoutSet['setType'],
      weightKg: row[6] as number | null,
      reps: row[7] as number | null,
      seconds: row[8] as number | null,
      distanceKm: row[9] as number | null,
      rpe: row[10] as number | null,
      note: row[11] as string,
    };
  }
  return out;
}
