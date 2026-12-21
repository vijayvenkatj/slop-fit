import { addDaysKey } from '../../dates';
import type { LogEntry } from '../../logs';
import { buildTrendSeries, findTrendCrossing, trendOnDate, trendRate } from '../trend';
import {
  averageStepsForDates,
  blendBurn,
  burnSplit,
  confidenceFromCounts,
  estimateBurn,
  smoothWeeklyEstimate,
  startingEstimate,
  basalMetabolicRate,
} from '../burn';
import {
  computePhaseTargets,
  defaultPhaseParams,
  isRefeedDay,
  normalizePhaseParams,
  resolveTargetsForDate,
  rateKgPerWeek,
  PSMF_MICRO_PRESET,
} from '../targets';
import { goalDateForWeight, resolvePlanTimeline, waterShiftDates, timelinePhaseForDate, phaseTransitionStarts } from '../plans';
import {
  burnChangeText,
  checkinWeekRange,
  estimateCheckinBurn,
  lastWeekHeadline,
  lastWeekSummary,
  latestCheckinDate,
  weekStepAverages,
} from '../checkin';
import { adherenceWeek, bodyRows, phaseHistoryRows, stepsChartData } from '../metrics';
import type { Phase, Plan, Profile, StepEntry } from '../types';

const profile: Profile = {
  sex: 'male',
  birthYear: 1998,
  heightCm: 175,
  activity: 'light',
  checkinWeekday: 1,
  kcalPerKg: 7700,
  kcalPerStepKg: 0.0005,
  advancedDiets: false,
  stepGoal: 10000,
};

function log(date: string, kcal: number, protein = 100): LogEntry {
  return {
    date,
    meal: 'lunch',
    itemType: 'food',
    itemId: 1,
    name: 'Food',
    amount: 100,
    unit: 'g',
    grams: 100,
    nutrients: { kcal, protein, carbs: 200, fat: 60, fiber: 0, sugar: 0, micros: {} },
  };
}

function phase(p: Partial<Phase>): Phase {
  return {
    position: 0,
    mode: 'cut',
    startDate: '2026-11-02',
    endWeeks: null,
    endWeightKg: null,
    endDate: null,
    params: {},
    ...p,
  };
}

describe('coach trend weight (E1)', () => {
  it('uses a gap-aware EWMA and carries trend on unweighed days', () => {
    const weights = [
      { date: '2026-12-01', kg: 80 },
      { date: '2026-12-02', kg: 79 },
      { date: '2026-12-05', kg: 78.5 },
    ];
    const series = buildTrendSeries(weights, '2026-12-06');
    expect(series).toHaveLength(6);
    // day 1 seeds
    expect(series[0].trend).toBeCloseTo(80);
    // daily step: 80 + 0.1*(79-80) = 79.9
    expect(series[1].trend).toBeCloseTo(79.9);
    // no weigh-in days carry
    expect(series[2].trend).toBeCloseTo(79.9);
    expect(series[3].trend).toBeCloseTo(79.9);
    // 3 days since last weigh-in: alpha = 1 - 0.9^3
    const alpha3 = 1 - Math.pow(0.9, 3);
    const expected = 79.9 + alpha3 * (78.5 - 79.9);
    expect(series[4].trend).toBeCloseTo(expected);
    expect(series[4].weightKg).toBe(78.5);
    // a 3-day gap gives the same weight to the reading as three daily steps at that reading
    const gap = buildTrendSeries(
      [
        { date: '2026-12-01', kg: 80 },
        { date: '2026-12-04', kg: 79.7 },
      ],
      '2026-12-04',
    );
    const threeDaily = buildTrendSeries(
      [
        { date: '2026-12-01', kg: 80 },
        { date: '2026-12-02', kg: 79.7 },
        { date: '2026-12-03', kg: 79.7 },
        { date: '2026-12-04', kg: 79.7 },
      ],
      '2026-12-04',
    );
    expect(gap[gap.length - 1].trend).toBeCloseTo(threeDaily[threeDaily.length - 1].trend, 6);
  });

  it('reports 14 and 28 day rates from the trend', () => {
    const weights = Array.from({ length: 31 }, (_, i) => ({
      date: addDaysKey('2026-12-01', i),
      kg: 85 - i * 0.1,
    }));
    const series = buildTrendSeries(weights, '2026-12-31');
    const rate = trendRate(series, '2026-12-31');
    expect(rate.kgPerWeek14).toBeLessThan(-0.5);
    expect(rate.kgPerWeek28).toBeLessThan(-0.5);
    expect(rate.pctPerWeek28).not.toBeNull();
    expect(findTrendCrossing(series, '2026-11-30', 83, 'down')).not.toBeNull();
    expect(trendOnDate(series, '2027-01-05')?.toFixed(3)).toBe(series[series.length - 1].trend.toFixed(3));
  });
});

describe('coach burn estimate (E2, E3, E5, E6, E7, N3, N4)', () => {
  it('computes Katch-McArdle or Mifflin and applies activity or steps', () => {
    const katch = basalMetabolicRate(profile, 82.6, 19.4, '2026-12-21');
    expect(katch.method).toBe('katch');
    expect(katch.bmr).toBeCloseTo(370 + 21.6 * 82.6 * (1 - 0.194), 5);
    const mifflin = basalMetabolicRate(profile, 82.6, null, '2026-12-21');
    expect(mifflin.method).toBe('mifflin');
    expect(mifflin.bmr).toBeCloseTo(10 * 82.6 + 6.25 * 175 - 5 * 28 + 5, 5);
    const start = startingEstimate(profile, 82.6, 19.4, '2026-12-21', null);
    expect(start.estimate).toBeCloseTo(katch.bmr * 1.375, 5);
    const withSteps = startingEstimate(profile, 82.6, 19.4, '2026-12-21', 11400);
    expect(withSteps.usedSteps).toBe(true);
    expect(withSteps.estimate).toBeCloseTo(katch.bmr * 1.2 + 0.0005 * 82.6 * 11400, 5);
  });

  it('derives the sample daily burn 2,640 from 2,050 eaten and a 1.61 kg trend drop over 21 days', () => {
    const today = '2026-12-21';
    // last 28 days ending today: 24 Nov .. 21 Dec. Exclude water-shift week 7-13 Dec -> 21 days
    const waterDates = new Set<string>();
    for (let i = 0; i < 7; i++) waterDates.add(addDaysKey('2026-12-07', i));
    const windowDates = last28(today).filter((d) => !waterDates.has(d));
    expect(windowDates).toHaveLength(21);
    const logs: LogEntry[] = windowDates.map((d) => log(d, 2050));
    // linear downward trend so the included 21 days sum to -1.61 kg
    const trendAtOffset = (date: string) => {
      const offset = Math.round((new Date(today + 'T00:00:00').getTime() - new Date(date + 'T00:00:00').getTime()) / 86400000);
      return 84.21 + (offset * 1.61) / 21;
    };
    const trendSeries = Array.from({ length: 40 }, (_, i) => {
      const date = addDaysKey('2026-11-12', i);
      return { date, trend: trendAtOffset(date), weightKg: null };
    }).filter((p) => p.date <= today);
    const weights = windowDates.map((date) => ({ date, kg: trendAtOffset(date) }));
    const burn = estimateBurn({
      profile,
      today,
      logs,
      weights,
      trendSeries,
      dayFlags: [],
      waterShiftDates: waterDates,
      steps: [],
      bodyFatPct: 19.4,
    });
    expect(burn.windowDays).toBe(21);
    expect(burn.countedDays).toBe(21);
    expect(burn.averageIntake).toBeCloseTo(2050);
    expect(burn.effectiveTrendChange).toBeCloseTo(-1.61, 2);
    expect(burn.observed).toBeCloseTo(2050 + (1.61 * 7700) / 21, 2);
    expect(Math.round(burn.observed!)).toBe(2640);
    expect(burn.confidence).toBe('high');
  });

  it('does not turn one weigh-in and a flat carried trend into observed burn', () => {
    const today = '2026-12-21';
    const window = last28(today);
    const logs = window.slice(-21).map((d) => log(d, 1800));
    const weights = [{ date: today, kg: 80 }];
    const trendSeries = buildTrendSeries(weights, today);
    const burn = estimateBurn({
      profile,
      today,
      logs,
      weights,
      trendSeries,
      dayFlags: [],
      waterShiftDates: [],
      steps: [],
      bodyFatPct: 19.4,
    });
    expect(burn.countedDays).toBe(21);
    expect(burn.weighIns).toBe(1);
    expect(burn.observed).toBeNull();
    expect(burn.effectiveTrendChange).toBeNull();
    expect(burn.blended).toBeCloseTo(burn.formula, 6);
  });

  it('does not use a weigh-in pair that only brackets an excluded water-shift week', () => {
    const today = '2026-12-21';
    const waterDates = new Set<string>();
    for (let i = 0; i < 7; i++) waterDates.add(addDaysKey('2026-12-14', i));
    const windowDates = last28(today).filter((d) => !waterDates.has(d));
    const logs = windowDates.map((d) => log(d, 2050));
    // Only one included day (today) has a weigh-in; the prior reading is inside the excluded week.
    const weights = [
      { date: '2026-12-13', kg: 83 },
      { date: '2026-12-20', kg: 81.5 },
    ];
    const trendSeries = buildTrendSeries(weights, today);
    const burn = estimateBurn({
      profile,
      today,
      logs,
      weights,
      trendSeries,
      dayFlags: [],
      waterShiftDates: waterDates,
      steps: [],
      bodyFatPct: 19.4,
    });
    expect(burn.weighIns).toBe(1);
    expect(burn.observed).toBeNull();
    expect(burn.blended).toBeCloseTo(burn.formula, 6);
  });

  it('averages steps over days with readings and gates sparse step history', () => {
    const today = '2026-12-21';
    const dates = last28(today);
    const steps: StepEntry[] = dates.slice(-7).map((date) => ({
      date,
      count: 10000,
      source: 'health_connect',
    }));
    expect(averageStepsForDates(steps, dates)).toEqual({ average: 10000, hasData: true, daysWithData: 7 });
    const logs = dates.map((d) => log(d, 2000));
    const weights = dates.map((date, i) => ({ date, kg: 84 - i * 0.05 }));
    const trendSeries = buildTrendSeries(weights, today);
    const burn = estimateBurn({
      profile,
      today,
      logs,
      weights,
      trendSeries,
      dayFlags: [],
      waterShiftDates: [],
      steps,
      bodyFatPct: 19.4,
    });
    expect(burn.hasStepData).toBe(false);
    expect(burn.averageSteps).toBeNull();
  });

  it('blends over 21 days, smooths halfway and labels confidence by the lower count', () => {
    expect(blendBurn(2400, 2600, 0)).toBe(2400);
    expect(blendBurn(2400, 2600, 10.5)).toBeCloseTo(2500);
    expect(blendBurn(2400, 2600, 30)).toBe(2600);
    expect(smoothWeeklyEstimate(2400, 2600)).toBe(2500);
    expect(smoothWeeklyEstimate(null, 2600)).toBe(2600);
    expect(confidenceFromCounts(21, 12)).toBe('high');
    expect(confidenceFromCounts(20, 12)).toBe('medium');
    expect(confidenceFromCounts(21, 11)).toBe('medium');
    expect(confidenceFromCounts(14, 8)).toBe('medium');
    expect(confidenceFromCounts(13, 20)).toBe('low');
    expect(confidenceFromCounts(20, 7)).toBe('low');
  });

  it('splits burn into body and steps and averages window steps', () => {
    const split = burnSplit(2640, 82.6, 11400, 0.0005, true);
    expect(split.steps).toBeCloseTo(470.82, 2);
    expect(split.body).toBeCloseTo(2640 - 470.82, 2);
    expect(burnSplit(2640, 82.6, null, 0.0005, false)).toEqual({ body: 2640, steps: 0, base: 2640 });
  });
});

function last28(today: string): string[] {
  const out: string[] = [];
  for (let i = 27; i >= 0; i--) out.push(addDaysKey(today, -i));
  return out;
}

describe('coach target engine (G5, G6, G7, G8, G9, N3, N5, N6)', () => {
  it('matches the sample Lose plan: 2,640 burn, 0.5 kg/week -> 2,090 kcal, 165 P, 209 C, 66 F', () => {
    const params = defaultPhaseParams('cut');
    expect(rateKgPerWeek(params, 82.6)).toBe(0.5);
    const t = computePhaseTargets('cut', params, {
      e: 2640,
      trendKg: 82.6,
      refeed: false,
      kcalPerKg: 7700,
    });
    expect(t.kcal).toBe(2090);
    expect(t.protein).toBe(165);
    expect(t.fat).toBe(66);
    expect(t.carbs).toBe(209);
  });

  it('matches the sample PSMF numbers: 2.6 × 66.6 kg lean = 173 P, 30 C, 20 F, about 990 kcal', () => {
    const params = defaultPhaseParams('psmf');
    const t = computePhaseTargets('psmf', params, {
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      refeed: false,
      kcalPerKg: 7700,
    });
    expect(t.protein).toBe(173);
    expect(t.carbs).toBe(30);
    expect(t.fat).toBe(20);
    expect(t.kcal).toBe(990);
    expect(t.kcal).toBeCloseTo(4 * 173 + 4 * 30 + 9 * 20, -1);
  });

  it('uses lean body-fat values at or below 14% instead of coercing them to 20%', () => {
    const psmf = defaultPhaseParams('psmf');
    const twelve = computePhaseTargets('psmf', psmf, {
      e: 2640, trendKg: 82.6, bodyFatPct: 12, refeed: false, kcalPerKg: 7700,
    });
    const fourteen = computePhaseTargets('psmf', psmf, {
      e: 2640, trendKg: 82.6, bodyFatPct: 14, refeed: false, kcalPerKg: 7700,
    });
    expect(twelve.protein).toBe(Math.round(2.6 * 82.6 * 0.88));
    expect(fourteen.protein).toBe(Math.round(2.6 * 82.6 * 0.86));
    expect(twelve.protein).not.toBe(Math.round(2.6 * 82.6 * 0.8));
  });

  it('supports PSMF refeed days, rate in %, and gain / maintain / diet break rules', () => {
    const psmf = defaultPhaseParams('psmf');
    const refeed = computePhaseTargets('psmf', psmf, {
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      refeed: true,
      kcalPerKg: 7700,
    });
    expect(refeed.kcal).toBe(2640);
    expect(refeed.protein).toBe(173);
    expect(refeed.fat).toBe(50);
    expect(refeed.carbs).toBe(375);

    const cutPct = normalizePhaseParams('cut', { rateType: 'percent', rate: 0.5 });
    expect(rateKgPerWeek(cutPct, 80)).toBeCloseTo(0.4);
    const cut = computePhaseTargets('cut', cutPct, { e: 2640, trendKg: 80, refeed: false, kcalPerKg: 7700 });
    expect(cut.kcal).toBeCloseTo(2640 - 440, -1);

    const maintain = computePhaseTargets('maintain', defaultPhaseParams('maintain'), {
      e: 2600,
      trendKg: 80,
      refeed: false,
      kcalPerKg: 7700,
    });
    expect(maintain.kcal).toBe(2600);
    expect(computePhaseTargets('diet_break', defaultPhaseParams('diet_break'), {
      e: 2600, trendKg: 80, refeed: false, kcalPerKg: 7700,
    }).kcal).toBe(2600);
    const gain = computePhaseTargets('gain', defaultPhaseParams('gain'), {
      e: 2600, trendKg: 80, refeed: false, kcalPerKg: 7700,
    });
    expect(gain.kcal).toBe(2600 + Math.round((0.25 * 7700) / 7 / 10) * 10);
    expect(gain.protein).toBe(144);
    expect(gain.fat).toBe(80);
  });

  it('lets protein and fat use the whole budget, sets carbs to 0 and kcal to the macro sum', () => {
    const params = normalizePhaseParams('cut', { rate: 0, proteinPerKg: 2, fatPerKg: 0.8 });
    const t = computePhaseTargets('cut', params, { e: 800, trendKg: 100, refeed: false, kcalPerKg: 7700 });
    expect(t.protein).toBe(200);
    expect(t.fat).toBe(80);
    expect(t.carbs).toBe(0);
    expect(t.carbsZeroedByBudget).toBe(true);
    expect(t.kcal).toBe(4 * 200 + 9 * 80);
  });

  it('accepts any rate and any low calorie target without floors, caps or warnings (G7)', () => {
    const fast = normalizePhaseParams('cut', { rate: 5 });
    const t = computePhaseTargets('cut', fast, { e: 2640, trendKg: 80, refeed: false, kcalPerKg: 7700 });
    expect(t.intendedKcal).toBeCloseTo(2640 - (5 * 7700) / 7, 0);
    const low = normalizePhaseParams('cut', { rate: 0.5 });
    const lowT = computePhaseTargets('cut', low, { e: 1000, trendKg: 10, refeed: false, kcalPerKg: 7700 });
    expect(lowT.kcal).toBe(450);
    expect(lowT.kcal).toBeLessThan(800);
    const psmf = computePhaseTargets('psmf', defaultPhaseParams('psmf'), {
      e: 1200, trendKg: 90, bodyFatPct: 15, refeed: false, kcalPerKg: 7700,
    });
    expect(psmf.kcal).toBeLessThan(1200);
    expect(psmf.kcal).toBeGreaterThan(0);
  });

  it('applies per-number overrides and manual mode', () => {
    const override = normalizePhaseParams('cut', { overrides: { kcal: 1800, protein: 140 } });
    const t = computePhaseTargets('cut', override, { e: 2640, trendKg: 82.6, refeed: false, kcalPerKg: 7700 });
    expect(t.kcal).toBe(1800);
    expect(t.protein).toBe(140);
    expect(t.fat).toBe(66);
    const manual = normalizePhaseParams('manual', { manual: { kcal: 2222, protein: 111, carbs: 222, fat: 33 } });
    const m = computePhaseTargets('manual', manual, { e: 2640, trendKg: 82.6, refeed: false, kcalPerKg: 7700 });
    expect(m).toMatchObject({ kcal: 2222, protein: 111, carbs: 222, fat: 33 });
  });

  it('detects refeed days by weekday and by count per week', () => {
    const sat = phase({ params: { refeedDays: [6] } });
    expect(isRefeedDay(sat, '2026-12-19')).toBe(true); // Saturday
    expect(isRefeedDay(sat, '2026-12-18')).toBe(false);
    const twice = phase({ params: { refeedCount: 2 } });
    expect(isRefeedDay(twice, '2026-12-21')).toBe(true); // Monday
    expect(isRefeedDay(twice, '2026-12-24')).toBe(true); // Thursday
    expect(isRefeedDay(twice, '2026-12-22')).toBe(false);
  });

  it('applies Live, Next day and Off step settings to carbs only (N5/N6)', () => {
    const cut = phase({ mode: 'cut', params: { plannedSteps: 10000 } });
    const steps = {
      hasStepData: true,
      averageSteps: 10000,
      todaySteps: 14560,
      yesterdaySteps: 12000,
    };
    const live = resolveTargetsForDate({
      phase: cut,
      date: '2026-12-21',
      profile,
      v1Targets: { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} },
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      steps,
    });
    // 4,560 extra steps × 0.0005 × 82.6 = 188 kcal -> carbs +47
    expect(live.targets.protein).toBe(165);
    expect(live.targets.fat).toBe(66);
    expect(live.targets.kcal).toBe(2090 + 188);
    expect(live.targets.carbs).toBe(209 + 47);
    expect(live.extraStepsKcal).toBe(188);

    const nextPhase = phase({ mode: 'cut', params: { stepMode: 'next', plannedSteps: 10000 } });
    const next = resolveTargetsForDate({
      phase: nextPhase,
      date: '2026-12-21',
      profile,
      v1Targets: { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} },
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      steps,
    });
    expect(next.targets.kcal).toBe(2090 + 83); // (12000-10000)*0.0005*82.6 = 82.6 -> 83
    expect(next.targets.carbs).toBe(209 + 21);

    const offPhase = phase({ mode: 'cut', params: { stepMode: 'off' } });
    const off = resolveTargetsForDate({
      phase: offPhase,
      date: '2026-12-21',
      profile,
      v1Targets: { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} },
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      steps,
    });
    expect(off.targets.kcal).toBe(2090);
    expect(off.targets.carbs).toBe(209);

    const noData = resolveTargetsForDate({
      phase: cut,
      date: '2026-12-21',
      profile,
      v1Targets: { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} },
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      steps: { ...steps, hasStepData: false, averageSteps: null },
    });
    expect(noData.targets.kcal).toBe(2090);

    // Next-day is anchored to the measured average, not an arbitrary planned goal.
    const sameAsUsual = resolveTargetsForDate({
      phase: nextPhase,
      date: '2026-12-21',
      profile,
      v1Targets: { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} },
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      steps: { hasStepData: true, averageSteps: 5000, todaySteps: 5000, yesterdaySteps: 5000 },
    });
    expect(sameAsUsual.targets.kcal).toBe(2090);
  });

  it('falls back to v1 targets when no weigh-in exists yet', () => {
    const v1 = { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} };
    const res = resolveTargetsForDate({
      phase: phase({ mode: 'cut' }),
      date: '2026-12-21',
      profile,
      v1Targets: v1,
      e: 0,
      trendKg: 0,
      bodyFatPct: null,
      steps: { hasStepData: false, averageSteps: null, todaySteps: null, yesterdaySteps: null },
    });
    expect(res.targets).toEqual(v1);
    expect(res.mode).toBe('cut');
  });

  it('exposes the editable PSMF micronutrient preset as resolved targets', () => {
    const psmf = phase({ mode: 'psmf', params: { micros: { ...PSMF_MICRO_PRESET, sodium: 2000 } } });
    const resolved = resolveTargetsForDate({
      phase: psmf,
      date: '2026-12-21',
      profile,
      v1Targets: { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: { iron: 18 } },
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      steps: { hasStepData: false, averageSteps: null, todaySteps: null, yesterdaySteps: null },
    });
    expect(resolved.targets.micros.sodium).toBe(2000);
    expect(resolved.targets.micros.potassium).toBe(3500);
    expect(resolved.mode).toBe('psmf');
  });
});

describe('coach plans and phases (G2, G4, G5, G11, M5)', () => {
  const series = Array.from({ length: 80 }, (_, i) => ({
    date: addDaysKey('2026-10-20', i),
    trend: 86 - i * 0.07,
    weightKg: null,
  }));

  it('ends phases by weeks, date and weight and starts the next automatically', () => {
    const plan: Plan = {
      name: 'Plan',
      active: true,
      phases: [
        phase({ position: 0, mode: 'maintain', startDate: '2026-10-26', endWeeks: 1 }),
        phase({ position: 1, mode: 'cut', startDate: '2026-11-02', endWeeks: 4 }),
        phase({ position: 2, mode: 'diet_break', startDate: '2026-11-30', endWeeks: 1 }),
        phase({ position: 3, mode: 'cut', startDate: '2026-12-07', endWeightKg: 78, params: { rate: 0.5 } }),
      ],
    };
    const timeline = resolvePlanTimeline(plan, series, '2026-12-21');
    expect(timeline.current?.phase.mode).toBe('cut');
    expect(timeline.current?.startDate).toBe('2026-12-07');
    expect(timeline.current?.weekIndex).toBe(3);
    expect(timeline.done.map((d) => d.phase.mode)).toEqual(['maintain', 'cut', 'diet_break']);
    expect(timeline.done[0].actualEndDate).toBe('2026-11-01');
    expect(timeline.done[1].actualEndDate).toBe('2026-11-29');
    expect(timeline.done[2].actualEndDate).toBe('2026-12-06');
    expect(timeline.next?.implicitMaintain).toBe(true);
    expect(timelinePhaseForDate(timeline, '2026-11-15')?.phase.mode).toBe('cut');
    expect(goalDateForWeight(82.6, 78, 0.5, '2026-12-21')).toBe('2027-02-24');
  });

  it('auto-starts a maintain phase when a weight-ended last phase reaches its goal', () => {
    const plan: Plan = {
      name: 'Goal',
      active: true,
      phases: [phase({ position: 0, mode: 'cut', startDate: '2026-11-02', endWeightKg: 82.2, params: { rate: 0.5 } })],
    };
    const timeline = resolvePlanTimeline(plan, series, '2026-12-21');
    expect(timeline.goalReached?.weightKg).toBe(82.2);
    expect(timeline.current?.implicit).toBe(true);
    expect(timeline.current?.phase.mode).toBe('maintain');
    expect(timeline.current?.startDate).toBe(addDaysKey(timeline.goalReached!.date, 1));
  });

  it('reports the latest goal reached today even after an earlier phase hit its goal', () => {
    const plan: Plan = {
      name: 'Again',
      active: true,
      phases: [
        phase({ position: 0, mode: 'cut', startDate: '2026-10-20', endWeightKg: 84, params: { rate: 0.5 } }),
        phase({ position: 1, mode: 'maintain', startDate: '2026-11-19', endWeeks: 1 }),
        phase({ position: 2, mode: 'cut', startDate: '2026-11-26', endWeightKg: 81.66, params: { rate: 0.5 } }),
      ],
    };
    const timeline = resolvePlanTimeline(plan, series, '2026-12-21');
    expect(timeline.current?.phase.position).toBe(2);
    expect(timeline.goalReached?.date).toBe('2026-12-21');
    expect(timeline.goalReached?.weightKg).toBeCloseTo(81.66, 2);
    expect(timelinePhaseForDate(timeline, '2026-12-22')?.implicit).toBe(true);
  });

  it('marks 7 water-shift days after a phase change of at least 100 g carbs', () => {
    const plan: Plan = {
      name: 'Plan',
      active: true,
      phases: [
        phase({ position: 0, mode: 'diet_break', startDate: '2026-11-30', endWeeks: 1 }),
        phase({ position: 1, mode: 'cut', startDate: '2026-12-07', endWeeks: 4 }),
      ],
    };
    const timeline = resolvePlanTimeline(plan, series, '2026-12-21');
    expect(phaseTransitionStarts(timeline)).toHaveLength(1);
    const shifts = waterShiftDates(timeline, profile, 83.5, 19.4, 2400);
    expect(shifts.has('2026-12-07')).toBe(true);
    expect(shifts.has('2026-12-13')).toBe(true);
    expect(shifts.has('2026-12-14')).toBe(false);
  });

  it('keeps a weight-ended Lose phase active past its projected end date', () => {
    const plan: Plan = {
      name: 'Plan',
      active: true,
      phases: [phase({ position: 0, mode: 'cut', startDate: '2026-11-02', endWeightKg: 78, params: { rate: 0.5 } })],
    };
    const timeline = resolvePlanTimeline(plan, series, '2026-11-20');
    expect(timeline.current?.phase.mode).toBe('cut');
    expect(timeline.current?.endReason).toBe('weight');
    expect(timelinePhaseForDate(timeline, '2027-06-01')?.phase.mode).toBe('cut');
  });

  it('does not extend the current phase into dates after its estimated end', () => {
    const plan: Plan = {
      name: 'Plan',
      active: true,
      phases: [
        phase({ position: 0, mode: 'cut', startDate: '2026-11-02', endWeeks: 4, params: { rate: 0.5 } }),
        phase({ position: 1, mode: 'maintain', startDate: '2026-11-30' }),
      ],
    };
    const timeline = resolvePlanTimeline(plan, series, '2026-11-20');
    expect(timelinePhaseForDate(timeline, '2026-11-29')?.phase.mode).toBe('cut');
    expect(timelinePhaseForDate(timeline, '2026-11-30')?.phase.mode).toBe('maintain');
    expect(timeline.current?.phase.mode).toBe('cut');
  });
});

describe('coach check-in and metrics (C1-C4, M4, M6, M7, M8)', () => {
  it('finds the latest check-in weekday and last week range', () => {
    expect(latestCheckinDate('2026-12-21', 1)).toBe('2026-12-21'); // Monday
    expect(latestCheckinDate('2026-12-20', 1)).toBe('2026-12-14');
    expect(latestCheckinDate('2026-12-23', 1)).toBe('2026-12-21');
    expect(checkinWeekRange('2026-12-21')).toMatchObject({
      fromDate: '2026-12-14',
      toDate: '2026-12-20',
      label: '14 – 20 Dec',
    });
  });

  it('summarises last week and phrases on-plan changes', () => {
    const series = buildTrendSeries(
      [
        { date: '2026-12-13', kg: 83.2 },
        { date: '2026-12-20', kg: 82.7 },
      ],
      '2026-12-20',
    );
    const summary = lastWeekSummary(
      [log('2026-12-14', 2000), log('2026-12-15', 2100)],
      [{ date: '2026-12-14', kg: 83.2 }, { date: '2026-12-17', kg: 82.9 }, { date: '2026-12-20', kg: 82.7 }],
      series,
      '2026-12-21',
    );
    expect(summary.daysLogged).toBe(2);
    expect(summary.weighIns).toBe(3);
    expect(summary.avgEatenKcal).toBe(2050);
    expect(summary.trendChangeKg).toBeLessThan(0);
    const text = lastWeekHeadline(-0.52, -0.5, true);
    expect(text.headline).toBe("You lost 0.52 kg.\nThat's on plan.");
    expect(text.aimLine).toBe('Your aim was 0.5 kg a week.');
    expect(lastWeekHeadline(null, 0.5, false).headline).toBe('No weigh-ins last week.');

    const skipped = lastWeekSummary(
      [log('2026-12-14', 2000), log('2026-12-15', 2500)],
      [{ date: '2026-12-14', kg: 83.2 }, { date: '2026-12-17', kg: 82.9 }, { date: '2026-12-20', kg: 82.7 }],
      series,
      '2026-12-21',
      [{ date: '2026-12-15', incomplete: true }],
    );
    expect(skipped.daysLogged).toBe(1);
    expect(skipped.avgEatenKcal).toBe(2000);
  });

  it('describes burn changes from steps', () => {
    expect(burnChangeText(2600, 2640, 11400, 9900)).toBe(
      'Up 40 kcal. You walked more: 11,400 steps a day, up from 9,900.',
    );
    expect(weekStepAverages([], '2026-12-21')).toEqual({
      lastWeekAvgSteps: null,
      previousWeekAvgSteps: null,
    });
  });

  it('uses the first blended check-in estimate directly without double smoothing toward the formula', () => {
    const asOf = '2026-12-20';
    const window = last28(asOf);
    const logs = window.map((d) => log(d, 2000));
    const weights = window.map((date, i) => ({ date, kg: 85 - i * 0.05 }));
    const trendSeries = buildTrendSeries(weights, asOf);
    const res = estimateCheckinBurn({
      profile,
      dueDate: '2026-12-21',
      logs,
      weights,
      trendSeries,
      dayFlags: [],
      waterShiftDatesFor: () => [],
      steps: [],
      bodyFatPct: 19.4,
      previousE: null,
    });
    expect(res.burn.observed).not.toBeNull();
    expect(res.newE).toBe(Math.round(res.rawBlended));
    expect(res.rawBlended).not.toBeCloseTo(res.formula, 0);
  });

  it('estimates the check-in burn with halfway smoothing', () => {
    const res = estimateCheckinBurn({
      profile,
      dueDate: '2026-12-21',
      logs: [log('2026-12-20', 2100)],
      weights: [{ date: '2026-12-20', kg: 82.6 }],
      trendSeries: [{ date: '2026-12-20', trend: 82.6, weightKg: 82.6 }],
      dayFlags: [],
      waterShiftDatesFor: () => [],
      steps: [],
      bodyFatPct: 19.4,
      previousE: 2400,
    });
    expect(res.asOfDate).toBe('2026-12-20');
    expect(res.newE).toBe(Math.round(2400 + 0.5 * (res.rawBlended - 2400)));
  });

  it('counts adherence ticks and protein hits for a week (M4)', () => {
    const logs = [
      log('2026-12-14', 2000, 140),
      log('2026-12-15', 2500, 100),
      log('2026-12-16', 1000, 40),
    ];
    const target = { kcal: 2000, protein: 120, carbs: 200, fat: 60, micros: {} };
    const week = adherenceWeek(logs, '2026-12-14', '2026-12-20', () => target);
    expect(week.onTargetCount).toBe(1);
    expect(week.proteinCount).toBe(1);
    expect(week.daysLogged).toBe(3);
    expect(week.days[0].onTarget).toBe(true);
    expect(week.days[1].onTarget).toBe(false);

    const marked = adherenceWeek(logs, '2026-12-14', '2026-12-20', () => target, [
      { date: '2026-12-16', incomplete: true },
    ]);
    expect(marked.daysLogged).toBe(2);
    expect(marked.days[2].logged).toBe(false);
    expect(marked.onTargetCount).toBe(1);
  });

  it('builds steps chart data and body sparkline rows (M6, M7)', () => {
    const steps: StepEntry[] = [
      { date: '2026-12-20', count: 12000, source: 'health_connect' },
      { date: '2026-12-19', count: 8000, source: 'health_connect' },
    ];
    const chart = stepsChartData(steps, '2026-12-20', 10000);
    expect(chart.days).toHaveLength(14);
    expect(chart.days[13]).toMatchObject({ count: 12000, reached: true });
    expect(chart.days[12]).toMatchObject({ count: 8000, reached: false });
    expect(chart.reachedCount).toBe(1);
    const rows = bodyRows([
      { date: '2026-12-01', values: { waist: 92, bodyFat: 22 } },
      { date: '2026-12-20', values: { waist: 88, bodyFat: 19.4 } },
    ]);
    expect(rows[0]).toMatchObject({ key: 'waist', latest: 88, first: 92 });
    expect(rows[1]).toMatchObject({ key: 'bodyFat', latest: 19.4, first: 22 });
  });

  it('lists completed phases with dates and kg change (M8)', () => {
    const series = Array.from({ length: 40 }, (_, i) => ({
      date: addDaysKey('2026-11-01', i),
      trend: 86 - i * 0.08,
      weightKg: null,
    }));
    const plan: Plan = {
      name: 'Plan',
      active: true,
      phases: [
        phase({ position: 0, mode: 'cut', startDate: '2026-11-02', endWeeks: 4 }),
        phase({ position: 1, mode: 'maintain', startDate: '2026-11-30' }),
      ],
    };
    const timeline = resolvePlanTimeline(plan, series, '2026-12-10');
    expect(timeline.current?.phase.mode).toBe('maintain');
    const rows = phaseHistoryRows(timeline, series, [log('2026-11-10', 2000)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Lose weight', dates: '2 – 29 Nov' });
    expect(rows[0].kgChange).toBeCloseTo(-2.24, 6);
  });
});
