import { CHART_REVEAL, rangeRevealDecision } from '../strength/chartMotion';

describe('Strength chart range reveal (X8, X10)', () => {
  test('first render is instant, so charts never start blank or delayed', () => {
    expect(rangeRevealDecision(null, '1Y', false)).toBe('instant');
    expect(rangeRevealDecision(null, '3M', false)).toBe('instant');
    expect(rangeRevealDecision(null, 'All', true)).toBe('instant');
  });

  test('unchanged range never animates on passive updates', () => {
    expect(rangeRevealDecision('1Y', '1Y', false)).toBe('none');
    expect(rangeRevealDecision('3M', '3M', false)).toBe('none');
  });

  test('a user range change animates', () => {
    expect(rangeRevealDecision('1Y', '3M', false)).toBe('animate');
    expect(rangeRevealDecision('3M', 'All', false)).toBe('animate');
    expect(rangeRevealDecision('All', '1Y', false)).toBe('animate');
  });

  test('reduced motion makes every decision instant', () => {
    expect(rangeRevealDecision('1Y', '3M', true)).toBe('instant');
    expect(rangeRevealDecision('1Y', '1Y', true)).toBe('instant');
    expect(rangeRevealDecision(null, 'All', true)).toBe('instant');
  });

  test('reveal stays short, subtle and never scales the data', () => {
    expect(CHART_REVEAL.durationMs).toBeLessThanOrEqual(200);
    expect(CHART_REVEAL.distance).toBeLessThanOrEqual(6);
    expect(CHART_REVEAL.startOpacity).toBeGreaterThan(0);
    expect(JSON.stringify(CHART_REVEAL)).not.toMatch(/scale/i);
  });
});
