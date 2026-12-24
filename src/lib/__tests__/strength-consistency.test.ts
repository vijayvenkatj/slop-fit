import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { parseStrengthCSV } from '../strength/parse';
import { summarizeStrength } from '../strength/score';
import {
  buildTrainingConsistency,
  type TrainingConsistencyOptions,
} from '../strength/load';
import {
  buildTrainingConsistencyView,
  formatConsistencyRange,
} from '../strength/loadView';
import type { LiftKind, LiftSession } from '../strength/types';

function makeSession(overrides: Partial<LiftSession> = {}): LiftSession {
  return {
    exercise: 'Bench Press (Barbell)',
    workout: '2026-12-23T08:00',
    date: '2026-12-23',
    kind: 'weight',
    score: 91,
    weightKg: 70,
    reps: 9,
    seconds: null,
    sets: 3,
    hardSets: 1,
    bodyKg: null,
    ...overrides,
  };
}

function sessionOn(
  date: string,
  index = 0,
  overrides: Partial<LiftSession> = {},
): LiftSession {
  return makeSession({
    workout: `${date}T0${8 + index}:00`,
    date,
    ...overrides,
  });
}

function consistency(
  sessions: LiftSession[],
  options: TrainingConsistencyOptions = {},
) {
  return buildTrainingConsistency(sessions, {
    anchor: '2026-12-23',
    firstWorkout: '2026-10-01',
    ...options,
  })!;
}

describe('training consistency logic (X11)', () => {
  const sessions: LiftSession[] = [
    // Before the previous 4-week block.
    sessionOn('2026-10-25'),
    // Previous 4 weeks: 26 Oct – 22 Nov 2026.
    sessionOn('2026-10-26'),
    sessionOn('2026-10-27'),
    sessionOn('2026-11-09'),
    // Last 4 complete weeks: 23 Nov – 20 Dec 2026.
    sessionOn('2026-11-23', 0),
    sessionOn('2026-11-23', 1, {
      exercise: 'Squat (Barbell)',
      workout: '2026-11-23T18:00',
      kind: 'weight',
      score: null,
      weightKg: null,
      reps: null,
    }),
    sessionOn('2026-11-24'),
    sessionOn('2026-12-02'),
    // Four score kinds and a missing score on the same local date.
    sessionOn('2026-12-12', 0, {
      exercise: 'Pull Up (Weighted)',
      workout: '2026-12-12T07:00',
      kind: 'added',
      score: 40.5,
      weightKg: 20,
      reps: 6,
      bodyKg: 82.6,
    }),
    sessionOn('2026-12-12', 1, {
      exercise: 'Pull Up',
      workout: '2026-12-12T07:30',
      kind: 'reps',
      score: 12,
      weightKg: null,
      reps: 12,
    }),
    sessionOn('2026-12-12', 2, {
      exercise: 'Plank',
      workout: '2026-12-12T07:45',
      kind: 'time',
      score: 75,
      weightKg: null,
      reps: null,
      seconds: 75,
    }),
    sessionOn('2026-12-12', 3, {
      score: null,
      weightKg: null,
      reps: null,
    }),
    // Not working sessions or outside history must not count.
    sessionOn('2026-12-05', 0, { sets: 0, hardSets: 0 }),
    sessionOn('2026-12-06', 0, { exercise: 'Warm Up' }),
    sessionOn('2026-12-14', 0, { exercise: 'Stretching' }),
    sessionOn('2026-12-14', 1),
    // Anchor week: 21–27 Dec, separate from the complete blocks.
    sessionOn('2026-12-21', 0),
    sessionOn('2026-12-23', 0),
    sessionOn('2026-12-23', 1, { exercise: 'Squat (Barbell)' }),
    sessionOn('2026-12-24', 0), // after the anchor/workout file cutoff
  ];

  it('deduplicates by local date, counts working and unscored sessions, and anchors to the latest imported workout', () => {
    const model = consistency(sessions);
    expect(model.anchor).toBe('2026-12-23');
    expect(model.anchorWeek.weekStart).toBe('2026-12-21');
    expect(model.anchorWeek.weekEnd).toBe('2026-12-27');
    expect(model.last4Start).toBe('2026-11-23');
    expect(model.last4End).toBe('2026-12-20');
    expect(model.previous4Start).toBe('2026-10-26');
    expect(model.previous4End).toBe('2026-11-22');
    expect(model.last4.map((week) => week.weekStart)).toEqual([
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);
    expect(model.previous4.map((week) => week.weekStart)).toEqual([
      '2026-10-26',
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
    ]);
    expect(model.last4.map((week) => week.trainedDays)).toEqual([2, 1, 1, 1]);
    expect(model.previous4.map((week) => week.trainedDays)).toEqual([2, 0, 1, 0]);
    expect(model.last4TrainedDays).toBe(5);
    expect(model.previous4TrainedDays).toBe(3);
    expect(model.anchorWeek.trainedDays).toBe(2);
    expect(model.canCompare).toBe(true);
    expect(model.last4FullyInHistory).toBe(true);
    expect(model.previous4FullyInHistory).toBe(true);
    expect(
      model.last4.flatMap((week) => week.days).filter((day) => day.trained).map((day) => day.date),
    ).toEqual([
      '2026-11-23',
      '2026-11-24',
      '2026-12-02',
      '2026-12-12',
      '2026-12-14',
    ]);
    expect(model.anchorWeek.days.map((day) => day.inHistory)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(model.anchorWeek.days.map((day) => day.trained)).toEqual([
      true,
      false,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('builds the view with ranges, absolute counts, day labels and a neutral comparison', () => {
    const model = consistency(sessions);
    const view = buildTrainingConsistencyView(model, { today: '2026-12-24' });
    expect(view.title).toBe('Training days');
    expect(view.subtitle).toBe('Each day with a working set counts once.');
    expect(view.dayLabels).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(view.thisWeek.heading).toBe('This week so far');
    expect(view.thisWeek.rangeLabel).toBe('21 Dec – 23 Dec 2026');
    expect(view.thisWeek.countValue).toBe('2');
    expect(view.thisWeek.countLabel).toBe('training days');
    expect(view.thisWeek.countText).toBe('2 training days');
    expect(view.thisWeek.aria).toContain('Monday, Wednesday');
    expect(view.thisWeek.rows).toHaveLength(1);
    expect(view.thisWeek.rows[0].label).toBe('21 Dec');
    expect(view.thisWeek.rows[0].cells.map((cell) => cell.trained)).toEqual([
      true,
      false,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(view.thisWeek.rows[0].cells.map((cell) => cell.outside)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);

    expect(view.last4.heading).toBe('Last 4 complete weeks');
    expect(view.last4.rangeLabel).toBe('23 Nov – 20 Dec 2026');
    expect(view.last4.countValue).toBe('5');
    expect(view.last4.countLabel).toBe('training days');
    expect(view.last4.countText).toBe('5 training days');
    expect(view.last4.rows.map((row) => row.label)).toEqual([
      '23 Nov',
      '30 Nov',
      '7 Dec',
      '14 Dec',
    ]);
    expect(view.last4.rows.map((row) => row.cells.filter((cell) => cell.trained).length)).toEqual([
      2, 1, 1, 1,
    ]);
    expect(view.last4.aria).toContain(
      'Last 4 complete weeks, 23 Nov – 20 Dec 2026. 5 training days.',
    );
    expect(view.last4.aria).toContain('Week of 23 Nov: Monday, Tuesday');
    expect(view.last4.aria).toContain('Week of 7 Dec: Saturday');
    expect(view.last4.aria).toContain('Week of 14 Dec: Monday');
    expect(view.note).toBeNull();
    expect(view.comparison).toEqual({
      previousLabel: 'Previous 4 weeks · 26 Oct – 22 Nov 2026',
      previousCountText: '3 training days',
      deltaLine: '2 more training days than the previous 4 weeks.',
    });
    expect(view.aria).toContain('5 training days in the last 4 complete weeks');
    expect(JSON.stringify(view)).not.toMatch(
      /\b(low|missed|streak|should|recommend|warning|better|worse|volume)\b/i,
    );

    const oldFileView = buildTrainingConsistencyView(model, { today: '2027-01-04' });
    expect(oldFileView.thisWeek.heading).toBe('Week of 21 Dec');
    expect(oldFileView.comparison?.deltaLine).toBe(
      '2 more training days than the previous 4 weeks.',
    );
  });

  it('never compares incomplete history blocks and leaves days outside the file neutral', () => {
    const partial = consistency(
      [
        sessionOn('2026-12-02'),
        sessionOn('2026-12-14'),
        sessionOn('2026-12-21'),
      ],
      { firstWorkout: '2026-12-02' },
    );
    expect(partial.canCompare).toBe(false);
    expect(partial.last4FullyInHistory).toBe(false);
    expect(partial.last4InHistoryDays).toBe(19);
    expect(partial.last4TrainedDays).toBe(2);
    expect(partial.anchorWeek.trainedDays).toBe(1);
    const partialView = buildTrainingConsistencyView(partial, { today: '2026-12-24' });
    expect(partialView.comparison).toBeNull();
    expect(partialView.last4.countValue).toBe('2');
    expect(partialView.last4.countLabel).toBe(
      'training days in the days covered by your file',
    );
    expect(partialView.last4.countText).toBe(
      '2 training days in the days covered by your file',
    );
    expect(partialView.note).toContain('Your file starts 2 Dec 2026');
    expect(partialView.last4.rows[0].cells.every((cell) => cell.outside)).toBe(true);
    expect(partialView.last4.rows[1].cells[0].outside).toBe(true);
    expect(partialView.last4.rows[1].cells[1].outside).toBe(true);
    expect(partialView.last4.rows[1].cells[2].outside).toBe(false);
    expect(partialView.last4.rows[1].cells[2].trained).toBe(true);
    expect(JSON.stringify(partialView)).not.toMatch(/\b(low|missed|streak|should|recommend|warning|better|worse)\b/i);

    const fullBlockOnly = consistency(
      [sessionOn('2026-11-23'), sessionOn('2026-12-14')],
      { firstWorkout: '2026-11-23' },
    );
    expect(fullBlockOnly.last4FullyInHistory).toBe(true);
    expect(fullBlockOnly.previous4FullyInHistory).toBe(false);
    expect(fullBlockOnly.canCompare).toBe(false);
    const fullBlockView = buildTrainingConsistencyView(fullBlockOnly, { today: '2026-12-24' });
    expect(fullBlockView.last4.countText).toBe('2 training days');
    expect(fullBlockView.comparison).toBeNull();
    expect(fullBlockView.note).toContain('not 8 full weeks to compare');
  });

  it('handles a file with no complete weeks, partial anchor week and no workouts at all', () => {
    const fresh = consistency(
      [sessionOn('2026-12-22')],
      { firstWorkout: '2026-12-22' },
    );
    expect(fresh.last4InHistoryDays).toBe(0);
    expect(fresh.last4FullyInHistory).toBe(false);
    expect(fresh.canCompare).toBe(false);
    expect(fresh.anchorWeek.trainedDays).toBe(1);
    const freshView = buildTrainingConsistencyView(fresh, { today: '2026-12-23' });
    expect(freshView.thisWeek.countValue).toBe('1');
    expect(freshView.thisWeek.countLabel).toBe('training day');
    expect(freshView.thisWeek.countText).toBe('1 training day');
    expect(freshView.last4.countValue).toBeNull();
    expect(freshView.last4.countLabel).toBeNull();
    expect(freshView.last4.countText).toBe('No complete weeks in your file');
    expect(freshView.comparison).toBeNull();
    expect(freshView.note).toContain('Your file starts 22 Dec 2026');
    expect(freshView.thisWeek.rows[0].cells.map((cell) => cell.outside)).toEqual([
      true,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);

    const emptyModel = buildTrainingConsistency([], {
      anchor: '2026-12-23',
      firstWorkout: '2026-12-23',
    })!;
    expect(emptyModel.last4TrainedDays).toBe(0);
    expect(emptyModel.anchorWeek.trainedDays).toBe(0);
    const emptyView = buildTrainingConsistencyView(emptyModel, { today: '2026-12-23' });
    expect(emptyView.thisWeek.countValue).toBeNull();
    expect(emptyView.thisWeek.countLabel).toBeNull();
    expect(emptyView.thisWeek.countText).toBe('No training days');
    expect(emptyView.last4.countValue).toBeNull();
    expect(emptyView.last4.countLabel).toBeNull();
    expect(emptyView.last4.countText).toBe('No complete weeks in your file');
    expect(emptyView.comparison).toBeNull();
    expect(buildTrainingConsistency([])).toBeNull();

    const sameDays = consistency(
      [
        sessionOn('2026-12-21', 0),
        sessionOn('2026-12-21', 1, { exercise: 'Squat (Barbell)' }),
      ],
      { firstWorkout: '2026-12-21' },
    );
    expect(sameDays.anchorWeek.trainedDays).toBe(1);
    const anchorCutoff = consistency(
      [sessionOn('2026-12-21')],
      { firstWorkout: '2026-12-21', anchor: '2026-12-22' },
    );
    expect(anchorCutoff.canCompare).toBe(false);
    expect(anchorCutoff.anchorWeek.trainedDays).toBe(1);
  });

  it('formats clear ranges with the year once or on both ends across years', () => {
    expect(formatConsistencyRange('2026-11-23', '2026-12-20')).toBe(
      '23 Nov – 20 Dec 2026',
    );
    expect(formatConsistencyRange('2026-12-28', '2027-01-24')).toBe(
      '28 Dec 2026 – 24 Jan 2027',
    );
    expect(formatConsistencyRange('2025-12-29', '2026-01-04')).toBe(
      '29 Dec 2025 – 4 Jan 2026',
    );
  });
});

const REAL_CSV = join(__dirname, '../../../.verify/v4/workout_data.csv');
const hasRealCsv = existsSync(REAL_CSV);
const itReal = hasRealCsv ? it : it.skip;

describe('real workout file training consistency (X11)', () => {
  const parsed = hasRealCsv ? parseStrengthCSV(readFileSync(REAL_CSV, 'utf8')) : null;
  const summary = parsed ? summarizeStrength(parsed.sets, 82.6) : null;

  itReal('matches the independent day counts for the owner file', () => {
    const model = buildTrainingConsistency(summary!.sessions, {
      anchor: '2026-12-23',
      firstWorkout: '2023-05-14',
    })!;
    expect(model.canCompare).toBe(true);
    expect(model.last4TrainedDays).toBe(15);
    expect(model.previous4TrainedDays).toBe(14);
    expect(model.anchorWeek.trainedDays).toBe(1);
    expect(model.last4.map((week) => week.trainedDays)).toEqual([5, 5, 1, 4]);
    expect(model.previous4.map((week) => week.trainedDays)).toEqual([4, 4, 2, 4]);
    expect(model.last4TrainedDays - model.previous4TrainedDays).toBe(1);
    const view = buildTrainingConsistencyView(model, { today: '2026-12-24' });
    expect(view.last4.rangeLabel).toBe('23 Nov – 20 Dec 2026');
    expect(view.comparison?.previousLabel).toBe(
      'Previous 4 weeks · 26 Oct – 22 Nov 2026',
    );
    expect(view.comparison?.deltaLine).toBe(
      '1 more training day than the previous 4 weeks.',
    );
    expect(view.thisWeek.heading).toBe('This week so far');
    expect(view.thisWeek.countValue).toBe('1');
    expect(view.thisWeek.countLabel).toBe('training day');
    expect(view.thisWeek.countText).toBe('1 training day');
    expect(view.subtitle).toBe('Each day with a working set counts once.');
  });
});

describe('training count display (X11)', () => {
  it('shows the number once beside its label for zero, one, many and partial history', () => {
    const many = buildTrainingConsistencyView(consistency([
      sessionOn('2026-12-21'),
      sessionOn('2026-12-22'),
      sessionOn('2026-12-23'),
    ]), { today: '2026-12-24' });
    expect(many.thisWeek.countValue).toBe('3');
    expect(many.thisWeek.countLabel).toBe('training days');
    expect(many.thisWeek.countLabel).not.toMatch(/\d/);
    expect(many.thisWeek.countText).toBe('3 training days');

    const single = buildTrainingConsistencyView(consistency([sessionOn('2026-12-23')]), {
      today: '2026-12-24',
    });
    expect(single.thisWeek.countValue).toBe('1');
    expect(single.thisWeek.countLabel).toBe('training day');
    expect(single.thisWeek.countLabel).not.toMatch(/\d/);

    const zero = buildTrainingConsistencyView(
      buildTrainingConsistency([], { anchor: '2026-12-23', firstWorkout: '2026-12-23' })!,
      { today: '2026-12-23' },
    );
    expect(zero.thisWeek.countValue).toBeNull();
    expect(zero.thisWeek.countLabel).toBeNull();
    expect(zero.thisWeek.countText).toBe('No training days');

    const partial = buildTrainingConsistencyView(
      consistency([sessionOn('2026-12-02'), sessionOn('2026-12-14')], {
        firstWorkout: '2026-12-02',
      }),
      { today: '2026-12-24' },
    );
    expect(partial.last4.countValue).toBe('2');
    expect(partial.last4.countLabel).toBe(
      'training days in the days covered by your file',
    );
    expect(partial.last4.countLabel).not.toMatch(/\d/);
  });
});
