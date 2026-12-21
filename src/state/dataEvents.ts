import type { LogEntry } from '@/lib/logs';
import { invalidateTabCoachSnapshot } from './tabSnapshotCache';

export type DataChange =
  | { type: 'logAdded'; entry: LogEntry }
  | { type: 'logsAdded'; entries: LogEntry[] }
  | { type: 'logUpdated'; before: LogEntry; after: LogEntry }
  | { type: 'logDeleted'; entry: LogEntry }
  | { type: 'logsDeleted'; entries: LogEntry[] }
  | { type: 'default' };

type Listener = (change: DataChange) => void;

const listeners = new Set<Listener>();

export function onDataChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyDataChanged(change: DataChange = { type: 'default' }): void {
  invalidateTabCoachSnapshot();
  for (const listener of [...listeners]) {
    try {
      listener(change);
    } catch {
      // A stale screen listener must never break a write.
    }
  }
}
