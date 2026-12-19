import { readFileSync } from 'fs';
import { join } from 'path';
import { parseFoodsCSV } from '../csv';
import type { Food } from '../foods';

const DATA_DIR = join(__dirname, '../../../data');
const FILES = ['foods.csv', 'staples.csv'];

function load(name: string): Food[] {
  const text = readFileSync(join(DATA_DIR, name), 'utf8');
  const result = parseFoodsCSV(text);
  expect(result.error).toBeUndefined();
  expect(result.skipped).toEqual([]);
  expect(result.updated).toBe(0);
  return result.ops.map((op) => op.food);
}

describe('bundled food datasets', () => {
  it('imports both CSV files cleanly with unique names', () => {
    const all = FILES.flatMap((file) => load(file));
    expect(all.length).toBeGreaterThan(200);
    const names = all.map((f) => f.name.trim().toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('has sane nutrition values, densities, units and macro energy', () => {
    const errors: string[] = [];
    for (const food of FILES.flatMap((file) => load(file))) {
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
      const atwater = 4 * food.protein + 2 * food.fiber + 4 * food.carbs + 9 * food.fat;
      if (atwater > 20) {
        const ratio = food.kcal / atwater;
        if (ratio < 0.4 || ratio > 1.3) {
          errors.push(`${label}: kcal ${food.kcal} vs macros ${atwater.toFixed(0)} (ratio ${ratio.toFixed(2)})`);
        }
      }
    }
    expect(errors).toEqual([]);
  });
});
