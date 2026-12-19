import {
  convertToGrams,
  displayUnitNames,
  referenceUnitChoices,
  resolveUnit,
  unitLabel,
} from '../units';

describe('units (U2-U5, U9)', () => {
  it('converts built-in mass units to grams', () => {
    expect(convertToGrams({}, 1, 'g')).toEqual({ ok: true, grams: 1 });
    expect(convertToGrams({}, 1, 'kg')).toEqual({ ok: true, grams: 1000 });
    expect(convertToGrams({}, 1, 'mg')).toEqual({ ok: true, grams: 0.001 });
    expect(convertToGrams({}, 2, 'mg')).toEqual({ ok: true, grams: 0.002 });
  });

  it('converts built-in volume units using density (U4)', () => {
    expect(convertToGrams({ density: 1 }, 1, 'ml')).toEqual({ ok: true, grams: 1 });
    expect(convertToGrams({ density: 1 }, 1, 'l')).toEqual({ ok: true, grams: 1000 });
    expect(convertToGrams({ density: 1 }, 1, 'tsp')).toEqual({ ok: true, grams: 5 });
    expect(convertToGrams({ density: 1 }, 1, 'tbsp')).toEqual({ ok: true, grams: 15 });
    expect(convertToGrams({ density: 1 }, 1, 'cup')).toEqual({ ok: true, grams: 240 });
    expect(convertToGrams({ density: 0.92 }, 1, 'tbsp')).toEqual({ ok: true, grams: 13.8 });
    const milk = convertToGrams({ density: 1.03 }, 250, 'ml');
    expect(milk.ok).toBe(true);
    if (milk.ok) expect(milk.grams).toBeCloseTo(257.5);
  });

  it('converts custom units per food (U3)', () => {
    const dal = { customUnits: [{ name: 'bowl', grams: 150 }, { name: 'scoop', grams: 32 }] };
    expect(convertToGrams(dal, 1.5, 'bowl')).toEqual({ ok: true, grams: 225 });
    expect(convertToGrams(dal, 2, 'scoop')).toEqual({ ok: true, grams: 64 });
    expect(convertToGrams(dal, 1, 'BOWL')).toEqual({ ok: true, grams: 150 });
  });

  it('blocked unit has no conversion (U9)', () => {
    const res = convertToGrams({}, 1, 'cup');
    expect(res).toEqual({ ok: false, reason: 'cup needs a density for this food', needsDensity: true });
    const unknown = convertToGrams({}, 1, 'handful');
    expect(unknown).toEqual({ ok: false, reason: "handful isn't defined for this food", needsDensity: false });
  });

  it('custom unit beats built-in volume when names collide', () => {
    const res = resolveUnit({ customUnits: [{ name: 'cup', grams: 245 }], density: 1.03 }, 'cup');
    expect(res).toEqual({ ok: true, gramsPerUnit: 245, kind: 'custom' });
  });

  it('lists display units with custom first and blocked volume visible', () => {
    const dal = { customUnits: [{ name: 'bowl', grams: 150 }] };
    expect(displayUnitNames(dal)).toEqual(['bowl', 'g', 'tbsp', 'cup']);
    expect(displayUnitNames({ ...dal, density: 1.02 })).toEqual(['bowl', 'g', 'ml', 'tbsp', 'cup']);
  });

  it('reference unit choices include custom units', () => {
    expect(referenceUnitChoices([{ name: 'roti', grams: 45 }])).toContain('roti');
    expect(referenceUnitChoices([{ name: 'roti', grams: 45 }]).slice(0, 2)).toEqual(['g', 'ml']);
  });

  it('rejects negative amounts', () => {
    const res = convertToGrams({}, -1, 'g');
    expect(res.ok).toBe(false);
  });

  it('labels custom units with grams', () => {
    expect(unitLabel({ customUnits: [{ name: 'roti', grams: 45 }] }, 'roti')).toBe('roti (45 g)');
    expect(unitLabel({}, 'g')).toBe('g');
  });
});
