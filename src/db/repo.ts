import { getDb, getDbSync, type Database } from './database';
import { listLiftPrefs } from './strength';
import { CLEAR_STRENGTH_TABLES_SQL } from '@/lib/strength/store';
import { restoreLiftPrefsInTransaction } from '@/lib/strength/prefs';
import { parseFoodsCSV, SAMPLE_FOODS_CSV, type ImportResult } from '@/lib/csv';
import type { Food, FoodSource, LibraryItem, Recipe, RecipeItem } from '@/lib/foods';
import { normalizeNameKey, foodToLibraryItem } from '@/lib/foods';
import { rdaTargets } from '@/lib/rda';
import { recipeToLibraryItem } from '@/lib/recipes';
import type { LogEntry, LogMealRef, Targets } from '@/lib/logs';
import type { DayTypeEntry, PhaseMode, PhaseParams } from '@/lib/coach/types';
import {
  invalidateFoodsCache,
  invalidateLibraryCache,
  invalidateRecipesCache,
} from '@/state/libraryCache';
import type { Measurements } from '@/lib/weight';
import type { WeightDisplayUnit, LengthDisplayUnit } from '@/lib/weight';
import type { BackupData, BackupInput, SettingRow } from '@/lib/backup';

function nowIso(): string {
  return new Date().toISOString();
}

function safeJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    const parsed = JSON.parse(text);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// ---------- foods ----------

interface FoodRow {
  id: number;
  name: string;
  name_key: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  micros_json: string;
  units_json: string;
  density: number | null;
  source: string;
  created_at: string;
  updated_at: string;
}

function rowToFood(row: FoodRow): Food {
  return {
    id: row.id,
    name: row.name,
    kcal: num(row.kcal),
    protein: num(row.protein),
    carbs: num(row.carbs),
    fat: num(row.fat),
    fiber: num(row.fiber),
    sugar: num(row.sugar),
    micros: safeJson(row.micros_json, {}),
    customUnits: safeJson(row.units_json, []),
    density: row.density === null || row.density === undefined ? null : num(row.density),
    source: (row.source === 'CSV' ? 'CSV' : 'Custom') as FoodSource,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function isEmptyState(): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ foods: number; logs: number; targets: number }>(
    'SELECT (SELECT COUNT(*) FROM foods) AS foods, (SELECT COUNT(*) FROM food_log) AS logs, (SELECT COUNT(*) FROM targets) AS targets',
  );
  return !row || (row.foods === 0 && row.logs === 0 && row.targets === 0);
}

export async function listFoods(): Promise<Food[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<FoodRow>('SELECT * FROM foods ORDER BY name COLLATE NOCASE');
  return rows.map(rowToFood);
}

interface LibraryFoodRow {
  id: number;
  name: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  units_json: string;
  source: string;
}

const LEAN_FOOD_SELECT =
  'SELECT id, name, kcal, protein, carbs, fat, units_json, source FROM foods ORDER BY name COLLATE NOCASE';

function rowToLibraryFood(row: LibraryFoodRow): LibraryItem {
  return {
    kind: 'food',
    id: row.id,
    name: row.name,
    kcal: num(row.kcal),
    protein: num(row.protein),
    carbs: num(row.carbs),
    fat: num(row.fat),
    source: (row.source === 'CSV' ? 'CSV' : 'Custom') as FoodSource,
    units: safeJson(row.units_json, []),
    density: null,
  };
}

/** Library rows without the 19-micro JSON blobs Search and Foods never show. */
export async function listLibraryFoods(): Promise<LibraryItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<LibraryFoodRow>(LEAN_FOOD_SELECT);
  return rows.map(rowToLibraryFood);
}

export function listLibraryFoodsSync(): LibraryItem[] {
  const rows = getDbSync().getAllSync<LibraryFoodRow>(LEAN_FOOD_SELECT);
  return rows.map(rowToLibraryFood);
}

export function getFoodSync(id: number): Food | null {
  const row = getDbSync().getFirstSync<FoodRow>('SELECT * FROM foods WHERE id = ?', id);
  return row ? rowToFood(row) : null;
}

export async function getFood(id: number): Promise<Food | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<FoodRow>('SELECT * FROM foods WHERE id = ?', id);
  return row ? rowToFood(row) : null;
}

export async function findFoodByName(name: string): Promise<Food | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<FoodRow>('SELECT * FROM foods WHERE name_key = ?', normalizeNameKey(name));
  return row ? rowToFood(row) : null;
}

export async function upsertFood(food: Food): Promise<number> {
  const db = await getDb();
  const id = await upsertFoodWithDb(db, food);
  invalidateFoodsCache();
  return id;
}

async function upsertFoodWithDb(db: Database, food: Food): Promise<number> {
  const now = nowIso();
  const key = normalizeNameKey(food.name);
  const micros = JSON.stringify(food.micros ?? {});
  const units = JSON.stringify(food.customUnits ?? []);
  if (food.id) {
    await db.runAsync(
      `UPDATE foods SET name = ?, name_key = ?, kcal = ?, protein = ?, carbs = ?, fat = ?, fiber = ?, sugar = ?,
       micros_json = ?, units_json = ?, density = ?, source = ?, updated_at = ? WHERE id = ?`,
      food.name.trim(),
      key,
      food.kcal,
      food.protein,
      food.carbs,
      food.fat,
      food.fiber ?? 0,
      food.sugar ?? 0,
      micros,
      units,
      food.density ?? null,
      food.source,
      now,
      food.id,
    );
    return food.id;
  }
  const existing = await db.getFirstAsync<{ id: number }>('SELECT id FROM foods WHERE name_key = ?', key);
  if (existing) {
    await db.runAsync(
      `UPDATE foods SET name = ?, kcal = ?, protein = ?, carbs = ?, fat = ?, fiber = ?, sugar = ?,
       micros_json = ?, units_json = ?, density = ?, source = ?, updated_at = ? WHERE id = ?`,
      food.name.trim(),
      food.kcal,
      food.protein,
      food.carbs,
      food.fat,
      food.fiber ?? 0,
      food.sugar ?? 0,
      micros,
      units,
      food.density ?? null,
      food.source,
      now,
      existing.id,
    );
    return existing.id;
  }
  const res = await db.runAsync(
    `INSERT INTO foods (name, name_key, kcal, protein, carbs, fat, fiber, sugar, micros_json, units_json, density, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    food.name.trim(),
    key,
    food.kcal,
    food.protein,
    food.carbs,
    food.fat,
    food.fiber ?? 0,
    food.sugar ?? 0,
    micros,
    units,
    food.density ?? null,
    food.source,
    now,
    now,
  );
  return Number(res.lastInsertRowId);
}

export async function restoreFood(food: Food): Promise<void> {
  if (!food.id) {
    await upsertFood(food);
    return;
  }
  const db = await getDb();
  const now = nowIso();
  await db.runAsync(
    `INSERT OR REPLACE INTO foods (id, name, name_key, kcal, protein, carbs, fat, fiber, sugar, micros_json, units_json, density, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    food.id,
    food.name.trim(),
    normalizeNameKey(food.name),
    food.kcal,
    food.protein,
    food.carbs,
    food.fat,
    food.fiber ?? 0,
    food.sugar ?? 0,
    JSON.stringify(food.micros ?? {}),
    JSON.stringify(food.customUnits ?? []),
    food.density ?? null,
    food.source,
    food.createdAt ?? now,
    food.updatedAt ?? now,
  );
  invalidateFoodsCache();
}

export async function deleteFood(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM foods WHERE id = ?', id);
  invalidateFoodsCache();
}

export async function existingFoodNameMap(): Promise<Record<string, number>> {
  const foods = await listFoods();
  const map: Record<string, number> = {};
  for (const f of foods) if (f.id) map[normalizeNameKey(f.name)] = f.id;
  return map;
}

/** F4: apply a parsed CSV import, returning the same counts/report with DB ids assigned. */
export async function applyImportResult(result: ImportResult): Promise<ImportResult> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const op of result.ops) {
      if (op.kind === 'update' && op.existingId) {
        await upsertFoodWithDb(db, { ...op.food, id: op.existingId });
      } else {
        await upsertFoodWithDb(db, op.food);
      }
    }
  });
  invalidateFoodsCache();
  return result;
}

export async function importFoodsCSV(text: string): Promise<ImportResult> {
  const existing = await existingFoodNameMap();
  const parsed = parseFoodsCSV(text, existing);
  if (parsed.error) return parsed;
  return applyImportResult(parsed);
}

export async function loadSampleFoods(): Promise<ImportResult> {
  return importFoodsCSV(SAMPLE_FOODS_CSV);
}

// ---------- recipes ----------

interface RecipeRow {
  id: number;
  name: string;
  portions: number | null;
  cooked_weight: number | null;
  created_at: string;
  updated_at: string;
}

interface RecipeItemRow {
  id: number;
  recipe_id: number;
  item_type: string;
  item_id: number | null;
  name: string;
  amount: number;
  unit: string;
  grams: number;
  per100_json: string;
}

function rowToRecipeItem(row: RecipeItemRow): RecipeItem {
  return {
    id: row.id,
    recipeId: row.recipe_id,
    itemType: row.item_type === 'recipe' ? 'recipe' : 'food',
    itemId: row.item_id ?? null,
    name: row.name,
    amount: num(row.amount),
    unit: row.unit,
    grams: num(row.grams),
    per100: safeJson(row.per100_json, {
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
      sugar: 0,
      micros: {},
    }),
  };
}

function rowToRecipe(row: RecipeRow, itemRows: RecipeItemRow[]): Recipe {
  return {
    id: row.id,
    name: row.name,
    portions: row.portions === null ? null : num(row.portions),
    cookedWeight: row.cooked_weight === null ? null : num(row.cooked_weight),
    items: itemRows.map(rowToRecipeItem),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function recipesFromRows(rows: RecipeRow[], itemRows: RecipeItemRow[]): Recipe[] {
  const byRecipe = new Map<number, RecipeItemRow[]>();
  for (const item of itemRows) {
    const list = byRecipe.get(item.recipe_id);
    if (list) list.push(item);
    else byRecipe.set(item.recipe_id, [item]);
  }
  return rows.map((row) => rowToRecipe(row, byRecipe.get(row.id) ?? []));
}

export async function listRecipes(): Promise<Recipe[]> {
  const db = await getDb();
  const recipes = await db.getAllAsync<RecipeRow>('SELECT * FROM recipes ORDER BY name COLLATE NOCASE');
  const items = await db.getAllAsync<RecipeItemRow>('SELECT * FROM recipe_items ORDER BY position ASC, id ASC');
  return recipesFromRows(recipes, items);
}

export function listRecipesSync(): Recipe[] {
  const db = getDbSync();
  const recipes = db.getAllSync<RecipeRow>('SELECT * FROM recipes ORDER BY name COLLATE NOCASE');
  const items = db.getAllSync<RecipeItemRow>('SELECT * FROM recipe_items ORDER BY position ASC, id ASC');
  return recipesFromRows(recipes, items);
}

export async function listLibraryRecipes(): Promise<LibraryItem[]> {
  return (await listRecipes()).map(recipeToLibraryItem);
}

export function listLibraryRecipesSync(): LibraryItem[] {
  return listRecipesSync().map(recipeToLibraryItem);
}

export async function getRecipe(id: number): Promise<Recipe | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<RecipeRow>('SELECT * FROM recipes WHERE id = ?', id);
  if (!r) return null;
  const items = await db.getAllAsync<RecipeItemRow>(
    'SELECT * FROM recipe_items WHERE recipe_id = ? ORDER BY position ASC, id ASC',
    id,
  );
  return rowToRecipe(r, items);
}

export function getRecipeSync(id: number): Recipe | null {
  const db = getDbSync();
  const r = db.getFirstSync<RecipeRow>('SELECT * FROM recipes WHERE id = ?', id);
  if (!r) return null;
  const items = db.getAllSync<RecipeItemRow>(
    'SELECT * FROM recipe_items WHERE recipe_id = ? ORDER BY position ASC, id ASC',
    id,
  );
  return rowToRecipe(r, items);
}

export async function saveRecipe(recipe: Recipe): Promise<number> {
  const db = await getDb();
  const now = nowIso();
  let recipeId = recipe.id;
  if (recipeId) {
    await db.runAsync(
      'UPDATE recipes SET name = ?, portions = ?, cooked_weight = ?, updated_at = ? WHERE id = ?',
      recipe.name.trim(),
      recipe.portions ?? null,
      recipe.cookedWeight ?? null,
      now,
      recipeId,
    );
    await db.runAsync('DELETE FROM recipe_items WHERE recipe_id = ?', recipeId);
  } else {
    const res = await db.runAsync(
      'INSERT INTO recipes (name, portions, cooked_weight, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      recipe.name.trim(),
      recipe.portions ?? null,
      recipe.cookedWeight ?? null,
      now,
      now,
    );
    recipeId = Number(res.lastInsertRowId);
  }
  for (let i = 0; i < recipe.items.length; i++) {
    const it = recipe.items[i];
    await db.runAsync(
      `INSERT INTO recipe_items (recipe_id, item_type, item_id, name, amount, unit, grams, per100_json, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      recipeId!,
      it.itemType,
      it.itemId ?? null,
      it.name,
      it.amount,
      it.unit,
      it.grams,
      JSON.stringify(it.per100),
      i,
    );
  }
  invalidateRecipesCache();
  return recipeId!;
}

export async function deleteRecipe(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recipe_items WHERE recipe_id = ?', id);
  await db.runAsync('DELETE FROM recipes WHERE id = ?', id);
  invalidateRecipesCache();
}

export async function listLibraryItems(): Promise<LibraryItem[]> {
  const [foods, recipes] = await Promise.all([listFoods(), listRecipes()]);
  return [
    ...foods.map(foodToLibraryItem),
    ...recipes.map(recipeToLibraryItem),
  ];
}

// ---------- food log ----------

interface LogRow {
  id: number;
  date: string;
  meal: string;
  item_type: string;
  item_id: number | null;
  name: string;
  amount: number;
  unit: string;
  grams: number;
  nutrients_json: string;
  created_at: string;
}

function rowToLog(row: LogRow): LogEntry {
  return {
    id: row.id,
    date: row.date,
    meal: (['breakfast', 'lunch', 'snacks', 'dinner'].includes(row.meal) ? row.meal : 'breakfast') as LogEntry['meal'],
    itemType: row.item_type === 'recipe' ? 'recipe' : 'food',
    itemId: row.item_id ?? null,
    name: row.name,
    amount: num(row.amount),
    unit: row.unit,
    grams: num(row.grams),
    nutrients: safeJson(row.nutrients_json, {
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
      sugar: 0,
      micros: {},
    }),
    createdAt: row.created_at,
  };
}

export async function listLogs(): Promise<LogEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<LogRow>('SELECT * FROM food_log ORDER BY date ASC, id ASC');
  return rows.map(rowToLog);
}

export async function logsByDate(date: string): Promise<LogEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<LogRow>('SELECT * FROM food_log WHERE date = ? ORDER BY id ASC', date);
  return rows.map(rowToLog);
}

export function logsByDateSync(date: string): LogEntry[] {
  const rows = getDbSync().getAllSync<LogRow>('SELECT * FROM food_log WHERE date = ? ORDER BY id ASC', date);
  return rows.map(rowToLog);
}

export async function getLog(id: number): Promise<LogEntry | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<LogRow>('SELECT * FROM food_log WHERE id = ?', id);
  return row ? rowToLog(row) : null;
}

export function getLogSync(id: number): LogEntry | null {
  const row = getDbSync().getFirstSync<LogRow>('SELECT * FROM food_log WHERE id = ?', id);
  return row ? rowToLog(row) : null;
}

/** One row per meal and item, oldest last-use first. Backdated meals sort by date, then id. */
export function listLogMealRefsSync(): LogMealRef[] {
  return getDbSync().getAllSync<LogMealRef>(`
    SELECT meal, item_type AS itemType, item_id AS itemId, COUNT(*) AS count
    FROM food_log
    WHERE item_id IS NOT NULL
    GROUP BY meal, item_type, item_id
    ORDER BY MAX(date || printf('%020d', id))
  `);
}

const INSERT_LOG_SQL = `INSERT INTO food_log (date, meal, item_type, item_id, name, amount, unit, grams, nutrients_json, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const UPDATE_LOG_SQL = `UPDATE food_log SET date = ?, meal = ?, item_type = ?, item_id = ?, name = ?, amount = ?, unit = ?, grams = ?, nutrients_json = ?
  WHERE id = ?`;

const RESTORE_LOG_SQL = `INSERT OR REPLACE INTO food_log (id, date, meal, item_type, item_id, name, amount, unit, grams, nutrients_json, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

export async function addLog(entry: LogEntry): Promise<number> {
  const db = await getDb();
  const res = await db.runAsync(
    INSERT_LOG_SQL,
    entry.date,
    entry.meal,
    entry.itemType,
    entry.itemId ?? null,
    entry.name,
    entry.amount,
    entry.unit,
    entry.grams,
    JSON.stringify(entry.nutrients),
    entry.createdAt ?? nowIso(),
  );
  return Number(res.lastInsertRowId);
}

export function addLogSync(entry: LogEntry): number {
  const res = getDbSync().runSync(
    INSERT_LOG_SQL,
    entry.date,
    entry.meal,
    entry.itemType,
    entry.itemId ?? null,
    entry.name,
    entry.amount,
    entry.unit,
    entry.grams,
    JSON.stringify(entry.nutrients),
    entry.createdAt ?? nowIso(),
  );
  return Number(res.lastInsertRowId);
}

export async function updateLog(id: number, entry: LogEntry): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    UPDATE_LOG_SQL,
    entry.date,
    entry.meal,
    entry.itemType,
    entry.itemId ?? null,
    entry.name,
    entry.amount,
    entry.unit,
    entry.grams,
    JSON.stringify(entry.nutrients),
    id,
  );
}

export function updateLogSync(id: number, entry: LogEntry): void {
  getDbSync().runSync(
    UPDATE_LOG_SQL,
    entry.date,
    entry.meal,
    entry.itemType,
    entry.itemId ?? null,
    entry.name,
    entry.amount,
    entry.unit,
    entry.grams,
    JSON.stringify(entry.nutrients),
    id,
  );
}

export async function deleteLog(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM food_log WHERE id = ?', id);
}

export function deleteLogSync(id: number): void {
  getDbSync().runSync('DELETE FROM food_log WHERE id = ?', id);
}

export async function restoreLog(entry: LogEntry): Promise<number> {
  const db = await getDb();
  if (entry.id) {
    await db.runAsync(
      RESTORE_LOG_SQL,
      entry.id,
      entry.date,
      entry.meal,
      entry.itemType,
      entry.itemId ?? null,
      entry.name,
      entry.amount,
      entry.unit,
      entry.grams,
      JSON.stringify(entry.nutrients),
      entry.createdAt ?? nowIso(),
    );
    return entry.id;
  }
  return addLog(entry);
}

export function restoreLogSync(entry: LogEntry): number {
  if (entry.id) {
    getDbSync().runSync(
      RESTORE_LOG_SQL,
      entry.id,
      entry.date,
      entry.meal,
      entry.itemType,
      entry.itemId ?? null,
      entry.name,
      entry.amount,
      entry.unit,
      entry.grams,
      JSON.stringify(entry.nutrients),
      entry.createdAt ?? nowIso(),
    );
    return entry.id;
  }
  return addLogSync(entry);
}

// ---------- weights ----------

export async function listWeights(): Promise<{ date: string; kg: number }[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ date: string; kg: number }>('SELECT date, kg FROM weights ORDER BY date ASC');
  return rows.map((r) => ({ date: r.date, kg: num(r.kg) }));
}

export async function getWeight(date: string): Promise<{ date: string; kg: number } | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ date: string; kg: number }>('SELECT date, kg FROM weights WHERE date = ?', date);
  return row ? { date: row.date, kg: num(row.kg) } : null;
}

export async function upsertWeight(date: string, kg: number): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO weights (date, kg, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET kg = excluded.kg, updated_at = excluded.updated_at`,
    date,
    kg,
    nowIso(),
  );
}

export async function deleteWeight(date: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM weights WHERE date = ?', date);
}

// ---------- measurements ----------

interface MeasurementRow {
  date: string;
  waist: number | null;
  chest: number | null;
  arm: number | null;
  hip: number | null;
  thigh: number | null;
  neck: number | null;
  body_fat: number | null;
}

function rowToMeasurements(row: MeasurementRow): { date: string; values: Measurements } {
  const values: Measurements = {};
  if (row.waist !== null) values.waist = num(row.waist);
  if (row.chest !== null) values.chest = num(row.chest);
  if (row.arm !== null) values.arm = num(row.arm);
  if (row.hip !== null) values.hip = num(row.hip);
  if (row.thigh !== null) values.thigh = num(row.thigh);
  if (row.neck !== null) values.neck = num(row.neck);
  if (row.body_fat !== null) values.bodyFat = num(row.body_fat);
  return { date: row.date, values };
}

export async function listMeasurements(): Promise<{ date: string; values: Measurements }[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<MeasurementRow>('SELECT * FROM measurements ORDER BY date ASC');
  return rows.map(rowToMeasurements);
}

export async function getMeasurements(date: string): Promise<{ date: string; values: Measurements } | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<MeasurementRow>('SELECT * FROM measurements WHERE date = ?', date);
  return row ? rowToMeasurements(row) : null;
}

export async function saveMeasurements(date: string, values: Measurements): Promise<void> {
  const db = await getDb();
  const v = (k: keyof Measurements) => (values[k] === undefined ? null : values[k]!);
  await db.runAsync(
    `INSERT INTO measurements (date, waist, chest, arm, hip, thigh, neck, body_fat, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET waist = excluded.waist, chest = excluded.chest, arm = excluded.arm,
       hip = excluded.hip, thigh = excluded.thigh, neck = excluded.neck, body_fat = excluded.body_fat, updated_at = excluded.updated_at`,
    date,
    v('waist'),
    v('chest'),
    v('arm'),
    v('hip'),
    v('thigh'),
    v('neck'),
    v('bodyFat'),
    nowIso(),
  );
}

export async function deleteMeasurements(date: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM measurements WHERE date = ?', date);
}

// ---------- targets ----------

interface TargetRow {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  micros_json: string;
}

function rowToTargets(row: TargetRow | null): Targets {
  if (!row) return rdaTargets();
  return {
    kcal: num(row.kcal),
    protein: num(row.protein),
    carbs: num(row.carbs),
    fat: num(row.fat),
    micros: safeJson(row.micros_json, {}),
  };
}

export async function getTargets(): Promise<Targets | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<TargetRow>(
    'SELECT kcal, protein, carbs, fat, micros_json FROM targets WHERE id = 1',
  );
  return rowToTargets(row);
}

export function getTargetsSync(): Targets {
  const row = getDbSync().getFirstSync<TargetRow>(
    'SELECT kcal, protein, carbs, fat, micros_json FROM targets WHERE id = 1',
  );
  return rowToTargets(row);
}

export async function saveTargets(targets: Targets): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO targets (id, kcal, protein, carbs, fat, micros_json) VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET kcal = excluded.kcal, protein = excluded.protein, carbs = excluded.carbs,
       fat = excluded.fat, micros_json = excluded.micros_json`,
    targets.kcal,
    targets.protein,
    targets.carbs,
    targets.fat,
    JSON.stringify(targets.micros ?? {}),
  );
}

// ---------- settings ----------

export async function getSetting(key: string, fallback: string | null = null): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

export function getSettingSync(key: string, fallback: string | null = null): string | null {
  const row = getDbSync().getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

export async function getAllSettings(): Promise<SettingRow[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<SettingRow>('SELECT key, value FROM settings ORDER BY key');
  return rows.filter(
    (r) =>
      !r.key.startsWith('healthConnectLastRead') &&
      r.key !== 'samsungLastRead' &&
      r.key !== 'healthConnectPermissionAsked',
  );
}

export async function getUnitSettings(): Promise<{
  weightUnit: WeightDisplayUnit;
  lengthUnit: LengthDisplayUnit;
  haptics: boolean;
}> {
  const [w, l, h] = await Promise.all([
    getSetting('weightUnit', 'kg'),
    getSetting('lengthUnit', 'cm'),
    getSetting('haptics', 'on'),
  ]);
  return {
    weightUnit: w === 'lb' ? 'lb' : 'kg',
    lengthUnit: l === 'in' ? 'in' : 'cm',
    haptics: h !== 'off',
  };
}

// ---------- backup and restore ----------

export async function exportBackupInput(): Promise<BackupInput> {
  const db = await getDb();
  const [
    foods,
    recipes,
    foodLog,
    weights,
    measurements,
    targets,
    settings,
    profileRow,
    planRows,
    phaseRows,
    checkinRows,
    flagRows,
    stepRows,
    dayTypeRows,
    liftPrefs,
  ] = await Promise.all([
      listFoods(),
      listRecipes(),
      listLogs(),
      listWeights(),
      listMeasurements(),
      getTargets(),
      getAllSettings(),
      db.getFirstAsync<{
        sex: string;
        birth_year: number;
        height_cm: number;
        activity: string;
        checkin_weekday: number;
        kcal_per_kg: number;
        kcal_per_step_kg: number;
        advanced_diets: number;
        step_goal: number;
        body_fat: number | null;
        training_weekdays?: number;
        training_shift_pct?: number;
        training_shift_kcal?: number | null;
      }>('SELECT * FROM profile WHERE id = 1'),
      db.getAllAsync<{ id: number; name: string; active: number; created_at: string }>(
        'SELECT * FROM plans ORDER BY id ASC',
      ),
      db.getAllAsync<{
        id: number;
        plan_id: number;
        position: number;
        mode: string;
        start_date: string;
        end_weeks: number | null;
        end_weight_kg: number | null;
        end_date: string | null;
        params_json: string;
      }>('SELECT * FROM phases ORDER BY plan_id ASC, position ASC, id ASC'),
      db.getAllAsync<{
        date: string;
        e_formula: number | null;
        e_observed: number | null;
        e_used: number | null;
        confidence: string | null;
        counted_days: number | null;
        weigh_ins: number | null;
        trend_start: number | null;
        trend_end: number | null;
        proposed_json: string;
        decision: string | null;
        applied_json: string | null;
      }>('SELECT * FROM checkins ORDER BY date ASC'),
      db.getAllAsync<{ date: string; incomplete: number }>('SELECT date, incomplete FROM day_flags ORDER BY date ASC'),
      db.getAllAsync<{ date: string; count: number; source: string }>('SELECT date, count, source FROM steps ORDER BY date ASC'),
      db.getAllAsync<{ date: string; type: string; created_at: string }>('SELECT date, type, created_at FROM day_types ORDER BY date ASC'),
      listLiftPrefs(),
    ]);
  const recipeItems: RecipeItem[] = [];
  const recipesBase = recipes.map((r) => {
    for (const it of r.items) recipeItems.push({ ...it, recipeId: r.id });
    return { ...r, items: [] };
  });
  const safe = <T,>(text: string | null | undefined, fallback: T): T => {
    if (!text) return fallback;
    try {
      return (JSON.parse(text) ?? fallback) as T;
    } catch {
      return fallback;
    }
  };
  const profile = profileRow
    ? {
        sex: profileRow.sex === 'female' ? ('female' as const) : ('male' as const),
        birthYear: profileRow.birth_year,
        heightCm: profileRow.height_cm,
        activity: (['sedentary', 'light', 'moderate', 'active'].includes(profileRow.activity)
          ? profileRow.activity
          : 'light') as 'sedentary' | 'light' | 'moderate' | 'active',
        checkinWeekday: profileRow.checkin_weekday,
        kcalPerKg: profileRow.kcal_per_kg,
        kcalPerStepKg: profileRow.kcal_per_step_kg,
        advancedDiets: !!profileRow.advanced_diets,
        stepGoal: profileRow.step_goal,
        bodyFatPct: profileRow.body_fat,
        trainingWeekdays: Number.isFinite(profileRow.training_weekdays) ? Number(profileRow.training_weekdays) : 0,
        trainingShiftPct: Number.isFinite(profileRow.training_shift_pct) ? Number(profileRow.training_shift_pct) : 10,
        trainingShiftKcal:
          profileRow.training_shift_kcal === null || profileRow.training_shift_kcal === undefined
            ? null
            : Number(profileRow.training_shift_kcal),
      }
    : null;
  const plans = planRows.map((p) => ({ id: p.id, name: p.name, active: !!p.active, createdAt: p.created_at }));
  const phases = phaseRows.map((p) => ({
    id: p.id,
    planId: p.plan_id,
    position: p.position,
    mode: p.mode as PhaseMode,
    startDate: p.start_date,
    endWeeks: p.end_weeks,
    endWeightKg: p.end_weight_kg,
    endDate: p.end_date,
    params: safe<PhaseParams>(p.params_json, {}),
  }));
  const checkins = checkinRows.map((c) => ({
    date: c.date,
    eFormula: c.e_formula,
    eObserved: c.e_observed,
    eUsed: c.e_used,
    confidence:
      c.confidence === 'high' || c.confidence === 'medium' || c.confidence === 'low'
        ? (c.confidence as 'high' | 'medium' | 'low')
        : null,
    countedDays: c.counted_days,
    weighIns: c.weigh_ins,
    trendStart: c.trend_start,
    trendEnd: c.trend_end,
    proposed: safe(c.proposed_json, null),
    decision: c.decision,
    applied: safe(c.applied_json, null),
  }));
  return {
    foods,
    recipes: recipesBase,
    recipeItems,
    foodLog,
    weights,
    measurements,
    targets,
    settings,
    profile,
    plans,
    phases,
    checkins,
    dayFlags: flagRows.map((f) => ({ date: f.date, incomplete: !!f.incomplete })),
    steps: stepRows.map((s) => ({
      date: s.date,
      count: s.count,
      source: s.source === 'health_connect' ? ('health_connect' as const) : ('manual' as const),
    })),
    dayTypes: dayTypeRows
      .filter((r) => r.type === 'training' || r.type === 'rest')
      .map(
        (r): DayTypeEntry => ({
          date: r.date,
          type: r.type as 'training' | 'rest',
          createdAt: r.created_at,
        }),
      ),
    liftPrefs,
  };
}

export async function restoreBackupData(data: BackupData): Promise<void> {
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(
      'DELETE FROM recipe_items; DELETE FROM recipes; DELETE FROM foods; DELETE FROM food_log; DELETE FROM weights; DELETE FROM measurements; DELETE FROM targets; DELETE FROM settings;',
    );
    const now = nowIso();
    for (const f of data.foods) {
      await txn.runAsync(
        `INSERT INTO foods (id, name, name_key, kcal, protein, carbs, fat, fiber, sugar, micros_json, units_json, density, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        f.id ?? null,
        f.name,
        normalizeNameKey(f.name),
        num(f.kcal),
        num(f.protein),
        num(f.carbs),
        num(f.fat),
        num(f.fiber),
        num(f.sugar),
        JSON.stringify(f.micros ?? {}),
        JSON.stringify(f.customUnits ?? []),
        f.density ?? null,
        f.source ?? 'Custom',
        f.createdAt ?? now,
        f.updatedAt ?? now,
      );
    }
    for (const r of data.recipes) {
      await txn.runAsync(
        'INSERT INTO recipes (id, name, portions, cooked_weight, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        r.id ?? null,
        r.name,
        r.portions ?? null,
        r.cookedWeight ?? null,
        r.createdAt ?? now,
        r.updatedAt ?? now,
      );
    }
    for (let i = 0; i < data.recipeItems.length; i++) {
      const it = data.recipeItems[i];
      if (!it.recipeId) continue;
      await txn.runAsync(
        `INSERT INTO recipe_items (id, recipe_id, item_type, item_id, name, amount, unit, grams, per100_json, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        it.id ?? null,
        it.recipeId,
        it.itemType,
        it.itemId ?? null,
        it.name,
        num(it.amount),
        it.unit,
        num(it.grams),
        JSON.stringify(it.per100),
        i,
      );
    }
    for (const l of data.foodLog) {
      await txn.runAsync(
        `INSERT INTO food_log (id, date, meal, item_type, item_id, name, amount, unit, grams, nutrients_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        l.id ?? null,
        l.date,
        l.meal,
        l.itemType,
        l.itemId ?? null,
        l.name,
        num(l.amount),
        l.unit,
        num(l.grams),
        JSON.stringify(l.nutrients),
        l.createdAt ?? now,
      );
    }
    for (const w of data.weights) {
      await txn.runAsync(
        'INSERT INTO weights (date, kg, updated_at) VALUES (?, ?, ?)',
        w.date,
        num(w.kg),
        now,
      );
    }
    for (const m of data.measurements) {
      const vals = m.values ?? {};
      const v = (k: keyof Measurements) => (vals[k] === undefined ? null : vals[k]!);
      await txn.runAsync(
        `INSERT INTO measurements (date, waist, chest, arm, hip, thigh, neck, body_fat, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        m.date,
        v('waist'),
        v('chest'),
        v('arm'),
        v('hip'),
        v('thigh'),
        v('neck'),
        v('bodyFat'),
        now,
      );
    }
    if (data.targets) {
      const t = data.targets;
      await txn.runAsync(
        'INSERT INTO targets (id, kcal, protein, carbs, fat, micros_json) VALUES (1, ?, ?, ?, ?, ?)',
        num(t.kcal),
        num(t.protein),
        num(t.carbs),
        num(t.fat),
        JSON.stringify(t.micros ?? {}),
      );
    }
    for (const s of data.settings) {
      await txn.runAsync('INSERT INTO settings (key, value) VALUES (?, ?)', s.key, String(s.value));
    }
    // v2/v3 coach tables (kept in the same backup; old backups clear them to defaults).
    await txn.execAsync(
      'DELETE FROM day_types; DELETE FROM checkins; DELETE FROM day_flags; DELETE FROM steps; DELETE FROM phases; DELETE FROM plans; DELETE FROM profile;',
    );
    if (data.profile) {
      const p = data.profile;
      await txn.runAsync(
        `INSERT INTO profile (id, sex, birth_year, height_cm, activity, checkin_weekday, kcal_per_kg, kcal_per_step_kg, advanced_diets, step_goal, body_fat, training_weekdays, training_shift_pct, training_shift_kcal)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.sex,
        p.birthYear,
        p.heightCm,
        p.activity,
        p.checkinWeekday,
        p.kcalPerKg,
        p.kcalPerStepKg,
        p.advancedDiets ? 1 : 0,
        p.stepGoal,
        p.bodyFatPct ?? null,
        p.trainingWeekdays ?? 0,
        p.trainingShiftPct ?? 10,
        p.trainingShiftKcal ?? null,
      );
    } else {
      await txn.execAsync('INSERT OR IGNORE INTO profile (id) VALUES (1)');
    }
    for (const dt of data.dayTypes ?? []) {
      if (dt.type !== 'training' && dt.type !== 'rest') continue;
      await txn.runAsync(
        'INSERT INTO day_types (date, type, created_at) VALUES (?, ?, ?)',
        dt.date,
        dt.type,
        dt.createdAt ?? now,
      );
    }
    for (const plan of data.plans ?? []) {
      await txn.runAsync(
        'INSERT INTO plans (id, name, active, created_at) VALUES (?, ?, ?, ?)',
        plan.id ?? null,
        plan.name,
        plan.active ? 1 : 0,
        plan.createdAt ?? now,
      );
    }
    for (const p of data.phases ?? []) {
      await txn.runAsync(
        `INSERT INTO phases (id, plan_id, position, mode, start_date, end_weeks, end_weight_kg, end_date, params_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.id ?? null,
        p.planId ?? null,
        p.position,
        p.mode,
        p.startDate,
        p.endWeeks ?? null,
        p.endWeightKg ?? null,
        p.endDate ?? null,
        JSON.stringify(p.params ?? {}),
      );
    }
    for (const c of data.checkins ?? []) {
      await txn.runAsync(
        `INSERT INTO checkins (date, e_formula, e_observed, e_used, confidence, counted_days, weigh_ins, trend_start, trend_end, proposed_json, decision, applied_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        c.date,
        c.eFormula,
        c.eObserved,
        c.eUsed,
        c.confidence,
        c.countedDays,
        c.weighIns,
        c.trendStart,
        c.trendEnd,
        JSON.stringify(c.proposed ?? {}),
        c.decision,
        c.applied ? JSON.stringify(c.applied) : null,
      );
    }
    for (const f of data.dayFlags ?? []) {
      await txn.runAsync('INSERT INTO day_flags (date, incomplete) VALUES (?, ?)', f.date, f.incomplete ? 1 : 0);
    }
    for (const s of data.steps ?? []) {
      await txn.runAsync(
        'INSERT INTO steps (date, count, source, updated_at) VALUES (?, ?, ?, ?)',
        s.date,
        s.count,
        s.source,
        now,
      );
    }
    // Preferences only: workout_sets and lift_sessions are never touched by restore.
    await restoreLiftPrefsInTransaction(txn, data.liftPrefs);
  });
  invalidateLibraryCache();
}

export async function clearAllData(): Promise<void> {
  const db = await getDb();
  await db.execAsync(
    `DELETE FROM recipe_items; DELETE FROM recipes; DELETE FROM foods; DELETE FROM food_log; DELETE FROM weights;
     DELETE FROM measurements; DELETE FROM targets; DELETE FROM settings;
     DELETE FROM day_types; DELETE FROM checkins; DELETE FROM day_flags; DELETE FROM steps; DELETE FROM phases; DELETE FROM plans; DELETE FROM profile;
     ${CLEAR_STRENGTH_TABLES_SQL}
     INSERT OR IGNORE INTO profile (id) VALUES (1);`,
  );
  invalidateLibraryCache();
}
