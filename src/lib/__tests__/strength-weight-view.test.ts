import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { addDaysKey, daysBetween } from '../dates';
import { parseStrengthCSV } from '../strength/parse';
import { summarizeStrength } from '../strength/score';
import { DEFAULT_MAIN_LIFTS } from '../strength/metrics';
import {
  buildStrengthWeightView,
  formatSignedWholePercent,
  THEN_NOW_TICKS,
  thenNowTickPath,
  TRANSFORM_HEIGHT,
  TRANSFORM_NO_WEIGHT_AXIS_Y,
  TRANSFORM_NO_WEIGHT_HEIGHT,
} from '../strength/weightView';
import type { LiftPreferences, LiftSession } from '../strength/types';

function session(
  exercise: string,
  date: string,
  score: number | null,
  overrides: Partial<LiftSession> = {},
): LiftSession {
  return {
    exercise,
    workout: `${date}T08:00`,
    date,
    kind: 'weight',
    score,
    weightKg: null,
    reps: null,
    seconds: null,
    sets: 1,
    hardSets: 0,
    bodyKg: null,
    ...overrides,
  };
}

const BENCH = 'Bench Press (Barbell)';
const SQUAT = 'Squat (Barbell)';
const ROW = 'Bent Over Row (Barbell)';
const PULL_UP = 'Pull Up (Weighted)';

const PREFS: LiftPreferences[] = [
  { exercise: BENCH, pinOrder: 0, muscle: null },
  { exercise: SQUAT, pinOrder: 1, muscle: null },
  { exercise: ROW, pinOrder: 2, muscle: null },
  { exercise: PULL_UP, pinOrder: 3, muscle: null },
];

/**
 * Sample 26 Oct shared-day case: first 90 days differ from now, and the three
 * headline lifts move +3%, +8% and 0% between 26 Oct and 23 Dec while the
 * median line stays level.
 */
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

const ANCHOR = '2026-12-23';
const SAMPLE_WEIGHTS = [
  { date: '2026-10-26', kg: 86 },
  { date: '2026-12-21', kg: 82.6 },
];

function countTicks(path: string): number {
  return (path.match(/M/g) ?? []).length;
}

describe('Strength and weight view (X10)', () => {
  it('builds the 26 Oct shared-day sentence, two aligned charts and dynamic breakdown', () => {
    const view = buildStrengthWeightView(
      {
        sessions: sharedCaseSessions(),
        prefs: PREFS,
        anchor: ANCHOR,
        weights: SAMPLE_WEIGHTS,
      },
      { range: '1Y' },
    );

    expect(view.hasWeights).toBe(true);
    expect(view.headlineLifts).toEqual([BENCH, SQUAT, ROW]);
    expect(view.thenNow.length).toBe(4);
    expect(view.sentence).toEqual({
      title: 'Lighter, just as strong',
      body: 'Since 26 Oct you lost 3.4 kg and your main lifts stayed level.',
      breakdown: 'Bench up 3%, row up 8%, squat level.',
      aria:
        'Lighter, just as strong. Since 26 Oct you lost 3.4 kg and your main lifts stayed level. Bench up 3%, row up 8%, squat level.',
    });

    const chart = view.chart!;
    expect(chart).not.toBeNull();
    expect(chart.height).toBe(TRANSFORM_HEIGHT);
    expect(chart.axisY).toBe(328);
    expect(chart.strength.subtitle).toBe('up 20% in a year');
    expect(chart.strength.path.startsWith('M2.0 140.0')).toBe(true);
    expect(chart.strength.path.endsWith('L284.0 52.0')).toBe(true);
    expect(chart.weight).not.toBeNull();
    expect(chart.weight!.title).toBe('Body weight');
    expect(chart.weight!.subtitle).toBe('82.6 kg now');
    expect(chart.weight!.grid.map((grid) => grid.label)).toEqual(['86 kg', '82 kg']);
    expect(chart.weight!.firstWeighLabel).toEqual({
      x: expect.any(Number),
      y: 262,
      anchor: 'end',
      text: 'First weigh-in 26 Oct',
    });
    expect(chart.weight!.path).toMatch(/^M/);
    expect(chart.xLabels.map((label) => label.label)).toEqual(['Dec', 'Apr', 'Aug', 'Dec']);
    expect(chart.xLabels.map((label) => label.anchor)).toEqual([
      'start',
      'middle',
      'middle',
      'end',
    ]);
    expect(chart.xLabels[0].y).toBe(328);
    expect(chart.aria).toBe(
      'Strength up 20% over the last year. Body weight from 86.0 kg on 26 October to 82.6 kg on 21 December.',
    );

    expect(chart.shadeRects).toHaveLength(1);
    const span = daysBetween('2025-12-23', ANCHOR);
    const xFirstWeigh =
      2 + (daysBetween('2025-12-23', '2026-10-26') / span) * 282;
    const rect = chart.shadeRects[0];
    expect(rect.x).toBeCloseTo(xFirstWeigh - 4, 1);
    expect(rect.x + rect.width).toBeCloseTo(288, 1);
  });

  it('draws the pinned weighted pull-up in Then and now with grey start and ember gains only', () => {
    const view = buildStrengthWeightView(
      {
        sessions: sharedCaseSessions(),
        prefs: PREFS,
        anchor: ANCHOR,
        weights: SAMPLE_WEIGHTS,
      },
      { range: '1Y' },
    );

    expect(
      view.thenNow.map((row) => [row.name, row.since, row.fromText, row.toText]),
    ).toEqual([
      ['Bench Press', 'since May 2025', '21', '113 kg'],
      ['Squat', 'since Jun 2025', '63.5', '120 kg'],
      ['Bent Over Row', 'since May 2025', '50.5', '135 kg'],
      ['Pull Up', 'since Mar 2025', '+28.5', '+40.5 kg'],
    ]);
    const bench = view.thenNow[0];
    expect(bench.aria).toBe('Bench Press from 21 to 113 kg');
    expect(countTicks(bench.greyPath)).toBe(Math.round((THEN_NOW_TICKS * 21) / 113));
    expect(countTicks(bench.greyPath) + countTicks(bench.emberPath)).toBe(THEN_NOW_TICKS);
    expect(bench.greyPath.startsWith('M2.0 2V14')).toBe(true);
    expect(countTicks(bench.emberPath)).toBeGreaterThan(0);
    const pullUp = view.thenNow[3];
    expect(countTicks(pullUp.greyPath) + countTicks(pullUp.emberPath)).toBe(
      THEN_NOW_TICKS,
    );
    expect(countTicks(pullUp.emberPath)).toBeGreaterThan(0);
  });

  it('uses no ember ticks when a lift has not gained since its first 90 days', () => {
    const view = buildStrengthWeightView(
      {
        sessions: [
          session(BENCH, '2025-05-01', 100),
          session(BENCH, '2026-12-20', 80),
        ],
        prefs: [{ exercise: BENCH, pinOrder: 0, muscle: null }],
        anchor: '2026-12-20',
        weights: [{ date: '2026-12-01', kg: 80 }],
      },
      { range: '1Y' },
    );
    expect(view.thenNow).toHaveLength(1);
    expect(view.thenNow[0].fromText).toBe('100');
    expect(view.thenNow[0].toText).toBe('80 kg');
    expect(countTicks(view.thenNow[0].greyPath)).toBe(THEN_NOW_TICKS);
    expect(view.thenNow[0].emberPath).toBe('');
  });

  it('uses the chosen range for the line, chart domain, sentence and breakdown', () => {
    const sessions = sharedCaseSessions();
    const threeMonths = buildStrengthWeightView(
      { sessions, prefs: PREFS, anchor: ANCHOR, weights: SAMPLE_WEIGHTS },
      { range: '3M' },
    );
    expect(threeMonths.chart!.strength.subtitle).toBe('up 8% in 3 months');
    expect(threeMonths.chart!.xLabels[0].label).toBe('Sep');
    expect(threeMonths.sentence!.title).toBe('Lighter and stronger');
    expect(threeMonths.sentence!.body).toBe(
      'Since 26 Oct you lost 3.4 kg and your main lifts got stronger.',
    );
    expect(threeMonths.sentence!.breakdown).toBe('Bench up 3%, row up 8%, squat level.');
    expect(threeMonths.chart!.aria.startsWith('Strength up 8% over the last 3 months.')).toBe(
      true,
    );

    const all = buildStrengthWeightView(
      { sessions, prefs: PREFS, anchor: ANCHOR, weights: SAMPLE_WEIGHTS },
      { range: 'All' },
    );
    expect(all.strengthLine[0].date).toBe('2025-06-01');
    expect(all.chart!.strength.subtitle.endsWith('since Jun 2025')).toBe(true);
    expect(all.chart!.xLabels[0].label).toBe('Jun 2025');
    expect(all.sentence).not.toBeNull();

    const clipped = buildStrengthWeightView(
      {
        sessions,
        prefs: PREFS,
        anchor: ANCHOR,
        weights: [
          { date: '2025-06-01', kg: 84 },
          { date: '2026-10-01', kg: 80 },
          { date: '2026-12-23', kg: 77 },
          { date: '2026-12-24', kg: 82.6 },
        ],
      },
      { range: '3M' },
    );
    expect(clipped.weightNowText).toBe('77 kg');
    expect(clipped.chart!.aria).toBe(
      'Strength up 8% over the last 3 months. Body weight from 80.0 kg on 1 October to 77.0 kg on 23 December.',
    );
    expect(clipped.sentence).not.toBeNull();
    expect(clipped.sentence!.title).toBe('Lighter and stronger');
    expect(clipped.sentence!.body).toBe(
      'Since 1 Oct you lost 3.0 kg and your main lifts got stronger.',
    );
    expect(clipped.sentence!.breakdown).toBe('Bench up 3%, row up 8%, squat level.');
    expect(clipped.chart!.weight!.firstWeighLabel).toEqual({
      x: 27.9,
      y: 262,
      anchor: 'start',
      text: 'First weigh-in 1 Oct',
    });
    const clippedSpan = daysBetween('2026-09-24', ANCHOR);
    const xOct1 = 2 + (daysBetween('2026-09-24', '2026-10-01') / clippedSpan) * 282;
    expect(clipped.chart!.weight!.path.startsWith(`M${xOct1.toFixed(1)} `)).toBe(true);
    expect(clipped.chart!.shadeRects).toHaveLength(1);
    expect(clipped.chart!.shadeRects[0].x).toBeCloseTo(xOct1 - 4, 1);
    expect(clipped.chart!.shadeRects[0].x + clipped.chart!.shadeRects[0].width).toBeCloseTo(288, 1);
  });

  it('smooths with earlier weigh-ins and carries the trend after the first in-range weigh-in', () => {
    const view = buildStrengthWeightView(
      {
        sessions: sharedCaseSessions(),
        prefs: PREFS,
        anchor: ANCHOR,
        weights: [
          { date: '2026-09-20', kg: 90 },
          { date: '2026-10-01', kg: 80 },
        ],
      },
      { range: '3M' },
    );
    expect(view.hasWeights).toBe(true);
    expect(view.chart!.weight!.firstWeighLabel!.text).toBe('First weigh-in 1 Oct');
    expect(view.chart!.weight!.subtitle).toBe('80 kg now');
    expect(view.chart!.weight!.grid.map((grid) => grid.label)).toEqual(['84 kg', '83 kg']);
    expect(view.chart!.shadeRects).toHaveLength(1);
    expect(
      view.chart!.shadeRects[0].x + view.chart!.shadeRects[0].width,
    ).toBeCloseTo(288, 1);
    expect(view.sentence).toEqual({
      title: 'Same weight, stronger',
      body: 'Since 1 Oct your weight stayed about the same and your main lifts got stronger.',
      breakdown: 'Bench up 3%, row up 8%, squat level.',
      aria:
        'Same weight, stronger. Since 1 Oct your weight stayed about the same and your main lifts got stronger. Bench up 3%, row up 8%, squat level.',
    });
  });

  it('shows Strength only when weights exist only before the range or after the anchor', () => {
    const preOnly = buildStrengthWeightView(
      {
        sessions: sharedCaseSessions(),
        prefs: PREFS,
        anchor: ANCHOR,
        weights: [
          { date: '2025-06-01', kg: 84 },
          { date: '2025-12-01', kg: 83 },
          { date: '2026-12-24', kg: 82.6 },
        ],
      },
      { range: '1Y' },
    );
    expect(preOnly.hasWeights).toBe(false);
    expect(preOnly.sentence).toBeNull();
    expect(preOnly.weightNowText).toBeNull();
    expect(preOnly.chart!.weight).toBeNull();
    expect(preOnly.chart!.shadeRects).toEqual([]);
    expect(preOnly.chart!.height).toBe(TRANSFORM_NO_WEIGHT_HEIGHT);
    expect(preOnly.chart!.axisY).toBe(TRANSFORM_NO_WEIGHT_AXIS_Y);
    expect(preOnly.chart!.strength.path).not.toBe('');
    expect(preOnly.chart!.aria).toBe('Strength up 20% over the last year. No weigh-ins logged.');
    expect(preOnly.logWeightAria).toBe('Log weight');
  });

  it('shows Strength only with a Log weight row and no sentence when there are no weigh-ins', () => {
    const empty = buildStrengthWeightView(
      { sessions: sharedCaseSessions(), prefs: PREFS, anchor: ANCHOR, weights: [] },
      { range: '1Y' },
    );
    expect(empty.hasWeights).toBe(false);
    expect(empty.sentence).toBeNull();
    expect(empty.weightNowText).toBeNull();
    expect(empty.chart!.weight).toBeNull();
    expect(empty.chart!.height).toBe(TRANSFORM_NO_WEIGHT_HEIGHT);
    expect(empty.chart!.axisY).toBe(TRANSFORM_NO_WEIGHT_AXIS_Y);
    expect(empty.chart!.shadeRects).toEqual([]);
    expect(empty.chart!.strength.path).not.toBe('');
    expect(empty.chart!.aria).toBe('Strength up 20% over the last year. No weigh-ins logged.');
    expect(empty.thenNow).toHaveLength(4);
    expect(empty.logWeightAria).toBe('Log weight');

    const afterAnchor = buildStrengthWeightView(
      {
        sessions: sharedCaseSessions(),
        prefs: PREFS,
        anchor: ANCHOR,
        weights: [{ date: '2027-01-05', kg: 80 }],
      },
      { range: '1Y' },
    );
    expect(afterAnchor.hasWeights).toBe(false);
    expect(afterAnchor.chart!.weight).toBeNull();
    expect(afterAnchor.sentence).toBeNull();
  });

  it('breaks the line and shading truthfully across a 90-day gap', () => {
    const sessions = [
      session(BENCH, '2025-12-23', 100),
      session(BENCH, '2026-12-23', 110),
      session(SQUAT, '2025-12-23', 100),
      session(SQUAT, '2026-12-23', 110),
    ];
    const view = buildStrengthWeightView(
      {
        sessions,
        prefs: [
          { exercise: BENCH, pinOrder: 0, muscle: null },
          { exercise: SQUAT, pinOrder: 1, muscle: null },
        ],
        anchor: ANCHOR,
        weights: [
          { date: '2025-12-23', kg: 80 },
          { date: '2026-06-01', kg: 78 },
          { date: '2026-12-23', kg: 76 },
        ],
      },
      { range: '1Y' },
    );
    const chart = view.chart!;
    expect(chart.strength.path.match(/M/g)).toHaveLength(2);
    expect(chart.shadeRects).toHaveLength(2);
    const [first, second] = chart.shadeRects;
    expect(second.x).toBeGreaterThan(first.x + first.width);
    expect(chart.aria).toContain('Body weight from 80.0 kg on 23 December to 76.0 kg on 23 December.');
    expect(view.sentence!.title).toBe('Lighter and stronger');
    expect(view.sentence!.body.startsWith('Since 23 Dec 2025 you lost ')).toBe(true);
    expect(view.sentence!.breakdown).toBe('Bench up 10%, squat up 10%.');
  });

  it('shows no invented strength line or sentence when every headline lift stopped', () => {
    const sessions = [
      session(BENCH, '2025-12-23', 100),
      session(SQUAT, '2025-12-23', 100),
      session(PULL_UP, '2026-12-23', 40, { kind: 'added' }),
    ];
    const view = buildStrengthWeightView(
      {
        sessions,
        prefs: [
          { exercise: BENCH, pinOrder: 0, muscle: null },
          { exercise: SQUAT, pinOrder: 1, muscle: null },
          { exercise: PULL_UP, pinOrder: 2, muscle: null },
        ],
        anchor: ANCHOR,
        weights: [
          { date: '2025-12-23', kg: 80 },
          { date: '2026-12-01', kg: 76 },
        ],
      },
      { range: '1Y' },
    );
    const chart = view.chart!;
    expect(view.headlineLifts).toEqual([]);
    expect(view.sentence).toBeNull();
    expect(view.thenNow.map((row) => [row.name, row.fromText, row.toText])).toEqual([
      ['Pull Up', '+40', '+40 kg'],
    ]);
    expect(countTicks(view.thenNow[0].greyPath)).toBe(THEN_NOW_TICKS);
    expect(view.thenNow[0].emberPath).toBe('');
    expect(chart.shadeRects).toEqual([]);
    expect(chart.strength.path).toBe('');
    expect(chart.weight).not.toBeNull();
    expect(chart.aria).toBe(
      'No strength data over the last year. Body weight from 80.0 kg on 23 December to 76.0 kg on 1 December.',
    );
  });

  it('formats signed whole percentages and tick geometry', () => {
    expect(formatSignedWholePercent(0.2014)).toBe('+20%');
    expect(formatSignedWholePercent(-0.036)).toBe('−4%');
    expect(formatSignedWholePercent(0)).toBe('0%');
    expect(thenNowTickPath(0, 1)).toBe('M2.0 2V14');
    expect(countTicks(thenNowTickPath(0, THEN_NOW_TICKS))).toBe(THEN_NOW_TICKS);
    expect(thenNowTickPath(0, THEN_NOW_TICKS).endsWith('M316.0 2V14')).toBe(true);
  });
});

const REAL_CSV = join(__dirname, '../../../.verify/v4/workout_data.csv');
const hasRealCsv = existsSync(REAL_CSV);
const itReal = hasRealCsv ? it : it.skip;

describe('real Strength and weight view (X10)', () => {
  const parsed = hasRealCsv ? parseStrengthCSV(readFileSync(REAL_CSV, 'utf8')) : null;
  const summary = parsed ? summarizeStrength(parsed.sets, 82.6) : null;
  const sessions = summary?.sessions ?? [];
  const anchor = sessions.reduce(
    (latest, item) => (item.date > latest ? item.date : latest),
    '',
  );
  const prefs: LiftPreferences[] = DEFAULT_MAIN_LIFTS.map((exercise, pinOrder) => ({
    exercise,
    pinOrder,
    muscle: null,
  }));
  const view = hasRealCsv
    ? buildStrengthWeightView(
        {
          sessions,
          prefs,
          anchor,
          weights: [
            { date: '2026-10-26', kg: 86 },
            { date: '2026-12-21', kg: 82.6 },
          ],
        },
        { range: '1Y' },
      )
    : null;

  itReal('matches the v4-transform board sample on 26 Oct with the real file', () => {
    expect(view).not.toBeNull();
    const v = view!;
    expect(v.anchor).toBe('2026-12-23');
    expect(v.sentence).toEqual({
      title: 'Lighter, just as strong',
      body: 'Since 26 Oct you lost 3.4 kg and your main lifts stayed level.',
      breakdown: 'Bench up 3%, row up 8%, squat level.',
      aria:
        'Lighter, just as strong. Since 26 Oct you lost 3.4 kg and your main lifts stayed level. Bench up 3%, row up 8%, squat level.',
    });
    expect(v.thenNow.map((row) => [row.name, row.since, row.fromText, row.toText])).toEqual([
      ['Bench Press', 'since May 2023', '21', '91 kg'],
      ['Squat', 'since Nov 2023', '63.5', '140 kg'],
      ['Bent Over Row', 'since May 2023', '50.5', '95.5 kg'],
      ['Pull Up', 'since Mar 2025', '+28.5', '+40.5 kg'],
    ]);
    const chart = v.chart!;
    expect(chart.height).toBe(332);
    expect(chart.strength.subtitle).toBe('up 20% in a year');
    expect(chart.weight!.subtitle).toBe('82.6 kg now');
    expect(chart.weight!.grid.map((grid) => grid.label)).toEqual(['86 kg', '82 kg']);
    expect(chart.weight!.firstWeighLabel!.text).toBe('First weigh-in 26 Oct');
    expect(chart.aria).toBe(
      'Strength up 20% over the last year. Body weight from 86.0 kg on 26 October to 82.6 kg on 21 December.',
    );
    expect(chart.shadeRects).toHaveLength(1);
    const xFirstWeigh =
      2 + (daysBetween('2025-12-23', '2026-10-26') / 365) * 282;
    expect(chart.shadeRects[0].x).toBeCloseTo(xFirstWeigh - 4, 1);
    expect(chart.shadeRects[0].x + chart.shadeRects[0].width).toBeCloseTo(288, 1);
    expect(chart.xLabels[0].label).toBe('Dec');
    expect(chart.xLabels[3].label).toBe('Dec');

    const all = buildStrengthWeightView(
      {
        sessions,
        prefs,
        anchor,
        weights: [
          { date: '2026-10-26', kg: 86 },
          { date: '2026-12-21', kg: 82.6 },
        ],
      },
      { range: 'All' },
    );
    expect(all.strengthLine[0].date).toBe('2023-11-30');
    expect(all.chart!.strength.subtitle).toBe('up 187% since Nov 2023');

    const noWeights = buildStrengthWeightView(
      { sessions, prefs, anchor, weights: [] },
      { range: '1Y' },
    );
    expect(noWeights.chart!.weight).toBeNull();
    expect(noWeights.sentence).toBeNull();
    expect(noWeights.chart!.height).toBe(180);
    expect(addDaysKey(anchor, -90)).toBe('2026-09-24');
    const threeMonths = buildStrengthWeightView(
      { sessions, prefs, anchor, weights: [] },
      { range: '3M' },
    );
    expect(threeMonths.chart!.xLabels[0].label).toBe('Sep');
  });
});
