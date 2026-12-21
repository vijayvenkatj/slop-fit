import { dayTypeForDate, hasBalancedTrainingDays, trainingSummary, weekTargets, type DayMacros } from '../training';
import { cyclingInEffect, normalizePhaseParams, resolveTargetsForDate } from '../targets';
import type { Phase, Profile } from '../types';

const LOSE_4_DAYS = 1 + 2 + 8 + 16; // Mon, Tue, Thu, Fri
const LOSE_3_DAYS = 1 + 4 + 16; // Mon, Wed, Fri
const WEEK = '2026-12-21'; // Monday
const loseBase: DayMacros = { kcal: 2090, protein: 165, carbs: 209, fat: 66 };

describe('weekTargets (v3 B1-B7)', () => {
  it('Lose 0.5 kg/wk, 4 training days: 2,300 / 1,810, week 14,630 and macros', () => {
    const res = weekTargets(WEEK, loseBase, { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 });
    expect(res.trainingKcal).toBe(2300);
    expect(res.restKcal).toBe(1810);
    expect(res.weekTotal).toBe(14630);
    expect(res.weekBaseTotal).toBe(14630);
    expect(res.nTrain).toBe(4);
    expect(res.nRest).toBe(3);
    expect(res.days.map((d) => d.kcal)).toEqual([2300, 2300, 1810, 2300, 2300, 1810, 1810]);
    expect(res.training).toEqual({ kcal: 2300, protein: 165, carbs: 262, fat: 66 });
    expect(res.rest).toEqual({ kcal: 1810, protein: 165, carbs: 139, fat: 66 });
  });

  it('Lose 0.5 kg/wk, 3 training days: rest 1,930, week 14,620', () => {
    const res = weekTargets(WEEK, loseBase, { trainingWeekdays: LOSE_3_DAYS, trainingShiftPct: 10 });
    expect(res.trainingKcal).toBe(2300);
    expect(res.restKcal).toBe(1930);
    expect(res.weekTotal).toBe(14620);
    expect(res.days.map((d) => d.kcal)).toEqual([2300, 1930, 2300, 1930, 2300, 1930, 1930]);
  });

  it('Maintain 2,640 with 4 days: 2,900 / 2,290, week 18,470', () => {
    const res = weekTargets(
      WEEK,
      { kcal: 2640, protein: 165, carbs: 347, fat: 66 },
      { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 },
    );
    expect(res.trainingKcal).toBe(2900);
    expect(res.restKcal).toBe(2290);
    expect(res.weekTotal).toBe(18470);
  });

  it('last week 2,050 with 4 days: 2,260 / 1,770', () => {
    const res = weekTargets(
      WEEK,
      { kcal: 2050, protein: 166, carbs: 198, fat: 66 },
      { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 },
    );
    expect(res.trainingKcal).toBe(2260);
    expect(res.restKcal).toBe(1770);
  });

  it('Tue 22 Dec swapped to rest rebalances Wed-Sun and keeps week 14,630', () => {
    const res = weekTargets(
      WEEK,
      loseBase,
      { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 },
      [{ date: '2026-12-22', type: 'rest' }],
    );
    expect(res.days.map((d) => d.kcal)).toEqual([2300, 1810, 1910, 2400, 2400, 1910, 1900]);
    expect(res.weekTotal).toBe(14630);
    expect(res.days[1].swapped).toBe(true);
    expect(res.days[1].dayType).toBe('rest');
    expect(res.days[1].rebalanceKcal).toBe(0);
    expect(res.days.map((d) => d.rebalanceKcal)).toEqual([0, 0, 100, 100, 100, 100, 90]);
    expect(res.days[2].carbs).toBe(164);
    expect(res.days[3].carbs).toBe(287);
  });

  it('keeps refeed days outside the balance, including on a training weekday', () => {
    const refeedWed: DayMacros = { kcal: 2640, protein: 165, carbs: 375, fat: 66 };
    const withWed = weekTargets(
      WEEK,
      loseBase,
      { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 },
      [],
      { '2026-12-23': refeedWed },
    );
    expect(withWed.nTrain).toBe(4);
    expect(withWed.nRest).toBe(3);
    expect(withWed.restKcal).toBe(1810);
    expect(withWed.days[2].refeed).toBe(true);
    expect(withWed.days[2].kcal).toBe(2640);
    expect(withWed.weekTotal).toBe(4 * 2300 + 2 * 1810 + 2640);

    const withTue = weekTargets(
      WEEK,
      loseBase,
      { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 },
      [],
      { '2026-12-22': refeedWed },
    );
    expect(withTue.nTrain).toBe(4);
    expect(withTue.nRest).toBe(3);
    expect(withTue.restKcal).toBe(1810);
    expect(withTue.days[1].refeed).toBe(true);
    expect(withTue.days[1].kcal).toBe(2640);
    expect(withTue.weekTotal).toBe(3 * 2300 + 3 * 1810 + 2640);
  });

  it('0 and 7 training days leave every day at the base; only 1-6 days balance', () => {
    const none = weekTargets(WEEK, loseBase, { trainingWeekdays: 0, trainingShiftPct: 10 });
    const all = weekTargets(WEEK, loseBase, { trainingWeekdays: 0b1111111, trainingShiftPct: 10 });
    expect(none.days.map((d) => d.kcal)).toEqual(Array(7).fill(2090));
    expect(all.days.map((d) => d.kcal)).toEqual(Array(7).fill(2090));
    expect(none.weekTotal).toBe(14630);
    expect(all.weekTotal).toBe(14630);
    expect(hasBalancedTrainingDays(0)).toBe(false);
    expect(hasBalancedTrainingDays(0b1111111)).toBe(false);
    expect(hasBalancedTrainingDays(LOSE_4_DAYS)).toBe(true);
    expect(dayTypeForDate(LOSE_4_DAYS, '2026-12-23')).toBe('rest');
    expect(trainingSummary(LOSE_4_DAYS, 10, null)).toBe('Mon, Tue, Thu, Fri · +10%');
    expect(trainingSummary(0, 10, null)).toBe('Off');
  });

  it('a swap on the last day only changes that day', () => {
    const res = weekTargets(
      WEEK,
      loseBase,
      { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 },
      [{ date: '2026-12-27', type: 'training' }],
    );
    expect(res.days[6].swapped).toBe(true);
    expect(res.days[6].kcal).toBe(2300);
    expect(res.days.map((d) => d.rebalanceKcal)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(res.weekTotal).toBe(14630 + 490);
  });

  it('rest-day carbs stop at 0 then fat moves, then the target becomes the protein kcal', () => {
    const lowCarbBase: DayMacros = { kcal: 900, protein: 165, carbs: 15, fat: 20 };
    const res = weekTargets(WEEK, lowCarbBase, { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 });
    const wed = res.days[2];
    expect(wed.kcal).toBe(780);
    expect(wed.carbs).toBe(0);
    expect(wed.fat).toBe(13);
    expect(wed.protein).toBe(165);

    const veryLowBase: DayMacros = { kcal: 700, protein: 165, carbs: 1, fat: 4 };
    const extreme = weekTargets(WEEK, veryLowBase, { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10 });
    const extremeWed = extreme.days[2];
    expect(extremeWed.kcal).toBe(660);
    expect(extremeWed.carbs).toBe(0);
    expect(extremeWed.fat).toBe(0);
    expect(extremeWed.protein).toBe(165);
  });

  it('a carb override stays fixed and the shift moves fat instead', () => {
    const res = weekTargets(
      WEEK,
      loseBase,
      { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 10, overrides: { carbs: 200 } },
    );
    expect(res.days[0].kcal).toBe(2300);
    expect(res.days[0].carbs).toBe(200);
    expect(res.days[0].protein).toBe(165);
    expect(res.days[0].fat).toBe(93);
    expect(res.days[2].kcal).toBe(1810);
    expect(res.days[2].carbs).toBe(200);
    expect(res.days[2].fat).toBe(39);
  });

  it('accepts any percent or a fixed kcal shift with no caps', () => {
    const pct40 = weekTargets(WEEK, loseBase, { trainingWeekdays: LOSE_4_DAYS, trainingShiftPct: 40 });
    expect(pct40.shiftKcal).toBe(840);
    expect(pct40.trainingKcal).toBe(2930);
    expect(pct40.restKcal).toBe(970);
    const fixed = weekTargets(WEEK, loseBase, {
      trainingWeekdays: LOSE_4_DAYS,
      trainingShiftPct: 10,
      trainingShiftKcal: 300,
    });
    expect(fixed.trainingKcal).toBe(2390);
    expect(fixed.restKcal).toBe(1690);
    expect(fixed.weekTotal).toBe(7 * 2090);
  });
});

describe('v3 integration (B5, B6)', () => {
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
    bodyFatPct: null,
    trainingWeekdays: LOSE_4_DAYS,
    trainingShiftPct: 10,
    trainingShiftKcal: null,
  };
  const cutPhase: Phase = {
    position: 0,
    mode: 'cut',
    startDate: '2026-12-21',
    endWeeks: null,
    endWeightKg: null,
    endDate: null,
    params: { rateType: 'kg', rate: 0.5, stepMode: 'live', plannedSteps: 10000 },
  };
  const v1Targets = { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} };
  const steps = {
    hasStepData: true,
    averageSteps: 10000,
    todaySteps: 10500,
    yesterdaySteps: 10000,
  };

  it('applies steps on top of the cycling day target', () => {
    const tue = resolveTargetsForDate({
      phase: cutPhase,
      date: '2026-12-22',
      profile,
      v1Targets,
      e: 2640,
      trendKg: 80,
      bodyFatPct: null,
      steps,
    });
    expect(tue.cyclingActive).toBe(true);
    expect(tue.dayType).toBe('training');
    expect(tue.trainingKcal).toBe(2300);
    expect(tue.restKcal).toBe(1810);
    expect(tue.targets.kcal).toBe(2320); // 2,300 + 20 kcal from 500 steps over plan
    expect(tue.stepKcal).toBe(20);

    const wed = resolveTargetsForDate({
      phase: cutPhase,
      date: '2026-12-23',
      profile,
      v1Targets,
      e: 2640,
      trendKg: 80,
      bodyFatPct: null,
      steps: { ...steps, todaySteps: 10000 },
    });
    expect(wed.dayType).toBe('rest');
    expect(wed.targets.kcal).toBe(1810);

    const psmfPhase: Phase = {
      position: 0,
      mode: 'psmf',
      startDate: '2026-12-21',
      endWeeks: null,
      endWeightKg: null,
      endDate: null,
      params: { cycling: true, bodyFatPct: 19.4 },
    };
    const psmfDay = resolveTargetsForDate({
      phase: psmfPhase,
      date: '2026-12-22',
      profile,
      v1Targets,
      e: 2640,
      trendKg: 82.6,
      bodyFatPct: 19.4,
      steps,
    });
    expect(psmfDay.cyclingActive).toBe(false);
    expect(psmfDay.targets.carbs).toBe(30);
    expect(psmfDay.targets.fat).toBe(20);
    expect(psmfDay.targets.kcal).toBe(990);
  });

  it('defaults cycling on except PSMF and Manual, and applies a switch from tomorrow', () => {
    expect(normalizePhaseParams('cut', {}).cycling).toBe(true);
    expect(normalizePhaseParams('maintain', {}).cycling).toBe(true);
    expect(normalizePhaseParams('gain', {}).cycling).toBe(true);
    expect(normalizePhaseParams('diet_break', {}).cycling).toBe(true);
    expect(normalizePhaseParams('psmf', {}).cycling).toBe(false);
    expect(normalizePhaseParams('manual', {}).cycling).toBe(false);
    expect(normalizePhaseParams('psmf', { cycling: true }).cycling).toBe(true);
    const switchedOff = normalizePhaseParams('cut', { cycling: false, cyclingFrom: '2026-12-23', cyclingPrev: true });
    expect(cyclingInEffect(switchedOff, '2026-12-22')).toBe(true);
    expect(cyclingInEffect(switchedOff, '2026-12-23')).toBe(false);
    const offToday = resolveTargetsForDate({
      phase: { ...cutPhase, params: { ...cutPhase.params, cycling: false, cyclingFrom: '2026-12-23', cyclingPrev: true } },
      date: '2026-12-22',
      profile,
      v1Targets,
      e: 2640,
      trendKg: 80,
      bodyFatPct: null,
      steps: { ...steps, todaySteps: 10000 },
    });
    expect(offToday.cyclingActive).toBe(true);
    const offTomorrow = resolveTargetsForDate({
      phase: { ...cutPhase, params: { ...cutPhase.params, cycling: false, cyclingFrom: '2026-12-23', cyclingPrev: true } },
      date: '2026-12-23',
      profile,
      v1Targets,
      e: 2640,
      trendKg: 80,
      bodyFatPct: null,
      steps: { ...steps, todaySteps: 10000 },
    });
    expect(offTomorrow.cyclingActive).toBe(false);
  });
});
