import { clearViewedDay, getViewedDate, getViewedDay, setViewedDate } from '../../state/viewedDate';

it('shares the displayed total only for the selected date and drops it on reload', () => {
  const targets = { kcal: 2000, protein: 75, carbs: 270, fat: 70, micros: {} };
  setViewedDate('2026-12-28', targets, 195);
  expect(getViewedDay('2026-12-27')).toBeNull();
  expect(getViewedDay('2026-12-28')).toEqual({ targets, kcal: 195 });
  setViewedDate('2026-12-28', targets, 385);
  expect(getViewedDay('2026-12-28')?.kcal).toBe(385);
  clearViewedDay();
  expect(getViewedDay('2026-12-28')).toBeNull();
  expect(getViewedDate('2026-12-29')).toBe('2026-12-28');
});
