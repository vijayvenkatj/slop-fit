import { goalSummary } from '../goalSummary';
import { resolvePlanTimeline } from '../plans';
import type { Phase } from '../types';

const weight = (kg: number) => `${kg} kg`;

function summary(changes: Partial<Phase>, today = '2026-12-20') {
  const phase: Phase = {
    mode: 'maintain',
    position: 0,
    startDate: '2026-12-10',
    endWeightKg: null,
    endWeeks: null,
    endDate: null,
    params: {},
    ...changes,
  };
  return goalSummary(
    resolvePlanTimeline({ name: 'My plan', active: true, phases: [phase] }, [], today),
    weight,
  );
}

describe('goal summary fallback', () => {
  test('only an absent plan prompts to set a goal', () => {
    expect(goalSummary(null, weight).title).toBe('Set a goal');
    expect(summary({ endWeeks: 4 })).toEqual({ title: 'Maintain', detail: 'Week 2 of 4' });
    expect(summary({ endWeeks: 1 }).title).toBe('Plan complete');
    expect(summary({ startDate: '2026-12-22' }).detail).toMatch(/^Starts/);
  });

  test('shows saved targets before the first weigh-in', () => {
    expect(summary({ params: { goalWeightKg: 70 } }).title).toBe('Maintain at 70 kg');
    expect(summary({ mode: 'cut', endWeightKg: 72 }).title).toBe('Lose to 72 kg');
    expect(summary({ mode: 'gain', endWeightKg: 85 }).title).toBe('Gain to 85 kg');
  });

  test('handles future, completed and empty plans', () => {
    expect(summary({ mode: 'cut', endWeightKg: 72, startDate: '2026-12-22' }).detail).toMatch(/^Starts/);
    expect(summary({ mode: 'cut', endWeightKg: 72, endDate: '2026-12-25' })).toEqual({
      title: 'Lose to 72 kg',
      detail: 'Week 2 · Ends 25 Dec',
    });
    const empty = goalSummary(
      resolvePlanTimeline({ name: 'Empty', active: true, phases: [] }, [], '2026-12-20'),
      weight,
    );
    expect(empty).toEqual({ title: 'Your plan', detail: 'Add a phase to get started.' });
  });
});
