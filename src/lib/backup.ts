import type { Food, Recipe, RecipeItem } from './foods';
import type { LogEntry, Targets } from './logs';
import type { WeightEntry } from './weight';
import type { Measurements } from './weight';
import type { CheckinRecord, DayFlag, DayTypeEntry, Phase, Profile, StepEntry } from './coach/types';
import type { LiftPreferences } from './strength/types';

export type SettingRow = { key: string; value: string };

export interface BackupPlan {
  id?: number;
  name: string;
  active: boolean;
  createdAt?: string;
}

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
  profile?: Profile | null;
  plans?: BackupPlan[];
  phases?: Phase[];
  checkins?: CheckinRecord[];
  dayFlags?: DayFlag[];
  steps?: StepEntry[];
  dayTypes?: DayTypeEntry[];
  liftPrefs?: LiftPreferences[];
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
  profile?: Profile | null;
  plans?: BackupPlan[];
  phases?: Phase[];
  checkins?: CheckinRecord[];
  dayFlags?: DayFlag[];
  steps?: StepEntry[];
  dayTypes?: DayTypeEntry[];
  liftPrefs?: LiftPreferences[];
}

export function buildBackup(input: BackupInput, now: Date = new Date()): BackupData {
  const liftPrefs = normalizeLiftPrefs(input.liftPrefs);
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
    profile: input.profile ?? null,
    plans: input.plans ?? [],
    phases: input.phases ?? [],
    checkins: input.checkins ?? [],
    dayFlags: input.dayFlags ?? [],
    steps: input.steps ?? [],
    dayTypes: input.dayTypes ?? [],
    ...(liftPrefs !== undefined ? { liftPrefs } : {}),
  };
}

/** Preferences only: exercise key, pin order (null = deliberately unpinned) and muscle override. */
export function normalizeLiftPrefs(
  value: unknown,
): LiftPreferences[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return [];
  const prefs: LiftPreferences[] = [];
  const seen = new Set<string>();
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const raw = row as Record<string, unknown>;
    if (typeof raw.exercise !== 'string' || raw.exercise.trim() === '') continue;
    const exercise = raw.exercise;
    if (seen.has(exercise)) continue;
    const pinOrder =
      typeof raw.pinOrder === 'number' && Number.isFinite(raw.pinOrder)
        ? raw.pinOrder
        : null;
    const muscle =
      typeof raw.muscle === 'string' && raw.muscle.trim() !== ''
        ? raw.muscle
        : null;
    seen.add(exercise);
    prefs.push({ exercise, pinOrder, muscle });
  }
  return prefs;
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
  for (const key of ['plans', 'phases', 'checkins', 'dayFlags', 'steps', 'dayTypes', 'liftPrefs']) {
    if (obj[key] !== undefined && !Array.isArray(obj[key])) {
      return { ok: false, error: `Backup ${key} are invalid.` };
    }
  }
  const liftPrefs = normalizeLiftPrefs(obj.liftPrefs);
  return {
    ok: true,
    data: {
      ...(obj as unknown as BackupData),
      profile: (obj.profile as Profile | null | undefined) ?? null,
      plans: (obj.plans as BackupPlan[] | undefined) ?? [],
      phases: (obj.phases as Phase[] | undefined) ?? [],
      checkins: (obj.checkins as CheckinRecord[] | undefined) ?? [],
      dayFlags: (obj.dayFlags as DayFlag[] | undefined) ?? [],
      steps: (obj.steps as StepEntry[] | undefined) ?? [],
      dayTypes: (obj.dayTypes as DayTypeEntry[] | undefined) ?? [],
      ...(liftPrefs !== undefined ? { liftPrefs } : {}),
    },
  };
}
