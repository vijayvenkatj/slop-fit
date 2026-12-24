import { addDaysKey } from '../dates';
import type { TrainingLoad } from '../strength/load';
import {
  buildTrainingLoadView,
  formatSetsPerWeek,
  roundHalfEven1,
  trainedWeekPaths,
} from '../strength/loadView';

const BOARD_WEEKS: [number, number][] = [
  [19, 16],
  [45, 39],
  [36, 34],
  [24, 22],
  [26, 24],
  [27, 22],
  [22, 20],
  [43, 35],
  [44, 37],
  [39, 36],
  [9, 9],
  [30, 28],
];

function weekStarts(): string[] {
  const starts: string[] = [];
  let start = '2026-09-28';
  for (let i = 0; i < 12; i++) {
    starts.push(start);
    start = addDaysKey(start, 7);
  }
  return starts;
}

function boardLoad(overrides: Partial<TrainingLoad> = {}): TrainingLoad {
  const starts = weekStarts();
  const trained = Array.from({ length: 52 }, (_, i) => i !== 2);
  return {
    anchor: '2026-12-23',
    weeks: starts.map((weekStart, i) => ({
      weekStart,
      sets: BOARD_WEEKS[i][0],
      hardSets: BOARD_WEEKS[i][1],
    })),
    averageSetsPerWeek: 364 / 12,
    totalSets: 364,
    totalHardSets: 322,
    hardSetShare: 322 / 364,
    thisWeek: { weekStart: '2026-12-21', sets: 3, hardSets: 0 },
    trainedWeeks: trained,
    weeksTrained: 51,
    setsPerWeekYear: 36.51923076923077,
    byMuscle: {
      Chest: 5.75,
      Back: 7.75,
      Shoulders: 5.5,
      Biceps: 2.25,
      Triceps: 1.75,
      Forearms: 0.25,
      Quads: 1.5,
      Hamstrings: 1,
      Hips: 1,
      Calves: 0,
      Abs: 3.75,
    },
    ...overrides,
  };
}

describe('Training load view (X11)', () => {
  it('rounds muscle averages to one decimal with half-even ties', () => {
    expect(roundHalfEven1(2.25)).toBe(2.2);
    expect(roundHalfEven1(0.25)).toBe(0.2);
    expect(roundHalfEven1(1.75)).toBe(1.8);
    expect(roundHalfEven1(-0.25)).toBe(-0.2);
    expect(formatSetsPerWeek(2.25)).toBe('2.2');
    expect(formatSetsPerWeek(0.25)).toBe('0.2');
    expect(formatSetsPerWeek(2.35)).toBe('2.4');
    expect(formatSetsPerWeek(0)).toBe('0.0');
  });

  it('builds the board summary, 13 stacked bars and labels for the current week', () => {
    const view = buildTrainingLoadView(boardLoad(), { today: '2026-12-24' });
    expect(view.averageText).toBe('30');
    expect(view.yearAverageLine).toBe(
      '12-week average. 37 a week over the last year.',
    );
    expect(view.hardPercent).toBe(88);
    expect(view.hardLine).toBe('88% of your sets were hard sets.');
    expect(view.leftLabel).toBe('28 Sep');
    expect(view.rightLabel).toBe('This week');
    expect(view.chartAria).toBe(
      'Working sets for the last 12 weeks and this week. 88% were to failure or RPE 9 and up',
    );
    expect(view.bars).toHaveLength(13);
    expect(view.bars[0]).toMatchObject({
      weekStart: '2026-09-28',
      sets: 19,
      hardSets: 16,
      x: 0,
      cx: 8.5,
      valueText: '19',
    });
    expect(view.bars[1].x).toBe(25.1);
    expect(view.bars[1].valueText).toBe('45');
    expect(view.bars[1].h).toBe(104);
    expect(view.bars[1].y).toBe(30);
    expect(view.bars[1].ty).toBe(25);
    expect(view.bars[1].hh).toBeLessThan(view.bars[1].h);
    expect(view.bars[12]).toMatchObject({
      weekStart: '2026-12-21',
      sets: 3,
      hardSets: 0,
      valueText: '3',
      hh: 0,
      hy: 134,
    });
    expect(view.bars[12].x).toBe(301);
  });

  it('labels the anchor week by its Monday date when it is not the current week', () => {
    const view = buildTrainingLoadView(boardLoad(), { today: '2027-01-04' });
    expect(view.rightLabel).toBe('21 Dec');
    expect(view.chartAria).toBe(
      'Working sets for the last 12 weeks and the week of 21 Dec. 88% were to failure or RPE 9 and up',
    );
  });

  it('draws 52 trained ticks with the actual gap and speaks the count', () => {
    const trained = Array.from({ length: 52 }, (_, i) => i !== 2);
    const paths = trainedWeekPaths(trained);
    const onCount = (paths.on.match(/M/g) ?? []).length;
    const offCount = (paths.off.match(/M/g) ?? []).length;
    expect(onCount).toBe(51);
    expect(offCount).toBe(1);
    expect(paths.off).toBe('M14.3 4V24');
    expect(paths.on).not.toContain('M14.3 4V24');
    expect(paths.on.startsWith('M2.0 4V24')).toBe(true);
    expect(paths.on).toContain('M316.0 4V24');

    const view = buildTrainingLoadView(boardLoad({ trainedWeeks: trained }), {
      today: '2026-12-24',
    });
    expect(view.trainedOnPath).toBe(paths.on);
    expect(view.trainedOffPath).toBe(paths.off);
    expect(view.weeksTrainedText).toBe('51');
    expect(view.weeksAria).toBe('Trained in 51 of the last 52 weeks');
  });

  it('sorts the 11 muscles by sets, keeps zeros and formats one decimal', () => {
    const view = buildTrainingLoadView(boardLoad(), { today: '2026-12-24' });
    expect(view.muscles.map((row) => [row.muscle, row.valueText])).toEqual([
      ['Back', '7.8'],
      ['Chest', '5.8'],
      ['Shoulders', '5.5'],
      ['Abs', '3.8'],
      ['Biceps', '2.2'],
      ['Triceps', '1.8'],
      ['Quads', '1.5'],
      ['Hamstrings', '1.0'],
      ['Hips', '1.0'],
      ['Forearms', '0.2'],
      ['Calves', '0.0'],
    ]);
    expect(view.muscles[0].widthPercent).toBe(100);
    expect(view.muscles[0].aria).toBe('Back, 7.8 sets a week');
    expect(view.muscles[10].widthPercent).toBe(0);
    expect(view.muscles).toHaveLength(11);
  });

  it('adds a Not set row only when unmapped working sets exist', () => {
    const load = boardLoad();
    load.byMuscle['Not set'] = 4;
    const view = buildTrainingLoadView(load, { today: '2026-12-24' });
    expect(view.muscles.map((row) => row.muscle)).toContain('Not set');
    expect(view.muscles).toHaveLength(12);
    expect(view.muscles.slice(0, 4).map((row) => row.muscle)).toEqual([
      'Back',
      'Chest',
      'Shoulders',
      'Not set',
    ]);

    const zero = boardLoad();
    zero.byMuscle['Not set'] = 0;
    const zeroView = buildTrainingLoadView(zero, { today: '2026-12-24' });
    expect(zeroView.muscles).toHaveLength(11);
    expect(zeroView.muscles.some((row) => row.muscle === 'Not set')).toBe(false);
  });

  it('handles all-zero weeks and never judges volume', () => {
    const empty = boardLoad({
      weeks: weekStarts().map((weekStart) => ({
        weekStart,
        sets: 0,
        hardSets: 0,
      })),
      thisWeek: { weekStart: '2026-12-21', sets: 0, hardSets: 0 },
      averageSetsPerWeek: 0,
      totalSets: 0,
      totalHardSets: 0,
      hardSetShare: 0,
      weeksTrained: 0,
      trainedWeeks: Array.from({ length: 52 }, () => false),
      setsPerWeekYear: 0,
      byMuscle: {
        Chest: 0,
        Back: 0,
        Shoulders: 0,
        Biceps: 0,
        Triceps: 0,
        Forearms: 0,
        Quads: 0,
        Hamstrings: 0,
        Hips: 0,
        Calves: 0,
        Abs: 0,
      },
    });
    const view = buildTrainingLoadView(empty, { today: '2026-12-24' });
    expect(view.averageText).toBe('0');
    expect(view.hardPercent).toBe(0);
    expect(view.bars.every((bar) => bar.h === 0 && bar.hh === 0)).toBe(true);
    expect(view.muscles).toHaveLength(11);
    expect(view.muscles.every((row) => row.widthPercent === 0)).toBe(true);
    expect(view.weeksAria).toBe('Trained in 0 of the last 52 weeks');
    expect(JSON.stringify(view)).not.toMatch(/\b(low|warning|recommend|should)\b/i);
  });
});
