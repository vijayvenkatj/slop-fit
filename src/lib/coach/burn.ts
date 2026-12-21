import { addDaysKey, daysBetween, parseDateKey } from '../dates';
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

/** Modest starting prior for a low-volume lifting session; measured burn replaces it over time. */
export const LIFTING_KCAL_PER_SESSION = 100;
/** A step formula needs at least two weeks of readings before replacing the activity formula. */
export const MIN_STEP_DAYS = 14;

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
    let sessions = 0;
    const mask = profile.trainingWeekdays ?? 0;
    for (let i = 0; i < 7; i++) if (mask & (1 << i)) sessions += 1;
    return {
      estimate:
        bmr * ACTIVITY_MULTIPLIERS.sedentary +
        profile.kcalPerStepKg * weightKg * avgSteps +
        (sessions * LIFTING_KCAL_PER_SESSION) / 7,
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
): { average: number | null; hasData: boolean; daysWithData: number } {
  if (dates.length === 0) return { average: null, hasData: false, daysWithData: 0 };
  const map = stepsMap(steps);
  let sum = 0;
  let hasData = false;
  let daysWithData = 0;
  for (const date of dates) {
    const entry = map.get(date);
    if (!entry) continue;
    daysWithData += 1;
    if (entry.count > 0) hasData = true;
    sum += entry.count;
  }
  if (!hasData) return { average: null, hasData: false, daysWithData };
  // Average over days with a reading; a day before the phone/watch started syncing is not a zero-step day.
  return { average: sum / daysWithData, hasData: true, daysWithData };
}

export interface RawWeightTrend {
  slopeKgPerDay: number;
  trendStart: number | null;
  trendEnd: number | null;
  weighIns: number;
}

/**
 * Robust trend slope from actual weigh-ins inside the included window.
 * Missing days carry no implicit zero change, and pairs bracketing a water-shift
 * exclusion are ignored because those dates are not in windowDates.
 */
export function rawWeightTrend(weights: WeightEntry[], windowDates: string[], today: string): RawWeightTrend | null {
  if (windowDates.length < 2) return null;
  const inWindow = new Set(windowDates);
  const byDate = new Map<string, number>();
  for (const w of weights) {
    if (!Number.isFinite(w.kg) || w.date > today || !inWindow.has(w.date)) continue;
    byDate.set(w.date, w.kg);
  }
  const dates = [...byDate.keys()].sort();
  if (dates.length < 2) return null;
  const startDate = windowDates[0];
  const x = dates.map((d) => daysBetween(startDate, d));
  const y = dates.map((d) => byDate.get(d)!);
  const lastDate = dates[dates.length - 1];
  const spanDays = x[x.length - 1] - x[0];
  // Require a meaningful span and a recent weigh-in so a stale reading cannot set the slope.
  if (spanDays < 7) return null;
  // Allow a weekly weigher to keep their estimate between weigh-ins (up to 10 days).
  if (lastDate < addDaysKey(today, -9)) return null;
  const slopes: number[] = [];
  for (let i = 0; i < x.length; i++) {
    for (let j = i + 1; j < x.length; j++) {
      if (x[j] !== x[i]) slopes.push((y[j] - y[i]) / (x[j] - x[i]));
    }
  }
  if (slopes.length === 0) return null;
  slopes.sort((a, b) => a - b);
  const mid = slopes.length >> 1;
  const slopeKgPerDay = slopes.length % 2 === 1 ? slopes[mid] : (slopes[mid - 1] + slopes[mid]) / 2;
  const intercepts = x.map((xi, i) => y[i] - slopeKgPerDay * xi).sort((a, b) => a - b);
  const imid = intercepts.length >> 1;
  const intercept = intercepts.length % 2 === 1 ? intercepts[imid] : (intercepts[imid - 1] + intercepts[imid]) / 2;
  const lastX = x[x.length - 1];
  return {
    slopeKgPerDay,
    trendStart: intercept + slopeKgPerDay * x[0],
    trendEnd: intercept + slopeKgPerDay * lastX,
    weighIns: dates.length,
  };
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

  const rawSteps = averageStepsForDates(steps, windowDates);
  const hasStepData = rawSteps.hasData && rawSteps.daysWithData >= Math.min(MIN_STEP_DAYS, windowDays);
  const averageSteps = hasStepData ? rawSteps.average : null;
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

  const rawTrend = rawWeightTrend(input.weights, windowDates, today);
  const weightDates = new Set(
    input.weights.filter((w) => Number.isFinite(w.kg) && w.date <= today).map((w) => w.date),
  );
  let weighIns = 0;
  for (const date of windowDates) if (weightDates.has(date)) weighIns += 1;
  const effectiveTrendChange = rawTrend ? rawTrend.slopeKgPerDay * windowDays : null;
  const trendEnd = rawTrend ? rawTrend.trendEnd : null;
  const trendStart = rawTrend ? rawTrend.trendStart : null;

  let observed: number | null = null;
  if (
    countedDays > 0 &&
    averageIntake !== null &&
    windowDays > 0 &&
    rawTrend &&
    rawTrend.slopeKgPerDay !== 0
  ) {
    observed = averageIntake - rawTrend.slopeKgPerDay * profile.kcalPerKg;
  } else if (countedDays > 0 && averageIntake !== null && windowDays > 0 && rawTrend) {
    observed = averageIntake;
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
