import type { Meal } from './dates';
import type { Nutrients } from './nutrition';

export interface LogMealRef {
  count: number;
  meal: Meal;
  itemType: 'food' | 'recipe';
  itemId: number;
}

export interface LogEntry {
  id?: number;
  date: string;
  meal: Meal;
  itemType: 'food' | 'recipe';
  itemId: number | null;
  name: string;
  amount: number;
  unit: string;
  grams: number;
  nutrients: Nutrients;
  createdAt?: string;
}

export interface Targets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  micros: Record<string, number>;
}

/** SQLite and the optimistic updates both keep (date, id) order. */
export function logsForDate(logs: readonly LogEntry[], date: string): LogEntry[] {
  let first = 0;
  let end = logs.length;
  while (first < end) {
    const mid = Math.floor((first + end) / 2);
    if (logs[mid].date < date) first = mid + 1;
    else end = mid;
  }
  while (end < logs.length && logs[end].date === date) end++;
  return logs.slice(first, end);
}

function sortChronological(logs: LogEntry[]): LogEntry[] {
  return [...logs].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.id ?? Number.MAX_SAFE_INTEGER) - (b.id ?? Number.MAX_SAFE_INTEGER);
  });
}

/** Keeps an in-memory log list in the same order as `ORDER BY date, id`. */
export function addLogToList(logs: LogEntry[], entry: LogEntry): LogEntry[] {
  const without = entry.id === undefined ? logs : logs.filter((l) => l.id !== entry.id);
  return sortChronological([...without, entry]);
}

export function addLogsToList(logs: LogEntry[], entries: LogEntry[]): LogEntry[] {
  if (entries.length === 0) return logs;
  const ids = new Set(entries.map((e) => e.id).filter((id): id is number => id !== undefined));
  const without = logs.filter((l) => l.id === undefined || !ids.has(l.id));
  return sortChronological([...without, ...entries]);
}

export function replaceLogInList(logs: LogEntry[], before: LogEntry, after: LogEntry): LogEntry[] {
  const removed =
    before.id === undefined ? logs.filter((l) => l !== before) : logs.filter((l) => l.id !== before.id);
  return sortChronological([...removed.filter((l) => l.id === undefined || l.id !== after.id), after]);
}

export function removeLogsFromList(logs: LogEntry[], entries: LogEntry[]): LogEntry[] {
  const ids = new Set(entries.map((e) => e.id).filter((id): id is number => id !== undefined));
  if (ids.size === 0) return logs.filter((l) => !entries.includes(l));
  return logs.filter((l) => l.id === undefined || !ids.has(l.id));
}
