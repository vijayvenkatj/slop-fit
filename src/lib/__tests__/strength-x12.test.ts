import { addDaysKey, formatDateWithYear } from '../dates';
import {
  buildLiftDetail,
  liftChangeLine,
} from '../strength/lift';
import {
  buildAllLifts,
  filterAllLifts,
} from '../strength/allLifts';
import {
  comparisonModeFor,
  evaluateLift,
  firstComparisonDate,
  START_COMPARISON_DAYS,
  YEAR_DAYS,
} from '../strength/metrics';
import { buildTrainingLoad } from '../strength/load';
import { buildTrainingLoadView } from '../strength/loadView';
import {
  buildHeadlineChartModel,
  buildStrengthOverview,
  headlineCaption,
} from '../strength/view';
import {
  buildStrengthWeightView,
  TRANSFORM_NO_WEIGHT_HEIGHT,
} from '../strength/weightView';
import type {
  LiftPreferences,
  LiftSession,
  WorkoutSet,
} from '../strength/types';

const BENCH = 'Bench Press (Barbell)';
const SQUAT = 'Squat (Barbell)';
const ROW = 'Bent Over Row (Barbell)';
const PULL_UP = 'Pull Up (Weighted)';
const OHP = 'Overhead Press (Barbell)';

const PREFS: LiftPreferences[] = [
  { exercise: BENCH, pinOrder: 0, muscle: null },
  { exercise: SQUAT, pinOrder: 1, muscle: null },
  { exercise: ROW, pinOrder: 2, muscle: null },
  { exercise: OHP, pinOrder: 3, muscle: null },
  { exercise: PULL_UP, pinOrder: 4, muscle: null },
];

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
    reps: 8,
    seconds: null,
    sets: 1,
    hardSets: 0,
    bodyKg: null,
    ...overrides,
  };
}

function setFor(session: LiftSession): WorkoutSet {
  return {
    workout: session.workout,
    workoutTitle: 'Workout',
    ended: null,
    date: session.date,
    exercise: session.exercise,
    setIndex: 0,
    setType: 'normal',
    weightKg: session.weightKg,
    reps: session.reps,
    seconds: session.seconds,
    distanceKm: null,
    rpe: null,
    note: '',
  };
}

const FIRST = '2025-01-01';
const START_ANCHOR = addDaysKey(FIRST, 200); // 20 Jul 2025
const WAIT_ANCHOR = addDaysKey(FIRST, 179); // 29 Jun 2025
const YEAR_ANCHOR = addDaysKey(FIRST, YEAR_DAYS); // 1 Jan 2026

/** 200-day fixture: first 90 days and current 90 days do not overlap. */
function startFixture(anchor = START_ANCHOR): LiftSession[] {
  const mid = addDaysKey(anchor, -60);
  const late = addDaysKey(anchor, -30);
  return [
    session(BENCH, FIRST, 80, { weightKg: 60, reps: 10 }),
    session(BENCH, '2025-02-01', 100, { weightKg: 75, reps: 10 }),
    session(BENCH, mid, 110, { weightKg: 82.5, reps: 10 }),
    session(BENCH, late, 115, { weightKg: 86, reps: 10 }),
    session(BENCH, anchor, 120, { weightKg: 90, reps: 10 }),
    session(SQUAT, FIRST, 50, { weightKg: 37.5, reps: 10 }),
    session(SQUAT, mid, 52, { weightKg: 39, reps: 10 }),
    session(SQUAT, late, 55, { weightKg: 41, reps: 10 }),
    session(SQUAT, anchor, 60, { weightKg: 45, reps: 10 }),
    session(ROW, FIRST, 100, { weightKg: 75, reps: 10 }),
    session(ROW, mid, 72, { weightKg: 54, reps: 10 }),
    session(ROW, late, 75, { weightKg: 56, reps: 10 }),
    session(ROW, anchor, 80, { weightKg: 60, reps: 10 }),
    session(OHP, FIRST, 200, { weightKg: 200, reps: 1 }),
    session(PULL_UP, anchor, 40.5, {
      kind: 'added',
      weightKg: 20,
      reps: 6,
      bodyKg: 82.6,
    }),
  ];
}

function waitingFixture(anchor = WAIT_ANCHOR): LiftSession[] {
  const mid = addDaysKey(anchor, -50);
  const late = addDaysKey(anchor, -20);
  return [
    session(BENCH, FIRST, 80, { weightKg: 60, reps: 10 }),
    session(BENCH, '2025-02-01', 100, { weightKg: 75, reps: 10 }),
    session(BENCH, mid, 110, { weightKg: 82.5, reps: 10 }),
    session(BENCH, late, 115, { weightKg: 86, reps: 10 }),
    session(BENCH, anchor, 120, { weightKg: 90, reps: 10 }),
    session(SQUAT, FIRST, 50, { weightKg: 37.5, reps: 10 }),
    session(SQUAT, anchor, 60, { weightKg: 45, reps: 10 }),
    session(ROW, FIRST, 100, { weightKg: 75, reps: 10 }),
    session(ROW, anchor, 80, { weightKg: 60, reps: 10 }),
    session(OHP, FIRST, 200, { weightKg: 200, reps: 1 }),
    session(PULL_UP, anchor, 40.5, {
      kind: 'added',
      weightKg: 20,
      reps: 6,
      bodyKg: 82.6,
    }),
  ];
}

function overview(
  sessions: LiftSession[],
  anchor: string,
  firstWorkout: string | null = FIRST,
  today = anchor,
) {
  return buildStrengthOverview(
    { workoutCount: 10, anchor, firstWorkout, sessions, prefs: PREFS },
    { today },
  )!;
}

describe('X12 comparison boundaries', () => {
  it('waits under 180 days, compares with the first 90 days under a year, then a year', () => {
    expect(comparisonModeFor(FIRST, addDaysKey(FIRST, 179))).toBe('waiting');
    expect(comparisonModeFor(FIRST, addDaysKey(FIRST, START_COMPARISON_DAYS))).toBe('start');
    expect(comparisonModeFor(FIRST, addDaysKey(FIRST, YEAR_DAYS - 1))).toBe('start');
    expect(comparisonModeFor(FIRST, addDaysKey(FIRST, YEAR_DAYS))).toBe('year');
    expect(firstComparisonDate(FIRST)).toBe(addDaysKey(FIRST, 180));
    expect(comparisonModeFor(null, YEAR_ANCHOR)).toBe('year');
  });

  it('uses no percentages under 180 days and names the first comparison date', () => {
    const o = overview(waitingFixture(), WAIT_ANCHOR);
    const compareDate = formatDateWithYear(addDaysKey(FIRST, 180));
    expect(o.comparison).toBe('waiting');
    expect(o.firstComparisonDate).toBe(addDaysKey(FIRST, 180));
    expect(o.headline).toBeNull();
    expect(o.headlineText).toBe('');
    expect(o.headlineChart).toBeNull();
    expect(o.headlineAria).toBeNull();
    expect(o.allLifts.compared).toBe(0);
    expect(o.allLifts.headline).toBe(`First comparison ${compareDate}`);

    const bench = o.mainRows.find((row) => row.name === 'Bench Press')!;
    expect(bench.bestSet).toBe('90 kg × 10');
    expect(bench.scoreText).toBe('120 kg');
    expect(bench.changeText).toBe('');
    expect(bench.aria).toBe(`Bench Press, 120 kg, first comparison ${compareDate}`);
    expect(bench.aria).not.toContain('%');

    const stopped = o.mainRows.find((row) => row.name === 'Overhead Press')!;
    expect(stopped.bestSet).toBe('200 kg × 1');
    expect(stopped.scoreText).toBe('200 kg');
    expect(stopped.changeText).toBe('Stopped');
    expect(stopped.atBestEver).toBe(false);
    expect(stopped.aria).toBe('Overhead Press, last best 200 kg, Stopped');

    for (const row of o.mainRows) {
      expect(row.changeText).not.toContain('%');
      expect(row.aria).not.toContain('%');
    }

    const all = buildAllLifts({
      sessions: waitingFixture(),
      prefs: PREFS,
      anchor: WAIT_ANCHOR,
      firstWorkout: FIRST,
    });
    const allBench = all.rows.find((row) => row.exercise === BENCH)!;
    expect(allBench.scoreText).toBe('120 kg');
    expect(allBench.changeText).toBe('New');
    expect(allBench.changeText).not.toContain('%');

    const detail = buildLiftDetail({
      exercise: BENCH,
      sessions: waitingFixture().filter((row) => row.exercise === BENCH),
      sets: waitingFixture()
        .filter((row) => row.exercise === BENCH)
        .map(setFor),
      prefs: [PREFS[0]],
      anchor: WAIT_ANCHOR,
      firstWorkout: FIRST,
    });
    expect(detail.comparison).toBe('waiting');
    expect(detail.scoreValue).toBe('120');
    expect(detail.changeLine).toBe(`First comparison ${compareDate}`);
    expect(detail.changeLine).not.toContain('%');
  });

  it('compares with the first 90 days from 180 days until a year is available', () => {
    const o = overview(startFixture(), START_ANCHOR);
    expect(o.comparison).toBe('start');
    expect(o.headline).toBeCloseTo(0.2, 12);
    expect(o.headlineText).toBe('20%');
    expect(o.headlineWord).toBe('stronger than when you started');
    expect(o.headlineCaption).toBe(
      'The middle result of bench, squat and row. Your best of the last 90 days against your first 90 days.',
    );
    expect(o.headlineAria).toBe('20% stronger than when you started. Open strength and weight');
    expect(o.headlineChart).not.toBeNull();
    expect(o.headlineChart!.aria).toBe('Strength since you started, from 0 to 20% up');
    expect(o.headlineChart!.topLabel).toBe('+20%');
    expect(o.headlineChart!.leftLabel).toBe('Jan 2025');
    expect(o.headlineChart!.rightLabel).toBe('Jul 2025');
    expect(o.headlineChart!.path.endsWith(' 12.0')).toBe(true);

    const bench = o.mainRows.find((row) => row.name === 'Bench Press')!;
    expect(bench.scoreText).toBe('120 kg');
    expect(bench.changeText).toBe('+20%');
    expect(bench.aria).toBe('Bench Press, 120 kg, +20% since you started, best ever');

    const row = o.mainRows.find((row) => row.name === 'Bent Over Row')!;
    expect(row.changeText).toBe('−20%');
    expect(row.aria).toContain('since you started');

    const stopped = o.mainRows.find((row) => row.name === 'Overhead Press')!;
    expect(stopped.bestSet).toBe('200 kg × 1');
    expect(stopped.scoreText).toBe('200 kg');
    expect(stopped.changeText).toBe('Stopped');
    expect(stopped.aria).toBe('Overhead Press, last best 200 kg, Stopped');

    const oneWorkout = o.mainRows.find((row) => row.name === 'Pull Up')!;
    expect(oneWorkout.bestSet).toBe('+20 kg × 6');
    expect(oneWorkout.scoreText).toBe('+40.5 kg');
    expect(oneWorkout.changeText).toBe('New');
    expect(oneWorkout.aria).toBe('Pull Up, +40.5 kg, New in the last 90 days');
    expect(oneWorkout.changeText).not.toContain('%');

    expect(o.allLifts).toMatchObject({
      up: 2,
      level: 0,
      down: 1,
      newCount: 1,
      compared: 3,
      headline: '2 of 3 are up since you started',
      aria: 'All lifts. 2 of 3 are up since you started',
    });

    const detail = buildLiftDetail({
      exercise: BENCH,
      sessions: startFixture().filter((row) => row.exercise === BENCH),
      sets: startFixture()
        .filter((row) => row.exercise === BENCH)
        .map(setFor),
      prefs: [PREFS[0]],
      anchor: START_ANCHOR,
      firstWorkout: FIRST,
    });
    expect(detail.comparison).toBe('start');
    expect(detail.changeLine).toBe('Up 20 kg since you started (+20%)');
    expect(detail.scoreValue).toBe('120');
  });

  it('shows a stopped lift’s last best of 90 days, not its lifetime record', () => {
    const anchor = '2026-12-23';
    const sessions = [
      session(OHP, '2025-01-01', 300, { weightKg: 300, reps: 1 }),
      session(OHP, '2025-07-15', 220, { weightKg: 220, reps: 1 }),
      session(OHP, '2025-09-01', 180, { weightKg: 180, reps: 1 }),
    ];
    const o = overview(sessions, anchor, '2025-01-01');
    expect(o.comparison).toBe('year');
    expect(o.headline).toBeNull();
    const stopped = o.mainRows.find((row) => row.name === 'Overhead Press')!;
    expect(stopped.bestSet).toBe('220 kg × 1');
    expect(stopped.scoreText).toBe('220 kg');
    expect(stopped.changeText).toBe('Stopped');
    expect(stopped.atBestEver).toBe(false);
    expect(stopped.aria).toBe('Overhead Press, last best 220 kg, Stopped');
  });

  it('shows a dash for a stopped lift with no usable score', () => {
    const anchor = '2026-12-23';
    const sessions = [
      session(OHP, '2025-01-01', 0, { weightKg: null, reps: 8 }),
    ];
    const o = overview(sessions, anchor, '2025-01-01');
    const stopped = o.mainRows.find((row) => row.name === 'Overhead Press')!;
    expect(stopped.bestSet).toBe('—');
    expect(stopped.scoreText).toBe('—');
    expect(stopped.changeText).toBe('Stopped');
    expect(stopped.atBestEver).toBe(false);
    expect(stopped.aria).toBe('Overhead Press, last best —, Stopped');
  });

  it('keeps a stopped main lift out of the headline even with a huge old score', () => {
    const sessions = startFixture().map((row) =>
      row.exercise === OHP
        ? { ...row, score: 10000, weightKg: 400, reps: 1 }
        : row,
    );
    const o = overview(sessions, START_ANCHOR);
    expect(o.headline).toBeCloseTo(0.2, 12);
    expect(o.headlineWord).toBe('stronger than when you started');
    const stopped = o.mainRows.find((row) => row.name === 'Overhead Press')!;
    expect(stopped.bestSet).toBe('400 kg × 1');
    expect(stopped.scoreText).toBe('10000 kg');
    expect(stopped.changeText).toBe('Stopped');
  });

  it('switches to the year comparison at 365 days', () => {
    const sessions = [
      session(BENCH, FIRST, 100, { weightKg: 75, reps: 10 }),
      session(BENCH, YEAR_ANCHOR, 110, { weightKg: 82.5, reps: 10 }),
    ];
    const o = buildStrengthOverview(
      {
        workoutCount: 2,
        anchor: YEAR_ANCHOR,
        firstWorkout: FIRST,
        sessions,
        prefs: [PREFS[0]],
      },
      { today: YEAR_ANCHOR },
    )!;
    expect(o.comparison).toBe('year');
    expect(o.headline).toBeCloseTo(0.1, 12);
    expect(o.headlineText).toBe('10%');
    expect(o.headlineWord).toBe('stronger than a year ago');
    expect(o.headlineChart!.aria).toBe('Strength over the last year, from 0 to 10% up');
    expect(o.allLifts.headline).toBe('1 of 1 are up on a year ago');
  });

  it('keeps a one-workout lift usable without a bogus comparison', () => {
    const pull = session(PULL_UP, START_ANCHOR, 40.5, {
      kind: 'added',
      weightKg: 20,
      reps: 6,
      bodyKg: 82.6,
    });
    const detail = buildLiftDetail({
      exercise: PULL_UP,
      sessions: [pull],
      sets: [setFor(pull)],
      prefs: [PREFS[4]],
      anchor: START_ANCHOR,
      firstWorkout: FIRST,
    });
    expect(detail.comparison).toBe('start');
    expect(detail.lift!.status).toBe('new');
    expect(detail.lift!.change).toBeNull();
    expect(detail.scoreValue).toBe('+40.5');
    expect(detail.scoreUnit).toBe('kg');
    expect(detail.changeLine).toBe('New in the last 90 days');
    expect(detail.changeLine).not.toContain('%');

    const alone = buildLiftDetail({
      exercise: PULL_UP,
      sessions: [pull],
      sets: [setFor(pull)],
      prefs: [PREFS[4]],
      anchor: START_ANCHOR,
    });
    expect(alone.comparison).toBe('waiting');
    expect(alone.changeLine).toBe(
      `First comparison ${formatDateWithYear(addDaysKey(START_ANCHOR, 180))}`,
    );
    expect(alone.changeLine).not.toContain('%');
  });
});

describe('X12 Strength and weight edge states', () => {
  it('compares since you started for 1Y under a year and starts the domain at the data', () => {
    const sessions = startFixture();
    const view = buildStrengthWeightView(
      {
        sessions,
        prefs: PREFS,
        anchor: START_ANCHOR,
        firstWorkout: FIRST,
        weights: [
          { date: '2025-01-10', kg: 85 },
          { date: addDaysKey(START_ANCHOR, -5), kg: 83.5 },
        ],
      },
      { range: '1Y' },
    );
    expect(view.strengthLine.length).toBeGreaterThan(0);
    expect(view.chart!.strength.subtitle).toBe('up 20% since you started');
    expect(view.chart!.aria.startsWith('Strength up 20% since you started.')).toBe(true);
    expect(view.chart!.xLabels[0].label).toBe('Jan');
    expect(view.chart!.xLabels[view.chart!.xLabels.length - 1].label).toBe('Jul');
    expect(view.chart!.weight).not.toBeNull();
    expect(view.sentence).not.toBeNull();
    expect(view.sentence!.title).toBe('Lighter and stronger');
    expect(view.sentence!.body).toContain('your main lifts got stronger');
    expect(view.sentence!.breakdown).toContain('Bench up');
    expect(view.sentence!.breakdown).toContain('squat up');
    expect(view.sentence!.breakdown).toContain('row down');
  });

  it('shows Strength only with Log weight and no sentence when there are no weigh-ins', () => {
    const view = buildStrengthWeightView(
      {
        sessions: startFixture(),
        prefs: PREFS,
        anchor: START_ANCHOR,
        firstWorkout: FIRST,
        weights: [],
      },
      { range: '1Y' },
    );
    expect(view.hasWeights).toBe(false);
    expect(view.sentence).toBeNull();
    expect(view.chart!.weight).toBeNull();
    expect(view.chart!.height).toBe(TRANSFORM_NO_WEIGHT_HEIGHT);
    expect(view.chart!.aria).toBe('Strength up 20% since you started. No weigh-ins logged.');
    expect(view.logWeightAria).toBe('Log weight');
  });

  it('shows the first comparison date, not percentages, under 180 days', () => {
    const compareDate = formatDateWithYear(addDaysKey(FIRST, 180));
    const withWeights = buildStrengthWeightView(
      {
        sessions: waitingFixture(),
        prefs: PREFS,
        anchor: WAIT_ANCHOR,
        firstWorkout: FIRST,
        weights: [
          { date: '2025-01-10', kg: 85 },
          { date: addDaysKey(WAIT_ANCHOR, -5), kg: 84 },
        ],
      },
      { range: '1Y' },
    );
    expect(withWeights.sentence).toBeNull();
    expect(withWeights.thenNow).toEqual([]);
    expect(withWeights.strengthLine).toEqual([]);
    expect(withWeights.chart!.strength.path).toBe('');
    expect(withWeights.chart!.strength.subtitle).toBe(`First comparison ${compareDate}`);
    expect(withWeights.chart!.aria.startsWith(
      `No strength comparison yet. First comparison ${compareDate}. Body weight`,
    )).toBe(true);
    expect(withWeights.chart!.aria).not.toContain('%');
    expect(withWeights.chart!.weight).not.toBeNull();

    const noWeights = buildStrengthWeightView(
      {
        sessions: waitingFixture(),
        prefs: PREFS,
        anchor: WAIT_ANCHOR,
        firstWorkout: FIRST,
        weights: [],
      },
      { range: '1Y' },
    );
    expect(noWeights.chart).not.toBeNull();
    expect(noWeights.chart!.weight).toBeNull();
    expect(noWeights.chart!.height).toBe(TRANSFORM_NO_WEIGHT_HEIGHT);
    expect(noWeights.chart!.strength.subtitle).toBe(`First comparison ${compareDate}`);
    expect(noWeights.chart!.aria).toBe(
      `No strength comparison yet. First comparison ${compareDate}. No weigh-ins logged.`,
    );
    expect(noWeights.sentence).toBeNull();
  });
});

describe('X12 unknown muscle, freshness and formatting regressions', () => {
  it('keeps unknown muscles under Not set with a route to assign one', () => {
    const sessions = [
      session('Mystery Lift', '2026-12-16', 50, { weightKg: 40, reps: 8 }),
      ...startFixture('2026-12-23'),
    ];
    const all = buildAllLifts({
      sessions,
      prefs: PREFS,
      anchor: '2026-12-23',
      firstWorkout: '2025-12-23',
    });
    const mystery = all.rows.find((row) => row.exercise === 'Mystery Lift')!;
    expect(mystery.muscle).toBe('Not set');
    expect(filterAllLifts(all.rows, { muscle: 'Not set' }).rows.map((r) => r.exercise)).toEqual([
      'Mystery Lift',
    ]);

    const load = buildTrainingLoad(sessions, { anchor: '2026-12-23', prefs: PREFS })!;
    const view = buildTrainingLoadView(load, { today: '2026-12-23' });
    expect(view.muscles.some((row) => row.muscle === 'Not set')).toBe(true);

    const detail = buildLiftDetail({
      exercise: 'Mystery Lift',
      sessions: sessions.filter((row) => row.exercise === 'Mystery Lift'),
      sets: sessions
        .filter((row) => row.exercise === 'Mystery Lift')
        .map(setFor),
      prefs: [],
      anchor: '2026-12-23',
      firstWorkout: '2025-12-23',
    });
    expect(detail.header.subtitle).toBe('Not set');
    expect(detail.header.selectedMuscle).toBeNull();
  });

  it('turns the freshness line into the old-file import text after 14 days', () => {
    const anchor = '2025-12-31';
    const fresh = overview(startFixture(anchor), anchor, FIRST, '2026-01-14');
    expect(fresh.freshness.isOld).toBe(false);
    expect(fresh.freshness.text).toBe('Workouts up to 31 Dec 2025. 10 in total.');
    const old = overview(startFixture(anchor), anchor, FIRST, '2026-01-15');
    expect(old.freshness).toEqual({
      text: 'Workouts up to 31 Dec. Import a newer file',
      isOld: true,
    });
  });

  it('keeps the year-mode caption and stopped change text unchanged', () => {
    expect(headlineCaption([BENCH, SQUAT, ROW])).toBe(
      'The middle result of bench, squat and row. Your best of the last 90 days against the same 90 days a year ago.',
    );
    const stopped = evaluateLift(
      [session(BENCH, '2025-01-01', 100)],
      'weight',
      'Chest',
      '2026-12-23',
    )!;
    expect(liftChangeLine(stopped)).toBe('Stopped · nothing in the last 90 days');
    const chart = buildHeadlineChartModel(
      [
        { date: '2025-01-01', value: -0.1 },
        { date: '2025-02-01', value: 0.2 },
      ],
      '2025-01-01',
      '2025-02-01',
    );
    expect(chart.bottomLabel).toBe('−10%');
    expect(chart.topLabel).toBe('+20%');
    expect(chart.baseline).toBe('M0 84.0H286');
  });
});
