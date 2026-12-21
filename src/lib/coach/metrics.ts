import { addDaysKey, formatShortDate, parseDateKey, weekdayShort } from '../dates';
import { lastNDateKeys } from '../analytics';
import type { LogEntry, Targets } from '../logs';
import type { Measurements, WeightEntry } from '../weight';
import { trendOnDate, type TrendPoint } from './trend';
import { phaseActionWord, type PlanTimeline } from './plans';
import { stepsMap } from './burn';
import type { StepEntry } from './types';

export interface AdherenceDay {
  date: string;
  initial: string;
  logged: boolean;
  onTarget: boolean;
  proteinHit: boolean;
  kcal: number;
  protein: number;
  targetKcal: number | null;
  targetProtein: number | null;
}

export interface AdherenceWeek {
  weekStart: string;
  days: AdherenceDay[];
  onTargetCount: number;
  proteinCount: number;
  daysLogged: number;
}

/** M4: Check-in week; calories on target ±10%, protein at 90%+. Refeed days use their target. */
export function adherenceWeek(
  logs: LogEntry[],
  weekStart: string,
  today: string,
  targetsForDate: (date: string) => Targets | null,
  dayFlags: { date: string; incomplete: boolean }[] = [],
): AdherenceWeek {
  const incomplete = new Set(dayFlags.filter((f) => f.incomplete).map((f) => f.date));
  const days: AdherenceDay[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDaysKey(weekStart, i);
    const initial = weekdayShort(date)[0];
    if (date > today) {
      days.push({
        date,
        initial,
        logged: false,
        onTarget: false,
        proteinHit: false,
        kcal: 0,
        protein: 0,
        targetKcal: null,
        targetProtein: null,
      });
      continue;
    }
    const dayLogs = logs.filter((l) => l.date === date);
    const kcal = dayLogs.reduce((s, l) => s + (l.nutrients.kcal ?? 0), 0);
    const protein = dayLogs.reduce((s, l) => s + (l.nutrients.protein ?? 0), 0);
    const logged = dayLogs.length > 0 && !incomplete.has(date);
    const target = targetsForDate(date);
    const targetKcal = target && target.kcal > 0 ? target.kcal : null;
    const targetProtein = target && target.protein > 0 ? target.protein : null;
    const onTarget =
      logged && targetKcal !== null && Math.abs(kcal - targetKcal) <= targetKcal * 0.1;
    const proteinHit = logged && targetProtein !== null && protein >= targetProtein * 0.9;
    days.push({
      date,
      initial,
      logged,
      onTarget,
      proteinHit,
      kcal,
      protein,
      targetKcal,
      targetProtein,
    });
  }
  return {
    weekStart,
    days,
    onTargetCount: days.filter((d) => d.onTarget).length,
    proteinCount: days.filter((d) => d.proteinHit).length,
    daysLogged: days.filter((d) => d.logged).length,
  };
}

export interface StepChartDay {
  date: string;
  count: number;
  reached: boolean;
}

export interface StepChartData {
  days: StepChartDay[];
  goal: number;
  reachedCount: number;
  lastWeekAverage: number | null;
  hasAny: boolean;
}

/** M6: last 14 days of steps, goal line and days that reached the goal. */
export function stepsChartData(steps: StepEntry[], today: string, goal: number, n = 14): StepChartData {
  const map = stepsMap(steps);
  const dates = lastNDateKeys(today, n);
  const days = dates.map((date) => {
    const count = map.get(date)?.count ?? 0;
    return { date, count, reached: goal > 0 && count >= goal };
  });
  const last7 = days.slice(-7);
  const anySteps = last7.filter((d) => d.count > 0);
  return {
    days,
    goal,
    reachedCount: days.filter((d) => d.reached).length,
    lastWeekAverage: anySteps.length > 0 ? anySteps.reduce((s, d) => s + d.count, 0) / anySteps.length : null,
    hasAny: days.some((d) => d.count > 0),
  };
}

export function stepsPercentOfGoal(count: number, goal: number): number {
  if (!(goal > 0)) return 0;
  return Math.max(0, Math.min(1, count / goal));
}

export interface BodyRow {
  key: 'waist' | 'bodyFat';
  label: string;
  values: { date: string; value: number }[];
  latest: number | null;
  first: number | null;
}

/** M7: waist and body fat histories from W2 data. */
export function bodyRows(measurements: { date: string; values: Measurements }[]): BodyRow[] {
  const sorted = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
  const collect = (key: 'waist' | 'bodyFat'): { date: string; value: number }[] => {
    const out: { date: string; value: number }[] = [];
    for (const m of sorted) {
      const v = m.values[key];
      if (typeof v === 'number' && Number.isFinite(v)) out.push({ date: m.date, value: v });
    }
    return out;
  };
  const waist = collect('waist');
  const bodyFat = collect('bodyFat');
  return [
    { key: 'waist', label: 'Waist', values: waist, latest: waist.length ? waist[waist.length - 1].value : null, first: waist.length ? waist[0].value : null },
    { key: 'bodyFat', label: 'Body fat', values: bodyFat, latest: bodyFat.length ? bodyFat[bodyFat.length - 1].value : null, first: bodyFat.length ? bodyFat[0].value : null },
  ];
}

export interface PhaseHistoryRow {
  key: string;
  name: string;
  dates: string;
  summary: string;
  kgChange: number | null;
  startDate: string;
  endDate: string;
  avgIntakeKcal: number | null;
}

export function formatPhaseDates(start: string, end: string): string {
  const a = parseDateKey(start);
  const b = parseDateKey(end);
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    return `${a.getDate()} – ${formatShortDate(end)}`;
  }
  return `${formatShortDate(start)} – ${formatShortDate(end)}`;
}

/** M8: completed phases with dates, rate wording and trend change in kg. */
export function phaseHistoryRows(
  timeline: PlanTimeline,
  series: TrendPoint[],
  logs: LogEntry[],
  dayFlags: { date: string; incomplete: boolean }[] = [],
): PhaseHistoryRow[] {
  const incomplete = new Set(dayFlags.filter((f) => f.incomplete).map((f) => f.date));
  const rows: PhaseHistoryRow[] = [];
  for (const item of timeline.done) {
    if (!item.startDate || !item.actualEndDate) continue;
    const startTrend =
      trendOnDate(series, addDaysKey(item.startDate, -1)) ?? trendOnDate(series, item.startDate);
    const endTrend = trendOnDate(series, item.actualEndDate);
    const kgChange = startTrend !== null && endTrend !== null ? endTrend - startTrend : null;
    const phaseLogs = logs.filter(
      (l) => l.date >= item.startDate! && l.date <= item.actualEndDate! && !incomplete.has(l.date),
    );
    const dates = new Set(phaseLogs.map((l) => l.date));
    const avgIntakeKcal =
      dates.size > 0
        ? phaseLogs.reduce((s, l) => s + (l.nutrients.kcal ?? 0), 0) / dates.size
        : null;
    const rate = item.phase.params?.rate;
    const mode = item.phase.mode;
    let summary = '';
    if (mode === 'diet_break' || mode === 'maintain') summary = 'ate daily burn';
    else if (mode === 'psmf') summary = 'PSMF';
    else if (mode === 'manual') summary = 'Manual';
    else if (mode === 'cut' || mode === 'gain') {
      if (item.phase.params?.rateType === 'percent' && typeof rate === 'number') summary = `${rate}% a week`;
      else summary = `${rate ?? 0.5} kg a week`;
    } else summary = '';
    rows.push({
      key: `${item.index}-${item.startDate}`,
      name: phaseActionWord(mode),
      dates: formatPhaseDates(item.startDate, item.actualEndDate),
      summary,
      kgChange,
      startDate: item.startDate,
      endDate: item.actualEndDate,
      avgIntakeKcal,
    });
  }
  return rows.reverse();
}

export function formatKgChange(kg: number | null): string {
  if (kg === null || !Number.isFinite(kg)) return '—';
  const rounded = Math.round(kg * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0.0 kg';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(1)} kg`;
}

export function weightLost(weights: WeightEntry[], startDate: string, currentKg: number): number | null {
  const prior = weights
    .filter((w) => w.date < startDate)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (prior.length === 0) return null;
  const startKg = prior[prior.length - 1].kg;
  return startKg - currentKg;
}
