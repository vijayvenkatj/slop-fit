import {
  parseJson,
  parsePrefRows,
  parseSessionRows,
  parseSetRows,
  parseSummarySessionRows,
} from '../strength/rows';

describe('compact strength row parsing (X13)', () => {
  it('parses JSON aggregates and tolerates empty input', () => {
    expect(parseJson(null)).toEqual([]);
    expect(parseJson(undefined)).toEqual([]);
    expect(parseJson('[]')).toEqual([]);
    expect(parseJson('{"not":"array"}')).toEqual([]);
    expect(parseJson('[[1,2]]')).toEqual([[1, 2]]);
  });

  it('maps lift_sessions JSON tuples including null scores and body weight', () => {
    const rows = parseJson(
      JSON.stringify([
        ['Bench Press (Barbell)', '2026-12-23T16:17', '2026-12-23', 'weight', 91, 70, 9, null, 3, 2, null],
        ['Pull Up (Weighted)', '2026-12-16T08:00', '2026-12-16', 'added', 40.5, 20, 6, null, 2, 2, 82.6],
        ['Plank', '2026-12-01T08:00', '2026-12-01', 'time', null, null, null, 75, 1, 0, null],
      ]),
    );
    expect(parseSessionRows(rows)).toEqual([
      {
        exercise: 'Bench Press (Barbell)',
        workout: '2026-12-23T16:17',
        date: '2026-12-23',
        kind: 'weight',
        score: 91,
        weightKg: 70,
        reps: 9,
        seconds: null,
        sets: 3,
        hardSets: 2,
        bodyKg: null,
      },
      {
        exercise: 'Pull Up (Weighted)',
        workout: '2026-12-16T08:00',
        date: '2026-12-16',
        kind: 'added',
        score: 40.5,
        weightKg: 20,
        reps: 6,
        seconds: null,
        sets: 2,
        hardSets: 2,
        bodyKg: 82.6,
      },
      {
        exercise: 'Plank',
        workout: '2026-12-01T08:00',
        date: '2026-12-01',
        kind: 'time',
        score: null,
        weightKg: null,
        reps: null,
        seconds: 75,
        sets: 1,
        hardSets: 0,
        bodyKg: null,
      },
    ]);
  });

  it('sorts preferences by exercise like the list query', () => {
    const rows = parseJson(
      JSON.stringify([
        ['Squat (Barbell)', 1, null],
        ['Bench Press (Barbell)', 0, 'Chest'],
        ['Custom Lift', null, 'Back'],
      ]),
    );
    expect(parsePrefRows(rows)).toEqual([
      { exercise: 'Bench Press (Barbell)', pinOrder: 0, muscle: 'Chest' },
      { exercise: 'Custom Lift', pinOrder: null, muscle: 'Back' },
      { exercise: 'Squat (Barbell)', pinOrder: 1, muscle: null },
    ]);
  });

  it('sorts sets like LIFT_SETS_SQL: newest workout, null index as 0, then insertion order', () => {
    const rows = parseJson(
      JSON.stringify([
        ['2026-11-20T10:00', 'Push', '2026-11-20T11:00', 'Bench Press (Barbell)', 1, 'normal', 70, 8, null, null, null, 'second', 4],
        ['2026-11-20T10:00', 'Push', '2026-11-20T11:00', 'Bench Press (Barbell)', 0, 'normal', 70, 9, null, null, 9, 'RPE note', 3],
        ['2026-11-20T10:00', 'Push', '2026-11-20T11:00', 'Bench Press (Barbell)', null, 'normal', 60, 10, null, null, null, 'warm-ish', 5],
        ['2026-11-20T10:00', 'Push', '2026-11-20T11:00', 'Bench Press (Barbell)', 0, 'failure', 65, 12, null, null, null, 'tie, "quote"\nline', 2],
        ['2026-12-23T16:17', 'Full', null, 'Bench Press (Barbell)', 0, 'warmup', 40, 10, null, null, null, '💪', 8],
      ]),
    );
    const sets = parseSetRows(rows);
    expect(sets.map((set) => set.note)).toEqual([
      '💪',
      'tie, "quote"\nline',
      'RPE note',
      'warm-ish',
      'second',
    ]);
    expect(sets[0]).toMatchObject({
      workout: '2026-12-23T16:17',
      date: '2026-12-23',
      workoutTitle: 'Full',
      ended: null,
      setIndex: 0,
      setType: 'warmup',
      weightKg: 40,
      reps: 10,
      seconds: null,
      distanceKm: null,
      rpe: null,
    });
    expect(sets[3]).toMatchObject({
      setIndex: null,
      setType: 'normal',
      weightKg: 60,
      reps: 10,
    });
    expect(sets[4]).toMatchObject({ setIndex: 1, weightKg: 70, reps: 8 });
  });

  it('maps the 10-column overview tuples with a null stored body weight', () => {
    const rows = parseJson(
      JSON.stringify([
        ['Squat (Barbell)', '2026-10-01T08:00', '2026-10-01', 'weight', 140, 100, 12, null, 3, 3],
      ]),
    );
    expect(parseSummarySessionRows(rows)).toEqual([
      {
        exercise: 'Squat (Barbell)',
        workout: '2026-10-01T08:00',
        date: '2026-10-01',
        kind: 'weight',
        score: 140,
        weightKg: 100,
        reps: 12,
        seconds: null,
        sets: 3,
        hardSets: 3,
        bodyKg: null,
      },
    ]);
  });

});
