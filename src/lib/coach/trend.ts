import { addDaysKey, daysBetween, parseDateKey, dateKey } from '../dates';
import type { WeightEntry } from '../weight';

export interface TrendPoint {
  date: string;
  trend: number;
  weightKg: number | null;
}

const ALPHA_DAILY = 0.1;

/** E1: gap-aware EWMA trend weight (α_g = 1 − (1 − 0.1)^g), carried on unweighed days. */
export function buildTrendSeries(weights: WeightEntry[], today: string): TrendPoint[] {
  const byDate = new Map<string, number>();
  for (const w of weights) {
    if (!Number.isFinite(w.kg) || w.date > today) continue;
    byDate.set(w.date, w.kg);
  }
  const dates = [...byDate.keys()].sort();
  if (dates.length === 0) return [];
  const firstDate = dates[0];
  const points: TrendPoint[] = [];
  let trend = byDate.get(firstDate)!;
  let lastWeighDate = firstDate;
  let cursor = firstDate;
  while (cursor <= today) {
    if (cursor === firstDate) {
      // first weigh-in seeds the trend
    } else if (byDate.has(cursor)) {
      const w = byDate.get(cursor)!;
      const g = Math.max(1, daysBetween(lastWeighDate, cursor));
      const alpha = 1 - Math.pow(1 - ALPHA_DAILY, g);
      trend = trend + alpha * (w - trend);
      lastWeighDate = cursor;
    }
    points.push({ date: cursor, trend, weightKg: byDate.has(cursor) ? byDate.get(cursor)! : null });
    cursor = addDaysKey(cursor, 1);
  }
  return points;
}

/** Trend value on a date; carries the last known value forward, null before history starts. */
export function trendOnDate(series: TrendPoint[], date: string): number | null {
  if (series.length === 0) return null;
  if (date < series[0].date) return null;
  if (date >= series[series.length - 1].date) return series[series.length - 1].trend;
  const start = series[0].date;
  const idx = daysBetween(start, date);
  if (idx >= 0 && idx < series.length && series[idx].date === date) return series[idx].trend;
  let lo = 0;
  let hi = series.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].date === date) return series[mid].trend;
    if (series[mid].date < date) lo = mid + 1;
    else hi = mid - 1;
  }
  return series[Math.max(0, hi)].trend;
}

export function latestTrendKg(series: TrendPoint[], today: string): number | null {
  return trendOnDate(series, today);
}

export interface TrendRate {
  weightKg: number | null;
  kgPerWeek14: number | null;
  kgPerWeek28: number | null;
  pctPerWeek28: number | null;
}

/** Trend change over the last 14 and 28 days, in kg/week and % body weight/week. */
export function trendRate(series: TrendPoint[], today: string): TrendRate {
  const current = trendOnDate(series, today);
  if (current === null) {
    return { weightKg: null, kgPerWeek14: null, kgPerWeek28: null, pctPerWeek28: null };
  }
  const past14 = trendOnDate(series, addDaysKey(today, -14));
  const past28 = trendOnDate(series, addDaysKey(today, -28));
  // Only report a rate when history actually reaches back to the start of the window.
  const start = series[0]?.date;
  const kg14 =
    past14 !== null && start && start <= addDaysKey(today, -14)
      ? ((current - past14) / 14) * 7
      : null;
  const kg28 =
    past28 !== null && start && start <= addDaysKey(today, -28)
      ? ((current - past28) / 28) * 7
      : null;
  return {
    weightKg: current,
    kgPerWeek14: kg14,
    kgPerWeek28: kg28,
    pctPerWeek28: kg28 !== null && current !== 0 ? (kg28 / current) * 100 : null,
  };
}

export interface TrendChange {
  changeKg: number | null;
  spanDays: number;
  startTrend: number | null;
  endTrend: number | null;
}

/** Trend change between two inclusive dates (uses the trend carried on those dates). */
export function trendChangeBetween(series: TrendPoint[], fromDate: string, toDate: string): TrendChange {
  const spanDays = Math.max(0, daysBetween(fromDate, toDate)) + 1;
  const startTrend = trendOnDate(series, fromDate);
  const endTrend = trendOnDate(series, toDate);
  if (startTrend === null || endTrend === null) {
    return { changeKg: null, spanDays, startTrend, endTrend };
  }
  return { changeKg: endTrend - startTrend, spanDays, startTrend, endTrend };
}

/** First date on/after fromDate where trend crosses the target in the requested direction. */
export function findTrendCrossing(
  series: TrendPoint[],
  fromDate: string,
  targetKg: number,
  direction: 'down' | 'up',
): string | null {
  for (const p of series) {
    if (p.date < fromDate) continue;
    if (direction === 'down' && p.trend <= targetKg) return p.date;
    if (direction === 'up' && p.trend >= targetKg) return p.date;
  }
  return null;
}

export function isoDate(d: Date): string {
  return dateKey(d);
}

export function weekdayOf(date: string): number {
  return parseDateKey(date).getDay();
}
