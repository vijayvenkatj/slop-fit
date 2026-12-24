import {
  convertMicro,
  formatNumber,
  nutrientName,
  nutrientUnit,
  NUTRIENT_KEYS,
  parseNumberInput,
  per100FromReference,
  normalizeNutrientKey,
  type Micros,
  type MicroUnit,
} from './nutrition';
import { foodNutrientsPer100, microKeyFromColumn, normalizeNameKey, type Food } from './foods';
import type { CustomUnit } from './units';

export interface SkippedRow {
  row: number;
  name: string;
  why: string;
}

export interface ParsedImportOp {
  kind: 'add' | 'update';
  existingId?: number;
  food: Food;
}

export interface ImportResult {
  error?: string;
  ops: ParsedImportOp[];
  added: number;
  updated: number;
  skipped: SkippedRow[];
  report: string;
}

export interface RawCSVRow {
  line: number;
  cells: string[];
}

/**
 * Incremental CSV reader. The same state machine backs parseCSV and the
 * chunked workout importer, so quoted commas, doubled quotes and line breaks
 * can span chunk boundaries.
 */
export class CSVStreamParser {
  private cells: string[] = [];
  private field = '';
  private inQuotes = false;
  private pendingQuote = false;
  private ignoreNextLF = false;
  private bomChecked = false;
  private line = 1;
  private rowStartLine = 1;

  private emit(out: RawCSVRow[]): void {
    this.cells.push(this.field);
    this.field = '';
    const cells = this.cells;
    this.cells = [];
    if (cells.some((c) => c.trim() !== '')) out.push({ line: this.rowStartLine, cells });
  }

  push(chunk: string): RawCSVRow[] {
    const out: RawCSVRow[] = [];
    if (!chunk) return out;
    let text = chunk;
    if (!this.bomChecked) {
      this.bomChecked = true;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    }
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (this.ignoreNextLF) {
        this.ignoreNextLF = false;
        if (ch === '\n') continue;
      }
      if (this.pendingQuote) {
        this.pendingQuote = false;
        if (ch === '"') {
          this.field += '"';
          continue;
        }
        this.inQuotes = false;
      }
      if (this.inQuotes) {
        if (ch === '"') {
          if (i + 1 < text.length) {
            if (text[i + 1] === '"') {
              this.field += '"';
              i++;
            } else {
              this.inQuotes = false;
            }
          } else {
            this.pendingQuote = true;
          }
        } else {
          if (ch === '\n') this.line++;
          this.field += ch;
        }
        continue;
      }
      if (ch === '"') {
        this.inQuotes = true;
      } else if (ch === ',') {
        this.cells.push(this.field);
        this.field = '';
      } else if (ch === '\r') {
        this.emit(out);
        this.line++;
        this.rowStartLine = this.line;
        this.ignoreNextLF = true;
      } else if (ch === '\n') {
        this.emit(out);
        this.line++;
        this.rowStartLine = this.line;
      } else {
        this.field += ch;
      }
    }
    return out;
  }

  finish(): RawCSVRow[] {
    const out: RawCSVRow[] = [];
    if (this.pendingQuote) {
      this.pendingQuote = false;
      this.inQuotes = false;
    }
    if (this.field.length > 0 || this.cells.length > 0) this.emit(out);
    return out;
  }
}

function parseCSVRows(text: string): RawCSVRow[] {
  const parser = new CSVStreamParser();
  return [...parser.push(text), ...parser.finish()];
}

export function parseCSV(text: string): { header: string[]; rows: RawCSVRow[] } {
  const all = parseCSVRows(text);
  if (all.length === 0) return { header: [], rows: [] };
  const header = all[0].cells.map((c) => c.trim());
  return { header, rows: all.slice(1) };
}

function columnIndex(header: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  header.forEach((h, i) => {
    const key = h.trim().toLowerCase();
    if (key && !(key in map)) map[key] = i;
  });
  return map;
}

function getCell(cells: string[], idx: Record<string, number>, name: string): string {
  const i = idx[name];
  if (i === undefined) return '';
  return (cells[i] ?? '').trim();
}

function parseOptionalNumber(
  raw: string,
): { ok: true; value: number | null } | { ok: false; why: string } {
  if (raw === '') return { ok: true, value: null };
  const n = parseNumberInput(raw);
  if (n === null) return { ok: true, value: null };
  if (Number.isNaN(n)) return { ok: false, why: `not a number` };
  return { ok: true, value: n };
}

function parseUnits(raw: string): { ok: true; units: CustomUnit[] } | { ok: false; why: string } {
  const units: CustomUnit[] = [];
  if (!raw.trim()) return { ok: true, units };
  for (const part of raw.split(';')) {
    const piece = part.trim();
    if (!piece) continue;
    const eq = piece.indexOf('=');
    if (eq <= 0) return { ok: false, why: `unit “${piece}” is not name=grams` };
    const name = piece.slice(0, eq).trim();
    const gramsRaw = piece.slice(eq + 1).trim();
    const grams = parseNumberInput(gramsRaw);
    if (!name || grams === null || Number.isNaN(grams) || grams <= 0) {
      return { ok: false, why: `unit “${piece}” is not name=grams` };
    }
    units.push({ name, grams });
  }
  return { ok: true, units };
}

export const REQUIRED_CSV_COLUMNS = ['name', 'protein', 'carbs', 'fat'];

export function validateCSVHeader(header: string[]): string | null {
  const idx = columnIndex(header);
  const missing = REQUIRED_CSV_COLUMNS.filter((c) => !(c in idx));
  if (missing.length > 0) return `Missing required columns: ${missing.join(', ')}`;
  return null;
}

/**
 * F4: parse a foods CSV. Existing names (any case) become update ops, new ones add ops.
 * Invalid rows are skipped with a reason and reported with their spreadsheet row number.
 */
export function parseFoodsCSV(text: string, existingByName: Record<string, number> = {}): ImportResult {
  const { header, rows } = parseCSV(text);
  if (header.length === 0) {
    return { error: 'The file is empty', ops: [], added: 0, updated: 0, skipped: [], report: '0 added, 0 updated, 0 skipped' };
  }
  const headerError = validateCSVHeader(header);
  if (headerError) {
    return { error: headerError, ops: [], added: 0, updated: 0, skipped: [], report: '0 added, 0 updated, 0 skipped' };
  }
  const idx = columnIndex(header);
  const rawHeader = parseCSVRows(text)[0].cells.map((c) => c.trim());
  const microCols: { col: string; key: string; unit: MicroUnit }[] = [];
  for (const col of rawHeader) {
    const parsed = microKeyFromColumn(col);
    if (parsed) microCols.push({ col: col.trim().toLowerCase(), key: parsed.key, unit: parsed.unit });
  }

  const ops: ParsedImportOp[] = [];
  const skipped: SkippedRow[] = [];
  let added = 0;
  let updated = 0;
  const pendingAddIdx = new Map<string, number>();
  const existing = new Map<string, number>();
  for (const [k, v] of Object.entries(existingByName)) existing.set(normalizeNameKey(k), v);

  for (const row of rows) {
    const cells = row.cells;
    const name = getCell(cells, idx, 'name');
    const fail = (why: string) => skipped.push({ row: row.line, name: name || 'no name', why });

    if (!name) {
      fail('name missing');
      continue;
    }

    const required: { key: 'protein' | 'carbs' | 'fat'; label: string }[] = [
      { key: 'protein', label: 'protein' },
      { key: 'carbs', label: 'carbs' },
      { key: 'fat', label: 'fat' },
    ];
    let bad = false;
    const values: Record<string, number> = {};
    for (const req of required) {
      const raw = getCell(cells, idx, req.key);
      if (raw === '') {
        fail(`${req.label} missing`);
        bad = true;
        break;
      }
      const n = parseNumberInput(raw);
      if (n === null || Number.isNaN(n)) {
        fail(`${req.label} “${raw}” is not a number`);
        bad = true;
        break;
      }
      if (n < 0) {
        fail(`${req.label} must be 0 or more`);
        bad = true;
        break;
      }
      values[req.key] = n;
    }
    if (bad) continue;

    let fiber = 0;
    const fiberRaw = getCell(cells, idx, 'fiber');
    if (fiberRaw !== '') {
      const n = parseNumberInput(fiberRaw);
      if (n === null || Number.isNaN(n) || n < 0) {
        fail(`fiber “${fiberRaw}” is not a number`);
        continue;
      }
      fiber = n;
    }
    let sugar = 0;
    const sugarRaw = getCell(cells, idx, 'sugar');
    if (sugarRaw !== '') {
      const n = parseNumberInput(sugarRaw);
      if (n === null || Number.isNaN(n) || n < 0) {
        fail(`sugar “${sugarRaw}” is not a number`);
        continue;
      }
      sugar = n;
    }

    let kcal: number | null = null;
    const kcalRaw = getCell(cells, idx, 'kcal');
    if (kcalRaw !== '') {
      const n = parseNumberInput(kcalRaw);
      if (n === null || Number.isNaN(n)) {
        fail(`kcal “${kcalRaw}” is not a number`);
        continue;
      }
      if (n < 0) {
        fail('kcal must be 0 or more');
        continue;
      }
      kcal = n;
    }
    let kj: number | null = null;
    const kjRaw = getCell(cells, idx, 'kj');
    if (kjRaw !== '') {
      const n = parseNumberInput(kjRaw);
      if (n === null || Number.isNaN(n)) {
        fail(`kj “${kjRaw}” is not a number`);
        continue;
      }
      if (n < 0) {
        fail('kj must be 0 or more');
        continue;
      }
      kj = n;
    }

    const perAmountRaw = getCell(cells, idx, 'per_amount');
    let perAmount = 100;
    if (perAmountRaw !== '') {
      const n = parseNumberInput(perAmountRaw);
      if (n === null || Number.isNaN(n) || n <= 0) {
        fail(
          Number.isNaN(n) || n === null
            ? `per_amount “${perAmountRaw}” is not a number`
            : 'per_amount must be more than 0',
        );
        continue;
      }
      perAmount = n;
    }
    const perUnit = getCell(cells, idx, 'per_unit') || 'g';

    const unitsParsed = parseUnits(getCell(cells, idx, 'units'));
    if (!unitsParsed.ok) {
      fail(unitsParsed.why);
      continue;
    }

    let density: number | null = null;
    const densityRaw = getCell(cells, idx, 'density');
    if (densityRaw !== '') {
      const n = parseNumberInput(densityRaw);
      if (n === null || Number.isNaN(n)) {
        fail(`density “${densityRaw}” is not a number`);
        continue;
      }
      if (n <= 0) {
        fail('density must be more than 0');
        continue;
      }
      density = n;
    }

    const micros: Micros = {};
    for (const mc of microCols) {
      const raw = getCell(cells, idx, mc.col);
      if (raw === '') continue;
      const n = parseNumberInput(raw);
      if (n === null || Number.isNaN(n)) {
        fail(`${mc.col} “${raw}” is not a number`);
        bad = true;
        break;
      }
      const converted = convertMicro(n, mc.unit, mc.key);
      if (!converted.ok) {
        fail(`${mc.col}: ${converted.reason}`);
        bad = true;
        break;
      }
      micros[mc.key] = converted.value;
    }
    if (bad) continue;

    const per100 = per100FromReference({
      referenceAmount: perAmount,
      referenceUnit: perUnit,
      kcal,
      kj,
      protein: values.protein,
      carbs: values.carbs,
      fat: values.fat,
      fiber,
      sugar,
      micros,
      density,
      customUnits: unitsParsed.units,
    });
    if (!per100.ok) {
      fail(per100.error);
      continue;
    }

    const food: Food = {
      name: name.trim(),
      kcal: per100.nutrients.kcal,
      protein: per100.nutrients.protein,
      carbs: per100.nutrients.carbs,
      fat: per100.nutrients.fat,
      fiber: per100.nutrients.fiber ?? 0,
      sugar: per100.nutrients.sugar ?? 0,
      micros: per100.nutrients.micros,
      customUnits: unitsParsed.units,
      density,
      source: 'CSV',
    };

    const key = normalizeNameKey(name);
    if (pendingAddIdx.has(key)) {
      const opIndex = pendingAddIdx.get(key)!;
      ops[opIndex].food = food;
      updated++;
    } else if (existing.has(key)) {
      ops.push({ kind: 'update', existingId: existing.get(key)!, food });
      updated++;
    } else {
      const opIndex = ops.length;
      ops.push({ kind: 'add', food });
      pendingAddIdx.set(key, opIndex);
      added++;
    }
  }

  const first = skipped[0];
  const report = `${added} added, ${updated} updated, ${skipped.length} skipped${
    first ? ` (row ${first.row}: ${first.why})` : ''
  }`;
  return { ops, added, updated, skipped, report };
}

function csvEscape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function exportMicroColumns(foods: Food[]): { key: string; unit: 'g' | 'mg' | 'µg'; column: string }[] {
  const keys = new Set<string>();
  for (const f of foods) for (const k of Object.keys(f.micros ?? {})) keys.add(normalizeNutrientKey(k));
  const ordered = [...keys].sort((a, b) => {
    const ai = NUTRIENT_KEYS.indexOf(a);
    const bi = NUTRIENT_KEYS.indexOf(b);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.localeCompare(b);
  });
  return ordered.map((key) => {
    const unit = nutrientUnit(key);
    return { key, unit, column: `${key}_${unit === 'µg' ? 'mcg' : unit}` };
  });
}

/** F5: export foods in the same CSV format the importer accepts. */
export function exportFoodsCSV(foods: Food[]): string {
  const microCols = exportMicroColumns(foods);
  const header = [
    'name',
    'per_amount',
    'per_unit',
    'kcal',
    'kj',
    'protein',
    'carbs',
    'fat',
    'fiber',
    'sugar',
    'units',
    'density',
    ...microCols.map((m) => m.column),
  ];
  const lines = [header.join(',')];
  for (const food of foods) {
    const units = (food.customUnits ?? [])
      .map((u) => `${u.name}=${formatNumber(u.grams)}`)
      .join(';');
    const row = [
      csvEscape(food.name),
      '100',
      'g',
      formatNumber(food.kcal),
      '',
      formatNumber(food.protein),
      formatNumber(food.carbs),
      formatNumber(food.fat),
      formatNumber(food.fiber ?? 0),
      formatNumber(food.sugar ?? 0),
      csvEscape(units),
      food.density === null || food.density === undefined ? '' : formatNumber(food.density),
      ...microCols.map((m) => {
        const v = food.micros?.[m.key];
        return v === undefined || v === null ? '' : formatNumber(v);
      }),
    ];
    lines.push(row.join(','));
  }
  return `${lines.join('\n')}\n`;
}

export const SAMPLE_FOODS_CSV = `name,per_amount,per_unit,kcal,kj,protein,carbs,fat,fiber,units,density,sodium_mg,iron_mg,calcium_mg,vit_d_mcg
Roti,1,roti,120,,3.9,23.2,1.5,3.9,roti=40,,,,
Milk (toned),250,ml,,620,7.5,11.8,7.5,0,cup=245,1.03,,,
Toor dal (raw),100,g,343,,22.3,57.6,1.7,15,bowl=60,,28,2.7,
Poha,100,g,130,,2.6,23.5,3.5,1.2,bowl=150,,,,,
Boiled egg,1,egg,78,,6.3,0.6,5.3,0,egg=50,,,,,
Rice (cooked),100,g,130,,2.7,28.2,0.3,0.4,cup=158,1.0,,,
Paneer,100,g,265,,18.3,1.2,20.8,0,cube=25,,,,
Ghee,100,g,900,,0,0,100,0,tsp=4.5;tbsp=13.5,0.9,,,
Chana (raw),100,g,364,,19.3,61,6.7,17.2,bowl=100,,,,
Curd,100,g,98,,3.1,4.8,6.5,0,cup=245,1.03,,,
Peanuts,100,g,567,,25.8,16.1,49.2,8.5,handful=30,,,,
Chai,1,cup,65,,1.5,9.5,2.3,0,cup=150,1.03,,,,`;
