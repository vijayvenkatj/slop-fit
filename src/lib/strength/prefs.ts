import { MAX_MAIN_LIFTS } from './metrics';
import type { LiftPreferences } from './types';

export interface PinTogglePlan {
  prefs: LiftPreferences[];
  pinned: boolean;
  blocked: boolean;
}

function clonePrefs(prefs: readonly LiftPreferences[]): LiftPreferences[] {
  return prefs.map((pref) => ({
    exercise: pref.exercise,
    pinOrder: pref.pinOrder,
    muscle: pref.muscle,
  }));
}

function isPinnedPref(pref: LiftPreferences): boolean {
  return pref.pinOrder !== null && pref.pinOrder !== undefined;
}

export function isLiftPinned(
  prefs: readonly LiftPreferences[],
  exercise: string,
): boolean {
  const pref = prefs.find((row) => row.exercise === exercise);
  return pref !== undefined && isPinnedPref(pref);
}

/** X8/X9: pin toggle with max 6 main lifts; preserves muscle and order. */
export function planTogglePin(
  prefs: readonly LiftPreferences[],
  exercise: string,
): PinTogglePlan {
  const list = clonePrefs(prefs);
  const existing = list.find((pref) => pref.exercise === exercise);
  if (existing && isPinnedPref(existing)) {
    existing.pinOrder = null;
    return { prefs: list, pinned: false, blocked: false };
  }
  const pinnedNames = new Set(
    list.filter((pref) => isPinnedPref(pref)).map((pref) => pref.exercise),
  );
  if (pinnedNames.size >= MAX_MAIN_LIFTS) {
    return { prefs: list, pinned: false, blocked: true };
  }
  let maxOrder = -1;
  for (const pref of list) {
    if (!isPinnedPref(pref)) continue;
    const order = pref.pinOrder as number;
    if (order > maxOrder) maxOrder = order;
  }
  const nextOrder = maxOrder + 1;
  if (existing) {
    existing.pinOrder = nextOrder;
  } else {
    list.push({ exercise, pinOrder: nextOrder, muscle: null });
  }
  return { prefs: list, pinned: true, blocked: false };
}

/** Persist a main muscle choice without touching pin_order. */
export function planMuscleChange(
  prefs: readonly LiftPreferences[],
  exercise: string,
  muscle: string | null,
): LiftPreferences[] {
  const list = clonePrefs(prefs);
  const existing = list.find((pref) => pref.exercise === exercise);
  if (existing) {
    existing.muscle = muscle;
  } else {
    list.push({ exercise, pinOrder: null, muscle });
  }
  return list;
}

/** Runs async preference writes in order so simultaneous pin presses cannot race the cap. */
export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T,>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task, task);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}


export interface PrefWriteTransaction {
  runAsync(source: string, ...params: (string | number | null)[]): Promise<unknown>;
}

/**
 * X14: replace lift_prefs inside the caller's backup-restore transaction.
 * An older backup without liftPrefs leaves the existing preferences alone.
 * Deliberate unpins (pinOrder null) and muscle-only rows are kept.
 */
export async function restoreLiftPrefsInTransaction(
  txn: PrefWriteTransaction,
  prefs: readonly LiftPreferences[] | undefined,
): Promise<void> {
  if (prefs === undefined) return;
  await txn.runAsync('DELETE FROM lift_prefs');
  const seen = new Set<string>();
  for (const pref of prefs) {
    if (!pref || typeof pref.exercise !== 'string' || pref.exercise.trim() === '') continue;
    if (seen.has(pref.exercise)) continue;
    seen.add(pref.exercise);
    const pinOrder =
      pref.pinOrder === null || pref.pinOrder === undefined
        ? null
        : Number.isFinite(pref.pinOrder)
          ? pref.pinOrder
          : null;
    const muscle =
      typeof pref.muscle === 'string' && pref.muscle.trim() !== ''
        ? pref.muscle
        : null;
    await txn.runAsync(
      'INSERT INTO lift_prefs (exercise, pin_order, muscle) VALUES (?, ?, ?)',
      pref.exercise,
      pinOrder,
      muscle,
    );
  }
}
