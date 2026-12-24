import { addDaysKey } from '../dates';
import { buildTrendSeries, trendOnDate } from '../coach/trend';
import type { WeightEntry } from '../weight';
import { lineValueOnDate } from './line';
import {
  bestOf90AtSorted,
  classifyStrengthChange,
  groupLiftSessions,
  sortLiftSessions,
  THRESHOLD_EPS,
} from './metrics';
import type {
  LiftChangeDirection,
  LiftKind,
  LiftSession,
  StrengthDirection,
  StrengthLinePoint,
  WeightDirection,
} from './types';

export const WEIGHT_CHANGE_THRESHOLD = 0.01;

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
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

/** Weight trend moves at 1%: within ±1% is same weight (boundary inclusive). */
export function weightDirectionForChange(pct: number): WeightDirection {
  if (pct < -WEIGHT_CHANGE_THRESHOLD - THRESHOLD_EPS) return 'lighter';
  if (pct > WEIGHT_CHANGE_THRESHOLD + THRESHOLD_EPS) return 'heavier';
  return 'same';
}

/** Strength moves at 2.5%: within ±2.5% is level (boundary inclusive). */
export function strengthDirectionForChange(pct: number): StrengthDirection {
  const direction = classifyStrengthChange(pct);
  if (direction === 'up') return 'stronger';
  if (direction === 'down') return 'weaker';
  return 'level';
}

export function sentenceTitle(
  weightDirection: WeightDirection,
  strengthDirection: StrengthDirection,
): string {
  switch (weightDirection) {
    case 'lighter':
      if (strengthDirection === 'stronger') return 'Lighter and stronger';
      if (strengthDirection === 'level') return 'Lighter, just as strong';
      return 'Lighter, a bit weaker';
    case 'same':
      if (strengthDirection === 'stronger') return 'Same weight, stronger';
      if (strengthDirection === 'level') return 'Holding steady';
      return 'Same weight, a bit weaker';
    case 'heavier':
      if (strengthDirection === 'stronger') return 'Heavier and stronger';
      if (strengthDirection === 'level') return 'Heavier, just as strong';
      return 'Heavier, a bit weaker';
  }
}

export interface StrengthWeightLiftBreakdown {
  exercise: string;
  kind: LiftKind;
  firstBest: LiftSession;
  lastBest: LiftSession;
  firstScore: number;
  lastScore: number;
  change: number;
  direction: LiftChangeDirection;
  /** Whole percent from the unrounded change. */
  percent: number;
}

export interface StrengthWeightSentence {
  firstSharedDate: string;
  lastSharedDate: string;
  weightTrendStartKg: number;
  weightTrendEndKg: number;
  weightChangeKg: number;
  weightChangePct: number;
  weightDirection: WeightDirection;
  strengthLineStart: number;
  strengthLineEnd: number;
  strengthChangePct: number;
  strengthDirection: StrengthDirection;
  title: string;
  lifts: StrengthWeightLiftBreakdown[];
}

export interface StrengthWeightSentenceParams {
  line: readonly StrengthLinePoint[];
  anchor: string;
  weights: readonly WeightEntry[];
  headlineLifts: readonly string[];
  sessionsByExercise?: ReadonlyMap<string, readonly LiftSession[]>;
  sessions?: readonly LiftSession[];
  /** First actual weigh-in inside the selected range; earlier history still smooths the trend. */
  weightCoverageStart?: string;
}

function roundedWholePercent(change: number): number {
  const value = Math.round(change * 100);
  return value === 0 ? 0 : value;
}

/**
 * X10/X5: the Strength and weight sentence over the days in the range that have
 * both a strength line and weigh-ins. Strength uses the chart line without
 * restarting it at the first shared day; the lift breakdown uses each lift's
 * best of 90 days on the two shared days.
 */
export function buildStrengthWeightSentence(
  params: StrengthWeightSentenceParams,
): StrengthWeightSentence | null {
  const { line, anchor, weights, headlineLifts } = params;
  if (line.length === 0) return null;
  const names = uniqueNames(headlineLifts);
  if (names.length === 0) return null;
  const trendSeries = buildTrendSeries([...weights], anchor);
  if (trendSeries.length === 0) return null;

  let cursor = line[0].date > trendSeries[0].date ? line[0].date : trendSeries[0].date;
  if (params.weightCoverageStart && params.weightCoverageStart > cursor) {
    cursor = params.weightCoverageStart;
  }
  let firstSharedDate: string | null = null;
  let lastSharedDate: string | null = null;
  let lineStart: number | null = null;
  let lineEnd: number | null = null;
  let trendStart: number | null = null;
  let trendEnd: number | null = null;

  while (cursor <= anchor) {
    const lineValue = lineValueOnDate(line, cursor);
    if (lineValue !== null) {
      const trendValue = trendOnDate(trendSeries, cursor);
      if (trendValue !== null) {
        if (firstSharedDate === null) {
          firstSharedDate = cursor;
          lineStart = lineValue;
          trendStart = trendValue;
        }
        lastSharedDate = cursor;
        lineEnd = lineValue;
        trendEnd = trendValue;
      }
    }
    cursor = addDaysKey(cursor, 1);
  }

  if (
    firstSharedDate === null ||
    lastSharedDate === null ||
    lineStart === null ||
    lineEnd === null ||
    trendStart === null ||
    trendEnd === null
  ) {
    return null;
  }
  if (1 + lineStart === 0) return null;

  const sessionsMap =
    params.sessionsByExercise ?? groupLiftSessions(params.sessions ?? []);
  const sortedByLift = new Map<string, LiftSession[]>();
  for (const name of names) {
    sortedByLift.set(name, sortLiftSessions(sessionsMap.get(name) ?? []));
  }

  const liftRows: StrengthWeightLiftBreakdown[] = [];
  for (const name of names.slice().sort(compareText)) {
    const list = sortedByLift.get(name) ?? [];
    const firstBest = bestOf90AtSorted(list, firstSharedDate);
    const lastBest = bestOf90AtSorted(list, lastSharedDate);
    if (!firstBest || !lastBest) return null;
    const firstScore = firstBest.score as number;
    const lastScore = lastBest.score as number;
    if (firstScore === 0) return null;
    const change = lastScore / firstScore - 1;
    liftRows.push({
      exercise: name,
      kind: firstBest.kind,
      firstBest,
      lastBest,
      firstScore,
      lastScore,
      change,
      direction: classifyStrengthChange(change),
      percent: roundedWholePercent(change),
    });
  }

  const weightChangeKg = trendEnd - trendStart;
  const weightChangePct = trendStart !== 0 ? trendEnd / trendStart - 1 : 0;
  const weightDirection = weightDirectionForChange(weightChangePct);
  const strengthChangePct = (1 + lineEnd) / (1 + lineStart) - 1;
  const strengthDirection = strengthDirectionForChange(strengthChangePct);

  return {
    firstSharedDate,
    lastSharedDate,
    weightTrendStartKg: trendStart,
    weightTrendEndKg: trendEnd,
    weightChangeKg,
    weightChangePct,
    weightDirection,
    strengthLineStart: lineStart,
    strengthLineEnd: lineEnd,
    strengthChangePct,
    strengthDirection,
    title: sentenceTitle(weightDirection, strengthDirection),
    lifts: liftRows,
  };
}
