type StrengthListener = () => void;

const listeners = new Set<StrengthListener>();

/** Strength-only refresh signal so workout imports never rerun Body reads. */
export function onStrengthDataChanged(listener: StrengthListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyStrengthDataChanged(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // A stale Strength listener must never break a write.
    }
  }
}
