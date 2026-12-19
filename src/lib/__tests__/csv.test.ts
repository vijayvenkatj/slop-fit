import { exportFoodsCSV, parseCSV, parseFoodsCSV, SAMPLE_FOODS_CSV, validateCSVHeader } from '../csv';
import type { Food } from '../foods';

const EXAMPLE = `name,per_amount,per_unit,kcal,kj,protein,carbs,fat,fiber,units,density,sodium_mg,iron_mg,vit_d_mcg
Roti,1,roti,120,,3.9,23.2,1.5,3.9,roti=40,,,,
Milk (toned),250,ml,,620,7.5,11.8,7.5,0,cup=245,1.03,,,
Toor dal (raw),100,g,343,,22.3,57.6,1.7,15,bowl=60,,28,2.7,`;

describe('CSV import (F4)', () => {
  it('parses every row of the requirements example', () => {
    const res = parseFoodsCSV(EXAMPLE);
    expect(res.error).toBeUndefined();
    expect(res.added).toBe(3);
    expect(res.updated).toBe(0);
    expect(res.skipped).toEqual([]);
    const [roti, milk, dal] = res.ops.map((o) => o.food);

    expect(roti.name).toBe('Roti');
    expect(roti.kcal).toBeCloseTo(300);
    expect(roti.protein).toBeCloseTo(3.9 * 2.5);
    expect(roti.carbs).toBeCloseTo(23.2 * 2.5);
    expect(roti.fat).toBeCloseTo(1.5 * 2.5);
    expect(roti.fiber).toBeCloseTo(3.9 * 2.5);
    expect(roti.customUnits).toEqual([{ name: 'roti', grams: 40 }]);
    expect(roti.density).toBeNull();
    expect(roti.source).toBe('CSV');

    // 620 kJ / 4.184 per 250 ml at 1.03 g/ml
    expect(milk.kcal).toBeCloseTo((620 / 4.184) * (100 / 257.5), 4);
    expect(milk.customUnits).toEqual([{ name: 'cup', grams: 245 }]);
    expect(milk.density).toBe(1.03);

    expect(dal.kcal).toBeCloseTo(343);
    expect(dal.micros.sodium).toBeCloseTo(28);
    expect(dal.micros.iron).toBeCloseTo(2.7);
    expect(dal.customUnits).toEqual([{ name: 'bowl', grams: 60 }]);
  });

  it('defaults per_amount and per_unit to 100 g and kcal from macros when blank', () => {
    const res = parseFoodsCSV(`name,protein,carbs,fat\nDal,22.3,57.6,1.7\n`);
    expect(res.ops[0].food.kcal).toBeCloseTo(4 * 22.3 + 4 * 57.6 + 9 * 1.7);
  });

  it('upserts existing names case-insensitively', () => {
    const res = parseFoodsCSV(EXAMPLE, { roti: 7, 'milk (toned)': 9 });
    expect(res.added).toBe(1);
    expect(res.updated).toBe(2);
    const ro = res.ops.find((o) => o.food.name === 'Roti')!;
    expect(ro.kind).toBe('update');
    expect(ro.existingId).toBe(7);
    expect(ro.food.kcal).toBeCloseTo(300);
  });

  it('skips invalid rows with row numbers and a report', () => {
    const csv = [
      'name,per_amount,per_unit,kcal,kj,protein,carbs,fat,fiber,units,density',
      'Good,100,g,100,,2,3,4,0,,',
      'Masala dosa,100,g,200,,,10,5,0,,',
      'Curd,100,g,abc,,3,4,5,0,,',
    ].join('\n');
    const res = parseFoodsCSV(csv);
    expect(res.added).toBe(1);
    expect(res.skipped).toHaveLength(2);
    expect(res.skipped[0]).toEqual({ row: 3, name: 'Masala dosa', why: 'protein missing' });
    expect(res.skipped[1].row).toBe(4);
    expect(res.skipped[1].why).toBe('kcal “abc” is not a number');
    expect(res.report).toBe('1 added, 0 updated, 2 skipped (row 3: protein missing)');
  });

  it('skips rows with a blocked unit and reports the reason', () => {
    const csv = `name,per_amount,per_unit,kcal,kj,protein,carbs,fat,fiber,units,density\nBad,1,cup,100,,2,3,4,0,,\n`;
    const res = parseFoodsCSV(csv);
    expect(res.added).toBe(0);
    expect(res.skipped).toHaveLength(1);
    expect(res.skipped[0].why).toContain('needs a density');
  });

  it('rejects missing required columns', () => {
    const res = parseFoodsCSV('name,kcal\nRoti,120\n');
    expect(res.error).toContain('protein');
    expect(validateCSVHeader(['name', 'protein', 'carbs', 'fat'])).toBeNull();
  });

  it('handles quoted fields, commas, escaped quotes, CRLF and BOM', () => {
    const csv =
      '\uFEFFname,per_amount,per_unit,kcal,kj,protein,carbs,fat,fiber,units,density\r\n' +
      '"Roti, ""tawa""",100,g,120,,3,4,5,0,,,\r\n';
    const parsed = parseCSV(csv);
    expect(parsed.rows[0].cells[0]).toBe('Roti, "tawa"');
    const res = parseFoodsCSV(csv);
    expect(res.added).toBe(1);
    expect(res.ops[0].food.name).toBe('Roti, "tawa"');
  });

  it('round trips the optional sugar column', () => {
    const csv = `name,protein,carbs,fat,sugar\nChai,1,6.3,1.5,4.5\n`;
    const imported = parseFoodsCSV(csv);
    expect(imported.ops[0].food.sugar).toBeCloseTo(4.5);
    const exported = exportFoodsCSV([imported.ops[0].food]);
    expect(exported.split('\n')[0].split(',')).toContain('sugar');
    const again = parseFoodsCSV(exported);
    expect(again.ops[0].food.sugar).toBeCloseTo(4.5);
  });

  it('converts micronutrient columns by their stated unit, including IU', () => {
    const csv =
      'name,protein,carbs,fat,iron_g,vit_d_iu,calcium_mg,sodium_g\n' +
      'Test,1,2,3,0.02,400,500,0.5\n';
    const res = parseFoodsCSV(csv);
    const f = res.ops[0].food;
    expect(f.micros.iron).toBeCloseTo(20); // 0.02 g -> 20 mg
    expect(f.micros.vitamin_d).toBeCloseTo(10); // 400 IU -> 10 µg
    expect(f.micros.calcium).toBeCloseTo(500);
    expect(f.micros.sodium).toBeCloseTo(500); // 0.5 g -> 500 mg
  });

  it('updates a repeated name inside the same file', () => {
    const csv =
      'name,protein,carbs,fat,kcal\n' +
      'Dal,1,1,1,100\n' +
      'dal,2,2,2,200\n';
    const res = parseFoodsCSV(csv);
    expect(res.added).toBe(1);
    expect(res.updated).toBe(1);
    expect(res.ops).toHaveLength(1);
    expect(res.ops[0].food.kcal).toBe(200);
  });

  it('does not treat bad numeric rows as valid', () => {
    const csv =
      'name,protein,carbs,fat,kcal,density\n' +
      'A,-1,2,3,100,\n' +
      'B,1,2,3,100,0\n' +
      'C,1,2,3,,0.5\n';
    const res = parseFoodsCSV(csv);
    expect(res.skipped.map((s) => s.why)).toEqual([
      'protein must be 0 or more',
      'density must be more than 0',
    ]);
    expect(res.added).toBe(1);
  });
});

describe('CSV export (F5)', () => {
  const foods: Food[] = parseFoodsCSV(EXAMPLE).ops.map((o) => o.food);

  it('exports the same header format with micro unit suffixes', () => {
    const csv = exportFoodsCSV(foods);
    const [header, first] = csv.split('\n');
    expect(header.split(',').slice(0, 12)).toEqual([
      'name', 'per_amount', 'per_unit', 'kcal', 'kj', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'units', 'density',
    ]);
    expect(header).toContain('sodium_mg');
    expect(header).toContain('iron_mg');
    expect(first.startsWith('Roti,100,g,300,,9.75,58,3.75,9.75,0,roti=40,')).toBe(true);
  });

  it('round trips export back through import', () => {
    const csv = exportFoodsCSV(foods);
    const reimported = parseFoodsCSV(csv);
    expect(reimported.error).toBeUndefined();
    expect(reimported.skipped).toEqual([]);
    expect(reimported.added).toBe(3);
    const byName = Object.fromEntries(reimported.ops.map((o) => [o.food.name, o.food]));
    for (const f of foods) {
      const g = byName[f.name];
      expect(g.kcal).toBeCloseTo(f.kcal, 2);
      expect(g.protein).toBeCloseTo(f.protein, 2);
      expect(g.carbs).toBeCloseTo(f.carbs, 2);
      expect(g.fat).toBeCloseTo(f.fat, 2);
      expect(g.fiber).toBeCloseTo(f.fiber, 2);
      expect(g.sugar).toBeCloseTo(f.sugar, 2);
      expect(g.customUnits).toEqual(f.customUnits);
      expect(g.density).toBe(f.density);
      expect(g.micros).toEqual(f.micros);
    }
  });

  it('escapes names containing commas and quotes', () => {
    const csv = exportFoodsCSV([
      {
        name: 'Roti, "tawa"',
        kcal: 100,
        protein: 1,
        carbs: 2,
        fat: 3,
        fiber: 0,
        sugar: 0,
        micros: {},
        customUnits: [],
        density: null,
        source: 'Custom',
      },
    ]);
    const parsed = parseFoodsCSV(csv);
    expect(parsed.ops[0].food.name).toBe('Roti, "tawa"');
  });

  it('ships a clean sample CSV that imports without skips', () => {
    const res = parseFoodsCSV(SAMPLE_FOODS_CSV);
    expect(res.error).toBeUndefined();
    expect(res.skipped).toEqual([]);
    expect(res.added).toBeGreaterThanOrEqual(10);
  });
});
