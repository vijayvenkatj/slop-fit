import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { CSVStreamParser, parseCSV } from '../csv';
import { formatDateWithYear } from '../dates';
import {
  analyzeStrengthImport,
  formatCount,
  formatFileSize,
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
