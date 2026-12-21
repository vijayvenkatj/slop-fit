import { addDaysKey, parseDateKey } from '../dates';
import type { PhaseOverrides, Profile, TrainingHistoryEntry } from './types';

export type DayType = 'training' | 'rest';

export interface DayMacros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface DaySwap {
  date: string;
  type: DayType;
}

export interface WeekSettings {
  trainingWeekdays: number;
  trainingShiftPct?: number;
  trainingShiftKcal?: number | null;
  cycling?: boolean;
  overrides?: PhaseOverrides;
}

export type RefeedMap = Record<string, DayMacros>;

export interface WeekDayTarget extends DayMacros {
  date: string;
  /** 0 = Monday .. 6 = Sunday. */
  weekday: number;
  dayType: DayType;
  patternType: DayType;
  swapped: boolean;
  refeed: boolean;
  baseKcal: number;
  normalKcal: number;
  rebalanceKcal: number;
  deltaKcal: number;
  trainingKcal: number;
  restKcal: number;
}

export interface WeekTargetsResult {
  weekStart: string;
  weekEnd: string;
  base: DayMacros;
  days: WeekDayTarget[];
  training: DayMacros;
  rest: DayMacros;
  trainingKcal: number;
  restKcal: number;
  shiftKcal: number;
  nTrain: number;
  nRest: number;
  weekTotal: number;
  weekBaseTotal: number;
  cycling: boolean;
}

export interface TrainingConfig {
  weekdays: number;
  pct: number;
  kcal: number | null;
}

export const TRAINING_ALL_DAYS_MASK = 0b1111111;

function round10(value: number): number {
  return Math.round(value / 10) * 10;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 0 = Monday .. 6 = Sunday, matching the 7-bit training mask. */
export function weekdayMonIndex(date: string): number {
  return (parseDateKey(date).getDay() + 6) % 7;
}

export function weekdayBitForDate(date: string): number {
  return 1 << weekdayMonIndex(date);
}

export function trainingMaskCount(mask: number): number {
  let count = 0;
  for (let i = 0; i < 7; i++) if (mask & (1 << i)) count += 1;
  return count;
}

/** None or every day has nothing to balance; both fall back to the base target. */
export function hasBalancedTrainingDays(mask: number): boolean {
  const n = trainingMaskCount(mask);
  return n > 0 && n < 7;
}

export function dayTypeForDate(mask: number, date: string): DayType {
  return mask & weekdayBitForDate(date) ? 'training' : 'rest';
}

export function trainingConfigForDate(profile: Profile, date: string): TrainingConfig {
  const current: TrainingConfig = {
    weekdays: profile.trainingWeekdays ?? 0,
    pct: finiteNumber(profile.trainingShiftPct) ? profile.trainingShiftPct : 10,
    kcal: finiteNumber(profile.trainingShiftKcal) ? profile.trainingShiftKcal : null,
  };
  const history = profile.trainingHistory;
  if (!Array.isArray(history) || history.length === 0) return current;
  const sorted = [...history].sort((a, b) => a.from.localeCompare(b.from));
  let chosen: TrainingHistoryEntry | null = null;
  for (const entry of sorted) {
    if (entry.from <= date) chosen = entry;
  }
  if (!chosen) return current;
  return {
    weekdays: chosen.weekdays,
    pct: finiteNumber(chosen.pct) ? chosen.pct : current.pct,
    kcal: finiteNumber(chosen.kcal) ? chosen.kcal : null,
  };
}

export function shiftKcalForBase(baseKcal: number, settings: Pick<WeekSettings, 'trainingShiftPct' | 'trainingShiftKcal'>): number {
  if (finiteNumber(settings.trainingShiftKcal)) return settings.trainingShiftKcal;
  const pct = finiteNumber(settings.trainingShiftPct) ? settings.trainingShiftPct : 10;
  return Math.round((baseKcal * pct) / 1000) * 10;
}

function applyOverridesSimple(base: DayMacros, overrides: PhaseOverrides): DayMacros {
  const out: DayMacros = { kcal: base.kcal, protein: base.protein, carbs: base.carbs, fat: base.fat };
  if (finiteNumber(overrides.kcal)) out.kcal = overrides.kcal;
  if (finiteNumber(overrides.protein)) out.protein = overrides.protein;
  if (finiteNumber(overrides.carbs)) out.carbs = overrides.carbs;
  if (finiteNumber(overrides.fat)) out.fat = overrides.fat;
  return out;
}

function macrosForKcal(base: DayMacros, targetKcal: number, overrides: PhaseOverrides): DayMacros {
  const protein = finiteNumber(overrides.protein) ? overrides.protein : base.protein;
  const target = finiteNumber(overrides.kcal) ? overrides.kcal : targetKcal;
  const carbsOver = finiteNumber(overrides.carbs);
  const fatOver = finiteNumber(overrides.fat);

  if (carbsOver && fatOver) {
    return { kcal: target, protein, carbs: overrides.carbs as number, fat: overrides.fat as number };
  }
  if (carbsOver) {
    const carbs = overrides.carbs as number;
    const fatRaw = (target - protein * 4 - carbs * 4) / 9;
    const fat = fatRaw >= 0 ? Math.round(fatRaw) : 0;
    const kcal = fatRaw >= 0 ? target : Math.round(protein * 4 + carbs * 4);
    return { kcal, protein, carbs, fat };
  }
  if (fatOver) {
    const fat = overrides.fat as number;
    const carbsRaw = (target - protein * 4 - fat * 9) / 4;
    const carbs = carbsRaw >= 0 ? Math.round(carbsRaw) : 0;
    const kcal = carbsRaw >= 0 ? target : Math.round(protein * 4 + fat * 9);
    return { kcal, protein, carbs, fat };
  }

  const diff = target - base.kcal;
  const carbsRaw = base.carbs + diff / 4;
  if (carbsRaw >= 0) {
    return { kcal: target, protein, carbs: Math.round(carbsRaw), fat: base.fat };
  }
  const fatRaw = base.fat + (diff + base.carbs * 4) / 9;
  if (fatRaw >= 0) {
    return { kcal: target, protein, carbs: 0, fat: Math.round(fatRaw) };
  }
  return { kcal: Math.round(protein * 4), protein, carbs: 0, fat: 0 };
}

/**
 * v3: the 7 day targets for one check-in week starting at weekStart.
 * B2 balance, B3 macros/fallback, B4 refeeds outside the balance, B7 swap
 * rebalancing, and per-number overrides (v2 G6) that win over cycling.
 */
export function weekTargets(
  weekStart: string,
  base: DayMacros,
  settings: WeekSettings,
  swaps: DaySwap[] = [],
  refeeds: RefeedMap = {},
): WeekTargetsResult {
  const weekDates = Array.from({ length: 7 }, (_, i) => addDaysKey(weekStart, i));
  const weekEnd = weekDates[6];
  const mask = Math.max(0, Math.floor(settings.trainingWeekdays ?? 0)) & TRAINING_ALL_DAYS_MASK;
  const cycling = settings.cycling !== false;
  const overrides = settings.overrides ?? {};
  const hasOverKcal = finiteNumber(overrides.kcal);
  const refeedSet = new Set(Object.keys(refeeds).filter((d) => weekDates.includes(d)));
  const pattern = new Map<string, DayType>();
  for (const d of weekDates) pattern.set(d, dayTypeForDate(mask, d));

  // Balance from the weekday pattern. A refeed day replaces only its own target;
  // it must not tilt every other rest day's target.
  const nTrain = weekDates.filter((d) => pattern.get(d) === 'training').length;
  const nRest = weekDates.filter((d) => pattern.get(d) === 'rest').length;
  const balanced = cycling && nTrain > 0 && nRest > 0 && hasBalancedTrainingDays(mask);
  const simpleBase = applyOverridesSimple(base, overrides);

  let shiftKcal = 0;
  let trainingKcal = simpleBase.kcal;
  let restKcal = simpleBase.kcal;
  let training: DayMacros = simpleBase;
  let rest: DayMacros = simpleBase;
  if (balanced) {
    shiftKcal = shiftKcalForBase(base.kcal, settings);
    const trainTarget = base.kcal + shiftKcal;
    const restTarget = round10(base.kcal - (shiftKcal * nTrain) / nRest);
    trainingKcal = finiteNumber(overrides.kcal) ? overrides.kcal : trainTarget;
    restKcal = finiteNumber(overrides.kcal) ? overrides.kcal : restTarget;
    training = macrosForKcal(base, trainTarget, overrides);
    rest = macrosForKcal(base, restTarget, overrides);
    if (hasOverKcal) {
      trainingKcal = overrides.kcal as number;
      restKcal = overrides.kcal as number;
    }
  }

  const typeKcal = (t: DayType): number => {
    if (!balanced) return simpleBase.kcal;
    return t === 'training' ? trainingKcal : restKcal;
  };

  const swapMap = new Map<string, DayType>();
  for (const s of swaps) {
    if (weekDates.includes(s.date) && (s.type === 'training' || s.type === 'rest')) swapMap.set(s.date, s.type);
  }

  const rebalance = new Map<string, number>();
  if (balanced) {
    const orderedSwaps = [...swapMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [date, afterType] of orderedSwaps) {
      if (refeedSet.has(date)) continue;
      const beforeType = pattern.get(date) as DayType;
      if (beforeType === afterType) continue;
      const diff = typeKcal(afterType) - typeKcal(beforeType);
      if (diff === 0) continue;
      const later = weekDates.filter((d) => d > date && !refeedSet.has(d));
      if (later.length === 0) continue;
      const spread = -diff;
      const share = Math.round(spread / later.length / 10) * 10;
      let given = 0;
      for (let i = 0; i < later.length - 1; i++) {
        rebalance.set(later[i], (rebalance.get(later[i]) ?? 0) + share);
        given += share;
      }
      const last = later[later.length - 1];
      rebalance.set(last, (rebalance.get(last) ?? 0) + (spread - given));
    }
  }

  const firstWeekday = weekdayMonIndex(weekStart);
  const days: WeekDayTarget[] = weekDates.map((date, idx) => {
    const weekday = (firstWeekday + idx) % 7;
    const patternType = pattern.get(date) as DayType;
    const isRefeed = refeedSet.has(date);
    const dayType: DayType = isRefeed ? patternType : swapMap.get(date) ?? patternType;
    const swapped = !isRefeed && swapMap.has(date) && swapMap.get(date) !== patternType;
    if (isRefeed) {
      const r = refeeds[date];
      const macros: DayMacros = { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat };
      return {
        date,
        weekday,
        dayType,
        patternType,
        swapped: false,
        refeed: true,
        baseKcal: base.kcal,
        normalKcal: macros.kcal,
        rebalanceKcal: 0,
        deltaKcal: macros.kcal - base.kcal,
        trainingKcal,
        restKcal,
        ...macros,
      };
    }
    if (!balanced) {
      return {
        date,
        weekday,
        dayType: patternType,
        patternType,
        swapped: false,
        refeed: false,
        baseKcal: base.kcal,
        normalKcal: simpleBase.kcal,
        rebalanceKcal: 0,
        deltaKcal: simpleBase.kcal - base.kcal,
        trainingKcal: simpleBase.kcal,
        restKcal: simpleBase.kcal,
        ...simpleBase,
      };
    }
    const normalKcal = typeKcal(dayType);
    const reb = rebalance.get(date) ?? 0;
    const macros = macrosForKcal(base, hasOverKcal ? (overrides.kcal as number) : normalKcal + reb, overrides);
    const rebalanceKcal = macros.kcal - normalKcal;
    return {
      date,
      weekday,
      dayType,
      patternType,
      swapped,
      refeed: false,
      baseKcal: base.kcal,
      normalKcal,
      rebalanceKcal,
      deltaKcal: macros.kcal - base.kcal,
      trainingKcal,
      restKcal,
      ...macros,
      kcal: macros.kcal,
    };
  });

  const weekTotal = days.reduce((sum, d) => sum + d.kcal, 0);
  return {
    weekStart,
    weekEnd,
    base,
    days,
    training,
    rest,
    trainingKcal: balanced ? trainingKcal : simpleBase.kcal,
    restKcal: balanced ? restKcal : simpleBase.kcal,
    shiftKcal: balanced ? shiftKcal : 0,
    nTrain,
    nRest,
    weekTotal,
    weekBaseTotal: base.kcal * 7,
    cycling,
  };
}

/** Signed display for a swap effect row: "−490", "+100", "–". */
export function formatDeltaKcal(delta: number): string {
  if (!Number.isFinite(delta) || Math.round(delta) === 0) return '–';
  const rounded = Math.round(delta);
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded)}`;
}

/** Plain summary for Coach settings / Your plan: "Mon, Tue, Thu, Fri · +10%" or "Off". */
export function trainingSummary(mask: number, pct: number, kcal: number | null): string {
  if (!mask) return 'Off';
  const short = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const days = short.filter((_, i) => mask & (1 << i)).join(', ');
  const shift = finiteNumber(kcal) ? `+${Math.round(kcal)} kcal` : `+${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
  return `${days} · ${shift}`;
}

export function weekdayNamesForMask(mask: number): string {
  const full = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return full.filter((_, i) => mask & (1 << i)).join(', ');
}
