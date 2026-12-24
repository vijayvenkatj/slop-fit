import { DatabaseSync } from 'node:sqlite';
import { MIGRATION_1, MIGRATION_3, MIGRATION_4, MIGRATION_5 } from '../../db/migrations';
import {
  EmptyStrengthImportError,
  ImportCancelledError,
  replaceStrengthData,
  type StrengthDatabase,
  type StrengthSqlValue,
  type StrengthTransaction,
} from '../strength/store';
import type { WorkoutSet } from '../strength/types';

function makeDatabase(): { raw: DatabaseSync; db: StrengthDatabase } {
  const raw = new DatabaseSync(':memory:');
  const transaction: StrengthTransaction = {
    async runAsync(source, ...params) {
      raw.prepare(source).run(...(params as never[]));
    },
    async execAsync(source) {
      raw.exec(source);
    },
  };
  const db: StrengthDatabase = {
    async getFirstAsync<T>(source: string, ...params: StrengthSqlValue[]) {
      return (raw.prepare(source).get(...(params as never[])) ?? null) as T | null;
    },
    async withExclusiveTransactionAsync(task) {
      raw.exec('BEGIN EXCLUSIVE');
      try {
        await task(transaction);
        raw.exec('COMMIT');
      } catch (err) {
        try {
          raw.exec('ROLLBACK');
        } catch {
          // preserve the original error
        }
        throw err;
      }
    },
  };
  return { raw, db };
}

function migrated(): { raw: DatabaseSync; db: StrengthDatabase } {
  const env = makeDatabase();
  env.raw.exec(MIGRATION_1);
  env.raw.exec(MIGRATION_3);
  env.raw.exec(MIGRATION_4);
  env.raw.exec(MIGRATION_5);
  return env;
}

function makeSet(overrides: Partial<WorkoutSet> = {}): WorkoutSet {
  return {
    workout: '2026-12-23T16:17',
    workoutTitle: 'Push',
    ended: '2026-12-23T17:00',
    date: '2026-12-23',
    exercise: 'Bench Press (Barbell)',
    setIndex: 0,
    setType: 'normal',
    weightKg: 70,
    reps: 9,
    seconds: null,
    distanceKm: null,
    rpe: 8,
    note: 'felt good\nnew line',
    ...overrides,
  };
}

function count(raw: DatabaseSync, table: string): number {
  const row = raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return Number(row.n);
}

describe('v4 migration and storage (X3)', () => {
  it('upgrades existing data safely, adds three tables and indexes, and seeds pins once', () => {
    const env = makeDatabase();
    env.raw.exec(MIGRATION_1);
    env.raw.exec(MIGRATION_3);
    env.raw.exec(MIGRATION_4);
    env.raw
      .prepare('INSERT INTO weights (date, kg, updated_at) VALUES (?, ?, ?)')
      .run('2026-12-20', 82.6, '2026-12-20T08:00:00Z');
    env.raw
      .prepare('INSERT INTO foods (name, name_key, kcal, protein, carbs, fat, fiber, sugar, micros_json, units_json, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run('Roti', 'roti', 120, 3.9, 23.2, 1.5, 3.9, 0, '{}', '[]', 'Custom', '2026-12-20', '2026-12-20');

    env.raw.exec(MIGRATION_5);

    const weight = env.raw.prepare('SELECT kg FROM weights WHERE date = ?').get('2026-12-20') as {
      kg: number;
    };
    expect(weight.kg).toBeCloseTo(82.6);
    expect(count(env.raw, 'foods')).toBe(1);
    expect(count(env.raw, 'workout_sets')).toBe(0);
    expect(count(env.raw, 'lift_sessions')).toBe(0);

    const pins = env.raw
      .prepare('SELECT exercise, pin_order, muscle FROM lift_prefs ORDER BY pin_order')
      .all() as { exercise: string; pin_order: number | null; muscle: string | null }[];
    expect(pins).toEqual([
      { exercise: 'Bench Press (Barbell)', pin_order: 0, muscle: null },
      { exercise: 'Squat (Barbell)', pin_order: 1, muscle: null },
      { exercise: 'Bent Over Row (Barbell)', pin_order: 2, muscle: null },
      { exercise: 'Pull Up (Weighted)', pin_order: 3, muscle: null },
    ]);

    const tables = env.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as { name: string }[];
    expect(tables.map((t) => t.name)).toEqual(
      expect.arrayContaining(['workout_sets', 'lift_sessions', 'lift_prefs']),
    );
    const setIndexes = env.raw.prepare('PRAGMA index_list(workout_sets)').all() as {
      name: string;
    }[];
    expect(setIndexes.map((i) => i.name)).toContain('idx_workout_sets_exercise_workout');
    const sessionIndexes = env.raw.prepare('PRAGMA index_list(lift_sessions)').all() as {
      name: string;
    }[];
    expect(sessionIndexes.map((i) => i.name)).toContain('idx_lift_sessions_date');

    env.raw.prepare("UPDATE lift_prefs SET pin_order = NULL, muscle = 'Chest' WHERE exercise = ?").run('Bench Press (Barbell)');
    env.raw.exec(MIGRATION_5);
    const afterAgain = env.raw
      .prepare('SELECT pin_order, muscle FROM lift_prefs WHERE exercise = ?')
      .get('Bench Press (Barbell)') as { pin_order: number | null; muscle: string | null };
    expect(afterAgain).toEqual({ pin_order: null, muscle: 'Chest' });
    expect(count(env.raw, 'lift_prefs')).toBe(4);
  });

  it('falls back to 75 kg with no weigh-in and uses the latest stored weight otherwise', async () => {
    const env = migrated();
    const sets = [
      makeSet({
        exercise: 'Pull Up (Weighted)',
        weightKg: 20,
        reps: 6,
        setType: 'normal',
        note: 'add',
      }),
      makeSet({
        exercise: 'Bench Press (Barbell)',
        weightKg: 70,
        reps: 9,
        setType: 'warmup',
      }),
    ];

    const first = await replaceStrengthData(env.db, sets);
    expect(first.bodyKg).toBe(75);
    expect(count(env.raw, 'workout_sets')).toBe(2);
    expect(count(env.raw, 'lift_sessions')).toBe(1);
    const addedRow = env.raw
      .prepare('SELECT kind, score, body_kg FROM lift_sessions WHERE exercise = ?')
      .get('Pull Up (Weighted)') as { kind: string; score: number; body_kg: number };
    expect(addedRow.kind).toBe('added');
    expect(addedRow.body_kg).toBe(75);
    expect(addedRow.score).toBeCloseTo((75 + 20) * (1 + 6 / 30) - 75);

    const stored = env.raw
      .prepare('SELECT workout, workout_title, ended, exercise, set_index, set_type, weight_kg, reps, seconds, distance_km, rpe, note FROM workout_sets WHERE exercise = ?')
      .get('Bench Press (Barbell)') as Record<string, unknown>;
    expect(stored).toEqual({
      workout: '2026-12-23T16:17',
      workout_title: 'Push',
      ended: '2026-12-23T17:00',
      exercise: 'Bench Press (Barbell)',
      set_index: 0,
      set_type: 'warmup',
      weight_kg: 70,
      reps: 9,
      seconds: null,
      distance_km: null,
      rpe: 8,
      note: 'felt good\nnew line',
    });

    env.raw
      .prepare('INSERT INTO weights (date, kg, updated_at) VALUES (?, ?, ?)')
      .run('2025-01-01', 80, '2025-01-01T08:00:00Z');
    env.raw
      .prepare('INSERT INTO weights (date, kg, updated_at) VALUES (?, ?, ?)')
      .run('2026-12-20', 82.6, '2026-12-20T08:00:00Z');
    const second = await replaceStrengthData(env.db, sets);
    expect(second.bodyKg).toBeCloseTo(82.6);
    const secondAdded = env.raw
      .prepare('SELECT body_kg FROM lift_sessions WHERE exercise = ?')
      .get('Pull Up (Weighted)') as { body_kg: number };
    expect(secondAdded.body_kg).toBeCloseTo(82.6);
  });

  it('replaces both tables atomically across repeated imports and keeps prefs', async () => {
    const env = migrated();
    env.raw.prepare("UPDATE lift_prefs SET muscle = 'Chest', pin_order = NULL WHERE exercise = ?").run('Bench Press (Barbell)');
    env.raw.prepare("INSERT INTO lift_prefs (exercise, pin_order, muscle) VALUES (?, ?, ?)").run('Custom Lift', 1, 'Back');
    const prefsBefore = env.raw.prepare('SELECT * FROM lift_prefs ORDER BY exercise').all();

    const firstSets = [
      makeSet({ workout: '2026-12-20T08:00', date: '2026-12-20', exercise: 'Squat (Barbell)' }),
      makeSet({ workout: '2026-12-20T08:00', date: '2026-12-20', exercise: 'Squat (Barbell)', setIndex: 1 }),
    ];
    await replaceStrengthData(env.db, firstSets);
    expect(count(env.raw, 'workout_sets')).toBe(2);
    expect(count(env.raw, 'lift_sessions')).toBe(1);

    const secondSets = [
      makeSet({ workout: '2026-12-23T16:17', date: '2026-12-23', exercise: 'Bench Press (Barbell)', weightKg: 70, reps: 9 }),
      makeSet({ workout: '2026-12-23T16:17', date: '2026-12-23', exercise: 'Bench Press (Barbell)', setIndex: 1, weightKg: 60, reps: 10 }),
      makeSet({ workout: '2026-12-23T16:17', date: '2026-12-23', exercise: 'Bent Over Row (Barbell)', setIndex: 2, weightKg: 50, reps: 8 }),
    ];
    const result = await replaceStrengthData(env.db, secondSets);
    expect(result).toEqual({
      bodyKg: 75,
      setsStored: 3,
      sessionsStored: 2,
    });
    expect(count(env.raw, 'workout_sets')).toBe(3);
    expect(count(env.raw, 'lift_sessions')).toBe(2);
    const squatRows = env.raw
      .prepare('SELECT COUNT(*) AS n FROM lift_sessions WHERE exercise = ?')
      .get('Squat (Barbell)') as { n: number };
    expect(Number(squatRows.n)).toBe(0);
    const sessions = env.raw
      .prepare('SELECT exercise, workout, date, kind, score, weight_kg, reps, sets, hard_sets, body_kg FROM lift_sessions ORDER BY exercise')
      .all() as Record<string, unknown>[];
    expect(sessions.map((s) => s.exercise)).toEqual(['Bench Press (Barbell)', 'Bent Over Row (Barbell)']);
    expect(sessions[0]).toMatchObject({
      workout: '2026-12-23T16:17',
      date: '2026-12-23',
      kind: 'weight',
      score: 91,
      weight_kg: 70,
      reps: 9,
      sets: 2,
      hard_sets: 0,
      body_kg: null,
    });

    const prefsAfter = env.raw.prepare('SELECT * FROM lift_prefs ORDER BY exercise').all();
    expect(prefsAfter).toEqual(prefsBefore);
  });

  it('rejects empty input before touching the database', async () => {
    const env = migrated();
    await replaceStrengthData(env.db, [makeSet()]);
    expect(count(env.raw, 'workout_sets')).toBe(1);
    expect(count(env.raw, 'lift_sessions')).toBe(1);

    let reads = 0;
    let transactions = 0;
    const guarded: StrengthDatabase = {
      async getFirstAsync<T>(source: string, ...params: StrengthSqlValue[]) {
        reads += 1;
        return env.db.getFirstAsync<T>(source, ...params);
      },
      async withExclusiveTransactionAsync(task) {
        transactions += 1;
        return env.db.withExclusiveTransactionAsync(task);
      },
    };

    await expect(replaceStrengthData(guarded, [])).rejects.toBeInstanceOf(EmptyStrengthImportError);
    expect(reads).toBe(0);
    expect(transactions).toBe(0);
    expect(count(env.raw, 'workout_sets')).toBe(1);
    expect(count(env.raw, 'lift_sessions')).toBe(1);
  });

  it('rolls back partial writes when cancelled or when a later batch fails', async () => {
    const env = migrated();
    const oldSet = makeSet({ workout: '2026-01-01T08:00', date: '2026-01-01', exercise: 'Old Press' });
    await replaceStrengthData(env.db, [oldSet]);
    expect(count(env.raw, 'workout_sets')).toBe(1);
    expect(count(env.raw, 'lift_sessions')).toBe(1);

    const many: WorkoutSet[] = [];
    for (let i = 0; i < 150; i++) {
      many.push(
        makeSet({
          workout: `2026-12-23T16:${String(i % 60).padStart(2, '0')}`,
          date: '2026-12-23',
          exercise: 'New Press',
          setIndex: i,
        }),
      );
    }
    let cancel = false;
    await expect(
      replaceStrengthData(env.db, many, {
        onProgress: (p) => {
          if (p.setsWritten > 0) cancel = true;
        },
        isCancelled: () => cancel,
      }),
    ).rejects.toBeInstanceOf(ImportCancelledError);

    expect(count(env.raw, 'workout_sets')).toBe(1);
    expect(count(env.raw, 'lift_sessions')).toBe(1);
    const old = env.raw.prepare('SELECT exercise FROM workout_sets').get() as { exercise: string };
    expect(old.exercise).toBe('Old Press');
    const partial = env.raw
      .prepare('SELECT COUNT(*) AS n FROM workout_sets WHERE exercise = ?')
      .get('New Press') as { n: number };
    expect(Number(partial.n)).toBe(0);
  });
});
