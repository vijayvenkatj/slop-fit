import type {
  LiftKind,
  LiftSession,
  StrengthSummary,
  WorkoutSet,
} from './types';

export const DEFAULT_BODY_KG = 75;
export const MAX_SCORED_REPS = 12;
export const NOT_COUNTED_EXERCISES = ['Warm Up', 'Stretching'] as const;

const NOT_COUNTED = new Set<string>(NOT_COUNTED_EXERCISES);

export function isNotCountedExercise(exercise: string): boolean {
  return NOT_COUNTED.has(exercise);
}

/** Working sets are all stored sets except warmups and the Not counted exercises. */
export function isWorkingSet(set: WorkoutSet): boolean {
  return set.setType !== 'warmup' && !NOT_COUNTED.has(set.exercise);
}

/** Hard sets are working sets done to failure or at RPE 9+. */
export function isHardSet(set: WorkoutSet): boolean {
  return isWorkingSet(set) && (set.setType === 'failure' || (set.rpe !== null && set.rpe >= 9));
}

export function isAddedLift(exercise: string): boolean {
  return (
    exercise.includes('(Weighted)') &&
    (exercise.includes('Pull Up') || exercise.includes('Chin Up') || exercise.includes('Dip'))
  );
}

function kindFromCounts(
  exercise: string,
  total: number,
  withWeightAndReps: number,
  withReps: number,
): LiftKind {
  if (isAddedLift(exercise)) return 'added';
  if (total > 0 && withWeightAndReps * 2 >= total) return 'weight';
  if (total > 0 && withReps * 2 >= total) return 'reps';
  return 'time';
}

/** Kind of one lift, decided from its working sets. */
export function classifyLiftKind(exercise: string, sets: WorkoutSet[]): LiftKind {
  let total = 0;
  let withWeightAndReps = 0;
  let withReps = 0;
  for (const set of sets) {
    if (set.exercise !== exercise || !isWorkingSet(set)) continue;
    total += 1;
    const hasReps = set.reps !== null && set.reps > 0;
    if (set.weightKg !== null && set.weightKg > 0 && hasReps) withWeightAndReps += 1;
    if (hasReps) withReps += 1;
  }
  return kindFromCounts(exercise, total, withWeightAndReps, withReps);
}

/** Kind decided once per counted exercise at import. */
export function classifyLifts(sets: WorkoutSet[]): Record<string, LiftKind> {
  const counts = new Map<string, { total: number; withWeightAndReps: number; withReps: number }>();
  for (const set of sets) {
    if (!isWorkingSet(set)) continue;
    let c = counts.get(set.exercise);
    if (!c) {
      c = { total: 0, withWeightAndReps: 0, withReps: 0 };
      counts.set(set.exercise, c);
    }
    c.total += 1;
    const hasReps = set.reps !== null && set.reps > 0;
    if (set.weightKg !== null && set.weightKg > 0 && hasReps) c.withWeightAndReps += 1;
    if (hasReps) c.withReps += 1;
  }
  const kinds: Record<string, LiftKind> = {};
  for (const [exercise, c] of counts) {
    Object.defineProperty(kinds, exercise, {
      value: kindFromCounts(exercise, c.total, c.withWeightAndReps, c.withReps),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return kinds;
}

/**
 * X4: score one set for its lift kind. Returns null when the set has no usable
 * weight/reps/time; such sets still count as working sets.
 */
export function scoreSet(
  set: WorkoutSet,
  kind: LiftKind,
  bodyKg: number = DEFAULT_BODY_KG,
): number | null {
  const reps = set.reps;
  if (kind === 'weight') {
    const kg = set.weightKg;
    if (kg === null || kg <= 0 || reps === null || reps <= 0) return null;
    const r = Math.min(reps, MAX_SCORED_REPS);
    const score = r === 1 ? kg : kg * (1 + r / 30);
    return score > 0 ? score : null;
  }
  if (kind === 'added') {
    if (reps === null || reps <= 0) return null;
    const added = set.weightKg ?? 0;
    const r = Math.min(reps, MAX_SCORED_REPS);
    const score = r === 1 ? added : (bodyKg + added) * (1 + r / 30) - bodyKg;
    return score;
  }
  if (kind === 'reps') {
    if (reps === null || reps <= 0) return null;
    return reps;
  }
  const seconds = set.seconds;
  if (seconds === null || seconds <= 0) return null;
  return seconds;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Per-workout best summaries (lift_sessions rows) reusable by X5 and storage.
 * Ties keep the first set in file order, as the reference does.
 */
export function summarizeStrength(
  sets: WorkoutSet[],
  bodyKg: number = DEFAULT_BODY_KG,
): StrengthSummary {
  const kinds = classifyLifts(sets);
  interface Acc {
    exercise: string;
    workout: string;
    date: string;
    kind: LiftKind;
    sets: number;
    hardSets: number;
    best: { score: number; set: WorkoutSet } | null;
  }
  const sessions = new Map<string, Acc>();

  for (const set of sets) {
    if (!isWorkingSet(set)) continue;
    const kind = kinds[set.exercise];
    const key = `${set.exercise}\u0000${set.workout}`;
    let acc = sessions.get(key);
    if (!acc) {
      acc = {
        exercise: set.exercise,
        workout: set.workout,
        date: set.date,
        kind,
        sets: 0,
        hardSets: 0,
        best: null,
      };
      sessions.set(key, acc);
    }
    acc.sets += 1;
    if (isHardSet(set)) acc.hardSets += 1;
    const score = scoreSet(set, kind, bodyKg);
    if (score !== null && score > 0 && (acc.best === null || score > acc.best.score)) {
      acc.best = { score, set };
    }
  }

  const rows: LiftSession[] = [];
  for (const acc of sessions.values()) {
    const best = acc.best;
    rows.push({
      exercise: acc.exercise,
      workout: acc.workout,
      date: acc.date,
      kind: acc.kind,
      score: best ? best.score : null,
      weightKg: best ? best.set.weightKg : null,
      reps: best ? best.set.reps : null,
      seconds: best ? best.set.seconds : null,
      sets: acc.sets,
      hardSets: acc.hardSets,
      bodyKg: acc.kind === 'added' ? bodyKg : null,
    });
  }
  rows.sort((a, b) => compareText(a.workout, b.workout) || compareText(a.exercise, b.exercise));
  return { kinds, sessions: rows };
}
