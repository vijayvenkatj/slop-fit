import {
  cmToDisplay,
  displayToCm,
  displayToKg,
  formatDisplayLength,
  formatDisplayWeight,
  formatSigned,
  kgToDisplay,
  latestTrend,
  weightSeries,
} from '../weight';

describe('weight and units (W1, W2, S1)', () => {
  it('converts kg to lb and back', () => {
    expect(kgToDisplay(77.2, 'lb')).toBeCloseTo(170.196, 2);
    expect(displayToKg(kgToDisplay(77.2, 'lb'), 'lb')).toBeCloseTo(77.2, 6);
    expect(formatDisplayWeight(77.2, 'kg')).toBe('77.2');
    expect(formatDisplayWeight(77.2, 'lb')).toBe('170.2');
  });

  it('converts cm to inches and back', () => {
    expect(cmToDisplay(84, 'in')).toBeCloseTo(33.0709, 3);
    expect(displayToCm(cmToDisplay(84, 'in'), 'in')).toBeCloseTo(84, 6);
    expect(formatDisplayLength(84, 'cm')).toBe('84');
    expect(formatDisplayLength(33.5, 'cm')).toBe('33.5');
  });

  it('builds a 7-day trailing trend line (A1)', () => {
    const weights = Array.from({ length: 10 }, (_, i) => ({
      date: `2026-12-${String(10 + i).padStart(2, '0')}`,
      kg: 80 - i * 0.2,
    }));
    const series = weightSeries(weights, 'all', '2026-12-19');
    expect(series.points).toHaveLength(10);
    // Day 3 trend = mean of days 1..3
    const expectedDay3 = (80 + 79.8 + 79.6) / 3;
    expect(series.points[2].trend).toBeCloseTo(expectedDay3);
    // Day 10 trend = mean of days 4..10
    const expectedDay10 = (79.4 + 79.2 + 79.0 + 78.8 + 78.6 + 78.4 + 78.2) / 7;
    expect(series.points[9].trend).toBeCloseTo(expectedDay10);
    expect(series.latest?.kg).toBeCloseTo(78.2);
    expect(series.changeKg).toBeCloseTo(-1.8);
    expect(series.perWeekKg).toBeCloseTo((-1.8 / 9) * 7);
  });

  it('filters by 30 days, 90 days or all time', () => {
    const weights = [
      { date: '2026-06-01', kg: 82 },
      { date: '2026-10-01', kg: 80 },
      { date: '2026-11-25', kg: 79 },
      { date: '2026-12-15', kg: 78 },
    ];
    expect(weightSeries(weights, '30', '2026-12-19').points.map((p) => p.date)).toEqual([
      '2026-11-25', '2026-12-15',
    ]);
    expect(weightSeries(weights, '7', '2026-12-19').points.map((p) => p.date)).toEqual(['2026-12-15']);
    expect(weightSeries(weights, '90', '2026-12-19').points).toHaveLength(3);
    expect(weightSeries(weights, 'all', '2026-12-19').points).toHaveLength(4);
    expect(latestTrend(weights, '2026-12-19')).toBeCloseTo(78);
  });

  it('returns an empty series with no data', () => {
    const series = weightSeries([], '30', '2026-12-19');
    expect(series.points).toEqual([]);
    expect(series.latest).toBeNull();
    expect(series.changeKg).toBeNull();
  });

  it('formats signed changes', () => {
    expect(formatSigned(-1.6)).toBe('−1.6');
    expect(formatSigned(0.5)).toBe('+0.5');
    expect(formatSigned(0)).toBe('0');
  });
});
