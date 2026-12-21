import { loadCoachSnapshot, type CoachSnapshot } from '@/db/coach';

/**
 * Shared snapshot cache for the Today and Progress tabs. Reuses the current
 * day's snapshot across tab switches; writes clear it and a new day misses.
 */
let cached: { today: string; promise: Promise<CoachSnapshot> } | null = null;

export function loadTabCoachSnapshot(today: string): Promise<CoachSnapshot> {
  if (cached?.today === today) return cached.promise;
  const entry = {
    today,
    promise: loadCoachSnapshot(today),
  };
  cached = entry;
  entry.promise.catch(() => {
    if (cached === entry) cached = null;
  });
  return entry.promise;
}

export function invalidateTabCoachSnapshot(): void {
  cached = null;
}
