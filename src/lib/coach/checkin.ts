import { addDaysKey, parseDateKey } from '../dates';
import type { LogEntry, Targets } from '../logs';
import type { WeightEntry } from '../weight';
import { confidenceFromCounts, estimateBurn, smoothWeeklyEstimate, type BurnEstimate } from './burn';
import { trendOnDate, type TrendPoint } from './trend';
import type { ConfidenceLevel, Profile, StepEntry } from './types';

/** Latest scheduled check-in date on or before today for the chosen weekday. */
export function latestCheckinDate(today: string, weekday: number): string {
  const todayDow = parseDateKey(today).getDay();
  const diff = (todayDow - weekday + 7) % 7;
  return addDaysKey(today, -diff);
}

export function checkinWeekRange(dueDate: string): { fromDate: string; toDate: string; label: string } {
  const toDate = addDaysKey(dueDate, -1);
  const fromDate = addDaysKey(toDate, -6);
  return { fromDate, toDate, label: formatDayRange(fromDate, toDate) };
}

export function formatDayRange(from: string, to: string): string {
  const a = parseDateKey(from);
  const b = parseDateKey(to);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    return `${a.getDate()} – ${b.getDate()} ${months[b.getMonth()]}`;
  }
  return `${a.getDate()} ${months[a.getMonth()]} – ${b.getDate()} ${months[b.getMonth()]}`;
}

export interface LastWeekSummary {
  fromDate: string;
  toDate: string;
  rangeLabel: string;
  daysLogged: number;
  weighIns: number;
  avgEatenKcal: number | null;
  trendChangeKg: number | null;
  trendStartKg: number | null;
  trendEndKg: number | null;
}

export function lastWeekSummary(
  logs: LogEntry[],
  weights: WeightEntry[],
  series: TrendPoint[],
  dueDate: string,
  dayFlags: { date: string; incomplete: boolean }[] = [],
): LastWeekSummary {
  const { fromDate, toDate, label } = checkinWeekRange(dueDate);
  const incomplete = new Set(dayFlags.filter((f) => f.incomplete).map((f) => f.date));
  const byDate = new Map<string, { sum: number; count: number }>();
  for (const l of logs) {
    if (l.date < fromDate || l.date > toDate || incomplete.has(l.date)) continue;
    const cur = byDate.get(l.date) ?? { sum: 0, count: 0 };
    cur.sum += l.nutrients.kcal ?? 0;
    cur.count += 1;
    byDate.set(l.date, cur);
  }
  const daysLogged = byDate.size;
  let total = 0;
  for (const v of byDate.values()) total += v.sum;
  const weighInSet = new Set(weights.filter((w) => w.date >= fromDate && w.date <= toDate).map((w) => w.date));
  const beforeStart = addDaysKey(fromDate, -1);
  const startTrend = trendOnDate(series, beforeStart) ?? trendOnDate(series, fromDate);
  const endTrend = trendOnDate(series, toDate);
  return {
    fromDate,
    toDate,
    rangeLabel: label,
    daysLogged,
    weighIns: weighInSet.size,
    avgEatenKcal: daysLogged > 0 ? total / daysLogged : null,
    trendChangeKg: startTrend !== null && endTrend !== null ? endTrend - startTrend : null,
    trendStartKg: startTrend,
    trendEndKg: endTrend,
  };
}

/** Last week headline: "You lost 0.52 kg.\nThat's on plan." */
export function lastWeekHeadline(
  changeKg: number | null,
  aimKgPerWeek: number | null,
  hasWeighIns: boolean,
): { headline: string; aimLine: string | null; onPlan: boolean | null } {
  if (!hasWeighIns || changeKg === null) {
    return { headline: 'No weigh-ins last week.', aimLine: null, onPlan: null };
  }
  const abs = Math.abs(changeKg);
  const amount = abs < 0.05 ? 'no change' : `${abs.toFixed(2)} kg`;
  const verb = abs < 0.05 ? 'You held steady' : changeKg < 0 ? `You lost ${amount}` : `You gained ${amount}`;
  const aimAbs = aimKgPerWeek !== null ? Math.abs(aimKgPerWeek) : null;
  const directionMatches =
    aimKgPerWeek === null
      ? true
      : Math.abs(aimKgPerWeek) < 0.05
        ? abs < 0.15
        : Math.sign(changeKg) === Math.sign(aimKgPerWeek);
  const onPlan = aimAbs === null ? null : directionMatches && Math.abs(abs - aimAbs) <= Math.max(0.15, aimAbs * 0.25);
  const planPhrase =
    onPlan === null ? '' : onPlan ? "That's on plan." : 'Different from the plan.';
  const headline = abs < 0.05 && aimAbs !== null && aimAbs >= 0.05 ? `${verb}.\n${planPhrase}` : `${verb}.\n${planPhrase}`;
  const aimLine =
    aimKgPerWeek === null
      ? null
      : aimAbs !== null && aimAbs < 0.05
        ? 'Your aim was to hold steady.'
        : `Your aim was ${Math.abs(aimKgPerWeek).toFixed(2).replace(/0$/, '')} kg a week.`;
  return { headline, aimLine, onPlan };
}

export function burnChangeText(
  previousBurn: number | null,
  newBurn: number,
  stepsNow: number | null,
  stepsBefore: number | null,
): string {
  const roundedChange = previousBurn === null ? null : Math.round(newBurn - previousBurn);
  const direction =
    roundedChange === null || Math.abs(roundedChange) < 5
      ? ''
      : roundedChange > 0
        ? `Up ${Math.abs(roundedChange)} kcal. `
        : `Down ${Math.abs(roundedChange)} kcal. `;
  if (stepsNow !== null && stepsBefore !== null && Math.abs(stepsNow - stepsBefore) >= 200) {
    const more = stepsNow > stepsBefore;
    return `${direction}You walked ${more ? 'more' : 'less'}: ${Math.round(stepsNow).toLocaleString('en-US')} steps a day, ${more ? 'up' : 'down'} from ${Math.round(stepsBefore).toLocaleString('en-US')}.`;
  }
  if (direction) return direction.trim();
  return previousBurn === null ? 'Your estimate from the last 28 days.' : 'About the same as last week.';
}

export interface CheckinWeeksComparison {
  lastWeekAvgSteps: number | null;
  previousWeekAvgSteps: number | null;
}

export function weekStepAverages(steps: StepEntry[], dueDate: string): CheckinWeeksComparison {
  const byDate = new Map<string, { count: number; source: string }>();
  for (const s of steps) {
    const cur = byDate.get(s.date);
    if (!cur || s.source === 'manual') byDate.set(s.date, { count: s.count, source: s.source });
  }
  const avg = (start: string, end: string): number | null => {
    let sum = 0;
    let n = 0;
    for (let d = start; d <= end; d = addDaysKey(d, 1)) {
      const e = byDate.get(d);
      if (!e) continue;
      sum += e.count;
      n += 1;
    }
    return n > 0 ? sum / n : null;
  };
  const toDate = addDaysKey(dueDate, -1);
  const fromDate = addDaysKey(toDate, -6);
  return {
    lastWeekAvgSteps: avg(fromDate, toDate),
    previousWeekAvgSteps: avg(addDaysKey(fromDate, -7), addDaysKey(toDate, -7)),
  };
}

export interface CheckinEngineInput {
  profile: Profile;
  dueDate: string;
  logs: LogEntry[];
  weights: WeightEntry[];
  trendSeries: TrendPoint[];
  dayFlags: { date: string; incomplete: boolean }[];
  waterShiftDatesFor: (asOfDate: string) => Iterable<string>;
  steps: StepEntry[];
  bodyFatPct: number | null;
  previousE: number | null;
}

export interface CheckinEngineResult {
  asOfDate: string;
  burn: BurnEstimate;
  formula: number;
  rawBlended: number;
  newE: number;
  confidence: ConfidenceLevel;
  countedDays: number;
  weighIns: number;
  formulaMethod: 'katch' | 'mifflin';
}

/** Runs the burn estimate for the week ending the day before the check-in date. */
export function estimateCheckinBurn(input: CheckinEngineInput): CheckinEngineResult {
  const asOfDate = addDaysKey(input.dueDate, -1);
  const logs = input.logs.filter((l) => l.date <= asOfDate);
  const weights = input.weights.filter((w) => w.date <= asOfDate);
  const steps = input.steps.filter((s) => s.date <= asOfDate);
  const series = input.trendSeries.filter((p) => p.date <= asOfDate);
  const burn = estimateBurn({
    profile: input.profile,
    today: asOfDate,
    logs,
    weights,
    trendSeries: series,
    dayFlags: input.dayFlags,
    waterShiftDates: input.waterShiftDatesFor(asOfDate),
    steps,
    bodyFatPct: input.bodyFatPct,
  });
  // The blend already moves from the formula toward the observed value; only
  // smooth from an earlier estimate when one exists.
  const newE =
    input.previousE === null ? burn.blended : smoothWeeklyEstimate(input.previousE, burn.blended);
  return {
    asOfDate,
    burn,
    formula: burn.formula,
    rawBlended: burn.blended,
    newE: Math.round(newE),
    confidence: burn.confidence,
    countedDays: burn.countedDays,
    weighIns: burn.weighIns,
    formulaMethod: burn.formulaMethod,
  };
}

export function checkinConfidence(countedDays: number, weighIns: number): ConfidenceLevel {
  return confidenceFromCounts(countedDays, weighIns);
}
