import { requireNativeModule } from 'expo-modules-core';
import { addDaysKey, todayKey } from './dates';
import { getSetting, setSetting } from '@/db/repo';
import { listSteps, upsertHealthSteps } from '@/db/coach';
import { notifyDataChanged } from '@/state/dataEvents';

interface NativeHealthConnect {
  isAvailable(): boolean;
  hasStepsPermission(): Promise<boolean>;
  requestStepsPermission(): Promise<boolean>;
  readDailySteps(startDate: string, endDate: string): Promise<string>;
  seedTestSteps(entriesJson: string): Promise<boolean>;
}

let native: NativeHealthConnect | null = null;
try {
  native = requireNativeModule('HealthConnectPlus') as NativeHealthConnect;
} catch {
  native = null;
}

export const HEALTH_CONNECT_SETTING_KEY = 'healthConnectSteps';
export const HEALTH_CONNECT_LAST_READ_KEY = 'healthConnectLastRead';

function enabledSettingValue(raw: string | null): boolean {
  return raw !== 'off';
}

export async function isHealthConnectEnabled(): Promise<boolean> {
  return enabledSettingValue(await getSetting(HEALTH_CONNECT_SETTING_KEY, 'on'));
}

export async function setHealthConnectEnabled(enabled: boolean): Promise<void> {
  await setSetting(HEALTH_CONNECT_SETTING_KEY, enabled ? 'on' : 'off');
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
    return await native.requestStepsPermission();
  } catch {
    return false;
  }
}

export interface StepSyncResult {
  status: 'off' | 'unavailable' | 'permission' | 'ok';
  days: number;
  changed: boolean;
}

/** Reads the last 35 days of steps from Health Connect and merges them (manual wins). */
export async function syncHealthConnectSteps(): Promise<StepSyncResult> {
  if (!(await isHealthConnectEnabled())) return { status: 'off', days: 0, changed: false };
  if (!native || !healthConnectAvailable()) return { status: 'unavailable', days: 0, changed: false };
  if (!(await hasHealthConnectPermission())) return { status: 'permission', days: 0, changed: false };
  const today = todayKey();
  const start = addDaysKey(today, -34);
  const raw = await native.readDailySteps(start, today);
  let entries: { date: string; count: number }[] = [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) entries = parsed as { date: string; count: number }[];
  } catch {
    entries = [];
  }
  await setSetting(HEALTH_CONNECT_LAST_READ_KEY, new Date().toISOString());
  const existing = await listSteps();
  const byDate = new Map(existing.map((e) => [e.date, e]));
  const changedEntries = entries.filter((e) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return false;
    const cur = byDate.get(e.date);
    if (cur && cur.source === 'manual') return false;
    return !cur || cur.count !== Math.max(0, Math.round(e.count)) || cur.source !== 'health_connect';
  });
  if (changedEntries.length > 0) {
    await upsertHealthSteps(changedEntries);
    notifyDataChanged();
  }
  return { status: 'ok', days: entries.length, changed: changedEntries.length > 0 };
}

export async function getHealthConnectLastRead(): Promise<string | null> {
  return getSetting(HEALTH_CONNECT_LAST_READ_KEY, null);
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
