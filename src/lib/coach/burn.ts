import { addDaysKey, parseDateKey } from '../dates';
import type { LogEntry } from '../logs';
import { lastNDateKeys } from '../analytics';
import type { WeightEntry } from '../weight';
import { trendOnDate, type TrendPoint } from './trend';
import type { ConfidenceLevel, Profile, StepEntry } from './types';

export const ACTIVITY_MULTIPLIERS: Record<Profile['activity'], number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
};

export function ageFromBirthYear(birthYear: number, today: string): number {
  return Math.max(0, parseDateKey(today).getFullYear() - birthYear);
}

export interface BmrResult {
  bmr: number;
  method: 'katch' | 'mifflin';
}

/** E2: Katch-McArdle with a body fat %, else Mifflin-St Jeor. */
export function basalMetabolicRate(
  profile: Profile,
  weightKg: number,
  bodyFatPct: number | null | undefined,
  today: string,
): BmrResult {
  const hasBf = typeof bodyFatPct === 'number' && bodyFatPct > 0 && bodyFatPct < 100;
  if (!(weightKg > 0)) return { bmr: 0, method: hasBf ? 'katch' : 'mifflin' };
  if (hasBf) {
    const lean = weightKg * (1 - (bodyFatPct as number) / 100);
    return { bmr: 370 + 21.6 * lean, method: 'katch' };
  }
  const age = ageFromBirthYear(profile.birthYear, today);
  const bmr =
    10 * weightKg + 6.25 * profile.heightCm - 5 * age + (profile.sex === 'male' ? 5 : -161);
  return { bmr, method: 'mifflin' };
}

/**
 * E2 + N4: starting estimate. With step data, the sedentary multiplier is
 * replaced by 1.2 plus the step part c·W·s̄.
 */
export function startingEstimate(
  profile: Profile,
  weightKg: number,
  bodyFatPct: number | null | undefined,
  today: string,
  avgSteps: number | null,
): { estimate: number; bmr: number; method: 'katch' | 'mifflin'; usedSteps: boolean } {
  const { bmr, method } = basalMetabolicRate(profile, weightKg, bodyFatPct, today);
  if (!(weightKg > 0)) return { estimate: 0, bmr, method, usedSteps: false };
  if (avgSteps !== null) {
    return {
      estimate: bmr * ACTIVITY_MULTIPLIERS.sedentary + profile.kcalPerStepKg * weightKg * avgSteps,
      bmr,
      method,
      usedSteps: true,
    };
  }
  return {
    estimate: bmr * ACTIVITY_MULTIPLIERS[profile.activity],
    bmr,
    method,
    usedSteps: false,
  };
}

export function confidenceFromCounts(countedDays: number, weighIns: number): ConfidenceLevel {
  const c = countedDays >= 21 ? 2 : countedDays >= 14 ? 1 : 0;
  const w = weighIns >= 12 ? 2 : weighIns >= 8 ? 1 : 0;
  const level = Math.min(c, w);
  return level === 2 ? 'high' : level === 1 ? 'medium' : 'low';
}

/** E6: blend weight w = min(1, countedDays / 21). */
export function blendBurn(formula: number, observed: number | null, countedDays: number): number {
  if (observed === null || !Number.isFinite(observed)) return formula;
  const w = Math.min(1, Math.max(0, countedDays / 21));
  return w * observed + (1 - w) * formula;
}

/** E6: each weekly estimate moves halfway from the last one toward the new raw value. */
export function smoothWeeklyEstimate(previous: number | null | undefined, raw: number): number {
  if (previous === null || previous === undefined || !Number.isFinite(previous)) return raw;
  return previous + 0.5 * (raw - previous);
}

/** Manual rows win over Health Connect rows for the same date. */
export function stepsMap(entries: StepEntry[]): Map<string, { count: number; source: string }> {
  const map = new Map<string, { count: number; source: string }>();
  for (const e of entries) {
    if (!Number.isFinite(e.count)) continue;
    const existing = map.get(e.date);
    if (!existing || e.source === 'manual') {
      map.set(e.date, { count: Math.max(0, Math.round(e.count)), source: e.source });
    }
  }
  return map;
}

export function averageStepsForDates(
  steps: StepEntry[],
  dates: string[],
): { average: number | null; hasData: boolean } {
  if (dates.length === 0) return { average: null, hasData: false };
  const map = stepsMap(steps);
  let sum = 0;
  let hasData = false;
  for (const date of dates) {
    const entry = map.get(date);
    if (!entry) continue;
    if (entry.count > 0) hasData = true;
    sum += entry.count;
  }
  if (!hasData) return { average: null, hasData: false };
  return { average: sum / dates.length, hasData: true };
}

export interface BurnInput {
  profile: Profile;
  today: string;
  logs: LogEntry[];
  weights: WeightEntry[];
  trendSeries: TrendPoint[];
  dayFlags: { date: string; incomplete: boolean }[];
  waterShiftDates: Iterable<string>;
  steps: StepEntry[];
  bodyFatPct?: number | null;
}

export interface BurnEstimate {
  formula: number;
  formulaMethod: 'katch' | 'mifflin';
  usedStepsInFormula: boolean;
  observed: number | null;
  blended: number;
  confidence: ConfidenceLevel;
  countedDays: number;
  weighIns: number;
  windowDays: number;
  windowStart: string;
  windowEnd: string;
  windowDates: string[];
  averageIntake: number | null;
  effectiveTrendChange: number | null;
  trendStart: number | null;
  trendEnd: number | null;
  averageSteps: number | null;
  hasStepData: boolean;
  weightKg: number;
  bmr: number;
}

/** E2, E3, E4, E5, E7, N3/N4: the measured burn and its inputs over the last 28 days. */
export function estimateBurn(input: BurnInput): BurnEstimate {
  const {
    profile,
    today,
    logs,
    trendSeries,
    dayFlags,
    waterShiftDates,
    steps,
    bodyFatPct,
  } = input;
  const windowEnd = today;
  const windowDatesAll = lastNDateKeys(today, 28);
  const windowStart = windowDatesAll[0] ?? today;
  const shiftSet = new Set(waterShiftDates);
  const windowDates = windowDatesAll.filter((d) => !shiftSet.has(d));
  const windowDays = windowDates.length;

  const latestRaw = [...input.weights]
    .filter((w) => Number.isFinite(w.kg) && w.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const weightKg = trendOnDate(trendSeries, today) ?? (latestRaw.length ? latestRaw[latestRaw.length - 1].kg : 0);

  const { average: averageSteps, hasData: hasStepData } = averageStepsForDates(steps, windowDates);
  const start = startingEstimate(profile, weightKg, bodyFatPct, today, hasStepData ? averageSteps : null);

  const incompleteSet = new Set(dayFlags.filter((f) => f.incomplete).map((f) => f.date));
  const kcalByDate = new Map<string, { sum: number; count: number }>();
  for (const l of logs) {
    const cur = kcalByDate.get(l.date) ?? { sum: 0, count: 0 };
    cur.sum += l.nutrients.kcal ?? 0;
    cur.count += 1;
    kcalByDate.set(l.date, cur);
  }
  let countedDays = 0;
  let intakeSum = 0;
  for (const date of windowDates) {
    if (incompleteSet.has(date)) continue;
    const entry = kcalByDate.get(date);
    if (!entry || entry.count === 0) continue;
    countedDays += 1;
    intakeSum += entry.sum;
  }
  const averageIntake = countedDays > 0 ? intakeSum / countedDays : null;

  const weightDates = new Set(input.weights.map((w) => w.date));
  let weighIns = 0;
  for (const date of windowDates) {
    if (weightDates.has(date)) weighIns += 1;
  }

  let effectiveTrendChange = 0;
  let hasAnyTrend = false;
  for (const date of windowDates) {
    const cur = trendOnDate(trendSeries, date);
    if (cur === null) continue;
    hasAnyTrend = true;
    const prev = trendOnDate(trendSeries, addDaysKey(date, -1));
    if (prev !== null) effectiveTrendChange += cur - prev;
  }
  const trendEnd = trendOnDate(trendSeries, today);
  const trendStart = trendEnd !== null ? trendEnd - effectiveTrendChange : null;

  let observed: number | null = null;
  if (countedDays > 0 && averageIntake !== null && windowDays > 0 && hasAnyTrend && trendEnd !== null) {
    observed = averageIntake - (effectiveTrendChange * profile.kcalPerKg) / windowDays;
  }
  const blended = blendBurn(start.estimate, observed, countedDays);
  const confidence = confidenceFromCounts(countedDays, weighIns);

  return {
    formula: start.estimate,
    formulaMethod: start.method,
    usedStepsInFormula: start.usedSteps,
    observed,
    blended,
    confidence,
    countedDays,
    weighIns,
    windowDays,
    windowStart,
    windowEnd,
    windowDates,
    averageIntake,
    effectiveTrendChange: trendEnd !== null ? effectiveTrendChange : null,
    trendStart,
    trendEnd,
    averageSteps,
    hasStepData,
    weightKg,
    bmr: start.bmr,
  };
}

/** N3: E_base = E − c·W·s̄, step part = c·W·s̄. */
export function burnSplit(
  e: number,
  trendKg: number,
  averageSteps: number | null,
  kcalPerStepKg: number,
  hasStepData: boolean,
): { body: number; steps: number; base: number } {
  if (!hasStepData || averageSteps === null) {
    return { body: e, steps: 0, base: e };
  }
  const stepPart = kcalPerStepKg * trendKg * averageSteps;
  const base = e - stepPart;
  return { body: base, steps: stepPart, base };
}
