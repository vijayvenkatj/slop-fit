import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { parseStrengthCSV } from '../strength/parse';
import { summarizeStrength } from '../strength/score';
import {
  DEFAULT_MAIN_LIFTS,
  evaluateLift,
  sortLiftSessions,
} from '../strength/metrics';
import {
  buildLiftChart,
  buildLiftDetail,
  buildLiftHeader,
  buildLiftRecentComparison,
  heaviestSingleAdded,
  liftChartPill,
  nearestLiftDotIndex,
  liftChangeLine,
} from '../strength/lift';
import { planMuscleChange, planTogglePin, isLiftPinned } from '../strength/prefs';
import { liftAllWorkoutsRoute, liftDetailRoute } from '../strength/routes';
import type {
  LiftKind,
  LiftPreferences,
  LiftSession,
  WorkoutSet,
} from '../strength/types';

function makeSession(overrides: Partial<LiftSession> = {}): LiftSession {
  return {
    exercise: 'Bench Press (Barbell)',
    workout: '2026-11-30T08:00',
    date: '2026-11-30',
    kind: 'weight',
    score: 91,
    weightKg: 70,
    reps: 9,
    seconds: null,
    sets: 1,
    hardSets: 0,
    bodyKg: null,
    ...overrides,
  };
}

function makeSet(overrides: Partial<WorkoutSet> = {}): WorkoutSet {
  return {
    workout: '2026-11-30T08:00',
    workoutTitle: 'Push',
    ended: null,
    date: '2026-11-30',
    exercise: 'Bench Press (Barbell)',
    setIndex: 0,
    setType: 'normal',
    weightKg: 70,
    reps: 9,
    seconds: null,
    distanceKm: null,
    rpe: null,
    note: '',
    ...overrides,
  };
}

describe('lift detail formatting, workouts and heaviest tiles (X8)', () => {
  const sessions: LiftSession[] = [
    makeSession({
      workout: '2025-12-23T08:00',
      date: '2025-12-23',
      score: 80,
      weightKg: 62,
      reps: 8,
    }),
    makeSession({
      workout: '2026-11-20T08:00',
      date: '2026-11-20',
      score: 80,
      weightKg: 80,
      reps: 1,
    }),
    makeSession({
      workout: '2026-11-24T08:00',
      date: '2026-11-24',
      score: 88.67,
      weightKg: 70,
      reps: 8,
    }),
    makeSession({
      workout: '2026-11-30T08:00',
      date: '2026-11-30',
      score: 91,
      weightKg: 70,
      reps: 9,
    }),
  ];
  const sets: WorkoutSet[] = [
    makeSet({
      workout: '2025-12-23T08:00',
      date: '2025-12-23',
      weightKg: 62,
      reps: 8,
    }),
    makeSet({
      workout: '2026-11-20T08:00',
      date: '2026-11-20',
      weightKg: 80,
      reps: 1,
    }),
    makeSet({
      // Warmups never enter tiles, rows or counts.
      workout: '2026-11-20T08:00',
      date: '2026-11-20',
      setIndex: 1,
      setType: 'warmup',
      weightKg: 100,
      reps: 1,
    }),
    makeSet({
      workout: '2026-11-24T08:00',
      date: '2026-11-24',
      setIndex: 0,
      weightKg: 70,
      reps: 8,
      rpe: 9.5,
      note: 'same note',
    }),
    makeSet({
      workout: '2026-11-24T08:00',
      date: '2026-11-24',
      setIndex: 1,
      weightKg: 70,
      reps: 5,
      setType: 'failure',
      rpe: 10,
      note: 'same note',
    }),
    makeSet({
      workout: '2026-11-30T08:00',
      date: '2026-11-30',
      weightKg: 70,
      reps: 9,
      rpe: 10,
      note: 'private note\nsecond line',
    }),
  ];

  it('builds the weight detail card, best-ever line and heaviest tiles', () => {
    const view = buildLiftDetail({
      exercise: 'Bench Press (Barbell)',
      sessions,
      sets,
      anchor: '2026-12-23',
    });
    expect(view.header.name).toBe('Bench Press');
    expect(view.header.subtitle).toBe('Barbell · Chest');
    expect(view.header.selectedMuscle).toBe('Chest');
    expect(view.scoreTitle).toBe('Estimated 1-rep max');
    expect([view.scoreValue, view.scoreUnit]).toEqual(['91', 'kg']);
    expect(view.changeLine).toBe('Up 11 kg on a year ago (+14%)');
    expect(view.bestSetLine).toBe('70 kg × 9 on 30 Nov, your best ever');
    expect(view.bestSetLineDot).toBe(true);
    expect(view.addedNote).toBeNull();
    expect(view.heaviestSubtitle).toBe(
      'The most weight you did for at least this many',
    );
    expect(
      view.heaviestTiles.map((tile) => [
        tile.label,
        tile.weightText,
        tile.dateText,
      ]),
    ).toEqual([
      ['1 rep', '80', '20 Nov 2026'],
      ['3 reps', '70', '24 Nov 2026'],
      ['5 reps', '70', '24 Nov 2026'],
      ['8 reps', '70', '24 Nov 2026'],
    ]);
    expect(view.workouts).toHaveLength(4);
    expect(view.recentWorkouts).toHaveLength(4);
    expect(view.workoutsLinkLabel).toBe('All 4 workouts');

    expect(view.workouts.map((row) => row.dateLabel)).toEqual([
      '30 Nov',
      '24 Nov',
      '20 Nov',
      '23 Dec',
    ]);
    const nov24 = view.workouts[1];
    expect(nov24.setsText).toBe('70 kg × 8\n70 kg × 5');
    expect(nov24.labelsText).toBe('RPE 9.5\nto failure');
    expect(nov24.notesText).toBe('same note');
    const nov30 = view.workouts[0];
    expect(nov30.setsText).toBe('70 kg × 9');
    expect(nov30.labelsText).toBe('RPE 10');
    expect(nov30.notesText).toBe('private note\nsecond line');
    const nov20 = view.workouts[2];
    expect(nov20.setsText).toBe('80 kg × 1');
    expect(nov20.labelsText).toBe('');
    expect(nov20.notesText).toBeNull();
  });

  it('formats added, reps and time lifts with their own titles, tiles and notes', () => {
    const addedSessions: LiftSession[] = [
      makeSession({
        exercise: 'Pull Up (Weighted)',
        kind: 'added',
        workout: '2025-11-25T08:00',
        date: '2025-11-25',
        score: 31.5,
        weightKg: 7.5,
        reps: 8,
        bodyKg: 82.6,
      }),
      makeSession({
        exercise: 'Pull Up (Weighted)',
        kind: 'added',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        score: 40.5,
        weightKg: 20,
        reps: 6,
        bodyKg: 82.6,
      }),
    ];
    const addedSets: WorkoutSet[] = [
      makeSet({
        exercise: 'Pull Up (Weighted)',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        weightKg: 20,
        reps: 6,
        setType: 'failure',
        rpe: 10,
      }),
      makeSet({
        exercise: 'Pull Up (Weighted)',
        workout: '2026-07-17T08:00',
        date: '2026-07-17',
        weightKg: 32.5,
        reps: 1,
      }),
      makeSet({
        exercise: 'Pull Up (Weighted)',
        workout: '2026-07-11T08:00',
        date: '2026-07-11',
        weightKg: 100,
        reps: 1,
        setType: 'warmup',
      }),
      makeSet({
        exercise: 'Pull Up (Weighted)',
        workout: '2026-10-16T08:00',
        date: '2026-10-16',
        weightKg: 21.25,
        reps: 5,
      }),
      makeSet({
        exercise: 'Pull Up (Weighted)',
        workout: '2026-10-26T08:00',
        date: '2026-10-26',
        weightKg: 22.5,
        reps: 4,
      }),
      makeSet({
        exercise: 'Pull Up (Weighted)',
        workout: '2026-10-12T08:00',
        date: '2026-10-12',
        weightKg: 22.5,
        reps: 3,
      }),
      makeSet({
        exercise: 'Pull Up (Weighted)',
        workout: '2026-07-10T08:00',
        date: '2026-07-10',
        weightKg: 10,
        reps: 8,
      }),
      makeSet({
        exercise: 'Pull Up (Weighted)',
        workout: '2026-12-04T08:00',
        date: '2026-12-04',
        weightKg: null,
        reps: 4,
        note: 'blank added weight',
      }),
    ];
    const added = buildLiftDetail({
      exercise: 'Pull Up (Weighted)',
      sessions: addedSessions,
      sets: addedSets,
      anchor: '2026-12-23',
    });
    expect(added.header.name).toBe('Pull Up');
    expect(added.header.subtitle).toBe('Weighted · Back');
    expect(added.scoreTitle).toBe('Estimated added weight for 1 rep');
    expect([added.scoreValue, added.scoreUnit]).toEqual(['+40.5', 'kg']);
    expect(added.changeLine).toBe('Up 9 kg on a year ago');
    expect(added.bestSetLine).toBe('+20 kg × 6 on 16 Dec, your best ever');
    expect(added.addedNote).toBe(
      'Counts your body weight (82.6 kg) as part of the lift. Your heaviest single so far is +32.5 kg.',
    );
    expect(added.heaviestSubtitle).toBe(
      'The most added weight you did for at least this many',
    );
    expect(
      added.heaviestTiles.map((tile) => [
        tile.label,
        tile.weightText,
        tile.dateText,
      ]),
    ).toEqual([
      ['1 rep', '+32.5', '17 Jul 2026'],
      ['3 reps', '+22.5', '12 Oct 2026'],
      ['4 reps', '+22.5', '26 Oct 2026'],
      ['5 reps', '+21.25', '16 Oct 2026'],
      ['6 reps', '+20', '16 Dec 2026'],
      ['8 reps', '+10', '10 Jul 2026'],
    ]);
    expect(
      added.workouts.find((row) => row.date === '2026-12-04')?.setsText,
    ).toBe('+0 kg × 4');
    expect(
      added.workouts.find((row) => row.date === '2026-12-16')?.labelsText,
    ).toBe('to failure');
    expect(heaviestSingleAdded(addedSets, 'Pull Up (Weighted)')).toBe(32.5);

    const repsSessions: LiftSession[] = [
      makeSession({
        exercise: 'Pull Up',
        kind: 'reps',
        workout: '2025-12-23T08:00',
        date: '2025-12-23',
        score: 10,
        weightKg: null,
        reps: 10,
      }),
      makeSession({
        exercise: 'Pull Up',
        kind: 'reps',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        score: 12,
        weightKg: null,
        reps: 12,
      }),
    ];
    const repsSets: WorkoutSet[] = [
      makeSet({
        exercise: 'Pull Up',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        weightKg: null,
        reps: 12,
      }),
      makeSet({
        exercise: 'Pull Up',
        workout: '2026-12-01T08:00',
        date: '2026-12-01',
        weightKg: null,
        reps: 1,
      }),
    ];
    const reps = buildLiftDetail({
      exercise: 'Pull Up',
      sessions: repsSessions,
      sets: repsSets,
      anchor: '2026-12-23',
    });
    expect(reps.scoreTitle).toBe('Most reps in a set');
    expect([reps.scoreValue, reps.scoreUnit]).toEqual(['12', 'reps']);
    expect(reps.changeLine).toBe('Up 2 reps on a year ago (+20%)');
    expect(reps.heaviestTiles).toEqual([]);
    expect(reps.heaviestSubtitle).toBeNull();
    expect(reps.addedNote).toBeNull();
    expect(reps.workouts.map((row) => row.setsText)).toEqual(['12 reps', '1 rep']);

    const timeSessions: LiftSession[] = [
      makeSession({
        exercise: 'Plank',
        kind: 'time',
        workout: '2025-12-23T08:00',
        date: '2025-12-23',
        score: 60,
        weightKg: null,
        reps: null,
        seconds: 60,
      }),
      makeSession({
        exercise: 'Plank',
        kind: 'time',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        score: 75,
        weightKg: null,
        reps: null,
        seconds: 75,
      }),
    ];
    const timeSets: WorkoutSet[] = [
      makeSet({
        exercise: 'Plank',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        weightKg: null,
        reps: null,
        seconds: 75,
        setType: 'dropset',
      }),
    ];
    const time = buildLiftDetail({
      exercise: 'Plank',
      sessions: timeSessions,
      sets: timeSets,
      anchor: '2026-12-23',
    });
    expect(time.scoreTitle).toBe('Longest hold');
    expect([time.scoreValue, time.scoreUnit]).toEqual(['75', 's']);
    expect(time.changeLine).toBe('Up 15 s on a year ago (+25%)');
    expect(time.heaviestTiles).toEqual([]);
    expect(time.workouts[0].setsText).toBe('75 s');
    expect(time.workouts[0].labelsText).toBe('drop set');
  });

  it('marks new and stopped lifts and hides the best-ever dot when not at best', () => {
    const newLift = evaluateLift(
      [makeSession({ date: '2026-12-16', workout: '2026-12-16T08:00' })],
      'weight',
      'Chest',
      '2026-12-23',
    )!;
    expect(liftChangeLine(newLift)).toBe('New in the last 90 days');
    const stopped = evaluateLift(
      [
        makeSession({
          date: '2026-06-01',
          workout: '2026-06-01T08:00',
          score: 130,
        }),
      ],
      'weight',
      'Chest',
      '2026-12-23',
    )!;
    expect(stopped.atBestEver).toBe(false);
    expect(liftChangeLine(stopped)).toBe('Stopped · nothing in the last 90 days');
    const chart = buildLiftChart({
      sessions: [
        makeSession({
          date: '2026-06-01',
          workout: '2026-06-01T08:00',
          score: 130,
        }),
        makeSession({
          date: '2026-12-01',
          workout: '2026-12-01T08:00',
          score: 120,
        }),
      ],
      kind: 'weight',
      anchor: '2026-12-23',
      range: 'All',
      name: 'Bench Press',
      changeLine: liftChangeLine(stopped),
    })!;
    expect(chart.bestEver).toBeNull();
    expect(chart.path.match(/M/g)).toHaveLength(2);
    expect(chart.dots).toHaveLength(2);
    expect(chart.aria).toBe(
      'Bench Press over all time. Stopped · nothing in the last 90 days',
    );
  });
});

describe('lift chart ranges, drag snapping and routes (X8)', () => {
  const sessions: LiftSession[] = sortLiftSessions([
    makeSession({
      workout: '2025-12-23T08:00',
      date: '2025-12-23',
      score: 80,
      weightKg: 62,
      reps: 8,
    }),
    makeSession({
      workout: '2026-11-20T08:00',
      date: '2026-11-20',
      score: 80,
      weightKg: 80,
      reps: 1,
    }),
    makeSession({
      workout: '2026-11-24T08:00',
      date: '2026-11-24',
      score: 88.67,
      weightKg: 70,
      reps: 8,
    }),
    makeSession({
      workout: '2026-11-30T08:00',
      date: '2026-11-30',
      score: 91,
      weightKg: 70,
      reps: 9,
    }),
  ]);
  const changeLine = 'Up 11 kg on a year ago (+14%)';

  it('starts 1Y, 3M and All at the right days and keeps the best-ever dot', () => {
    const oneYear = buildLiftChart({
      sessions,
      kind: 'weight',
      anchor: '2026-12-23',
      range: '1Y',
      name: 'Bench Press',
      changeLine,
    })!;
    expect(oneYear.start).toBe('2025-12-23');
    expect(oneYear.end).toBe('2026-12-23');
    expect(oneYear.dots).toHaveLength(4);
    expect(oneYear.dots[0].date).toBe('2025-12-23');
    expect(oneYear.dots[3].date).toBe('2026-11-30');
    expect(oneYear.path.startsWith('M4.0 ')).toBe(true);
    expect(oneYear.path).toMatch(/L282\.0 [\d.]+$/);
    expect(oneYear.bestEver).not.toBeNull();
    expect(oneYear.bestEver!.date).toBe('2026-11-30');
    expect(oneYear.bestEver!.score).toBe(91);
    expect(oneYear.grid.map((line) => line.label)).toEqual(['90', '85', '80']);
    expect(oneYear.xLabels.map((label) => label.label)).toEqual([
      'Dec',
      'Apr',
      'Aug',
      'Dec',
    ]);
    expect(oneYear.aria).toBe(
      'Bench Press over the last year. Up 11 kg on a year ago (+14%)',
    );
    expect(oneYear.dotsPath.split('M')).toHaveLength(5);

    const threeMonths = buildLiftChart({
      sessions,
      kind: 'weight',
      anchor: '2026-12-23',
      range: '3M',
      name: 'Bench Press',
      changeLine,
    })!;
    expect(threeMonths.start).toBe('2026-09-24');
    expect(threeMonths.dots.map((dot) => dot.date)).toEqual([
      '2026-11-20',
      '2026-11-24',
      '2026-11-30',
    ]);
    expect(threeMonths.bestEver).not.toBeNull();

    const all = buildLiftChart({
      sessions,
      kind: 'weight',
      anchor: '2026-12-23',
      range: 'All',
      name: 'Bench Press',
      changeLine,
    })!;
    expect(all.start).toBe('2025-12-23');
    expect(all.xLabels[0].label).toBe('Dec 2025');
    expect(all.xLabels[3].label).toBe('Dec 2026');
    expect(all.aria).toBe(
      'Bench Press over all time. Up 11 kg on a year ago (+14%)',
    );
  });

  it('snaps the drag pill to the nearest workout from the board format', () => {
    const chart = buildLiftChart({
      sessions,
      kind: 'weight',
      anchor: '2026-12-23',
      range: '1Y',
      name: 'Bench Press',
      changeLine,
    })!;
    const index = nearestLiftDotIndex(chart.dots, chart.dots[3].x - 2)!;
    expect(index).toBe(3);
    expect(liftChartPill('weight', chart.dots[index]).text).toBe(
      '30 Nov · 70 kg × 9 · 91 kg',
    );
  });

  it('formats the added chart pill and route APIs for X9', () => {
    const pinnedSessions = [
      makeSession({
        exercise: 'Pull Up (Weighted)',
        kind: 'added',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        score: 40.523,
        weightKg: 20,
        reps: 6,
        bodyKg: 82.6,
      }),
    ];
    const chart = buildLiftChart({
      sessions: pinnedSessions,
      kind: 'added',
      anchor: '2026-12-23',
      range: '1Y',
      name: 'Pull Up',
      changeLine: 'New in the last 90 days',
    })!;
    expect(chart.dots).toHaveLength(1);
    expect(chart.grid.every((line) => line.label.startsWith('+'))).toBe(true);
    expect(liftChartPill('added', chart.dots[0]).text).toBe(
      '16 Dec · +20 kg × 6 · +40.5 kg',
    );
    expect(liftDetailRoute('Bench Press (Barbell)')).toEqual({
      pathname: '/lift/[exercise]',
      params: { exercise: 'Bench Press (Barbell)' },
    });
    expect(liftAllWorkoutsRoute('Bench Press (Barbell)')).toEqual({
      pathname: '/lift/[exercise]',
      params: { exercise: 'Bench Press (Barbell)', all: '1' },
    });
  });
});

describe('persisted pin and muscle preference plans (X8)', () => {
  function prefs(count: number): LiftPreferences[] {
    return Array.from({ length: count }, (_, index) => ({
      exercise: `Lift ${index}`,
      pinOrder: index,
      muscle: index === 0 ? 'Back' : null,
    }));
  }

  it('pins and unpins while preserving muscle, order and the 6-lift cap', () => {
    const six = prefs(6);
    expect(isLiftPinned(six, 'Lift 2')).toBe(true);
    const blocked = planTogglePin(six, 'Seventh');
    expect(blocked).toMatchObject({ pinned: false, blocked: true });
    expect(blocked.prefs).toEqual(six);
    expect(isLiftPinned(blocked.prefs, 'Seventh')).toBe(false);

    const unpinned = planTogglePin(six, 'Lift 2');
    expect(unpinned).toMatchObject({ pinned: false, blocked: false });
    expect(isLiftPinned(unpinned.prefs, 'Lift 2')).toBe(false);
    expect(unpinned.prefs.find((pref) => pref.exercise === 'Lift 0')?.muscle).toBe(
      'Back',
    );
    expect(unpinned.prefs.find((pref) => pref.exercise === 'Lift 3')?.pinOrder).toBe(3);

    const added = planTogglePin(unpinned.prefs, 'Seventh');
    expect(added).toMatchObject({ pinned: true, blocked: false });
    expect(isLiftPinned(added.prefs, 'Seventh')).toBe(true);
    expect(added.prefs.find((pref) => pref.exercise === 'Seventh')?.pinOrder).toBe(6);

    const fromEmpty = planTogglePin([], 'First');
    expect(fromEmpty.pinned).toBe(true);
    expect(fromEmpty.prefs).toEqual([
      { exercise: 'First', pinOrder: 0, muscle: null },
    ]);
  });

  it('changes muscle without touching pin_order and pins without touching muscle', () => {
    const base = prefs(2);
    const muscleChanged = planMuscleChange(base, 'Lift 1', "Don't count");
    expect(muscleChanged.find((pref) => pref.exercise === 'Lift 1')).toEqual({
      exercise: 'Lift 1',
      pinOrder: 1,
      muscle: "Don't count",
    });
    expect(base.find((pref) => pref.exercise === 'Lift 1')?.muscle).toBeNull();

    const newLift = planMuscleChange(base, 'New Lift', 'Chest');
    expect(newLift.find((pref) => pref.exercise === 'New Lift')).toEqual({
      exercise: 'New Lift',
      pinOrder: null,
      muscle: 'Chest',
    });
    const pinned = planTogglePin(newLift, 'New Lift');
    expect(pinned.pinned).toBe(true);
    expect(pinned.prefs.find((pref) => pref.exercise === 'New Lift')).toEqual({
      exercise: 'New Lift',
      pinOrder: 2,
      muscle: 'Chest',
    });

    const header = buildLiftHeader('Bench Press (Barbell)', [
      { exercise: 'Bench Press (Barbell)', pinOrder: 0, muscle: "Don't count" },
    ]);
    expect(header.subtitle).toBe("Barbell · Don't count");
    expect(header.muscleLabel).toBe("Don't count");
    expect(header.selectedMuscle).toBe("Don't count");

    const defaultHeader = buildLiftHeader('Mystery Lift');
    expect(defaultHeader.subtitle).toBe('Not set');
    expect(defaultHeader.selectedMuscle).toBeNull();
  });
});

describe('lift detail row limit', () => {
  const sessions = [
    makeSession({ workout: '2026-11-24T08:00', date: '2026-11-24' }),
    makeSession({ workout: '2026-11-30T08:00', date: '2026-11-30' }),
    makeSession({ workout: '2026-12-16T08:00', date: '2026-12-16' }),
  ];
  const sets = sessions.map((session, index) =>
    makeSet({
      workout: session.workout,
      date: session.date,
      setIndex: index,
      weightKg: 70,
      reps: 5 + index,
    }),
  );

  it('formats only the requested newest rows while keeping the total link label', () => {
    const base = { exercise: 'Bench Press (Barbell)', sessions, sets };
    const full = buildLiftDetail(base);
    const limited = buildLiftDetail({ ...base, workoutLimit: 2 });
    expect(limited.workouts).toEqual(full.workouts.slice(0, 2));
    expect(limited.recentWorkouts).toEqual(full.recentWorkouts.slice(0, 2));
    expect(limited.workoutsLinkLabel).toBe('All 3 workouts');
    expect(limited.heaviestTiles).toEqual(full.heaviestTiles);
    expect(limited.scoreValue).toBe(full.scoreValue);
  });
});

const REAL_CSV = join(__dirname, '../../../.verify/v4/workout_data.csv');
const hasRealCsv = existsSync(REAL_CSV);
const itReal = hasRealCsv ? it : it.skip;

describe('lift detail recent workout comparison (X8)', () => {
  it('compares the last two distinct workouts latest first and keeps same-day timestamps distinct', () => {
    const sessions = [
      makeSession({
        workout: '2026-11-20T08:00',
        date: '2026-11-20',
        score: 80,
        weightKg: 80,
        reps: 1,
      }),
      makeSession({
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        score: 91,
        weightKg: 70,
        reps: 9,
      }),
      makeSession({
        workout: '2026-12-16T17:30',
        date: '2026-12-16',
        score: 70 * (1 + 5 / 30),
        weightKg: 70,
        reps: 5,
      }),
    ];
    const comparison = buildLiftRecentComparison({
      sessions,
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    })!;
    expect(comparison.rows.map((row) => row.roleLabel)).toEqual(['Latest', 'Previous']);
    expect(comparison.rows.map((row) => row.dateLabel)).toEqual([
      '16 Dec 2026 · 17:30',
      '16 Dec 2026 · 08:00',
    ]);
    expect(comparison.rows.map((row) => row.bestSetText)).toEqual([
      '70 kg × 5',
      '70 kg × 9',
    ]);
    expect(comparison.rows.map((row) => row.scoreText)).toEqual(['81.5 kg', '91 kg']);
    expect(comparison.title).toBe('Recent workouts');
    expect(comparison.subtitle).toBe(
      'Your last two workouts for this lift, each with its best set and estimated 1-rep max.',
    );
    expect(comparison.rows[0].lines).toEqual([
      { label: 'Best set', value: '70 kg × 5' },
      { label: 'Estimated 1-rep max', value: '81.5 kg' },
    ]);
    expect(comparison.deltaLine).toBe(
      'Down 9.5 kg (−10%) from the previous workout.',
    );
    expect(comparison.deltaDirection).toBe('down');
    expect(comparison.aria).toContain('Latest workout, 16 Dec 2026 · 17:30');
  });

  it('shows years across a year boundary and converts weights and added scores to lb', () => {
    const weight = buildLiftRecentComparison({
      sessions: [
        makeSession({
          workout: '2026-12-23T08:00',
          date: '2026-12-23',
          score: 70,
          weightKg: 70,
          reps: 1,
        }),
        makeSession({
          workout: '2027-01-05T08:00',
          date: '2027-01-05',
          score: 80,
          weightKg: 80,
          reps: 1,
        }),
      ],
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
      unit: 'lb',
    })!;
    expect(weight.rows.map((row) => row.dateLabel)).toEqual([
      '5 Jan 2027',
      '23 Dec 2026',
    ]);
    expect(weight.rows.map((row) => row.bestSetText)).toEqual([
      '176.4 lb × 1',
      '154.3 lb × 1',
    ]);
    expect(weight.rows.map((row) => row.scoreText)).toEqual(['176.5 lb', '154.5 lb']);
    expect(weight.deltaLine).toBe('Up 22 lb (+14%) from the previous workout.');

    const added = buildLiftRecentComparison({
      sessions: [
        makeSession({
          exercise: 'Pull Up (Weighted)',
          kind: 'added',
          workout: '2025-11-25T08:00',
          date: '2025-11-25',
          score: 31.5,
          weightKg: 7.5,
          reps: 8,
          bodyKg: 82.6,
        }),
        makeSession({
          exercise: 'Pull Up (Weighted)',
          kind: 'added',
          workout: '2026-12-16T08:00',
          date: '2026-12-16',
          score: 40.5,
          weightKg: 20,
          reps: 6,
          bodyKg: 82.6,
        }),
      ],
      exercise: 'Pull Up (Weighted)',
      kind: 'added',
      unit: 'lb',
    })!;
    expect(added.rows.map((row) => row.bestSetText)).toEqual([
      '+44.1 lb × 6',
      '+16.5 lb × 8',
    ]);
    expect(added.rows.map((row) => row.scoreText)).toEqual(['+89.5 lb', '+69.5 lb']);
    expect(added.deltaLine).toBe('Up 20 lb (+29%) from the previous workout.');
  });

  it('formats reps, time and unchanged scores without advice', () => {
    const reps = buildLiftRecentComparison({
      sessions: [
        makeSession({
          exercise: 'Pull Up',
          kind: 'reps',
          workout: '2026-12-01T08:00',
          date: '2026-12-01',
          score: 10,
          weightKg: null,
          reps: 10,
        }),
        makeSession({
          exercise: 'Pull Up',
          kind: 'reps',
          workout: '2026-12-16T08:00',
          date: '2026-12-16',
          score: 12,
          weightKg: null,
          reps: 12,
        }),
      ],
      exercise: 'Pull Up',
      kind: 'reps',
    })!;
    expect(reps.rows.map((row) => row.bestSetText)).toEqual(['12 reps', '10 reps']);
    expect(reps.rows.map((row) => row.scoreText)).toEqual(['12 reps', '10 reps']);
    expect(reps.rows[0].lines).toEqual([
      { label: 'Most reps in a set', value: '12 reps' },
    ]);
    expect(reps.subtitle).toBe(
      'Your last two workouts for this lift, each with its best set and most reps in a set.',
    );
    expect(reps.deltaLine).toBe('Up 2 reps (+20%) from the previous workout.');

    const time = buildLiftRecentComparison({
      sessions: [
        makeSession({
          exercise: 'Plank',
          kind: 'time',
          workout: '2026-12-01T08:00',
          date: '2026-12-01',
          score: 60,
          weightKg: null,
          reps: null,
          seconds: 60,
        }),
        makeSession({
          exercise: 'Plank',
          kind: 'time',
          workout: '2026-12-16T08:00',
          date: '2026-12-16',
          score: 75,
          weightKg: null,
          reps: null,
          seconds: 75,
        }),
      ],
      exercise: 'Plank',
      kind: 'time',
    })!;
    expect(time.rows.map((row) => row.bestSetText)).toEqual(['75 s', '60 s']);
    expect(time.rows.map((row) => row.scoreText)).toEqual(['75 s', '60 s']);
    expect(time.rows[0].lines).toEqual([{ label: 'Longest hold', value: '75 s' }]);
    expect(time.deltaLine).toBe('Up 15 s (+25%) from the previous workout.');

    const same = buildLiftRecentComparison({
      sessions: [
        makeSession({ workout: '2026-12-12T08:00', date: '2026-12-12', score: 40.5 }),
        makeSession({ workout: '2026-12-16T08:00', date: '2026-12-16', score: 40.5 }),
      ],
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    })!;
    expect(same.deltaLine).toBe('Same score as the previous workout.');
    expect(same.deltaDirection).toBe('same');
    expect(JSON.stringify(same)).not.toMatch(/\b(low|warning|should|missed|try)\b/i);
  });

  it('keeps unscored recent workouts visible and never treats a missing score as zero', () => {
    const sessions = [
      makeSession({
        workout: '2026-11-30T08:00',
        date: '2026-11-30',
        score: 91,
        weightKg: 70,
        reps: 9,
      }),
      makeSession({
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        score: null,
        weightKg: null,
        reps: null,
      }),
    ];
    const sets = [
      makeSet({
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        weightKg: null,
        reps: 5,
        setIndex: 0,
      }),
      makeSet({
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        weightKg: null,
        reps: 8,
        setIndex: 1,
      }),
    ];
    const latestMissing = buildLiftRecentComparison({
      sessions,
      sets,
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    })!;
    expect(latestMissing.rows).toHaveLength(2);
    expect(latestMissing.rows[0]).toMatchObject({
      roleLabel: 'Latest',
      dateLabel: '16 Dec 2026',
      hasScore: false,
      scoreText: 'No score',
      bestSetText: '8 reps',
    });
    expect(latestMissing.rows[0].lines).toEqual([
      { label: 'Best set', value: '8 reps' },
      { label: 'Estimated 1-rep max', value: 'No score' },
    ]);
    expect(latestMissing.rows[1].scoreText).toBe('91 kg');
    expect(latestMissing.deltaLine).toBe(
      'The latest workout has no score to compare.',
    );
    expect(latestMissing.deltaDirection).toBe('unavailable');
    expect(JSON.stringify(latestMissing)).not.toMatch(/\b0 kg\b/);
    expect(JSON.stringify(latestMissing)).not.toMatch(/\b0%/);

    const previousMissing = buildLiftRecentComparison({
      sessions: [
        makeSession({
          workout: '2026-11-30T08:00',
          date: '2026-11-30',
          score: null,
          weightKg: null,
          reps: null,
        }),
        makeSession({
          workout: '2026-12-16T08:00',
          date: '2026-12-16',
          score: 81.7,
          weightKg: 70,
          reps: 5,
        }),
      ],
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    })!;
    expect(previousMissing.deltaLine).toBe(
      'The previous workout has no score to compare.',
    );
    expect(previousMissing.rows[1].bestSetText).toBe('—');
    expect(previousMissing.rows[1].lines).toEqual([
      { label: 'Estimated 1-rep max', value: 'No score' },
    ]);

    const bothMissing = buildLiftRecentComparison({
      sessions: [
        makeSession({ score: null, weightKg: null, reps: null }),
        makeSession({
          workout: '2026-12-16T08:00',
          date: '2026-12-16',
          score: null,
          weightKg: null,
          reps: null,
        }),
      ],
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    })!;
    expect(bothMissing.deltaLine).toBe(
      'Neither workout has a score to compare.',
    );
    expect(bothMissing.rows.every((row) => row.scoreText === 'No score')).toBe(true);
    expect(bothMissing.rows.every((row) => row.lines.length === 1)).toBe(true);
    expect(bothMissing.rows[0].lines[0]).toEqual({
      label: 'Estimated 1-rep max',
      value: 'No score',
    });
  });

  it('handles a single workout, no workouts, and keeps the comparison out of the 90-day fields', () => {
    const single = buildLiftRecentComparison({
      sessions: [
        makeSession({
          workout: '2026-12-16T08:00',
          date: '2026-12-16',
          score: 81.7,
          weightKg: 70,
          reps: 5,
        }),
      ],
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    })!;
    expect(single.rows).toHaveLength(1);
    expect(single.title).toBe('Recent workouts');
    expect(single.subtitle).toBe(
      'Your latest workout for this lift, with its best set and estimated 1-rep max.',
    );
    expect(single.subtitle).not.toContain('two');
    expect(single.deltaLine).toBe('Only one workout so far.');
    expect(single.deltaDirection).toBe('unavailable');
    expect(
      buildLiftRecentComparison({
        sessions: [],
        exercise: 'Bench Press (Barbell)',
        kind: 'weight',
      }),
    ).toBeNull();

    const view = buildLiftDetail({
      exercise: 'Bench Press (Barbell)',
      sessions: [
        makeSession({
          workout: '2026-11-20T08:00',
          date: '2026-11-20',
          score: 80,
          weightKg: 80,
          reps: 1,
        }),
        makeSession({
          workout: '2026-11-30T08:00',
          date: '2026-11-30',
          score: 91,
          weightKg: 70,
          reps: 9,
        }),
        makeSession({
          workout: '2026-12-16T08:00',
          date: '2026-12-16',
          score: 81.7,
          weightKg: 70,
          reps: 5,
        }),
      ],
      sets: [],
      anchor: '2026-12-23',
    });
    expect(view.recentComparison?.rows.map((row) => row.dateLabel)).toEqual([
      '16 Dec 2026',
      '30 Nov 2026',
    ]);
    expect(
      view.recentComparison?.rows.map((row) => row.scoreText),
    ).toEqual(['81.5 kg', '91 kg']);
    expect(view.bestSetLine).toBe('70 kg × 9 on 30 Nov, your best ever');
    expect(view.recentComparison?.rows[0].scoreText).not.toBe(view.scoreValue);
  });

  it('keeps the recent comparison to the chosen lift when sessions include other exercises', () => {
    const mixed = [
      // Newer workouts for other lifts must not become the latest and must not claim their workout keys.
      makeSession({
        exercise: 'Squat (Barbell)',
        workout: '2026-12-20T08:00',
        date: '2026-12-20',
        score: 140,
        weightKg: 100,
        reps: 12,
      }),
      makeSession({
        exercise: 'Squat (Barbell)',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        score: 130,
        weightKg: 100,
        reps: 10,
      }),
      makeSession({
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        score: 81.7,
        weightKg: 70,
        reps: 5,
      }),
      makeSession({
        workout: '2026-11-30T08:00',
        date: '2026-11-30',
        score: 91,
        weightKg: 70,
        reps: 9,
      }),
    ];
    const comparison = buildLiftRecentComparison({
      sessions: mixed,
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    })!;
    expect(comparison.rows.map((row) => row.dateLabel)).toEqual([
      '16 Dec 2026',
      '30 Nov 2026',
    ]);
    expect(comparison.rows.map((row) => row.roleLabel)).toEqual(['Latest', 'Previous']);
    expect(comparison.rows.map((row) => row.scoreText)).toEqual(['81.5 kg', '91 kg']);
    expect(comparison.subtitle).toBe(
      'Your last two workouts for this lift, each with its best set and estimated 1-rep max.',
    );

    const onlyOther = buildLiftRecentComparison({
      sessions: [mixed[0], mixed[1]],
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    });
    expect(onlyOther).toBeNull();

    const singleOwn = buildLiftRecentComparison({
      sessions: [mixed[0], mixed[2]],
      exercise: 'Bench Press (Barbell)',
      kind: 'weight',
    })!;
    expect(singleOwn.rows).toHaveLength(1);
    expect(singleOwn.rows[0].workout).toBe('2026-12-16T08:00');
    expect(singleOwn.rows[0].scoreText).toBe('81.5 kg');
    expect(singleOwn.subtitle).toBe(
      'Your latest workout for this lift, with its best set and estimated 1-rep max.',
    );
  });
});

describe('real workout file lift detail (X8)', () => {
  const parsed = hasRealCsv ? parseStrengthCSV(readFileSync(REAL_CSV, 'utf8')) : null;
  const summary = parsed ? summarizeStrength(parsed.sets, 82.6) : null;
  const prefs: LiftPreferences[] = DEFAULT_MAIN_LIFTS.map((exercise, pinOrder) => ({
    exercise,
    pinOrder,
    muscle: null,
  }));

  function detailFor(exercise: string, kind: LiftKind) {
    const sets = parsed!.sets.filter((set) => set.exercise === exercise);
    const sessions = summary!.sessions.filter((session) => session.exercise === exercise);
    return {
      sets,
      sessions,
      view: buildLiftDetail({
        exercise,
        sessions,
        sets,
        prefs,
        anchor: '2026-12-23',
      }),
    };
  }

  itReal('matches the Bench Press board numbers, rows and tiles', () => {
    const { view, sessions } = detailFor('Bench Press (Barbell)', 'weight');
    expect(view.header.name).toBe('Bench Press');
    expect(view.header.subtitle).toBe('Barbell · Chest');
    expect(view.scoreTitle).toBe('Estimated 1-rep max');
    expect([view.scoreValue, view.scoreUnit]).toEqual(['91', 'kg']);
    expect(view.changeLine).toBe('Up 12.5 kg on a year ago (+16%)');
    expect(view.bestSetLine).toBe('70 kg × 9 on 30 Nov, your best ever');
    expect(view.bestSetLineDot).toBe(true);
    expect(view.addedNote).toBeNull();
    expect(view.workouts).toHaveLength(211);
    expect(view.workoutsLinkLabel).toBe('All 211 workouts');
    expect(view.recentWorkouts.map((row) => row.dateLabel)).toEqual([
      '16 Dec',
      '30 Nov',
      '24 Nov',
      '18 Nov',
    ]);
    expect(view.workouts[0].setsText).toBe('70 kg × 5');
    expect(view.workouts[0].labelsText).toBe('RPE 9');
    expect(view.workouts[0].notesText).not.toBeNull();
    expect(view.recentWorkouts[2].setsText).toBe('70 kg × 8\n70 kg × 5');
    expect(view.recentWorkouts[2].labelsText).toBe('RPE 9.5\nto failure');
    expect(
      view.heaviestTiles.map((tile) => [
        tile.label,
        tile.weightText,
        tile.dateText,
      ]),
    ).toEqual([
      ['1 rep', '82', '17 Jul 2026'],
      ['3 reps', '75', '20 Oct 2026'],
      ['5 reps', '75', '3 Nov 2026'],
      ['8 reps', '70', '24 Nov 2026'],
      ['10 reps', '60', '3 Aug 2026'],
      ['12 reps', '52.5', '5 Mar 2026'],
    ]);

    const chart = buildLiftChart({
      sessions,
      kind: 'weight',
      anchor: '2026-12-23',
      range: '1Y',
      name: view.header.name,
      changeLine: view.changeLine,
    })!;
    expect(chart.dots).toHaveLength(64);
    expect(chart.grid.map((line) => line.label)).toEqual(['90', '80', '70']);
    expect(chart.bestEver).not.toBeNull();
    expect(chart.bestEver!.date).toBe('2026-11-30');
    expect(chart.bestEver!.score).toBeCloseTo(91, 10);
    expect(chart.bestEver!.x).toBeCloseTo(4 + (342 / 365) * 278, 10);
    expect(chart.xLabels.map((label) => label.label)).toEqual([
      'Dec',
      'Apr',
      'Aug',
      'Dec',
    ]);
    expect(chart.aria).toBe(
      'Bench Press over the last year. Up 12.5 kg on a year ago (+16%)',
    );
    const all = buildLiftChart({
      sessions,
      kind: 'weight',
      anchor: '2026-12-23',
      range: 'All',
      name: view.header.name,
      changeLine: view.changeLine,
    })!;
    expect(all.start).toBe('2023-05-14');
    expect(all.dots).toHaveLength(211);
    expect(all.grid.map((line) => line.label)).toEqual(['100', '75', '50', '25']);
    const threeMonths = buildLiftChart({
      sessions,
      kind: 'weight',
      anchor: '2026-12-23',
      range: '3M',
      name: view.header.name,
      changeLine: view.changeLine,
    })!;
    expect(threeMonths.start).toBe('2026-09-24');
    expect(threeMonths.dots.length).toBeGreaterThan(0);
  });

  itReal('matches the weighted pull-up board numbers and added explanation', () => {
    const { view, sessions } = detailFor('Pull Up (Weighted)', 'added');
    expect(view.header.name).toBe('Pull Up');
    expect(view.header.subtitle).toBe('Weighted · Back');
    expect(view.scoreTitle).toBe('Estimated added weight for 1 rep');
    expect([view.scoreValue, view.scoreUnit]).toEqual(['+40.5', 'kg']);
    expect(view.changeLine).toBe('Up 9 kg on a year ago');
    expect(view.bestSetLine).toBe('+20 kg × 6 on 16 Dec, your best ever');
    expect(view.bestSetLineDot).toBe(true);
    expect(view.addedNote).toBe(
      'Counts your body weight (82.6 kg) as part of the lift. Your heaviest single so far is +32.5 kg.',
    );
    expect(view.heaviestSubtitle).toBe(
      'The most added weight you did for at least this many',
    );
    expect(
      view.heaviestTiles.map((tile) => [
        tile.label,
        tile.weightText,
        tile.dateText,
      ]),
    ).toEqual([
      ['1 rep', '+32.5', '17 Jul 2026'],
      ['3 reps', '+22.5', '12 Oct 2026'],
      ['4 reps', '+22.5', '26 Oct 2026'],
      ['5 reps', '+21.25', '16 Oct 2026'],
      ['6 reps', '+20', '16 Dec 2026'],
      ['8 reps', '+10', '10 Jul 2026'],
    ]);
    expect(view.workouts).toHaveLength(122);
    expect(view.workoutsLinkLabel).toBe('All 122 workouts');
    expect(view.recentWorkouts.map((row) => row.dateLabel)).toEqual([
      '16 Dec',
      '12 Dec',
      '4 Dec',
      '2 Dec',
    ]);
    expect(view.recentWorkouts.map((row) => [row.setsText, row.labelsText])).toEqual([
      ['+20 kg × 6', 'to failure'],
      ['+20 kg × 6', 'RPE 10'],
      ['+20 kg × 5', 'RPE 10'],
      ['+20 kg × 5', 'RPE 9.5'],
    ]);

    const chart = buildLiftChart({
      sessions,
      kind: 'added',
      anchor: '2026-12-23',
      range: '1Y',
      name: view.header.name,
      changeLine: view.changeLine,
    })!;
    expect(chart.grid.map((line) => line.label)).toEqual(['+40', '+30', '+20']);
    expect(chart.bestEver).not.toBeNull();
    expect(chart.bestEver!.date).toBe('2026-12-16');
    expect(Math.round(chart.bestEver!.score * 10) / 10).toBe(40.5);
    expect(chart.aria).toBe(
      'Pull Up over the last year. Up 9 kg on a year ago',
    );
    expect(liftChartPill('added', chart.dots[chart.dots.length - 1]).text).toBe(
      '16 Dec · +20 kg × 6 · +40.5 kg',
    );
    const all = buildLiftChart({
      sessions,
      kind: 'added',
      anchor: '2026-12-23',
      range: 'All',
      name: view.header.name,
      changeLine: view.changeLine,
    })!;
    expect(all.start).toBe('2025-03-07');
    expect(all.dots).toHaveLength(122);
  });

  itReal('formats reps and time lifts from the real file without heaviest cards', () => {
    const reps = detailFor('Pull Up', 'reps');
    expect(reps.view.scoreTitle).toBe('Most reps in a set');
    expect([reps.view.scoreValue, reps.view.scoreUnit]).toEqual(['12', 'reps']);
    expect(reps.view.heaviestTiles).toEqual([]);
    expect(reps.view.addedNote).toBeNull();

    const timeRows = Object.values(summary!.kinds).filter((kind) => kind === 'time');
    expect(timeRows.length).toBeGreaterThan(0);
    const timeName = Object.keys(summary!.kinds).find(
      (name) => summary!.kinds[name] === 'time',
    )!;
    const time = detailFor(timeName, 'time');
    expect(time.sessions.length).toBeGreaterThan(0);
    expect(time.view.scoreTitle).toBe('Longest hold');
    expect(time.view.heaviestTiles).toEqual([]);
    expect(time.view.addedNote).toBeNull();
  });

  itReal('compares the latest two workouts for bench and weighted pull-ups', () => {
    const bench = detailFor('Bench Press (Barbell)', 'weight').view;
    expect(bench.recentComparison?.rows.map((row) => row.dateLabel)).toEqual([
      '16 Dec 2026',
      '30 Nov 2026',
    ]);
    expect(
      bench.recentComparison?.rows.map((row) => row.bestSetText),
    ).toEqual(['70 kg × 5', '70 kg × 9']);
    expect(
      bench.recentComparison?.rows.map((row) => row.scoreText),
    ).toEqual(['81.5 kg', '91 kg']);
    expect(bench.recentComparison?.deltaLine).toBe(
      'Down 9.5 kg (−10%) from the previous workout.',
    );
    expect(bench.bestSetLine).toBe('70 kg × 9 on 30 Nov, your best ever');

    const pullup = detailFor('Pull Up (Weighted)', 'added').view;
    expect(
      pullup.recentComparison?.rows.map((row) => row.dateLabel),
    ).toEqual(['16 Dec 2026', '12 Dec 2026']);
    expect(
      pullup.recentComparison?.rows.map((row) => row.bestSetText),
    ).toEqual(['+20 kg × 6', '+20 kg × 6']);
    expect(
      pullup.recentComparison?.rows.map((row) => row.scoreText),
    ).toEqual(['+40.5 kg', '+40.5 kg']);
    expect(pullup.recentComparison?.deltaLine).toBe(
      'Same score as the previous workout.',
    );
  });
});
