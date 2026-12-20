let pulse: { date: string; lit: number; ts: number } | null = null;

export function setLogPulse(date: string, lit: number): void {
  pulse = { date, lit, ts: Date.now() };
}

export function clearLogPulse(): void {
  pulse = null;
}

export function consumeLogPulse(date: string): number | null {
  if (!pulse) return null;
  if (pulse.date !== date) return null;
  if (Date.now() - pulse.ts > 8000) {
    pulse = null;
    return null;
  }
  const lit = pulse.lit;
  pulse = null;
  return lit;
}

export function peekLogPulse(date: string): number | null {
  if (!pulse || pulse.date !== date) return null;
  if (Date.now() - pulse.ts > 8000) {
    pulse = null;
    return null;
  }
  return pulse.lit;
}
