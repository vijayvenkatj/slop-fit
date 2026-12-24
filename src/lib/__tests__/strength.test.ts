import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { startOfWeekKey } from '../dates';
import { parseStrengthCSV, parseStrengthDate } from '../strength/parse';
import {
  classifyLiftKind,
  classifyLifts,
  DEFAULT_BODY_KG,
  isAddedLift,
  isHardSet,
  isNotCountedExercise,
  isWorkingSet,
  scoreSet,
  summarizeStrength,
} from '../strength/score';
import type { LiftKind, LiftSession, StrengthSetType, WorkoutSet } from '../strength/types';

const FIXTURE = readFileSync(join(__dirname, 'fixtures/strength-sample.csv'), 'utf8');

function makeSet(overrides: Partial<WorkoutSet> = {}): WorkoutSet {
  return {
    workout: '2025-01-01T08:00',
    workoutTitle: '',
    ended: null,
    date: '2025-01-01',
    exercise: 'Test Lift',
    setIndex: 0,
    setType: 'normal',
    weightKg: null,
    reps: null,
    seconds: null,
    distanceKm: null,
    rpe: null,
    note: '',
    ...overrides,
  };
}

function parseInline(rows: string[], columns: string[] = ['start_time', 'exercise_title', 'set_type', 'weight_kg', 'reps']): WorkoutSet[] {
  const res = parseStrengthCSV([columns.join(','), ...rows].join('\n'));
  expect(res.error).toBeUndefined();
  expect(res.skipped).toEqual([]);
  return res.sets;
}

describe('strength CSV parsing (X4)', () => {
  it('requires the five named columns and reports the missing ones', () => {
    const res = parseStrengthCSV(
      'title,start_time,exercise_title,weight_kg\nWorkout,"01 Jan 2025, 08:00",Bench,60\n',
    );
    expect(res.error).toBe('Missing required columns: set_type, reps');
    expect(res.missingColumns).toEqual(['set_type', 'reps']);
    expect(res.sets).toEqual([]);
    expect(parseStrengthCSV('').missingColumns).toEqual([
      'start_time', 'exercise_title', 'set_type', 'weight_kg', 'reps',
    ]);
  });

  it('parses dates by hand into local ISO and rejects impossible dates', () => {
    expect(parseStrengthDate('23 Dec 2026, 16:17')).toBe('2026-12-23T16:17');
    expect(parseStrengthDate('7 Jan 2025, 9:05')).toBe('2025-01-07T09:05');
    expect(parseStrengthDate('29 Feb 2024, 00:00')).toBe('2024-02-29T00:00');
    expect(parseStrengthDate('23 December 2026, 16:17')).toBe('2026-12-23T16:17');
    expect(parseStrengthDate('29 Feb 2025, 00:00')).toBeNull();
    expect(parseStrengthDate('31 Apr 2025, 10:00')).toBeNull();
    expect(parseStrengthDate('23 Foo 2026, 16:17')).toBeNull();
    expect(parseStrengthDate('1 constructor 2026, 12:00')).toBeNull();
    expect(parseStrengthDate('2026-12-23 16:17')).toBeNull();
    expect(parseStrengthDate('23 Dec 2026 16:17')).toBeNull();
    expect(parseStrengthDate('23 Dec 2026, 24:00')).toBeNull();
    expect(parseStrengthDate('23 Dec 2026, 16:60')).toBeNull();
  });

  it('matches columns in any order and ignores unknown columns', () => {
    const sets = parseInline(
      ['ignored,8,normal,Demo Press (Barbell),60,"02 Jan 2025, 08:05","Note","Title"'],
      ['extra', 'reps', 'set_type', 'exercise_title', 'weight_kg', 'start_time', 'exercise_notes', 'title'],
    );
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({
      workout: '2025-01-02T08:05',
      date: '2025-01-02',
      workoutTitle: 'Title',
      exercise: 'Demo Press (Barbell)',
      setIndex: null,
      setType: 'normal',
      weightKg: 60,
      reps: 8,
      seconds: null,
      distanceKm: null,
      rpe: null,
      note: 'Note',
    });
  });

  it('parses the synthetic fixture with quotes, commas, line breaks, emoji, blanks and skipped rows', () => {
    const res = parseStrengthCSV(FIXTURE);
    expect(res.error).toBeUndefined();
    expect(res.missingColumns).toEqual([]);
    expect(res.sets).toHaveLength(26);
    expect(res.skipped).toEqual([
      { row: 29, exercise: 'Demo Bench (Barbell)', why: 'start_time “31 Feb 2025, 09:00” is not a date' },
      { row: 30, exercise: '', why: 'exercise_title missing' },
      { row: 31, exercise: 'Demo Push Up', why: 'reps “ten” is not a number' },
      { row: 32, exercise: 'Demo Bench (Barbell)', why: 'weight_kg “heavy” is not a number' },
      { row: 33, exercise: 'Demo Bench (Barbell)', why: 'start_time missing' },
      { row: 34, exercise: 'Demo Bench (Barbell)', why: 'rpe “high” is not a number' },
      { row: 35, exercise: 'Demo Bench (Barbell)', why: 'start_time “2025-06-24 09:00” is not a date' },
    ]);

    const bench = res.sets.find(
      (s) => s.exercise === 'Demo Bench (Barbell)' && s.workout === '2025-06-05T18:10',
    )!;
    expect(bench.workoutTitle).toBe('Evening, "heavy" 💪');
    expect(bench.ended).toBe('2025-06-05T18:40');

    const noteSet = res.sets.find(
      (s) => s.exercise === 'Demo Pull Up (Weighted)' && s.workout === '2025-06-12T07:00' && s.setIndex === 0,
    )!;
    expect(noteSet.workoutTitle).toBe('Pull day 🧲');
    expect(noteSet.note).toBe('Felt strong\nNext line\nLiteral slash n');

    const rower = res.sets.find((s) => s.exercise === 'Demo Rower, "Cable" 🚣')!;
    expect(rower.weightKg).toBe(30);
    expect(rower.reps).toBe(10);
    expect(rower.distanceKm).toBe(0.25);

    const unknownType = res.sets.find(
      (s) => s.exercise === 'Demo Push Up' && s.setIndex === 4,
    )!;
    expect(unknownType.setType).toBe('normal');

    const blankReps = res.sets.find(
      (s) => s.exercise === 'Demo Push Up' && s.setIndex === 3,
    )!;
    expect(blankReps.weightKg).toBeNull();
    expect(blankReps.reps).toBeNull();
    expect(blankReps.seconds).toBeNull();
    expect(blankReps.rpe).toBeNull();

    expect(res.sets.some((s) => s.exercise === 'Warm Up')).toBe(true);
    expect(res.sets.some((s) => s.exercise === 'Stretching')).toBe(true);
    expect(res.sets.some((s) => s.setType === 'warmup')).toBe(true);
    expect(res.sets.find((s) => s.exercise === 'Demo Plank' && s.setIndex === 0)!.seconds).toBe(60);
  });
});

describe('working sets, hard sets and lift kinds (X4)', () => {
  it('excludes warmups and the Not counted exercises from working sets', () => {
    const warmup = makeSet({ setType: 'warmup', weightKg: 20, reps: 10 });
    const working = makeSet({ setType: 'dropset', weightKg: 70, reps: 6 });
    const stretching = makeSet({ exercise: 'Stretching', seconds: 30 });
    const warmUp = makeSet({ exercise: 'Warm Up', reps: 10 });
    expect(isWorkingSet(warmup)).toBe(false);
    expect(isWorkingSet(working)).toBe(true);
    expect(isWorkingSet(stretching)).toBe(false);
    expect(isWorkingSet(warmUp)).toBe(false);
    expect(isNotCountedExercise('Stretching')).toBe(true);
    expect(isNotCountedExercise('Warm Up')).toBe(true);
    expect(isNotCountedExercise('Plank')).toBe(false);
  });

  it('marks failure or RPE 9+ working sets as hard', () => {
    const dropset = makeSet({ setType: 'dropset', weightKg: 70, reps: 6 });
    expect(isHardSet(dropset)).toBe(false);
    expect(isHardSet({ ...dropset, rpe: 9 })).toBe(true);
    expect(isHardSet({ ...dropset, setType: 'failure' })).toBe(true);
    expect(isHardSet({ ...dropset, setType: 'failure', exercise: 'Stretching' })).toBe(false);
    expect(isHardSet({ ...dropset, setType: 'warmup', rpe: 10 })).toBe(false);
  });

  it('classifies all four kinds and applies the half-the-sets thresholds', () => {
    const sets = parseInline([
      '"01 Jan 2025, 08:00",Half Weight,normal,50,5,',
      '"01 Jan 2025, 08:00",Half Weight,normal,,10,',
      '"01 Jan 2025, 08:00",Reps Only,normal,,10,',
      '"01 Jan 2025, 08:00",Reps Only,normal,,10,',
      '"01 Jan 2025, 08:00",Reps Only,normal,20,,',
      '"01 Jan 2025, 08:00",Holds,normal,,,60',
      '"01 Jan 2025, 08:00",Weighted Chin Up (Weighted),normal,10,5,',
      '"01 Jan 2025, 08:00",Bench Dip (Weighted),normal,10,5,',
      '"01 Jan 2025, 08:00",Weighted Dip,normal,10,5,',
    ], ['start_time', 'exercise_title', 'set_type', 'weight_kg', 'reps', 'duration_seconds']);
    const kinds = classifyLifts(sets);
    expect(kinds).toEqual({
      'Half Weight': 'weight',
      'Reps Only': 'reps',
      Holds: 'time',
      'Weighted Chin Up (Weighted)': 'added',
      'Bench Dip (Weighted)': 'added',
      'Weighted Dip': 'weight',
    });
    expect(isAddedLift('Pull Up (Weighted)')).toBe(true);
    expect(isAddedLift('Chest Dip (Weighted)')).toBe(true);
    expect(isAddedLift('Pull Up')).toBe(false);
    expect(isAddedLift('Weighted Dip')).toBe(false);
    expect(classifyLiftKind('Holds', sets)).toBe('time');
  });

  it('uses the fixture kinds and per-workout best summaries', () => {
    const parsed = parseStrengthCSV(FIXTURE);
    const { kinds, sessions } = summarizeStrength(parsed.sets, 82.6);
    expect(kinds).toEqual({
      'Demo Bench (Barbell)': 'weight',
      'Demo Pull Up (Weighted)': 'added',
      'Demo Push Up': 'reps',
      'Demo Plank': 'time',
      'Demo Rower, "Cable" 🚣': 'weight',
    });
    expect(sessions).toHaveLength(7);
    const find = (exercise: string, workout: string): LiftSession => {
      const row = sessions.find((s) => s.exercise === exercise && s.workout === workout);
      if (!row) throw new Error(`missing session ${exercise} ${workout}`);
      return row;
    };

    const bench1 = find('Demo Bench (Barbell)', '2025-06-05T18:10');
    expect(bench1.kind).toBe('weight');
    expect(bench1.date).toBe('2025-06-05');
    expect(bench1.score).toBeCloseTo(112);
    expect(bench1.weightKg).toBe(80);
    expect(bench1.reps).toBe(15);
    expect(bench1.seconds).toBeNull();
    expect(bench1.sets).toBe(4);
    expect(bench1.hardSets).toBe(1);
    expect(bench1.bodyKg).toBeNull();

    const bench2 = find('Demo Bench (Barbell)', '2025-01-10T07:30');
    expect(bench2.score).toBeCloseTo(50 * (1 + 5 / 30));
    expect(bench2.weightKg).toBe(50);
    expect(bench2.reps).toBe(5);
    expect(bench2.sets).toBe(4);
    expect(bench2.hardSets).toBe(1);
    expect(bench2.bodyKg).toBeNull();

    const pull1 = find('Demo Pull Up (Weighted)', '2025-06-12T07:00');
    expect(pull1.kind).toBe('added');
    expect(pull1.score).toBeCloseTo((82.6 + 10) * (1 + 5 / 30) - 82.6);
    expect(pull1.weightKg).toBe(10);
    expect(pull1.reps).toBe(5);
    expect(pull1.sets).toBe(4);
    expect(pull1.hardSets).toBe(2);
    expect(pull1.bodyKg).toBe(82.6);

    const pull2 = find('Demo Pull Up (Weighted)', '2025-06-20T07:00');
    expect(pull2.score).toBeCloseTo((82.6 + 20) * (1 + 6 / 30) - 82.6);
    expect(pull2.weightKg).toBe(20);
    expect(pull2.reps).toBe(6);
    expect(pull2.sets).toBe(1);
    expect(pull2.hardSets).toBe(1);
    expect(pull2.bodyKg).toBe(82.6);

    const push = find('Demo Push Up', '2025-06-15T06:30');
    expect(push.kind).toBe('reps');
    expect(push.score).toBe(20);
    expect(push.weightKg).toBeNull();
    expect(push.reps).toBe(20);
    expect(push.seconds).toBeNull();
    expect(push.sets).toBe(4);
    expect(push.hardSets).toBe(1);
    expect(push.bodyKg).toBeNull();

    const plank = find('Demo Plank', '2025-06-16T06:30');
    expect(plank.kind).toBe('time');
    expect(plank.score).toBe(60);
    expect(plank.weightKg).toBeNull();
    expect(plank.reps).toBeNull();
    expect(plank.seconds).toBe(60);
    expect(plank.sets).toBe(3);
    expect(plank.hardSets).toBe(1);
    expect(plank.bodyKg).toBeNull();

    const rower = find('Demo Rower, "Cable" 🚣', '2025-06-22T08:00');
    expect(rower.kind).toBe('weight');
    expect(rower.score).toBeCloseTo(40);
    expect(rower.weightKg).toBe(30);
    expect(rower.reps).toBe(10);
    expect(rower.sets).toBe(1);
    expect(rower.hardSets).toBe(0);
    expect(rower.bodyKg).toBeNull();

    expect(sessions.some((s) => s.exercise === 'Warm Up' || s.exercise === 'Stretching')).toBe(false);
  });
});

describe('set scoring (X4)', () => {
  it('scores weight lifts with single, capped reps and missing weight', () => {
    expect(scoreSet(makeSet({ weightKg: 100, reps: 1 }), 'weight')).toBe(100);
    expect(scoreSet(makeSet({ weightKg: 70, reps: 9 }), 'weight')).toBeCloseTo(91);
    expect(scoreSet(makeSet({ weightKg: 100, reps: 12 }), 'weight')).toBeCloseTo(140);
    expect(scoreSet(makeSet({ weightKg: 100, reps: 20 }), 'weight')).toBeCloseTo(140);
    expect(scoreSet(makeSet({ weightKg: null, reps: 10 }), 'weight')).toBeNull();
    expect(scoreSet(makeSet({ weightKg: 0, reps: 10 }), 'weight')).toBeNull();
    expect(scoreSet(makeSet({ weightKg: 80, reps: null }), 'weight')).toBeNull();
    expect(scoreSet(makeSet({ weightKg: 80, reps: 0 }), 'weight')).toBeNull();
  });

  it('scores added lifts with the body weight and caps reps at 12', () => {
    expect(scoreSet(makeSet({ weightKg: 20, reps: 6 }), 'added', 82.6)).toBeCloseTo(40.52);
    expect(scoreSet(makeSet({ weightKg: 20, reps: 6 }), 'added', 82.6)).toBeCloseTo(40.5, 0);
    expect(scoreSet(makeSet({ weightKg: 7.5, reps: 8 }), 'added', 82.6)).toBeCloseTo(31.5266667);
    expect(scoreSet(makeSet({ weightKg: 20, reps: 1 }), 'added', 82.6)).toBe(20);
    expect(scoreSet(makeSet({ weightKg: null, reps: 6 }), 'added', 82.6)).toBeCloseTo(16.52);
    expect(scoreSet(makeSet({ weightKg: 0, reps: 6 }), 'added', 82.6)).toBeCloseTo(16.52);
    expect(scoreSet(makeSet({ weightKg: null, reps: 1 }), 'added', 82.6)).toBe(0);
    expect(scoreSet(makeSet({ weightKg: 0, reps: 1 }), 'added', 82.6)).toBe(0);
    expect(scoreSet(makeSet({ weightKg: 20, reps: 20 }), 'added', 82.6)).toBeCloseTo(
      (82.6 + 20) * (1 + 12 / 30) - 82.6,
    );
    expect(scoreSet(makeSet({ weightKg: null, reps: 10 }), 'added')).toBeCloseTo(25);
    expect(DEFAULT_BODY_KG).toBe(75);
    expect(scoreSet(makeSet({ weightKg: null, reps: 10 }), 'added', 100)).toBeCloseTo(100 / 3);
    expect(scoreSet(makeSet({ weightKg: null, reps: null }), 'added', 82.6)).toBeNull();
  });

  it('scores reps without a cap and time in seconds', () => {
    expect(scoreSet(makeSet({ reps: 15 }), 'reps')).toBe(15);
    expect(scoreSet(makeSet({ reps: 25 }), 'reps')).toBe(25);
    expect(scoreSet(makeSet({ reps: null }), 'reps')).toBeNull();
    expect(scoreSet(makeSet({ reps: 0 }), 'reps')).toBeNull();
    expect(scoreSet(makeSet({ seconds: 60 }), 'time')).toBe(60);
    expect(scoreSet(makeSet({ seconds: null }), 'time')).toBeNull();
    expect(scoreSet(makeSet({ seconds: 0 }), 'time')).toBeNull();
  });
});

describe('per-workout summaries (X4)', () => {
  it('keeps an unscored working session and a tied best set in file order', () => {
    const sets = parseInline([
      '"01 Jan 2025, 08:00",Mixed Press,normal,50,5',
      '"01 Jan 2025, 08:00",Mixed Press,normal,60,5',
      '"02 Jan 2025, 08:00",Mixed Press,normal,,10',
      '"01 Jan 2025, 08:00",Tie Press,normal,42,7',
      '"01 Jan 2025, 08:00",Tie Press,normal,37,15',
    ]);
    const { sessions } = summarizeStrength(sets);
    const unscored = sessions.find((s) => s.exercise === 'Mixed Press' && s.date === '2025-01-02')!;
    expect(unscored.score).toBeNull();
    expect(unscored.weightKg).toBeNull();
    expect(unscored.reps).toBeNull();
    expect(unscored.sets).toBe(1);
    expect(unscored.kind).toBe('weight');

    const addedSets = parseInline([
      '"01 Jan 2025, 08:00",Pull Up (Weighted),normal,,1',
      '"01 Jan 2025, 08:00",Pull Up (Weighted),normal,0,1',
      '"02 Jan 2025, 08:00",Pull Up (Weighted),normal,20,1',
      '"02 Jan 2025, 08:00",Pull Up (Weighted),normal,,1',
    ]);
    const addedSummary = summarizeStrength(addedSets, 82.6);
    expect(addedSummary.sessions).toHaveLength(2);
    const zeroOnly = addedSummary.sessions.find((s) => s.date === '2025-01-01')!;
    expect(zeroOnly.score).toBeNull();
    expect(zeroOnly.weightKg).toBeNull();
    expect(zeroOnly.reps).toBeNull();
    expect(zeroOnly.sets).toBe(2);
    expect(zeroOnly.hardSets).toBe(0);
    expect(zeroOnly.bodyKg).toBe(82.6);
    const positiveBest = addedSummary.sessions.find((s) => s.date === '2025-01-02')!;
    expect(positiveBest.score).toBe(20);
    expect(positiveBest.weightKg).toBe(20);
    expect(positiveBest.reps).toBe(1);
    expect(positiveBest.sets).toBe(2);

    const tie = sessions.find((s) => s.exercise === 'Tie Press')!;
    expect(tie.score).toBeCloseTo(51.8);
    expect(tie.weightKg).toBe(42);
    expect(tie.reps).toBe(7);
    expect(tie.sets).toBe(2);
  });

  it('lets a later workout of the same exercise be its own summary', () => {
    const sets = parseInline([
      '"01 Jan 2025, 08:00",Demo Row,normal,50,5',
      '"02 Jan 2025, 08:00",Demo Row,normal,60,5',
      '"02 Jan 2025, 08:00",Demo Row,normal,70,1',
    ]);
    const { sessions } = summarizeStrength(sets);
    expect(sessions).toHaveLength(2);
    expect(sessions.map((s) => s.date)).toEqual(['2025-01-01', '2025-01-02']);
    expect(sessions[0].score).toBeCloseTo(50 * (1 + 5 / 30));
    expect(sessions[1].score).toBe(70);
    expect(sessions[1].sets).toBe(2);
  });

  it('only stores body weight on added sessions', () => {
    const parsed = parseStrengthCSV(FIXTURE);
    const { sessions } = summarizeStrength(parsed.sets);
    const added = sessions.filter((s) => s.kind === 'added');
    expect(added).toHaveLength(2);
    expect(added.every((s) => s.bodyKg === 75)).toBe(true);
    expect(sessions.filter((s) => s.kind !== 'added').every((s) => s.bodyKg === null)).toBe(true);
  });
});

interface RealLift {
  kind: LiftKind;
  sessions: number;
  sess?: [string, number, number, number][];
  ever: { v: number } | null;
}

interface RealData {
  workouts: number;
  sets: number;
  first: string;
  lifts: Record<string, RealLift>;
  weeks: [string, number, number][];
  thisWeek: [string, number, number];
}

const REAL_DIR = join(__dirname, '../../../.verify/v4');
const REAL_CSV = join(REAL_DIR, 'workout_data.csv');
const REAL_JSON = join(REAL_DIR, 'data.json');
const hasRealFile = existsSync(REAL_CSV) && existsSync(REAL_JSON);
const itReal = hasRealFile ? it : it.skip;

describe('real workout file (X4)', () => {
  itReal('matches counts, kinds, scores and per-workout summaries from data.json', () => {
    const parsed = parseStrengthCSV(readFileSync(REAL_CSV, 'utf8'));
    expect(parsed.error).toBeUndefined();
    expect(parsed.skipped).toEqual([]);
    expect(parsed.sets).toHaveLength(8548);
    expect(new Set(parsed.sets.map((s) => s.workout)).size).toBe(717);
    expect(new Set(parsed.sets.map((s) => s.exercise)).size).toBe(141);
    expect(parsed.sets.filter(isWorkingSet)).toHaveLength(7919);

    const data = JSON.parse(readFileSync(REAL_JSON, 'utf8')) as RealData;
    const { kinds, sessions } = summarizeStrength(parsed.sets, 82.6);
    expect(Object.keys(kinds)).toHaveLength(139);
    expect(kinds).toEqual(
      Object.fromEntries(Object.entries(data.lifts).map(([name, lift]) => [name, lift.kind])),
    );

    const sessionCounts: Record<string, number> = {};
    for (const session of sessions) {
      sessionCounts[session.exercise] = (sessionCounts[session.exercise] ?? 0) + 1;
    }
    expect(Object.fromEntries(
      Object.keys(data.lifts).map((name) => [name, sessionCounts[name] ?? 0]),
    )).toEqual(
      Object.fromEntries(Object.entries(data.lifts).map(([name, lift]) => [name, lift.sessions])),
    );
    expect(sessions).toHaveLength(3973);

    const maxScore = new Map<string, number>();
    for (const session of sessions) {
      if (session.score === null) continue;
      maxScore.set(session.exercise, Math.max(maxScore.get(session.exercise) ?? -Infinity, session.score));
    }
    for (const [name, lift] of Object.entries(data.lifts)) {
      if (lift.ever === null) {
        expect(maxScore.has(name)).toBe(false);
      } else {
        expect(Math.abs((maxScore.get(name) ?? 0) - lift.ever.v)).toBeLessThanOrEqual(0.0500001);
      }
    }

    const mainLifts = [
      'Bench Press (Barbell)',
      'Squat (Barbell)',
      'Bent Over Row (Barbell)',
      'Pull Up (Weighted)',
    ];
    for (const name of mainLifts) {
      const bestByDate = new Map<string, LiftSession>();
      for (const session of sessions) {
        if (session.exercise !== name) continue;
        const prev = bestByDate.get(session.date);
        if (!prev || (session.score !== null && (prev.score === null || session.score > prev.score))) {
          bestByDate.set(session.date, session);
        }
      }
      const actual = [...bestByDate.values()]
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        .map((s) => ({ date: s.date, score: s.score ?? 0, weight: s.weightKg ?? 0, reps: s.reps ?? 0 }));
      const expected = data.lifts[name].sess ?? [];
      expect(actual).toHaveLength(expected.length);
      expected.forEach(([date, score, weight, reps], i) => {
        expect(actual[i].date).toBe(date);
        expect(Math.abs(actual[i].score - score)).toBeLessThanOrEqual(0.0500001);
        expect(actual[i].weight).toBe(weight);
        expect(actual[i].reps).toBe(reps);
      });
    }

    const weekCounts = new Map<string, { sets: number; hard: number }>();
    for (const set of parsed.sets) {
      if (!isWorkingSet(set)) continue;
      const week = startOfWeekKey(set.date);
      const count = weekCounts.get(week) ?? { sets: 0, hard: 0 };
      count.sets += 1;
      if (isHardSet(set)) count.hard += 1;
      weekCounts.set(week, count);
    }
    for (const [week, setsCount, hardCount] of [...data.weeks, data.thisWeek]) {
      expect(weekCounts.get(week)?.sets ?? 0).toBe(setsCount);
      expect(weekCounts.get(week)?.hard ?? 0).toBe(hardCount);
    }

    const sampleTypes = new Set<StrengthSetType>(parsed.sets.map((s) => s.setType));
    expect(sampleTypes.has('warmup')).toBe(true);
    expect(sampleTypes.has('failure')).toBe(true);
    expect(sampleTypes.has('dropset')).toBe(true);
  });
});
