type Listener = () => void;

const listeners = new Set<Listener>();

export function onDataChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyDataChanged(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // A stale screen listener must never break a write.
    }
  }
}
