import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { parseStrengthCSV } from '../strength/parse';
import { summarizeStrength } from '../strength/score';
import { DEFAULT_MAIN_LIFTS } from '../strength/metrics';
import type { LiftPreferences, LiftSession } from '../strength/types';
import {
  buildHeadlineChartModel,
  buildSparklineModel,
  buildStrengthOverview,
  formatBestSet,
  formatHeadlinePercent,
  formatLiftChange,
  formatLoggedKg,
  formatMonthYear,
  formatScoreValue,
  formatSignedKg,
  formatSignedPercent,
  headlineCaption,
  roundedPercentPoints,
  roundToHalf,
  splitExerciseName,
  strengthFreshness,
  summarizeStoredSessions,
} from '../strength/view';
import type { LiftMetrics } from '../strength/metrics';

function makeSession(overrides: Partial<LiftSession> = {}): LiftSession {
  return {
    exercise: 'Bench Press (Barbell)',
    workout: '2026-12-23T08:00',
    date: '2026-12-23',
    kind: 'weight',
    score: 100,
    weightKg: 80,
    reps: 8,
    seconds: null,
    sets: 1,
    hardSets: 0,
    bodyKg: null,
    ...overrides,
  };
}

function makeLift(overrides: Partial<LiftMetrics> = {}): LiftMetrics {
  return {
    exercise: 'Bench Press (Barbell)',
    kind: 'weight',
    muscle: 'Chest',
    sessions: 10,
    firstDate: '2025-01-01',
    lastDate: '2026-12-23',
    status: 'up',
    change: 0.15874,
    now: makeSession(),
    yearAgo: makeSession({ score: 80 }),
    ever: makeSession(),
    first90: null,
    atBestEver: true,
    ...overrides,
  };
}

describe('strength screen formatting and view (X7)', () => {
  it('rounds scores to the nearest 0.5 and drops .0, keeping logged weights exact', () => {
    expect(roundToHalf(91.0)).toBe(91);
    expect(roundToHalf(95.6667)).toBe(95.5);
    expect(roundToHalf(95.75)).toBe(96);
    expect(formatScoreValue('weight', 91)).toBe('91 kg');
    expect(formatScoreValue('weight', 95.6667)).toBe('95.5 kg');
    expect(formatScoreValue('added', 40.523)).toBe('+40.5 kg');
    expect(formatScoreValue('reps', 12)).toBe('12 reps');
    expect(formatScoreValue('reps', 1)).toBe('1 rep');
    expect(formatScoreValue('time', 60)).toBe('60 s');
    expect(formatScoreValue('weight', null)).toBe('—');
    expect(formatLoggedKg(70)).toBe('70');
    expect(formatLoggedKg(7.5)).toBe('7.5');
    expect(formatLoggedKg(18.75)).toBe('18.75');
  });

  it('formats whole percentages from unrounded values and signed kg changes', () => {
    expect(roundedPercentPoints(0.158743633)).toBe(16);
    expect(roundedPercentPoints(-0.036)).toBe(-4);
    expect(roundedPercentPoints(0.004)).toBe(0);
    expect(formatSignedPercent(0.15874)).toBe('+16%');
    expect(formatSignedPercent(-0.036)).toBe('−4%');
    expect(formatSignedPercent(0)).toBe('0%');
    expect(formatHeadlinePercent(0.201373)).toBe('20%');
    expect(formatHeadlinePercent(-0.201373)).toBe('−20%');
    expect(formatSignedKg(9)).toBe('+9 kg');
    expect(formatSignedKg(-1.5)).toBe('−1.5 kg');
    expect(formatSignedKg(0)).toBe('0 kg');
  });

  it('splits trailing bracket names and formats set labels by lift kind', () => {
    expect(splitExerciseName('Bench Press (Barbell)')).toEqual({
      name: 'Bench Press',
      bracket: 'Barbell',
    });
    expect(splitExerciseName('Pull Up (Weighted)')).toEqual({
      name: 'Pull Up',
      bracket: 'Weighted',
    });
    expect(splitExerciseName('Chin Up')).toEqual({ name: 'Chin Up', bracket: null });
    expect(splitExerciseName('Seated Cable Row - Bar Grip')).toEqual({
      name: 'Seated Cable Row - Bar Grip',
      bracket: null,
    });
    expect(splitExerciseName('Odd ()')).toEqual({ name: 'Odd ()', bracket: null });

    expect(formatBestSet('weight', 70, 9, null)).toBe('70 kg × 9');
    expect(formatBestSet('added', 20, 6, null)).toBe('+20 kg × 6');
    expect(formatBestSet('added', null, 8, null)).toBe('+0 kg × 8');
    expect(formatBestSet('reps', 0, 10, null)).toBe('10 reps');
    expect(formatBestSet('time', 0, 0, 60)).toBe('60 s');
    expect(formatBestSet('weight', null, 9, null)).toBe('—');
  });

  it('formats main lift changes using percent for weights and kg for added lifts', () => {
    expect(formatLiftChange(makeLift())).toBe('+16%');
    expect(
      formatLiftChange(
        makeLift({
          kind: 'added',
          change: 0.285,
          now: makeSession({ score: 40.5 }),
          yearAgo: makeSession({ score: 31.5 }),
        }),
      ),
    ).toBe('+9 kg');
    expect(
      formatLiftChange(makeLift({ change: null, status: 'new', yearAgo: null })),
    ).toBe('New');
    expect(
      formatLiftChange(makeLift({ change: null, status: 'stopped', now: null })),
    ).toBe('Stopped');
  });

  it('names the middle result from the headline lifts', () => {
    expect(
      headlineCaption(['Bench Press (Barbell)', 'Squat (Barbell)', 'Bent Over Row (Barbell)']),
    ).toBe(
      'The middle result of bench, squat and row. Your best of the last 90 days against the same 90 days a year ago.',
    );
    expect(headlineCaption(['Bench Press (Barbell)'])).toBe(
      'The middle result of bench. Your best of the last 90 days against the same 90 days a year ago.',
    );
    expect(headlineCaption(['Lateral Raise (Cable)', 'Leg Extension (Machine)'])).toBe(
      'The middle result of lateral raise and leg extension. Your best of the last 90 days against the same 90 days a year ago.',
    );
  });

  it('marks a file old only after 14 days and shows the exact fresh line', () => {
    expect(strengthFreshness('2026-12-23', 717, '2026-12-24')).toEqual({
      text: 'Workouts up to 23 Dec 2026. 717 in total.',
      isOld: false,
    });
    expect(strengthFreshness('2026-12-23', 717, '2027-01-06')).toEqual({
      text: 'Workouts up to 23 Dec 2026. 717 in total.',
      isOld: false,
    });
    expect(strengthFreshness('2026-12-23', 717, '2027-01-07')).toEqual({
      text: 'Workouts up to 23 Dec. Import a newer file',
      isOld: true,
    });
  });

  it('draws step chart geometry, breaks paths at gaps and formats month labels', () => {
    expect(formatMonthYear('2025-12-23')).toBe('Dec 2025');
    expect(formatMonthYear('2026-12-23')).toBe('Dec 2026');

    const line = [
      { date: '2025-12-23', value: 0 },
      { date: '2026-01-01', value: null },
      { date: '2026-01-02', value: 0.1 },
      { date: '2026-12-23', value: 0.2 },
    ];
    const chart = buildHeadlineChartModel(line, '2025-12-23', '2026-12-23');
    expect(chart.baseline).toBe('M0 84.0H286');
    expect(chart.topLabel).toBe('+20%');
    expect(chart.topLabelY).toBeCloseTo(16, 12);
    expect(chart.zeroLabelY).toBeCloseTo(88, 12);
    expect(chart.leftLabel).toBe('Dec 2025');
    expect(chart.rightLabel).toBe('Dec 2026');
    expect(chart.aria).toBe('Strength over the last year, from 0 to 20% up');
    expect(chart.path.match(/M/g)).toHaveLength(2);
    expect(chart.path).toContain('M2.0 84.0');

    const spark = buildSparklineModel(
      [
        { date: '2025-01-01', value: 10 },
        { date: '2025-01-02', value: null },
        { date: '2025-01-03', value: 20 },
      ],
      '2025-01-01',
      '2025-01-03',
    );
    expect(spark).toEqual({
      path: 'M2.0 31.0M78.0 5.0',
      end: { x: 78, y: 5 },
    });
    expect(buildSparklineModel([], '2025-01-01', '2025-01-03')).toEqual({
      path: '',
      end: null,
    });
  });

  it('summarizes stored sessions by lift, including inherited property names', () => {
    const summary = summarizeStoredSessions([
      makeSession({ exercise: '__proto__', kind: 'reps', score: 10 }),
      makeSession({ exercise: 'constructor', kind: 'weight', score: 50 }),
      makeSession({ exercise: '__proto__', kind: 'reps', score: 12 }),
    ]);
    expect(Object.keys(summary.kinds).sort()).toEqual(['__proto__', 'constructor']);
    expect(Object.prototype.hasOwnProperty.call(summary.kinds, '__proto__')).toBe(true);
    expect(summary.kinds['__proto__']).toBe('reps');
    expect(summary.kinds.constructor).toBe('weight');
    expect(summary.sessions).toHaveLength(3);
  });
});

const REAL_CSV = join(__dirname, '../../../.verify/v4/workout_data.csv');
const hasRealCsv = existsSync(REAL_CSV);
const itReal = hasRealCsv ? it : it.skip;

describe('real Strength screen overview (X7)', () => {
  const parsed = hasRealCsv ? parseStrengthCSV(readFileSync(REAL_CSV, 'utf8')) : null;
  const summary = parsed ? summarizeStrength(parsed.sets, 82.6) : null;
  const prefs: LiftPreferences[] = DEFAULT_MAIN_LIFTS.map((exercise, pinOrder) => ({
    exercise,
    pinOrder,
    muscle: null,
  }));
  const workouts = parsed
    ? new Set(parsed.sets.map((set) => set.workout)).size
    : 0;
  const anchor = parsed
    ? parsed.sets.reduce((latest, set) => (set.date > latest ? set.date : latest), '')
    : null;
  const overview =
    summary && anchor !== null
      ? buildStrengthOverview(
          {
            workoutCount: workouts,
            anchor,
            sessions: summary.sessions,
            prefs,
          },
          { today: '2026-12-24' },
        )
      : null;

  itReal('matches the v4-strength board numbers, order and charts', () => {
    expect(overview).not.toBeNull();
    const o = overview!;
    expect(o.anchor).toBe('2026-12-23');
    expect(o.workoutCount).toBe(717);
    expect(o.headline).toBeCloseTo(0.2013729977116705, 10);
    expect(o.headlineText).toBe('20%');
    expect(o.headlineWord).toBe('stronger than a year ago');
    expect(o.headlineCaption).toBe(
      'The middle result of bench, squat and row. Your best of the last 90 days against the same 90 days a year ago.',
    );
    expect(o.headlineAria).toBe('20% stronger than a year ago. Open strength and weight');
    expect(o.headlineChart).not.toBeNull();
    expect(o.headlineChart!.topLabel).toBe('+20%');
    expect(o.headlineChart!.leftLabel).toBe('Dec 2025');
    expect(o.headlineChart!.rightLabel).toBe('Dec 2026');
    expect(o.headlineChart!.aria).toBe('Strength over the last year, from 0 to 20% up');
    expect(o.headlineChart!.path.startsWith('M2.0 84.0')).toBe(true);
    expect(o.headlineChart!.path.endsWith('L284.0 12.0')).toBe(true);

    expect(
      o.mainRows.map((row) => [
        row.name,
        row.bestSet,
        row.scoreText,
        row.changeText,
        row.atBestEver,
      ]),
    ).toEqual([
      ['Bench Press', '70 kg × 9', '91 kg', '+16%', true],
      ['Squat', '100 kg × 12', '140 kg', '+20%', true],
      ['Bent Over Row', '70 kg × 11', '95.5 kg', '+32%', true],
      ['Pull Up', '+20 kg × 6', '+40.5 kg', '+9 kg', true],
    ]);
    expect(o.atBestEver).toBe(true);
    expect(o.mainRows.every((row) => row.spark.path.length > 0 && row.spark.end)).toBe(true);

    expect(o.newBestsCount).toBe(22);
    expect(o.newBestsCountLabel).toBe('22 lifts in 90 days');
    expect(o.newBestRows.map((row) => [row.name, row.detail, row.value])).toEqual([
      ['Lateral Raise', 'Cable · 17 Dec', '25 kg × 10'],
      ['Bent Over Row', 'Barbell · 16 Dec', '70 kg × 11'],
      ['Chin Up', '16 Dec', '10 reps'],
    ]);

    expect(o.allLifts).toMatchObject({
      up: 17,
      level: 2,
      down: 6,
      newCount: 25,
      compared: 25,
      fraction: 17 / 25,
      headline: '17 of 25 are up on a year ago',
      aria: 'All lifts. 17 of 25 are up on a year ago',
    });
    expect(o.trainingLoadAverage).toBe('30');
    expect(o.trainingLoadAria).toBe(
      'Training load. 30 working sets a week, average of 12 weeks',
    );
    expect(o.freshness).toEqual({
      text: 'Workouts up to 23 Dec 2026. 717 in total.',
      isOld: false,
    });
  });

  itReal('uses empty state inputs when there are no workouts', () => {
    expect(
      buildStrengthOverview(
        { workoutCount: 0, anchor: null, sessions: [], prefs: [] },
        { today: '2026-12-24' },
      ),
    ).toBeNull();
  });
});
