import { DatabaseSync } from 'node:sqlite';
import { MIGRATION_1, MIGRATION_3, MIGRATION_4, MIGRATION_5 } from '../../db/migrations';
import { buildBackup, parseBackup, serializeBackup, type BackupInput } from '../backup';
import { buildAllLifts } from '../strength/allLifts';
import {
  buildLiftChart,
  buildLiftDetail,
  formatLiftScoreParts,
  liftChangeLine,
  liftChartPill,
} from '../strength/lift';
import { evaluateLift } from '../strength/metrics';
import { restoreLiftPrefsInTransaction } from '../strength/prefs';
import { CLEAR_STRENGTH_TABLES_SQL } from '../strength/store';
import {
  formatBestSet,
  formatLiftChange,
  formatScoreValue,
  formatSignedDisplayKg,
  buildStrengthOverview,
} from '../strength/view';
import { buildStrengthWeightView } from '../strength/weightView';
import type {
  LiftKind,
  LiftPreferences,
  LiftSession,
  WorkoutSet,
} from '../strength/types';
import type { WeightDisplayUnit } from '../weight';

const BENCH = 'Bench Press (Barbell)';
const SQUAT = 'Squat (Barbell)';
const ROW = 'Bent Over Row (Barbell)';
const PULL_UP = 'Pull Up (Weighted)';

function session(
  exercise: string,
  date: string,
  score: number,
  overrides: Partial<LiftSession> = {},
): LiftSession {
  return {
    exercise,
    workout: `${date}T08:00`,
    date,
    kind: 'weight',
    score,
    weightKg: 70,
    reps: 9,
    seconds: null,
    sets: 1,
    hardSets: 0,
    bodyKg: null,
    ...overrides,
  };
}

function setFor(sessionRow: LiftSession, overrides: Partial<WorkoutSet> = {}): WorkoutSet {
  return {
    workout: sessionRow.workout,
    workoutTitle: 'Workout',
    ended: null,
    date: sessionRow.date,
    exercise: sessionRow.exercise,
    setIndex: 0,
    setType: 'normal',
    weightKg: sessionRow.weightKg,
    reps: sessionRow.reps,
    seconds: sessionRow.seconds,
    distanceKm: null,
    rpe: null,
    note: 'private workout note',
    ...overrides,
  };
}

const PREFS: LiftPreferences[] = [
  { exercise: BENCH, pinOrder: 0, muscle: null },
  { exercise: SQUAT, pinOrder: 1, muscle: null },
  { exercise: ROW, pinOrder: 2, muscle: null },
  { exercise: PULL_UP, pinOrder: 3, muscle: null },
];

function sharedCaseSessions(): LiftSession[] {
  return [
    session(BENCH, '2025-05-14', 21),
    session(BENCH, '2025-12-23', 100),
    session(BENCH, '2026-08-01', 105),
    session(BENCH, '2026-10-01', 110),
    session(BENCH, '2026-12-01', 113),
    session(SQUAT, '2025-06-01', 63.3),
    session(SQUAT, '2025-12-23', 100),
    session(SQUAT, '2026-08-01', 115),
    session(SQUAT, '2026-10-01', 120),
    session(ROW, '2025-05-20', 50.4),
    session(ROW, '2025-12-23', 100),
    session(ROW, '2026-08-01', 118),
    session(ROW, '2026-10-01', 125),
    session(ROW, '2026-12-01', 134.875),
    session(PULL_UP, '2025-03-01', 28.4, { kind: 'added' }),
    session(PULL_UP, '2025-12-23', 30, { kind: 'added' }),
    session(PULL_UP, '2026-10-01', 35, { kind: 'added' }),
    session(PULL_UP, '2026-12-01', 40.5, { kind: 'added' }),
  ];
}

const SAMPLE_WEIGHTS = [
  { date: '2026-10-26', kg: 86 },
  { date: '2026-12-21', kg: 82.6 },
];

describe('X14 pounds on every Strength surface', () => {
  it('formats scores, sets, differences and positive added weights in lb', () => {
    expect(formatScoreValue('weight', 91)).toBe('91 kg');
    expect(formatScoreValue('weight', 91, 'lb')).toBe('200.5 lb');
    expect(formatScoreValue('added', 40.5, 'lb')).toBe('+89.5 lb');
    expect(formatScoreValue('reps', 12, 'lb')).toBe('12 reps');
    expect(formatScoreValue('time', 60, 'lb')).toBe('60 s');

    expect(formatBestSet('weight', 70, 9, null)).toBe('70 kg × 9');
    expect(formatBestSet('weight', 70, 9, null, 'lb')).toBe('154.3 lb × 9');
    expect(formatBestSet('added', 20, 6, null)).toBe('+20 kg × 6');
    expect(formatBestSet('added', 20, 6, null, 'lb')).toBe('+44.1 lb × 6');
    expect(formatBestSet('added', null, 8, null, 'lb')).toBe('+0 lb × 8');

    expect(formatSignedDisplayKg(9)).toBe('+9 kg');
    expect(formatSignedDisplayKg(9, 'lb')).toBe('+20 lb');
    expect(formatSignedDisplayKg(-9, 'lb')).toBe('−20 lb');

    expect(formatLiftScoreParts('weight', 91)).toEqual({ value: '91', unit: 'kg' });
    expect(formatLiftScoreParts('weight', 91, 'lb')).toEqual({
      value: '200.5',
      unit: 'lb',
    });
    expect(formatLiftScoreParts('added', 40.5, 'lb')).toEqual({
      value: '+89.5',
      unit: 'lb',
    });

    const addedLift = {
      exercise: PULL_UP,
      kind: 'added' as const,
      muscle: 'Back',
      sessions: 2,
      firstDate: '2025-11-25',
      lastDate: '2026-12-16',
      status: 'up' as const,
      change: 0.285,
      now: session(PULL_UP, '2026-12-16', 40.5, {
        kind: 'added',
        weightKg: 20,
        reps: 6,
      }),
      yearAgo: session(PULL_UP, '2025-11-25', 31.5, {
        kind: 'added',
        weightKg: 7.5,
        reps: 8,
      }),
      ever: null,
      first90: null,
      atBestEver: true,
    };
    expect(formatLiftChange(addedLift)).toBe('+9 kg');
    expect(formatLiftChange(addedLift, 'lb')).toBe('+20 lb');
    expect(
      liftChangeLine(addedLift, 'year', 'lb'),
    ).toBe('Up 20 lb on a year ago');
    expect(liftChangeLine(addedLift, 'year')).toBe('Up 9 kg on a year ago');
  });

  it('converts lift detail, heaviest tiles, workouts, chart axes, pills and spoken labels', () => {
    const sessions: LiftSession[] = [
      session(BENCH, '2025-12-23', 80, { weightKg: 62, reps: 8 }),
      session(BENCH, '2026-11-20', 80, { weightKg: 80, reps: 1 }),
      session(BENCH, '2026-11-24', 88.67, { weightKg: 70, reps: 8 }),
      session(BENCH, '2026-11-30', 91, { weightKg: 70, reps: 9 }),
    ];
    const sets = [
      setFor(sessions[0]),
      setFor(sessions[0], { setIndex: 1 }),
      setFor(sessions[1], { setIndex: 0 }),
      setFor(sessions[1], { setIndex: 1, setType: 'warmup', weightKg: 100, reps: 1 }),
      setFor(sessions[2], { setIndex: 0 }),
      setFor(sessions[2], { setIndex: 1, reps: 5, setType: 'failure', rpe: 10 }),
      setFor(sessions[3], { setIndex: 0 }),
    ];

    const kg = buildLiftDetail({
      exercise: BENCH,
      sessions,
      sets,
      anchor: '2026-12-23',
    });
    const lb = buildLiftDetail({
      exercise: BENCH,
      sessions,
      sets,
      anchor: '2026-12-23',
      unit: 'lb',
    });

    expect([kg.scoreValue, kg.scoreUnit]).toEqual(['91', 'kg']);
    expect([lb.scoreValue, lb.scoreUnit]).toEqual(['200.5', 'lb']);
    expect(kg.changeLine).toBe('Up 11 kg on a year ago (+14%)');
    expect(lb.changeLine).toBe('Up 24.5 lb on a year ago (+14%)');
    expect(kg.bestSetLine).toBe('70 kg × 9 on 30 Nov, your best ever');
    expect(lb.bestSetLine).toBe('154.3 lb × 9 on 30 Nov, your best ever');
    expect(lb.heaviestTiles.map((tile) => [tile.weightText, tile.aria])).toEqual([
      ['176.4', '1 rep: 176.4 lb on 20 Nov 2026'],
      ['154.3', '3 reps: 154.3 lb on 24 Nov 2026'],
      ['154.3', '5 reps: 154.3 lb on 24 Nov 2026'],
      ['154.3', '8 reps: 154.3 lb on 24 Nov 2026'],
    ]);
    expect(lb.workouts.map((row) => row.setsText)).toEqual([
      '154.3 lb × 9',
      '154.3 lb × 8\n154.3 lb × 5',
      '176.4 lb × 1',
      '136.7 lb × 8\n136.7 lb × 8',
    ]);
    expect(lb.workouts.every((row) => !row.setsText.includes('kg'))).toBe(true);
    expect(lb.workouts[0].aria).toContain('154.3 lb × 9');
    expect(lb.workouts[0].aria).not.toContain('kg');
    expect(kg.workouts[0].setsText).toBe('70 kg × 9');

    const chartInput = {
      sessions,
      kind: 'weight' as const,
      anchor: '2026-12-23',
      range: '1Y' as const,
      name: 'Bench Press',
      changeLine: lb.changeLine,
      unit: 'lb' as const,
    };
    const lbChart = buildLiftChart(chartInput)!;
    const lbGrid = lbChart.grid.map((grid) => grid.label);
    expect(lbGrid).toEqual(['198.4', '187.4', '176.4']);
    expect(lbGrid.every((label) => !label.includes('kg'))).toBe(true);
    const kgChart = buildLiftChart({
      ...chartInput,
      changeLine: kg.changeLine,
      unit: 'kg',
    })!;
    expect(kgChart.grid.map((grid) => grid.label)).toEqual(['90', '85', '80']);
    expect(lbChart.aria).toContain('Up 24.5 lb on a year ago (+14%)');

    const point = lbChart.dots.find((dot) => dot.date === '2026-11-30')!;
    expect(liftChartPill('weight', point)).toMatchObject({
      setText: '70 kg × 9',
      scoreText: '91 kg',
      text: '30 Nov · 70 kg × 9 · 91 kg',
    });
    expect(liftChartPill('weight', point, 'lb')).toMatchObject({
      setText: '154.3 lb × 9',
      scoreText: '200.5 lb',
      text: '30 Nov · 154.3 lb × 9 · 200.5 lb',
    });
  });

  it('keeps reps and time chart axes in kg numeric form while weight and added axes convert', () => {
    const repsSessions: LiftSession[] = [
      session('Push Up', '2025-12-23', 10, {
        kind: 'reps',
        weightKg: null,
        reps: 10,
        seconds: null,
      }),
      session('Push Up', '2026-11-30', 15, {
        kind: 'reps',
        weightKg: null,
        reps: 15,
        seconds: null,
      }),
    ];
    const timeSessions: LiftSession[] = [
      session('Plank', '2025-12-23', 45, {
        kind: 'time',
        weightKg: null,
        reps: null,
        seconds: 45,
      }),
      session('Plank', '2026-11-30', 60, {
        kind: 'time',
        weightKg: null,
        reps: null,
        seconds: 60,
      }),
    ];
    const build = (
      sessions: LiftSession[],
      kind: LiftKind,
      name: string,
      unit: WeightDisplayUnit,
    ) =>
      buildLiftChart({
        sessions,
        kind,
        anchor: '2026-12-23',
        range: '1Y',
        name,
        changeLine: 'Up on a year ago',
        unit,
      })!;

    const repsKg = build(repsSessions, 'reps', 'Push Up', 'kg');
    const repsLb = build(repsSessions, 'reps', 'Push Up', 'lb');
    expect(repsKg.grid.map((grid) => grid.label)).toEqual(['14', '12', '10']);
    expect(repsKg.grid.every((grid) => grid.label.length > 0)).toBe(true);
    expect(repsLb.grid.map((grid) => grid.label)).toEqual(
      repsKg.grid.map((grid) => grid.label),
    );

    const timeKg = build(timeSessions, 'time', 'Plank', 'kg');
    const timeLb = build(timeSessions, 'time', 'Plank', 'lb');
    expect(timeKg.grid.map((grid) => grid.label)).toEqual(['60', '55', '50', '45']);
    expect(timeKg.grid.every((grid) => grid.label.length > 0)).toBe(true);
    expect(timeLb.grid.map((grid) => grid.label)).toEqual(
      timeKg.grid.map((grid) => grid.label),
    );

    const weightSessions: LiftSession[] = [
      session(BENCH, '2025-12-23', 80, { weightKg: 62, reps: 8 }),
      session(BENCH, '2026-11-30', 91, { weightKg: 70, reps: 9 }),
    ];
    const weightKg = build(weightSessions, 'weight', 'Bench Press', 'kg');
    const weightLb = build(weightSessions, 'weight', 'Bench Press', 'lb');
    expect(weightKg.grid.map((grid) => grid.label)).toEqual(['90', '85', '80']);
    expect(weightLb.grid.map((grid) => grid.label)).toEqual(['198.4', '187.4', '176.4']);

    const addedSessions: LiftSession[] = [
      session(PULL_UP, '2025-12-23', 31.5, {
        kind: 'added',
        weightKg: 7.5,
        reps: 8,
        bodyKg: 82.6,
      }),
      session(PULL_UP, '2026-12-16', 40.5, {
        kind: 'added',
        weightKg: 20,
        reps: 6,
        bodyKg: 82.6,
      }),
    ];
    const addedKg = build(addedSessions, 'added', 'Pull Up', 'kg');
    const addedLb = build(addedSessions, 'added', 'Pull Up', 'lb');
    expect(addedKg.grid.map((grid) => grid.label)).toEqual(['+40', '+35', '+30']);
    expect(addedLb.grid.map((grid) => grid.label)).toEqual(['+88.2', '+77.2', '+66.1']);
  });

  it('converts added lift notes, sets and spoken explanations in lb', () => {
    const sessions: LiftSession[] = [
      session(PULL_UP, '2025-11-25', 31.5, {
        kind: 'added',
        weightKg: 7.5,
        reps: 8,
        bodyKg: 82.6,
      }),
      session(PULL_UP, '2026-12-16', 40.5, {
        kind: 'added',
        weightKg: 20,
        reps: 6,
        bodyKg: 82.6,
      }),
    ];
    const sets = [
      setFor(sessions[0], { weightKg: 32.5, reps: 1, date: '2026-07-17', workout: '2026-07-17T08:00' }),
      setFor(sessions[1], { weightKg: 20, reps: 6, setType: 'failure', rpe: 10 }),
      setFor(sessions[1], { weightKg: null, reps: 4, date: '2026-12-04', workout: '2026-12-04T08:00' }),
    ];
    const lb = buildLiftDetail({
      exercise: PULL_UP,
      sessions,
      sets,
      anchor: '2026-12-23',
      unit: 'lb',
    });
    expect([lb.scoreValue, lb.scoreUnit]).toEqual(['+89.5', 'lb']);
    expect(lb.changeLine).toBe('Up 20 lb on a year ago');
    expect(lb.bestSetLine).toBe('+44.1 lb × 6 on 16 Dec, your best ever');
    expect(lb.addedNote).toBe(
      'Counts your body weight (182.1 lb) as part of the lift. Your heaviest single so far is +71.7 lb.',
    );
    expect(lb.heaviestTiles.map((tile) => tile.weightText)).toEqual([
      '+71.7',
      '+44.1',
      '+44.1',
      '+44.1',
      '+44.1',
    ]);
    expect(lb.workouts.find((row) => row.date === '2026-12-04')?.setsText).toBe(
      '+0 lb × 4',
    );
    expect(lb.workouts.find((row) => row.date === '2026-12-16')?.setsText).toBe(
      '+44.1 lb × 6',
    );
  });

  it('keeps the Strength overview and All lifts models in lb with converted spoken labels', () => {
    const sessions: LiftSession[] = [
      session(BENCH, '2025-01-01', 70, { weightKg: 60, reps: 5 }),
      session(BENCH, '2025-12-23', 80, { weightKg: 62, reps: 8 }),
      session(BENCH, '2026-07-01', 82, { weightKg: 64, reps: 6 }),
      session(BENCH, '2026-08-01', 84, { weightKg: 65, reps: 6 }),
      session(BENCH, '2026-09-01', 86, { weightKg: 66, reps: 6 }),
      session(BENCH, '2026-11-30', 91, { weightKg: 70, reps: 9 }),
      session(SQUAT, '2025-01-02', 80, { weightKg: 80, reps: 5 }),
      session(SQUAT, '2025-12-23', 100, { weightKg: 100, reps: 8 }),
      session(SQUAT, '2026-07-02', 102, { weightKg: 85, reps: 6 }),
      session(SQUAT, '2026-08-02', 104, { weightKg: 88, reps: 6 }),
      session(SQUAT, '2026-09-02', 106, { weightKg: 90, reps: 6 }),
      session(SQUAT, '2026-12-01', 120, { weightKg: 100, reps: 12 }),
      session(ROW, '2025-01-03', 60, { weightKg: 60, reps: 5 }),
      session(ROW, '2025-12-23', 72, { weightKg: 62, reps: 5 }),
      session(ROW, '2026-07-03', 74, { weightKg: 64, reps: 7 }),
      session(ROW, '2026-08-03', 76, { weightKg: 65, reps: 8 }),
      session(ROW, '2026-09-03', 78, { weightKg: 66, reps: 9 }),
      session(ROW, '2026-12-16', 95.5, { weightKg: 70, reps: 11 }),
      session(PULL_UP, '2025-11-25', 31.5, {
        kind: 'added',
        weightKg: 7.5,
        reps: 8,
        bodyKg: 82.6,
      }),
      session(PULL_UP, '2026-12-16', 40.5, {
        kind: 'added',
        weightKg: 20,
        reps: 6,
        bodyKg: 82.6,
      }),
    ];

    const kgO = buildStrengthOverview(
      { workoutCount: 8, anchor: '2026-12-23', sessions, prefs: PREFS },
      { today: '2026-12-24' },
    )!;
    const lbO = buildStrengthOverview(
      { workoutCount: 8, anchor: '2026-12-23', sessions, prefs: PREFS },
      { today: '2026-12-24', unit: 'lb' },
    )!;
    expect(kgO.mainRows[0].scoreText).toBe('91 kg');
    expect(lbO.mainRows.map((row) => [row.bestSet, row.scoreText, row.changeText])).toEqual([
      ['154.3 lb × 9', '200.5 lb', '+14%'],
      ['220.5 lb × 12', '264.5 lb', '+20%'],
      ['154.3 lb × 11', '210.5 lb', '+33%'],
      ['+44.1 lb × 6', '+89.5 lb', '+20 lb'],
    ]);
    expect(lbO.mainRows.every((row) => !row.aria.includes('kg'))).toBe(true);
    expect(lbO.mainRows[0].aria).toContain('200.5 lb');
    expect(lbO.mainRows[3].aria).toContain('+20 lb');
    expect(lbO.newBestRows.map((row) => row.value)).toEqual([
      '154.3 lb × 11',
      '220.5 lb × 12',
      '154.3 lb × 9',
    ]);
    expect(lbO.newBestRows.every((row) => !row.aria.includes('kg'))).toBe(true);

    const kgAll = buildAllLifts({
      sessions,
      prefs: PREFS,
      anchor: '2026-12-23',
    });
    const lbAll = buildAllLifts({
      sessions,
      prefs: PREFS,
      anchor: '2026-12-23',
      unit: 'lb',
    });
    expect(kgAll.rows.find((row) => row.exercise === BENCH)).toMatchObject({
      scoreText: '91 kg',
      changeText: '+14%',
    });
    const bench = lbAll.rows.find((row) => row.exercise === BENCH)!;
    expect(bench).toMatchObject({ scoreText: '200.5 lb', changeText: '+14%' });
    expect(bench.aria).toContain('200.5 lb');
    expect(bench.aria).not.toContain('kg');
    const pull = lbAll.rows.find((row) => row.exercise === PULL_UP)!;
    expect(pull).toMatchObject({ scoreText: '+89.5 lb', changeText: '+20 lb' });

    // Stored kg sessions are untouched by rendering in lb.
    expect(sessions.find((row) => row.exercise === BENCH && row.date === '2026-11-30')?.weightKg).toBe(70);
    expect(sessions.find((row) => row.exercise === PULL_UP && row.date === '2026-12-16')?.score).toBe(40.5);
  });

  it('converts Strength and weight sentence, body trend chart, then and now and chart speech', () => {
    const input = {
      sessions: sharedCaseSessions(),
      prefs: PREFS,
      anchor: '2026-12-23',
      weights: SAMPLE_WEIGHTS,
    };
    const kg = buildStrengthWeightView(input, { range: '1Y' });
    const lb = buildStrengthWeightView(input, { range: '1Y', unit: 'lb' });

    expect(kg.sentence).toEqual({
      title: 'Lighter, just as strong',
      body: 'Since 26 Oct you lost 3.4 kg and your main lifts stayed level.',
      breakdown: 'Bench up 3%, row up 8%, squat level.',
      aria:
        'Lighter, just as strong. Since 26 Oct you lost 3.4 kg and your main lifts stayed level. Bench up 3%, row up 8%, squat level.',
    });
    expect(lb.sentence).toEqual({
      title: 'Lighter, just as strong',
      body: 'Since 26 Oct you lost 7.5 lb and your main lifts stayed level.',
      breakdown: 'Bench up 3%, row up 8%, squat level.',
      aria:
        'Lighter, just as strong. Since 26 Oct you lost 7.5 lb and your main lifts stayed level. Bench up 3%, row up 8%, squat level.',
    });

    expect(kg.chart!.weight!.subtitle).toBe('82.6 kg now');
    expect(lb.chart!.weight!.subtitle).toBe('182.1 lb now');
    expect(lb.weightNowText).toBe('182.1 lb');
    expect(kg.chart!.weight!.grid.map((grid) => grid.label)).toEqual(['86 kg', '82 kg']);
    expect(lb.chart!.weight!.grid.map((grid) => grid.label)).toEqual([
      '189.6 lb',
      '180.8 lb',
    ]);
    expect(lb.chart!.aria).toBe(
      'Strength up 20% over the last year. Body weight from 189.6 lb on 26 October to 182.1 lb on 21 December.',
    );
    expect(lb.chart!.aria).not.toContain('kg');

    expect(kg.thenNow.map((row) => [row.fromText, row.toText])).toEqual([
      ['21', '113 kg'],
      ['63.5', '120 kg'],
      ['50.5', '135 kg'],
      ['+28.5', '+40.5 kg'],
    ]);
    expect(lb.thenNow.map((row) => [row.fromText, row.toText])).toEqual([
      ['46.5', '249 lb'],
      ['139.5', '264.5 lb'],
      ['111', '297.5 lb'],
      ['+62.5', '+89.5 lb'],
    ]);
    expect(lb.thenNow.map((row) => row.aria)).toEqual([
      'Bench Press from 46.5 to 249 lb',
      'Squat from 139.5 to 264.5 lb',
      'Bent Over Row from 111 to 297.5 lb',
      'Pull Up from +62.5 to +89.5 lb',
    ]);
    expect(lb.thenNow.every((row) => !row.aria.includes('kg'))).toBe(true);

    // The view only converts during formatting; input weights and kg output stay kg.
    expect(input.weights[0].kg).toBe(86);
    expect(kg.weightNowText).toBe('82.6 kg');
  });
});

describe('X14 backup and restore: lift_prefs only (synthetic)', () => {
  const prefsWithDeliberateUnpin: LiftPreferences[] = [
    { exercise: BENCH, pinOrder: null, muscle: null },
    { exercise: SQUAT, pinOrder: 1, muscle: 'Quads' },
    { exercise: 'Custom Cable Row', pinOrder: 0, muscle: 'Back' },
    { exercise: 'Mystery Lift', pinOrder: null, muscle: 'Biceps' },
  ];

  const baseInput: BackupInput = {
    foods: [],
    recipes: [],
    recipeItems: [],
    foodLog: [],
    weights: [{ date: '2026-12-21', kg: 82.6 }],
    measurements: [],
    targets: null,
    settings: [{ key: 'weightUnit', value: 'kg' }],
    liftPrefs: prefsWithDeliberateUnpin,
  };

  it('serializes lift_prefs round-trip including pin order, deliberate unpins and overrides', () => {
    const json = serializeBackup(baseInput, new Date('2026-12-24T10:00:00.000Z'));
    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.liftPrefs).toEqual(prefsWithDeliberateUnpin);
      expect(parsed.data.weights).toEqual(baseInput.weights);
    }
  });

  it('never includes workout sets, sessions, raw rows, notes or derived data', () => {
    const contaminated = {
      ...baseInput,
      workoutSets: [{ note: 'secret workout note', weightKg: 70 }],
      liftSessions: [{ exercise: BENCH, score: 91 }],
      sets: [1, 2, 3],
      workout: '2026-12-23T16:17',
      note: 'private note',
      rows: ['raw row'],
    } as unknown as BackupInput;
    const json = serializeBackup(contaminated, new Date('2026-12-24T10:00:00.000Z'));
    for (const forbidden of [
      'workout_sets',
      'lift_sessions',
      'workoutSets',
      'liftSessions',
      'secret workout note',
      'private note',
      '"rows"',
      '"sets"',
    ]) {
      expect(json).not.toContain(forbidden);
    }
    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(Object.keys(parsed.data)).not.toEqual(
        expect.arrayContaining(['workoutSets', 'liftSessions', 'rows']),
      );
      expect(parsed.data.liftPrefs).toEqual(prefsWithDeliberateUnpin);
    }
  });

  it('accepts older backups without lift_prefs safely', () => {
    const legacyInput = { ...baseInput };
    delete (legacyInput as { liftPrefs?: LiftPreferences[] }).liftPrefs;
    const legacyJson = serializeBackup(legacyInput, new Date('2026-12-24T10:00:00.000Z'));
    expect(legacyJson).not.toContain('liftPrefs');
    const parsed = parseBackup(legacyJson);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.liftPrefs).toBeUndefined();
      expect(parsed.data.weights).toEqual(baseInput.weights);
    }
    expect(parseBackup(JSON.stringify({ ...JSON.parse(legacyJson), liftPrefs: 'bad' })).ok).toBe(
      false,
    );
    expect(parseBackup(JSON.stringify(buildBackup(baseInput))).ok).toBe(true);
  });

  function prefDb(): DatabaseSync {
    const raw = new DatabaseSync(':memory:');
    raw.exec(MIGRATION_5);
    raw
      .prepare('INSERT INTO workout_sets (workout, exercise, weight_kg, reps, note) VALUES (?, ?, ?, ?, ?)')
      .run('2026-12-23T16:17', BENCH, 70, 9, 'private note');
    raw
      .prepare('INSERT INTO lift_sessions (exercise, workout, date, kind, score, weight_kg, reps, sets, hard_sets) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(BENCH, '2026-12-23T16:17', '2026-12-23', 'weight', 91, 70, 9, 1, 0);
    raw.exec('DELETE FROM lift_prefs');
    const insert = raw.prepare('INSERT INTO lift_prefs (exercise, pin_order, muscle) VALUES (?, ?, ?)');
    insert.run('Current Lift', 0, 'Chest');
    insert.run('Old Lift', null, 'Back');
    return raw;
  }

  function dump(raw: DatabaseSync, table: string): unknown[] {
    return raw.prepare(`SELECT * FROM ${table} ORDER BY 1`).all();
  }

  it('restores prefs atomically inside the transaction while leaving saved workouts untouched', async () => {
    const raw = prefDb();
    const workoutsBefore = dump(raw, 'workout_sets');
    const sessionsBefore = dump(raw, 'lift_sessions');
    const txn = {
      runAsync: async (source: string, ...params: (string | number | null)[]) => {
        raw.prepare(source).run(...(params as never[]));
      },
    };
    raw.exec('BEGIN EXCLUSIVE');
    await restoreLiftPrefsInTransaction(txn, prefsWithDeliberateUnpin);
    raw.exec('COMMIT');

    expect(
      raw.prepare('SELECT exercise, pin_order, muscle FROM lift_prefs ORDER BY exercise').all(),
    ).toEqual([
      { exercise: 'Custom Cable Row', pin_order: 0, muscle: 'Back' },
      { exercise: 'Bench Press (Barbell)', pin_order: null, muscle: null },
      { exercise: 'Mystery Lift', pin_order: null, muscle: 'Biceps' },
      { exercise: 'Squat (Barbell)', pin_order: 1, muscle: 'Quads' },
    ].sort((a, b) => (a.exercise < b.exercise ? -1 : 1)));
    expect(dump(raw, 'workout_sets')).toEqual(workoutsBefore);
    expect(dump(raw, 'lift_sessions')).toEqual(sessionsBefore);
  });

  it('leaves existing prefs alone for an older backup and rolls back on failure', async () => {
    const raw = prefDb();
    const before = dump(raw, 'lift_prefs');
    const txn = {
      runAsync: async (source: string, ...params: (string | number | null)[]) => {
        raw.prepare(source).run(...(params as never[]));
      },
    };
    await restoreLiftPrefsInTransaction(txn, undefined);
    expect(dump(raw, 'lift_prefs')).toEqual(before);

    raw.exec('BEGIN EXCLUSIVE');
    await restoreLiftPrefsInTransaction(txn, [{ exercise: 'Temp', pinOrder: 0, muscle: null }]);
    raw.exec('ROLLBACK');
    expect(dump(raw, 'lift_prefs')).toEqual(before);

    raw.exec('BEGIN EXCLUSIVE');
    await restoreLiftPrefsInTransaction(txn, []);
    raw.exec('COMMIT');
    expect(dump(raw, 'lift_prefs')).toEqual([]);
    expect(dump(raw, 'workout_sets')).toHaveLength(1);
    expect(dump(raw, 'lift_sessions')).toHaveLength(1);
  });

  it('delete all data clears all three strength tables', () => {
    const raw = new DatabaseSync(':memory:');
    raw.exec(MIGRATION_5);
    raw
      .prepare('INSERT INTO workout_sets (workout, exercise, weight_kg, reps) VALUES (?, ?, ?, ?)')
      .run('2026-12-23T16:17', BENCH, 70, 9);
    raw
      .prepare('INSERT INTO lift_sessions (exercise, workout, date, kind, score, sets, hard_sets) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(BENCH, '2026-12-23T16:17', '2026-12-23', 'weight', 91, 1, 0);
    raw.exec(CLEAR_STRENGTH_TABLES_SQL);
    for (const table of ['workout_sets', 'lift_sessions', 'lift_prefs']) {
      const count = raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
      expect(Number(count.n)).toBe(0);
    }
  });
});
