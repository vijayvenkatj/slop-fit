import { addDaysKey, dateKey, daysBetween, formatWeekLabel, startOfWeekKey, type Meal } from './dates';
import { addNutrients, emptyNutrients, nutrientUnit, type Nutrients } from './nutrition';
import type { LogEntry, Targets } from './logs';

export function logsForDate(logs: LogEntry[], date: string): LogEntry[] {
  return logs.filter((l) => l.date === date);
}

export function logsForDateMeal(logs: LogEntry[], date: string, meal: Meal): LogEntry[] {
  return logs.filter((l) => l.date === date && l.meal === meal);
}

export function sumLogs(logs: LogEntry[]): Nutrients {
  return logs.reduce((acc, l) => addNutrients(acc, l.nutrients), emptyNutrients());
}

export function dailyNutrients(logs: LogEntry[], date: string): Nutrients {
  return sumLogs(logsForDate(logs, date));
}

export function loggedDates(logs: LogEntry[]): Set<string> {
  return new Set(logs.filter((l) => l.date).map((l) => l.date));
}

export function lastNDateKeys(today: string, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDaysKey(today, -i));
  return out;
}

export interface MacroAverages {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  sugar: number;
  daysLogged: number;
}

/** A2: average per logged day over the trailing window. */
export function macroAverages(logs: LogEntry[], today: string, days = 7): MacroAverages {
  const keys = new Set(lastNDateKeys(today, days));
  const byDate = new Map<string, LogEntry[]>();
  for (const l of logs) {
    if (!keys.has(l.date)) continue;
    const list = byDate.get(l.date) ?? [];
    list.push(l);
    byDate.set(l.date, list);
  }
  if (byDate.size === 0) return { kcal: 0, protein: 0, carbs: 0, fat: 0, sugar: 0, daysLogged: 0 };
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  let sugar = 0;
  for (const list of byDate.values()) {
    const n = sumLogs(list);
    kcal += n.kcal;
    protein += n.protein;
    carbs += n.carbs;
    fat += n.fat;
    sugar += n.sugar ?? 0;
  }
  const d = byDate.size;
  return {
    kcal: kcal / d,
    protein: protein / d,
    carbs: carbs / d,
    fat: fat / d,
    sugar: sugar / d,
    daysLogged: d,
  };
}

export interface MetricDelta {
  current: number;
  previous: number;
  delta: number;
}

export interface WeeklyDeltas {
  kcal: MetricDelta;
  protein: MetricDelta;
  carbs: MetricDelta;
  fat: MetricDelta;
  sugar: MetricDelta;
  daysLoggedCurrent: number;
  daysLoggedPrevious: number;
}

/** Current 7-day averages compared with the previous 7-day window. */
export function weeklyDeltas(logs: LogEntry[], today: string): WeeklyDeltas {
  const current = macroAverages(logs, today, 7);
  const previous = macroAverages(logs, addDaysKey(today, -7), 7);
  const make = (c: number, p: number): MetricDelta => ({
    current: c,
    previous: p,
    delta: previous.daysLogged > 0 ? c - p : 0,
  });
  return {
    kcal: make(current.kcal, previous.kcal),
    protein: make(current.protein, previous.protein),
    carbs: make(current.carbs, previous.carbs),
    fat: make(current.fat, previous.fat),
    sugar: make(current.sugar, previous.sugar),
    daysLoggedCurrent: current.daysLogged,
    daysLoggedPrevious: previous.daysLogged,
  };
}

export interface DailyKcalPoint {
  date: string;
  kcal: number;
  logged: boolean;
  avg7: number | null;
}

/** Daily calories with a trailing 7-day average over logged days. */
export function dailyKcalTrend(logs: LogEntry[], today: string, days: number): DailyKcalPoint[] {
  const keys = lastNDateKeys(today, days);
  const byDate = new Map<string, { sum: number; count: number }>();
  for (const l of logs) {
    const entry = byDate.get(l.date) ?? { sum: 0, count: 0 };
    entry.sum += l.nutrients.kcal ?? 0;
    entry.count += 1;
    byDate.set(l.date, entry);
  }
  return keys.map((key) => {
    const day = byDate.get(key);
    const windowDates = lastNDateKeys(key, 7);
    const loggedDays = windowDates
      .map((d) => byDate.get(d))
      .filter((x): x is { sum: number; count: number } => !!x && x.count > 0);
    const avg7 =
      loggedDays.length > 0
        ? loggedDays.reduce((sum, x) => sum + x.sum, 0) / loggedDays.length
        : null;
    return {
      date: key,
      kcal: day && day.count > 0 ? day.sum : 0,
      logged: !!day && day.count > 0,
      avg7,
    };
  });
}

export interface DaysOnTarget {
  onTarget: number;
  logged: number;
}

/** Days whose intake lands within ±tolerance of the kcal target. */
export function daysOnTarget(points: DailyKcalPoint[], target: number, tolerance = 0.1): DaysOnTarget {
  if (!target || target <= 0) return { onTarget: 0, logged: points.filter((p) => p.logged).length };
  const low = target * (1 - tolerance);
  const high = target * (1 + tolerance);
  let onTarget = 0;
  let logged = 0;
  for (const p of points) {
    if (!p.logged) continue;
    logged += 1;
    if (p.kcal >= low && p.kcal <= high) onTarget += 1;
  }
  return { onTarget, logged };
}

export interface MicroAverages {
  averages: Record<string, number>;
  daysLogged: number;
}

/** A3: 7-day micronutrient averages (per logged day in the window) for every nutrient seen. */
export function microAverages(logs: LogEntry[], today: string, days = 7): MicroAverages {
  const keys = new Set(lastNDateKeys(today, days));
  const byDate = new Map<string, LogEntry[]>();
  for (const l of logs) {
    if (!keys.has(l.date)) continue;
    const list = byDate.get(l.date) ?? [];
    list.push(l);
    byDate.set(l.date, list);
  }
  const totals: Record<string, number> = {};
  for (const list of byDate.values()) {
    const n = sumLogs(list);
    for (const [k, v] of Object.entries(n.micros ?? {})) {
      if (typeof v === 'number' && Number.isFinite(v)) totals[k] = (totals[k] ?? 0) + v;
    }
  }
  const d = byDate.size;
  const averages: Record<string, number> = {};
  for (const [k, v] of Object.entries(totals)) averages[k] = d > 0 ? v / d : 0;
  return { averages, daysLogged: d };
}

export interface MicroGapRow {
  key: string;
  average: number;
  target: number;
  fraction: number;
}

/** A3: nutrients with a target, lowest fraction of target first. */
export function microGaps(avgs: Record<string, number>, targets: Record<string, number> | null | undefined): MicroGapRow[] {
  const out: MicroGapRow[] = [];
  for (const [key, target] of Object.entries(targets ?? {})) {
    if (!(target > 0)) continue;
    const average = avgs[key] ?? 0;
    out.push({ key, average, target, fraction: average / target });
  }
  return out.sort((a, b) => a.fraction - b.fraction || a.key.localeCompare(b.key));
}

export function untargetedMicroKeys(avgs: Record<string, number>, targets: Record<string, number> | null | undefined): string[] {
  return Object.keys(avgs)
    .filter((k) => !(targets && targets[k] > 0))
    .sort((a, b) => a.localeCompare(b));
}

export interface StreakStats {
  last7: number;
  last30: number;
  thisWeek: number;
    daysLoggedLast30: boolean[];
}

/** A4: days with food logged in the last 7 and 30 days, plus this Monday-first week. */
export function streakStats(logs: LogEntry[], today: string): StreakStats {
  const dates = loggedDates(logs);
  const last7Keys = lastNDateKeys(today, 7);
  const last30Keys = lastNDateKeys(today, 30);
  const weekStart = startOfWeekKey(today);
  let thisWeek = 0;
  for (let i = 0; i < 7; i++) {
    const k = addDaysKey(weekStart, i);
    if (k > today) break;
    if (dates.has(k)) thisWeek++;
  }
  return {
    last7: last7Keys.filter((k) => dates.has(k)).length,
    last30: last30Keys.filter((k) => dates.has(k)).length,
    thisWeek,
    daysLoggedLast30: last30Keys.map((k) => dates.has(k)),
  };
}

export interface WeeklyCaloriesRow {
  label: string;
  weekStart: string;
  average: number;
  daysLogged: number;
}

/** A2: one bar per Monday-first week, average kcal per logged day. */
export function weeklyCalories(logs: LogEntry[], today: string, weeks = 6): WeeklyCaloriesRow[] {
  const currentWeekStart = startOfWeekKey(today);
  const rows: WeeklyCaloriesRow[] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const start = addDaysKey(currentWeekStart, -7 * w);
    const end = addDaysKey(start, 6);
    const inWeek = logs.filter((l) => l.date >= start && l.date <= end && l.date <= today);
    const byDate = new Map<string, number>();
    for (const l of inWeek) byDate.set(l.date, (byDate.get(l.date) ?? 0) + (l.nutrients.kcal ?? 0));
    const daysLogged = byDate.size;
    let sum = 0;
    for (const v of byDate.values()) sum += v;
    rows.push({
      label: formatWeekLabel(start),
      weekStart: start,
      average: daysLogged > 0 ? sum / daysLogged : 0,
      daysLogged,
    });
  }
  return rows;
}

/** D3 helper: nutrient rows with amount, optional target, fraction and low flag. */
export interface MicroRow {
  key: string;
  amount: number;
  target: number | null;
  fraction: number | null;
  low: boolean;
}

export function microRowsForDay(
  totals: Nutrients,
  targets: Record<string, number> | null | undefined,
): { targeted: MicroRow[]; untargeted: MicroRow[] } {
  const micros = totals.micros ?? {};
  const keys = new Set<string>([...Object.keys(micros), ...Object.keys(targets ?? {})]);
  const targeted: MicroRow[] = [];
  const untargeted: MicroRow[] = [];
  for (const key of keys) {
    const amount = micros[key] ?? 0;
    const target = targets?.[key];
    if (target && target > 0) {
      // Show nutrients actually eaten against their target; untouched RDA
      // defaults stay in Settings/Targets instead of filling the day with 0s.
      if (amount > 0) {
        const fraction = amount / target;
        targeted.push({ key, amount, target, fraction, low: fraction < 0.5 });
      }
    } else if (amount > 0) {
      untargeted.push({ key, amount, target: null, fraction: null, low: false });
    }
  }
  targeted.sort((a, b) => (a.fraction ?? 0) - (b.fraction ?? 0) || a.key.localeCompare(b.key));
  untargeted.sort((a, b) => a.key.localeCompare(b.key));
  return { targeted, untargeted };
}

export function formatMicroRowAmount(row: MicroRow): string {
  const unit = nutrientUnit(row.key);
  const fmt = (v: number) => {
    if (Math.abs(v) >= 100) return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if (Math.abs(v) >= 10) return String(Math.round(v * 10) / 10);
    return String(Math.round(v * 100) / 100);
  };
  if (row.target !== null) return `${fmt(row.amount)} / ${fmt(row.target)} ${unit}`;
  return `${fmt(row.amount)} ${unit}`;
}

export function weeksBetweenLabels(from: string, to: string): number {
  return Math.floor(daysBetween(from, to) / 7);
}

export function todayString(d: Date = new Date()): string {
  return dateKey(d);
}

export function targetProgress(eaten: number, target: number | null | undefined): {
  fraction: number;
  lit: number;
  remaining: number | null;
  over: number | null;
  pct: number;
} {
  const N = 29;
  if (!target || target <= 0) {
    return { fraction: 0, lit: 0, remaining: null, over: null, pct: 0 };
  }
  const fraction = Math.max(eaten, 0) / target;
  const lit = Math.round(N * Math.min(fraction, 1));
  const diff = target - eaten;
  return {
    fraction,
    lit,
    remaining: diff >= 0 ? diff : null,
    over: diff < 0 ? -diff : null,
    pct: Math.round(fraction * 100),
  };
}
