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

/** v4 comparison group of one lift against a year ago. */
export type StrengthGroup = 'up' | 'level' | 'down' | 'new' | 'stopped';

/** Direction used by the Strength and weight sentence. */
export type WeightDirection = 'lighter' | 'same' | 'heavier';
export type StrengthDirection = 'stronger' | 'level' | 'weaker';
export type LiftChangeDirection = 'up' | 'level' | 'down';

export type StrengthRange = '3M' | '1Y' | 'All';

/** How a lift's current best is compared: a year ago, the first 90 days, or not yet. */
export type StrengthComparisonMode = 'year' | 'start' | 'waiting';

/** Row in lift_prefs (null pin_order = not a main lift; null muscle = use v4-muscles). */
export interface LiftPreferences {
  exercise: string;
  pinOrder: number | null;
  muscle: string | null;
}

/** One point of a strength line (daily best of 90 days, or the median index). */
export interface StrengthLinePoint {
  date: string;
  value: number | null;
}
