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
  liftStrengthLine,
  liftStrengthLineSorted,
  strengthIndexLine,
  strengthStartLine,
} from '../strength/line';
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
