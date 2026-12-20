import { buildBackup, parseBackup, serializeBackup, type BackupInput } from '../backup';

const input: BackupInput = {
  foods: [
    {
      id: 1,
      name: 'Roti',
      kcal: 300,
      protein: 9.75,
      carbs: 58,
      fat: 3.75,
      fiber: 9.75,
      sugar: 0,
      micros: { iron: 1.2 },
      customUnits: [{ name: 'roti', grams: 40 }],
      density: null,
      source: 'Custom',
    },
  ],
  recipes: [{ id: 1, name: 'Dal', portions: 4, cookedWeight: 900, items: [] }],
  recipeItems: [
    {
      id: 1,
      itemType: 'food',
      itemId: 1,
      name: 'Roti',
      amount: 2,
      unit: 'roti',
      grams: 80,
      per100: { kcal: 300, protein: 9.75, carbs: 58, fat: 3.75, fiber: 9.75, sugar: 0, micros: { iron: 1.2 } },
    },
  ],
  foodLog: [
    {
      id: 1,
      date: '2026-12-19',
      meal: 'lunch',
      itemType: 'food',
      itemId: 1,
      name: 'Roti',
      amount: 2,
      unit: 'roti',
      grams: 80,
      nutrients: { kcal: 240, protein: 7.8, carbs: 46.4, fat: 3, fiber: 7.8, sugar: 0, micros: { iron: 0.96 } },
    },
  ],
  weights: [{ date: '2026-12-19', kg: 77.2 }],
  measurements: [{ date: '2026-12-19', values: { waist: 84, bodyFat: 18.5 } }],
  targets: { kcal: 2200, protein: 150, carbs: 230, fat: 70, micros: { vitamin_d: 15 } },
  settings: [
    { key: 'weightUnit', value: 'kg' },
    { key: 'trainingDayLabels', value: '{"2026-12-22":"training"}' },
    { key: 'trainingHistory', value: '[{"from":"2026-12-22","weekdays":27,"pct":10,"kcal":null}]' },
  ],
  profile: {
    sex: 'male',
    birthYear: 1998,
    heightCm: 175,
    activity: 'light',
    checkinWeekday: 1,
    kcalPerKg: 7700,
    kcalPerStepKg: 0.0005,
    advancedDiets: false,
    stepGoal: 10000,
    bodyFatPct: null,
    trainingWeekdays: 27,
    trainingShiftPct: 10,
    trainingShiftKcal: null,
  },
  dayTypes: [{ date: '2026-12-22', type: 'rest', createdAt: '2026-12-22T04:30:00.000Z' }],
};

describe('backup (S3, S4)', () => {
  it('serializes all tables and parses back identically', () => {
    const now = new Date('2026-12-19T10:00:00.000Z');
    const json = serializeBackup(input, now);
    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.version).toBe(1);
      expect(parsed.data.exportedAt).toBe('2026-12-19T10:00:00.000Z');
      expect(parsed.data.foods).toEqual(input.foods);
      expect(parsed.data.recipes).toEqual(input.recipes);
      expect(parsed.data.recipeItems).toEqual(input.recipeItems);
      expect(parsed.data.foodLog).toEqual(input.foodLog);
      expect(parsed.data.weights).toEqual(input.weights);
      expect(parsed.data.measurements).toEqual(input.measurements);
      expect(parsed.data.targets).toEqual(input.targets);
      expect(parsed.data.settings).toEqual(input.settings);
      expect(parsed.data.profile).toEqual(input.profile);
      expect(parsed.data.dayTypes).toEqual(input.dayTypes);
    }
  });

  it('rejects malformed or incomplete backups', () => {
    expect(parseBackup('not json').ok).toBe(false);
    expect(parseBackup('[]').ok).toBe(false);
    expect(parseBackup(JSON.stringify({ version: 2 })).ok).toBe(false);
    const missing = buildBackup(input);
    const broken = { ...missing } as Record<string, unknown>;
    delete broken.foodLog;
    const res = parseBackup(JSON.stringify(broken));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('foodLog');
  });

  it('allows null targets', () => {
    const res = parseBackup(serializeBackup({ ...input, targets: null }));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.targets).toBeNull();
  });
});
