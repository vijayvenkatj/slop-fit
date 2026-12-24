import {
  buildAllLifts,
  countAllLifts,
  filterAllLifts,
  type AllLiftsInput,
} from '../strength/allLifts';
import { MAX_MAIN_LIFTS } from '../strength/metrics';
import { createSerialQueue, planTogglePin } from '../strength/prefs';
import { allLiftsRoute } from '../strength/routes';
import type {
  LiftKind,
  LiftPreferences,
  LiftSession,
} from '../strength/types';

const ANCHOR = '2026-12-23';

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

const PREFS: LiftPreferences[] = [
  { exercise: 'Bench Press (Barbell)', pinOrder: 0, muscle: null },
  { exercise: 'Lateral Raise (Dumbbell)', pinOrder: 1, muscle: null },
  { exercise: 'Squat (Barbell)', pinOrder: 2, muscle: null },
  { exercise: 'Pull Up (Weighted)', pinOrder: 3, muscle: null },
];

function makeSessions(): LiftSession[] {
  return [
    // Up, 4 workouts, pinned first.
    session('Bench Press (Barbell)', '2025-12-23', 100, { weightKg: 80 }),
    session('Bench Press (Barbell)', '2026-10-01', 101),
    session('Bench Press (Barbell)', '2026-11-01', 105),
    session('Bench Press (Barbell)', '2026-12-23', 110, { weightKg: 70, reps: 9 }),
    // Up, 4 workouts, pinned second.
    session('Lateral Raise (Dumbbell)', '2025-12-23', 48),
    session('Lateral Raise (Dumbbell)', '2026-10-01', 50),
    session('Lateral Raise (Dumbbell)', '2026-11-01', 52),
    session('Lateral Raise (Dumbbell)', '2026-12-23', 53),
    // Level, 2 workouts, pinned third.
    session('Squat (Barbell)', '2025-12-23', 100),
    session('Squat (Barbell)', '2026-12-01', 101),
    // Added, up +9 kg, pinned fourth.
    session('Pull Up (Weighted)', '2025-12-23', 31.5, {
      kind: 'added',
      weightKg: 7.5,
      bodyKg: 82.6,
    }),
    session('Pull Up (Weighted)', '2026-12-16', 40.5, {
      kind: 'added',
      weightKg: 20,
      reps: 6,
      bodyKg: 82.6,
    }),
    // Down, 4 workouts.
    session('Bent Over Row (Barbell)', '2025-12-23', 100),
    session('Bent Over Row (Barbell)', '2026-10-01', 88),
    session('Bent Over Row (Barbell)', '2026-11-01', 89),
    session('Bent Over Row (Barbell)', '2026-12-01', 90),
    // New, 3 workouts.
    session('Incline Bench Press (Dumbbell)', '2026-10-01', 55),
    session('Incline Bench Press (Dumbbell)', '2026-11-01', 58),
    session('Incline Bench Press (Dumbbell)', '2026-12-10', 60),
    // Up, 3 workouts, unknown muscle => Not set.
    session('Mystery Lift', '2025-12-23', 40),
    session('Mystery Lift', '2026-11-01', 42),
    session('Mystery Lift', '2026-12-01', 44),
    // Reps, up +2 reps, 3 workouts.
    session('Pull Up', '2025-12-23', 10, { kind: 'reps', reps: 10 }),
    session('Pull Up', '2026-11-01', 11, { kind: 'reps', reps: 11 }),
    session('Pull Up', '2026-12-16', 12, { kind: 'reps', reps: 12 }),
    // Time, up +15 s, 2 workouts.
    session('Plank', '2025-12-23', 60, {
      kind: 'time',
      seconds: 60,
      weightKg: null,
      reps: null,
    }),
    session('Plank', '2026-12-16', 75, {
      kind: 'time',
      seconds: 75,
      weightKg: null,
      reps: null,
    }),
    // Stopped, 1 workout.
    session('Overhead Press (Barbell)', '2026-01-01', 80),
  ];
}

function model(overrides: Partial<AllLiftsInput> = {}) {
  return buildAllLifts({
    sessions: makeSessions(),
    prefs: PREFS,
    anchor: ANCHOR,
    ...overrides,
  });
}

describe('All lifts row model and ordering (X9)', () => {
  it('puts main lifts first in pin order, then the rest by workouts', () => {
    const built = model();
    expect(built.maxPinned).toBe(MAX_MAIN_LIFTS);
    expect(built.pinnedCount).toBe(4);
    expect(built.rows.map((row) => row.exercise)).toEqual([
      'Bench Press (Barbell)',
      'Lateral Raise (Dumbbell)',
      'Squat (Barbell)',
      'Pull Up (Weighted)',
      'Bent Over Row (Barbell)',
      'Incline Bench Press (Dumbbell)',
      'Mystery Lift',
      'Pull Up',
      'Plank',
      'Overhead Press (Barbell)',
    ]);
    expect(built.rows.filter((row) => row.pinned).map((row) => row.pinOrder)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(built.rows.slice(4).map((row) => row.workouts)).toEqual([4, 3, 3, 3, 2, 1]);
  });

  it('formats board rows, change words and counts by group', () => {
    const built = model();
    expect(built.counts).toEqual({
      all: 10,
      up: 6,
      level: 1,
      down: 1,
      new: 1,
      stopped: 1,
    });
    expect(countAllLifts(built.rows)).toEqual(built.counts);

    const bench = built.rows.find((row) => row.exercise === 'Bench Press (Barbell)')!;
    expect(bench).toMatchObject({
      name: 'Bench Press',
      bracket: 'Barbell',
      subtitle: 'Barbell · 4 workouts',
      workouts: 4,
      group: 'up',
      scoreText: '110 kg',
      changeText: '+10%',
      muscle: 'Chest',
      pinned: true,
      pinOrder: 0,
      aria: 'Bench Press, Barbell · 4 workouts, 110 kg, +10%',
      pinAria: 'Remove Bench Press from main lifts',
    });

    const pullWeighted = built.rows.find(
      (row) => row.exercise === 'Pull Up (Weighted)',
    )!;
    expect(pullWeighted).toMatchObject({
      name: 'Pull Up',
      subtitle: 'Weighted · 2 workouts',
      scoreText: '+40.5 kg',
      changeText: '+9 kg',
      muscle: 'Back',
    });

    const pullReps = built.rows.find((row) => row.exercise === 'Pull Up')!;
    expect(pullReps).toMatchObject({
      name: 'Pull Up',
      bracket: null,
      subtitle: '3 workouts',
      scoreText: '12 reps',
      changeText: '+2 reps',
      group: 'up',
      pinned: false,
      pinAria: 'Add Pull Up to main lifts',
    });

    const plank = built.rows.find((row) => row.exercise === 'Plank')!;
    expect(plank).toMatchObject({
      scoreText: '75 s',
      changeText: '+15 s',
      muscle: 'Abs',
    });

    const row = built.rows.find((row) => row.exercise === 'Bent Over Row (Barbell)')!;
    expect(row).toMatchObject({
      name: 'Bent Over Row',
      scoreText: '90 kg',
      changeText: '−10%',
      group: 'down',
    });

    const stopped = built.rows.find(
      (row) => row.exercise === 'Overhead Press (Barbell)',
    )!;
    expect(stopped).toMatchObject({
      name: 'Overhead Press',
      scoreText: '',
      changeText: 'Stopped',
      group: 'stopped',
    });

    const newRow = built.rows.find(
      (row) => row.exercise === 'Incline Bench Press (Dumbbell)',
    )!;
    expect(newRow).toMatchObject({
      name: 'Incline Bench Press',
      scoreText: '60 kg',
      changeText: 'New',
      group: 'new',
    });

    const squat = built.rows.find((row) => row.exercise === 'Squat (Barbell)')!;
    expect(squat).toMatchObject({ scoreText: '101 kg', changeText: '+1%', group: 'level' });

    const mystery = built.rows.find((row) => row.exercise === 'Mystery Lift')!;
    expect(mystery).toMatchObject({
      muscle: 'Not set',
      pinAria: 'Add Mystery Lift to main lifts',
    });
  });

  it('uses a stored main-muscle override for filtering', () => {
    const overridden = model({
      prefs: [
        ...PREFS,
        { exercise: 'Mystery Lift', pinOrder: null, muscle: 'Biceps' },
      ],
    });
    expect(
      overridden.rows.find((row) => row.exercise === 'Mystery Lift')?.muscle,
    ).toBe('Biceps');
    expect(
      filterAllLifts(overridden.rows, { muscle: 'Biceps' }).rows.map(
        (row) => row.exercise,
      ),
    ).toEqual(['Mystery Lift']);
    expect(filterAllLifts(overridden.rows, { muscle: 'Not set' }).counts.all).toBe(0);
  });

  it('handles an empty file without rows or counts', () => {
    const empty = buildAllLifts({ sessions: [], prefs: PREFS, anchor: null });
    expect(empty.rows).toEqual([]);
    expect(empty.counts).toEqual({
      all: 0,
      up: 0,
      level: 0,
      down: 0,
      new: 0,
      stopped: 0,
    });
    expect(empty.pinnedCount).toBe(0);
  });
});

describe('All lifts search, group and muscle filters (X9)', () => {
  it('searches names case-insensitively and recounts the search pool', () => {
    const built = model();
    const bench = filterAllLifts(built.rows, { query: 'BENCH' });
    expect(bench.rows.map((row) => row.exercise)).toEqual([
      'Bench Press (Barbell)',
      'Incline Bench Press (Dumbbell)',
    ]);
    expect(bench.counts).toEqual({
      all: 2,
      up: 1,
      level: 0,
      down: 0,
      new: 1,
      stopped: 0,
    });

    expect(filterAllLifts(built.rows, { query: '  lateral  ' }).rows.map((r) => r.exercise)).toEqual([
      'Lateral Raise (Dumbbell)',
    ]);
    expect(filterAllLifts(built.rows, { query: 'zzz' }).counts.all).toBe(0);
  });

  it('filters by group while keeping the counts of the current pool', () => {
    const built = model();
    const stopped = filterAllLifts(built.rows, { group: 'stopped' });
    expect(stopped.rows.map((row) => row.exercise)).toEqual([
      'Overhead Press (Barbell)',
    ]);
    expect(stopped.counts).toEqual(built.counts);

    const searchedUp = filterAllLifts(built.rows, { query: 'bench', group: 'up' });
    expect(searchedUp.rows.map((row) => row.exercise)).toEqual([
      'Bench Press (Barbell)',
    ]);
    expect(searchedUp.counts.all).toBe(2);
  });

  it('filters by muscle including Not set and keeps order', () => {
    const built = model();
    const back = filterAllLifts(built.rows, { muscle: 'Back' });
    expect(back.rows.map((row) => row.exercise)).toEqual([
      'Pull Up (Weighted)',
      'Bent Over Row (Barbell)',
      'Pull Up',
    ]);
    expect(back.counts).toMatchObject({ all: 3, up: 2, down: 1 });

    const notSet = filterAllLifts(built.rows, { muscle: 'Not set' });
    expect(notSet.rows.map((row) => row.exercise)).toEqual(['Mystery Lift']);
    expect(notSet.counts).toEqual({
      all: 1,
      up: 1,
      level: 0,
      down: 0,
      new: 0,
      stopped: 0,
    });

    const chestNew = filterAllLifts(built.rows, {
      muscle: 'Chest',
      group: 'new',
    });
    expect(chestNew.rows.map((row) => row.exercise)).toEqual([
      'Incline Bench Press (Dumbbell)',
    ]);
    expect(chestNew.counts).toMatchObject({ all: 2, up: 1, new: 1 });

    const absent = filterAllLifts(built.rows, { muscle: 'Calves' });
    expect(absent.rows).toEqual([]);
    expect(absent.counts.all).toBe(0);
  });
});

describe('All lifts route helper (X9/X11)', () => {
  it('opens unfiltered and carries an optional muscle parameter', () => {
    expect(allLiftsRoute()).toEqual({ pathname: '/all-lifts', params: {} });
    expect(allLiftsRoute(null)).toEqual({ pathname: '/all-lifts', params: {} });
    expect(allLiftsRoute('   ')).toEqual({ pathname: '/all-lifts', params: {} });
    expect(allLiftsRoute('Back')).toEqual({
      pathname: '/all-lifts',
      params: { muscle: 'Back' },
    });
    expect(allLiftsRoute('Not set')).toEqual({
      pathname: '/all-lifts',
      params: { muscle: 'Not set' },
    });
  });
});


describe('serialised pin preference writes (X9 cap race)', () => {
  it('keeps the 6-lift cap when two different pins are pressed together', async () => {
    const queue = createSerialQueue();
    let prefs: LiftPreferences[] = Array.from({ length: 5 }, (_, index) => ({
      exercise: `Lift ${index}`,
      pinOrder: index,
      muscle: null,
    }));
    let accepted = 0;
    let blocked = 0;
    const press = (exercise: string) =>
      queue(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        const plan = planTogglePin(prefs, exercise);
        if (plan.blocked) {
          blocked += 1;
          return;
        }
        prefs = plan.prefs;
        accepted += 1;
      });

    await Promise.all([press('Sixth'), press('Seventh')]);
    expect(accepted).toBe(1);
    expect(blocked).toBe(1);
    expect(prefs.filter((pref) => pref.pinOrder !== null)).toHaveLength(MAX_MAIN_LIFTS);
    expect(prefs.map((pref) => pref.exercise)).toContain('Sixth');
    expect(prefs.map((pref) => pref.exercise)).not.toContain('Seventh');
  });

  it('continues after a failed queued write', async () => {
    const queue = createSerialQueue();
    await expect(
      queue(async () => {
        throw new Error('disk');
      }),
    ).rejects.toThrow('disk');
    await expect(queue(async () => 42)).resolves.toBe(42);
  });
});
