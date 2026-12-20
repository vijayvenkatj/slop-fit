import type { Meal } from '@/lib/dates';
import type { LibraryKind } from '@/lib/foods';

export interface PendingLogItem {
  kind: LibraryKind;
  id: number;
  date: string;
  meal: Meal;
}

let pending: PendingLogItem | null = null;

/** Lets a newly created food hand straight back to Search with its log sheet open. */
export function setPendingLogItem(item: PendingLogItem): void {
  pending = item;
}

export function consumePendingLogItem(): PendingLogItem | null {
  const item = pending;
  pending = null;
  return item;
}
