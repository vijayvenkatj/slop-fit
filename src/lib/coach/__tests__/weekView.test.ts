import { adherenceWeek } from '../metrics';
import { weekTargets, type WeekTargetsResult } from '../training';
import { describeSwap, readDayLabels, weekComparison, weekView } from '../weekView';

const base = { kcal: 2090, protein: 165, carbs: 209, fat: 66 };
const pattern = { trainingWeekdays: 27 };
const start = '2026-12-23'; // Wednesday
const week = weekTargets(start, base, pattern);

function resolve(schedule: WeekTargetsResult, adjustment = 0) {
  return (date: string) => {
    const day = schedule.days.find((d) => d.date === date)!;
    return {
      ...day,
      targets: { ...day, kcal: day.kcal + (date === start ? adjustment : 0), micros: {} },
      week: schedule,
    };
  };
}

it('uses actual weekdays in a Wednesday check-in week, including the last-day preview', () => {
  expect(week.days.map((day) => day.weekday)).toEqual([2, 3, 4, 5, 6, 0, 1]);
  const before = weekView(week, resolve(week), week.weekEnd, {});
  const changed = weekTargets(start, base, pattern, [{ date: week.weekEnd, type: 'rest' }]);
  const after = weekView(changed, resolve(changed), week.weekEnd, {});
  const preview = describeSwap(before, after, week.weekEnd, 'rest')!;
  expect(preview.effect.map((d) => d.label)).toEqual(['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue']);
  expect(preview.effect.filter((d) => d.bold).map((d) => d.label)).toEqual(['Tue']);
  expect(preview.sentence).toContain('week changes by');
  expect(preview.toastMessage).toContain('Tuesday');
  expect(adherenceWeek([], start, start, () => null).days.map((d) => d.initial).join('')).toBe('WTFSSMT');
});

it('uses the final value for each date and compares the displayed sum with the reference', () => {
  const view = weekView(week, resolve(week, -19), start, {});
  expect(view.days[0].kcal).toBe(week.days[0].kcal - 19);
  expect(view.total).toBe(week.weekTotal - 19);
  expect(weekComparison(view)).toBe('19 kcal less than 7 days at 2,090.');
  expect(weekComparison(weekView(week, resolve(week), start, {}))).toBe('Same as 7 days at 2,090.');
});

it('keeps a past label independent of swaps and ignores labels on current or future dates', () => {
  const schedule = weekTargets(start, base, pattern, [{ date: start, type: 'training' }]);
  const labels = readDayLabels('{"2026-12-23":"rest","2026-12-24":"rest","2026-12-25":"rest"}');
  const before = weekView(schedule, resolve(schedule), '2026-12-24', {});
  const after = weekView(schedule, resolve(schedule), '2026-12-24', labels);
  expect(after.days[0]).toMatchObject({ label: 'rest', type: 'training', relabeled: true, swapped: true });
  expect(after.days.map((d) => d.kcal)).toEqual(before.days.map((d) => d.kcal));
  expect(after.days.slice(1)).toEqual(before.days.slice(1));
  expect(after.total).toBe(before.total);
});

it('keeps special days outside label edits and tolerates old or malformed settings', () => {
  const special = weekTargets(start, base, pattern, [], { [start]: base });
  const day = weekView(special, resolve(special), week.weekEnd, { [start]: 'training' }).days[0];
  expect(day).toMatchObject({ label: null, editable: false, refeed: true });
  expect(readDayLabels(null)).toEqual({});
  expect(readDayLabels('broken')).toEqual({});
  expect(readDayLabels('{"2026-12-23":"invalid","junk":"training"}')).toEqual({});
});
