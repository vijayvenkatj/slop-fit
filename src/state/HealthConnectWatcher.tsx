import { useEffect } from 'react';
import { AppState } from 'react-native';
import { syncHealthConnectStepsWithPrompt } from '@/lib/healthConnect';

/** N1: refresh Health Connect steps when the app opens or returns to the foreground. */
export function HealthConnectWatcher() {
  useEffect(() => {
    let active = true;
    const run = () => {
      if (!active) return;
      syncHealthConnectStepsWithPrompt().catch(() => {});
    };
    run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return null;
}
