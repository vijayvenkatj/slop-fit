import {
  addDaysKey,
  daysBetween,
  formatDateWithYear,
  formatShortDate,
  MONTHS,
  parseDateKey,
} from '../dates';
import { formatCount } from './import';
import { liftStrengthLineSorted, rangeStartDate } from './line';
import {
  bestEverSorted,
  bestOf90AtSorted,
  classifyStrengthChange,
  comparisonModeFor,
  earliestWorkoutDate,
  evaluateLiftWithMode,
  firstComparisonDate,
  heaviestForReps,
  isAtBestEver,
  latestWorkoutDate,
  sortLiftSessions,
  type HeaviestRepsTile,
  type LiftMetrics,
} from './metrics';
import {
  isNotCountedMuscle,
  MUSCLE_NAMES,
  muscleForExercise,
  muscleOverridesFromPrefs,
} from './muscles';
import { DEFAULT_BODY_KG, isWorkingSet } from './score';
import type {
  LiftKind,
  LiftPreferences,
  LiftSession,
  StrengthComparisonMode,
  StrengthRange,
  WorkoutSet,
} from './types';
import { kgToDisplay, type WeightDisplayUnit } from '../weight';
import {
  formatBestSet,
  formatHalfDisplay,
  formatLoggedDisplay,
  formatLoggedKg,
  formatScoreValue,
  formatSignedPercent,
  roundToHalf,
  splitExerciseName,
} from './view';

export const LIFT_RANGES: readonly StrengthRange[] = ['3M', '1Y', 'All'];
export const DONT_COUNT_LABEL = "Don't count";
export const MAIN_MUSCLE_OPTIONS: readonly string[] = [
  ...MUSCLE_NAMES,
  DONT_COUNT_LABEL,
];

export interface LiftHeaderModel {
  exercise: string;
  name: string;
  bracket: string | null;
  muscle: string;
  muscleLabel: string;
  subtitle: string;
  selectedMuscle: string | null;
}

export function buildLiftHeader(
  exercise: string,
  prefs: readonly LiftPreferences[] = [],
): LiftHeaderModel {
  const { name, bracket } = splitExerciseName(exercise);
  const overrides = muscleOverridesFromPrefs(prefs);
  const muscle = muscleForExercise(exercise, overrides);
  const label = isNotCountedMuscle(muscle) ? DONT_COUNT_LABEL : muscle;
  const subtitle = bracket ? `${bracket} · ${label}` : label;
  const selectedMuscle = isNotCountedMuscle(muscle)
    ? DONT_COUNT_LABEL
    : (MUSCLE_NAMES as readonly string[]).includes(muscle)
      ? muscle
      : null;
  return { exercise, name, bracket, muscle, muscleLabel: label, subtitle, selectedMuscle };
}

export function scoreTitleForKind(kind: LiftKind): string {
  if (kind === 'weight') return 'Estimated 1-rep max';
  if (kind === 'added') return 'Estimated added weight for 1 rep';
  if (kind === 'reps') return 'Most reps in a set';
  return 'Longest hold';
}

export interface LiftScoreParts {
  value: string;
  unit: string;
}

export function formatLiftScoreParts(
  kind: LiftKind,
  score: number | null,
  unit: WeightDisplayUnit = 'kg',
): LiftScoreParts {
  if (score === null || !Number.isFinite(score)) return { value: '—', unit: '' };
  if (kind === 'weight') return { value: formatHalfDisplay(score, unit), unit };
  if (kind === 'added') return { value: `+${formatHalfDisplay(score, unit)}`, unit };
  if (kind === 'reps') {
    const reps = Math.round(score);
    return { value: String(reps), unit: reps === 1 ? 'rep' : 'reps' };
  }
  return { value: String(Math.round(score)), unit: 's' };
}

/** X8 card sentence comparing now with a year ago, using unrounded percentages. */
export function liftChangeLine(
  lift: LiftMetrics,
  comparison: StrengthComparisonMode = lift.comparison ?? 'year',
  unit: WeightDisplayUnit = 'kg',
): string {
  if (lift.change === null) {
    if (lift.status === 'new') {
      if (comparison === 'waiting') {
        return `First comparison ${formatDateWithYear(firstComparisonDate(lift.firstDate))}`;
      }
      return 'New in the last 90 days';
    }
    if (lift.status === 'stopped') return 'Stopped · nothing in the last 90 days';
    return 'No comparison yet';
  }
  const baseline = lift.baseline !== undefined ? lift.baseline : lift.yearAgo;
  if (!lift.now || !baseline) return '';
  const direction = classifyStrengthChange(lift.change);
  const percent = formatSignedPercent(lift.change);
  const diff = Math.abs((lift.now.score ?? 0) - (baseline.score ?? 0));
  const suffix = comparison === 'start' ? 'since you started' : 'on a year ago';
  if (direction === 'level') {
    return lift.kind === 'added'
      ? `Level ${suffix}`
      : `Level ${suffix} (${percent})`;
  }
  const word = direction === 'up' ? 'Up' : 'Down';
  if (lift.kind === 'weight') {
    return `${word} ${formatHalfDisplay(diff, unit)} ${unit} ${suffix} (${percent})`;
  }
  if (lift.kind === 'added') {
    return `${word} ${formatHalfDisplay(diff, unit)} ${unit} ${suffix}`;
  }
  if (lift.kind === 'reps') {
    const reps = Math.round(diff);
    return `${word} ${reps} ${reps === 1 ? 'rep' : 'reps'} ${suffix} (${percent})`;
  }
  return `${word} ${Math.round(diff)} s ${suffix} (${percent})`;
}

export interface LiftBestSetLine {
  text: string;
  showBestEverDot: boolean;
}

export function liftBestSetLine(
  lift: LiftMetrics | null,
  unit: WeightDisplayUnit = 'kg',
): LiftBestSetLine | null {
  if (!lift) return null;
  if (lift.now) {
    const best = formatBestSet(
      lift.kind,
      lift.now.weightKg,
      lift.now.reps,
      lift.now.seconds,
      unit,
    );
    return {
      text: `${best} on ${formatShortDate(lift.now.date)}${
        lift.atBestEver ? ', your best ever' : ''
      }`,
      showBestEverDot: lift.atBestEver,
    };
  }
  if (lift.ever) {
    return {
      text: `Best ever ${formatBestSet(
        lift.kind,
        lift.ever.weightKg,
        lift.ever.reps,
        lift.ever.seconds,
        unit,
      )} on ${formatShortDate(lift.ever.date)}`,
      showBestEverDot: false,
    };
  }
  return null;
}

export function storedBodyKg(sessions: readonly LiftSession[]): number | null {
  let body: number | null = null;
  let latestWorkout = '';
  for (const session of sessions) {
    if (session.bodyKg === null || !Number.isFinite(session.bodyKg)) continue;
    if (body === null || session.workout > latestWorkout) {
      body = session.bodyKg;
      latestWorkout = session.workout;
    }
  }
  return body;
}

/** Heaviest added weight actually done for a single rep (working sets only). */
export function heaviestSingleAdded(
  sets: readonly WorkoutSet[],
  exercise: string,
): number | null {
  let best: number | null = null;
  for (const set of sets) {
    if (set.exercise !== exercise || !isWorkingSet(set)) continue;
    if (set.reps === null || set.reps !== 1) continue;
    const added = set.weightKg ?? 0;
    if (best === null || added > best) best = added;
  }
  return best;
}

export function addedExplanation(
  bodyKg: number | null,
  heaviestSingleKg: number | null,
  unit: WeightDisplayUnit = 'kg',
): string | null {
  if (bodyKg === null || !Number.isFinite(bodyKg)) return null;
  const body = `Counts your body weight (${formatLoggedDisplay(bodyKg, unit)} ${unit}) as part of the lift.`;
  if (heaviestSingleKg === null) return body;
  return `${body} Your heaviest single so far is +${formatLoggedDisplay(heaviestSingleKg, unit)} ${unit}.`;
}

export interface LiftHeaviestTile {
  targetReps: number;
  label: string;
  weightText: string;
  dateText: string;
  aria: string;
}

export function buildHeaviestTiles(
  sets: readonly WorkoutSet[],
  exercise: string,
  kind: LiftKind,
  unit: WeightDisplayUnit = 'kg',
): LiftHeaviestTile[] {
  if (kind === 'reps' || kind === 'time') return [];
  const raw: HeaviestRepsTile[] = heaviestForReps(sets, exercise, kind);
  return raw.map((tile) => {
    const label = `${tile.targetReps} ${tile.targetReps === 1 ? 'rep' : 'reps'}`;
    const display = formatLoggedDisplay(tile.weightKg, unit);
    const weightText = kind === 'added' ? `+${display}` : display;
    const dateText = formatDateWithYear(tile.date);
    return {
      targetReps: tile.targetReps,
      label,
      weightText,
      dateText,
      aria: `${label}: ${weightText} ${unit} on ${dateText}`,
    };
  });
}

export function heaviestTilesSubtitle(kind: LiftKind): string | null {
  if (kind === 'weight') return 'The most weight you did for at least this many';
  if (kind === 'added') return 'The most added weight you did for at least this many';
  return null;
}

export interface LiftWorkoutRow {
  workout: string;
  date: string;
  dateLabel: string;
  setsText: string;
  labelsText: string;
  notesText: string | null;
  aria: string;
}

function repsWord(reps: number): string {
  return `${reps} ${reps === 1 ? 'rep' : 'reps'}`;
}

function workoutSetText(
  set: WorkoutSet,
  kind: LiftKind,
  unit: WeightDisplayUnit,
): string {
  const reps = set.reps === null ? null : Math.round(set.reps);
  if (kind === 'weight') {
    if (set.weightKg !== null && set.weightKg > 0 && reps !== null) {
      return `${formatLoggedDisplay(set.weightKg, unit)} ${unit} × ${reps}`;
    }
    if (reps !== null) return repsWord(reps);
    if (set.weightKg !== null && set.weightKg > 0) {
      return `${formatLoggedDisplay(set.weightKg, unit)} ${unit}`;
    }
    return '—';
  }
  if (kind === 'added') {
    const added = set.weightKg ?? 0;
    return reps !== null
      ? `+${formatLoggedDisplay(added, unit)} ${unit} × ${reps}`
      : `+${formatLoggedDisplay(added, unit)} ${unit}`;
  }
  if (kind === 'reps') return reps !== null ? repsWord(reps) : '—';
  return set.seconds !== null ? `${Math.round(set.seconds)} s` : '—';
}

function workoutSetLabel(set: WorkoutSet): string {
  if (set.setType === 'failure') return 'to failure';
  if (set.setType === 'dropset') return 'drop set';
  if (set.rpe !== null && Number.isFinite(set.rpe)) {
    return `RPE ${formatLoggedKg(set.rpe)}`;
  }
  return '';
}

interface LiftWorkoutGroup {
  workout: string;
  sets: WorkoutSet[];
}

function groupLiftWorkouts(
  sets: readonly WorkoutSet[],
  exercise: string,
): LiftWorkoutGroup[] {
  const indexed: { set: WorkoutSet; index: number }[] = [];
  for (let i = 0; i < sets.length; i++) {
    const set = sets[i];
    if (set.exercise !== exercise || !isWorkingSet(set)) continue;
    indexed.push({ set, index: i });
  }
  const compareIndexed = (
    a: { set: WorkoutSet; index: number },
    b: { set: WorkoutSet; index: number },
  ): number => {
    if (a.set.workout !== b.set.workout) return a.set.workout < b.set.workout ? 1 : -1;
    const ai = a.set.setIndex ?? 0;
    const bi = b.set.setIndex ?? 0;
    if (ai !== bi) return ai - bi;
    return a.index - b.index;
  };
  let ordered = true;
  for (let i = 1; i < indexed.length; i++) {
    if (compareIndexed(indexed[i - 1], indexed[i]) > 0) {
      ordered = false;
      break;
    }
  }
  if (!ordered) indexed.sort(compareIndexed);
  const groups: LiftWorkoutGroup[] = [];
  for (const { set } of indexed) {
    const last = groups[groups.length - 1];
    if (last && last.workout === set.workout) last.sets.push(set);
    else groups.push({ workout: set.workout, sets: [set] });
  }
  return groups;
}

function formatLiftWorkouts(
  groups: readonly LiftWorkoutGroup[],
  kind: LiftKind,
  unit: WeightDisplayUnit,
): LiftWorkoutRow[] {
  return groups.map((group) => {
    const setsText = group.sets
      .map((set) => workoutSetText(set, kind, unit))
      .join('\n');
    const labelsText = group.sets.map(workoutSetLabel).join('\n');
    const notes: string[] = [];
    for (const set of group.sets) {
      const note = set.note.trim();
      if (note && !notes.includes(note)) notes.push(note);
    }
    const notesText = notes.length > 0 ? notes.join('\n') : null;
    const date = group.sets[0].date;
    const dateLabel = formatShortDate(date);
    const spokenSets = group.sets
      .map((set, i) => {
        const label = workoutSetLabel(set);
        const text = workoutSetText(set, kind, unit);
        return label ? `${text}, ${label}` : text;
      })
      .join('; ');
    return {
      workout: group.workout,
      date,
      dateLabel,
      setsText,
      labelsText,
      notesText,
      aria: `${dateLabel}, ${spokenSets}${
        notesText ? `. Notes: ${notesText.replace(/\n/g, ' ')}` : ''
      }`,
    };
  });
}

/** Working sets for one lift grouped per workout, newest first. */
export function buildLiftWorkouts(
  sets: readonly WorkoutSet[],
  exercise: string,
  kind: LiftKind,
  unit: WeightDisplayUnit = 'kg',
): LiftWorkoutRow[] {
  return formatLiftWorkouts(groupLiftWorkouts(sets, exercise), kind, unit);
}

export interface LiftRecentComparisonLine {
  label: string;
  value: string;
}

export interface LiftRecentComparisonRow {
  workout: string;
  date: string;
  role: 'latest' | 'previous';
  roleLabel: string;
  dateLabel: string;
  bestSetText: string;
  hasScore: boolean;
  scoreText: string;
  lines: LiftRecentComparisonLine[];
  aria: string;
}

export interface LiftRecentComparison {
  title: string;
  subtitle: string;
  rows: LiftRecentComparisonRow[];
  deltaLine: string;
  deltaDirection: 'up' | 'down' | 'same' | 'unavailable';
  aria: string;
}

export interface LiftRecentComparisonInput {
  sessions: readonly LiftSession[];
  sets?: readonly WorkoutSet[];
  exercise: string;
  kind: LiftKind;
  unit?: WeightDisplayUnit;
}

function hasUsableLiftScore(session: LiftSession): boolean {
  return (
    session.score !== null &&
    Number.isFinite(session.score) &&
    session.score > 0
  );
}

function recentComparisonSubtitle(kind: LiftKind, count: number): string {
  const metric = scoreTitleForKind(kind).toLowerCase();
  if (count >= 2) {
    return `Your last two workouts for this lift, each with its best set and ${metric}.`;
  }
  return `Your latest workout for this lift, with its best set and ${metric}.`;
}

function recentComparisonLines(
  kind: LiftKind,
  hasScore: boolean,
  bestSetText: string,
  scoreText: string,
): LiftRecentComparisonLine[] {
  const scoreLabel = scoreTitleForKind(kind);
  if (hasScore && bestSetText === scoreText) {
    return [{ label: scoreLabel, value: scoreText }];
  }
  const lines: LiftRecentComparisonLine[] = [];
  if (bestSetText && bestSetText !== '—') {
    lines.push({ label: 'Best set', value: bestSetText });
  }
  lines.push({ label: scoreLabel, value: hasScore ? scoreText : 'No score' });
  return lines;
}

function workoutTimeLabel(workout: string): string | null {
  const match = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(workout);
  return match ? match[1] : null;
}

function betterUnscoredSet(
  candidate: WorkoutSet,
  current: WorkoutSet,
  kind: LiftKind,
): boolean {
  if (kind === 'time') {
    const a = candidate.seconds ?? -1;
    const b = current.seconds ?? -1;
    if (a !== b) return a > b;
    return (candidate.reps ?? -1) > (current.reps ?? -1);
  }
  const a = candidate.reps ?? -1;
  const b = current.reps ?? -1;
  if (a !== b) return a > b;
  return (candidate.weightKg ?? -1) > (current.weightKg ?? -1);
}

function unscoredBestSetText(
  sets: readonly WorkoutSet[] | undefined,
  workout: string,
  exercise: string,
  kind: LiftKind,
  unit: WeightDisplayUnit,
): string | null {
  if (!sets) return null;
  let best: WorkoutSet | null = null;
  for (const set of sets) {
    if (set.workout !== workout || set.exercise !== exercise || !isWorkingSet(set)) {
      continue;
    }
    if (best === null || betterUnscoredSet(set, best, kind)) best = set;
  }
  return best ? workoutSetText(best, kind, unit) : null;
}

/**
 * X8: the last two distinct workouts for one lift, latest first, with each
 * workout's best working set and a change between comparable session scores.
 * This is deliberately separate from best of 90 days.
 */
export function buildLiftRecentComparison(
  input: LiftRecentComparisonInput,
): LiftRecentComparison | null {
  const unit = input.unit ?? 'kg';
  const isNewer = (a: LiftSession, b: LiftSession): boolean =>
    a.date > b.date || (a.date === b.date && a.workout > b.workout);
  let latest: LiftSession | null = null;
  let previous: LiftSession | null = null;
  const seenWorkouts = new Set<string>();
  for (const session of input.sessions) {
    if (session.exercise !== input.exercise) continue;
    if (!session.workout || seenWorkouts.has(session.workout)) continue;
    seenWorkouts.add(session.workout);
    if (latest === null || isNewer(session, latest)) {
      previous = latest;
      latest = session;
    } else if (previous === null || isNewer(session, previous)) {
      previous = session;
    }
  }
  if (latest === null) return null;
  const picked: LiftSession[] = previous ? [latest, previous] : [latest];

  const sameDate =
    picked.length === 2 && picked[0].date === picked[1].date;
  const rows: LiftRecentComparisonRow[] = picked.map((session, index) => {
    const hasScore = hasUsableLiftScore(session);
    const bestSetText = hasScore
      ? formatBestSet(
          input.kind,
          session.weightKg,
          session.reps,
          session.seconds,
          unit,
        )
      : (unscoredBestSetText(
          input.sets,
          session.workout,
          input.exercise,
          input.kind,
          unit,
        ) ??
        formatBestSet(
          input.kind,
          session.weightKg,
          session.reps,
          session.seconds,
          unit,
        ));
    const role: LiftRecentComparisonRow['role'] = index === 0 ? 'latest' : 'previous';
    const roleLabel = index === 0 ? 'Latest' : 'Previous';
    const time = sameDate ? workoutTimeLabel(session.workout) : null;
    const dateLabel = time
      ? `${formatDateWithYear(session.date)} · ${time}`
      : formatDateWithYear(session.date);
    const scoreText = hasScore
      ? formatScoreValue(input.kind, session.score, unit)
      : 'No score';
    return {
      workout: session.workout,
      date: session.date,
      role,
      roleLabel,
      dateLabel,
      bestSetText,
      hasScore,
      scoreText,
      lines: recentComparisonLines(input.kind, hasScore, bestSetText, scoreText),
      aria: `${roleLabel} workout, ${dateLabel}: ${bestSetText}, ${
        hasScore ? `score ${scoreText}` : 'no score'
      }`,
    };
  });

  let deltaLine: string;
  let deltaDirection: LiftRecentComparison['deltaDirection'];
  if (rows.length === 1) {
    deltaLine = 'Only one workout so far.';
    deltaDirection = 'unavailable';
  } else if (!rows[0].hasScore && !rows[1].hasScore) {
    deltaLine = 'Neither workout has a score to compare.';
    deltaDirection = 'unavailable';
  } else if (!rows[0].hasScore) {
    deltaLine = 'The latest workout has no score to compare.';
    deltaDirection = 'unavailable';
  } else if (!rows[1].hasScore) {
    deltaLine = 'The previous workout has no score to compare.';
    deltaDirection = 'unavailable';
  } else {
    const latest = picked[0].score as number;
    const previous = picked[1].score as number;
    const diff = latest - previous;
    const ratio = previous > 0 ? latest / previous - 1 : null;
    const roundedDiff =
      input.kind === 'weight' || input.kind === 'added'
        ? roundToHalf(kgToDisplay(diff, unit))
        : Math.round(diff);
    if (roundedDiff === 0) {
      deltaLine = 'Same score as the previous workout.';
      deltaDirection = 'same';
    } else {
      const up = diff > 0;
      deltaDirection = up ? 'up' : 'down';
      const magnitude = Math.abs(diff);
      let valueText: string;
      if (input.kind === 'weight' || input.kind === 'added') {
        valueText = `${formatHalfDisplay(magnitude, unit)} ${unit}`;
      } else if (input.kind === 'reps') {
        const reps = Math.round(magnitude);
        valueText = `${reps} ${reps === 1 ? 'rep' : 'reps'}`;
      } else {
        valueText = `${Math.round(magnitude)} s`;
      }
      const percent = ratio === null ? null : formatSignedPercent(ratio);
      const percentText = percent && percent !== '0%' ? ` (${percent})` : '';
      deltaLine = `${up ? 'Up' : 'Down'} ${valueText}${percentText} from the previous workout.`;
    }
  }

  return {
    title: 'Recent workouts',
    subtitle: recentComparisonSubtitle(input.kind, rows.length),
    rows,
    deltaLine,
    deltaDirection,
    aria: `${rows.map((row) => row.aria).join('. ')}. ${deltaLine}`,
  };
}

export interface LiftDetailInput {
  exercise: string;
  sessions: readonly LiftSession[];
  sets: readonly WorkoutSet[];
  prefs?: readonly LiftPreferences[];
  anchor?: string | null;
  firstWorkout?: string | null;
  comparisonMode?: StrengthComparisonMode;
  unit?: WeightDisplayUnit;
  /** Only format this many newest workouts; the link label still counts all. */
  workoutLimit?: number;
}

export interface LiftDetailView {
  header: LiftHeaderModel;
  kind: LiftKind;
  anchor: string | null;
  comparison: StrengthComparisonMode;
  lift: LiftMetrics | null;
  scoreTitle: string;
  scoreValue: string;
  scoreUnit: string;
  changeLine: string;
  bestSetLine: string | null;
  bestSetLineDot: boolean;
  addedNote: string | null;
  heaviestTiles: LiftHeaviestTile[];
  heaviestSubtitle: string | null;
  workouts: LiftWorkoutRow[];
  recentWorkouts: LiftWorkoutRow[];
  workoutsLinkLabel: string;
  recentComparison: LiftRecentComparison | null;
}

export function buildLiftDetail(input: LiftDetailInput): LiftDetailView {
  const unit = input.unit ?? 'kg';
  const header = buildLiftHeader(input.exercise, input.prefs);
  const kind: LiftKind = input.sessions[0]?.kind ?? 'weight';
  const anchor =
    input.anchor !== undefined
      ? input.anchor
      : latestWorkoutDate(input.sessions);
  const firstWorkout =
    input.firstWorkout !== undefined
      ? input.firstWorkout
      : earliestWorkoutDate(input.sessions);
  const comparison =
    input.comparisonMode ?? comparisonModeFor(firstWorkout, anchor);
  const lift =
    anchor !== null && input.sessions.length > 0
      ? evaluateLiftWithMode(input.sessions, kind, header.muscle, anchor, comparison)
      : null;
  const now = lift?.now ?? null;
  const scoreParts = formatLiftScoreParts(kind, now?.score ?? null, unit);
  const bestLine = liftBestSetLine(lift, unit);
  const bodyKg =
    kind === 'added'
      ? (storedBodyKg(input.sessions) ?? DEFAULT_BODY_KG)
      : null;
  const addedNote =
    kind === 'added'
      ? addedExplanation(
          bodyKg,
          heaviestSingleAdded(input.sets, input.exercise),
          unit,
        )
      : null;
  const groups = groupLiftWorkouts(input.sets, input.exercise);
  const workoutCount = groups.length;
  const shownGroups =
    input.workoutLimit !== undefined ? groups.slice(0, input.workoutLimit) : groups;
  const workouts = formatLiftWorkouts(shownGroups, kind, unit);
  return {
    header,
    kind,
    anchor,
    comparison,
    lift,
    scoreTitle: scoreTitleForKind(kind),
    scoreValue: scoreParts.value,
    scoreUnit: scoreParts.unit,
    changeLine: lift ? liftChangeLine(lift, comparison, unit) : '',
    bestSetLine: bestLine?.text ?? null,
    bestSetLineDot: bestLine?.showBestEverDot ?? false,
    addedNote,
    heaviestTiles: buildHeaviestTiles(input.sets, input.exercise, kind, unit),
    heaviestSubtitle: heaviestTilesSubtitle(kind),
    workouts,
    recentWorkouts: workouts.slice(0, 4),
    workoutsLinkLabel: `All ${formatCount(workoutCount)} ${
      workoutCount === 1 ? 'workout' : 'workouts'
    }`,
    recentComparison: buildLiftRecentComparison({
      sessions: input.sessions,
      sets: input.sets,
      exercise: input.exercise,
      kind,
      unit,
    }),
  };
}

export interface LiftChartPoint {
  workout: string;
  date: string;
  score: number;
  x: number;
  y: number;
  session: LiftSession;
}

export interface LiftChartGridLine {
  label: string;
  y: number;
  labelY: number;
}

export interface LiftChartXLabel {
  x: number;
  label: string;
  anchor: 'start' | 'middle' | 'end';
}

export interface LiftChartModel {
  range: StrengthRange;
  start: string;
  end: string;
  path: string;
  dotsPath: string;
  dots: LiftChartPoint[];
  grid: LiftChartGridLine[];
  bestEver: { x: number; y: number; date: string; score: number } | null;
  xLabels: LiftChartXLabel[];
  aria: string;
}

export interface LiftChartInput {
  sessions: readonly LiftSession[];
  kind: LiftKind;
  anchor: string;
  range: StrengthRange;
  name: string;
  changeLine: string;
  unit?: WeightDisplayUnit;
}

function niceStep(raw: number): number {
  const value = Math.max(Number.isFinite(raw) ? raw : 1, 1e-6);
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const norm = value / magnitude;
  let factor: number;
  if (norm <= 1) factor = 1;
  else if (norm <= 2) factor = 2;
  else if (norm <= 2.5) factor = 2.5;
  else if (norm <= 5) factor = 5;
  else factor = 10;
  return factor * magnitude;
}

function rangePhrase(range: StrengthRange): string {
  if (range === '3M') return 'the last 3 months';
  if (range === '1Y') return 'the last year';
  return 'all time';
}

function axisLabel(value: number, kind: LiftKind, unit: WeightDisplayUnit): string {
  if (kind === 'weight') return formatLoggedDisplay(value, unit);
  if (kind === 'added') return `+${formatLoggedDisplay(value, unit)}`;
  return formatLoggedKg(value);
}

function xLabelDate(start: string, end: string, spanDays: number, fraction: number): string {
  const offset = Math.round(spanDays * fraction);
  return addDaysKey(start, offset);
}

function xLabelText(date: string, range: StrengthRange): string {
  const d = parseDateKey(date);
  if (range === 'All') return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  return MONTHS[d.getMonth()];
}

/** X8 SVG geometry: workout dots, gaps, ink steps, grid and the best-ever dot. */
export function buildLiftChart(input: LiftChartInput): LiftChartModel | null {
  if (input.sessions.length === 0) return null;
  const sorted = sortLiftSessions(input.sessions);
  const end = input.anchor;
  const rawStart =
    input.range === 'All' ? sorted[0].date : rangeStartDate(end, input.range);
  if (rawStart === null || rawStart > end) return null;
  const start = rawStart;
  const line = liftStrengthLineSorted(sorted, start, end);
  const dotsSessions = sorted.filter((session) => {
    if (session.date < start || session.date > end) return false;
    return session.score !== null && Number.isFinite(session.score) && session.score > 0;
  });
  const values: number[] = [];
  for (const session of dotsSessions) values.push(session.score as number);
  for (const point of line) {
    if (point.value !== null) values.push(point.value);
  }
  if (values.length === 0) values.push(0);
  let min = values[0];
  let max = values[0];
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const span = max - min;
  const step = niceStep(span > 0 ? span / 3 : Math.max(Math.abs(max) * 0.1, 1));
  const pad = step * 0.5;
  const lo = min - pad;
  const hi = max + pad;
  const spanDays = Math.max(0, daysBetween(start, end));
  const xFor = (date: string) =>
    spanDays <= 0 ? 143 : 4 + (daysBetween(start, date) / spanDays) * 278;
  const yFor = (value: number) => 8 + ((hi - value) / (hi - lo)) * 162;

  let path = '';
  let pen = false;
  for (const point of line) {
    if (point.value === null) {
      pen = false;
      continue;
    }
    const x = xFor(point.date).toFixed(1);
    const y = yFor(point.value).toFixed(1);
    path += `${pen ? 'L' : 'M'}${x} ${y}`;
    pen = true;
  }

  const dots: LiftChartPoint[] = dotsSessions.map((session) => ({
    workout: session.workout,
    date: session.date,
    score: session.score as number,
    x: xFor(session.date),
    y: yFor(session.score as number),
    session,
  }));
  // One filled circle per workout: same 6 px dot, far cheaper to draw than
  // hundreds of zero-length round-capped strokes on first paint.
  const dotsPath = dots
    .map(
      (dot) =>
        `M${(dot.x - 3).toFixed(1)} ${dot.y.toFixed(1)}a3 3 0 1 0 6 0a3 3 0 1 0-6 0`,
    )
    .join('');

  const gridValues: number[] = [];
  const from = Math.ceil((min - step * 0.45) / step) * step;
  const to = Math.floor((max + step * 0.45) / step) * step;
  for (let value = to; value >= from - 1e-9; value -= step) {
    gridValues.push(Math.round(value * 1000) / 1000);
  }
  const grid: LiftChartGridLine[] = gridValues.map((value) => {
    const y = yFor(value);
    return {
      label: axisLabel(value, input.kind, input.unit ?? 'kg'),
      y,
      labelY: y + 4,
    };
  });

  const ever = bestEverSorted(sorted);
  const now = bestOf90AtSorted(sorted, end);
  let bestEverDot: LiftChartModel['bestEver'] = null;
  if (
    ever &&
    ever.score !== null &&
    isAtBestEver(now, ever) &&
    ever.date >= start &&
    ever.date <= end
  ) {
    bestEverDot = {
      x: xFor(ever.date),
      y: yFor(ever.score),
      date: ever.date,
      score: ever.score,
    };
  }

  const thirds = [0, 1 / 3, 2 / 3, 1];
  const xLabels: LiftChartXLabel[] = thirds.map((fraction, index) => {
    const date =
      index === 0 ? start : index === 3 ? end : xLabelDate(start, end, spanDays, fraction);
    const anchor: LiftChartXLabel['anchor'] =
      index === 0 ? 'start' : index === 3 ? 'end' : 'middle';
    return {
      x: index === 0 ? 4 : index === 3 ? 282 : xFor(date),
      label: xLabelText(date, input.range),
      anchor,
    };
  });

  return {
    range: input.range,
    start,
    end,
    path,
    dotsPath,
    dots,
    grid,
    bestEver: bestEverDot,
    xLabels,
    aria: `${input.name} over ${rangePhrase(input.range)}. ${input.changeLine}`.trim(),
  };
}

export interface LiftChartPill {
  text: string;
  dateLabel: string;
  setText: string;
  scoreText: string;
}

/** Ink pill shown while dragging the chart: "30 Nov · 70 kg × 9 · 91 kg". */
export function liftChartPill(
  kind: LiftKind,
  point: LiftChartPoint,
  unit: WeightDisplayUnit = 'kg',
): LiftChartPill {
  const session = point.session;
  const dateLabel = formatShortDate(point.date);
  const setText = formatBestSet(
    kind,
    session.weightKg,
    session.reps,
    session.seconds,
    unit,
  );
  const scoreText =
    kind === 'weight'
      ? `${formatHalfDisplay(point.score, unit)} ${unit}`
      : kind === 'added'
        ? `+${formatHalfDisplay(point.score, unit)} ${unit}`
        : kind === 'reps'
          ? `${Math.round(point.score)} ${Math.round(point.score) === 1 ? 'rep' : 'reps'}`
          : `${Math.round(point.score)} s`;
  return {
    dateLabel,
    setText,
    scoreText,
    text: `${dateLabel} · ${setText} · ${scoreText}`,
  };
}

/** Closest workout dot to an x position in viewBox coordinates. */
export function nearestLiftDotIndex(
  dots: readonly LiftChartPoint[],
  viewX: number,
): number | null {
  if (dots.length === 0) return null;
  let best = 0;
  let bestDistance = Math.abs(dots[0].x - viewX);
  for (let i = 1; i < dots.length; i++) {
    const distance = Math.abs(dots[i].x - viewX);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}
