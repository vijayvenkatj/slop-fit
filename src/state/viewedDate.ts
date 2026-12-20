import type { Targets } from '@/lib/logs';

let viewed = '';
let day: { targets: Targets; kcal: number } | null = null;

export function setViewedDate(date: string, targets: Targets | null, kcal: number): void {
  viewed = date;
  day = targets ? { targets, kcal } : null;
}

export function getViewedDate(fallback: string): string {
  return viewed || fallback;
}

export function getViewedDay(date: string) {
  return date === viewed ? day : null;
}

export function clearViewedDay(): void {
  day = null;
}
