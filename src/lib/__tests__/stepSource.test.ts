import { parseDailyCounts, selectedSteps, stepSource, stepSourceLabel } from '../stepSource';
import type { StepEntry } from '../coach/types';

const rows: StepEntry[] = [
  { date: '2026-12-18', count: 500, source: 'health_connect' },
  { date: '2026-12-19', count: 100, source: 'manual' },
];
const cache = JSON.stringify(rows.map((row) => ({ date: row.date, count: 450 })));

describe('step source selection', () => {
  test('old settings default to automatic and keep manual mode when off', () => {
    expect(stepSource(null)).toBe('on');
    expect(stepSource('off')).toBe('off');
    expect(stepSource('samsung')).toBe('samsung');
    expect(selectedSteps(rows, stepSource('on'), cache)).toEqual(rows);
    expect(selectedSteps(rows, stepSource('off'), cache)).toEqual([rows[1]]);
    expect(stepSourceLabel('samsung')).toBe('Samsung Health only');
  });

  test('Samsung only uses its own totals with manual corrections taking precedence', () => {
    expect(selectedSteps(rows, 'samsung', cache)).toEqual([{ ...rows[0], count: 450 }, rows[1]]);
    expect(selectedSteps(rows, 'samsung', '[]')).toEqual([rows[1]]);
    expect(selectedSteps(rows, 'samsung', 'invalid')).toEqual([rows[1]]);
  });

  test('rejects invalid daily totals and distinguishes zero from missing', () => {
    expect(() => parseDailyCounts('[{"date":"2026-12-18","count":-1}]')).toThrow();
    expect(() => parseDailyCounts('not json')).toThrow();
    expect(() => parseDailyCounts('{}')).toThrow();
    expect(() => parseDailyCounts('[{"date":"bad","count":1}]')).toThrow();
    expect(() => parseDailyCounts('[{"date":"2026-12-18","count":1.5}]')).toThrow();
    expect(parseDailyCounts('[{"date":"2026-12-18","count":0}]')[0].count).toBe(0);
  });

  test('deduplicates and sorts daily totals', () => {
    const parsed = parseDailyCounts(
      '[{"date":"2026-12-20","count":120},{"date":"2026-12-18","count":80},{"date":"2026-12-20","count":140}]',
    );
    expect(parsed).toEqual([
      { date: '2026-12-18', count: 80 },
      { date: '2026-12-20', count: 140 },
    ]);
  });
});
