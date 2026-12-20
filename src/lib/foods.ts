import type { CustomUnit } from './units';
import type { Micros, Nutrients } from './nutrition';
import { normalizeNutrientKey } from './nutrition';

export type FoodSource = 'Custom' | 'CSV';

export interface Food {
  id?: number;
  name: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  micros: Micros;
  customUnits: CustomUnit[];
  density: number | null;
  source: FoodSource;
  createdAt?: string;
  updatedAt?: string;
}

export interface RecipeItem {
  id?: number;
  recipeId?: number;
  itemType: 'food' | 'recipe';
  itemId: number | null;
  name: string;
  amount: number;
  unit: string;
  grams: number;
  per100: Nutrients;
}

export interface Recipe {
  id?: number;
  name: string;
  portions: number | null;
  cookedWeight: number | null;
  items: RecipeItem[];
  createdAt?: string;
  updatedAt?: string;
}

export type LibraryKind = 'food' | 'recipe';

export interface LibraryItem {
  kind: LibraryKind;
  id: number;
  name: string;
  kcal: number; // per 100 g
  protein: number;
  carbs: number;
  fat: number;
  source: FoodSource | 'Recipe';
  units: CustomUnit[];
  density: number | null;
}

export function foodNutrientsPer100(food: Food): Nutrients {
  return {
    kcal: food.kcal,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    fiber: food.fiber,
    sugar: food.sugar,
    micros: food.micros ?? {},
  };
}

export function foodToLibraryItem(food: Food): LibraryItem {
  return {
    kind: 'food',
    id: food.id ?? 0,
    name: food.name,
    kcal: food.kcal,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    source: food.source,
    units: food.customUnits,
    density: food.density,
  };
}

export function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Units shown in list rows: custom units plus g. */
export function listUnitsLabel(item: LibraryItem): string {
  const names: string[] = [];
  for (const u of item.units) {
    if (u.name.trim() && !names.some((n) => normalizeNameKey(n) === normalizeNameKey(u.name))) names.push(u.name.trim());
  }
  if (!names.some((n) => normalizeNameKey(n) === 'g')) names.push('g');
  return names.join(' · ');
}

/** kcal per first custom unit, else per 100 g. */
export function kcalLabel(item: LibraryItem): string {
  const first = item.units[0];
  if (first && first.grams > 0) {
    return `${Math.round((item.kcal * first.grams) / 100)} / ${first.name}`;
  }
  return `${Math.round(item.kcal)} / 100 g`;
}

/** Strip accents and case for search. */
export function searchNormalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function queryTokens(query: string): string[] {
  return searchNormalize(query)
    .split(/\s+/)
    .filter(Boolean);
}

/** Matches prepared tokens against an already-normalized name. */
export function matchesNormalized(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  return tokens.some((t) => haystack.includes(t));
}

/** F3: matches any word, ignores case and accents. Empty query matches all. */
export function matchesQuery(name: string, query: string): boolean {
  return matchesNormalized(searchNormalize(name), queryTokens(query));
}

export interface SearchEntry {
  key: string;
  kind: LibraryKind;
  id: number;
  name: string;
  lastLogged: number;
  season?: number;
}

export function rankSearchResults<T extends SearchEntry>(entries: T[], query: string): T[] {
  const filtered = entries.filter((e) => matchesQuery(e.name, query));
  return filtered.sort((a, b) => {
    if (a.lastLogged !== b.lastLogged) return b.lastLogged - a.lastLogged;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

export function csvMicroColumn(key: string, unit: 'g' | 'mg' | 'µg'): string {
  const suffix = unit === 'µg' ? 'mcg' : unit;
  return `${key}_${suffix}`;
}

export function microKeyFromColumn(column: string): { key: string; unit: 'g' | 'mg' | 'µg' | 'IU' } | null {
  const lower = column.trim().toLowerCase();
  const match = /^(.+)_(mcg|ug|mg|g|iu)$/.exec(lower);
  if (!match) return null;
  const rawKey = normalizeNutrientKey(match[1]);
  const suffix = match[2];
  const unit = suffix === 'mcg' || suffix === 'ug' ? 'µg' : suffix === 'iu' ? 'IU' : (suffix as 'g' | 'mg');
  return { key: rawKey, unit };
}
