import { addDaysKey } from '../dates';
import {
  analyzeStrength,
  bestEverFirstReached,
  bestEverFirstReachedSorted,
  bestOf90AtSorted,
  bestOf90AtSortedFromDate,
  evaluateLiftSortedWithMode,
  evaluateLiftWithMode,
  groupLiftSessions,
  sortLiftSessions,
} from '../strength/metrics';
import {
  compressStrengthLine,
  liftStrengthLine,
  liftStrengthLineSorted,
  strengthIndexLine,
  strengthStartLine,
  strengthYearLinesSorted,
} from '../strength/line';
import { median } from '../strength/metrics';
import type { LiftSession } from '../strength/types';

function session(date: string, score: number | null, workout = `${date}T10:00`): LiftSession {
  return {
    exercise: 'Bench Press (Barbell)',
    workout,
    date,
    kind: 'weight',
    score,
    weightKg: 70,
    reps: 9,
    seconds: null,
    sets: 3,
    hardSets: 2,
    bodyKg: null,
  };
}

const benchSessions: LiftSession[] = [
  session('2025-12-23', 78.5),
  session('2026-01-20', 82),
  session('2026-03-25', 84),
  session('2026-07-01', 84.5),
  session('2026-10-04', 90),
  session('2026-11-30', 91),
  session('2026-12-23', 91, '2026-12-23T18:00'),
  session('2026-09-20', null),
];

describe('X13 sorted fast paths preserve strength results', () => {
  it('reads the same 90-day window from a precomputed start date', () => {
    const sorted = sortLiftSessions(benchSessions);
    for (const day of ['2026-03-25', '2026-10-04', '2026-12-23']) {
      expect(bestOf90AtSortedFromDate(sorted, day, addDaysKey(day, -90))).toEqual(
        bestOf90AtSorted(sorted, day),
      );
    }
  });

  it('evaluates a lift identically from sorted sessions', () => {
    const sorted = sortLiftSessions(benchSessions);
    for (const mode of ['year', 'start', 'waiting'] as const) {
      expect(evaluateLiftSortedWithMode(sorted, 'weight', 'Chest', '2026-12-23', mode)).toEqual(
        evaluateLiftWithMode(benchSessions, 'weight', 'Chest', '2026-12-23', mode),
      );
    }
  });

  it('finds the first all-time best identically on sorted input', () => {
    expect(bestEverFirstReachedSorted(sortLiftSessions(benchSessions))).toEqual(
      bestEverFirstReached(benchSessions),
    );
  });

  it('draws the same lift and headline lines from already-sorted sessions', () => {
    const sorted = sortLiftSessions(benchSessions);
    expect(liftStrengthLineSorted(sorted, '2025-12-23', '2026-12-23')).toEqual(
      liftStrengthLine(benchSessions, '2025-12-23', '2026-12-23'),
    );

    const second = {
      ...session('2026-02-10', 100),
      exercise: 'Squat (Barbell)',
    };
    const unsorted = [...benchSessions, second].reverse();
    const map = new Map<string, LiftSession[]>([
      ['Bench Press (Barbell)', unsorted.filter((row) => row.exercise === 'Bench Press (Barbell)')],
      ['Squat (Barbell)', unsorted.filter((row) => row.exercise === 'Squat (Barbell)')],
    ]);
    const sortedMap = new Map<string, LiftSession[]>();
    for (const [name, rows] of map) sortedMap.set(name, sortLiftSessions(rows));
    const options = {
      headlineLifts: ['Bench Press (Barbell)', 'Squat (Barbell)'],
      anchor: '2026-12-23',
    };
    expect(
      strengthIndexLine({ ...options, sessionsByExercise: sortedMap, range: '1Y', assumeSorted: true }),
    ).toEqual(strengthIndexLine({ ...options, sessionsByExercise: map, range: '1Y' }));
    expect(
      strengthStartLine({ ...options, sessionsByExercise: sortedMap, assumeSorted: true }),
    ).toEqual(strengthStartLine({ ...options, sessionsByExercise: map }));
  });

  it('reuses the same sorted session groups from analysis', () => {
    const summary = {
      kinds: { 'Bench Press (Barbell)': 'weight' as const },
      sessions: benchSessions,
    };
    const analysis = analyzeStrength(summary, {
      anchor: '2026-12-23',
      prefs: [{ exercise: 'Bench Press (Barbell)', pinOrder: 0, muscle: null }],
    });
    const expected = groupLiftSessions(benchSessions);
    expect([...analysis.sessionsByExercise.keys()]).toEqual([...expected.keys()]);
    expect(analysis.sessionsByExercise.get('Bench Press (Barbell)')).toEqual(
      expected.get('Bench Press (Barbell)'),
    );
  });
});

describe('X13 linear daily windows match the direct 90-day scan', () => {
  function dailyLineNaive(sorted: LiftSession[], start: string, end: string) {
    const daily: { date: string; value: number | null }[] = [];
    for (let day = start; day <= end; day = addDaysKey(day, 1)) {
      const best = bestOf90AtSortedFromDate(sorted, day, addDaysKey(day, -90));
      daily.push({ date: day, value: best ? (best.score as number) : null });
    }
    return compressStrengthLine(daily);
  }

  const rows: LiftSession[] = [
    session('2025-11-01', 70),
    session('2025-12-23', 80),
    session('2025-12-23', 80.0000000005, '2025-12-23T12:00'),
    session('2026-02-11', 85),
    session('2026-02-12', null),
    session('2026-04-20', 90),
    session('2026-08-15', 90),
    session('2026-09-01', 0),
    session('2026-11-10', 92),
  ];

  it('keeps ties, gaps and long breaks identical to direct scans', () => {
    const sorted = sortLiftSessions(rows);
    expect(liftStrengthLineSorted(sorted, '2025-10-15', '2026-11-20')).toEqual(
      dailyLineNaive(sorted, '2025-10-15', '2026-11-20'),
    );
  });

  it('matches direct index and start lines over the same range', () => {
    const bench = sortLiftSessions(rows);
    const squat = sortLiftSessions([
      { ...session('2025-11-05', 100), exercise: 'Squat (Barbell)' },
      { ...session('2026-03-05', 110), exercise: 'Squat (Barbell)' },
      { ...session('2026-10-01', 120), exercise: 'Squat (Barbell)' },
    ]);
    const map = new Map<string, LiftSession[]>([
      ['Bench Press (Barbell)', bench],
      ['Squat (Barbell)', squat],
    ]);
    const names = ['Bench Press (Barbell)', 'Squat (Barbell)'];
    const anchor = '2026-11-20';
    const start = '2025-11-20';
    const baselines = [bench, squat].map((list) => bestOf90AtSorted(list, start));
    const daily: { date: string; value: number | null }[] = [];
    for (let day = start; day <= anchor; day = addDaysKey(day, 1)) {
      const from = addDaysKey(day, -90);
      const values: number[] = [];
      let hasGap = false;
      for (let i = 0; i < 2; i++) {
        const base = baselines[i];
        const current = bestOf90AtSortedFromDate(i === 0 ? bench : squat, day, from);
        if (!base || !current) {
          hasGap = true;
          break;
        }
        values.push((current.score as number) / (base.score as number) - 1);
      }
      daily.push({ date: day, value: hasGap ? null : median(values) });
    }
    const expected = compressStrengthLine(daily);
    const actual = strengthIndexLine({
      sessionsByExercise: map,
      headlineLifts: names,
      range: '1Y',
      anchor,
      assumeSorted: true,
    });
    expect(actual).toEqual(expected);
    expect(
      strengthStartLine({
        sessionsByExercise: map,
        headlineLifts: names,
        anchor,
        assumeSorted: true,
      }).length,
    ).toBeGreaterThan(0);
  });

  it('shares daily windows for main lines and the index over the last year', () => {
    const bench = sortLiftSessions(rows);
    const squat = sortLiftSessions([
      { ...session('2025-11-05', 100), exercise: 'Squat (Barbell)' },
      { ...session('2026-03-05', 110), exercise: 'Squat (Barbell)' },
      { ...session('2026-10-01', 120), exercise: 'Squat (Barbell)' },
    ]);
    const map = new Map<string, LiftSession[]>([
      ['Bench Press (Barbell)', bench],
      ['Squat (Barbell)', squat],
    ]);
    const anchor = '2026-11-20';
    const start = addDaysKey(anchor, -365);
    const combined = strengthYearLinesSorted({
      sessionsByExercise: map,
      mainLifts: ['Bench Press (Barbell)', 'Squat (Barbell)'],
      headlineLifts: ['Bench Press (Barbell)', 'Squat (Barbell)'],
      anchor,
    });
    expect(combined.mainLines.get('Bench Press (Barbell)')).toEqual(
      liftStrengthLineSorted(bench, start, anchor),
    );
    expect(combined.mainLines.get('Squat (Barbell)')).toEqual(
      liftStrengthLineSorted(squat, start, anchor),
    );
    expect(combined.indexLine).toEqual(
      strengthIndexLine({
        sessionsByExercise: map,
        headlineLifts: ['Bench Press (Barbell)', 'Squat (Barbell)'],
        range: '1Y',
        anchor,
        assumeSorted: true,
      }),
    );
  });

});
