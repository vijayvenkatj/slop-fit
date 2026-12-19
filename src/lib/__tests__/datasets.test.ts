import { readFileSync } from 'fs';
import { join } from 'path';
import { parseCSV, parseFoodsCSV } from '../csv';
import type { Food } from '../foods';

const DATA_DIR = join(__dirname, '../../../data');
const CURATED_FILES = ['foods.csv', 'staples.csv'];
const LIBRARY_FILES = ['ifct-2017.csv', 'usda-global.csv', 'food-library.csv'];

function load(name: string): Food[] {
  const text = readFileSync(join(DATA_DIR, name), 'utf8');
  const result = parseFoodsCSV(text);
  expect(result.error).toBeUndefined();
  expect(result.skipped).toEqual([]);
  expect(result.updated).toBe(0);
  return result.ops.map((op) => op.food);
}

function readRows(name: string): Record<string, string>[] {
  const text = readFileSync(join(DATA_DIR, name), 'utf8');
  const { header, rows } = parseCSV(text);
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, (r.cells[i] ?? '').trim()])));
}

function macroEnergyRatio(food: Food): number | null {
  const atwater = 4 * food.protein + 2 * food.fiber + 4 * Math.max(0, food.carbs - food.fiber) + 9 * food.fat;
  if (atwater <= 20) return null;
  return food.kcal / atwater;
}

describe('bundled food datasets', () => {
  it('imports the curated CSV files cleanly with unique names', () => {
    const all = CURATED_FILES.flatMap((file) => load(file));
    expect(all.length).toBeGreaterThan(200);
    const names = all.map((f) => f.name.trim().toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('has sane nutrition values, densities, units and macro energy', () => {
    const errors: string[] = [];
    for (const food of CURATED_FILES.flatMap((file) => load(file))) {
      const label = food.name;
      for (const [key, value] of Object.entries({
        kcal: food.kcal,
        protein: food.protein,
        carbs: food.carbs,
        fat: food.fat,
        fiber: food.fiber,
        sugar: food.sugar,
      })) {
        if (!Number.isFinite(value)) errors.push(`${label}: ${key} is not finite`);
        if (value < 0) errors.push(`${label}: ${key} is negative`);
      }
      if (food.sugar > food.carbs + 0.05) errors.push(`${label}: sugar exceeds carbs`);
      if (food.fiber > food.carbs + 1) errors.push(`${label}: fiber exceeds carbs`);
      if (food.density !== null && (food.density < 0.15 || food.density > 1.6)) {
        errors.push(`${label}: density ${food.density} out of range`);
      }
      if (food.customUnits.length === 0) errors.push(`${label}: no custom units`);
      const unitNames = food.customUnits.map((u) => u.name.trim().toLowerCase());
      if (new Set(unitNames).size !== unitNames.length) errors.push(`${label}: duplicate units`);
      for (const unit of food.customUnits) {
        if (!(unit.grams > 0)) errors.push(`${label}: unit ${unit.name} grams must be positive`);
        if (unit.name.trim().length === 0) errors.push(`${label}: empty unit name`);
      }
      for (const [key, value] of Object.entries(food.micros)) {
        if (!Number.isFinite(value)) errors.push(`${label}: ${key} is not finite`);
        if (value < 0) errors.push(`${label}: ${key} is negative`);
      }
      const ratio = macroEnergyRatio(food);
      if (ratio !== null && (ratio < 0.4 || ratio > 1.3)) {
        errors.push(`${label}: kcal/macro ratio ${ratio.toFixed(2)}`);
      }
    }
    expect(errors).toEqual([]);
  });

  it('imports the IFCT, USDA and combined libraries cleanly', () => {
    const ifct = load('ifct-2017.csv');
    const usda = load('usda-global.csv');
    const combined = load('food-library.csv');
    expect(ifct.length).toBeGreaterThan(450);
    expect(usda.length).toBeGreaterThan(55);
    expect(combined.length).toBeGreaterThan(700);
    const names = combined.map((f) => f.name.trim().toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    const combinedNames = new Set(combined.map((f) => f.name));
    expect(combinedNames.has('Roti')).toBe(true);
    expect(combinedNames.has('Red gram, dal')).toBe(true);
    expect(combinedNames.has('Spinach')).toBe(true);
    expect(combinedNames.has('Greek yogurt (plain, nonfat)')).toBe(true);
    expect(combinedNames.has('Brinjal (all varieties)')).toBe(true);
    expect(combinedNames.has('Green chillies (all varieties)')).toBe(true);
  });

  it('keeps IFCT, USDA and combined library values sane and traceable', () => {
    const errors: string[] = [];
    for (const file of LIBRARY_FILES) {
      const rows = readRows(file);
      for (const row of rows) {
        const name = row.name;
        if (!row.data_source) errors.push(`${file} ${name}: no data_source`);
        const nums = {
          kcal: Number(row.kcal),
          protein: Number(row.protein),
          carbs: Number(row.carbs),
          fat: Number(row.fat),
          fiber: Number(row.fiber || 0),
          sugar: Number(row.sugar || 0),
        };
        if (!Number.isFinite(nums.kcal) || nums.kcal < 0) errors.push(`${file} ${name}: bad kcal`);
        if (nums.fiber > nums.carbs + 1) errors.push(`${file} ${name}: fiber > carbs`);
        // USDA milk rows can have total sugars ~0.1 g above carbohydrate by difference.
        if (nums.sugar > nums.carbs + 0.5) errors.push(`${file} ${name}: sugar > carbs`);
        const atwater = 4 * nums.protein + 2 * nums.fiber + 4 * Math.max(0, nums.carbs - nums.fiber) + 9 * nums.fat;
        if (atwater > 20) {
          const ratio = nums.kcal / atwater;
          if (ratio < 0.4 || ratio > 1.3) errors.push(`${file} ${name}: kcal/macro ratio ${ratio.toFixed(2)}`);
        }
        for (const [key, value] of Object.entries(row)) {
          if (key.endsWith('_mg') || key.endsWith('_mcg')) {
            if (value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
              errors.push(`${file} ${name}: bad ${key}`);
            }
          }
        }
      }
    }
    expect(errors).toEqual([]);
  });

  it('spot-checks IFCT conversions and USDA B12 coverage', () => {
    const ifct = load('ifct-2017.csv');
    const usda = load('usda-global.csv');
    const byName = (list: Food[], name: string) => {
      const found = list.find((f) => f.name === name);
      if (!found) throw new Error(`Missing ${name}`);
      return found;
    };
    const spinach = byName(ifct, 'Spinach');
    expect(spinach.kcal).toBeCloseTo(24.4, 1);
    expect(spinach.carbs).toBeCloseTo(4.43, 1);
    expect(spinach.fiber).toBeCloseTo(2.38, 1);
    expect(spinach.micros.calcium).toBeCloseTo(82.29, 1);
    expect(spinach.micros.iron).toBeCloseTo(2.95, 1);
    expect(spinach.micros.vitamin_a).toBeCloseTo(217.08, 0);
    expect(spinach.micros.folate).toBeCloseTo(142, 0);
    // IFCT did not analyse B12, so it must stay absent rather than become zero.
    expect(byName(ifct, 'Milk, whole, Cow').micros.vitamin_b12).toBeUndefined();
    // Fish B6 is normalised from the source mirror's mg rows to mg per 100 g.
    expect(byName(ifct, 'Rohu').micros.vitamin_b6).toBeCloseTo(0.24, 2);
    // Implausible source outliers are dropped instead of shown as facts.
    expect(byName(ifct, 'Curry leaves').micros.vitamin_d).toBeUndefined();
    expect(byName(ifct, 'Rohu').micros.vitamin_b6).toBeLessThan(1);
    const yogurt = byName(usda, 'Greek yogurt (plain, nonfat)');
    expect(yogurt.micros.vitamin_b12).toBeGreaterThan(0.5);
    expect(yogurt.customUnits[0]).toEqual({ name: 'container', grams: 170 });
    expect(byName(usda, 'Chicken breast (roasted, skinless)').micros.vitamin_b12).toBeGreaterThan(0.2);
  });
});
