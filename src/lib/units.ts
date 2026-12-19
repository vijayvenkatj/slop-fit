export interface CustomUnit {
  name: string;
  grams: number;
}

export interface UnitSource {
  density?: number | null;
  customUnits?: CustomUnit[] | null;
}

export const MASS_FACTORS: Record<string, number> = {
  g: 1,
  kg: 1000,
  mg: 0.001,
};

export const VOLUME_FACTORS: Record<string, number> = {
  ml: 1,
  l: 1000,
  tsp: 5,
  tbsp: 15,
  cup: 240,
};

export const BUILTIN_UNITS = ['g', 'kg', 'mg', 'ml', 'l', 'tsp', 'tbsp', 'cup'] as const;
export type BuiltinUnit = (typeof BUILTIN_UNITS)[number];

export type UnitResolution =
  | { ok: true; gramsPerUnit: number; kind: 'mass' | 'custom' | 'volume' }
  | { ok: false; reason: string; needsDensity: boolean };

export type GramsResult =
  | { ok: true; grams: number }
  | { ok: false; reason: string; needsDensity: boolean };

export function normalizeUnitName(unit: string): string {
  return unit.trim().toLowerCase();
}

export function isBuiltinUnit(unit: string): unit is BuiltinUnit {
  return (BUILTIN_UNITS as readonly string[]).includes(normalizeUnitName(unit));
}

export function resolveUnit(source: UnitSource, unit: string): UnitResolution {
  const name = normalizeUnitName(unit);
  if (!name) return { ok: false, reason: 'Pick a unit', needsDensity: false };

  const custom = (source.customUnits ?? []).find(
    (u) => normalizeUnitName(u.name) === name && Number.isFinite(u.grams) && u.grams > 0,
  );
  if (custom) return { ok: true, gramsPerUnit: custom.grams, kind: 'custom' };

  if (name in MASS_FACTORS) return { ok: true, gramsPerUnit: MASS_FACTORS[name], kind: 'mass' };

  if (name in VOLUME_FACTORS) {
    const density = source.density;
    if (Number.isFinite(density) && (density as number) > 0) {
      return { ok: true, gramsPerUnit: VOLUME_FACTORS[name] * (density as number), kind: 'volume' };
    }
    return {
      ok: false,
      reason: `${unit} needs a density for this food`,
      needsDensity: true,
    };
  }

  return { ok: false, reason: `${unit} isn't defined for this food`, needsDensity: false };
}

export function convertToGrams(source: UnitSource, amount: number, unit: string): GramsResult {
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, reason: 'Amount must be 0 or more', needsDensity: false };
  }
  const res = resolveUnit(source, unit);
  if (!res.ok) return res;
  return { ok: true, grams: amount * res.gramsPerUnit };
}

export function customUnitNames(source: UnitSource): string[] {
  return (source.customUnits ?? [])
    .filter((u) => u.name.trim() && Number.isFinite(u.grams) && u.grams > 0)
    .map((u) => u.name.trim());
}

/**
 * Unit pills shown for a food: its custom units first, then g, then the common
 * built-in units. Volume units stay visible even when blocked so U9 can explain why.
 */
export function displayUnitNames(source: UnitSource): string[] {
  const out: string[] = [];
  const push = (name: string) => {
    const key = normalizeUnitName(name);
    if (key && !out.some((u) => normalizeUnitName(u) === key)) out.push(name);
  };
  customUnitNames(source).forEach(push);
  push('g');
  const hasDensity = Number.isFinite(source.density) && (source.density as number) > 0;
  if (hasDensity) push('ml');
  push('tbsp');
  push('cup');
  return out;
}

/** All units selectable when defining a food's reference amount or a recipe. */
export function referenceUnitChoices(customUnits: CustomUnit[]): string[] {
  const out: string[] = ['g', 'ml', 'cup', 'tbsp', 'tsp', 'kg', 'l', 'mg'];
  for (const u of customUnits) {
    if (u.name.trim() && !out.some((x) => normalizeUnitName(x) === normalizeUnitName(u.name))) {
      out.push(u.name.trim());
    }
  }
  return out;
}

export function unitLabel(source: UnitSource, unit: string): string {
  const res = resolveUnit(source, unit);
  if (res.ok && res.kind === 'custom') {
    const grams = formatUnitGrams(res.gramsPerUnit);
    return `${unit} (${grams} g)`;
  }
  return unit;
}

function formatUnitGrams(g: number): string {
  return Number.isInteger(g) ? String(g) : String(Math.round(g * 10) / 10);
}
