import { addDaysKey, dateKey, formatShortDate, pad2 } from './dates';
import type { BackupData } from './backup';

export const AUTO_BACKUP_PREFIX = 'fitness-health-auto-';
export const AUTO_BACKUP_KEEP = 12;
export const AUTO_BACKUP_DEBOUNCE_MS = 15_000;
export const AUTO_BACKUP_INTERVAL_MS = 5 * 60_000;

const AUTO_BACKUP_RE = /^fitness-health-auto-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3}\.json$/;

export function autoBackupFilename(date: Date = new Date()): string {
  return `${AUTO_BACKUP_PREFIX}${dateKey(date)}_${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(
    date.getSeconds(),
  )}-${String(date.getMilliseconds()).padStart(3, '0')}.json`;
}

export function isAutoBackupFilename(name: string): boolean {
  return AUTO_BACKUP_RE.test(name);
}

/** Returns auto-backup filenames older than the newest `keep`, sorted newest first. */
export function pickAutoBackupsToPrune(names: string[], keep: number = AUTO_BACKUP_KEEP): string[] {
  const auto = names.filter(isAutoBackupFilename).sort((a, b) => b.localeCompare(a));
  return auto.slice(Math.max(0, keep));
}

/** Friendly label for a Storage Access Framework folder URI. */
export function describeBackupFolder(uri: string): string {
  if (!uri) return 'On this phone only';
  let decoded = uri;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    // keep raw uri
  }
  const tree = /\/tree\/(.+)$/.exec(decoded);
  let path: string;
  if (tree) {
    path = tree[1];
    if (path.includes(':')) path = path.slice(path.indexOf(':') + 1);
  } else {
    // Non-tree content URIs (for example cloud document IDs) are opaque.
    if (uri.startsWith('content://')) return 'Selected folder';
    const segment = decoded.split('/').filter(Boolean).pop() ?? '';
    const leaf = segment.includes(':') ? segment.slice(segment.indexOf(':') + 1) : segment;
    return leaf ? leaf.slice(0, 32) : 'Selected folder';
  }
  path = path.replace(/^\/+|\/+$/g, '');
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return 'Selected folder';
  const text = parts.join(' / ');
  return text.length > 36 ? `…${text.slice(-35)}` : text;
}

/** 24-hour label with seconds so rapid snapshots stay distinguishable. */
export function formatBackupTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown time';
  const key = dateKey(date);
  const today = dateKey(now);
  const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  if (key === today) return `Today, ${time}`;
  if (key === addDaysKey(today, -1)) return `Yesterday, ${time}`;
  return `${formatShortDate(key)}, ${time}`;
}

export function isSameDay(iso: string, now: Date = new Date()): boolean {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  return dateKey(date) === dateKey(now);
}

export interface BackupCounts {
  foods: number;
  recipes: number;
  logs: number;
  weights: number;
  measurements: number;
}

export function backupCounts(data: BackupData): BackupCounts {
  return {
    foods: data.foods.length,
    recipes: data.recipes.length,
    logs: data.foodLog.length,
    weights: data.weights.length,
    measurements: data.measurements.length,
  };
}

/** Content fingerprint that ignores exportedAt so unchanged data is not re-written. */
export function backupDataSignature(data: BackupData): string {
  return JSON.stringify({ ...data, exportedAt: '' });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}
