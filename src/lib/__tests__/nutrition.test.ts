import {
  addNutrients,
  convertMicro,
  energyKcal,
  formatGrams,
  formatKcal,
  formatWeight,
  NUTRIENT_KEYS,
  per100FromReference,
  scaleNutrients,
} from '../nutrition';
import { RDA_TARGETS, rdaTargets } from '../rda';

describe('nutrition (U1, U6-U8)', () => {
  it('converts kJ to kcal (U6)', () => {
    expect(energyKcal(null, 620, 0, 0, 0)).toBeCloseTo(148.1835, 3);
    expect(energyKcal(120, 620, 3, 4, 5)).toBe(120);
  });

  it('calculates missing kcal from macros (U7)', () => {
    expect(energyKcal(null, null, 10, 20, 5)).toBe(4 * 10 + 4 * 20 + 9 * 5);
    expect(energyKcal(undefined, undefined, 4.7, 23, 0.7)).toBeCloseTo(117.1);
  });

  it('converts values per reference amount and unit to per 100 g (U1)', () => {
    const res = per100FromReference({
      referenceAmount: 1,
      referenceUnit: 'roti',
      kcal: 120,
      protein: 3.9,
      carbs: 23.2,
      fat: 1.5,
      fiber: 3.9,
      customUnits: [{ name: 'roti', grams: 45 }],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.nutrients.kcal).toBeCloseTo(120 * (100 / 45));
      expect(res.nutrients.protein).toBeCloseTo(3.9 * (100 / 45));
      expect(res.nutrients.fiber).toBeCloseTo(3.9 * (100 / 45));
    }
  });

  it('supports per 30 g serving and per 250 ml with density (U1, U4)', () => {
    const serving = per100FromReference({
      referenceAmount: 30,
      referenceUnit: 'g',
      kcal: 150,
      protein: 30,
      carbs: 0,
      fat: 0,
    });
    expect(serving.ok && serving.nutrients.kcal).toBeCloseTo(500);
    const milk = per100FromReference({
      referenceAmount: 250,
      referenceUnit: 'ml',
      kj: 620,
      protein: 7.5,
      carbs: 11.8,
      fat: 7.5,
      density: 1.03,
    });
    expect(milk.ok).toBe(true);
    if (milk.ok) {
      expect(milk.nutrients.kcal).toBeCloseTo((620 / 4.184) * (100 / 257.5));
      expect(milk.nutrients.protein).toBeCloseTo(7.5 * (100 / 257.5));
    }
  });

  it('refuses a reference unit with no conversion (U9)', () => {
    const res = per100FromReference({
      referenceAmount: 1,
      referenceUnit: 'cup',
      kcal: 100,
      protein: 1,
      carbs: 1,
      fat: 1,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('needs a density');
  });

  it('converts micronutrients g, mg, µg and IU (U8)', () => {
    expect(convertMicro(1, 'g', 'iron')).toEqual({ ok: true, value: 1000 });
    expect(convertMicro(0.5, 'mg', 'vitamin_d')).toEqual({ ok: true, value: 0.5 * 1000 });
    expect(convertMicro(250, 'µg', 'iron')).toEqual({ ok: true, value: 0.25 });
    expect(convertMicro(400, 'IU', 'vitamin_d')).toEqual({ ok: true, value: 10 });
    expect(convertMicro(400, 'IU', 'iron').ok).toBe(false);
    expect(convertMicro(-1, 'mg', 'iron').ok).toBe(false);
  });

  it('scales and adds nutrients including micros', () => {
    const per100 = {
      kcal: 300,
      protein: 10,
      carbs: 20,
      fat: 5,
      fiber: 2,
      sugar: 1,
      micros: { iron: 5 },
    };
    const half = scaleNutrients(per100, 50);
    expect(half.kcal).toBe(150);
    expect(half.micros.iron).toBe(2.5);
    const sum = addNutrients(half, half);
    expect(sum.kcal).toBe(300);
    expect(sum.micros.iron).toBe(5);
  });

  it('ships RDA default targets for macros and every micronutrient', () => {
    expect(RDA_TARGETS.kcal).toBe(2000);
    expect(RDA_TARGETS.protein * 4 + RDA_TARGETS.carbs * 4 + RDA_TARGETS.fat * 9).toBeCloseTo(2002);
    for (const key of NUTRIENT_KEYS) {
      expect(RDA_TARGETS.micros[key]).toBeGreaterThan(0);
    }
    const copy = rdaTargets();
    copy.micros.calcium = 1;
    expect(RDA_TARGETS.micros.calcium).toBe(1300);
  });

  it('formats numbers per the design spec', () => {
    expect(formatKcal(1478)).toBe('1,478');
    expect(formatGrams(15.84)).toBe('15.8 g');
    expect(formatGrams(150)).toBe('150 g');
    expect(formatGrams(99.96)).toBe('100 g');
    expect(formatWeight(77.25)).toBe('77.3');
  });
});
