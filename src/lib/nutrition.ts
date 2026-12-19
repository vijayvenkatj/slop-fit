import { convertToGrams, normalizeUnitName, type CustomUnit, type UnitSource } from './units';

export const KCAL_PER_KJ = 4.184;

export type Micros = Record<string, number>;

export interface Nutrients {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  micros: Micros;
}

export type CanonicalUnit = 'g' | 'mg' | 'µg';

export interface NutrientDef {
  name: string;
  unit: CanonicalUnit;
  iu?: boolean;
}

export const NUTRIENT_DEFS: Record<string, NutrientDef> = {
  sodium: { name: 'Sodium', unit: 'mg' },
  potassium: { name: 'Potassium', unit: 'mg' },
  calcium: { name: 'Calcium', unit: 'mg' },
  iron: { name: 'Iron', unit: 'mg' },
  magnesium: { name: 'Magnesium', unit: 'mg' },
  zinc: { name: 'Zinc', unit: 'mg' },
  phosphorus: { name: 'Phosphorus', unit: 'mg' },
  vitamin_c: { name: 'Vitamin C', unit: 'mg' },
  vitamin_a: { name: 'Vitamin A', unit: 'µg' },
  vitamin_d: { name: 'Vitamin D', unit: 'µg', iu: true },
  vitamin_e: { name: 'Vitamin E', unit: 'mg' },
  vitamin_k: { name: 'Vitamin K', unit: 'µg' },
  vitamin_b12: { name: 'Vitamin B12', unit: 'µg' },
  folate: { name: 'Folate', unit: 'µg' },
  thiamin: { name: 'Thiamin', unit: 'mg' },
  riboflavin: { name: 'Riboflavin', unit: 'mg' },
  niacin: { name: 'Niacin', unit: 'mg' },
  vitamin_b6: { name: 'Vitamin B6', unit: 'mg' },
};

export const NUTRIENT_KEYS = Object.keys(NUTRIENT_DEFS);

export function nutrientName(key: string): string {
  return NUTRIENT_DEFS[key]?.name ?? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function nutrientUnit(key: string): CanonicalUnit {
  return NUTRIENT_DEFS[key]?.unit ?? 'mg';
}

export function normalizeNutrientKey(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const aliases: Record<string, string> = {
    vit_d: 'vitamin_d',
    vit_d3: 'vitamin_d',
    vitamin_d3: 'vitamin_d',
    vit_b12: 'vitamin_b12',
    vit_c: 'vitamin_c',
    vit_a: 'vitamin_a',
    vit_e: 'vitamin_e',
    vit_k: 'vitamin_k',
    vit_b6: 'vitamin_b6',
    b12: 'vitamin_b12',
    folate_folic_acid: 'folate',
    folic_acid: 'folate',
  };
  return aliases[key] ?? key;
}

export function macroKcal(protein: number, carbs: number, fat: number): number {
  return 4 * protein + 4 * carbs + 9 * fat;
}

/** U6/U7: kcal wins, else kJ / 4.184, else 4p + 4c + 9f. */
export function energyKcal(
  kcal: number | null | undefined,
  kj: number | null | undefined,
  protein: number,
  carbs: number,
  fat: number,
): number {
  if (typeof kcal === 'number' && Number.isFinite(kcal)) return kcal;
  if (typeof kj === 'number' && Number.isFinite(kj)) return kj / KCAL_PER_KJ;
  return macroKcal(protein, carbs, fat);
}

export function emptyMicros(): Micros {
  return {};
}

export function emptyNutrients(): Nutrients {
  return { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, micros: {} };
}

export function scaleNutrients(per100: Nutrients, grams: number): Nutrients {
  return scaleNutrientsBy(per100, grams / 100);
}

export function scaleNutrientsBy(n: Nutrients, factor: number): Nutrients {
  const micros: Micros = {};
  for (const [k, v] of Object.entries(n.micros ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v)) micros[k] = v * factor;
  }
  return {
    kcal: (n.kcal ?? 0) * factor,
    protein: (n.protein ?? 0) * factor,
    carbs: (n.carbs ?? 0) * factor,
    fat: (n.fat ?? 0) * factor,
    fiber: (n.fiber ?? 0) * factor,
    sugar: (n.sugar ?? 0) * factor,
    micros,
  };
}

export function addNutrients(a: Nutrients | null | undefined, b: Nutrients | null | undefined): Nutrients {
  const out = emptyNutrients();
  if (!a && !b) return out;
  const list = [a, b].filter(Boolean) as Nutrients[];
  for (const n of list) {
    out.kcal += n.kcal ?? 0;
    out.protein += n.protein ?? 0;
    out.carbs += n.carbs ?? 0;
    out.fat += n.fat ?? 0;
    out.fiber = (out.fiber ?? 0) + (n.fiber ?? 0);
    out.sugar = (out.sugar ?? 0) + (n.sugar ?? 0);
    for (const [k, v] of Object.entries(n.micros ?? {})) {
      if (typeof v === 'number' && Number.isFinite(v)) out.micros[k] = (out.micros[k] ?? 0) + v;
    }
  }
  return out;
}

export function sumNutrients(list: Nutrients[]): Nutrients {
  let out = emptyNutrients();
  for (const n of list) out = addNutrients(out, n);
  return out;
}

const UNIT_FACTORS_TO_G: Record<string, number> = { g: 1, mg: 0.001, 'µg': 1e-6, mcg: 1e-6, ug: 1e-6 };
const UNIT_FACTORS_TO_CANONICAL: Record<CanonicalUnit, Record<string, number>> = {
  g: { g: 1, mg: 0.001, 'µg': 1e-6, mcg: 1e-6, ug: 1e-6 },
  mg: { g: 1000, mg: 1, 'µg': 0.001, mcg: 0.001, ug: 0.001 },
  'µg': { g: 1_000_000, mg: 1000, 'µg': 1, mcg: 1, ug: 1, IU: 0.025, iu: 0.025 },
};

export type MicroUnit = 'g' | 'mg' | 'µg' | 'IU';

/** U8: convert an entered micro value into the nutrient's fixed storage unit. */
export function convertMicro(
  value: number,
  fromUnit: MicroUnit,
  nutrientKey: string,
): { ok: true; value: number } | { ok: false; reason: string } {
  if (!Number.isFinite(value) || value < 0) {
    return { ok: false, reason: 'Must be 0 or more' };
  }
  const key = normalizeNutrientKey(nutrientKey);
  const canonical = nutrientUnit(key);
  const unit = fromUnit === 'IU' ? 'IU' : (fromUnit === 'µg' ? 'µg' : fromUnit);
  if (fromUnit === 'IU' && !NUTRIENT_DEFS[key]?.iu) {
    return { ok: false, reason: 'IU is only for Vitamin D' };
  }
  const factor = UNIT_FACTORS_TO_CANONICAL[canonical][unit] ?? UNIT_FACTORS_TO_G[unit];
  if (factor === undefined) return { ok: false, reason: `Unknown unit ${fromUnit}` };
  return { ok: true, value: value * factor };
}

export function convertCanonicalUnit(value: number, from: CanonicalUnit) {
  return value;
}

export function formatKcal(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatGrams(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  const rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} g`;
}

export function formatGramsValue(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  const rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatWeight(n: number): string {
  const v = Number.isFinite(n) ? n : 0;
  return (Math.round(v * 10) / 10).toFixed(1);
}

export function formatMicroAmount(value: number, unit: CanonicalUnit): string {
  const v = Number.isFinite(value) ? value : 0;
  let text: string;
  if (Math.abs(v) >= 100) text = String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  else if (Math.abs(v) >= 10) text = String(Math.round(v * 10) / 10);
  else text = String(Math.round(v * 100) / 100);
  return `${text} ${unit}`;
}

export function formatAmount(amount: number): string {
  const v = Math.round((Number.isFinite(amount) ? amount : 0) * 100) / 100;
  return Number.isInteger(v) ? String(v) : String(v).replace(/0+$/, '').replace(/\.$/, '');
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '';
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

export function parseNumberInput(text: string | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  const cleaned = String(text).trim().replace(/,/g, '');
  if (!cleaned) return null;
  if (!/^-?\d*\.?\d+$/.test(cleaned) && !/^-?\d+\.$/.test(cleaned)) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

export interface Per100Input {
  referenceAmount: number;
  referenceUnit: string;
  kcal?: number | null;
  kj?: number | null;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number | null;
  sugar?: number | null;
  micros?: Micros;
  density?: number | null;
  customUnits?: CustomUnit[];
}

/** U1 + U6 + U7 + U8: turn "values per <amount> <unit>" into values per 100 g. */
export function per100FromReference(
  input: Per100Input,
): { ok: true; nutrients: Nutrients } | { ok: false; error: string } {
  if (!Number.isFinite(input.referenceAmount) || input.referenceAmount <= 0) {
    return { ok: false, error: 'Reference amount must be more than 0' };
  }
  const source: UnitSource = { density: input.density, customUnits: input.customUnits };
  const gramsRes = convertToGrams(source, input.referenceAmount, input.referenceUnit);
  if (!gramsRes.ok) {
    return { ok: false, error: `${gramsRes.reason}. Add a density or define the unit.` };
  }
  const factor = 100 / gramsRes.grams;
  const protein = input.protein;
  const carbs = input.carbs;
  const fat = input.fat;
  const kcal = energyKcal(input.kcal, input.kj, protein, carbs, fat);
  const micros: Micros = {};
  for (const [k, v] of Object.entries(input.micros ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v)) micros[k] = v * factor;
  }
  return {
    ok: true,
    nutrients: {
      kcal: kcal * factor,
      protein: protein * factor,
      carbs: carbs * factor,
      fat: fat * factor,
      fiber: (input.fiber ?? 0) * factor,
      sugar: (input.sugar ?? 0) * factor,
      micros,
    },
  };
}

export { normalizeUnitName };
export type { CustomUnit };
