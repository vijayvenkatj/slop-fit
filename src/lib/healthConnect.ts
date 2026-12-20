import { requireNativeModule } from 'expo-modules-core';
import { addDaysKey, todayKey } from './dates';
import {
  SAMSUNG_CACHE_KEY,
  STEP_SOURCE_KEY,
  parseDailyCounts,
  stepSource,
  type DailyCount,
  type StepSource,
} from './stepSource';
import { getSetting, setSetting } from '@/db/repo';
import { deleteSteps, listSteps, upsertHealthSteps } from '@/db/coach';
import { notifyDataChanged } from '@/state/dataEvents';

interface NativeHealthConnect {
  isAvailable(): boolean;
  hasStepsPermission(): Promise<boolean>;
  requestStepsPermission(): Promise<boolean>;
  readDailySteps(startDate: string, endDate: string, samsungOnly: boolean): Promise<string>;
  seedTestSteps(entriesJson: string): Promise<boolean>;
}

let native: NativeHealthConnect | null = null;
try {
  native = requireNativeModule('HealthConnectPlus') as NativeHealthConnect;
} catch {
  native = null;
}

const HEALTH_CONNECT_LAST_READ_KEY = 'healthConnectLastRead';
const SAMSUNG_LAST_READ_KEY = 'samsungLastRead';
export const HEALTH_CONNECT_PROMPTED_KEY = 'healthConnectPermissionAsked';

function lastReadKey(samsung: boolean): string {
  return samsung ? SAMSUNG_LAST_READ_KEY : HEALTH_CONNECT_LAST_READ_KEY;
}

export async function getStepSource(): Promise<StepSource> {
  return stepSource(await getSetting(STEP_SOURCE_KEY));
}

export function healthConnectAvailable(): boolean {
  try {
    return !!native && native.isAvailable();
  } catch {
    return false;
  }
}

export async function hasHealthConnectPermission(): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.hasStepsPermission();
  } catch {
    return false;
  }
}

export async function requestHealthConnectPermission(): Promise<boolean> {
  if (!native) return false;
  try {
    await setSetting(HEALTH_CONNECT_PROMPTED_KEY, '1');
    return await native.requestStepsPermission();
  } catch {
    return false;
  }
}

export interface StepSyncResult {
  status: 'ok' | 'off' | 'unavailable' | 'permission' | 'error' | 'stale';
  days: number;
  changed: boolean;
}

/**
 * Reads the last 35 days of deduplicated daily steps from Health Connect.
 * Health Connect applies source priorities; Samsung-only asks for that origin
 * alone and keeps its own cache, so the automatic history is never overwritten.
 */
export async function syncHealthConnectSteps(): Promise<StepSyncResult> {
  const source = await getStepSource();
  if (source === 'off') return { status: 'off', days: 0, changed: false };
  if (!native || !healthConnectAvailable()) return { status: 'unavailable', days: 0, changed: false };
  if (!(await hasHealthConnectPermission())) return { status: 'permission', days: 0, changed: false };

  const today = todayKey();
  const start = addDaysKey(today, -34);
  const samsung = source === 'samsung';
  let entries: DailyCount[];
  try {
    entries = parseDailyCounts(await native.readDailySteps(start, today, samsung));
  } catch {
    return { status: 'error', days: 0, changed: false };
  }
  if ((await getStepSource()) !== source) return { status: 'stale', days: 0, changed: false };
  await setSetting(lastReadKey(samsung), new Date().toISOString());
  const days = entries.filter((entry) => entry.count > 0).length;

  if (samsung) {
    const cache = JSON.stringify(entries);
    const changed = cache !== (await getSetting(SAMSUNG_CACHE_KEY));
    if (changed) {
      await setSetting(SAMSUNG_CACHE_KEY, cache);
      notifyDataChanged();
    }
    return { status: 'ok', days, changed };
  }

  const existing = await listSteps();
  const byDate = new Map(existing.map((entry) => [entry.date, entry]));
  const changedEntries = entries.filter((entry) => {
    const current = byDate.get(entry.date);
    if (current && current.source === 'manual') return false;
    return (
      !current ||
      current.count !== Math.max(0, Math.round(entry.count)) ||
      current.source !== 'health_connect'
    );
  });
  const entryDates = new Set(entries.map((entry) => entry.date));
  const staleDates = existing
    .filter(
      (entry) =>
        entry.source === 'health_connect' &&
        entry.date >= start &&
        entry.date <= today &&
        !entryDates.has(entry.date),
    )
    .map((entry) => entry.date);
  if (changedEntries.length > 0) await upsertHealthSteps(changedEntries);
  for (const date of staleDates) await deleteSteps(date);
  const changed = changedEntries.length > 0 || staleDates.length > 0;
  if (changed) notifyDataChanged();
  return { status: 'ok', days, changed };
}

/**
 * On a fresh install the source defaults to Health Connect, so nobody has seen
 * the system permission screen yet. Ask once on open; if the user declines,
 * the step source row stays the place to try again.
 */
export async function syncHealthConnectStepsWithPrompt(): Promise<StepSyncResult> {
  const result = await syncHealthConnectSteps();
  if (result.status !== 'permission') return result;
  if ((await getSetting(HEALTH_CONNECT_PROMPTED_KEY, '0')) === '1') return result;
  if (!(await requestHealthConnectPermission())) return result;
  return syncHealthConnectSteps();
}

export async function getHealthConnectLastRead(): Promise<string | null> {
  const source = await getStepSource();
  return source === 'off' ? null : getSetting(lastReadKey(source === 'samsung'));
}

export function formatLastRead(iso: string | null): string {
  if (!iso) return 'Not read yet';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return 'Not read yet';
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 1) return 'Last read just now';
  if (mins < 60) return `Last read ${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `Last read ${hours} h ago`;
  return 'Last read on an earlier day';
}

/** Debug build only: writes sample daily steps to Health Connect for emulator verification. */
export async function seedTestStepsToHealthConnect(): Promise<boolean> {
  if (!native) return false;
  const today = todayKey();
  const entries = Array.from({ length: 28 }, (_, i) => {
    const date = addDaysKey(today, i - 27);
    const count = i === 27 ? 12500 : 8500 + ((i * 7919) % 4800);
    return { date, count };
  });
  try {
    return await native.seedTestSteps(JSON.stringify(entries));
  } catch {
    return false;
  }
}
