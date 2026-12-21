import { stepAdjustmentCopy } from '../words';
import { appliedEstimate, appliedHistory, transitionMessage } from '../flow';
import { resolvePlanTimeline, timelinePhaseForDate } from '../plans';
import type { CheckinRecord, Phase } from '../types';
import { replacePlanPhases } from '../../../db/coach';

const mockSql: string[] = [];
jest.mock('../../../db/database', () => ({
  getDb: async () => ({
    withTransactionAsync: async (write: () => Promise<void>) => {
      mockSql.push('begin');
      await write();
      mockSql.push('commit');
    },
    runAsync: async (sql: string) => mockSql.push(sql.split(' ')[2]),
  }),
}));
jest.mock('../../../db/repo', () => ({}));

function entry(day: string, value: number): CheckinRecord {
  return {
    date: day, eFormula: null, eObserved: null, eUsed: value, confidence: null,
    countedDays: null, weighIns: null, trendStart: null, trendEnd: null,
    proposed: null, decision: 'start', applied: { appliedFrom: day, eUsed: value },
  };
}

const first: Phase = {
  mode: 'maintain', position: 0, startDate: '2026-12-01', endDate: '2026-12-07',
  endWeeks: null, endWeightKg: null, params: {},
};

test('legacy empty starts cannot mask valid earlier decisions or predate future decisions', () => {
  const history = appliedHistory([entry('2026-12-20', 2), entry('2026-12-01', 1), entry('2026-12-10', 0)]);
  expect(appliedEstimate(history, '2026-11-30')).toBeNull();
  expect(appliedEstimate(history, '2026-12-11')).toBe(1);
  expect(appliedEstimate(history, '2026-12-20')).toBe(2);
  expect(appliedHistory([entry('2026-12-01', 0)])).toEqual([]);
});

test('saving an edited check-in commits both records together, regular phase edits skip check-ins', async () => {
  await replacePlanPhases(1, [first]);
  expect(mockSql.splice(0)).toEqual(['begin', 'phases', 'phases', 'commit']);
  await replacePlanPhases(1, [first], { ...entry(first.startDate, 1), decision: 'change' });
  expect(mockSql.splice(0)).toEqual(['begin', 'phases', 'phases', 'checkins', 'commit']);
});

test('preview follows queued calendar boundaries and stops at the last scheduled day', () => {
  const phases = [first, { ...first, position: 1, endDate: null, endWeeks: 1 },
    { ...first, position: 2, endDate: '2026-12-19' }];
  const plan = { active: true, name: 'Calendar', phases };
  for (const today of ['2026-11-30', '2026-12-05']) {
    const timeline = resolvePlanTimeline(plan, [], today);
    expect(timelinePhaseForDate(timeline, '2026-12-07')?.index).toBe(0);
    expect(timelinePhaseForDate(timeline, '2026-12-08')?.index).toBe(1);
    expect(timelinePhaseForDate(timeline, '2026-12-15')?.index).toBe(2);
    expect(timelinePhaseForDate(timeline, '2026-12-20')).toBeNull();
  }
});

test('transition text distinguishes a scheduled handoff from active maintenance', () => {
  expect(transitionMessage(false, true)).toBe('Your next phase starts tomorrow.');
  expect(transitionMessage(false, false)).toBe('Maintenance starts tomorrow.');
  expect(transitionMessage(true, false)).toBe('Maintaining from here.');
});

test('Today header and step card show the same signed adjustment and hide inactive values', () => {
  expect(stepAdjustmentCopy({ stepMode: 'live', stepKcal: 58 })).toEqual({
    header: 'Includes 58 kcal for extra steps',
    reached: 'Goal reached. Step adjustment +58 kcal.',
  });
  expect(stepAdjustmentCopy({ stepMode: 'live', stepKcal: -14 }).reached).toContain('−14 kcal');
  expect(stepAdjustmentCopy({ stepMode: 'next', stepKcal: 58 }).header).toBeNull();
});
