import type { Food, Recipe, RecipeItem } from './foods';
import type { LogEntry, Targets } from './logs';
import type { WeightEntry } from './weight';
import type { Measurements } from './weight';

export type SettingRow = { key: string; value: string };

export interface BackupData {
  version: 1;
  exportedAt: string;
  foods: Food[];
  recipes: Recipe[];
  recipeItems: RecipeItem[];
  foodLog: LogEntry[];
  weights: WeightEntry[];
  measurements: { date: string; values: Measurements }[];
  targets: Targets | null;
  settings: SettingRow[];
}

export interface BackupInput {
  foods: Food[];
  recipes: Recipe[];
  recipeItems: RecipeItem[];
  foodLog: LogEntry[];
  weights: WeightEntry[];
  measurements: { date: string; values: Measurements }[];
  targets: Targets | null;
  settings: SettingRow[];
}

export function buildBackup(input: BackupInput, now: Date = new Date()): BackupData {
  return {
    version: 1,
    exportedAt: now.toISOString(),
    foods: input.foods,
    recipes: input.recipes,
    recipeItems: input.recipeItems,
    foodLog: input.foodLog,
    weights: input.weights,
    measurements: input.measurements,
    targets: input.targets,
    settings: input.settings,
  };
}

export function serializeBackup(input: BackupInput, now: Date = new Date()): string {
  return JSON.stringify(buildBackup(input, now), null, 2);
}

export function parseBackup(json: string): { ok: true; data: BackupData } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'That file is not a backup.' };
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return { ok: false, error: 'Unsupported backup version.' };
  const arrays = ['foods', 'recipes', 'recipeItems', 'foodLog', 'weights', 'measurements', 'settings'];
  for (const key of arrays) {
    if (!Array.isArray(obj[key])) return { ok: false, error: `Backup is missing ${key}.` };
  }
  if (obj.targets !== null && typeof obj.targets !== 'object') {
    return { ok: false, error: 'Backup targets are invalid.' };
  }
  return { ok: true, data: obj as unknown as BackupData };
}
