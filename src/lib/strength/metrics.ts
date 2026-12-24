import { addDaysKey, daysBetween } from '../dates';
import { isWorkingSet } from './score';
import { muscleForExercise, muscleOverridesFromPrefs, type MuscleOverrides } from './muscles';
import type {
  LiftChangeDirection,
  LiftKind,
  LiftPreferences,
  LiftSession,
  StrengthComparisonMode,
  StrengthGroup,
  StrengthSummary,
  WorkoutSet,
} from './types';

export const DEFAULT_MAIN_LIFTS = [
  'Bench Press (Barbell)',
  'Squat (Barbell)',
  'Bent Over Row (Barbell)',
  'Pull Up (Weighted)',
] as const;

export const MAX_MAIN_LIFTS = 6;
export const BEST_WINDOW_DAYS = 90;
export const START_COMPARISON_DAYS = 180;
export const YEAR_DAYS = 365;
export const STRENGTH_CHANGE_THRESHOLD = 0.025;
export const SCORE_EPS = 1e-9;
export const THRESHOLD_EPS = 1e-12;

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Dynamic main lifts from lift_prefs; no prefs means the seeded defaults. */
export function resolveMainLifts(prefs?: readonly LiftPreferences[]): string[] {
  if (prefs === undefined) return [...DEFAULT_MAIN_LIFTS];
  const pinned = prefs
    .filter((pref) => pref.pinOrder !== null && pref.pinOrder !== undefined)
    .slice()
    .sort(
      (a, b) =>
        (a.pinOrder as number) - (b.pinOrder as number) || compareText(a.exercise, b.exercise),
    );
  const seen = new Set<string>();
  const names: string[] = [];
  for (const pref of pinned) {
    if (seen.has(pref.exercise)) continue;
    seen.add(pref.exercise);
    names.push(pref.exercise);
    if (names.length >= MAX_MAIN_LIFTS) break;
  }
  return names;
}

function uniqueNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

export function latestWorkoutDate(items: readonly { date: string }[]): string | null {
  let latest: string | null = null;
  for (const item of items) {
    if (!item.date) continue;
    if (latest === null || item.date > latest) latest = item.date;
  }
  return latest;
}

export function earliestWorkoutDate(items: readonly { date: string }[]): string | null {
  let earliest: string | null = null;
  for (const item of items) {
    if (!item.date) continue;
    if (earliest === null || item.date < earliest) earliest = item.date;
  }
  return earliest;
}

/** First date a comparison is available: 180 days after the first workout. */
export function firstComparisonDate(firstWorkout: string): string {
  return addDaysKey(firstWorkout, START_COMPARISON_DAYS);
}

/** File history decides the comparison: under 180 days waits, under a year uses first 90 days. */
export function comparisonModeFor(
  firstWorkout: string | null | undefined,
  anchor: string | null | undefined,
): StrengthComparisonMode {
  if (!firstWorkout || !anchor || firstWorkout > anchor) return 'year';
  const span = daysBetween(firstWorkout, anchor);
  if (span < START_COMPARISON_DAYS) return 'waiting';
  if (span < YEAR_DAYS) return 'start';
  return 'year';
}

function sessionOrder(a: LiftSession, b: LiftSession): number {
  return compareText(a.date, b.date) || compareText(a.workout, b.workout);
}

export function sortLiftSessions(sessions: readonly LiftSession[]): LiftSession[] {
  return sessions.slice().sort(sessionOrder);
}

export function groupLiftSessions(sessions: readonly LiftSession[]): Map<string, LiftSession[]> {
  const grouped = new Map<string, LiftSession[]>();
  for (const session of sessions) {
    let list = grouped.get(session.exercise);
    if (!list) {
      list = [];
      grouped.set(session.exercise, list);
    }
    if (list.length > 0 && sessionOrder(list[list.length - 1], session) > 0) {
      list.push(session);
      // Mark an already out-of-order list so it is sorted once at the end.
      if (!(list as LiftSession[] & { needsSort?: boolean }).needsSort) {
        Object.defineProperty(list, 'needsSort', { value: true, enumerable: false, configurable: true });
      }
    } else {
      list.push(session);
    }
  }
  for (const list of grouped.values()) {
    const typed = list as LiftSession[] & { needsSort?: boolean };
    if (typed.needsSort) {
      list.sort(sessionOrder);
      delete typed.needsSort;
    }
  }
  return grouped;
}

function hasUsableScore(session: LiftSession): boolean {
  return session.score !== null && Number.isFinite(session.score) && session.score > 0;
}

function upperBound(sessions: readonly LiftSession[], date: string): number {
  let lo = 0;
  let hi = sessions.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sessions[mid].date <= date) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Best score in (fromDate, day] when fromDate is day - 90 days. Sorted input. */
export function bestOf90AtSortedFromDate(
  sortedSessions: readonly LiftSession[],
  day: string,
  fromDate: string,
): LiftSession | null {
  const from = upperBound(sortedSessions, fromDate);
  const to = upperBound(sortedSessions, day);
  let best: LiftSession | null = null;
  for (let i = from; i < to; i++) {
    const session = sortedSessions[i];
    if (!hasUsableScore(session)) continue;
    if (
      best === null ||
      (session.score as number) >= (best.score as number) - SCORE_EPS
    ) {
      best = session;
    }
  }
  return best;
}

/** Best score in (day - 90 days, day]; ties go to the most recent session. Sorted input. */
export function bestOf90AtSorted(
  sortedSessions: readonly LiftSession[],
  day: string,
): LiftSession | null {
  return bestOf90AtSortedFromDate(sortedSessions, day, addDaysKey(day, -BEST_WINDOW_DAYS));
}

/** Best of 90 days at a day: highest score with date after day - 90 days, up to day. */
export function bestOf90At(sessions: readonly LiftSession[], day: string): LiftSession | null {
  return bestOf90AtSorted(sortLiftSessions(sessions), day);
}

export function bestEverSorted(sortedSessions: readonly LiftSession[]): LiftSession | null {
  let best: LiftSession | null = null;
  for (const session of sortedSessions) {
    if (!hasUsableScore(session)) continue;
    if (
      best === null ||
      (session.score as number) >= (best.score as number) - SCORE_EPS
    ) {
      best = session;
    }
  }
  return best;
}

/** Highest score of all time; ties go to the most recent session. */
export function bestEver(sessions: readonly LiftSession[]): LiftSession | null {
  return bestEverSorted(sortLiftSessions(sessions));
}

export function first90DaysSorted(sortedSessions: readonly LiftSession[]): LiftSession | null {
  if (sortedSessions.length === 0) return null;
  const firstDate = sortedSessions[0].date;
  const end = upperBound(sortedSessions, addDaysKey(firstDate, BEST_WINDOW_DAYS - 1));
  let best: LiftSession | null = null;
  for (let i = 0; i < end; i++) {
    const session = sortedSessions[i];
    if (!hasUsableScore(session)) continue;
    if (
      best === null ||
      (session.score as number) >= (best.score as number) - SCORE_EPS
    ) {
      best = session;
    }
  }
  return best;
}

/** Highest score in the 90 days starting on the lift's first workout day. */
export function first90Days(sessions: readonly LiftSession[]): LiftSession | null {
  return first90DaysSorted(sortLiftSessions(sessions));
}

/** The session where the final all-time best was first reached by beating an earlier result. Sorted input. */
export function bestEverFirstReachedSorted(
  sorted: readonly LiftSession[],
): LiftSession | null {
  let best: number | null = null;
  let reached: LiftSession | null = null;
  for (const session of sorted) {
    if (!hasUsableScore(session)) continue;
    const score = session.score as number;
    if (best === null) {
      best = score;
      continue;
    }
    if (score > best + SCORE_EPS) {
      best = score;
      reached = session;
    }
  }
  return reached;
}

/** The session where the final all-time best was first reached by beating an earlier result. */
export function bestEverFirstReached(
  sessions: readonly LiftSession[],
): LiftSession | null {
  return bestEverFirstReachedSorted(sortLiftSessions(sessions));
}

export function classifyStrengthChange(change: number): LiftChangeDirection {
  if (change > STRENGTH_CHANGE_THRESHOLD + THRESHOLD_EPS) return 'up';
  if (change < -STRENGTH_CHANGE_THRESHOLD - THRESHOLD_EPS) return 'down';
  return 'level';
}

export interface LiftMetrics {
  exercise: string;
  kind: LiftKind;
  muscle: string;
  sessions: number;
  firstDate: string;
  lastDate: string;
  status: StrengthGroup;
  change: number | null;
  now: LiftSession | null;
  yearAgo: LiftSession | null;
  /** The session `change` compares against: a year ago, or the first 90 days. */
  baseline?: LiftSession | null;
  comparison?: StrengthComparisonMode;
  ever: LiftSession | null;
  first90: LiftSession | null;
  atBestEver: boolean;
}

export function isAtBestEver(now: LiftSession | null, ever: LiftSession | null): boolean {
  if (!now || !ever || !hasUsableScore(now) || !hasUsableScore(ever)) return false;
  return Math.abs((now.score as number) - (ever.score as number)) <= SCORE_EPS;
}

export interface EvaluateLiftWindows {
  nowStart: string;
  yearAgoDay: string;
  yearAgoStart: string;
}

export function evaluateLiftWindows(anchor: string): EvaluateLiftWindows {
  const yearAgoDay = addDaysKey(anchor, -YEAR_DAYS);
  return {
    nowStart: addDaysKey(anchor, -BEST_WINDOW_DAYS),
    yearAgoDay,
    yearAgoStart: addDaysKey(yearAgoDay, -BEST_WINDOW_DAYS),
  };
}

/** Same as evaluateLiftWithMode with already-sorted sessions. */
export function evaluateLiftSortedWithMode(
  sorted: readonly LiftSession[],
  kind: LiftKind,
  muscle: string,
  anchor: string,
  mode: StrengthComparisonMode,
  windows?: EvaluateLiftWindows,
): LiftMetrics | null {
  if (sorted.length === 0) return null;
  const resolved = windows ?? evaluateLiftWindows(anchor);
  const now = bestOf90AtSortedFromDate(sorted, anchor, resolved.nowStart);
  const yearAgo = bestOf90AtSortedFromDate(
    sorted,
    resolved.yearAgoDay,
    resolved.yearAgoStart,
  );
  const first90 = first90DaysSorted(sorted);
  let baseline: LiftSession | null = null;
  let change: number | null = null;
  let status: StrengthGroup;
  if (mode === 'waiting') {
    status = now && hasUsableScore(now) ? 'new' : 'stopped';
  } else if (mode === 'start') {
    const canCompare =
      daysBetween(sorted[0].date, anchor) >= START_COMPARISON_DAYS &&
      first90 !== null &&
      hasUsableScore(first90);
    if (!now || !hasUsableScore(now)) {
      status = 'stopped';
    } else if (!canCompare) {
      status = 'new';
    } else {
      baseline = first90;
      change = (now.score as number) / (first90.score as number) - 1;
      status = classifyStrengthChange(change);
    }
  } else {
    baseline = yearAgo;
    if (!now || !hasUsableScore(now)) {
      status = 'stopped';
    } else if (!yearAgo || !hasUsableScore(yearAgo)) {
      status = 'new';
    } else {
      change = (now.score as number) / (yearAgo.score as number) - 1;
      status = classifyStrengthChange(change);
    }
  }
  const ever = bestEverSorted(sorted);
  return {
    exercise: sorted[0].exercise,
    kind,
    muscle,
    sessions: sorted.length,
    firstDate: sorted[0].date,
    lastDate: sorted[sorted.length - 1].date,
    status,
    change,
    now,
    yearAgo,
    baseline,
    comparison: mode,
    ever,
    first90,
    atBestEver: isAtBestEver(now, ever),
  };
}

export function evaluateLiftWithMode(
  sessions: readonly LiftSession[],
  kind: LiftKind,
  muscle: string,
  anchor: string,
  mode: StrengthComparisonMode,
): LiftMetrics | null {
  return evaluateLiftSortedWithMode(sortLiftSessions(sessions), kind, muscle, anchor, mode);
}

export function evaluateLift(
  sessions: readonly LiftSession[],
  kind: LiftKind,
  muscle: string,
  anchor: string,
): LiftMetrics | null {
  return evaluateLiftWithMode(sessions, kind, muscle, anchor, 'year');
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function selectHeadlineLifts(
  lifts: readonly LiftMetrics[],
  mainLifts: readonly string[],
): LiftMetrics[] {
  const byName = new Map(lifts.map((lift) => [lift.exercise, lift]));
  const out: LiftMetrics[] = [];
  for (const name of uniqueNames(mainLifts)) {
    const lift = byName.get(name);
    if (lift && lift.kind === 'weight' && lift.change !== null) out.push(lift);
  }
  return out;
}

export function headlineChange(
  lifts: readonly LiftMetrics[],
  mainLifts: readonly string[],
): number | null {
  const selected = selectHeadlineLifts(lifts, mainLifts);
  if (selected.length === 0) return null;
  return median(selected.map((lift) => lift.change as number));
}

export function groupCounts(lifts: readonly LiftMetrics[]): Record<StrengthGroup, number> {
  const counts: Record<StrengthGroup, number> = {
    up: 0,
    level: 0,
    down: 0,
    new: 0,
    stopped: 0,
  };
  for (const lift of lifts) counts[lift.status] += 1;
  return counts;
}

export interface NewBest {
  exercise: string;
  kind: LiftKind;
  date: string;
  workout: string;
  score: number;
  weightKg: number | null;
  reps: number | null;
  seconds: number | null;
  bodyKg: number | null;
  sessions: number;
  isMain: boolean;
}

function compareNewBests(
  a: NewBest,
  b: NewBest,
  mainIndex: ReadonlyMap<string, number>,
): number {
  if (a.date !== b.date) return compareText(b.date, a.date);
  if (a.isMain !== b.isMain) return a.isMain ? -1 : 1;
  if (a.sessions !== b.sessions) return b.sessions - a.sessions;
  if (a.isMain && b.isMain) {
    const ai = mainIndex.get(a.exercise) ?? Number.MAX_SAFE_INTEGER;
    const bi = mainIndex.get(b.exercise) ?? Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
  }
  return compareText(a.exercise, b.exercise);
}

/**
 * Lifts with 5+ workouts whose best ever was first reached in the last 90 days
 * by beating an earlier result. Ordered by date desc, main lifts, then workouts.
 */
function findNewBestsSorted(
  sessionsByExercise: ReadonlyMap<string, readonly LiftSession[]>,
  mainLifts: readonly string[],
  anchor: string,
): NewBest[] {
  const mainIndex = new Map(uniqueNames(mainLifts).map((name, index) => [name, index]));
  const fromDate = addDaysKey(anchor, -BEST_WINDOW_DAYS);
  const rows: NewBest[] = [];
  for (const [exercise, sessions] of sessionsByExercise) {
    if (sessions.length < 5) continue;
    const reached = bestEverFirstReachedSorted(sessions);
    if (!reached) continue;
    if (!(reached.date > fromDate && reached.date <= anchor)) continue;
    rows.push({
      exercise,
      kind: reached.kind,
      date: reached.date,
      workout: reached.workout,
      score: reached.score as number,
      weightKg: reached.weightKg,
      reps: reached.reps,
      seconds: reached.seconds,
      bodyKg: reached.bodyKg,
      sessions: sessions.length,
      isMain: mainIndex.has(exercise),
    });
  }
  rows.sort((a, b) => compareNewBests(a, b, mainIndex));
  return rows;
}

export function findNewBests(
  sessionsByExercise: ReadonlyMap<string, readonly LiftSession[]>,
  mainLifts: readonly string[],
  anchor: string,
): NewBest[] {
  const sorted = new Map<string, readonly LiftSession[]>();
  for (const [exercise, sessions] of sessionsByExercise) {
    sorted.set(exercise, sortLiftSessions(sessions));
  }
  return findNewBestsSorted(sorted, mainLifts, anchor);
}

export interface StrengthAnalysisOptions {
  anchor?: string;
  prefs?: readonly LiftPreferences[];
  mainLifts?: readonly string[];
  muscleOverrides?: MuscleOverrides;
  /** Earliest workout in the file; defaults to the earliest stored session. */
  firstWorkout?: string | null;
  comparisonMode?: StrengthComparisonMode;
}

export interface StrengthAnalysis {
  anchor: string | null;
  comparison: StrengthComparisonMode;
  firstComparisonDate: string | null;
  lifts: LiftMetrics[];
  groups: Record<StrengthGroup, number>;
  mainLifts: string[];
  headlineLifts: string[];
  headline: number | null;
  newBests: NewBest[];
  /** Sorted sessions per counted exercise, reused by the screens. */
  sessionsByExercise: Map<string, LiftSession[]>;
}

export function resolvedMuscleOverrides(
  prefs: readonly LiftPreferences[] | undefined,
  overrides: MuscleOverrides | undefined,
): MuscleOverrides {
  const resolved: Record<string, string | null | undefined> = {};
  const setOwn = (exercise: string, muscle: string | null | undefined) => {
    Object.defineProperty(resolved, exercise, {
      value: muscle,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };
  const fromPrefs = muscleOverridesFromPrefs(prefs);
  for (const exercise of Object.keys(fromPrefs)) setOwn(exercise, fromPrefs[exercise]);
  if (overrides) {
    for (const exercise of Object.keys(overrides)) setOwn(exercise, overrides[exercise]);
  }
  return resolved;
}

/** X5 overview of all counted lifts, groups, headline and new bests. */
export function analyzeStrength(
  summary: StrengthSummary,
  options: StrengthAnalysisOptions = {},
): StrengthAnalysis {
  const anchor = options.anchor ?? latestWorkoutDate(summary.sessions);
  const mainLifts =
    options.mainLifts !== undefined
      ? uniqueNames(options.mainLifts)
      : resolveMainLifts(options.prefs);
  const overrides = resolvedMuscleOverrides(options.prefs, options.muscleOverrides);
  const sessionsByExercise = groupLiftSessions(summary.sessions);
  const firstWorkout =
    options.firstWorkout !== undefined
      ? options.firstWorkout
      : earliestWorkoutDate(summary.sessions);
  const comparison =
    options.comparisonMode ?? comparisonModeFor(firstWorkout, anchor);
  const lifts: LiftMetrics[] = [];
  if (anchor !== null) {
    const exercises = Object.keys(summary.kinds).sort(compareText);
    const windows = evaluateLiftWindows(anchor);
    for (const exercise of exercises) {
      const metrics = evaluateLiftSortedWithMode(
        sessionsByExercise.get(exercise) ?? [],
        summary.kinds[exercise],
        muscleForExercise(exercise, overrides),
        anchor,
        comparison,
        windows,
      );
      if (metrics) lifts.push(metrics);
    }
  }
  const selectedHeadline = selectHeadlineLifts(lifts, mainLifts);
  const headline =
    selectedHeadline.length === 0
      ? null
      : median(selectedHeadline.map((lift) => lift.change as number));
  return {
    anchor,
    comparison,
    firstComparisonDate: firstWorkout ? firstComparisonDate(firstWorkout) : null,
    lifts,
    groups: groupCounts(lifts),
    mainLifts,
    headlineLifts: selectedHeadline.map((lift) => lift.exercise),
    headline,
    newBests: anchor === null ? [] : findNewBestsSorted(sessionsByExercise, mainLifts, anchor),
    sessionsByExercise,
  };
}

export const HEAVIEST_REPS_WEIGHT = [1, 3, 5, 8, 10, 12] as const;
export const HEAVIEST_REPS_ADDED = [1, 3, 4, 5, 6, 8] as const;

export interface HeaviestRepsTile {
  targetReps: number;
  weightKg: number;
  reps: number;
  date: string;
  workout: string;
}

function betterTile(
  candidate: HeaviestRepsTile,
  current: HeaviestRepsTile,
): boolean {
  if (candidate.weightKg > current.weightKg + SCORE_EPS) return true;
  if (candidate.weightKg < current.weightKg - SCORE_EPS) return false;
  if (candidate.reps !== current.reps) return candidate.reps < current.reps;
  if (candidate.date !== current.date) return candidate.date > current.date;
  return candidate.workout > current.workout;
}

/** Heaviest working set with at least n reps, from working sets (not sessions). */
export function heaviestForReps(
  sets: readonly WorkoutSet[],
  exercise: string,
  kind: LiftKind,
): HeaviestRepsTile[] {
  if (kind === 'reps' || kind === 'time') return [];
  const targets =
    kind === 'added' ? HEAVIEST_REPS_ADDED : HEAVIEST_REPS_WEIGHT;
  const working = sets.filter((set) => set.exercise === exercise && isWorkingSet(set));
  const tiles: HeaviestRepsTile[] = [];
  for (const target of targets) {
    let best: HeaviestRepsTile | null = null;
    for (const set of working) {
      if (set.reps === null || set.reps < target) continue;
      const weightKg = kind === 'added' ? (set.weightKg ?? 0) : set.weightKg;
      if (weightKg === null || !Number.isFinite(weightKg)) continue;
      if (weightKg < 0) continue;
      if (kind === 'weight' && weightKg <= 0) continue;
      const candidate: HeaviestRepsTile = {
        targetReps: target,
        weightKg,
        reps: set.reps,
        date: set.date,
        workout: set.workout,
      };
      if (best === null || betterTile(candidate, best)) best = candidate;
    }
    if (best) tiles.push(best);
  }
  return tiles;
}
