import { getDb, getDbSync } from './database';
import { readDayLabels, type DayLabels } from '../lib/coach/weekView';
import { SAMSUNG_CACHE_KEY, STEP_SOURCE_KEY, selectedSteps, stepSource } from '../lib/stepSource';
import {
  listLogs,
  listMeasurements,
  listWeights,
  getTargets,
  getSetting,
  getSettingSync,
  setSetting,
} from './repo';
import { addDaysKey, daysBetween, formatWeekLabel, parseDateKey, startOfWeekKey, todayKey } from '../lib/dates';
import type { LogEntry, Targets } from '../lib/logs';
import type { Measurements, WeightEntry } from '../lib/weight';
import type {
  CheckinApplied,
  CheckinDecision,
  CheckinProposal,
  CheckinRecord,
  CheckinTrainingSplit,
  CoachTablesData,
  DayFlag,
  DayTypeEntry,
  Phase,
  PhaseMode,
  PhaseParams,
  Plan,
  Profile,
  ProposedTargets,
  StepEntry,
  TrainingHistoryEntry,
} from '../lib/coach/types';
import {
  hasBalancedTrainingDays,
  trainingConfigForDate,
  weekTargets,
  type DayMacros,
  type DaySwap,
  type RefeedMap,
  type WeekTargetsResult,
} from '../lib/coach/training';
import { buildTrendSeries, trendOnDate, trendRate, type TrendPoint, type TrendRate } from '../lib/coach/trend';
import {
  burnChangeText,
  estimateCheckinBurn,
  lastWeekHeadline,
  lastWeekSummary,
  latestCheckinDate,
  weekStepAverages,
} from '../lib/coach/checkin';
import {
  averageStepsForDates,
  MIN_STEP_DAYS,
  burnSplit,
  confidenceFromCounts,
  estimateBurn,
  smoothWeeklyEstimate,
  stepsMap,
  startingEstimate,
  type BurnEstimate,
} from '../lib/coach/burn';
import {
  computeProposalTargets,
  computePhaseTargets,
  cyclingInEffect,
  isRefeedDay,
  normalizePhaseParams,
  rateKgPerWeek,
  resolveTargetsForDate,
  weekStartForDate,
  type EffectivePhaseParams,
  type ResolvedTargets,
} from '../lib/coach/targets';
import {
  goalDateForWeight,
  phaseWord,
  resolvePlanTimeline,
  timelinePhaseForDate,
  waterShiftDates as computeWaterShiftDates,
  type PlanTimeline,
  type TimelinePhase,
} from '../lib/coach/plans';
import {
  adherenceWeek,
  bodyRows,
  phaseHistoryRows,
  stepsChartData,
  type AdherenceWeek,
  type BodyRow,
  type PhaseHistoryRow,
  type StepChartData,
} from '../lib/coach/metrics';
import { formatNumberGroup, targetRuleSentence } from '../lib/coach/words';
import type { PhaseTargetNumbers } from '../lib/coach/targets';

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

function roundE(v: number): number {
  return Math.round(v / 10) * 10;
}

// ---------- profile ----------

const DEFAULT_PROFILE: Profile = {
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
  trainingWeekdays: 0,
  trainingShiftPct: 10,
  trainingShiftKcal: null,
};

interface ProfileRow {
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
}

function parseTrainingHistory(raw: string | null): TrainingHistoryEntry[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    return parsed.filter(
      (e): e is TrainingHistoryEntry =>
        !!e &&
        typeof e === 'object' &&
        typeof (e as TrainingHistoryEntry).from === 'string' &&
        typeof (e as TrainingHistoryEntry).weekdays === 'number' &&
        typeof (e as TrainingHistoryEntry).pct === 'number',
    );
  } catch {
    return undefined;
  }
}

function withTrainingHistory(profile: Profile, raw: string | null): Profile {
  const history = parseTrainingHistory(raw);
  return history ? { ...profile, trainingHistory: history } : profile;
}

function rowToProfile(row: ProfileRow | null): Profile {
  if (!row) return { ...DEFAULT_PROFILE };
  const activity =
    row.activity === 'sedentary' || row.activity === 'light' || row.activity === 'moderate' || row.activity === 'active'
      ? row.activity
      : 'light';
  return {
    sex: row.sex === 'female' ? 'female' : 'male',
    birthYear: Number.isFinite(row.birth_year) ? row.birth_year : DEFAULT_PROFILE.birthYear,
    heightCm: Number.isFinite(row.height_cm) ? row.height_cm : DEFAULT_PROFILE.heightCm,
    activity,
    checkinWeekday: Number.isFinite(row.checkin_weekday) ? row.checkin_weekday : 1,
    kcalPerKg: Number.isFinite(row.kcal_per_kg) ? row.kcal_per_kg : 7700,
    kcalPerStepKg: Number.isFinite(row.kcal_per_step_kg) ? row.kcal_per_step_kg : 0.0005,
    advancedDiets: !!row.advanced_diets,
    stepGoal: Number.isFinite(row.step_goal) ? row.step_goal : 10000,
    bodyFatPct:
      row.body_fat === null || row.body_fat === undefined || !Number.isFinite(row.body_fat)
        ? null
        : row.body_fat,
    trainingWeekdays:
      row.training_weekdays === null || row.training_weekdays === undefined || !Number.isFinite(row.training_weekdays)
        ? 0
        : Math.max(0, Math.floor(row.training_weekdays)) & 0b1111111,
    trainingShiftPct:
      row.training_shift_pct === null ||
      row.training_shift_pct === undefined ||
      !Number.isFinite(row.training_shift_pct)
        ? 10
        : row.training_shift_pct,
    trainingShiftKcal:
      row.training_shift_kcal === null ||
      row.training_shift_kcal === undefined ||
      !Number.isFinite(row.training_shift_kcal)
        ? null
        : row.training_shift_kcal,
  };
}

export async function getProfile(): Promise<Profile> {
  const db = await getDb();
  const row = await db.getFirstAsync<ProfileRow>('SELECT * FROM profile WHERE id = 1');
  const historyRaw = await getSetting('trainingHistory', null);
  return withTrainingHistory(rowToProfile(row), historyRaw);
}

export function getProfileSync(): Profile {
  const row = getDbSync().getFirstSync<ProfileRow>('SELECT * FROM profile WHERE id = 1');
  const historyRaw = getSettingSync('trainingHistory', null);
  return withTrainingHistory(rowToProfile(row), historyRaw);
}

export async function saveProfile(profile: Profile): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO profile (id, sex, birth_year, height_cm, activity, checkin_weekday, kcal_per_kg, kcal_per_step_kg, advanced_diets, step_goal, body_fat, training_weekdays, training_shift_pct, training_shift_kcal)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET sex = excluded.sex, birth_year = excluded.birth_year, height_cm = excluded.height_cm,
       activity = excluded.activity, checkin_weekday = excluded.checkin_weekday, kcal_per_kg = excluded.kcal_per_kg,
       kcal_per_step_kg = excluded.kcal_per_step_kg, advanced_diets = excluded.advanced_diets, step_goal = excluded.step_goal,
       body_fat = excluded.body_fat, training_weekdays = excluded.training_weekdays,
       training_shift_pct = excluded.training_shift_pct, training_shift_kcal = excluded.training_shift_kcal`,
    profile.sex,
    profile.birthYear,
    profile.heightCm,
    profile.activity,
    profile.checkinWeekday,
    profile.kcalPerKg,
    profile.kcalPerStepKg,
    profile.advancedDiets ? 1 : 0,
    profile.stepGoal,
    profile.bodyFatPct ?? null,
    profile.trainingWeekdays ?? 0,
    profile.trainingShiftPct ?? 10,
    profile.trainingShiftKcal ?? null,
  );
}

/** B1/B3: saves training weekdays/shift and records that it starts tomorrow. */
export async function saveTrainingConfig(
  next: { trainingWeekdays: number; trainingShiftPct: number; trainingShiftKcal: number | null },
  today: string,
): Promise<Profile> {
  const current = await getProfile();
  const existingRaw = await getSetting('trainingHistory', null);
  const history: TrainingHistoryEntry[] = parseTrainingHistory(existingRaw)
    ? [...(parseTrainingHistory(existingRaw) as TrainingHistoryEntry[])]
    : [];
  if (history.length === 0) {
    history.push({
      from: '0000-01-01',
      weekdays: current.trainingWeekdays ?? 0,
      pct: current.trainingShiftPct ?? 10,
      kcal: current.trainingShiftKcal ?? null,
    });
  }
  const from = addDaysKey(today, 1);
  const entry: TrainingHistoryEntry = {
    from,
    weekdays: next.trainingWeekdays,
    pct: next.trainingShiftPct,
    kcal: next.trainingShiftKcal,
  };
  const idx = history.findIndex((h) => h.from === from);
  if (idx >= 0) history[idx] = entry;
  else history.push(entry);
  history.sort((a, b) => a.from.localeCompare(b.from));
  const merged: Profile = {
    ...current,
    trainingWeekdays: next.trainingWeekdays,
    trainingShiftPct: next.trainingShiftPct,
    trainingShiftKcal: next.trainingShiftKcal,
  };
  await saveProfile(merged);
  await setSetting('trainingHistory', JSON.stringify(history));
  return { ...merged, trainingHistory: history };
}

// ---------- plans and phases ----------

interface PlanRow {
  id: number;
  name: string;
  active: number;
  created_at: string;
}

interface PhaseRow {
  id: number;
  plan_id: number;
  position: number;
  mode: string;
  start_date: string;
  end_weeks: number | null;
  end_weight_kg: number | null;
  end_date: string | null;
  params_json: string;
}

const VALID_MODES: PhaseMode[] = ['cut', 'psmf', 'diet_break', 'maintain', 'gain', 'manual'];

function rowToPhase(row: PhaseRow): Phase {
  const mode = VALID_MODES.includes(row.mode as PhaseMode) ? (row.mode as PhaseMode) : 'maintain';
  return {
    id: row.id,
    planId: row.plan_id,
    position: row.position,
    mode,
    startDate: row.start_date,
    endWeeks: row.end_weeks === null || row.end_weeks === undefined ? null : Number(row.end_weeks),
    endWeightKg: row.end_weight_kg === null || row.end_weight_kg === undefined ? null : Number(row.end_weight_kg),
    endDate: row.end_date ?? null,
    params: safeJson<PhaseParams>(row.params_json, {}),
  };
}

async function loadPhases(planId: number): Promise<Phase[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<PhaseRow>(
    'SELECT * FROM phases WHERE plan_id = ? ORDER BY position ASC, id ASC',
    planId,
  );
  return rows.map(rowToPhase);
}

export async function getPlan(id: number): Promise<Plan | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<PlanRow>('SELECT * FROM plans WHERE id = ?', id);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    active: !!row.active,
    createdAt: row.created_at,
    phases: await loadPhases(row.id),
  };
}

export async function getActivePlan(): Promise<Plan | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<PlanRow>('SELECT * FROM plans WHERE active = 1 ORDER BY id DESC LIMIT 1');
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    active: true,
    createdAt: row.created_at,
    phases: await loadPhases(row.id),
  };
}

export async function listPlans(): Promise<Plan[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<PlanRow>('SELECT * FROM plans ORDER BY id ASC');
  const out: Plan[] = [];
  for (const row of rows) {
    out.push({
      id: row.id,
      name: row.name,
      active: !!row.active,
      createdAt: row.created_at,
      phases: await loadPhases(row.id),
    });
  }
  return out;
}

async function insertPhases(planId: number, phases: Phase[]): Promise<void> {
  const db = await getDb();
  for (let i = 0; i < phases.length; i++) {
    const p = phases[i];
    await db.runAsync(
      `INSERT INTO phases (plan_id, position, mode, start_date, end_weeks, end_weight_kg, end_date, params_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      planId,
      i,
      p.mode,
      p.startDate,
      p.endWeeks ?? null,
      p.endWeightKg ?? null,
      p.endDate ?? null,
      JSON.stringify(p.params ?? {}),
    );
  }
}

export async function createPlan(name: string, phases: Phase[]): Promise<Plan> {
  const db = await getDb();
  const now = nowIso();
  let planId = 0;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE plans SET active = 0');
    const res = await db.runAsync(
      'INSERT INTO plans (name, active, created_at) VALUES (?, 1, ?)',
      name.trim() || 'My plan',
      now,
    );
    planId = Number(res.lastInsertRowId);
  });
  await insertPhases(planId, phases);
  const plan = await getPlan(planId);
  return plan!;
}

export async function replacePlanPhases(planId: number, phases: Phase[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM phases WHERE plan_id = ?', planId);
    let pos = 0;
    for (const p of phases) {
      await db.runAsync(
        `INSERT INTO phases (plan_id, position, mode, start_date, end_weeks, end_weight_kg, end_date, params_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        planId,
        pos++,
        p.mode,
        p.startDate,
        p.endWeeks ?? null,
        p.endWeightKg ?? null,
        p.endDate ?? null,
        JSON.stringify(p.params ?? {}),
      );
    }
  });
}

export async function updatePlanName(planId: number, name: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE plans SET name = ? WHERE id = ?', name, planId);
}

export async function setActivePlan(planId: number): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE plans SET active = 0');
    await db.runAsync('UPDATE plans SET active = 1 WHERE id = ?', planId);
  });
}

export async function deletePlan(planId: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM phases WHERE plan_id = ?', planId);
  await db.runAsync('DELETE FROM plans WHERE id = ?', planId);
}

// ---------- check-ins ----------

interface CheckinRow {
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
}

function rowToCheckin(row: CheckinRow): CheckinRecord {
  return {
    date: row.date,
    eFormula: row.e_formula,
    eObserved: row.e_observed,
    eUsed: row.e_used,
    confidence:
      row.confidence === 'high' || row.confidence === 'medium' || row.confidence === 'low'
        ? row.confidence
        : null,
    countedDays: row.counted_days,
    weighIns: row.weigh_ins,
    trendStart: row.trend_start,
    trendEnd: row.trend_end,
    proposed: safeJson<CheckinProposal | null>(row.proposed_json, null),
    decision: row.decision,
    applied: safeJson<CheckinApplied | null>(row.applied_json, null),
  };
}

export async function listCheckins(): Promise<CheckinRecord[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<CheckinRow>('SELECT * FROM checkins ORDER BY date ASC');
  return rows.map(rowToCheckin);
}

export async function getCheckin(date: string): Promise<CheckinRecord | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<CheckinRow>('SELECT * FROM checkins WHERE date = ?', date);
  return row ? rowToCheckin(row) : null;
}

export async function saveCheckin(record: CheckinRecord): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO checkins (date, e_formula, e_observed, e_used, confidence, counted_days, weigh_ins, trend_start, trend_end, proposed_json, decision, applied_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET e_formula = excluded.e_formula, e_observed = excluded.e_observed,
       e_used = excluded.e_used, confidence = excluded.confidence, counted_days = excluded.counted_days,
       weigh_ins = excluded.weigh_ins, trend_start = excluded.trend_start, trend_end = excluded.trend_end,
       proposed_json = excluded.proposed_json, decision = excluded.decision, applied_json = excluded.applied_json`,
    record.date,
    record.eFormula,
    record.eObserved,
    record.eUsed,
    record.confidence,
    record.countedDays,
    record.weighIns,
    record.trendStart,
    record.trendEnd,
    JSON.stringify(record.proposed ?? null),
    record.decision,
    record.applied ? JSON.stringify(record.applied) : null,
  );
}

// ---------- day flags ----------

interface DayFlagRow {
  date: string;
  incomplete: number;
}

export async function listDayFlags(): Promise<DayFlag[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<DayFlagRow>('SELECT date, incomplete FROM day_flags ORDER BY date ASC');
  return rows.map((r) => ({ date: r.date, incomplete: !!r.incomplete }));
}

export async function setDayIncomplete(date: string, incomplete: boolean): Promise<void> {
  const db = await getDb();
  if (!incomplete) {
    await db.runAsync('DELETE FROM day_flags WHERE date = ?', date);
    return;
  }
  await db.runAsync(
    `INSERT INTO day_flags (date, incomplete) VALUES (?, 1)
     ON CONFLICT(date) DO UPDATE SET incomplete = 1`,
    date,
  );
}

// ---------- steps ----------

interface StepRow {
  date: string;
  count: number;
  source: string;
}

export async function listSteps(): Promise<StepEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<StepRow>('SELECT date, count, source FROM steps ORDER BY date ASC');
  const source = stepSource(await getSetting(STEP_SOURCE_KEY));
  const samsung = source === 'samsung' ? await getSetting(SAMSUNG_CACHE_KEY) : null;
  return selectedSteps(rows.map((r): StepEntry => ({
    date: r.date,
    count: Number(r.count) || 0,
    source: r.source === 'health_connect' ? 'health_connect' : 'manual',
  })), source, samsung);
}

export async function setManualSteps(date: string, count: number): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO steps (date, count, source, updated_at) VALUES (?, ?, 'manual', ?)
     ON CONFLICT(date) DO UPDATE SET count = excluded.count, source = 'manual', updated_at = excluded.updated_at`,
    date,
    Math.max(0, Math.round(count)),
    nowIso(),
  );
}

export async function deleteSteps(date: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM steps WHERE date = ?', date);
}

export async function upsertHealthSteps(entries: { date: string; count: number }[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDb();
  const now = nowIso();
  await db.withTransactionAsync(async () => {
    for (const e of entries) {
      await db.runAsync(
        `INSERT INTO steps (date, count, source, updated_at) VALUES (?, ?, 'health_connect', ?)
         ON CONFLICT(date) DO UPDATE SET count = excluded.count, source = 'health_connect', updated_at = excluded.updated_at
         WHERE steps.source != 'manual'`,
        e.date,
        Math.max(0, Math.round(e.count)),
        now,
      );
    }
  });
}

export async function healthStepDates(): Promise<{ minDate: string | null; maxDate: string | null }> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ minDate: string | null; maxDate: string | null }>(
    "SELECT MIN(date) AS minDate, MAX(date) AS maxDate FROM steps WHERE source = 'health_connect'",
  );
  return { minDate: row?.minDate ?? null, maxDate: row?.maxDate ?? null };
}

// ---------- day types (v3 swaps) ----------

export async function listDayTypes(): Promise<DayTypeEntry[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ date: string; type: string; created_at: string }>(
    'SELECT date, type, created_at FROM day_types ORDER BY date ASC',
  );
  return rows
    .filter((r) => r.type === 'training' || r.type === 'rest')
    .map((r) => ({ date: r.date, type: r.type as 'training' | 'rest', createdAt: r.created_at }));
}

export async function setDayType(date: string, type: 'training' | 'rest'): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO day_types (date, type, created_at) VALUES (?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET type = excluded.type, created_at = excluded.created_at`,
    date,
    type,
    nowIso(),
  );
}

export async function deleteDayType(date: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM day_types WHERE date = ?', date);
}

// ---------- full data and snapshot ----------

export async function loadCoachTables(): Promise<{
  profile: Profile;
  plans: Plan[];
  checkins: CheckinRecord[];
  dayFlags: DayFlag[];
  steps: StepEntry[];
  dayTypes: DayTypeEntry[];
  v1Targets: Targets;
}> {
  const [profile, plans, checkins, dayFlags, steps, dayTypes, v1Targets] = await Promise.all([
    getProfile(),
    listPlans(),
    listCheckins(),
    listDayFlags(),
    listSteps(),
    listDayTypes(),
    getTargets(),
  ]);
  return {
    profile,
    plans,
    checkins,
    dayFlags,
    steps,
    dayTypes,
    v1Targets: v1Targets ?? { kcal: 0, protein: 0, carbs: 0, fat: 0, micros: {} },
  };
}

export interface GoalSnapshot {
  kind: 'goal' | 'maintain_after_goal';
  actionWord: string;
  targetWeightKg: number;
  currentWeightKg: number;
  startWeightKg: number | null;
  progressKg: number;
  toGoKg: number;
  fraction: number;
  reached: boolean;
  reachedDate: string | null;
  rateText: string;
  goalDate: string | null;
  aimRateKg: number | null;
  rate28Kg: number | null;
}

export interface WeeklyBurnBar {
  weekStart: string;
  label: string;
  value: number | null;
  current: boolean;
}

export interface CoachSnapshot {
  today: string;
  profile: Profile;
  activePlan: Plan | null;
  timeline: PlanTimeline | null;
  currentPhase: TimelinePhase | null;
  logs: LogEntry[];
  weights: WeightEntry[];
  measurements: { date: string; values: Measurements }[];
  v1Targets: Targets;
  bodyFatPct: number | null;
  trendSeries: TrendPoint[];
  trendRate: TrendRate;
  waterShiftDates: Set<string>;
  dayFlags: DayFlag[];
  steps: StepEntry[];
  stepMap: Map<string, { count: number; source: string }>;
  burn: BurnEstimate;
  burnValues: { body: number; steps: number; base: number };
  currentE: number;
  currentEUnrounded: number;
  burnDisplay: number;
  burnWeekly: WeeklyBurnBar[];
  checkins: CheckinRecord[];
  dueCheckinDate: string | null;
  checkinDue: boolean;
  checkinProposal: CheckinProposal | null;
  checkinBurn: {
    newE: number;
    oldE: number;
    rawBlended: number;
    formula: number;
    observed: number | null;
    confidence: BurnEstimate['confidence'];
    countedDays: number;
    weighIns: number;
    windowDays: number;
    averageIntake: number | null;
    effectiveTrendChange: number | null;
    trendStart: number | null;
    trendEnd: number | null;
    averageSteps: number | null;
    hasStepData: boolean;
    formulaMethod: 'katch' | 'mifflin';
  } | null;
  todayTargets: ResolvedTargets;
  targetsForDate: (date: string, preview?: DaySwap) => ResolvedTargets;
  dayLabels: DayLabels;
  dayTypes: Record<string, 'training' | 'rest'>;
  trainingBase: DayMacros;
  todayIncomplete: boolean;
  todaySteps: number | null;
  stepGoal: number;
  hasStepData: boolean;
  averageSteps: number | null;
  stepsChart: StepChartData;
  thisWeek: AdherenceWeek;
  bodyRows: BodyRow[];
  phaseHistory: PhaseHistoryRow[];
  goal: GoalSnapshot | null;
  lastAppliedCheckin: CheckinRecord | null;
  phaseStartDate: string | null;
  firstPhaseStart: string | null;
  burnRuleSentence: string;
  burnAimRateSigned: number | null;
}

function appliedFromOf(record: CheckinRecord): string | null {
  const applied = record.applied as CheckinApplied | null;
  return applied && typeof applied.appliedFrom === 'string' ? applied.appliedFrom : null;
}

function eUsedOf(record: CheckinRecord): number | null {
  if (typeof record.eUsed === 'number' && Number.isFinite(record.eUsed)) return record.eUsed;
  const applied = record.applied as CheckinApplied | null;
  if (applied && typeof applied.eUsed === 'number' && Number.isFinite(applied.eUsed)) return applied.eUsed;
  return null;
}

function signedAimRate(phase: Phase | null, trendKg: number, bodyFatPct: number | null): number | null {
  if (!phase) return null;
  if (phase.mode === 'manual' || phase.mode === 'psmf') return null;
  const params = normalizePhaseParams(phase.mode, phase.params);
  if (phase.mode === 'maintain' || phase.mode === 'diet_break') return 0;
  const mag = rateKgPerWeek(params, trendKg);
  return phase.mode === 'cut' ? -mag : mag;
}

function rateSentence(rate: TrendRate, phase: Phase | null, trendKg: number, bodyFatPct: number | null): string {
  const r = rate.kgPerWeek28 ?? rate.kgPerWeek14;
  if (r === null) return 'Not enough weigh-ins yet.';
  const abs = Math.abs(r);
  const base =
    abs < 0.05 ? 'Holding steady' : r < 0 ? `Losing ${abs.toFixed(2)} kg a week` : `Gaining ${abs.toFixed(2)} kg a week`;
  const aim = signedAimRate(phase, trendKg, bodyFatPct);
  if (aim === null) return `${base}.`;
  const aimAbs = Math.abs(aim);
  const directionOk = aimAbs < 0.05 ? abs < 0.15 : Math.sign(r) === Math.sign(aim);
  const onPlan = directionOk && Math.abs(abs - aimAbs) <= Math.max(0.15, aimAbs * 0.25);
  if (onPlan) return `${base}, on plan.`;
  if (aimAbs < 0.05) return `${base}.`;
  return `${base}, ${directionOk ? (abs > aimAbs ? 'faster than planned' : 'slower than planned') : 'not the planned direction'}.`;
}

function targetNumbersFromResolved(r: ResolvedTargets): ProposedTargets {
  return {
    kcal: r.targets.kcal,
    protein: r.targets.protein,
    carbs: r.targets.carbs,
    fat: r.targets.fat,
  };
}

function targetNumbersFromProposal(n: PhaseTargetNumbers): ProposedTargets {
  return { kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat };
}

function macrosToProposed(m: DayMacros): ProposedTargets {
  return { kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat };
}

function buildTrainingSplit(
  phase: Phase,
  dueDate: string,
  profile: Profile,
  oldBurn: number,
  newBurn: number,
  trendKg: number,
  bodyFatPct: number | null,
  swaps: DaySwap[],
): CheckinTrainingSplit | null {
  const params = normalizePhaseParams(phase.mode, phase.params);
  const cfg = trainingConfigForDate(profile, dueDate);
  if (!cyclingInEffect(params, dueDate) || !hasBalancedTrainingDays(cfg.weekdays)) return null;
  const weekDates = Array.from({ length: 7 }, (_, i) => addDaysKey(dueDate, i));
  const refeedsFor = (e: number): RefeedMap => {
    const map: RefeedMap = {};
    for (const d of weekDates) {
      if (!isRefeedDay(phase, d)) continue;
      const r = computePhaseTargets(phase.mode, params, {
        e,
        trendKg,
        bodyFatPct: params.bodyFatPct ?? bodyFatPct,
        refeed: true,
        kcalPerKg: profile.kcalPerKg,
      });
      map[d] = { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat };
    }
    return map;
  };
  const baseFor = (e: number): DayMacros => {
    const r = computePhaseTargets(phase.mode, params, {
      e,
      trendKg,
      bodyFatPct: params.bodyFatPct ?? bodyFatPct,
      refeed: false,
      kcalPerKg: profile.kcalPerKg,
      overrides: {},
    });
    return { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat };
  };
  const settings = {
    trainingWeekdays: cfg.weekdays,
    trainingShiftPct: cfg.pct,
    trainingShiftKcal: cfg.kcal,
    cycling: true,
    overrides: params.overrides,
  };
  const oldWeek = weekTargets(dueDate, baseFor(oldBurn), settings, swaps, refeedsFor(oldBurn));
  const newWeek = weekTargets(dueDate, baseFor(newBurn), settings, swaps, refeedsFor(newBurn));
  if (oldWeek.nTrain <= 0 || oldWeek.nRest <= 0) return null;
  return {
    trainingMask: cfg.weekdays,
    nTrain: newWeek.nTrain,
    nRest: newWeek.nRest,
    avgOld: oldWeek.base.kcal,
    avgNew: newWeek.base.kcal,
    trainOld: macrosToProposed(oldWeek.training),
    trainNew: macrosToProposed(newWeek.training),
    restOld: macrosToProposed(oldWeek.rest),
    restNew: macrosToProposed(newWeek.rest),
  };
}

function phaseNewsText(
  timeline: PlanTimeline | null,
  dueDate: string,
  newE: number,
  profile: Profile,
  trendKg: number,
  bodyFatPct: number | null,
): string | null {
  if (!timeline) return null;
  const lastWeekFrom = addDaysKey(dueDate, -7);
  const lastWeekTo = addDaysKey(dueDate, -1);
  if (timeline.goalReached && timeline.goalReached.date >= lastWeekFrom && timeline.goalReached.date <= lastWeekTo) {
    return `Trend reached ${timeline.goalReached.weightKg.toFixed(1)} kg, your goal weight.`;
  }
  const current = timeline.current;
  if (current && timeline.next && !timeline.next.implicitMaintain) {
    let nextStart: string | null = null;
    if (current.estimatedEndDate && (current.phase.endWeeks !== null || current.phase.endDate)) {
      nextStart = addDaysKey(current.estimatedEndDate, 1);
    }
    if (nextStart && nextStart >= dueDate && nextStart <= addDaysKey(dueDate, 6)) {
      const nextPhase = timeline.next.phase;
      if (nextPhase) {
        const params = normalizePhaseParams(nextPhase.mode, nextPhase.params);
        const base = computePhaseTargets(nextPhase.mode, params, {
          e: newE,
          trendKg,
          bodyFatPct: params.bodyFatPct ?? bodyFatPct,
          refeed: false,
          kcalPerKg: profile.kcalPerKg,
        });
        const weekday = new Date(`${nextStart}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long' });
        return `${phaseWord(nextPhase.mode)} starts ${weekday} at ${formatNumberGroup(Math.round(base.kcal))} kcal.`;
      }
    }
  }
  return null;
}

export async function loadCoachSnapshot(today: string = todayKey()): Promise<CoachSnapshot> {
  const [tables, logs, weights, measurements, labels] = await Promise.all([
    loadCoachTables(),
    listLogs(),
    listWeights(),
    listMeasurements(),
    getSetting('trainingDayLabels'),
  ]);
  const { profile, plans, checkins, dayFlags, v1Targets } = tables;
  const steps = tables.steps;
  const dayTypeSwaps: DaySwap[] = tables.dayTypes;
  const dayTypesRecord = Object.fromEntries(dayTypeSwaps.map(({ date, type }) => [date, type]));
  const activePlan = plans.find((p) => p.active) ?? null;
  const trendSeries = buildTrendSeries(weights, today);
  const todayTrend = trendOnDate(trendSeries, today);
  const latestRawWeight = [...weights]
    .filter((w) => Number.isFinite(w.kg) && w.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const trendKg = todayTrend ?? (latestRawWeight.length ? latestRawWeight[latestRawWeight.length - 1].kg : 0);
  const timeline = activePlan ? resolvePlanTimeline(activePlan, trendSeries, today) : null;
  const currentPhase = timeline?.current ?? null;
  const sortedMeasurements = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
  let latestMeasurementBodyFat: number | null = null;
  for (const m of sortedMeasurements) {
    if (typeof m.values.bodyFat === 'number' && m.values.bodyFat > 0) latestMeasurementBodyFat = m.values.bodyFat;
  }
  const profileBodyFat =
    typeof profile.bodyFatPct === 'number' && profile.bodyFatPct > 0 ? profile.bodyFatPct : null;
  const bodyFatPct = profileBodyFat ?? latestMeasurementBodyFat;
  const firstPhaseStart = timeline?.phases.find((p) => !p.implicit && p.startDate)?.startDate ?? null;
  const formulaForShifts = startingEstimate(profile, trendKg, bodyFatPct, today, null).estimate;
  const shifts =
    timeline && trendKg > 0
      ? computeWaterShiftDates(timeline, profile, trendKg, bodyFatPct, formulaForShifts)
      : new Set<string>();
  const burn = estimateBurn({
    profile,
    today,
    logs,
    weights,
    trendSeries,
    dayFlags,
    waterShiftDates: shifts,
    steps,
    bodyFatPct,
  });
  const split = burnSplit(burn.blended, trendKg, burn.averageSteps, profile.kcalPerStepKg, burn.hasStepData);
  const orderedCheckins = [...checkins].sort((a, b) => a.date.localeCompare(b.date));
  const appliedCheckins = orderedCheckins
    .filter((c) => {
      if (!c.decision || !appliedFromOf(c)) return false;
      const e = eUsedOf(c);
      // Legacy starts before the first weigh-in stored 0; ignore them so the
      // first real weigh-in drives the plan instead of pinning zero forever.
      return c.decision !== 'start' || (e !== null && e > 0);
    })
    .sort((a, b) => appliedFromOf(a)!.localeCompare(appliedFromOf(b)!));
  const lastAppliedCheckin = appliedCheckins.length ? appliedCheckins[appliedCheckins.length - 1] : null;
  const lastAppliedE = lastAppliedCheckin ? eUsedOf(lastAppliedCheckin) : null;
  // targetE is the last accepted check-in estimate that targets resolve from;
  // live burn is today's actual estimate and updates as logs and weigh-ins arrive.
  const currentEUnrounded = lastAppliedE !== null ? lastAppliedE : burn.blended;
  const currentE = currentEUnrounded;
  const burnDisplay = roundE(burn.blended);

  const appliedEForDate = (date: string): number => {
    let value = burn.blended;
    for (const c of appliedCheckins) {
      const from = appliedFromOf(c);
      const eUsed = eUsedOf(c);
      if (from && from <= date && eUsed !== null) value = eUsed;
    }
    return value;
  };

  const stepMap = stepsMap(steps);
  const targetCache = new Map<string, ResolvedTargets>();
  const targetsForDate = (date: string, preview?: DaySwap): ResolvedTargets => {
    const cached = targetCache.get(date);
    if (!preview && cached) return cached;
    const phaseItem = timeline ? timelinePhaseForDate(timeline, date) : null;
    const phase = phaseItem?.phase ?? null;
    const trendForDate = trendOnDate(trendSeries, date) ?? trendKg;
    const resolved = resolveTargetsForDate({
      phase,
      date,
      profile,
      v1Targets,
      e: appliedEForDate(date),
      trendKg: trendForDate,
      bodyFatPct: phase?.params?.bodyFatPct ?? bodyFatPct,
      steps: {
        hasStepData: burn.hasStepData,
        averageSteps: burn.averageSteps,
        todaySteps: stepMap.get(date)?.count ?? null,
        yesterdaySteps: stepMap.get(addDaysKey(date, -1))?.count ?? null,
      },
      swaps: preview ? [...dayTypeSwaps.filter((day) => day.date !== preview.date), preview] : dayTypeSwaps,
    });
    if (!preview) targetCache.set(date, resolved);
    return resolved;
  };
  const todayTargets = targetsForDate(today);
  let trainingBase: DayMacros;
  if (currentPhase && appliedEForDate(today) > 0 && trendKg > 0) {
    const baseParams = normalizePhaseParams(currentPhase.phase.mode, currentPhase.phase.params);
    const raw = computePhaseTargets(currentPhase.phase.mode, baseParams, {
      e: appliedEForDate(today),
      trendKg,
      bodyFatPct: baseParams.bodyFatPct ?? bodyFatPct,
      refeed: false,
      kcalPerKg: profile.kcalPerKg,
      overrides: {},
    });
    trainingBase = { kcal: raw.kcal, protein: raw.protein, carbs: raw.carbs, fat: raw.fat };
  } else {
    trainingBase = {
      kcal: v1Targets.kcal,
      protein: v1Targets.protein,
      carbs: v1Targets.carbs,
      fat: v1Targets.fat,
    };
  }

  // Check-in due state and proposal
  const dueCheckinDateRaw = latestCheckinDate(today, profile.checkinWeekday);
  const planStarted = firstPhaseStart !== null && dueCheckinDateRaw > firstPhaseStart;
  const actedForDue = orderedCheckins.some((c) => c.date === dueCheckinDateRaw && c.decision);
  const checkinDue = !!(activePlan && currentPhase && planStarted && !actedForDue);
  const dueCheckinDate = checkinDue ? dueCheckinDateRaw : null;

  let checkinProposal: CheckinProposal | null = null;
  let checkinBurnSummary: CoachSnapshot['checkinBurn'] = null;
  if (checkinDue && dueCheckinDate) {
    const priorAppliedForCheckin = appliedCheckins
      .filter((c) => (appliedFromOf(c) ?? '') < dueCheckinDate)
      .sort((a, b) => appliedFromOf(a)!.localeCompare(appliedFromOf(b)!));
    const priorE = priorAppliedForCheckin.length
      ? eUsedOf(priorAppliedForCheckin[priorAppliedForCheckin.length - 1])
      : null;
    const checkinBurn = estimateCheckinBurn({
      profile,
      dueDate: dueCheckinDate,
      logs,
      weights,
      trendSeries,
      dayFlags,
      waterShiftDatesFor: (asOfDate) => {
        if (!timeline || trendKg <= 0) return [];
        const seriesAsOf = trendSeries.filter((p) => p.date <= asOfDate);
        if (seriesAsOf.length === 0) return [];
        const trendAsOf = seriesAsOf[seriesAsOf.length - 1].trend;
        const formulaAsOf = startingEstimate(profile, trendAsOf, bodyFatPct, asOfDate, null).estimate;
        const t = activePlan ? resolvePlanTimeline(activePlan, seriesAsOf, asOfDate) : null;
        return t ? computeWaterShiftDates(t, profile, trendAsOf, bodyFatPct, formulaAsOf) : [];
      },
      steps,
      bodyFatPct,
      previousE: priorE,
    });
    const oldBurn = priorE ?? burn.blended;
    const newE = Math.round(checkinBurn.newE / 10) * 10;
    const newB = roundE(checkinBurn.newE);
    void newE;
    const proposedPhaseItem = timeline ? timelinePhaseForDate(timeline, dueCheckinDate) ?? currentPhase : currentPhase;
    const proposedPhase = proposedPhaseItem?.phase ?? null;
    const trendAtDue = trendOnDate(trendSeries, addDaysKey(dueCheckinDate, -1)) ?? trendKg;
    const oldNumbers = proposedPhase
      ? computeProposalTargets(
          proposedPhase,
          dueCheckinDate,
          profile,
          oldBurn,
          trendAtDue,
          proposedPhase.params?.bodyFatPct ?? bodyFatPct,
        )
      : null;
    const newNumbers = proposedPhase
      ? computeProposalTargets(
          proposedPhase,
          dueCheckinDate,
          profile,
          newB,
          trendAtDue,
          proposedPhase.params?.bodyFatPct ?? bodyFatPct,
        )
      : null;
    const lastWeek = lastWeekSummary(logs, weights, trendSeries, dueCheckinDate, dayFlags);
    const phaseForAim = timeline ? timelinePhaseForDate(timeline, addDaysKey(dueCheckinDate, -1))?.phase ?? currentPhase?.phase ?? null : null;
    const aimSigned = phaseForAim ? signedAimRate(phaseForAim, trendAtDue, bodyFatPct) : null;
    const noWeighIns = lastWeek.weighIns === 0;
    const headline = lastWeekHeadline(lastWeek.trendChangeKg, aimSigned, !noWeighIns);
    const stepAvgs = weekStepAverages(steps, dueCheckinDate);
    const oldTargets = oldNumbers ? targetNumbersFromProposal(oldNumbers) : null;
    const rawNewTargets: ProposedTargets = newNumbers
      ? targetNumbersFromProposal(newNumbers)
      : targetNumbersFromResolved(todayTargets);
    const newTargets: ProposedTargets = noWeighIns && oldTargets ? oldTargets : rawNewTargets;
    const burnNewOut = noWeighIns ? roundE(oldBurn) : newB;
    const split =
      proposedPhase && !noWeighIns
        ? buildTrainingSplit(
            proposedPhase,
            dueCheckinDate,
            profile,
            oldBurn,
            newB,
            trendAtDue,
            proposedPhase.params?.bodyFatPct ?? bodyFatPct,
            dayTypeSwaps,
          )
        : proposedPhase
          ? buildTrainingSplit(
              proposedPhase,
              dueCheckinDate,
              profile,
              oldBurn,
              oldBurn,
              trendAtDue,
              proposedPhase.params?.bodyFatPct ?? bodyFatPct,
              dayTypeSwaps,
            )
          : null;
    const confidence = checkinBurn.confidence;
    const news = phaseNewsText(timeline, dueCheckinDate, burnNewOut, profile, trendAtDue, bodyFatPct);
    const reason = burnChangeText(
      roundE(oldBurn),
      newB,
      stepAvgs.lastWeekAvgSteps,
      stepAvgs.previousWeekAvgSteps,
    );
    const notes = noWeighIns
      ? 'Targets stay where they are until next week.'
      : checkinBurn.burn.hasStepData && stepAvgs.lastWeekAvgSteps !== null && stepAvgs.previousWeekAvgSteps !== null &&
          Math.abs(stepAvgs.lastWeekAvgSteps - stepAvgs.previousWeekAvgSteps) < 200
        ? `${reason} Steps averaged ${formatNumberGroup(Math.round(stepAvgs.lastWeekAvgSteps))} a day.`
        : reason;
    checkinProposal = {
      fromDate: lastWeek.fromDate,
      toDate: lastWeek.toDate,
      trendChangeKg: lastWeek.trendChangeKg,
      onPlan: headline.onPlan,
      aimRateKg: aimSigned,
      daysLogged: lastWeek.daysLogged,
      weighIns: lastWeek.weighIns,
      avgEatenKcal: lastWeek.avgEatenKcal,
      burnOld: roundE(oldBurn),
      burnNew: burnNewOut,
      burnChange: Math.round(burnNewOut - roundE(oldBurn)),
      burnReason: notes,
      confidence,
      countedDays: checkinBurn.countedDays,
      weighIns28: checkinBurn.weighIns,
      oldTargets,
      newTargets,
      nextPhaseNews: news,
      aimText: headline.aimLine,
      burnText: notes,
      nextStepText:
        checkinBurn.burn.hasStepData && proposedPhase
          ? `Days you pass ${formatNumberGroup(
              normalizePhaseParams(proposedPhase.mode, proposedPhase.params).plannedSteps ?? profile.stepGoal,
            )} steps get extra carbs on top.`
          : null,
      oldKcalText: oldTargets ? `was ${formatNumberGroup(oldTargets.kcal)}` : null,
      stepsLastWeekAvg: stepAvgs.lastWeekAvgSteps,
      stepsPrevWeekAvg: stepAvgs.previousWeekAvgSteps,
      noWeighIns,
      trainKcal: split ? split.trainNew.kcal : null,
      restKcal: split ? split.restNew.kcal : null,
      nTrain: split ? split.nTrain : null,
      split,
    };
    checkinBurnSummary = {
      newE: newB,
      oldE: roundE(oldBurn),
      rawBlended: checkinBurn.rawBlended,
      formula: checkinBurn.formula,
      observed: checkinBurn.burn.observed,
      confidence: checkinBurn.confidence,
      countedDays: checkinBurn.countedDays,
      weighIns: checkinBurn.weighIns,
      windowDays: checkinBurn.burn.windowDays,
      averageIntake: checkinBurn.burn.averageIntake,
      effectiveTrendChange: checkinBurn.burn.effectiveTrendChange,
      trendStart: checkinBurn.burn.trendStart,
      trendEnd: checkinBurn.burn.trendEnd,
      averageSteps: checkinBurn.burn.averageSteps,
      hasStepData: checkinBurn.burn.hasStepData,
      formulaMethod: checkinBurn.formulaMethod,
    };
  }

  // Headline of last-week summary is folded into UI from proposal; no stored headline needed.

  const rate = trendRate(trendSeries, today);
  const weekStart = weekStartForDate(today, profile.checkinWeekday);
  const week = adherenceWeek(logs, weekStart, today, (d) => targetsForDate(d).targets, dayFlags);
  const chart = stepsChartData(steps, today, profile.stepGoal, 14);
  const bodies = bodyRows(sortedMeasurements);
  const history = timeline ? phaseHistoryRows(timeline, trendSeries, logs, dayFlags) : [];

  // Goal snapshot. Explicit Maintain phases use the plan summary card instead.
  let goal: GoalSnapshot | null = null;
  const showGoalProgress = !!currentPhase && !(currentPhase.phase.mode === 'maintain' && !currentPhase.implicit);
  // A completed phase only carries its target into automatic maintenance.
  const reachedGoal =
    currentPhase?.implicit || timeline?.goalReached?.phase === currentPhase?.phase
      ? timeline?.goalReached
      : null;
  const targetWeightForGoal = showGoalProgress
    ? currentPhase?.phase.endWeightKg ??
      currentPhase?.phase.params.goalWeightKg ??
      (currentPhase?.implicit ? reachedGoal?.weightKg ?? null : null)
    : null;
  if (
    activePlan &&
    timeline &&
    currentPhase &&
    showGoalProgress &&
    targetWeightForGoal !== null &&
    todayTrend !== null
  ) {
    const startTrendAtStart = firstPhaseStart
      ? trendOnDate(trendSeries, firstPhaseStart) ??
        trendOnDate(trendSeries, addDaysKey(firstPhaseStart, -1)) ??
        trendSeries[0]?.trend ??
        null
      : null;
    const startWeight = startTrendAtStart ?? todayTrend;
    const isGain = currentPhase.phase.mode === 'gain';
    const progressKg = isGain ? todayTrend - startWeight : startWeight - todayTrend;
    const totalSpan = isGain ? targetWeightForGoal - startWeight : startWeight - targetWeightForGoal;
    const reached =
      currentPhase.implicit ||
      (isGain ? todayTrend >= targetWeightForGoal : todayTrend <= targetWeightForGoal) ||
      (reachedGoal != null && reachedGoal.date <= today);
    const fraction = reached
      ? 1
      : Math.abs(totalSpan) > 0.05
        ? Math.max(0, Math.min(1, progressKg / totalSpan))
        : progressKg > 0
          ? 1
          : 0;
    const aimSignedRate = signedAimRate(currentPhase.phase, todayTrend, bodyFatPct);
    const rate28 = rate.kgPerWeek28;
    let goalDate: string | null = null;
    if (!reached && rate28 !== null) {
      const diff = targetWeightForGoal - todayTrend;
      if (Math.sign(diff) === Math.sign(rate28) && Math.abs(diff) >= 0.05) {
        goalDate = goalDateForWeight(todayTrend, targetWeightForGoal, Math.abs(rate28), today);
      }
    }
    goal = {
      kind: currentPhase.implicit ? 'maintain_after_goal' : 'goal',
      actionWord: currentPhase.implicit ? 'Maintain' : phaseWord(currentPhase.phase.mode),
      targetWeightKg: targetWeightForGoal,
      currentWeightKg: todayTrend,
      startWeightKg: startTrendAtStart,
      progressKg,
      toGoKg: isGain ? Math.max(0, targetWeightForGoal - todayTrend) : Math.max(0, todayTrend - targetWeightForGoal),
      fraction,
      reached,
      reachedDate: reachedGoal?.date ?? null,
      rateText: rateSentence(rate, currentPhase.phase, todayTrend, bodyFatPct),
      goalDate,
      aimRateKg: aimSignedRate,
      rate28Kg: rate28,
    };
  }

  // Last 8 weekly burn bars
  const currentWeekStart = startOfWeekKey(today);
  const weekStarts: string[] = [];
  for (let i = 7; i >= 0; i--) weekStarts.push(addDaysKey(currentWeekStart, -7 * i));
  const checkinByWeek = new Map<string, CheckinRecord>();
  for (const c of orderedCheckins) {
    if (!c.decision) continue;
    const ws = startOfWeekKey(c.date);
    const existing = checkinByWeek.get(ws);
    if (!existing || existing.date < c.date) checkinByWeek.set(ws, c);
  }
  const burnWeekly: WeeklyBurnBar[] = weekStarts.map((ws) => {
    const row = checkinByWeek.get(ws);
    const isCurrent = ws === currentWeekStart;
    let value: number | null = null;
    if (row) {
      const e = eUsedOf(row);
      const proposed = row.proposed;
      value = e !== null ? roundE(e) : proposed ? roundE(proposed.burnNew) : null;
    } else if (isCurrent) {
      value = burnDisplay;
    }
    return { weekStart: ws, label: formatWeekLabel(ws), value, current: isCurrent };
  });

  let phaseStartDate: string | null = null;
  if (currentPhase?.startDate) phaseStartDate = currentPhase.startDate;

  const aimSignedForRule = currentPhase ? signedAimRate(currentPhase.phase, trendKg, bodyFatPct) : null;
  const burnRuleSentence =
    currentPhase && todayTargets.mode
      ? targetRuleSentence(
          currentPhase.phase.mode,
          roundE(currentE),
          todayTargets.targets.kcal,
          aimSignedForRule !== null ? Math.abs(aimSignedForRule) : 0,
        )
      : '';

  return {
    today,
    profile,
    activePlan,
    timeline,
    currentPhase,
    logs,
    weights,
    measurements: sortedMeasurements,
    v1Targets,
    bodyFatPct,
    trendSeries,
    trendRate: rate,
    waterShiftDates: shifts,
    dayFlags,
    steps,
    stepMap,
    burn,
    burnValues: split,
    currentE,
    currentEUnrounded,
    burnDisplay,
    burnWeekly,
    checkins: orderedCheckins,
    dueCheckinDate,
    checkinDue,
    checkinProposal,
    checkinBurn: checkinBurnSummary,
    todayTargets,
    targetsForDate,
    dayTypes: dayTypesRecord,
    dayLabels: readDayLabels(labels),
    trainingBase,
    todayIncomplete: dayFlags.some((f) => f.date === today && f.incomplete),
    todaySteps: stepMap.get(today)?.count ?? null,
    stepGoal: profile.stepGoal,
    hasStepData: burn.hasStepData,
    averageSteps: burn.averageSteps,
    stepsChart: chart,
    thisWeek: week,
    bodyRows: bodies,
    phaseHistory: history,
    goal,
    lastAppliedCheckin,
    phaseStartDate,
    firstPhaseStart,
    burnRuleSentence,
    burnAimRateSigned: aimSignedForRule,
  };
}

/** Sync resolved targets for existing callers such as the log sheet. */
export function resolveTargetsForDateSync(date: string): Targets {
  try {
    const db = getDbSync();
    const v1 = db.getFirstSync<{ kcal: number; protein: number; carbs: number; fat: number; micros_json: string }>(
      'SELECT kcal, protein, carbs, fat, micros_json FROM targets WHERE id = 1',
    );
    const v1Targets: Targets = v1
      ? {
          kcal: Number(v1.kcal) || 0,
          protein: Number(v1.protein) || 0,
          carbs: Number(v1.carbs) || 0,
          fat: Number(v1.fat) || 0,
          micros: safeJson(v1.micros_json, {}),
        }
      : { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} };
    const planRow = db.getFirstSync<PlanRow>('SELECT * FROM plans WHERE active = 1 ORDER BY id DESC LIMIT 1');
    if (!planRow) return v1Targets;
    const phaseRows = db.getAllSync<PhaseRow>(
      'SELECT * FROM phases WHERE plan_id = ? ORDER BY position ASC, id ASC',
      planRow.id,
    );
    const phases = phaseRows.map(rowToPhase);
    if (phases.length === 0) return v1Targets;
    const plan: Plan = {
      id: planRow.id,
      name: planRow.name,
      active: true,
      createdAt: planRow.created_at,
      phases,
    };
    const today = todayKey();
    const weights = db
      .getAllSync<{ date: string; kg: number }>('SELECT date, kg FROM weights ORDER BY date ASC')
      .map((w) => ({ date: w.date, kg: Number(w.kg) }));
    const series = buildTrendSeries(weights, today);
    const timeline = resolvePlanTimeline(plan, series, today);
    const item = timelinePhaseForDate(timeline, date);
    if (!item) return v1Targets;
    const profile = getProfileSync();
    const checkinRows = db.getAllSync<CheckinRow>(
      'SELECT * FROM checkins WHERE decision IS NOT NULL ORDER BY date ASC',
    );
    let eUsed: number | null = null;
    for (const row of checkinRows) {
      const rec = rowToCheckin(row);
      const from = appliedFromOf(rec);
      const e = eUsedOf(rec);
      if (from && from <= date && e !== null) eUsed = e;
    }
    const latestWeight = [...weights].reverse().find((w) => w.date <= today)?.kg ?? 0;
    const trendKg = trendOnDate(series, date) ?? trendOnDate(series, today) ?? latestWeight;
    let bodyFatPct =
      typeof profile.bodyFatPct === 'number' && profile.bodyFatPct > 0 ? profile.bodyFatPct : null;
    if (bodyFatPct === null) {
      const m = db.getFirstSync<{ body_fat: number | null }>(
        'SELECT body_fat FROM measurements WHERE body_fat IS NOT NULL ORDER BY date DESC LIMIT 1',
      );
      if (m && typeof m.body_fat === 'number' && m.body_fat > 0) bodyFatPct = m.body_fat;
    }
    if (eUsed === null) {
      eUsed = startingEstimate(profile, trendKg, bodyFatPct, today, null).estimate;
    }
    const source = stepSource(getSettingSync(STEP_SOURCE_KEY));
    const steps = selectedSteps(
      db.getAllSync<StepEntry>('SELECT date, count, source FROM steps ORDER BY date ASC'),
      source,
      source === 'samsung' ? getSettingSync(SAMSUNG_CACHE_KEY) : null,
    );
    const windowDates: string[] = [];
    for (let i = 27; i >= 0; i--) windowDates.push(addDaysKey(today, -i));
    const avg = averageStepsForDates(steps, windowDates);
    const hasSteps = avg.hasData && avg.daysWithData >= Math.min(MIN_STEP_DAYS, windowDates.length);
    const map = stepsMap(steps);
    const syncDayTypes = db
      .getAllSync<{ date: string; type: string }>('SELECT date, type FROM day_types ORDER BY date ASC')
      .filter((r) => r.type === 'training' || r.type === 'rest')
      .map((r) => ({ date: r.date, type: r.type as 'training' | 'rest' }));
    const resolved = resolveTargetsForDate({
      phase: item.phase,
      date,
      profile,
      v1Targets,
      e: eUsed,
      trendKg,
      bodyFatPct,
      steps: {
        hasStepData: hasSteps,
        averageSteps: hasSteps ? avg.average : null,
        todaySteps: map.get(date)?.count ?? null,
        yesterdaySteps: map.get(addDaysKey(date, -1))?.count ?? null,
      },
      swaps: syncDayTypes,
    });
    return resolved.targets;
  } catch {
    return { kcal: 2000, protein: 50, carbs: 275, fat: 78, micros: {} };
  }
}


