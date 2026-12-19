import {
  dailyKcalTrend,
  daysOnTarget,
  macroAverages,
  microAverages,
  microGaps,
  microRowsForDay,
  streakStats,
  targetProgress,
  untargetedMicroKeys,
  weeklyCalories,
  weeklyDeltas,
} from '../analytics';
import type { LogEntry } from '../logs';
import type { Nutrients } from '../nutrition';

function nutrients(kcal: number, protein = 0, carbs = 0, fat = 0, micros: Record<string, number> = {}): Nutrients {
  return { kcal, protein, carbs, fat, fiber: 0, sugar: 0, micros };
}

function log(date: string, meal: LogEntry['meal'], n: Nutrients, name = 'Food'): LogEntry {
  return {
    date,
    meal,
    itemType: 'food',
    itemId: 1,
    name,
    amount: 100,
    unit: 'g',
    grams: 100,
    nutrients: n,
  };
}

// 2026-12-19 is a Saturday; week starts Monday 2026-12-14.
const TODAY = '2026-12-19';

describe('analytics (A2, A3, A4, D3)', () => {
  it('averages macros per logged day over the last 7 days (A2)', () => {
    const logs = [
      log('2026-12-18', 'lunch', nutrients(2000, 100, 200, 60)),
      log('2026-12-19', 'breakfast', nutrients(500, 25, 50, 15)),
      log('2026-12-19', 'lunch', nutrients(500, 25, 50, 15)),
      log('2026-12-01', 'lunch', nutrients(9999, 999, 999, 999)), // outside window
    ];
    const avg = macroAverages(logs, TODAY, 7);
    expect(avg.daysLogged).toBe(2);
    expect(avg.kcal).toBeCloseTo(1500);
    expect(avg.protein).toBeCloseTo(75);
    expect(macroAverages([], TODAY).daysLogged).toBe(0);
  });

  it('buckets weekly calories by Monday-start weeks (A2)', () => {
    const logs = [
      log('2026-12-14', 'lunch', nutrients(2000)),
      log('2026-12-15', 'lunch', nutrients(2200)),
      log('2026-12-16', 'lunch', nutrients(2400)),
      log('2026-12-07', 'lunch', nutrients(1800)),
    ];
    const rows = weeklyCalories(logs, TODAY, 6);
    expect(rows).toHaveLength(6);
    expect(rows[5].weekStart).toBe('2026-12-14');
    expect(rows[5].label).toBe('Dec 14');
    expect(rows[5].average).toBeCloseTo(2200);
    expect(rows[5].daysLogged).toBe(3);
    expect(rows[4].weekStart).toBe('2026-12-07');
    expect(rows[4].average).toBeCloseTo(1800);
    expect(rows[0].average).toBe(0);
  });

  it('averages micronutrients over 7 days and sorts gaps lowest first (A3)', () => {
    const logs = [
      log('2026-12-18', 'lunch', nutrients(500, 0, 0, 0, { vitamin_d: 5, calcium: 800, iron: 10 })),
      log('2026-12-19', 'lunch', nutrients(500, 0, 0, 0, { vitamin_d: 5, calcium: 200, iron: 8 })),
    ];
    const avg = microAverages(logs, TODAY, 7);
    expect(avg.daysLogged).toBe(2);
    expect(avg.averages.vitamin_d).toBeCloseTo(5);
    expect(avg.averages.calcium).toBeCloseTo(500);
    expect(avg.averages.iron).toBeCloseTo(9);

    const gaps = microGaps(avg.averages, { vitamin_d: 15, calcium: 1000, iron: 18, zinc: 11 });
    expect(gaps.map((g) => g.key)).toEqual(['zinc', 'vitamin_d', 'calcium', 'iron']);
    expect(gaps[1].fraction).toBeCloseTo(5 / 15);
    expect(gaps[3].fraction).toBeCloseTo(0.5);
    expect(untargetedMicroKeys({ ...avg.averages, magnesium: 200 }, { vitamin_d: 15 })).toContain('magnesium');
  });

  it('counts logged days in the last 7 and 30 days (A4)', () => {
    const logs = [
      log('2026-12-19', 'lunch', nutrients(500)),
      log('2026-12-13', 'lunch', nutrients(500)),
      log('2026-11-20', 'lunch', nutrients(500)),
      log('2026-11-10', 'lunch', nutrients(500)), // 39 days ago, outside
    ];
    const stats = streakStats(logs, TODAY);
    expect(stats.last7).toBe(2);
    expect(stats.last30).toBe(3);
    expect(stats.thisWeek).toBe(1); // Mon 14 - Sat 19 has only the 19th
    expect(stats.daysLoggedLast30).toHaveLength(30);
    expect(stats.daysLoggedLast30[29]).toBe(true);
    expect(stats.daysLoggedLast30.filter(Boolean)).toHaveLength(3);
  });

  it('builds micro rows for the day with low flag and untargeted totals (D3, T2)', () => {
    const totals = nutrients(1478, 96, 168, 48, {
      vitamin_d: 2.7,
      vitamin_b12: 0.8,
      calcium: 480,
      iron: 11,
      magnesium: 210,
    });
    const { targeted, untargeted } = microRowsForDay(totals, {
      vitamin_d: 15,
      vitamin_b12: 2.4,
      calcium: 1000,
      iron: 18,
    });
    expect(targeted.map((r) => r.key)).toEqual(['vitamin_d', 'vitamin_b12', 'calcium', 'iron']);
    expect(targeted[0].low).toBe(true);
    expect(targeted[1].low).toBe(true);
    expect(targeted[2].low).toBe(true); // 48%
    expect(targeted[3].low).toBe(false); // 61%
    expect(untargeted.map((r) => r.key)).toEqual(['magnesium']);
    expect(untargeted[0].target).toBeNull();
  });

  it('computes daily kcal trend with trailing 7-day average over logged days', () => {
    const logs = [
      log('2026-12-13', 'lunch', nutrients(1700, 0, 0, 0)),
      log('2026-12-15', 'lunch', nutrients(2000, 0, 0, 0)),
      log('2026-12-19', 'breakfast', nutrients(1000, 0, 0, 0)),
      log('2026-12-19', 'lunch', nutrients(1000, 0, 0, 0)),
    ];
    const points = dailyKcalTrend(logs, TODAY, 7);
    expect(points).toHaveLength(7);
    expect(points[0].date).toBe('2026-12-13');
    expect(points[0].logged).toBe(true);
    expect(points[0].kcal).toBeCloseTo(1700);
    expect(points[1].logged).toBe(false);
    expect(points[1].kcal).toBe(0);
    expect(points[6].kcal).toBeCloseTo(2000);
    // trailing window 13..19 has logged days: 13 (1700), 15 (2000), 19 (2000)
    expect(points[6].avg7).toBeCloseTo((1700 + 2000 + 2000) / 3);
    const target = daysOnTarget(points, 2000, 0.1);
    expect(target.logged).toBe(3);
    expect(target.onTarget).toBe(2);
  });

  it('computes week-over-week macro deltas', () => {
    const logs = [
      log('2026-12-18', 'lunch', nutrients(2000, 100, 200, 60)),
      log('2026-12-19', 'lunch', nutrients(2000, 100, 200, 60)),
      log('2026-12-11', 'lunch', nutrients(2200, 110, 220, 70)),
      log('2026-12-12', 'lunch', nutrients(2200, 110, 220, 70)),
    ];
    const d = weeklyDeltas(logs, TODAY);
    expect(d.kcal.current).toBeCloseTo(2000);
    expect(d.kcal.previous).toBeCloseTo(2200);
    expect(d.kcal.delta).toBeCloseTo(-200);
    expect(d.protein.delta).toBeCloseTo(-10);
    expect(d.carbs.delta).toBeCloseTo(-20);
    expect(d.fat.delta).toBeCloseTo(-10);
    expect(d.daysLoggedCurrent).toBe(2);
    expect(d.daysLoggedPrevious).toBe(2);
    expect(weeklyDeltas([], TODAY).kcal.delta).toBe(0);
  });

  it('computes gauge progress with over and no-target states (D1)', () => {
    expect(targetProgress(1478, 2200)).toMatchObject({ lit: 19, pct: 67 });
    expect(targetProgress(1478, 2200).remaining).toBeCloseTo(722);
    expect(targetProgress(1478, 2200).over).toBeNull();
    const over = targetProgress(2380, 2200);
    expect(over.lit).toBe(29);
    expect(over.over).toBeCloseTo(180);
    expect(over.remaining).toBeNull();
    const none = targetProgress(1478, null);
    expect(none.lit).toBe(0);
    expect(none.remaining).toBeNull();
  });
});
