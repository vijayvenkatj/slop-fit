import type { CheckinRecord } from './types';

export function appliedFromOf(record: CheckinRecord) {
  return record.applied?.appliedFrom ?? null;
}

export function eUsedOf(record: CheckinRecord) {
  const value = record.eUsed ?? record.applied?.eUsed;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// Both the immediate log sheet and the full coach snapshot use this ordering.
export function appliedHistory(records: CheckinRecord[]) {
  return records.filter(record => {
    if (!record.decision || !appliedFromOf(record)) return false;
    const value = eUsedOf(record);
    return value !== null && (record.decision !== 'start' || value > 0);
  }).sort((a, b) => appliedFromOf(a)!.localeCompare(appliedFromOf(b)!));
}

export function appliedEstimate(history: CheckinRecord[], date: string) {
  for (let i = history.length - 1; i >= 0; i--) {
    if (appliedFromOf(history[i])! <= date) return eUsedOf(history[i]);
  }
  return null;
}

export function transitionMessage(maintaining: boolean, nextPhase: boolean) {
  if (maintaining) return 'Maintaining from here.';
  return nextPhase ? 'Your next phase starts tomorrow.' : 'Maintenance starts tomorrow.';
}
