export type PendingPerfAction = 'import' | 'strength_open' | 'lift_open';

const pending = new Map<PendingPerfAction, number>();

/** Monotonic milliseconds from the JS runtime clock. */
export function perfNow(): number {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (perf && typeof perf.now === 'function') return perf.now();
  return Date.now();
}

/** One privacy-safe log line: action name and whole milliseconds only. */
export function formatPerfLine(action: string, elapsedMs: number): string {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  return `[perf] ${action} ${Math.round(elapsed)}`;
}

export function logPerf(action: string, elapsedMs: number): void {
  const line = formatPerfLine(action, elapsedMs);
  try {
    console.log(line);
  } catch {
    // Performance logging must never break an interaction.
  }
}

/** Start timing an action that finishes after navigation or an async read. */
export function beginPerf(action: PendingPerfAction): void {
  pending.set(action, perfNow());
}

export function cancelPerf(action: PendingPerfAction): void {
  pending.delete(action);
}

export function hasPendingPerf(action: PendingPerfAction): boolean {
  return pending.has(action);
}

/** Log one line if the action was started; repeated finishes are ignored. */
export function finishPerf(action: PendingPerfAction): void {
  const startedAt = pending.get(action);
  if (startedAt === undefined) return;
  pending.delete(action);
  logPerf(action, perfNow() - startedAt);
}

export function logPerfSince(action: string, startedAt: number): void {
  logPerf(action, perfNow() - startedAt);
}

/** Run at the next animation frame, when the committed UI is painted. */
export function afterRenderedFrame(task: () => void): () => void {
  let cancelled = false;
  let frame: ReturnType<typeof requestAnimationFrame> | null = null;
  if (typeof requestAnimationFrame !== 'function') {
    const timer = setTimeout(() => {
      if (!cancelled) task();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }
  frame = requestAnimationFrame(() => {
    if (cancelled) return;
    task();
  });
  return () => {
    cancelled = true;
    if (frame !== null) cancelAnimationFrame(frame);
  };
}
