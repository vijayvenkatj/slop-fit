import { CSVStreamParser, type RawCSVRow } from '../csv';
import { pad2 } from '../dates';
import type {
  ParseStrengthCSVResult,
  SkippedStrengthRow,
  StrengthSetType,
  WorkoutSet,
} from './types';

export const REQUIRED_STRENGTH_COLUMNS = [
  'start_time',
  'exercise_title',
  'set_type',
  'weight_kg',
  'reps',
] as const;

const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const SET_TYPES = new Set(['normal', 'failure', 'warmup', 'dropset']);

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Parse `23 Dec 2026, 16:17` by hand into `2026-12-23T16:17`, local time. */
export function parseStrengthDate(raw: string): string | null {
  const match = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4}),\s*(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const monthKey = match[2].toLowerCase();
  const month = Object.prototype.hasOwnProperty.call(MONTHS, monthKey) ? MONTHS[monthKey] : 0;
  const year = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!month || day < 1 || day > daysInMonth(year, month)) return null;
  if (hour > 23 || minute > 59) return null;
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
}

function columnIndex(header: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  header.forEach((h, i) => {
    const key = h.trim().toLowerCase();
    if (key && !(key in map)) map[key] = i;
  });
  return map;
}

export function strengthHeaderIndex(header: string[]): {
  idx: Record<string, number>;
  missingColumns: string[];
} {
  const idx = columnIndex(header);
  const missingColumns = REQUIRED_STRENGTH_COLUMNS.filter((name) => !(name in idx));
  return { idx, missingColumns: [...missingColumns] };
}

function getCell(cells: string[], idx: Record<string, number>, name: string): string {
  const i = idx[name];
  if (i === undefined) return '';
  return (cells[i] ?? '').trim();
}

function parseNumberField(
  raw: string,
  field: string,
): { ok: true; value: number | null } | { ok: false; why: string } {
  if (raw === '') return { ok: true, value: null };
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
    return { ok: false, why: `${field} “${raw}” is not a number` };
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return { ok: false, why: `${field} “${raw}” is not a number` };
  }
  return { ok: true, value };
}

function parseSetType(raw: string): StrengthSetType {
  return SET_TYPES.has(raw) ? (raw as StrengthSetType) : 'normal';
}

function parseStrengthRow(
  row: RawCSVRow,
  idx: Record<string, number>,
): { set: WorkoutSet | null; skipped: SkippedStrengthRow | null } {
  const cells = row.cells;
  const exercise = getCell(cells, idx, 'exercise_title');
  const fail = (why: string) => ({
    set: null,
    skipped: { row: row.line, exercise, why },
  });

  const startRaw = getCell(cells, idx, 'start_time');
  if (!startRaw) return fail('start_time missing');
  const workout = parseStrengthDate(startRaw);
  if (!workout) return fail(`start_time “${startRaw}” is not a date`);
  if (!exercise) return fail('exercise_title missing');

  const numbers: Record<string, number | null> = {};
  for (const field of ['weight_kg', 'reps', 'distance_km', 'duration_seconds', 'rpe', 'set_index']) {
    const parsed = parseNumberField(getCell(cells, idx, field), field);
    if (!parsed.ok) return fail(parsed.why);
    numbers[field] = parsed.value;
  }

  const asInt = (value: number | null): number | null => (value === null ? null : Math.trunc(value));
  const endedRaw = getCell(cells, idx, 'end_time');
  const note = getCell(cells, idx, 'exercise_notes').replace(/\\n/g, '\n');
  return {
    set: {
      workout,
      workoutTitle: getCell(cells, idx, 'title'),
      ended: endedRaw ? parseStrengthDate(endedRaw) : null,
      date: workout.slice(0, 10),
      exercise,
      setIndex: asInt(numbers.set_index),
      setType: parseSetType(getCell(cells, idx, 'set_type')),
      weightKg: numbers.weight_kg,
      reps: asInt(numbers.reps),
      seconds: asInt(numbers.duration_seconds),
      distanceKm: numbers.distance_km,
      rpe: numbers.rpe,
      note,
    },
    skipped: null,
  };
}

/** Incremental strength CSV parser used by the chunked import screen. */
export class StrengthCSVStreamParser {
  private csv = new CSVStreamParser();
  private idx: Record<string, number> | null = null;
  private sawHeader = false;
  private error: string | undefined;
  private missingColumns: string[] = [];
  sets: WorkoutSet[] = [];
  skipped: SkippedStrengthRow[] = [];
  /** Data rows parsed so far, including skipped rows (drives reading progress). */
  rowsParsed = 0;

  private handleRow(row: RawCSVRow): void {
    if (!this.sawHeader) {
      this.sawHeader = true;
      const header = row.cells.map((c) => c.trim());
      const parsed = strengthHeaderIndex(header);
      this.idx = parsed.idx;
      this.missingColumns = parsed.missingColumns;
      if (parsed.missingColumns.length > 0) {
        this.error = `Missing required columns: ${parsed.missingColumns.join(', ')}`;
      }
      return;
    }
    if (this.error || !this.idx) return;
    this.rowsParsed += 1;
    const result = parseStrengthRow(row, this.idx);
    if (result.set) this.sets.push(result.set);
    if (result.skipped) this.skipped.push(result.skipped);
  }

  push(chunk: string): void {
    for (const row of this.csv.push(chunk)) this.handleRow(row);
  }

  finish(): ParseStrengthCSVResult {
    for (const row of this.csv.finish()) this.handleRow(row);
    if (!this.sawHeader) {
      this.missingColumns = [...REQUIRED_STRENGTH_COLUMNS];
      this.error = `Missing required columns: ${this.missingColumns.join(', ')}`;
    }
    if (this.error) {
      return {
        error: this.error,
        missingColumns: this.missingColumns,
        sets: [],
        skipped: [],
      };
    }
    return { missingColumns: [], sets: this.sets, skipped: this.skipped };
  }
}

/**
 * X4: parse a Hevy-style workout CSV. Rows stay in file order; rows that cannot
 * be read are skipped with their spreadsheet row number and reason.
 */
export function parseStrengthCSV(text: string): ParseStrengthCSVResult {
  const parser = new StrengthCSVStreamParser();
  parser.push(text);
  return parser.finish();
}
