import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { addDaysKey } from '../dates';
import { parseStrengthCSV } from '../strength/parse';
import { classifyLifts, summarizeStrength } from '../strength/score';
import {
  analyzeStrength,
  bestEver,
  bestEverFirstReached,
  bestOf90At,
  classifyStrengthChange,
  evaluateLift,
  findNewBests,
  first90Days,
  groupLiftSessions,
  headlineChange,
  heaviestForReps,
  isAtBestEver,
  latestWorkoutDate,
  median,
  resolveMainLifts,
  selectHeadlineLifts,
  sortLiftSessions,
} from '../strength/metrics';
import {
  compressStrengthLine,
  firstHeadlineLineDate,
  liftStrengthLine,
  lineValueOnDate,
  rangeStartDate,
  strengthIndexLine,
} from '../strength/line';
import {
  MUSCLE_GROUPS,
  MUSCLE_NAMES,
  defaultMuscleForExercise,
  muscleForExercise,
  muscleOverridesFromPrefs,
} from '../strength/muscles';
import { buildTrainingLoad } from '../strength/load';
import {
  buildStrengthWeightSentence,
  sentenceTitle,
  strengthDirectionForChange,
  weightDirectionForChange,
} from '../strength/sentence';
import type { LiftKind, LiftSession, WorkoutSet } from '../strength/types';

function makeSession(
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

function roundHalfEven1(value: number): number {
  const scaled = value * 10;
  const floor = Math.floor(scaled);
  const fraction = scaled - floor;
  if (Math.abs(fraction - 0.5) <= 1e-9) {
    return (floor % 2 === 0 ? floor : floor + 1) / 10;
  }
  return Math.round(scaled) / 10;
}

function makeSet(overrides: Partial<WorkoutSet> = {}): WorkoutSet {
  return {
    workout: '2026-12-21T08:00',
    workoutTitle: '',
    ended: null,
    date: '2026-12-21',
    exercise: 'Bench Press (Barbell)',
    setIndex: 0,
    setType: 'normal',
    weightKg: 60,
    reps: 8,
    seconds: null,
    distanceKm: null,
    rpe: null,
    note: '',
    ...overrides,
  };
}

const DESIGN_MUSCLES = join(__dirname, '../../../design/v4-muscles.json');

describe('muscles and dynamic main lifts (X5)', () => {
  it('bundles the v4-muscles map exactly and resolves overrides', () => {
    const design = JSON.parse(readFileSync(DESIGN_MUSCLES, 'utf8'));
    expect(MUSCLE_GROUPS).toEqual(design);
    expect(MUSCLE_NAMES).toEqual([
      'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps',
      'Forearms', 'Quads', 'Hamstrings', 'Hips', 'Calves', 'Abs',
    ]);
    expect(MUSCLE_NAMES).not.toContain('Not counted');

    expect(defaultMuscleForExercise('Bench Press (Barbell)')).toBe('Chest');
    expect(defaultMuscleForExercise('Squat (Barbell)')).toBe('Quads');
    expect(defaultMuscleForExercise('Pull Up (Weighted)')).toBe('Back');
    expect(defaultMuscleForExercise('Stretching')).toBe('Not counted');
    expect(defaultMuscleForExercise('Mystery Lift')).toBe('Not set');

    expect(muscleForExercise('Bench Press (Barbell)')).toBe('Chest');
    expect(muscleForExercise('Bench Press (Barbell)', { 'Bench Press (Barbell)': null })).toBe('Chest');
    expect(muscleForExercise('Bench Press (Barbell)', { 'Bench Press (Barbell)': 'Shoulders' })).toBe('Shoulders');
    expect(muscleForExercise('Bench Press (Barbell)', { 'Bench Press (Barbell)': "Don't count" })).toBe('Not counted');
    expect(muscleForExercise('Bench Press (Barbell)', { 'Bench Press (Barbell)': '   ' })).toBe('Chest');
    expect(muscleForExercise('Mystery Lift', { 'Mystery Lift': 'Back' })).toBe('Back');
    expect(muscleForExercise('Mystery Lift')).toBe('Not set');

    expect(
      muscleOverridesFromPrefs([
        { exercise: 'Bench Press (Barbell)', pinOrder: 0, muscle: 'Back' },
        { exercise: 'Squat (Barbell)', pinOrder: 1, muscle: null },
      ]),
    ).toEqual({ 'Bench Press (Barbell)': 'Back' });
  });

  it('never leaks inherited names and keeps __proto__ through classification, analysis and overrides', () => {
    for (const name of ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__']) {
      expect(defaultMuscleForExercise(name)).toBe('Not set');
      expect(muscleForExercise(name)).toBe('Not set');
    }
    expect(muscleForExercise('constructor', { constructor: 'Back' })).toBe('Back');
    expect(muscleForExercise('__proto__', { ['__proto__']: 'Back' })).toBe('Back');

    const sets: WorkoutSet[] = [
      makeSet({ exercise: '__proto__', date: '2026-12-14', workout: '2026-12-14T08:00' }),
      makeSet({ exercise: 'constructor', date: '2026-12-14', workout: '2026-12-14T08:00' }),
      makeSet({ exercise: 'Mystery Lift', date: '2026-12-14', workout: '2026-12-14T08:00' }),
    ];
    const kinds = classifyLifts(sets);
    expect(Object.keys(kinds).sort()).toEqual(['Mystery Lift', '__proto__', 'constructor']);
    expect(Object.prototype.hasOwnProperty.call(kinds, '__proto__')).toBe(true);
    expect(kinds['__proto__']).toBe('weight');
    expect(kinds.constructor).toBe('weight');
    expect(kinds['Mystery Lift']).toBe('weight');

    const summary = summarizeStrength(sets, 82.6);
    expect(Object.keys(summary.kinds).sort()).toEqual(Object.keys(kinds).sort());
    expect(summary.sessions).toHaveLength(3);

    const prefs = [
      { exercise: '__proto__', pinOrder: 0, muscle: 'Back' },
      { exercise: 'constructor', pinOrder: 1, muscle: 'Chest' },
    ];
    const overrides = muscleOverridesFromPrefs(prefs);
    expect(Object.prototype.hasOwnProperty.call(overrides, '__proto__')).toBe(true);
    expect(overrides['__proto__']).toBe('Back');
    expect(overrides.constructor).toBe('Chest');

    const analysis = analyzeStrength(summary, { anchor: '2026-12-14', prefs });
    expect(analysis.lifts.map((lift) => lift.exercise).sort()).toEqual([
      'Mystery Lift',
      '__proto__',
      'constructor',
    ]);
    expect(analysis.lifts.find((lift) => lift.exercise === '__proto__')?.muscle).toBe('Back');
    expect(analysis.lifts.find((lift) => lift.exercise === 'constructor')?.muscle).toBe('Chest');
    expect(analysis.lifts.find((lift) => lift.exercise === 'Mystery Lift')?.muscle).toBe('Not set');
    expect(analysis.mainLifts).toEqual(['__proto__', 'constructor']);

    const load = buildTrainingLoad(summary.sessions, { anchor: '2026-12-23', prefs })!;
    expect(load.byMuscle.Back).toBeCloseTo(1 / 4, 12);
    expect(load.byMuscle.Chest).toBeCloseTo(1 / 4, 12);
    expect(load.byMuscle['Not set']).toBeCloseTo(1 / 4, 12);
  });

  it('resolves main lifts from prefs in pin order and does not hardcode the seeded four', () => {
    expect(resolveMainLifts()).toEqual([
      'Bench Press (Barbell)',
      'Squat (Barbell)',
      'Bent Over Row (Barbell)',
      'Pull Up (Weighted)',
    ]);
    expect(resolveMainLifts([])).toEqual([]);
    expect(
      resolveMainLifts([
        { exercise: 'Third', pinOrder: 2, muscle: null },
        { exercise: 'Not pinned', pinOrder: null, muscle: null },
        { exercise: 'Second', pinOrder: 1, muscle: null },
        { exercise: 'First', pinOrder: 0, muscle: null },
        { exercise: 'First', pinOrder: 3, muscle: null },
      ]),
    ).toEqual(['First', 'Second', 'Third']);
    expect(
      resolveMainLifts(
        Array.from({ length: 7 }, (_, index) => ({
          exercise: `Pin ${index}`,
          pinOrder: index,
          muscle: null,
        })),
      ),
    ).toEqual(['Pin 0', 'Pin 1', 'Pin 2', 'Pin 3', 'Pin 4', 'Pin 5']);
  });

  it('uses custom main lifts, muscle overrides and kind filters in analyzeStrength', () => {
    const anchor = '2026-12-23';
    const yearDate = '2025-12-23';
    const sessions: LiftSession[] = [
      makeSession('Bench Press (Barbell)', yearDate, 100),
      makeSession('Bench Press (Barbell)', anchor, 110),
      makeSession('Squat (Barbell)', yearDate, 100),
      makeSession('Squat (Barbell)', anchor, 130),
      makeSession('Lateral Raise (Cable)', yearDate, 100),
      makeSession('Lateral Raise (Cable)', anchor, 140),
      makeSession('Pull Up (Weighted)', yearDate, 100, { kind: 'added' }),
      makeSession('Pull Up (Weighted)', anchor, 150, { kind: 'added' }),
    ];
    const summary = {
      kinds: {
        'Bench Press (Barbell)': 'weight' as const,
        'Squat (Barbell)': 'weight' as const,
        'Lateral Raise (Cable)': 'weight' as const,
        'Pull Up (Weighted)': 'added' as const,
      },
      sessions,
    };
    const prefs = [
      { exercise: 'Lateral Raise (Cable)', pinOrder: 0, muscle: null },
      { exercise: 'Bench Press (Barbell)', pinOrder: 1, muscle: 'Back' },
      { exercise: 'Pull Up (Weighted)', pinOrder: 2, muscle: null },
      { exercise: 'Squat (Barbell)', pinOrder: null, muscle: null },
    ];
    const result = analyzeStrength(summary, { anchor, prefs });
    expect(result.mainLifts).toEqual([
      'Lateral Raise (Cable)',
      'Bench Press (Barbell)',
      'Pull Up (Weighted)',
    ]);
    expect(result.headlineLifts).toEqual(['Lateral Raise (Cable)', 'Bench Press (Barbell)']);
    expect(result.headline).toBeCloseTo((0.4 + 0.1) / 2, 12);
    expect(result.lifts.find((lift) => lift.exercise === 'Bench Press (Barbell)')?.muscle).toBe('Back');
    expect(result.lifts.find((lift) => lift.exercise === 'Squat (Barbell)')?.muscle).toBe('Quads');
    expect(result.lifts.find((lift) => lift.exercise === 'Pull Up (Weighted)')?.status).toBe('up');
  });
});

describe('best of 90 days, first 90, best ever and boundaries (X5)', () => {
  it('uses a strict lower boundary and inclusive upper day, with ties going to the latest set', () => {
    const anchor = '2025-04-01';
    expect(addDaysKey(anchor, -90)).toBe('2025-01-01');
    const sessions = sortLiftSessions([
      makeSession('Lift', '2025-01-01', 500),
      makeSession('Lift', '2025-01-02', 100),
      makeSession('Lift', '2025-04-01', 200),
      makeSession('Lift', '2025-04-02', 999),
    ]);
    expect(bestOf90At(sessions, anchor)?.score).toBe(200);
    expect(bestOf90At(sessions, '2025-04-02')?.score).toBe(999);
    expect(bestOf90At(sessions, '2025-04-01')?.date).toBe('2025-04-01');

    const tieSessions = sortLiftSessions([
      makeSession('Tie', '2025-02-01', 100),
      makeSession('Tie', '2025-03-01', 100, { workout: '2025-03-01T08:00' }),
      makeSession('Tie', '2025-03-01', 100, { workout: '2025-03-01T20:00' }),
    ]);
    const tied = bestOf90At(tieSessions, '2025-03-02');
    expect(tied?.date).toBe('2025-03-01');
    expect(tied?.workout).toBe('2025-03-01T20:00');

    const zeroAndNull = sortLiftSessions([
      makeSession('None', '2025-03-01', null),
      makeSession('None', '2025-03-02', 0),
    ]);
    expect(bestOf90At(zeroAndNull, '2025-03-03')).toBeNull();
  });

  it('finds first 90-day best including both the first day and day 89 only', () => {
    const first = '2025-01-01';
    expect(addDaysKey(first, 89)).toBe('2025-03-31');
    const sessions = sortLiftSessions([
      makeSession('Lift', first, null),
      makeSession('Lift', addDaysKey(first, 89), 100),
      makeSession('Lift', addDaysKey(first, 90), 500),
    ]);
    const fallbackFirst = bestOf90At(sessions, addDaysKey(first, 89));
    expect(fallbackFirst?.score).toBe(100);
    expect(first90Days(sessions)?.score).toBe(100);
    expect(first90Days(sessions)?.date).toBe('2025-03-31');

    const laterOnly = sortLiftSessions([
      makeSession('Later', '2025-01-01', 10),
      makeSession('Later', '2025-04-01', 100),
    ]);
    expect(first90Days(laterOnly)?.score).toBe(10);
  });

  it('finds best ever with latest ties and first-reached records only after an earlier result', () => {
    const tied = [
      makeSession('Tie', '2025-01-01', 100),
      makeSession('Tie', '2025-03-01', 100),
    ];
    expect(bestEver(tied)?.date).toBe('2025-03-01');
    expect(bestEverFirstReached(tied)).toBeNull();

    const improved = [
      makeSession('Lift', '2025-01-01', 100),
      makeSession('Lift', '2025-02-01', 120),
      makeSession('Lift', '2025-03-01', 120),
    ];
    expect(bestEver(improved)?.date).toBe('2025-03-01');
    expect(bestEverFirstReached(improved)?.date).toBe('2025-02-01');
    expect(bestEverFirstReached(improved)?.score).toBe(120);
  });

  it('classifies year changes with inclusive 2.5% level boundaries', () => {
    expect(classifyStrengthChange(-0.0251)).toBe('down');
    expect(classifyStrengthChange(-0.025)).toBe('level');
    expect(classifyStrengthChange(0)).toBe('level');
    expect(classifyStrengthChange(0.025)).toBe('level');
    expect(classifyStrengthChange(0.0251)).toBe('up');
    expect(classifyStrengthChange(102.5 / 100 - 1)).toBe('level');
    expect(classifyStrengthChange(97.5 / 100 - 1)).toBe('level');
  });

  it('evaluates stopped, new, up, level, down and the orange best-ever dot', () => {
    const anchor = '2026-12-23';
    const yearDate = addDaysKey(anchor, -365);
    expect(yearDate).toBe('2025-12-23');

    const stoppedSessions = [
      makeSession('Stopped', '2025-12-01', 90),
      makeSession('Stopped', anchor, null, { kind: 'weight' }),
    ];
    const stopped = evaluateLift(stoppedSessions, 'weight', 'Chest', anchor)!;
    expect(stopped.status).toBe('stopped');
    expect(stopped.change).toBeNull();
    expect(stopped.now).toBeNull();
    expect(stopped.yearAgo?.score).toBe(90);
    expect(stopped.ever?.score).toBe(90);
    expect(stopped.atBestEver).toBe(false);

    const newSessions = [
      makeSession('New', '2025-06-01', 50),
      makeSession('New', addDaysKey(anchor, -10), 100),
    ];
    const fresh = evaluateLift(newSessions, 'weight', 'Chest', anchor)!;
    expect(fresh.status).toBe('new');
    expect(fresh.change).toBeNull();
    expect(fresh.yearAgo).toBeNull();
    expect(fresh.now?.score).toBe(100);
    expect(fresh.atBestEver).toBe(true);

    const up = evaluateLift(
      [makeSession('Up', yearDate, 100), makeSession('Up', anchor, 110)],
      'weight',
      'Chest',
      anchor,
    )!;
    expect(up.status).toBe('up');
    expect(up.change).toBeCloseTo(0.1, 12);
    expect(up.atBestEver).toBe(true);

    const level = evaluateLift(
      [makeSession('Level', yearDate, 100), makeSession('Level', anchor, 102.5)],
      'weight',
      'Chest',
      anchor,
    )!;
    expect(level.status).toBe('level');
    expect(level.change).toBeCloseTo(0.025, 12);

    const down = evaluateLift(
      [makeSession('Down', yearDate, 100), makeSession('Down', anchor, 90)],
      'weight',
      'Chest',
      anchor,
    )!;
    expect(down.status).toBe('down');
    expect(down.change).toBeCloseTo(-0.1, 12);

    const oldBest = evaluateLift(
      [
        makeSession('Past', '2025-06-01', 200),
        makeSession('Past', yearDate, 100),
        makeSession('Past', anchor, 120),
      ],
      'weight',
      'Chest',
      anchor,
    )!;
    expect(oldBest.status).toBe('up');
    expect(oldBest.ever?.score).toBe(200);
    expect(oldBest.atBestEver).toBe(false);
    expect(isAtBestEver(oldBest.now, oldBest.ever)).toBe(false);
  });

  it('uses 365 days ago with the same strict 90-day window', () => {
    const anchor = '2026-12-23';
    const yearDate = addDaysKey(anchor, -365);
    const lower = addDaysKey(yearDate, -90);
    const onlyAtLower = [
      makeSession('Boundary', lower, 100),
      makeSession('Boundary', anchor, 100),
    ];
    const metric = evaluateLift(onlyAtLower, 'weight', 'Chest', anchor)!;
    expect(metric.yearAgo).toBeNull();
    expect(metric.status).toBe('new');

    const justInside = [
      makeSession('Boundary', addDaysKey(lower, 1), 100),
      makeSession('Boundary', anchor, 100),
    ];
    expect(evaluateLift(justInside, 'weight', 'Chest', anchor)!.status).toBe('level');
  });
});

describe('headline and new bests (X5)', () => {
  function metric(
    exercise: string,
    kind: LiftKind,
    change: number | null,
    status: 'up' | 'level' | 'down' | 'new' | 'stopped' = 'up',
  ) {
    return {
      exercise,
      kind,
      muscle: 'Chest',
      sessions: 5,
      firstDate: '2025-01-01',
      lastDate: '2026-12-23',
      status,
      change,
      now: null,
      yearAgo: null,
      ever: null,
      first90: null,
      atBestEver: false,
    };
  }

  it('takes the median change of main lifts of kind weight with both numbers only', () => {
    const lifts = [
      metric('A', 'weight', 0.1),
      metric('B', 'weight', 0.2),
      metric('C', 'weight', 0.3),
      metric('Added', 'added', 0.9),
      metric('Reps', 'reps', 0.5),
      metric('Time', 'time', 0.4),
      metric('Missing', 'weight', null, 'new'),
      metric('Stopped', 'weight', null, 'stopped'),
    ];
    expect(headlineChange(lifts, ['A', 'B'])).toBeCloseTo(0.15, 12);
    expect(headlineChange(lifts, ['A'])).toBe(0.1);
    expect(headlineChange(lifts, ['Added', 'Reps', 'Missing', 'Stopped'])).toBeNull();
    expect(headlineChange(lifts, ['A', 'B', 'C'])).toBe(0.2);
    expect(headlineChange([...lifts, metric('D', 'weight', 0.4)], ['A', 'B', 'C', 'D'])).toBeCloseTo(0.25, 12);
    expect(selectHeadlineLifts(lifts, ['A', 'B', 'Added', 'A']).map((l) => l.exercise)).toEqual(['A', 'B']);
    expect(median([0.3, 0.1, 0.2])).toBe(0.2);
    expect(median([0.4, 0.1])).toBeCloseTo(0.25, 12);
  });

  it('finds new bests only for 5+ workouts, strict 90-day reach and earlier result beaten', () => {
    const anchor = '2026-12-23';
    const last90Start = addDaysKey(anchor, -90);
    const inside = addDaysKey(anchor, -89);
    const sessionsByExercise = new Map<string, LiftSession[]>();

    const add = (exercise: string, datesAndScores: [string, number][], kind: LiftKind = 'weight') => {
      sessionsByExercise.set(
        exercise,
        datesAndScores.map(([date, score], index) =>
          makeSession(exercise, date, score, {
            kind,
            workout: `${date}T${String(8 + index).padStart(2, '0')}:00`,
          }),
        ),
      );
    };

    add('Outside Boundary', [
      ['2026-01-01', 50],
      ['2026-02-01', 60],
      ['2026-03-01', 70],
      ['2026-04-01', 80],
      [last90Start, 100],
    ]);
    add('Too Few', [
      ['2026-01-01', 50],
      ['2026-02-01', 60],
      ['2026-03-01', 70],
      [inside, 100],
    ]);
    add('Already Max', [
      ['2026-01-01', 100],
      ['2026-02-01', 90],
      ['2026-03-01', 90],
      ['2026-04-01', 90],
      [inside, 100],
    ]);
    add('Tied Not First', [
      ['2025-01-01', 50],
      ['2025-02-01', 100],
      ['2025-03-01', 100],
      ['2025-04-01', 100],
      [inside, 100],
    ]);
    add('Non Main', [
      ['2026-01-01', 10],
      ['2026-02-01', 20],
      ['2026-03-01', 30],
      [inside, 100],
      ['2026-12-01', 120],
      ['2026-12-02', 120],
    ]);
    add('Main Fewer Workouts', [
      ['2026-01-01', 10],
      ['2026-02-01', 20],
      ['2026-03-01', 30],
      [inside, 100],
      ['2026-12-01', 120],
    ]);
    add('Main More Workouts', [
      ['2026-01-01', 10],
      ['2026-01-15', 15],
      ['2026-02-01', 20],
      ['2026-03-01', 30],
      [inside, 100],
      ['2026-12-01', 120],
    ], 'added');
    add('Tied Later', [
      ['2026-01-01', 10],
      ['2026-02-01', 20],
      ['2026-03-01', 30],
      ['2026-04-01', 40],
      ['2026-04-15', 110],
      [inside, 110],
    ], 'reps');

    const rows = findNewBests(
      sessionsByExercise,
      ['Main Fewer Workouts', 'Main More Workouts'],
      anchor,
    );
    expect(rows.map((row) => row.exercise)).toEqual([
      'Main More Workouts',
      'Main Fewer Workouts',
      'Non Main',
    ]);
    expect(rows.find((row) => row.exercise === 'Main More Workouts')?.isMain).toBe(true);
    expect(rows.find((row) => row.exercise === 'Main More Workouts')?.sessions).toBe(6);
    expect(rows.find((row) => row.exercise === 'Main More Workouts')?.kind).toBe('added');
    expect(rows.find((row) => row.exercise === 'Non Main')?.date).toBe('2026-12-01');
    expect(rows.find((row) => row.exercise === 'Non Main')?.score).toBe(120);
    expect(rows.some((row) => row.exercise === 'Outside Boundary')).toBe(false);
    expect(rows.some((row) => row.exercise === 'Too Few')).toBe(false);
    expect(rows.some((row) => row.exercise === 'Already Max')).toBe(false);
    expect(rows.some((row) => row.exercise === 'Tied Not First')).toBe(false);
    expect(rows.some((row) => row.exercise === 'Tied Later')).toBe(false);

    // A later tie does not move the first-reached date of a qualifying improvement.
    const tiedAfter = new Map<string, LiftSession[]>();
    add('Lift', [
      ['2026-01-01', 10],
      ['2026-01-02', 20],
      ['2026-01-03', 30],
      ['2026-01-04', 40],
      ['2026-12-01', 100],
      ['2026-12-02', 100],
    ]);
    tiedAfter.set('Lift', sessionsByExercise.get('Lift')!);
    const tiedRows = findNewBests(tiedAfter, [], anchor);
    expect(tiedRows).toHaveLength(1);
    expect(tiedRows[0].date).toBe('2026-12-01');
    expect(tiedRows[0].score).toBe(100);
  });
});

describe('strength lines and gaps (X5)', () => {
  it('compresses daily points to corners, endpoints and gap edges without rounding', () => {
    const points = ['01', '02', '03', '04', '05'].map((day, index) => ({
      date: `2025-01-${day}`,
      value: [10, 10, 20, 20, 20][index],
    }));
    expect(compressStrengthLine(points)).toEqual([
      { date: '2025-01-01', value: 10 },
      { date: '2025-01-02', value: 10 },
      { date: '2025-01-03', value: 20 },
      { date: '2025-01-05', value: 20 },
    ]);

    const gapPoints = [
      { date: '2025-01-01', value: null },
      { date: '2025-01-02', value: null },
      { date: '2025-01-03', value: 5 },
      { date: '2025-01-04', value: 5 },
      { date: '2025-01-05', value: null },
    ];
    const compressed = compressStrengthLine(gapPoints);
    expect(compressed).toEqual([
      { date: '2025-01-01', value: null },
      { date: '2025-01-02', value: null },
      { date: '2025-01-03', value: 5 },
      { date: '2025-01-04', value: 5 },
      { date: '2025-01-05', value: null },
    ]);
    expect(lineValueOnDate(compressed, '2024-12-31')).toBeNull();
    expect(lineValueOnDate(compressed, '2025-01-02')).toBeNull();
    expect(lineValueOnDate(compressed, '2025-01-03')).toBe(5);
    expect(lineValueOnDate(compressed, '2025-01-05')).toBeNull();

    const noisy = compressStrengthLine([
      { date: '2025-01-01', value: 51.8 },
      { date: '2025-01-02', value: 51.800000000000004 },
      { date: '2025-01-03', value: 1 / 3 },
    ]);
    expect(noisy).toEqual([
      { date: '2025-01-01', value: 51.8 },
      { date: '2025-01-02', value: 51.800000000000004 },
      { date: '2025-01-03', value: 1 / 3 },
    ]);
  });

  it('builds a lift line with a long-break gap and raw score precision', () => {
    const sessions = [
      makeSession('Lift', '2025-01-10', 100 / 3),
      makeSession('Lift', '2025-05-01', 120),
    ];
    const line = liftStrengthLine(sessions, '2025-01-01', '2025-05-05');
    expect(lineValueOnDate(line, '2025-01-09')).toBeNull();
    expect(lineValueOnDate(line, '2025-01-10')).toBe(100 / 3);
    expect(lineValueOnDate(line, '2025-04-09')).toBe(100 / 3);
    expect(lineValueOnDate(line, '2025-04-10')).toBeNull();
    expect(lineValueOnDate(line, '2025-04-30')).toBeNull();
    expect(lineValueOnDate(line, '2025-05-01')).toBe(120);
    expect(lineValueOnDate(line, '2025-05-05')).toBe(120);
    expect(line.some((point) => point.date === '2025-04-10' && point.value === null)).toBe(true);
  });

  it('builds index lines from each range first day and starts All when every lift has a value', () => {
    expect(rangeStartDate('2026-01-10', '3M')).toBe(addDaysKey('2026-01-10', -90));
    expect(rangeStartDate('2026-01-10', '1Y')).toBe(addDaysKey('2026-01-10', -365));
    expect(rangeStartDate('2026-01-10', 'All')).toBeNull();

    const anchor = '2026-01-10';
    const rangeStart = addDaysKey(anchor, -365);
    const sessionsByExercise = new Map<string, LiftSession[]>([
      [
        'A',
        sortLiftSessions([
          makeSession('A', rangeStart, 100),
          makeSession('A', '2025-02-01', 110),
          makeSession('A', '2025-02-10', 120),
          makeSession('A', '2025-05-25', 140),
        ]),
      ],
      [
        'B',
        sortLiftSessions([
          makeSession('B', rangeStart, 200),
          makeSession('B', '2025-02-01', 220),
          makeSession('B', '2025-06-01', 240),
        ]),
      ],
    ]);
    const line = strengthIndexLine({
      sessionsByExercise,
      headlineLifts: ['A', 'B'],
      range: '1Y',
      anchor,
    });
    expect(line[0]).toEqual({ date: rangeStart, value: 0 });
    expect(lineValueOnDate(line, rangeStart)).toBe(0);
    expect(lineValueOnDate(line, '2025-02-01')).toBeCloseTo(0.1, 12);
    expect(lineValueOnDate(line, '2025-02-10')).toBeCloseTo(0.15, 12);
    expect(lineValueOnDate(line, '2025-05-10')).toBeNull();
    expect(lineValueOnDate(line, '2025-06-01')).toBeCloseTo(0.3, 12);

    const allMap = new Map<string, LiftSession[]>([
      ['A', sortLiftSessions([makeSession('A', '2025-01-01', 100)])],
      ['B', sortLiftSessions([makeSession('B', '2025-01-20', 200)])],
    ]);
    expect(firstHeadlineLineDate(allMap, ['A', 'B'], '2025-02-15')).toBe('2025-01-20');
    const allLine = strengthIndexLine({
      sessionsByExercise: allMap,
      headlineLifts: ['A', 'B'],
      range: 'All',
      anchor: '2025-02-15',
    });
    expect(allLine[0]).toEqual({ date: '2025-01-20', value: 0 });
    expect(lineValueOnDate(allLine, '2025-02-01')).toBe(0);

    expect(strengthIndexLine({ sessionsByExercise, headlineLifts: [], range: 'All', anchor })).toEqual([]);
    expect(firstHeadlineLineDate(new Map(), ['A'], anchor)).toBeNull();
    const noBaseline = new Map<string, LiftSession[]>([
      ['A', sortLiftSessions([makeSession('A', '2025-06-01', 100)])],
    ]);
    const missingBaseline = strengthIndexLine({
      sessionsByExercise: noBaseline,
      headlineLifts: ['A'],
      range: '1Y',
      anchor,
    });
    expect(lineValueOnDate(missingBaseline, '2025-06-01')).toBeNull();
  });
});

describe('heaviest for reps (X5)', () => {
  it('uses working sets, max weight, fewer reps on weight ties and weight tiles', () => {
    const sets: WorkoutSet[] = [
      makeSet({ date: '2025-01-01', setType: 'warmup', weightKg: 100, reps: 5 }),
      makeSet({ date: '2025-01-02', weightKg: 60, reps: 10 }),
      makeSet({ date: '2025-01-03', weightKg: 70, reps: 8, setType: 'failure' }),
      makeSet({ date: '2025-01-04', weightKg: 75, reps: 5, setType: 'dropset' }),
      makeSet({ date: '2025-01-05', weightKg: 75, reps: 4 }),
      makeSet({ date: '2025-01-06', weightKg: 70, reps: 12 }),
      makeSet({ date: '2025-01-07', weightKg: null, reps: 6 }),
      makeSet({ date: '2025-01-08', weightKg: 0, reps: 6 }),
      makeSet({ date: '2025-01-09', weightKg: 80, reps: 1 }),
      makeSet({ date: '2025-01-10', exercise: 'Stretching', weightKg: 200, reps: 5 }),
    ];
    const tiles = heaviestForReps(sets, 'Bench Press (Barbell)', 'weight');
    expect(tiles.map((tile) => [tile.targetReps, tile.weightKg, tile.reps, tile.date])).toEqual([
      [1, 80, 1, '2025-01-09'],
      [3, 75, 4, '2025-01-05'],
      [5, 75, 5, '2025-01-04'],
      [8, 70, 8, '2025-01-03'],
      [10, 70, 12, '2025-01-06'],
      [12, 70, 12, '2025-01-06'],
    ]);

    const fewSets = [
      makeSet({ date: '2025-01-01', weightKg: 50, reps: 2 }),
      makeSet({ date: '2025-01-02', weightKg: 50, reps: 5 }),
      makeSet({ date: '2025-01-03', weightKg: 50, reps: 5 }),
    ];
    expect(heaviestForReps(fewSets, 'Bench Press (Barbell)', 'weight')).toEqual([
      { targetReps: 1, weightKg: 50, reps: 2, date: '2025-01-01', workout: '2026-12-21T08:00' },
      { targetReps: 3, weightKg: 50, reps: 5, date: '2025-01-03', workout: '2026-12-21T08:00' },
      { targetReps: 5, weightKg: 50, reps: 5, date: '2025-01-03', workout: '2026-12-21T08:00' },
    ]);
  });

  it('uses added tiles, counts blank added weight as zero and skips reps/time cards', () => {
    const exercise = 'Pull Up (Weighted)';
    const sets: WorkoutSet[] = [
      makeSet({ date: '2025-01-01', exercise, setType: 'warmup', weightKg: 100, reps: 8 }),
      makeSet({ date: '2025-01-02', exercise, weightKg: 20, reps: 6 }),
      makeSet({ date: '2025-01-03', exercise, weightKg: 20, reps: 4 }),
      makeSet({ date: '2025-01-04', exercise, weightKg: 15, reps: 3 }),
      makeSet({ date: '2025-01-05', exercise, weightKg: null, reps: 8 }),
      makeSet({ date: '2025-01-06', exercise, weightKg: 10, reps: 5 }),
      makeSet({ date: '2025-01-07', exercise, weightKg: 0, reps: 1 }),
    ];
    const tiles = heaviestForReps(sets, exercise, 'added');
    expect(tiles.map((tile) => [tile.targetReps, tile.weightKg, tile.reps])).toEqual([
      [1, 20, 4],
      [3, 20, 4],
      [4, 20, 4],
      [5, 20, 6],
      [6, 20, 6],
      [8, 0, 8],
    ]);
    expect(heaviestForReps(sets, exercise, 'reps')).toEqual([]);
    expect(heaviestForReps(sets, exercise, 'time')).toEqual([]);
  });
});

describe('training load (X5)', () => {
  function loadSessions(sets: WorkoutSet[]): LiftSession[] {
    return summarizeStrength(
      sets.map((set) => ({ ...set, workout: `${set.date}T08:00` })),
    ).sessions;
  }

  it('averages the last 12 full weeks, this week, 52 trained weeks and last-4-week muscles', () => {
    const anchor = '2026-12-23';
    const sets: WorkoutSet[] = [
      // Week 52 before now (included).
      makeSet({ date: '2025-12-22', exercise: 'Squat (Barbell)' }),
      // Week 53 before now (excluded from both windows).
      makeSet({ date: '2025-12-15', exercise: 'Squat (Barbell)' }),
      // Week 13 before now (in 52 weeks, not in 12 weeks).
      makeSet({ date: '2026-09-21', exercise: 'Squat (Barbell)' }),
      // First week of the 12-week window.
      makeSet({ date: '2026-09-28', exercise: 'Squat (Barbell)', setType: 'failure' }),
      // Last four full weeks for muscles.
      makeSet({ date: '2026-11-23', exercise: 'Bench Press (Barbell)', rpe: 10 }),
      makeSet({ date: '2026-11-23', exercise: 'Squat (Barbell)' }),
      makeSet({ date: '2026-11-23', exercise: 'Mystery Lift' }),
      makeSet({ date: '2026-11-30', exercise: 'Bench Press (Barbell)' }),
      makeSet({ date: '2026-11-30', exercise: 'Bench Press (Barbell)' }),
      makeSet({ date: '2026-12-07', exercise: 'Squat (Barbell)', setType: 'failure' }),
      makeSet({ date: '2026-12-14', exercise: 'Pull Up (Weighted)', rpe: 9 }),
      makeSet({ date: '2026-12-14', exercise: 'Bent Over Row (Barbell)', rpe: 8.5 }),
      makeSet({ date: '2026-12-14', exercise: 'Plank', setType: 'dropset' }),
      makeSet({ date: '2026-12-14', exercise: 'Stretching' }),
      makeSet({ date: '2026-12-14', exercise: 'Warm Up' }),
      // This week (excluded from the 12 full weeks but drawn separately).
      makeSet({ date: '2026-12-21', exercise: 'Squat (Barbell)' }),
      makeSet({ date: '2026-12-23', exercise: 'Squat (Barbell)', setType: 'failure' }),
      makeSet({ date: '2026-12-23', exercise: 'Bench Press (Barbell)', setType: 'warmup' }),
    ];
    const sessions = loadSessions(sets);
    const load = buildTrainingLoad(sessions, {
      anchor,
      muscleOverrides: { 'Bench Press (Barbell)': 'Back' },
    })!;
    expect(load).not.toBeNull();
    expect(load.weeks.map((week) => week.weekStart)).toEqual([
      '2026-09-28',
      '2026-10-05',
      '2026-10-12',
      '2026-10-19',
      '2026-10-26',
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);
    expect(load.weeks.map((week) => [week.sets, week.hardSets])).toEqual([
      [1, 1], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0],
      [0, 0], [0, 0], [3, 1], [2, 0], [1, 1], [3, 1],
    ]);
    expect(load.totalSets).toBe(10);
    expect(load.totalHardSets).toBe(4);
    expect(load.averageSetsPerWeek).toBeCloseTo(10 / 12, 12);
    expect(load.hardSetShare).toBeCloseTo(0.4, 12);
    expect(load.thisWeek).toEqual({ weekStart: '2026-12-21', sets: 2, hardSets: 1 });
    expect(load.trainedWeeks).toHaveLength(52);
    expect(load.trainedWeeks[0]).toBe(true);
    expect(load.trainedWeeks[51]).toBe(true);
    expect(load.weeksTrained).toBe(7);
    expect(load.setsPerWeekYear).toBeCloseTo(12 / 52, 12);
    expect(load.byMuscle.Back).toBeCloseTo(5 / 4, 12);
    expect(load.byMuscle.Chest).toBe(0);
    expect(load.byMuscle.Quads).toBeCloseTo(2 / 4, 12);
    expect(load.byMuscle['Not set']).toBeCloseTo(1 / 4, 12);
    expect(load.byMuscle.Abs).toBeCloseTo(1 / 4, 12);
    expect(load.byMuscle.Calves).toBe(0);
    expect(Object.keys(load.byMuscle)).toEqual([
      ...MUSCLE_NAMES,
      'Not set',
    ]);

    const overridden = buildTrainingLoad(sessions, {
      anchor,
      muscleOverrides: { 'Bench Press (Barbell)': 'Shoulders' },
    })!;
    expect(overridden.byMuscle.Shoulders).toBeCloseTo(3 / 4, 12);
    expect(overridden.byMuscle.Back).toBeCloseTo(2 / 4, 12);

    const excluded = buildTrainingLoad(sessions, {
      anchor,
      muscleOverrides: { 'Bench Press (Barbell)': "Don't count" },
    })!;
    expect(excluded.byMuscle.Back).toBeCloseTo(2 / 4, 12);
    expect(excluded.totalSets).toBe(10);
  });

  it('counts every working and hard set in a session and keeps unscored sessions', () => {
    const summary = summarizeStrength(
      [
        makeSet({
          date: '2026-12-14',
          workout: '2026-12-14T08:00',
          exercise: 'Bench Press (Barbell)',
          weightKg: 60,
          reps: 8,
          rpe: 9,
        }),
        makeSet({
          date: '2026-12-14',
          workout: '2026-12-14T08:00',
          exercise: 'Bench Press (Barbell)',
          weightKg: 60,
          reps: 9,
          setType: 'failure',
        }),
        makeSet({
          date: '2026-12-14',
          workout: '2026-12-14T08:00',
          exercise: 'Bench Press (Barbell)',
          weightKg: 60,
          reps: 7,
        }),
        makeSet({
          date: '2026-12-15',
          workout: '2026-12-15T08:00',
          exercise: 'Bench Press (Barbell)',
          weightKg: null,
          reps: 5,
        }),
      ],
      82.6,
    );
    const bench = summary.sessions.find((session) => session.workout === '2026-12-14T08:00')!;
    expect([bench.sets, bench.hardSets]).toEqual([3, 2]);
    const unscored = summary.sessions.find((session) => session.workout === '2026-12-15T08:00')!;
    expect(unscored.score).toBeNull();
    expect([unscored.sets, unscored.hardSets]).toEqual([1, 0]);

    const load = buildTrainingLoad(summary.sessions, { anchor: '2026-12-23' })!;
    expect(load.weeks.find((week) => week.weekStart === '2026-12-14')).toEqual({
      weekStart: '2026-12-14',
      sets: 4,
      hardSets: 2,
    });
    expect(load.totalSets).toBe(4);
    expect(load.totalHardSets).toBe(2);
    expect(load.hardSetShare).toBeCloseTo(0.5, 12);
    expect(load.byMuscle.Chest).toBeCloseTo(1, 12);
  });

  it('returns null without sets or an anchor, and returns zero load with only an anchor', () => {
    expect(buildTrainingLoad([])).toBeNull();
    const empty = buildTrainingLoad([], { anchor: '2026-12-23' })!;
    expect(empty.averageSetsPerWeek).toBe(0);
    expect(empty.hardSetShare).toBe(0);
    expect(empty.weeksTrained).toBe(0);
    expect(empty.setsPerWeekYear).toBe(0);
    expect(empty.thisWeek).toEqual({ weekStart: '2026-12-21', sets: 0, hardSets: 0 });
    expect(Object.keys(empty.byMuscle)).toEqual([...MUSCLE_NAMES]);
    expect(JSON.stringify(empty)).not.toMatch(/low|warning|recommend/i);
  });
});

describe('Strength and weight sentence (X5)', () => {
  it('classifies weight at 1%, strength at 2.5% and maps all nine titles', () => {
    expect(weightDirectionForChange(-0.0101)).toBe('lighter');
    expect(weightDirectionForChange(-0.01)).toBe('same');
    expect(weightDirectionForChange(0)).toBe('same');
    expect(weightDirectionForChange(0.01)).toBe('same');
    expect(weightDirectionForChange(0.0101)).toBe('heavier');
    expect(weightDirectionForChange(78 / 80 - 1)).toBe('lighter');
    expect(weightDirectionForChange(80.8 / 80 - 1)).toBe('same');

    expect(strengthDirectionForChange(-0.0251)).toBe('weaker');
    expect(strengthDirectionForChange(-0.025)).toBe('level');
    expect(strengthDirectionForChange(0.025)).toBe('level');
    expect(strengthDirectionForChange(0.0251)).toBe('stronger');
    expect(strengthDirectionForChange(102.5 / 100 - 1)).toBe('level');

    const table: [Parameters<typeof sentenceTitle>[0], Parameters<typeof sentenceTitle>[1], string][] = [
      ['lighter', 'stronger', 'Lighter and stronger'],
      ['lighter', 'level', 'Lighter, just as strong'],
      ['lighter', 'weaker', 'Lighter, a bit weaker'],
      ['same', 'stronger', 'Same weight, stronger'],
      ['same', 'level', 'Holding steady'],
      ['same', 'weaker', 'Same weight, a bit weaker'],
      ['heavier', 'stronger', 'Heavier and stronger'],
      ['heavier', 'level', 'Heavier, just as strong'],
      ['heavier', 'weaker', 'Heavier, a bit weaker'],
    ];
    for (const [weight, strength, title] of table) {
      expect(sentenceTitle(weight, strength)).toBe(title);
    }
  });

  function sentenceSessions(): LiftSession[] {
    return [
      makeSession('Bench Press (Barbell)', '2025-06-01', 100),
      makeSession('Bench Press (Barbell)', '2025-06-10', 102.63),
      makeSession('Bent Over Row (Barbell)', '2025-06-01', 100),
      makeSession('Bent Over Row (Barbell)', '2025-06-10', 107.89),
      makeSession('Squat (Barbell)', '2025-06-01', 100),
      makeSession('Squat (Barbell)', '2025-06-10', 100),
    ];
  }

  it('covers shared days, keeps the line measured from range day and breaks down each lift', () => {
    const line = [
      { date: '2025-01-01', value: 0 },
      { date: '2025-05-31', value: 0.1 },
      { date: '2025-06-01', value: 0.2 },
      { date: '2025-06-10', value: 0.2 },
    ];
    const weights = [
      { date: '2025-06-05', kg: 80 },
      { date: '2025-06-08', kg: 76 },
    ];
    const sentence = buildStrengthWeightSentence({
      line,
      anchor: '2025-06-10',
      weights,
      headlineLifts: ['Squat (Barbell)', 'Bench Press (Barbell)', 'Bent Over Row (Barbell)'],
      sessions: sentenceSessions(),
    })!;
    expect(sentence).not.toBeNull();
    expect(sentence.firstSharedDate).toBe('2025-06-05');
    expect(sentence.lastSharedDate).toBe('2025-06-10');
    expect(sentence.weightDirection).toBe('lighter');
    expect(sentence.weightChangeKg).toBeLessThan(0);
    expect(sentence.strengthLineStart).toBe(0.2);
    expect(sentence.strengthLineEnd).toBe(0.2);
    expect(sentence.strengthChangePct).toBe(0);
    expect(sentence.strengthDirection).toBe('level');
    expect(sentence.title).toBe('Lighter, just as strong');
    expect(sentence.lifts.map((lift) => [lift.exercise, lift.direction, lift.percent])).toEqual([
      ['Bench Press (Barbell)', 'up', 3],
      ['Bent Over Row (Barbell)', 'up', 8],
      ['Squat (Barbell)', 'level', 0],
    ]);
    expect(sentence.lifts[0].change).toBeCloseTo(0.0263, 10);
    expect(sentence.lifts[1].change).toBeCloseTo(0.0789, 10);
    expect(sentence.lifts[2].change).toBe(0);
  });

  it('uses line values from range first day, carries weight trend and handles missing shared days', () => {
    const line = [
      { date: '2025-01-01', value: 0 },
      { date: '2025-06-04', value: 0 },
      { date: '2025-06-05', value: 0.1 },
      { date: '2025-06-08', value: 0.1 },
      { date: '2025-06-09', value: 0.2 },
      { date: '2025-06-10', value: 0.2 },
    ];
    const sentence = buildStrengthWeightSentence({
      line,
      anchor: '2025-06-10',
      weights: [{ date: '2025-06-05', kg: 80 }],
      headlineLifts: ['Squat (Barbell)', 'Bench Press (Barbell)', 'Bent Over Row (Barbell)'],
      sessions: sentenceSessions(),
    })!;
    expect(sentence.firstSharedDate).toBe('2025-06-05');
    expect(sentence.lastSharedDate).toBe('2025-06-10');
    expect(sentence.weightDirection).toBe('same');
    expect(sentence.weightChangeKg).toBe(0);
    expect(sentence.strengthLineStart).toBe(0.1);
    expect(sentence.strengthLineEnd).toBe(0.2);
    expect(sentence.strengthChangePct).toBeCloseTo(1.2 / 1.1 - 1, 12);
    expect(sentence.strengthDirection).toBe('stronger');
    expect(sentence.title).toBe('Same weight, stronger');

    expect(
      buildStrengthWeightSentence({
        line,
        anchor: '2025-06-10',
        weights: [],
        headlineLifts: ['Bench Press (Barbell)'],
        sessions: sentenceSessions(),
      }),
    ).toBeNull();
    expect(
      buildStrengthWeightSentence({
        line,
        anchor: '2025-06-10',
        weights: [{ date: '2025-06-05', kg: 80 }],
        headlineLifts: ['Bench Press (Barbell)'],
        sessions: [],
      }),
    ).toBeNull();
    expect(
      buildStrengthWeightSentence({
        line: [],
        anchor: '2025-06-10',
        weights: [{ date: '2025-06-05', kg: 80 }],
        headlineLifts: ['Bench Press (Barbell)'],
        sessions: sentenceSessions(),
      }),
    ).toBeNull();
  });
});

const REAL_CSV = join(__dirname, '../../../.verify/v4/workout_data.csv');
const REAL_JSON = join(__dirname, '../../../.verify/v4/data.json');
const hasRealCsv = existsSync(REAL_CSV);
const hasRealJson = existsSync(REAL_JSON);
const itReal = hasRealCsv ? it : it.skip;
const itData = hasRealCsv && hasRealJson ? it : it.skip;

describe('real workout file at 82.6 kg (X5)', () => {
  const parsed = hasRealCsv ? parseStrengthCSV(readFileSync(REAL_CSV, 'utf8')) : null;
  const summary = parsed ? summarizeStrength(parsed.sets, 82.6) : null;
  const analysis = summary ? analyzeStrength(summary) : null;
  const findLift = (name: string) => {
    const lift = analysis?.lifts.find((row) => row.exercise === name);
    if (!lift) throw new Error(`missing lift ${name}`);
    return lift;
  };

  itReal('matches test numbers: counts, groups, headline and main-lift summaries', () => {
    const data = parsed!;
    const a = analysis!;
    expect(data.error).toBeUndefined();
    expect(data.skipped).toEqual([]);
    expect(data.sets).toHaveLength(8548);
    expect(new Set(data.sets.map((set) => set.workout)).size).toBe(717);
    expect(a.anchor).toBe('2026-12-23');
    expect(latestWorkoutDate(data.sets)).toBe('2026-12-23');
    expect(data.sets.map((set) => set.date).sort()[0]).toBe('2023-05-14');
    expect(a.lifts).toHaveLength(139);
    expect(a.groups).toEqual({ up: 17, level: 2, down: 6, new: 25, stopped: 89 });
    expect(a.headline).toBeCloseTo(0.2013729977116705, 10);
    expect(Math.round(a.headline! * 100)).toBe(20);
    expect(Math.round(a.headline! * 1000) / 10).toBe(20.1);

    const bench = findLift('Bench Press (Barbell)');
    expect(bench.sessions).toBe(211);
    expect(bench.status).toBe('up');
    expect(bench.now?.weightKg).toBe(70);
    expect(bench.now?.reps).toBe(9);
    expect(bench.now?.date).toBe('2026-11-30');
    expect(bench.now?.score).toBeCloseTo(91, 10);
    expect(bench.yearAgo?.weightKg).toBe(62);
    expect(bench.yearAgo?.reps).toBe(8);
    expect(bench.yearAgo?.date).toBe('2025-12-05');
    expect(bench.yearAgo?.score).toBeCloseTo(62 * (1 + 8 / 30), 10);
    expect(bench.change).toBeCloseTo(0.15874363327674024, 10);
    expect(Math.round(bench.change! * 1000) / 10).toBeCloseTo(15.9, 10);
    expect(bench.first90?.score).toBeCloseTo(21, 10);
    expect(bench.ever?.score).toBeCloseTo(91, 10);
    expect(bench.ever?.date).toBe('2026-11-30');
    expect(bench.atBestEver).toBe(true);

    const squat = findLift('Squat (Barbell)');
    expect(squat.sessions).toBe(121);
    expect(squat.now?.weightKg).toBe(100);
    expect(squat.now?.reps).toBe(12);
    expect(squat.now?.date).toBe('2026-10-01');
    expect(squat.now?.score).toBeCloseTo(140, 10);
    expect(squat.yearAgo?.weightKg).toBe(92);
    expect(squat.yearAgo?.reps).toBe(8);
    expect(squat.yearAgo?.date).toBe('2025-12-09');
    expect(squat.yearAgo?.score).toBeCloseTo(92 * (1 + 8 / 30), 10);
    expect(squat.change).toBeCloseTo(0.2013729977116705, 10);
    expect(Math.round(squat.first90!.score! * 10) / 10).toBe(63.3);
    expect(squat.status).toBe('up');
    expect(squat.atBestEver).toBe(true);

    const row = findLift('Bent Over Row (Barbell)');
    expect(row.sessions).toBe(171);
    expect(row.now?.weightKg).toBe(70);
    expect(row.now?.reps).toBe(11);
    expect(row.now?.date).toBe('2026-12-16');
    expect(row.now?.score).toBeCloseTo(70 * (1 + 11 / 30), 10);
    expect(row.yearAgo?.weightKg).toBe(62);
    expect(row.yearAgo?.reps).toBe(5);
    expect(row.yearAgo?.date).toBe('2025-12-22');
    expect(row.yearAgo?.score).toBeCloseTo(62 * (1 + 5 / 30), 10);
    expect(row.change).toBeCloseTo(0.32258064516129026, 10);
    expect(Math.round(row.first90!.score! * 10) / 10).toBe(50.4);
    expect(row.status).toBe('up');
    expect(row.atBestEver).toBe(true);

    const pullUp = findLift('Pull Up (Weighted)');
    expect(pullUp.sessions).toBe(122);
    expect(pullUp.now?.weightKg).toBe(20);
    expect(pullUp.now?.reps).toBe(6);
    expect(pullUp.now?.date).toBe('2026-12-16');
    expect(pullUp.now?.score).toBeCloseTo((82.6 + 20) * (1 + 6 / 30) - 82.6, 10);
    expect(pullUp.yearAgo?.weightKg).toBe(7.5);
    expect(pullUp.yearAgo?.reps).toBe(8);
    expect(pullUp.yearAgo?.date).toBe('2025-11-25');
    expect(pullUp.yearAgo?.score).toBeCloseTo((82.6 + 7.5) * (1 + 8 / 30) - 82.6, 10);
    expect(pullUp.change).toBeCloseTo(
      pullUp.now!.score! / pullUp.yearAgo!.score! - 1,
      12,
    );
    expect(Math.round(pullUp.change! * 1000) / 1000).toBe(0.285);
    expect(Math.round(pullUp.first90!.score! * 10) / 10).toBe(28.4);
    expect(pullUp.status).toBe('up');
    expect(pullUp.atBestEver).toBe(true);
  });

  itReal('matches test numbers: other lifts, lines, new bests, load and the sentence', () => {
    const data = parsed!;
    const a = analysis!;
    const other = (name: string) => findLift(name);

    const lat = other('Lat Pulldown (Cable)');
    expect([lat.status, lat.now?.score, lat.yearAgo?.score]).toEqual(['up', 88, 72.8]);
    const legExt = other('Leg Extension (Machine)');
    expect(legExt.status).toBe('down');
    expect(legExt.now?.score).toBeCloseTo(107.8, 10);
    expect(legExt.yearAgo?.score).toBeCloseTo(117.6, 10);
    const plainPullUp = other('Pull Up');
    expect([plainPullUp.kind, plainPullUp.status, plainPullUp.now?.score, plainPullUp.yearAgo?.score]).toEqual([
      'reps', 'up', 12, 10,
    ]);
    const pushUp = other('Push Up');
    expect([pushUp.status, pushUp.now?.score, pushUp.yearAgo?.score]).toEqual(['level', 15, 15]);
    const lyingCurl = other('Lying Leg Curl (Machine)');
    expect(lyingCurl.status).toBe('down');
    expect(lyingCurl.now?.score).toBeCloseTo(64.8, 10);
    expect(lyingCurl.yearAgo?.score).toBeCloseTo(88.6666666667, 8);
    const incline = other('Incline Bench Press (Barbell)');
    expect(incline.status).toBe('new');
    expect(incline.now?.score).toBeCloseTo(70, 10);
    expect(incline.yearAgo).toBeNull();
    const ohp = other('Overhead Press (Barbell)');
    expect(ohp.status).toBe('stopped');
    expect(ohp.now).toBeNull();
    expect(ohp.yearAgo?.score).toBeCloseTo(40 * (1 + 10 / 30), 10);

    expect(a.newBests).toHaveLength(22);

    const sessionsByExercise = groupLiftSessions(summary!.sessions);
    const allStart = firstHeadlineLineDate(
      sessionsByExercise,
      a.headlineLifts,
      a.anchor!,
    );
    expect(allStart).toBe('2023-11-30');
    const allLine = strengthIndexLine({
      sessionsByExercise,
      headlineLifts: a.headlineLifts,
      range: 'All',
      anchor: a.anchor!,
    });
    expect(allLine[0].date).toBe('2023-11-30');
    expect(allLine[allLine.length - 1].date).toBe('2026-12-23');
    expect(allLine[allLine.length - 1].value).toBeCloseTo(1.8736842105263158, 10);
    expect(Math.round(allLine[allLine.length - 1].value! * 100)).toBe(187);

    const oneYearLine = strengthIndexLine({
      sessionsByExercise,
      headlineLifts: a.headlineLifts,
      range: '1Y',
      anchor: a.anchor!,
    });
    expect(lineValueOnDate(oneYearLine, '2026-10-26')).toBeCloseTo(
      lineValueOnDate(oneYearLine, '2026-12-23')!,
      12,
    );
    const sentence = buildStrengthWeightSentence({
      line: oneYearLine,
      anchor: a.anchor!,
      weights: [
        { date: '2026-10-26', kg: 86 },
        { date: '2026-12-21', kg: 82.6 },
      ],
      headlineLifts: a.headlineLifts,
      sessionsByExercise,
    })!;
    expect(sentence).not.toBeNull();
    expect(sentence.firstSharedDate).toBe('2026-10-26');
    expect(sentence.lastSharedDate).toBe('2026-12-23');
    expect(sentence.strengthChangePct).toBeCloseTo(0, 12);
    expect(sentence.strengthDirection).toBe('level');
    expect(sentence.weightDirection).toBe('lighter');
    expect(Math.round(Math.abs(sentence.weightChangeKg) * 10) / 10).toBe(3.4);
    expect(sentence.title).toBe('Lighter, just as strong');
    expect(sentence.lifts.map((lift) => [lift.exercise, lift.direction, lift.percent])).toEqual([
      ['Bench Press (Barbell)', 'up', 3],
      ['Bent Over Row (Barbell)', 'up', 8],
      ['Squat (Barbell)', 'level', 0],
    ]);

    const load = buildTrainingLoad(summary!.sessions, { anchor: a.anchor! })!;
    expect(load.weeks.map((week) => [week.sets, week.hardSets])).toEqual([
      [19, 16], [45, 39], [36, 34], [24, 22], [26, 24], [27, 22],
      [22, 20], [43, 35], [44, 37], [39, 36], [9, 9], [30, 28],
    ]);
    expect(Math.round(load.averageSetsPerWeek * 10) / 10).toBe(30.3);
    expect(load.averageSetsPerWeek).toBeCloseTo(364 / 12, 12);
    expect(Math.round(load.hardSetShare * 100)).toBe(88);
    expect(load.hardSetShare).toBeCloseTo(322 / 364, 12);
    expect(load.thisWeek).toEqual({ weekStart: '2026-12-21', sets: 3, hardSets: 0 });
    expect(load.weeksTrained).toBe(51);
    expect(Math.round(load.setsPerWeekYear * 10) / 10).toBe(36.5);
    expect(load.setsPerWeekYear).toBeCloseTo(36.51923076923077, 12);
    // Exact unrounded weekly averages; the board/reference rounds to one decimal
    // with Python's round-half-even (Biceps 2.25 -> 2.2, Forearms 0.25 -> 0.2).
    expect(load.byMuscle.Biceps).toBeCloseTo(2.25, 12);
    expect(load.byMuscle.Forearms).toBeCloseTo(0.25, 12);
    expect(Object.fromEntries(
      Object.entries(load.byMuscle).map(([muscle, value]) => [muscle, roundHalfEven1(value)]),
    )).toEqual({
      Chest: 5.8, Back: 7.8, Shoulders: 5.5, Biceps: 2.2, Triceps: 1.8,
      Forearms: 0.2, Quads: 1.5, Hamstrings: 1.0, Hips: 1.0, Calves: 0.0, Abs: 3.8,
    });

    });

  itData('matches data.json for lifts, lines, records, load and muscle totals', () => {
    const reference = JSON.parse(readFileSync(REAL_JSON, 'utf8'));
    const data = parsed!;
    const a = analysis!;
    const sessionsByExercise = groupLiftSessions(summary!.sessions);

    expect(a.anchor).toBe(reference.anchor);
    expect(new Set(data.sets.map((set) => set.workout)).size).toBe(reference.workouts);
    expect(data.sets).toHaveLength(reference.sets);
    expect(data.sets.map((set) => set.date).sort()[0]).toBe(reference.first);
    expect(a.groups).toEqual(reference.counts);
    expect(Math.round(a.headline! * 1000) / 1000).toBe(reference.headline);
    expect(a.headline).toBeCloseTo(0.2013729977116705, 10);

    // Reference stores the median of rounded lift changes (0.201); the written
    // rule keeps unrounded lift changes (0.201373), which displays as 20.1%/20%.
    const since = ['Bench Press (Barbell)', 'Squat (Barbell)', 'Bent Over Row (Barbell)'];
    since.forEach((name, index) => {
      const lift = findLift(name);
      const from = bestOf90At(sessionsByExercise.get(name) ?? [], '2026-10-26');
      expect(from).not.toBeNull();
      expect(
        Math.abs(lift.now!.score! / from!.score! - 1 - reference.idxSinceWeighIns[index]),
      ).toBeLessThanOrEqual(0.0001001);
    });

    const compareSession = (
      ours: LiftSession | null,
      expected: { v: number; w: number; n: number; s: number; d: string } | null,
    ) => {
      if (expected === null) {
        expect(ours).toBeNull();
        return;
      }
      expect(ours).not.toBeNull();
      expect(Math.abs((ours!.score as number) - expected.v)).toBeLessThanOrEqual(0.0500001);
      expect(ours!.weightKg ?? 0).toBeCloseTo(expected.w, 10);
      expect(ours!.reps ?? 0).toBe(expected.n);
      expect(ours!.seconds ?? 0).toBe(expected.s);
      expect(ours!.date).toBe(expected.d);
    };

    expect(Object.keys(reference.lifts)).toHaveLength(a.lifts.length);
    for (const [name, expected] of Object.entries(reference.lifts) as [string, any][]) {
      const lift = findLift(name);
      expect(lift.kind).toBe(expected.kind);
      expect(lift.muscle).toBe(expected.muscle);
      expect(lift.sessions).toBe(expected.sessions);
      expect(lift.firstDate).toBe(expected.first);
      expect(lift.lastDate).toBe(expected.last);
      expect(lift.status).toBe(expected.status);
      if (expected.change === null) expect(lift.change).toBeNull();
      else expect(Math.abs(lift.change! - expected.change)).toBeLessThanOrEqual(0.0005001);
      compareSession(lift.now, expected.now);
      compareSession(lift.yearAgo, expected.year);
      compareSession(lift.ever, expected.ever);
      compareSession(lift.first90, expected.then);
    }

    for (const name of [
      'Bench Press (Barbell)',
      'Squat (Barbell)',
      'Bent Over Row (Barbell)',
      'Pull Up (Weighted)',
    ]) {
      const lift = findLift(name);
      const line = liftStrengthLine(
        sessionsByExercise.get(name) ?? [],
        lift.firstDate,
        a.anchor!,
      );
      const rounded = line.map((point) => [
        point.date,
        point.value === null ? null : roundHalfEven1(point.value),
      ]);
      expect(rounded).toEqual(reference.lifts[name].line);
    }

    const oneYearLine = strengthIndexLine({
      sessionsByExercise,
      headlineLifts: a.headlineLifts,
      range: '1Y',
      anchor: a.anchor!,
    });
    const roundedIndexYear = oneYearLine.map((point) => [
      point.date,
      point.value === null ? null : Math.round(point.value * 10000) / 10000,
    ]);
    expect(roundedIndexYear).toEqual(reference.indexYear);

    const allLine = strengthIndexLine({
      sessionsByExercise,
      headlineLifts: a.headlineLifts,
      range: 'All',
      anchor: a.anchor!,
    });
    expect(allLine[0].date).toBe(reference.allStart);
    expect(allLine[allLine.length - 1].date).toBe(a.anchor);
    for (const [date, value] of reference.indexAll as [string, number][]) {
      const ours = lineValueOnDate(allLine, date);
      expect(ours).not.toBeNull();
      expect(Math.abs(ours! - value)).toBeLessThanOrEqual(0.0001001);
    }
    // The reference sampled indexAll every 14 days; the written rule is daily.
    expect(reference.indexAll[reference.indexAll.length - 1][0]).toBe('2026-12-10');
    expect(allLine.length).toBeGreaterThan(reference.indexAll.length);

    const referenceRecords = new Map<string, [string, string, string, number, number, number, number]>();
    for (const row of reference.records as [string, string, string, number, number, number, number][]) {
      referenceRecords.set(`${row[1]}|${row[0]}`, row);
    }
    expect(a.newBests).toHaveLength(referenceRecords.size);
    for (const record of a.newBests) {
      const expected = referenceRecords.get(`${record.exercise}|${record.date}`);
      expect(expected).toBeDefined();
      expect(record.kind).toBe(expected![2]);
      expect(Math.abs(record.score - expected![3])).toBeLessThanOrEqual(0.0500001);
      expect(record.weightKg ?? 0).toBeCloseTo(expected![4], 10);
      expect(record.reps ?? 0).toBe(expected![5]);
      expect(record.seconds ?? 0).toBe(expected![6]);
    }

    const load = buildTrainingLoad(summary!.sessions, { anchor: a.anchor! })!;
    expect(load.weeks.map((week) => [week.weekStart, week.sets, week.hardSets])).toEqual(reference.weeks);
    expect([load.thisWeek.weekStart, load.thisWeek.sets, load.thisWeek.hardSets]).toEqual(reference.thisWeek);
    expect(load.trainedWeeks.map((value) => (value ? 1 : 0))).toEqual(reference.trained);
    expect(load.weeksTrained).toBe(reference.trained.filter((value: number) => value === 1).length);
    expect(load.setsPerWeekYear).toBeCloseTo(reference.perWeekYearExact, 12);
    expect(roundHalfEven1(load.setsPerWeekYear)).toBe(reference.perWeekYear);
    for (const [muscle, values] of Object.entries(reference.muscles) as [string, number[]][]) {
      expect(roundHalfEven1(load.byMuscle[muscle])).toBe(values[0]);
    }
    expect(Object.keys(load.byMuscle).sort()).toEqual(Object.keys(reference.muscles).sort());

    for (const name of [
      'Bench Press (Barbell)',
      'Squat (Barbell)',
      'Bent Over Row (Barbell)',
      'Pull Up (Weighted)',
    ]) {
      const lift = findLift(name);
      const tiles = heaviestForReps(data.sets, name, lift.kind);
      const atreps = reference.lifts[name].atreps as Record<string, [number, number, string]>;
      for (const tile of tiles) {
        const expected = atreps[String(tile.targetReps)];
        expect(expected).toBeDefined();
        expect(tile.weightKg).toBeCloseTo(expected[0], 10);
        expect(tile.reps).toBe(expected[1]);
        expect(tile.date).toBe(expected[2]);
      }
    }
  });
});
