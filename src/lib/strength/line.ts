import { addDaysKey, dateKey, parseDateKey } from '../dates';
import {
  BEST_WINDOW_DAYS,
  bestOf90AtSorted,
  bestOf90AtSortedFromDate,
  first90DaysSorted,
  median,
  SCORE_EPS,
  sortLiftSessions,
} from './metrics';
import type { LiftSession, StrengthLinePoint, StrengthRange } from './types';

export const RANGE_DAYS: Record<Exclude<StrengthRange, 'All'>, number> = {
  '3M': 90,
  '1Y': 365,
};

export const LINE_VALUE_EPS = 1e-12;

export function sameLineValue(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) <= LINE_VALUE_EPS;
}

/** Range first day; null for All (resolved from the first day every headline lift has a best). */
export function rangeStartDate(anchor: string, range: StrengthRange): string | null {
  if (range === 'All') return null;
  return addDaysKey(anchor, -RANGE_DAYS[range]);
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

/**
 * Keep only step corners: first/last, days where the value changes, and the day
 * before each change. Null entries mark the edges of a gap, matching the chart's
 * daily line. Values stay unrounded.
 */
export function compressStrengthLine(
  points: readonly StrengthLinePoint[],
): StrengthLinePoint[] {
  if (points.length === 0) return [];
  const out: StrengthLinePoint[] = [];
  const samePoint = (a: StrengthLinePoint, b: StrengthLinePoint): boolean =>
    a.date === b.date && sameLineValue(a.value, b.value);
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const changed = i > 0 && !sameLineValue(point.value, points[i - 1].value);
    if (i === 0 || i === points.length - 1 || changed) {
      if (i > 0 && changed) {
        const previous = points[i - 1];
        if (out.length === 0 || !samePoint(out[out.length - 1], previous)) {
          out.push(previous);
        }
      }
      out.push(point);
    }
  }
  return out;
}

/** Value of a compressed step line on a date; null before it starts or inside a gap. */
export function lineValueOnDate(
  line: readonly StrengthLinePoint[],
  date: string,
): number | null {
  let lo = 0;
  let hi = line.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (line[mid].date <= date) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return null;
  return line[lo - 1].value;
}

function usableScore(session: LiftSession): boolean {
  const score = session.score;
  return score !== null && Number.isFinite(score) && score > 0;
}

/**
 * Daily best of 90 days for one sorted lift over [start, end] in linear time.
 * A monotonic deque matches bestOf90AtSortedFromDate: highest score in
 * (day - 90 days, day], ties to the most recent set (within SCORE_EPS).
 */
function dailyBestOf90Sorted(
  sorted: readonly LiftSession[],
  start: string,
  end: string,
): { date: string; best: LiftSession | null }[] {
  if (start > end) return [];
  const out: { date: string; best: LiftSession | null }[] = [];
  const deque: number[] = [];
  let head = 0;
  let add = 0;
  const cursorDate = parseDateKey(start);
  const windowDate = parseDateKey(start);
  windowDate.setDate(windowDate.getDate() - BEST_WINDOW_DAYS);
  while (true) {
    const cursor = dateKey(cursorDate);
    if (cursor > end) break;
    const windowStart = dateKey(windowDate);
    while (add < sorted.length && sorted[add].date <= cursor) {
      if (usableScore(sorted[add])) {
        const score = sorted[add].score as number;
        while (deque.length > head) {
          const last = sorted[deque[deque.length - 1]];
          if (score >= (last.score as number) - SCORE_EPS) deque.pop();
          else break;
        }
        deque.push(add);
      }
      add++;
    }
    while (head < deque.length && sorted[deque[head]].date <= windowStart) head++;
    if (head === deque.length) {
      deque.length = 0;
      head = 0;
    }
    out.push({
      date: cursor,
      best: head < deque.length ? sorted[deque[head]] : null,
    });
    cursorDate.setDate(cursorDate.getDate() + 1);
    windowDate.setDate(windowDate.getDate() + 1);
  }
  return out;
}

/** Daily best of 90 days for one lift over [start, end], compressed to corners. Sorted input. */
export function liftStrengthLineSorted(
  sorted: readonly LiftSession[],
  start: string,
  end: string,
): StrengthLinePoint[] {
  if (start > end) return [];
  const daily: StrengthLinePoint[] = dailyBestOf90Sorted(sorted, start, end).map((row) => ({
    date: row.date,
    value: row.best ? (row.best.score as number) : null,
  }));
  return compressStrengthLine(daily);
}

/** Daily best of 90 days for one lift over [start, end], compressed to corners. */
export function liftStrengthLine(
  sessions: readonly LiftSession[],
  start: string,
  end: string,
): StrengthLinePoint[] {
  if (start > end) return [];
  return liftStrengthLineSorted(sortLiftSessions(sessions), start, end);
}

function firstAllLiftsDaySorted(
  sortedLists: readonly (readonly LiftSession[])[],
  anchor: string,
): string | null {
  if (sortedLists.length === 0) return null;
  if (sortedLists.some((list) => list.length === 0)) return null;
  let start: string | null = null;
  for (const list of sortedLists) {
    const first = list[0].date;
    if (start === null || first < start) start = first;
  }
  if (start === null || start > anchor) return null;
  const cursorDate = parseDateKey(start);
  const windowDate = parseDateKey(start);
  windowDate.setDate(windowDate.getDate() - BEST_WINDOW_DAYS);
  while (true) {
    const cursor = dateKey(cursorDate);
    if (cursor > anchor) break;
    const windowStart = dateKey(windowDate);
    let allHaveBest = true;
    for (const list of sortedLists) {
      if (!bestOf90AtSortedFromDate(list, cursor, windowStart)) {
        allHaveBest = false;
        break;
      }
    }
    if (allHaveBest) return cursor;
    cursorDate.setDate(cursorDate.getDate() + 1);
    windowDate.setDate(windowDate.getDate() + 1);
  }
  return null;
}

/** First day every headline lift has a best of 90 days. */
export function firstHeadlineLineDate(
  sessionsByExercise: ReadonlyMap<string, readonly LiftSession[]>,
  headlineLifts: readonly string[],
  anchor: string,
): string | null {
  const names = uniqueNames(headlineLifts);
  if (names.length === 0) return null;
  const lists = names.map((name) => sortLiftSessions(sessionsByExercise.get(name) ?? []));
  return firstAllLiftsDaySorted(lists, anchor);
}

export interface StrengthIndexLineOptions {
  sessionsByExercise: ReadonlyMap<string, readonly LiftSession[]>;
  headlineLifts: readonly string[];
  range: StrengthRange;
  anchor: string;
  /** Internal fast path: each exercise list is already sorted. */
  assumeSorted?: boolean;
}

/**
 * Strength line for a range: for each day, median over headline lifts of
 * best of 90 days on that day / best of 90 days on the range's first day - 1.
 * All starts on the first day every headline lift has a value. Gaps stay null.
 */
export function strengthIndexLine(options: StrengthIndexLineOptions): StrengthLinePoint[] {
  const { sessionsByExercise, headlineLifts, range, anchor, assumeSorted } = options;
  const names = uniqueNames(headlineLifts);
  if (names.length === 0) return [];
  const sortedLists = names.map((name) => {
    const list = sessionsByExercise.get(name) ?? [];
    return assumeSorted ? list : sortLiftSessions(list);
  });
  if (sortedLists.some((list) => list.length === 0)) return [];

  let start: string | null;
  if (range === 'All') {
    start = firstAllLiftsDaySorted(sortedLists, anchor);
  } else {
    start = rangeStartDate(anchor, range);
  }
  if (start === null || start > anchor) return [];

  const baselines = sortedLists.map((list) => bestOf90AtSorted(list, start));
  const dailyLists = sortedLists.map((list) => dailyBestOf90Sorted(list, start, anchor));
  const dayCount = dailyLists[0]?.length ?? 0;
  const daily: StrengthLinePoint[] = [];
  for (let day = 0; day < dayCount; day++) {
    let values: number[] | null = [];
    for (let i = 0; i < sortedLists.length; i++) {
      const baseline = baselines[i];
      if (!baseline) {
        values = null;
        break;
      }
      const current = dailyLists[i][day].best;
      if (!current) {
        values = null;
        break;
      }
      values.push(
        (current.score as number) / (baseline.score as number) - 1,
      );
    }
    const value = values === null ? null : median(values);
    daily.push({ date: dailyLists[0][day].date, value });
  }
  return compressStrengthLine(daily);
}

export interface StrengthYearLines {
  mainLines: Map<string, StrengthLinePoint[]>;
  indexLine: StrengthLinePoint[];
}

/**
 * One pass per lift over the last year: main-row lines and the headline index
 * share the same daily 90-day bests instead of rescanning each lift twice.
 * Sorted input.
 */
export function strengthYearLinesSorted(options: {
  sessionsByExercise: ReadonlyMap<string, readonly LiftSession[]>;
  mainLifts: readonly string[];
  headlineLifts: readonly string[];
  anchor: string;
}): StrengthYearLines {
  const { sessionsByExercise, mainLifts, headlineLifts, anchor } = options;
  const start = rangeStartDate(anchor, '1Y');
  const mainLines = new Map<string, StrengthLinePoint[]>();
  const dailyByExercise = new Map<string, { date: string; best: LiftSession | null }[]>();
  const mainNames = uniqueNames(mainLifts);
  if (start !== null) {
    for (const name of mainNames) {
      const daily = dailyBestOf90Sorted(sessionsByExercise.get(name) ?? [], start, anchor);
      dailyByExercise.set(name, daily);
      mainLines.set(
        name,
        compressStrengthLine(
          daily.map((row) => ({
            date: row.date,
            value: row.best ? (row.best.score as number) : null,
          })),
        ),
      );
    }
  }
  const headlineNames = uniqueNames(headlineLifts);
  if (
    start === null ||
    start > anchor ||
    headlineNames.length === 0 ||
    headlineNames.some((name) => (sessionsByExercise.get(name) ?? []).length === 0)
  ) {
    return { mainLines, indexLine: [] };
  }
  const headlineDaily = headlineNames.map((name) => {
    let daily = dailyByExercise.get(name);
    if (!daily) {
      daily = dailyBestOf90Sorted(sessionsByExercise.get(name) ?? [], start, anchor);
      dailyByExercise.set(name, daily);
    }
    return daily;
  });
  const baselines = headlineDaily.map((daily) => daily[0]?.best ?? null);
  const dayCount = headlineDaily[0].length;
  const indexDaily: StrengthLinePoint[] = [];
  for (let day = 0; day < dayCount; day++) {
    let values: number[] | null = [];
    for (let i = 0; i < headlineDaily.length; i++) {
      const baseline = baselines[i];
      const current = headlineDaily[i][day].best;
      if (!baseline || !current) {
        values = null;
        break;
      }
      values.push((current.score as number) / (baseline.score as number) - 1);
    }
    indexDaily.push({
      date: headlineDaily[0][day].date,
      value: values === null ? null : median(values),
    });
  }
  return { mainLines, indexLine: compressStrengthLine(indexDaily) };
}

export interface StrengthStartLineOptions {
  sessionsByExercise: ReadonlyMap<string, readonly LiftSession[]>;
  headlineLifts: readonly string[];
  anchor: string;
  /** Internal fast path: each exercise list is already sorted. */
  assumeSorted?: boolean;
}

/**
 * X12: strength line before a year of data is available. Each day is the median
 * over headline lifts of best of 90 days on that day divided by that lift's
 * first 90-day best, minus 1. Starts on the first day all lifts have a value.
 */
export function strengthStartLine(options: StrengthStartLineOptions): StrengthLinePoint[] {
  const { sessionsByExercise, headlineLifts, anchor, assumeSorted } = options;
  const names = uniqueNames(headlineLifts);
  if (names.length === 0) return [];
  const sortedLists = names.map((name) => {
    const list = sessionsByExercise.get(name) ?? [];
    return assumeSorted ? list : sortLiftSessions(list);
  });
  if (sortedLists.some((list) => list.length === 0)) return [];
  const baselines = sortedLists.map((list) => {
    const first = first90DaysSorted(list);
    const score = first?.score;
    return score !== null && score !== undefined && Number.isFinite(score) && score > 0
      ? score
      : null;
  });
  if (baselines.some((baseline) => baseline === null)) return [];
  const start = firstAllLiftsDaySorted(sortedLists, anchor);
  if (start === null || start > anchor) return [];
  const dailyLists = sortedLists.map((list) => dailyBestOf90Sorted(list, start, anchor));
  const dayCount = dailyLists[0]?.length ?? 0;
  const daily: StrengthLinePoint[] = [];
  for (let day = 0; day < dayCount; day++) {
    let values: number[] | null = [];
    for (let i = 0; i < sortedLists.length; i++) {
      const score = dailyLists[i][day].best?.score;
      if (score === null || score === undefined || !Number.isFinite(score) || score <= 0) {
        values = null;
        break;
      }
      values.push(score / (baselines[i] as number) - 1);
    }
    const value = values === null ? null : median(values);
    daily.push({ date: dailyLists[0][day].date, value });
  }
  return compressStrengthLine(daily);
}
