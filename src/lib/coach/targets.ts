import { parseDateKey } from '../dates';
import type { Targets } from '../logs';
import type {
  ManualTargets,
  Phase,
  PhaseMode,
  PhaseOverrides,
  PhaseParams,
  Profile,
  RateUnit,
  StepMode,
} from './types';

export interface EffectivePhaseParams {
  rateType: RateUnit;
  rate: number;
  proteinPerKg: number;
  fatPerKg: number;
  psmfProteinPerKg: number;
  psmfCarbCap: number;
  psmfFatCap: number;
  psmfRefeedFatCap: number;
  refeedDays: number[];
  refeedCount: number;
  stepMode: StepMode;
  plannedSteps: number | null;
  bodyFatPct: number | null;
  overrides: PhaseOverrides;
  manual: ManualTargets;
  micros: Record<string, number> | null;
}

export const PSMF_MICRO_PRESET: Record<string, number> = {
  sodium: 2300,
  potassium: 3500,
  magnesium: 400,
  calcium: 1000,
};

export const DEFAULT_MANUAL_TARGETS: ManualTargets = {
  kcal: 2000,
  protein: 150,
  carbs: 225,
  fat: 65,
};

export function defaultPhaseParams(mode: PhaseMode): EffectivePhaseParams {
  const proteinPerKg = mode === 'gain' ? 1.8 : 2.0;
  const fatPerKg = mode === 'gain' ? 1.0 : 0.8;
  const rate = mode === 'cut' ? 0.5 : mode === 'gain' ? 0.25 : 0;
  return {
    rateType: 'kg',
    rate,
    proteinPerKg,
    fatPerKg,
    psmfProteinPerKg: 2.6,
    psmfCarbCap: 30,
    psmfFatCap: 20,
    psmfRefeedFatCap: 50,
    refeedDays: [],
    refeedCount: 0,
    stepMode: mode === 'psmf' || mode === 'manual' ? 'off' : 'live',
    plannedSteps: null,
    bodyFatPct: null,
    overrides: {},
    manual: { ...DEFAULT_MANUAL_TARGETS },
    micros: mode === 'psmf' ? { ...PSMF_MICRO_PRESET } : null,
  };
}

export function normalizePhaseParams(mode: PhaseMode, params: PhaseParams | null | undefined): EffectivePhaseParams {
  const base = defaultPhaseParams(mode);
  const p = params ?? {};
  return {
    rateType: p.rateType ?? base.rateType,
    rate: typeof p.rate === 'number' && Number.isFinite(p.rate) ? p.rate : base.rate,
    proteinPerKg: typeof p.proteinPerKg === 'number' ? p.proteinPerKg : base.proteinPerKg,
    fatPerKg: typeof p.fatPerKg === 'number' ? p.fatPerKg : base.fatPerKg,
    psmfProteinPerKg: typeof p.psmfProteinPerKg === 'number' ? p.psmfProteinPerKg : base.psmfProteinPerKg,
    psmfCarbCap: typeof p.psmfCarbCap === 'number' ? p.psmfCarbCap : base.psmfCarbCap,
    psmfFatCap: typeof p.psmfFatCap === 'number' ? p.psmfFatCap : base.psmfFatCap,
    psmfRefeedFatCap:
      typeof p.psmfRefeedFatCap === 'number' ? p.psmfRefeedFatCap : base.psmfRefeedFatCap,
    refeedDays: Array.isArray(p.refeedDays) ? [...p.refeedDays] : base.refeedDays,
    refeedCount: typeof p.refeedCount === 'number' ? p.refeedCount : base.refeedCount,
    stepMode: p.stepMode === 'live' || p.stepMode === 'next' || p.stepMode === 'off' ? p.stepMode : base.stepMode,
    plannedSteps:
      p.plannedSteps === null || p.plannedSteps === undefined
        ? base.plannedSteps
        : Number.isFinite(p.plannedSteps)
          ? p.plannedSteps
          : base.plannedSteps,
    bodyFatPct:
      p.bodyFatPct === null || p.bodyFatPct === undefined
        ? base.bodyFatPct
        : Number.isFinite(p.bodyFatPct)
          ? p.bodyFatPct
          : base.bodyFatPct,
    overrides: { ...(p.overrides ?? {}) },
    manual: { ...(p.manual ?? base.manual) },
    micros: p.micros ? { ...p.micros } : base.micros ? { ...base.micros } : null,
  };
}

export function rateKgPerWeek(params: EffectivePhaseParams, trendKg: number): number {
  if (params.rateType === 'percent') return (trendKg * params.rate) / 100;
  return params.rate;
}

function round10(v: number): number {
  return Math.round(v / 10) * 10;
}

function macroSum(p: number, c: number, f: number): number {
  return p * 4 + c * 4 + f * 9;
}

export interface PhaseTargetNumbers {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  intendedKcal: number | null;
  carbsZeroedByBudget: boolean;
}

export interface ComputePhaseTargetsOptions {
  e: number;
  trendKg: number;
  bodyFatPct?: number | null;
  refeed: boolean;
  kcalPerKg: number;
  overrides?: PhaseOverrides;
}

/** G8: the target engine for one phase day, before step adjustments. No floors or caps. */
export function computePhaseTargets(
  mode: PhaseMode,
  params: EffectivePhaseParams,
  opts: ComputePhaseTargetsOptions,
): PhaseTargetNumbers {
  const { e, trendKg, refeed, kcalPerKg } = opts;
  const overrides = opts.overrides ?? params.overrides;
  const finish = (
    kcal: number,
    protein: number,
    carbs: number,
    fat: number,
    intendedKcal: number | null,
    zeroed: boolean,
  ): PhaseTargetNumbers => {
    let k = kcal;
    let p = protein;
    let c = carbs;
    let f = fat;
    if (typeof overrides.kcal === 'number' && Number.isFinite(overrides.kcal)) k = overrides.kcal;
    if (typeof overrides.protein === 'number' && Number.isFinite(overrides.protein)) p = overrides.protein;
    if (typeof overrides.carbs === 'number' && Number.isFinite(overrides.carbs)) c = overrides.carbs;
    if (typeof overrides.fat === 'number' && Number.isFinite(overrides.fat)) f = overrides.fat;
    return { kcal: k, protein: p, carbs: c, fat: f, intendedKcal, carbsZeroedByBudget: zeroed };
  };

  if (mode === 'manual') {
    const m = params.manual;
    return finish(
      Number.isFinite(m.kcal) ? m.kcal : 0,
      Number.isFinite(m.protein) ? m.protein : 0,
      Number.isFinite(m.carbs) ? m.carbs : 0,
      Number.isFinite(m.fat) ? m.fat : 0,
      m.kcal,
      false,
    );
  }

  if (mode === 'psmf') {
    const bfRaw = params.bodyFatPct ?? opts.bodyFatPct;
    const bf = typeof bfRaw === 'number' && bfRaw > 14 && bfRaw < 70 ? bfRaw : 20;
    const lean = trendKg * (1 - bf / 100);
    const protein = Math.round(params.psmfProteinPerKg * lean);
    if (refeed) {
      const fat = Math.round(params.psmfRefeedFatCap);
      const intended = e;
      const remaining = intended - protein * 4 - fat * 9;
      if (remaining <= 0) {
        const c = 0;
        return finish(macroSum(protein, c, fat), protein, c, fat, intended, true);
      }
      const carbs = Math.max(0, Math.round(remaining / 4));
      return finish(round10(intended), protein, carbs, fat, intended, false);
    }
    const carbs = Math.round(params.psmfCarbCap);
    const fat = Math.round(params.psmfFatCap);
    const sum = macroSum(protein, carbs, fat);
    return finish(round10(sum), protein, carbs, fat, null, false);
  }

  const maintenanceRule = (targetKcal: number): PhaseTargetNumbers => {
    const protein = Math.round(params.proteinPerKg * trendKg);
    const fat = Math.round(params.fatPerKg * trendKg);
    const remaining = targetKcal - protein * 4 - fat * 9;
    if (remaining <= 0) {
      return finish(macroSum(protein, 0, fat), protein, 0, fat, targetKcal, true);
    }
    const carbs = Math.max(0, Math.round(remaining / 4));
    return finish(round10(targetKcal), protein, carbs, fat, targetKcal, false);
  };

  if (refeed) return maintenanceRule(e);

  if (mode === 'maintain' || mode === 'diet_break') {
    return maintenanceRule(e);
  }

  const rateKg = rateKgPerWeek(params, trendKg);
  const deltaKcal = (rateKg * kcalPerKg) / 7;
  const intended = mode === 'cut' ? e - deltaKcal : e + deltaKcal;
  return maintenanceRule(intended);
}

export interface StepContext {
  hasStepData: boolean;
  averageSteps: number | null;
  todaySteps: number | null;
  yesterdaySteps: number | null;
}

export interface ResolvedTargets {
  targets: Targets;
  mode: PhaseMode | null;
  refeed: boolean;
  stepMode: StepMode | null;
  stepKcal: number;
  extraStepsKcal: number;
  overridesApplied: boolean;
  params: EffectivePhaseParams | null;
}

function weekdayMonIndex(date: string): number {
  return (parseDateKey(date).getDay() + 6) % 7; // 0 Mon .. 6 Sun
}

/** G5: refeed days by weekday list, or by count per week evenly spread Mon–Sun. */
export function isRefeedDay(phase: Pick<Phase, 'params' | 'startDate'>, date: string): boolean {
  const params = phase.params ?? {};
  const days = Array.isArray(params.refeedDays) ? params.refeedDays : [];
  const weekday = parseDateKey(date).getDay();
  if (days.length > 0) return days.includes(weekday);
  const count = Math.max(0, Math.min(7, Math.floor(params.refeedCount ?? 0)));
  if (count <= 0) return false;
  const todayIdx = weekdayMonIndex(date);
  for (let i = 0; i < count; i++) {
    if (Math.floor((i * 7) / count) === todayIdx) return true;
  }
  return false;
}

/** N5: apply the phase's step setting; step changes go to carbs only. */
export function applyStepAdjustment(
  base: PhaseTargetNumbers,
  params: EffectivePhaseParams,
  profile: Profile,
  trendKg: number,
  steps: StepContext,
): { targets: PhaseTargetNumbers; stepKcal: number; extraStepsKcal: number } {
  const mode = params.stepMode;
  if (!steps.hasStepData || mode === 'off') {
    return { targets: base, stepKcal: 0, extraStepsKcal: 0 };
  }
  const planned = params.plannedSteps ?? profile.stepGoal;
  const cW = profile.kcalPerStepKg * trendKg;
  let delta = 0;
  let extraOverPlan = 0;
  if (mode === 'live') {
    const avg = steps.averageSteps ?? 0;
    const today = steps.todaySteps ?? 0;
    const effective = Math.max(today, planned);
    delta = cW * (effective - avg);
    extraOverPlan = cW * Math.max(0, today - planned);
  } else if (mode === 'next') {
    const yesterday = steps.yesterdaySteps ?? planned;
    delta = cW * (yesterday - planned);
  }
  if (delta === 0) {
    return { targets: base, stepKcal: 0, extraStepsKcal: extraOverPlan };
  }
  let carbs = base.carbs + delta / 4;
  let actualDelta = delta;
  if (carbs < 0) {
    actualDelta = -base.carbs * 4;
    carbs = 0;
  }
  const roundedCarbs = Math.round(carbs);
  const roundedDelta = Math.round(actualDelta);
  return {
    targets: {
      ...base,
      carbs: roundedCarbs,
      kcal: Math.round(base.kcal + actualDelta),
    },
    stepKcal: roundedDelta,
    extraStepsKcal: Math.round(extraOverPlan),
  };
}

export interface ResolveTargetsInput {
  phase: Phase | null;
  date: string;
  profile: Profile;
  v1Targets: Targets;
  e: number;
  trendKg: number;
  bodyFatPct: number | null;
  steps: StepContext;
  /** Optionally override refeed detection (e.g. check-in preview day). */
  refeedOverride?: boolean;
}

/** Resolution by date: active phase, then refeed weekday, then overrides, then live steps. */
export function resolveTargetsForDate(input: ResolveTargetsInput): ResolvedTargets {
  const { phase, date, profile, v1Targets, e, trendKg, bodyFatPct, steps } = input;
  if (!phase) {
    return {
      targets: v1Targets,
      mode: null,
      refeed: false,
      stepMode: null,
      stepKcal: 0,
      extraStepsKcal: 0,
      overridesApplied: false,
      params: null,
    };
  }
  const params = normalizePhaseParams(phase.mode, phase.params);
  const refeed = input.refeedOverride ?? isRefeedDay(phase, date);
  const base = computePhaseTargets(phase.mode, params, {
    e,
    trendKg,
    bodyFatPct: params.bodyFatPct ?? bodyFatPct,
    refeed,
    kcalPerKg: profile.kcalPerKg,
  });
  const adjusted = applyStepAdjustment(base, params, profile, trendKg, steps);
  const micros = params.micros && Object.keys(params.micros).length > 0 ? params.micros : v1Targets.micros;
  const overridesApplied = Object.values(params.overrides ?? {}).some(
    (v) => typeof v === 'number' && Number.isFinite(v),
  );
  return {
    targets: {
      kcal: adjusted.targets.kcal,
      protein: adjusted.targets.protein,
      carbs: adjusted.targets.carbs,
      fat: adjusted.targets.fat,
      micros,
    },
    mode: phase.mode,
    refeed,
    stepMode: params.stepMode,
    stepKcal: adjusted.stepKcal,
    extraStepsKcal: adjusted.extraStepsKcal,
    overridesApplied,
    params,
  };
}

/** For the check-in proposal: targets without today's live step variation. */
export function computeProposalTargets(
  phase: Phase,
  date: string,
  profile: Profile,
  e: number,
  trendKg: number,
  bodyFatPct: number | null,
): PhaseTargetNumbers {
  const params = normalizePhaseParams(phase.mode, phase.params);
  const base = computePhaseTargets(phase.mode, params, {
    e,
    trendKg,
    bodyFatPct: params.bodyFatPct ?? bodyFatPct,
    refeed: isRefeedDay(phase, date),
    kcalPerKg: profile.kcalPerKg,
  });
  return base;
}

export function defaultPsmfParams(): PhaseParams {
  return {
    psmfProteinPerKg: 2.6,
    psmfCarbCap: 30,
    psmfFatCap: 20,
    psmfRefeedFatCap: 50,
    stepMode: 'off',
    micros: { ...PSMF_MICRO_PRESET },
  };
}
