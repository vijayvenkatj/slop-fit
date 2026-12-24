export type StrengthSetType = 'normal' | 'failure' | 'warmup' | 'dropset';

export type LiftKind = 'added' | 'weight' | 'reps' | 'time';

/** One parsed CSV row, stored as a workout_sets row. */
export interface WorkoutSet {
  /** start_time as YYYY-MM-DDTHH:MM (local time). */
  workout: string;
  workoutTitle: string;
  /** end_time as YYYY-MM-DDTHH:MM, or null when absent/invalid. */
  ended: string | null;
  /** start_time date as YYYY-MM-DD. */
  date: string;
  exercise: string;
  setIndex: number | null;
  setType: StrengthSetType;
  weightKg: number | null;
  reps: number | null;
  seconds: number | null;
  distanceKm: number | null;
  rpe: number | null;
  note: string;
}

export interface SkippedStrengthRow {
  row: number;
  exercise: string;
  why: string;
}

export interface ParseStrengthCSVResult {
  error?: string;
  missingColumns: string[];
  sets: WorkoutSet[];
  skipped: SkippedStrengthRow[];
}

/** Best set per lift per workout, matching the lift_sessions table. */
export interface LiftSession {
  exercise: string;
  workout: string;
  date: string;
  kind: LiftKind;
  score: number | null;
  weightKg: number | null;
  reps: number | null;
  seconds: number | null;
  sets: number;
  hardSets: number;
  bodyKg: number | null;
}

export interface StrengthSummary {
  kinds: Record<string, LiftKind>;
  sessions: LiftSession[];
}
