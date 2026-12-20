import type { LogEntry } from '../logs';
import { logsForDate, addLogsToList, addLogToList, removeLogsFromList, replaceLogInList } from '../logs';

function entry(id: number, date: string, kcal = 100): LogEntry {
  return {
    id,
    date,
    meal: 'lunch',
    itemType: 'food',
    itemId: 1,
    name: `Food ${id}`,
    amount: 100,
    unit: 'g',
    grams: 100,
    nutrients: { kcal, protein: 1, carbs: 1, fat: 1, micros: {} },
  };
}

function sorted(logs: LogEntry[]): number[] {
  return logs.map((l) => l.id!);
}

describe('in-memory log list updates', () => {
  it('inserts a new log in date then id order', () => {
    const base = [entry(1, '2026-12-18'), entry(3, '2026-12-19')];
    const next = addLogToList(base, entry(2, '2026-12-19'));
    expect(sorted(next)).toEqual([1, 2, 3]);
    expect(sorted(base)).toEqual([1, 3]);
  });

  it('replaces an existing log with the same id instead of duplicating it', () => {
    const before = entry(2, '2026-12-20', 100);
    const after = { ...before, nutrients: { ...before.nutrients, kcal: 250 } };
    const next = addLogToList([entry(1, '2026-12-20'), before], after);
    expect(sorted(next)).toEqual([1, 2]);
    expect(next[1].nutrients.kcal).toBe(250);
  });

  it('adds a batch and removes previous copies with the same ids', () => {
    const first = entry(2, '2026-12-20');
    const second = entry(4, '2026-12-20');
    const next = addLogsToList([entry(1, '2026-12-20'), first], [first, second]);
    expect(sorted(next)).toEqual([1, 2, 4]);
  });

  it('replaces an edited log and keeps chronological order', () => {
    const before = entry(2, '2026-12-20');
    const after = { ...before, meal: 'dinner' as const };
    const next = replaceLogInList([entry(1, '2026-12-19'), before, entry(3, '2026-12-20')], before, after);
    expect(sorted(next)).toEqual([1, 2, 3]);
    expect(next[1].meal).toBe('dinner');
  });

  it('removes deleted entries by id', () => {
    const logs = [entry(1, '2026-12-20'), entry(2, '2026-12-20'), entry(3, '2026-12-20')];
    expect(sorted(removeLogsFromList(logs, [logs[1]]))).toEqual([1, 3]);
    expect(sorted(removeLogsFromList(logs, [logs[0], logs[2]]))).toEqual([2]);
  });
});

describe('logsForDate', () => {
  const history = [entry(1, '2026-12-01'), entry(2, '2026-12-03'), entry(4, '2026-12-03'), entry(3, '2027-01-01')];

  it('returns only the selected day in display order, including the first and last day', () => {
    expect(sorted(logsForDate(history, '2026-12-01'))).toEqual([1]);
    expect(sorted(logsForDate(history, '2026-12-03'))).toEqual([2, 4]);
    expect(sorted(logsForDate(history, '2027-01-01'))).toEqual([3]);
  });

  it('leaves gaps empty and reflects an edit moved between dates', () => {
    const updated = replaceLogInList(history, history[1], { ...history[1], date: '2026-12-02' });
    expect(logsForDate([], '2026-12-02')).toEqual([]);
    expect(logsForDate(history, '2026-12-02')).toEqual([]);
    expect(sorted(logsForDate(updated, '2026-12-02'))).toEqual([2]);
    expect(sorted(logsForDate(updated, '2026-12-03'))).toEqual([4]);
  });
});
