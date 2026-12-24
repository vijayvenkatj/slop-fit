import {
  addDaysKey,
  daysBetween,
  formatDateWithYear,
  formatShortDate,
  MONTHS,
  parseDateKey,
} from '../dates';
import { kgToDisplay, type WeightDisplayUnit } from '../weight';
import { formatCount } from './import';
import {
  liftStrengthLineSorted,
  rangeStartDate,
  strengthIndexLine,
  strengthStartLine,
  strengthYearLinesSorted,
} from './line';
import { buildTrainingLoad } from './load';
import {
  analyzeStrength,
  bestOf90AtSorted,
  earliestWorkoutDate,
  firstComparisonDate,
  type LiftMetrics,
  type NewBest,
} from './metrics';
import type {
  LiftKind,
  LiftPreferences,
  LiftSession,
  StrengthComparisonMode,
  StrengthLinePoint,
  StrengthSummary,
} from './types';

export const FRESH_STRENGTH_DAYS = 14;
export const HEADLINE_CHART_WIDTH = 318;
export const HEADLINE_CHART_HEIGHT = 112;
export const SPARKLINE_WIDTH = 84;
export const SPARKLINE_HEIGHT = 36;

export function summarizeStoredSessions(
  sessions: readonly LiftSession[],
): StrengthSummary {
  const kinds: Record<string, LiftKind> = {};
  for (const session of sessions) {
    if (Object.prototype.hasOwnProperty.call(kinds, session.exercise)) continue;
    Object.defineProperty(kinds, session.exercise, {
      value: session.kind,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { kinds, sessions: sessions as LiftSession[] };
}

export function splitExerciseName(exercise: string): {
  name: string;
  bracket: string | null;
} {
  const match = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(exercise);
  if (match && match[1].trim()) {
    return {
      name: match[1].trim(),
      bracket: match[2].trim() || null,
    };
  }
  return { name: exercise, bracket: null };
}

/** kg on screen is rounded to the nearest 0.5; a trailing .0 is dropped. */
export function roundToHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

export function formatHalfKg(value: number): string {
  const rounded = roundToHalf(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** kg converted to the display unit, rounded to the nearest 0.5, trailing .0 dropped. */
export function formatHalfDisplay(kg: number, unit: WeightDisplayUnit = 'kg'): string {
  return formatHalfKg(kgToDisplay(kg, unit));
}

/** Logged weights are shown exactly as logged, with no trailing zeros. */
export function formatLoggedKg(value: number): string {
  const trimmed = Math.round(value * 100) / 100;
  return Object.is(trimmed, -0) ? '0' : String(trimmed);
}

/** Logged weights convert to lb with one decimal; kg stays exactly as logged. */
export function formatLoggedDisplay(kg: number, unit: WeightDisplayUnit = 'kg'): string {
  if (unit === 'kg') return formatLoggedKg(kg);
  const trimmed = Math.round(kgToDisplay(kg, unit) * 10) / 10;
  return Object.is(trimmed, -0) ? '0' : String(trimmed);
}

/** Whole/one-decimal display value for body weight bounds and axes. */
export function formatAxisDisplay(kg: number, unit: WeightDisplayUnit = 'kg'): string {
  const display = kgToDisplay(kg, unit);
  const rounded = Math.round(display * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Whole percent from the unrounded value, with symmetric halves. */
export function roundedPercentPoints(change: number): number {
  const points = change * 100;
  const rounded = Math.round(Math.abs(points)) * Math.sign(points);
  return rounded === 0 ? 0 : rounded;
}

export function formatSignedPercent(change: number): string {
  const points = roundedPercentPoints(change);
  if (points === 0) return '0%';
  return `${points > 0 ? '+' : '−'}${Math.abs(points)}%`;
}

export function formatHeadlinePercent(change: number): string {
  const points = roundedPercentPoints(change);
  if (points === 0) return '0%';
  return `${points > 0 ? '' : '−'}${Math.abs(points)}%`;
}

export function formatSignedDisplayKg(
  diffKg: number,
  unit: WeightDisplayUnit = 'kg',
): string {
  const rounded = roundToHalf(kgToDisplay(diffKg, unit));
  if (rounded === 0) return `0 ${unit}`;
  const value = Math.abs(rounded);
  return `${rounded > 0 ? '+' : '−'}${Number.isInteger(value) ? String(value) : value.toFixed(1)} ${unit}`;
}

export function formatSignedKg(diff: number): string {
  return formatSignedDisplayKg(diff, 'kg');
}

function repsText(reps: number): string {
  const rounded = Math.round(reps);
  return `${rounded} ${rounded === 1 ? 'rep' : 'reps'}`;
}

export function formatScoreValue(
  kind: LiftKind,
  score: number | null,
  unit: WeightDisplayUnit = 'kg',
): string {
  if (score === null || !Number.isFinite(score)) return '—';
  if (kind === 'weight') return `${formatHalfDisplay(score, unit)} ${unit}`;
  if (kind === 'added') return `+${formatHalfDisplay(score, unit)} ${unit}`;
  if (kind === 'reps') return repsText(score);
  return `${Math.round(score)} s`;
}

export function formatBestSet(
  kind: LiftKind,
  weightKg: number | null,
  reps: number | null,
  seconds: number | null,
  unit: WeightDisplayUnit = 'kg',
): string {
  if (kind === 'weight') {
    if (weightKg === null || reps === null) return '—';
    return `${formatLoggedDisplay(weightKg, unit)} ${unit} × ${Math.round(reps)}`;
  }
  if (kind === 'added') {
    if (reps === null) return '—';
    const added = weightKg ?? 0;
    return `+${formatLoggedDisplay(added, unit)} ${unit} × ${Math.round(reps)}`;
  }
  if (kind === 'reps') {
    return reps === null ? '—' : repsText(reps);
  }
  return seconds === null ? '—' : `${Math.round(seconds)} s`;
}

function formatSignedCount(diff: number, unit: string): string {
  const rounded = Math.round(diff);
  if (rounded === 0) return `0 ${unit}`;
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)} ${unit}`;
}

export function formatLiftChange(
  lift: LiftMetrics,
  unit: WeightDisplayUnit = 'kg',
): string {
  if (lift.change === null) {
    if (lift.status === 'new') return 'New';
    if (lift.status === 'stopped') return 'Stopped';
    return '—';
  }
  const baseline = lift.baseline !== undefined ? lift.baseline : lift.yearAgo;
  if (lift.kind === 'added' && lift.now && baseline) {
    return formatSignedDisplayKg(
      (lift.now.score as number) - (baseline.score as number),
      unit,
    );
  }
  if (lift.kind === 'reps' && lift.now && baseline) {
    const diff = Math.round(
      (lift.now.score as number) - (baseline.score as number),
    );
    const unit = Math.abs(diff) === 1 ? 'rep' : 'reps';
    return formatSignedCount(diff, unit);
  }
  if (lift.kind === 'time' && lift.now && baseline) {
    const diff = Math.round(
      (lift.now.score as number) - (baseline.score as number),
    );
    return formatSignedCount(diff, 's');
  }
  return formatSignedPercent(lift.change);
}

const SHORT_HEADLINE_NAMES: Record<string, string> = {
  'Bench Press': 'bench',
  Squat: 'squat',
  'Bent Over Row': 'row',
  'Pull Up': 'pull-up',
  'Overhead Press': 'overhead press',
};

export function headlineShortName(exercise: string): string {
  const { name } = splitExerciseName(exercise);
  return SHORT_HEADLINE_NAMES[name] ?? name.toLowerCase();
}

function joinWords(words: readonly string[]): string {
  if (words.length === 0) return '';
  if (words.length === 1) return words[0];
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export function headlineCaption(
  headlineLifts: readonly string[],
  comparison: StrengthComparisonMode = 'year',
): string {
  const words = headlineLifts.map(headlineShortName);
  const baseline =
    comparison === 'start'
      ? 'your first 90 days'
      : 'the same 90 days a year ago';
  return `The middle result of ${joinWords(words)}. Your best of the last 90 days against ${baseline}.`;
}

export function formatMonthYear(date: string): string {
  const d = parseDateKey(date);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function round1(value: number): string {
  return value.toFixed(1);
}

export interface StrengthChartModel {
  path: string;
  baseline: string;
  topLabel: string;
  topLabelY: number;
  zeroLabelY: number;
  bottomLabel: string | null;
  bottomLabelY: number | null;
  leftLabel: string;
  rightLabel: string;
  aria: string;
}

export interface HeadlineChartOptions {
  period?: 'year' | 'start';
}

/** Headline step chart geometry copied from the v4-strength board. */
export function buildHeadlineChartModel(
  line: readonly StrengthLinePoint[],
  start: string,
  anchor: string,
  options: HeadlineChartOptions = {},
): StrengthChartModel {
  let maxValue = 0;
  let minValue = 0;
  for (const point of line) {
    if (point.value === null) continue;
    if (point.value > maxValue) maxValue = point.value;
    if (point.value < minValue) minValue = point.value;
  }
  const posMax = maxValue > 0 ? maxValue : 1;
  const negMax = minValue < 0 ? -minValue : 1;
  const span = Math.max(1, daysBetween(start, anchor));
  const xFor = (date: string) => 2 + (daysBetween(start, date) / span) * 282;
  const yFor = (value: number) =>
    value >= 0
      ? 84 - (value / posMax) * 72
      : 84 + (-value / negMax) * 22;
  let path = '';
  let pen = false;
  for (const point of line) {
    if (point.value === null) {
      pen = false;
      continue;
    }
    path += `${pen ? 'L' : 'M'}${round1(xFor(point.date))} ${round1(yFor(point.value))}`;
    pen = true;
  }
  const first = line.find((point) => point.value !== null);
  const last = [...line].reverse().find((point) => point.value !== null);
  const endValue = last?.value ?? 0;
  const endPct = Math.abs(roundedPercentPoints(endValue));
  const direction = endValue > 0 ? 'up' : endValue < 0 ? 'down' : 'level';
  const period = options.period === 'start' ? 'since you started' : 'over the last year';
  return {
    path,
    baseline: `M0 ${round1(yFor(0))}H286`,
    topLabel: maxValue > 0 ? `+${Math.round(maxValue * 100)}%` : '',
    topLabelY: yFor(posMax) + 4,
    zeroLabelY: yFor(0) + 4,
    bottomLabel:
      minValue < 0
        ? `−${Math.abs(Math.round(negMax * 100))}%`
        : null,
    bottomLabelY: minValue < 0 ? yFor(minValue) + 4 : null,
    leftLabel: formatMonthYear(first?.date ?? start),
    rightLabel: formatMonthYear(anchor),
    aria: `Strength ${period}, from 0 to ${endPct}% ${direction}`,
  };
}

export interface SparklineModel {
  path: string;
  end: { x: number; y: number } | null;
}

export function buildSparklineModel(
  line: readonly StrengthLinePoint[],
  start: string,
  anchor: string,
): SparklineModel {
  const values = line
    .map((point) => point.value)
    .filter((value): value is number => value !== null);
  if (values.length === 0) return { path: '', end: null };
  let min = values[0];
  let max = values[0];
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const range = max - min || 1;
  const span = Math.max(1, daysBetween(start, anchor));
  let path = '';
  let pen = false;
  let end: { x: number; y: number } | null = null;
  for (const point of line) {
    if (point.value === null) {
      pen = false;
      continue;
    }
    const x = 2 + (daysBetween(start, point.date) / span) * 76;
    const y = 31 - ((point.value - min) / range) * 26;
    path += `${pen ? 'L' : 'M'}${round1(x)} ${round1(y)}`;
    pen = true;
    end = { x, y };
  }
  return { path, end };
}

export interface StrengthFreshness {
  text: string;
  isOld: boolean;
}

/** Fresh file line, or the import link when the file is more than 14 days old. */
export function strengthFreshness(
  anchor: string,
  workoutCount: number,
  today: string,
): StrengthFreshness {
  const isOld = daysBetween(anchor, today) > FRESH_STRENGTH_DAYS;
  if (isOld) {
    return {
      text: `Workouts up to ${formatShortDate(anchor)}. Import a newer file`,
      isOld: true,
    };
  }
  return {
    text: `Workouts up to ${formatDateWithYear(anchor)}. ${formatCount(workoutCount)} in total.`,
    isOld: false,
  };
}

export interface StrengthMainRow {
  exercise: string;
  name: string;
  bestSet: string;
  scoreText: string;
  changeText: string;
  atBestEver: boolean;
  spark: SparklineModel;
  aria: string;
}

export interface StrengthNewBestRow {
  exercise: string;
  name: string;
  detail: string;
  value: string;
  date: string;
  aria: string;
}

export interface StrengthAllLifts {
  up: number;
  level: number;
  down: number;
  newCount: number;
  compared: number;
  fraction: number;
  headline: string;
  aria: string;
}

export interface StrengthOverview {
  anchor: string;
  workoutCount: number;
  comparison: StrengthComparisonMode;
  firstComparisonDate: string | null;
  headline: number | null;
  headlineText: string;
  headlineWord: string;
  headlineCaption: string;
  headlineAria: string | null;
  headlineChart: StrengthChartModel | null;
  mainRows: StrengthMainRow[];
  atBestEver: boolean;
  newBestsCount: number;
  newBestsCountLabel: string;
  newBestRows: StrengthNewBestRow[];
  allLifts: StrengthAllLifts;
  trainingLoadAverage: string;
  trainingLoadAria: string;
  freshness: StrengthFreshness;
}

export interface StrengthOverviewInput {
  workoutCount: number;
  anchor: string | null;
  firstWorkout?: string | null;
  sessions: readonly LiftSession[];
  prefs: readonly LiftPreferences[];
  unit?: WeightDisplayUnit;
}

export interface StrengthOverviewOptions {
  today?: string;
  unit?: WeightDisplayUnit;
}

function formatNewBestRow(row: NewBest, unit: WeightDisplayUnit): StrengthNewBestRow {
  const { name, bracket } = splitExerciseName(row.exercise);
  const date = formatShortDate(row.date);
  const detail = bracket ? `${bracket} · ${date}` : date;
  const value = formatBestSet(row.kind, row.weightKg, row.reps, row.seconds, unit);
  return {
    exercise: row.exercise,
    name,
    detail,
    value,
    date: row.date,
    aria: `New best ${name}, ${detail}, ${value}`,
  };
}

function lastStoppedBest(sessions: readonly LiftSession[]): LiftSession | null {
  for (let i = sessions.length - 1; i >= 0; i--) {
    const score = sessions[i].score;
    if (score === null || !Number.isFinite(score) || score <= 0) continue;
    return bestOf90AtSorted(sessions, sessions[i].date);
  }
  return null;
}

export function buildStrengthOverview(
  input: StrengthOverviewInput,
  options: StrengthOverviewOptions = {},
): StrengthOverview | null {
  if (!input.anchor) return null;
  const anchor = input.anchor;
  const summary = summarizeStoredSessions(input.sessions);
  const firstWorkout =
    input.firstWorkout !== undefined
      ? input.firstWorkout
      : earliestWorkoutDate(summary.sessions);
  const analysis = analyzeStrength(summary, {
    anchor,
    prefs: input.prefs,
    firstWorkout,
  });
  const comparison = analysis.comparison;
  const unit = options.unit ?? input.unit ?? 'kg';
  const firstCompare = analysis.firstComparisonDate;
  const sessionsByExercise = analysis.sessionsByExercise;

  const liftByName = new Map(analysis.lifts.map((lift) => [lift.exercise, lift]));
  const mainRows: StrengthMainRow[] = [];
  const yearLines =
    comparison === 'year'
      ? strengthYearLinesSorted({
          sessionsByExercise,
          mainLifts: analysis.mainLifts,
          headlineLifts: analysis.headlineLifts,
          anchor,
        })
      : null;
  for (const exercise of analysis.mainLifts) {
    const lift = liftByName.get(exercise);
    if (!lift) continue;
    const sessions = sessionsByExercise.get(exercise) ?? [];
    const lineStart =
      comparison === 'year'
        ? (rangeStartDate(anchor, '1Y') as string)
        : (sessions[0]?.date ?? anchor);
    const line =
      yearLines?.mainLines.get(exercise) ??
      liftStrengthLineSorted(sessions, lineStart, anchor);
    const spark = buildSparklineModel(line, lineStart, anchor);
    const { name } = splitExerciseName(lift.exercise);
    const stopped = lift.status === 'stopped';
    const display = stopped ? lastStoppedBest(sessions) : lift.now;
    const bestSet = display
      ? formatBestSet(lift.kind, display.weightKg, display.reps, display.seconds, unit)
      : '—';
    const scoreText = display ? formatScoreValue(lift.kind, display.score, unit) : '—';
    let changeText = formatLiftChange(lift, unit);
    if (comparison === 'waiting' && !stopped) changeText = '';
    const atBestEver = !stopped && lift.atBestEver && spark.end !== null;
    let aria: string;
    if (comparison === 'waiting') {
      aria =
        stopped || !firstCompare
          ? `${name}, last best ${scoreText}, Stopped`
          : `${name}, ${scoreText}, first comparison ${formatDateWithYear(firstCompare)}`;
    } else if (stopped) {
      aria = `${name}, last best ${scoreText}, Stopped`;
    } else if (lift.change === null) {
      aria = `${name}, ${scoreText}, New in the last 90 days`;
    } else {
      const baselineWord =
        comparison === 'start' ? 'since you started' : 'in a year';
      aria = `${name}, ${scoreText}, ${changeText} ${baselineWord}${
        atBestEver ? ', best ever' : ''
      }`;
    }
    mainRows.push({
      exercise: lift.exercise,
      name,
      bestSet,
      scoreText,
      changeText,
      atBestEver,
      spark,
      aria,
    });
  }

  const headline = analysis.headline;
  const headlineText = headline === null ? '' : formatHeadlinePercent(headline);
  const headlineWord =
    headline === null
      ? ''
      : headline > 0
        ? comparison === 'start'
          ? 'stronger than when you started'
          : 'stronger than a year ago'
        : headline < 0
          ? comparison === 'start'
            ? 'weaker than when you started'
            : 'weaker than a year ago'
          : comparison === 'start'
            ? 'level with when you started'
            : 'level with a year ago';
  const yearLine =
    comparison === 'year' && analysis.headlineLifts.length > 0
      ? (yearLines?.indexLine ??
        strengthIndexLine({
          sessionsByExercise,
          headlineLifts: analysis.headlineLifts,
          range: '1Y',
          anchor,
          assumeSorted: true,
        }))
      : [];
  const startLine =
    comparison === 'start' && analysis.headlineLifts.length > 0
      ? strengthStartLine({
          sessionsByExercise,
          headlineLifts: analysis.headlineLifts,
          anchor,
          assumeSorted: true,
        })
      : [];
  const chartLine = comparison === 'start' ? startLine : yearLine;
  const chartStart =
    comparison === 'start'
      ? (chartLine[0]?.date ?? firstWorkout ?? anchor)
      : (rangeStartDate(anchor, '1Y') as string);
  const headlineChart =
    headline !== null && chartLine.length > 0
      ? buildHeadlineChartModel(chartLine, chartStart, anchor, {
          period: comparison === 'start' ? 'start' : 'year',
        })
      : null;
  const headlineAria =
    headline !== null && headlineChart !== null
      ? `${Math.abs(roundedPercentPoints(headline))}% ${headlineWord}. Open strength and weight`
      : null;

  const newBestRows = analysis.newBests.slice(0, 3).map((row) => formatNewBestRow(row, unit));
  const newBestsCount = analysis.newBests.length;
  const newBestsCountLabel = `${newBestsCount} ${
    newBestsCount === 1 ? 'lift' : 'lifts'
  } in 90 days`;

  const { up, level, down, new: newCount } = analysis.groups;
  const compared = comparison === 'waiting' ? 0 : up + level + down;
  const allLiftsHeadline =
    comparison === 'waiting' && firstCompare
      ? `First comparison ${formatDateWithYear(firstCompare)}`
      : compared > 0
        ? comparison === 'start'
          ? `${up} of ${compared} are up since you started`
          : `${up} of ${compared} are up on a year ago`
        : 'No lifts to compare yet';
  const allLifts: StrengthAllLifts = {
    up,
    level,
    down,
    newCount,
    compared,
    fraction: compared > 0 ? up / compared : 0,
    headline: allLiftsHeadline,
    aria: `All lifts. ${allLiftsHeadline}`,
  };

  const load = buildTrainingLoad(summary.sessions, { anchor, prefs: input.prefs });
  const trainingLoadAverage = String(Math.round(load?.averageSetsPerWeek ?? 0));

  return {
    anchor,
    workoutCount: input.workoutCount,
    comparison,
    firstComparisonDate: firstCompare,
    headline,
    headlineText,
    headlineWord,
    headlineCaption:
      headline === null
        ? firstCompare
          ? `First comparison ${formatDateWithYear(firstCompare)}.`
          : ''
        : headlineCaption(analysis.headlineLifts, comparison),
    headlineAria,
    headlineChart,
    mainRows,
    atBestEver: mainRows.some((row) => row.atBestEver),
    newBestsCount,
    newBestsCountLabel,
    newBestRows,
    allLifts,
    trainingLoadAverage,
    trainingLoadAria: `Training load. ${trainingLoadAverage} working sets a week, average of 12 weeks`,
    freshness: strengthFreshness(anchor, input.workoutCount, options.today ?? anchor),
  };
}
