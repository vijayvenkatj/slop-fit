import type { StepEntry } from './coach/types';

// Keep the original key so existing on/off preferences survive upgrades and restores.
export const STEP_SOURCE_KEY = 'healthConnectSteps';
export const SAMSUNG_CACHE_KEY = 'samsungDailySteps';

export type StepSource = 'on' | 'samsung' | 'off';

export interface StepSourceOption {
  value: StepSource;
  label: string;
  sub: string;
}

export const STEP_SOURCES: readonly StepSourceOption[] = [
  { value: 'on', label: 'Health Connect', sub: 'Automatic · uses your activity priorities' },
  { value: 'samsung', label: 'Samsung Health only', sub: 'Only steps Samsung shares with Health Connect' },
  { value: 'off', label: 'Manual entry', sub: 'Only steps you enter in SlopFit' },
];

export function stepSourceLabel(source: StepSource): string {
  return STEP_SOURCES.find((item) => item.value === source)?.label ?? 'Health Connect';
}

export type DailyCount = { date: string; count: number };

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function stepSource(value: string | null): StepSource {
  return value === 'off' || value === 'samsung' ? value : 'on';
}

/** Validates the native/cached daily totals, deduplicating by date in ascending order. */
export function parseDailyCounts(raw: string): DailyCount[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid step totals');
  }
  if (!Array.isArray(parsed)) throw new Error('Invalid step totals');
  const byDate = new Map<string, DailyCount>();
  for (const row of parsed) {
    if (!row || typeof row !== 'object') throw new Error('Invalid step totals');
    const { date, count } = row as { date?: unknown; count?: unknown };
    if (
      typeof date !== 'string' ||
      !DATE_KEY.test(date) ||
      typeof count !== 'number' ||
      !Number.isSafeInteger(count) ||
      count < 0
    ) {
      throw new Error('Invalid step totals');
    }
    byDate.set(date, { date, count });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Steps visible for the chosen source. Manual corrections always win.
 * `on` uses the automatic window; `samsung` overlays Samsung-only totals on manual
 * corrections; `off` shows manual entries only. The automatic rows stay untouched
 * in the database, so switching back never loses history.
 */
export function selectedSteps(rows: StepEntry[], source: StepSource, samsungJson: string | null): StepEntry[] {
  if (source === 'on') return rows;
  const manual = rows.filter((row) => row.source === 'manual');
  if (source === 'off' || !samsungJson) return manual;
  let cached: DailyCount[];
  try {
    cached = parseDailyCounts(samsungJson);
  } catch {
    return manual;
  }
  const byDate = new Map<string, StepEntry>();
  for (const row of cached) {
    byDate.set(row.date, { date: row.date, count: row.count, source: 'health_connect' });
  }
  for (const row of manual) byDate.set(row.date, row);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
