import { useEffect } from 'react';
import { AppState } from 'react-native';
import { addDatabaseChangeListener } from 'expo-sqlite';
import { AUTO_BACKUP_DEBOUNCE_MS, AUTO_BACKUP_INTERVAL_MS } from '@/lib/autoBackup';
import { runAutoBackup } from '@/lib/backupFiles';

/**
 * Background-only automatic backup scheduler. It never blocks a screen, never
 * triggers haptics, and writes at most one snapshot per content change per day.
 *
 * Triggers:
 * - shortly after app open (catches a new day or an older app session)
 * - 15 s after the last database write (debounced across batches)
 * - when the app goes to the background
 * - every 5 minutes if something changed while the app stayed open
 */
export function AutoBackupWatcher() {
  useEffect(() => {
    let cancelled = false;
    let dirty = false;
    let debounce: ReturnType<typeof setTimeout> | null = null;

    const clearDebounce = () => {
      if (debounce) {
        clearTimeout(debounce);
        debounce = null;
      }
    };

    const run = () => {
      if (cancelled) return;
      dirty = false;
      runAutoBackup().catch(() => {});
    };

    const schedule = (delay: number = AUTO_BACKUP_DEBOUNCE_MS) => {
      dirty = true;
      clearDebounce();
      debounce = setTimeout(() => {
        debounce = null;
        run();
      }, delay);
    };

    const initial = setTimeout(run, 1200);

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'inactive') {
        clearDebounce();
        run();
      }
    });

    const dbSub = addDatabaseChangeListener((event) => {
      if (!event.tableName) return;
      schedule();
    });

    const interval = setInterval(() => {
      if (dirty) run();
    }, AUTO_BACKUP_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearTimeout(initial);
      clearDebounce();
      clearInterval(interval);
      appSub.remove();
      dbSub.remove();
    };
  }, []);

  return null;
}
