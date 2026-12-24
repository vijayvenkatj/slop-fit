import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { CSVStreamParser, parseCSV } from '../csv';
import { formatDateWithYear } from '../dates';
import {
  analyzeStrengthImport,
  formatCount,
  formatFileSize,
  readingProgressFraction,
  savingProgress,
} from '../strength/import';
import { parseStrengthCSV, StrengthCSVStreamParser } from '../strength/parse';
import type { WorkoutSet } from '../strength/types';

const FIXTURE = readFileSync(join(__dirname, 'fixtures/strength-sample.csv'), 'utf8');

function parseChunks(text: string, size: number) {
  const parser = new StrengthCSVStreamParser();
  for (let i = 0; i < text.length; i += size) {
    parser.push(text.slice(i, i + size));
  }
  return parser.finish();
}

function set(overrides: Partial<WorkoutSet> = {}): WorkoutSet {
  return {
    workout: '2026-12-23T16:17',
    workoutTitle: 'Upper A',
    ended: null,
    date: '2026-12-23',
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

describe('chunked CSV and strength reading (X1)', () => {
  it('streams quoted fields, doubled quotes, CRLF and BOM across chunk boundaries', () => {
    const csv =
      '\uFEFFname,note,line\r\n' +
      '"Bench, ""heavy""","first line\r\nsecond line",12\r\n' +
      '"Roti","tail",13\r\n';
    for (const size of [1, 2, 3, 5, 7, 50]) {
      const parser = new CSVStreamParser();
      const rows = [];
      for (let i = 0; i < csv.length; i += size) rows.push(...parser.push(csv.slice(i, i + size)));
      rows.push(...parser.finish());
      expect(rows).toHaveLength(3);
      expect(rows[0].cells).toEqual(['name', 'note', 'line']);
      expect(rows[0].line).toBe(1);
      expect(rows[1].cells).toEqual(['Bench, "heavy"', 'first line\r\nsecond line', '12']);
      expect(rows[2].cells).toEqual(['Roti', 'tail', '13']);
      expect(rows[2].line).toBe(4);
    }
    expect(parseCSV(csv).header).toEqual(['name', 'note', 'line']);
  });

  it('matches whole-file strength parsing for every chunk size', () => {
    const whole = parseStrengthCSV(FIXTURE);
    for (const size of [1, 2, 7, 31, 256]) {
      const streamed = parseChunks(FIXTURE, size);
      expect(streamed.error).toBeUndefined();
      expect(streamed.missingColumns).toEqual([]);
      expect(streamed.sets).toEqual(whole.sets);
      expect(streamed.skipped).toEqual(whole.skipped);
    }
  });

  it('reports missing columns before parsing rows and counts parsed rows for progress', () => {
    const parser = new StrengthCSVStreamParser();
    parser.push('start_time,exercise_title,weight_kg\n');
    const result = parser.finish();
    expect(result.error).toBe('Missing required columns: set_type, reps');
    expect(result.missingColumns).toEqual(['set_type', 'reps']);
    expect(result.sets).toEqual([]);
    expect(parser.rowsParsed).toBe(0);
  });

  it('shows reading progress including quoted multiline rows', () => {
    const parser = new StrengthCSVStreamParser();
    const header = 'start_time,exercise_title,set_type,weight_kg,reps,exercise_notes\n';
    parser.push(header);
    parser.push('"01 Jan 2025, 08:00",Bench,normal,60,5,"one\n');
    expect(parser.rowsParsed).toBe(0);
    parser.push('two"\n');
    expect(parser.rowsParsed).toBe(1);
    parser.push('"02 Jan 2025, 08:00",Squat,normal,100,5,\n');
    expect(parser.rowsParsed).toBe(2);
    const result = parser.finish();
    expect(result.sets).toHaveLength(2);
    expect(result.sets[0].note).toBe('one\ntwo');
  });
});

describe('import preview and fewer-workout comparison (X1/X2)', () => {
  it('counts workouts, sets, exercises, dates and new keys exactly', () => {
    const sets = [
      set({ workout: '2026-12-20T08:00', date: '2026-12-20', workoutTitle: 'Lower', exercise: 'Squat (Barbell)' }),
      set({ workout: '2026-12-23T16:17', date: '2026-12-23', workoutTitle: 'chumma' }),
      set({ workout: '2026-12-23T16:17', date: '2026-12-23', workoutTitle: 'chumma', exercise: 'Squat (Barbell)' }),
      set({ workout: '2026-12-23T16:18', date: '2026-12-23', workoutTitle: 'Upper B' }),
      set({ workout: '2026-12-21T07:00', date: '2026-12-21', workoutTitle: 'Upper A' }),
      set({ workout: '2026-12-22T07:00', date: '2026-12-22', workoutTitle: 'Pull' }),
      set({ workout: '2026-12-19T07:00', date: '2026-12-19', workoutTitle: 'Push' }),
    ];
    const skipped = [{ row: 9, exercise: 'Bad', why: 'reps “ten” is not a number' }];
    const saved = ['2026-12-20T08:00', '2026-12-01T08:00'];
    const analysis = analyzeStrengthImport(sets, skipped, saved);
    expect(analysis.preview.workoutCount).toBe(6);
    expect(analysis.preview.setCount).toBe(7);
    expect(analysis.preview.exerciseCount).toBe(2);
    expect(analysis.preview.newWorkoutCount).toBe(5);
    expect(analysis.preview.newWorkouts.map((w) => w.workout)).toEqual([
      '2026-12-23T16:18',
      '2026-12-23T16:17',
      '2026-12-22T07:00',
      '2026-12-21T07:00',
    ]);
    expect(analysis.preview.newWorkouts[1]).toEqual({
      workout: '2026-12-23T16:17',
      date: '2026-12-23',
      title: 'chumma',
      sets: 2,
    });
    expect(analysis.preview.firstDate).toBe('2026-12-19');
    expect(analysis.preview.lastDate).toBe('2026-12-23');
    expect(analysis.preview.skipped).toEqual(skipped);
    expect(analysis.saved).toEqual({ workoutCount: 2, latestDate: '2026-12-20' });
    expect(analysis.removedCount).toBe(1);
    expect(analysis.isFewer).toBe(false);
  });

  it('uses actual removed count and only prompts when fewer workouts arrive', () => {
    const sets = [set({ workout: '2026-12-23T16:17' }), set({ workout: '2026-12-22T07:00', date: '2026-12-22' })];
    const saved = [
      '2026-12-23T16:17',
      '2026-12-20T08:00',
      '2026-12-19T08:00',
      '2026-12-18T08:00',
    ];
    const analysis = analyzeStrengthImport(sets, [], saved);
    expect(analysis.preview.newWorkoutCount).toBe(1);
    expect(analysis.saved.workoutCount).toBe(4);
    expect(analysis.incoming.workoutCount).toBe(2);
    expect(analysis.removedCount).toBe(3);
    expect(analysis.isFewer).toBe(true);

    const sameCount = analyzeStrengthImport(
      [
        set({ workout: '2026-12-23T16:17' }),
        set({ workout: '2026-12-22T07:00', date: '2026-12-22' }),
      ],
      [],
      ['2026-12-23T16:17', '2026-12-21T07:00'],
    );
    expect(sameCount.removedCount).toBe(1);
    expect(sameCount.isFewer).toBe(false);

    const emptySaved = analyzeStrengthImport([], [], []);
    expect(emptySaved.isFewer).toBe(false);
    expect(emptySaved.preview.firstDate).toBeNull();
    expect(analyzeStrengthImport([], [], ['2026-01-01T08:00']).isFewer).toBe(true);
  });

  it('shows zero usable workouts with skipped details for header-only and all-skipped files', () => {
    const saved = ['2026-12-23T16:17', '2026-12-22T07:00'];
    const headerOnly = parseStrengthCSV('start_time,exercise_title,set_type,weight_kg,reps\n');
    expect(headerOnly.error).toBeUndefined();
    const headerAnalysis = analyzeStrengthImport(headerOnly.sets, headerOnly.skipped, saved);
    expect(headerAnalysis.preview).toMatchObject({
      workoutCount: 0,
      newWorkoutCount: 0,
      newWorkouts: [],
      setCount: 0,
      exerciseCount: 0,
      firstDate: null,
      lastDate: null,
      skippedCount: 0,
      skipped: [],
    });
    expect(headerAnalysis.incoming.workoutCount).toBe(0);
    expect(headerAnalysis.removedCount).toBe(2);
    expect(headerAnalysis.isFewer).toBe(true);

    const allSkippedCSV =
      'start_time,exercise_title,set_type,weight_kg,reps\n' +
      '"31 Feb 2025, 09:00",Bench Press (Barbell),normal,60,5\n' +
      '"24 Dec 2026, 09:00",,normal,60,5\n' +
      '"24 Dec 2026, 10:00",Demo Push Up,normal,,ten\n';
    const allSkipped = parseStrengthCSV(allSkippedCSV);
    expect(allSkipped.error).toBeUndefined();
    expect(allSkipped.sets).toEqual([]);
    expect(allSkipped.skipped).toHaveLength(3);
    const skippedAnalysis = analyzeStrengthImport(allSkipped.sets, allSkipped.skipped, saved);
    expect(skippedAnalysis.preview).toMatchObject({
      workoutCount: 0,
      newWorkoutCount: 0,
      newWorkouts: [],
      setCount: 0,
      exerciseCount: 0,
      firstDate: null,
      lastDate: null,
      skippedCount: 3,
    });
    expect(skippedAnalysis.preview.skipped).toEqual([
      {
        row: 2,
        exercise: 'Bench Press (Barbell)',
        why: 'start_time “31 Feb 2025, 09:00” is not a date',
      },
      { row: 3, exercise: '', why: 'exercise_title missing' },
      { row: 4, exercise: 'Demo Push Up', why: 'reps “ten” is not a number' },
    ]);
    expect(skippedAnalysis.removedCount).toBe(2);
    expect(skippedAnalysis.isFewer).toBe(true);

    const emptySaved = analyzeStrengthImport(headerOnly.sets, headerOnly.skipped, []);
    expect(emptySaved.isFewer).toBe(false);
    expect(emptySaved.removedCount).toBe(0);
  });

  it('keeps full preview details for a smaller file with skipped rows', () => {
    const csv =
      'title,start_time,end_time,exercise_title,set_index,set_type,weight_kg,reps\n' +
      'Lower,"20 Dec 2026, 08:00","20 Dec 2026, 08:40",Squat (Barbell),0,normal,80,8\n' +
      'Lower,"20 Dec 2026, 08:00","20 Dec 2026, 08:40",Squat (Barbell),1,normal,80,8\n' +
      'Bench,"22 Dec 2026, 07:00","22 Dec 2026, 08:00",Bench Press (Barbell),0,normal,60,8\n' +
      'Bad,"31 Feb 2026, 09:00","31 Feb 2026, 10:00",Bench Press (Barbell),0,normal,60,8\n';
    const parsed = parseStrengthCSV(csv);
    expect(parsed.error).toBeUndefined();
    const saved = ['2026-12-23T16:17', '2026-12-20T08:00', '2026-12-18T08:00'];
    const analysis = analyzeStrengthImport(parsed.sets, parsed.skipped, saved);
    expect(analysis.preview).toMatchObject({
      workoutCount: 2,
      newWorkoutCount: 1,
      setCount: 3,
      exerciseCount: 2,
      firstDate: '2026-12-20',
      lastDate: '2026-12-22',
      skippedCount: 1,
    });
    expect(analysis.preview.newWorkouts).toEqual([
      { workout: '2026-12-22T07:00', date: '2026-12-22', title: 'Bench', sets: 1 },
    ]);
    expect(analysis.preview.skipped).toEqual([
      {
        row: 5,
        exercise: 'Bench Press (Barbell)',
        why: 'start_time “31 Feb 2026, 09:00” is not a date',
      },
    ]);
    expect(analysis.removedCount).toBe(2);
    expect(analysis.saved).toEqual({ workoutCount: 3, latestDate: '2026-12-23' });
    expect(analysis.incoming).toEqual({
      workoutCount: 2,
      latestDate: '2026-12-22',
      firstDate: '2026-12-20',
    });
    expect(analysis.isFewer).toBe(true);
  });

  it('formats counts, decimal file sizes and dates with years for the boards', () => {
    expect(formatCount(8548)).toBe('8,548');
    expect(formatCount(717)).toBe('717');
    expect(formatFileSize(943782)).toBe('944 KB');
    expect(formatFileSize(12_000)).toBe('12 KB');
    expect(formatFileSize(1_250_000)).toBe('1.3 MB');
    expect(formatDateWithYear('2023-05-14')).toBe('14 May 2023');
    expect(formatDateWithYear('2026-12-23')).toBe('23 Dec 2026');
  });
});

describe('import progress stays monotonic across stages (X1/X2)', () => {
  it('hands off from counting bytes to parsing rows without restarting at zero', () => {
    const fractions = [
      readingProgressFraction('counting', 0),
      readingProgressFraction('counting', 0.25),
      readingProgressFraction('counting', 1),
      readingProgressFraction('parsing', 0),
      readingProgressFraction('parsing', 0.5),
      readingProgressFraction('parsing', 1),
    ];
    expect(fractions).toEqual([0, 0.025, 0.1, 0.1, 0.55, 1]);
    for (let i = 1; i < fractions.length; i++) {
      expect(fractions[i]).toBeGreaterThanOrEqual(fractions[i - 1]);
    }
    expect(readingProgressFraction('parsing', Number.NaN)).toBe(0.1);
  });

  it('hands off from set inserts to session inserts without dropping', () => {
    const reports = [
      { setsWritten: 0, totalSets: 150, sessionsWritten: 0, totalSessions: 2 },
      { setsWritten: 70, totalSets: 150, sessionsWritten: 0, totalSessions: 2 },
      { setsWritten: 140, totalSets: 150, sessionsWritten: 0, totalSessions: 2 },
      { setsWritten: 150, totalSets: 150, sessionsWritten: 0, totalSessions: 2 },
      { setsWritten: 150, totalSets: 150, sessionsWritten: 1, totalSessions: 2 },
      { setsWritten: 150, totalSets: 150, sessionsWritten: 2, totalSessions: 2 },
    ];
    const results = reports.map((report) => savingProgress(report));
    const expectedFractions = [0, 0.42, 0.84, 0.9, 0.95, 1];
    results.forEach((result, index) => {
      expect(result.fraction).toBeCloseTo(expectedFractions[index], 10);
    });
    expect(results[0].label).toBe('Saving 0 of 150 sets');
    expect(results[5].label).toBe('Saving 150 of 150 sets');
    for (let i = 1; i < results.length; i++) {
      expect(results[i].fraction).toBeGreaterThanOrEqual(results[i - 1].fraction);
    }

    const sessionsOnly = [
      { setsWritten: 0, totalSets: 0, sessionsWritten: 0, totalSessions: 2 },
      { setsWritten: 0, totalSets: 0, sessionsWritten: 1, totalSessions: 2 },
      { setsWritten: 0, totalSets: 0, sessionsWritten: 2, totalSessions: 2 },
    ].map((report) => savingProgress(report));
    expect(sessionsOnly.map((r) => r.fraction)).toEqual([0, 0.5, 1]);
    expect(sessionsOnly[0].label).toBe('Saving…');

    const setsOnly = [
      { setsWritten: 0, totalSets: 4, sessionsWritten: 0, totalSessions: 0 },
      { setsWritten: 2, totalSets: 4, sessionsWritten: 0, totalSessions: 0 },
      { setsWritten: 4, totalSets: 4, sessionsWritten: 0, totalSessions: 0 },
    ].map((report) => savingProgress(report));
    expect(setsOnly.map((r) => r.fraction)).toEqual([0, 0.5, 1]);
    expect(savingProgress({ setsWritten: 0, totalSets: 0, sessionsWritten: 0, totalSessions: 0 })).toEqual({
      label: 'Saving…',
      fraction: 1,
    });
  });
});

describe('real workout file preview (X1)', () => {
  const REAL_CSV = join(__dirname, '../../../.verify/v4/workout_data.csv');
  const itReal = existsSync(REAL_CSV) ? it : it.skip;

  itReal('matches counts, date range, exercises and new keys from the real file', () => {
    const text = readFileSync(REAL_CSV, 'utf8');
    const streamed = parseChunks(text, 4096);
    expect(streamed.skipped).toEqual([]);
    const keys = [...new Set(streamed.sets.map((s) => s.workout))].sort();
    const lastFour = new Set(keys.slice(-4));
    const older = keys.filter((k) => !lastFour.has(k));
    const analysis = analyzeStrengthImport(streamed.sets, streamed.skipped, older);
    expect(analysis.preview.workoutCount).toBe(717);
    expect(analysis.preview.setCount).toBe(8548);
    expect(analysis.preview.exerciseCount).toBe(141);
    expect(analysis.preview.firstDate).toBe('2023-05-14');
    expect(analysis.preview.lastDate).toBe('2026-12-23');
    expect(analysis.preview.newWorkoutCount).toBe(4);
    expect(analysis.preview.newWorkouts).toHaveLength(4);
    expect(analysis.preview.newWorkouts.every((w) => lastFour.has(w.workout))).toBe(true);
    expect(analysis.preview.skippedCount).toBe(0);
  });
});
