import { useSyncExternalStore } from 'react';

let sheetOpen = false;
const listeners = new Set<() => void>();

/** Lets modal sheets hide the screens underneath from accessibility focus. */
export function setSheetOpen(open: boolean): void {
  if (sheetOpen === open) return;
  sheetOpen = open;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Only re-renders the calling screen while it is focused and a sheet opens or
 * closes, so background screens do not re-render when a modal is dismissed.
 */
export function useSheetHiding(active: boolean): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (active ? sheetOpen : false),
    () => false,
  );
}
