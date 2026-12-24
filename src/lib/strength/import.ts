import type { SkippedStrengthRow, WorkoutSet } from './types';

export interface SavedWorkoutSummary {
  workoutCount: number;
  latestDate: string | null;
}

export interface IncomingWorkoutSummary extends SavedWorkoutSummary {
  firstDate: string | null;
}

export interface NewWorkoutRow {
  workout: string;
  date: string;
  title: string;
  sets: number;
}

export interface StrengthImportPreview {
  workoutCount: number;
  newWorkoutCount: number;
  newWorkouts: NewWorkoutRow[];
  setCount: number;
  exerciseCount: number;
  firstDate: string | null;
  lastDate: string | null;
  skippedCount: number;
  skipped: SkippedStrengthRow[];
}

export interface StrengthImportAnalysis {
  preview: StrengthImportPreview;
  saved: SavedWorkoutSummary;
  incoming: IncomingWorkoutSummary;
  removedCount: number;
  isFewer: boolean;
}

function compareWorkoutDesc(a: string, b: string): number {
  if (a === b) return 0;
  return a > b ? -1 : 1;
}

function summarizeWorkoutKeys(keys: readonly string[]): SavedWorkoutSummary {
  const unique = new Set<string>();
  let latestDate: string | null = null;
  for (const key of keys) {
    if (!key) continue;
    unique.add(key);
    const date = key.slice(0, 10);
    if (latestDate === null || date > latestDate) latestDate = date;
  }
  return { workoutCount: unique.size, latestDate };
}

interface IncomingAcc {
  workout: string;
  date: string;
  title: string;
  sets: number;
}

export function summarizeIncomingWorkouts(sets: readonly WorkoutSet[]): IncomingWorkoutSummary {
  const workouts = new Set<string>();
  let firstDate: string | null = null;
  let lastDate: string | null = null;
  for (const set of sets) {
    workouts.add(set.workout);
    const date = set.date;
    if (!date) continue;
    if (firstDate === null || date < firstDate) firstDate = date;
    if (lastDate === null || date > lastDate) lastDate = date;
  }
  return {
    workoutCount: workouts.size,
    latestDate: lastDate,
    firstDate,
  };
}

/**
 * Pure import preview and fewer-workout comparison (X1/X2). A workout is new
 * only when its exact stored `start_time` key is not saved yet.
 */
export function analyzeStrengthImport(
  sets: readonly WorkoutSet[],
  skipped: readonly SkippedStrengthRow[],
  savedWorkoutKeys: readonly string[],
): StrengthImportAnalysis {
  const savedSet = new Set(savedWorkoutKeys.filter(Boolean));
  const saved = summarizeWorkoutKeys(savedWorkoutKeys);
  const incoming = summarizeIncomingWorkouts(sets);

  const workouts = new Map<string, IncomingAcc>();
  const exercises = new Set<string>();
  let firstDate: string | null = null;
  let lastDate: string | null = null;

  for (const set of sets) {
    exercises.add(set.exercise);
    const date = set.workout.slice(0, 10);
    if (firstDate === null || date < firstDate) firstDate = date;
    if (lastDate === null || date > lastDate) lastDate = date;

    let acc = workouts.get(set.workout);
    if (!acc) {
      acc = {
        workout: set.workout,
        date,
        title: set.workoutTitle,
        sets: 0,
      };
      workouts.set(set.workout, acc);
    } else if (!acc.title && set.workoutTitle) {
      acc.title = set.workoutTitle;
    }
    acc.sets += 1;
  }

  const newWorkouts = [...workouts.values()]
    .filter((w) => !savedSet.has(w.workout))
    .sort((a, b) => compareWorkoutDesc(a.workout, b.workout));
  const newWorkoutCount = newWorkouts.length;
  const preview: StrengthImportPreview = {
    workoutCount: workouts.size,
    newWorkoutCount,
    newWorkouts: newWorkouts.slice(0, 4).map((w) => ({
      workout: w.workout,
      date: w.date,
      title: w.title || 'Workout',
      sets: w.sets,
    })),
    setCount: sets.length,
    exerciseCount: exercises.size,
    firstDate,
    lastDate,
    skippedCount: skipped.length,
    skipped: skipped.slice(),
  };

  let removedCount = 0;
  for (const key of savedSet) {
    if (!workouts.has(key)) removedCount += 1;
  }

  return {
    preview,
    saved,
    incoming: {
      workoutCount: workouts.size,
      latestDate: lastDate,
      firstDate,
    },
    removedCount,
    isFewer: saved.workoutCount > 0 && workouts.size < saved.workoutCount,
  };
}

export function formatCount(value: number): string {
  const rounded = Math.max(0, Math.round(value));
  return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const READING_COUNT_SHARE = 0.1;
const SAVING_SETS_SHARE = 0.9;

function clampFraction(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

/** Monotonic progress across counting bytes (0-10%) and parsing rows (10-100%). */
export function readingProgressFraction(stage: 'counting' | 'parsing', fraction: number): number {
  const clamped = clampFraction(fraction);
  return stage === 'counting'
    ? clamped * READING_COUNT_SHARE
    : READING_COUNT_SHARE + clamped * (1 - READING_COUNT_SHARE);
}

export interface SavingProgressInput {
  setsWritten: number;
  totalSets: number;
  sessionsWritten: number;
  totalSessions: number;
}

/** Monotonic progress across set inserts (0-90%) and session inserts (90-100%). */
export function savingProgress(input: SavingProgressInput): { label: string; fraction: number } {
  const totalSets = Math.max(0, input.totalSets);
  const totalSessions = Math.max(0, input.totalSessions);
  const setsWritten = Math.max(0, Math.min(totalSets, input.setsWritten));
  const sessionsWritten = Math.max(0, Math.min(totalSessions, input.sessionsWritten));

  if (totalSets > 0 && totalSessions > 0) {
    const fraction =
      setsWritten < totalSets
        ? SAVING_SETS_SHARE * (setsWritten / totalSets)
        : SAVING_SETS_SHARE + (1 - SAVING_SETS_SHARE) * (sessionsWritten / totalSessions);
    return {
      label: `Saving ${formatCount(setsWritten)} of ${formatCount(totalSets)} sets`,
      fraction,
    };
  }
  if (totalSets > 0) {
    return {
      label: `Saving ${formatCount(setsWritten)} of ${formatCount(totalSets)} sets`,
      fraction: setsWritten / totalSets,
    };
  }
  if (totalSessions > 0) {
    return { label: 'Saving…', fraction: sessionsWritten / totalSessions };
  }
  return { label: 'Saving…', fraction: 1 };
}

/** Board file sizes are decimal KB (944 KB for 943,782 bytes). */
export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
