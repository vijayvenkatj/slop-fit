import { getDb, type Database } from './database';
import { parseFoodsCSV, SAMPLE_FOODS_CSV, type ImportResult } from '@/lib/csv';
import type { Food, FoodSource, LibraryItem, Recipe, RecipeItem } from '@/lib/foods';
import { normalizeNameKey, foodToLibraryItem } from '@/lib/foods';
import { rdaTargets } from '@/lib/rda';
import { recipeToLibraryItem } from '@/lib/recipes';
import type { LogEntry, Targets } from '@/lib/logs';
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
  return upsertFoodWithDb(db, food);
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
}

export async function deleteFood(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM foods WHERE id = ?', id);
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

export async function listRecipes(): Promise<Recipe[]> {
  const db = await getDb();
  const recipes = await db.getAllAsync<RecipeRow>('SELECT * FROM recipes ORDER BY name COLLATE NOCASE');
  const items = await db.getAllAsync<RecipeItemRow>('SELECT * FROM recipe_items ORDER BY position ASC, id ASC');
  return recipes.map((r) => ({
    id: r.id,
    name: r.name,
    portions: r.portions === null ? null : num(r.portions),
    cookedWeight: r.cooked_weight === null ? null : num(r.cooked_weight),
    items: items.filter((it) => it.recipe_id === r.id).map(rowToRecipeItem),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function getRecipe(id: number): Promise<Recipe | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<RecipeRow>('SELECT * FROM recipes WHERE id = ?', id);
  if (!r) return null;
  const items = await db.getAllAsync<RecipeItemRow>(
    'SELECT * FROM recipe_items WHERE recipe_id = ? ORDER BY position ASC, id ASC',
    id,
  );
  return {
    id: r.id,
    name: r.name,
    portions: r.portions === null ? null : num(r.portions),
    cookedWeight: r.cooked_weight === null ? null : num(r.cooked_weight),
    items: items.map(rowToRecipeItem),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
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
  return recipeId!;
}

export async function deleteRecipe(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recipe_items WHERE recipe_id = ?', id);
  await db.runAsync('DELETE FROM recipes WHERE id = ?', id);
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

export async function getLog(id: number): Promise<LogEntry | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<LogRow>('SELECT * FROM food_log WHERE id = ?', id);
  return row ? rowToLog(row) : null;
}

export async function addLog(entry: LogEntry): Promise<number> {
  const db = await getDb();
  const res = await db.runAsync(
    `INSERT INTO food_log (date, meal, item_type, item_id, name, amount, unit, grams, nutrients_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    `UPDATE food_log SET date = ?, meal = ?, item_type = ?, item_id = ?, name = ?, amount = ?, unit = ?, grams = ?, nutrients_json = ?
     WHERE id = ?`,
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

export async function restoreLog(entry: LogEntry): Promise<number> {
  const db = await getDb();
  if (entry.id) {
    await db.runAsync(
      `INSERT OR REPLACE INTO food_log (id, date, meal, item_type, item_id, name, amount, unit, grams, nutrients_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

export async function getTargets(): Promise<Targets | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    micros_json: string;
  }>('SELECT kcal, protein, carbs, fat, micros_json FROM targets WHERE id = 1');
  if (!row) return rdaTargets();
  return {
    kcal: num(row.kcal),
    protein: num(row.protein),
    carbs: num(row.carbs),
    fat: num(row.fat),
    micros: safeJson(row.micros_json, {}),
  };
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
  return db.getAllAsync<SettingRow>('SELECT key, value FROM settings ORDER BY key');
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
  const [foods, recipes, foodLog, weights, measurements, targets, settings] = await Promise.all([
    listFoods(),
    listRecipes(),
    listLogs(),
    listWeights(),
    listMeasurements(),
    getTargets(),
    getAllSettings(),
  ]);
  const recipeItems: RecipeItem[] = [];
  const recipesBase = recipes.map((r) => {
    for (const it of r.items) recipeItems.push({ ...it, recipeId: r.id });
    return { ...r, items: [] };
  });
  return { foods, recipes: recipesBase, recipeItems, foodLog, weights, measurements, targets, settings };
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
  });
}

export async function clearAllData(): Promise<void> {
  const db = await getDb();
  await db.execAsync(
    'DELETE FROM recipe_items; DELETE FROM recipes; DELETE FROM foods; DELETE FROM food_log; DELETE FROM weights; DELETE FROM measurements; DELETE FROM targets; DELETE FROM settings;',
  );
}
