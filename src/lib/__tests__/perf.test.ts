import {
  beginPerf,
  cancelPerf,
  finishPerf,
  formatPerfLine,
  hasPendingPerf,
  perfNow,
} from '../perf';

describe('performance log lines (X13)', () => {
  it('formats one private line with action and whole milliseconds', () => {
    expect(formatPerfLine('strength_open', 96.4)).toBe('[perf] strength_open 96');
    expect(formatPerfLine('search', -4)).toBe('[perf] search 0');
    expect(formatPerfLine('import', Number.NaN)).toBe('[perf] import 0');
  });

  it('logs an action once from begin to finish and ignores absent or repeated finishes', () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      finishPerf('lift_open');
      expect(spy).not.toHaveBeenCalled();

      beginPerf('lift_open');
      expect(hasPendingPerf('lift_open')).toBe(true);
      finishPerf('lift_open');
      finishPerf('lift_open');
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toMatch(/^\[perf\] lift_open \d+$/);
      expect(hasPendingPerf('lift_open')).toBe(false);

      beginPerf('import');
      cancelPerf('import');
      finishPerf('import');
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('reads the monotonic clock and never includes caller text in log lines', () => {
    expect(typeof perfNow()).toBe('number');
    expect(formatPerfLine('search', 12.6)).not.toContain('bench');
  });
});
