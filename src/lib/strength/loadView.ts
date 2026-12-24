import {
  formatDateWithYear,
  formatShortDate,
  parseDateKey,
  startOfWeekKey,
} from '../dates';
import type { TrainingConsistency, TrainingLoad, TrainingWeek } from './load';
import { MUSCLE_NAMES } from './muscles';

export const LOAD_CHART_WIDTH = 318;
export const LOAD_CHART_HEIGHT = 156;
export const LOAD_CHART_BASE = 134;
export const LOAD_CHART_MAX_HEIGHT = 104;
export const LOAD_BAR_WIDTH = 17;
export const WEEK_TICKS_WIDTH = 318;
export const WEEK_TICKS_HEIGHT = 28;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** One-decimal rounding with halfway ties going to the even digit. */
export function roundHalfEven1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const scaled = Math.abs(value) * 10;
  const floor = Math.floor(scaled);
  const fraction = scaled - floor;
  const rounded =
    Math.abs(fraction - 0.5) <= 1e-9
      ? floor % 2 === 0
        ? floor
        : floor + 1
      : Math.round(scaled);
  const result = (sign * rounded) / 10;
  return Object.is(result, -0) ? 0 : result;
}

/** Muscle averages show one decimal, with exact .05 ties rounded to even. */
export function formatSetsPerWeek(value: number): string {
  return roundHalfEven1(value).toFixed(1);
}

export interface TrainingLoadBar {
  weekStart: string;
  sets: number;
  hardSets: number;
  x: number;
  cx: number;
  y: number;
  h: number;
  hy: number;
  hh: number;
  ty: number;
  valueText: string;
}

export interface TrainingLoadMuscleRow {
  muscle: string;
  value: number;
  valueText: string;
  widthPercent: number;
  aria: string;
}

export interface TrainingLoadView {
  averageText: string;
  yearAverageLine: string;
  hardPercent: number;
  hardLine: string;
  bars: TrainingLoadBar[];
  leftLabel: string;
  rightLabel: string;
  chartAria: string;
  trainedOnPath: string;
  trainedOffPath: string;
  weeksTrainedText: string;
  weeksAria: string;
  muscles: TrainingLoadMuscleRow[];
}

export interface TrainingLoadViewOptions {
  today?: string;
}

/** Path for the 52-week trained tick bar; true weeks are lit, false weeks stay quiet. */
export function trainedWeekPaths(trained: readonly boolean[]): {
  on: string;
  off: string;
} {
  const n = 52;
  let on = '';
  let off = '';
  for (let i = 0; i < n; i++) {
    const x = (2 + (i * (WEEK_TICKS_WIDTH - 4)) / (n - 1)).toFixed(1);
    const seg = `M${x} 4V24`;
    if (trained[i]) on += seg;
    else off += seg;
  }
  return { on, off };
}

export function buildTrainingLoadView(
  load: TrainingLoad,
  options: TrainingLoadViewOptions = {},
): TrainingLoadView {
  const today = options.today ?? load.anchor;
  const isCurrentWeek = load.thisWeek.weekStart === startOfWeekKey(today);
  const rightLabel = isCurrentWeek
    ? 'This week'
    : formatShortDate(load.thisWeek.weekStart);
  const leftLabel = formatShortDate(load.weeks[0]?.weekStart ?? load.thisWeek.weekStart);

  const weekRows = [...load.weeks, load.thisWeek];
  const maxSets = Math.max(1, ...weekRows.map((week) => week.sets));
  const scale = LOAD_CHART_MAX_HEIGHT / maxSets;
  const spacing = (LOAD_CHART_WIDTH - LOAD_BAR_WIDTH) / Math.max(1, weekRows.length - 1);
  const bars: TrainingLoadBar[] = weekRows.map((week, index) => {
    const x = round1(index * spacing);
    const h = round1(week.sets * scale);
    const hh = round1(week.hardSets * scale);
    return {
      weekStart: week.weekStart,
      sets: week.sets,
      hardSets: week.hardSets,
      x,
      cx: round1(x + LOAD_BAR_WIDTH / 2),
      y: round1(LOAD_CHART_BASE - week.sets * scale),
      h,
      hy: round1(LOAD_CHART_BASE - week.hardSets * scale),
      hh,
      ty: round1(LOAD_CHART_BASE - week.sets * scale - 5),
      valueText: String(week.sets),
    };
  });

  const averageText = String(Math.round(load.averageSetsPerWeek));
  const yearAverageText = String(Math.round(load.setsPerWeekYear));
  const yearAverageLine = `12-week average. ${yearAverageText} a week over the last year.`;
  const hardPercent = Math.round(load.hardSetShare * 100);
  const hardLine = `${hardPercent}% of your sets were hard sets.`;
  const chartAria = `Working sets for the last 12 weeks and ${
    isCurrentWeek ? 'this week' : `the week of ${formatShortDate(load.thisWeek.weekStart)}`
  }. ${hardPercent}% were to failure or RPE 9 and up`;

  const trained = trainedWeekPaths(load.trainedWeeks);
  const weeksTrainedText = String(load.weeksTrained);
  const weeksAria = `Trained in ${load.weeksTrained} of the last 52 weeks`;

  const muscleNames: string[] = [...MUSCLE_NAMES];
  if (
    Object.prototype.hasOwnProperty.call(load.byMuscle, 'Not set') &&
    (load.byMuscle['Not set'] ?? 0) > 0
  ) {
    muscleNames.push('Not set');
  }
  const ordered = muscleNames
    .map((muscle) => ({ muscle, value: load.byMuscle[muscle] ?? 0 }))
    .sort((a, b) => b.value - a.value);
  const maxMuscle = ordered.reduce((max, row) => Math.max(max, row.value), 0);
  const maxDisplayed = roundHalfEven1(maxMuscle);
  const muscles: TrainingLoadMuscleRow[] = ordered.map((row) => {
    const valueText = formatSetsPerWeek(row.value);
    const widthPercent =
      maxDisplayed > 0
        ? Math.round((roundHalfEven1(row.value) / maxDisplayed) * 100)
        : 0;
    return {
      muscle: row.muscle,
      value: row.value,
      valueText,
      widthPercent,
      aria: `${row.muscle}, ${valueText} sets a week`,
    };
  });

  return {
    averageText,
    yearAverageLine,
    hardPercent,
    hardLine,
    bars,
    leftLabel,
    rightLabel,
    chartAria,
    trainedOnPath: trained.on,
    trainedOffPath: trained.off,
    weeksTrainedText,
    weeksAria,
    muscles,
  };
}

export const CONSISTENCY_DAY_LABELS = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
] as const;

const CONSISTENCY_WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export interface ConsistencyCellView {
  trained: boolean;
  outside: boolean;
}

export interface ConsistencyRowView {
  weekStart: string;
  label: string;
  cells: ConsistencyCellView[];
}

export interface ConsistencySectionView {
  heading: string;
  rangeLabel: string;
  countValue: string | null;
  /** Words after the number; null when there is no number to show. */
  countLabel: string | null;
  countText: string;
  rows: ConsistencyRowView[];
  aria: string;
}

export interface ConsistencyComparisonView {
  previousLabel: string;
  previousCountText: string;
  deltaLine: string;
}

export interface TrainingConsistencyView {
  title: string;
  subtitle: string;
  dayLabels: string[];
  thisWeek: ConsistencySectionView;
  last4: ConsistencySectionView;
  note: string | null;
  comparison: ConsistencyComparisonView | null;
  aria: string;
}

export interface TrainingConsistencyViewOptions {
  today?: string;
}

function dayCountText(days: number): string {
  return `${days} training ${days === 1 ? 'day' : 'days'}`;
}

function dayCountLabel(days: number): string {
  return `training ${days === 1 ? 'day' : 'days'}`;
}

/** Clear date range; the year appears once when both ends share it. */
export function formatConsistencyRange(start: string, end: string): string {
  const a = parseDateKey(start);
  const b = parseDateKey(end);
  if (a.getFullYear() === b.getFullYear()) {
    return `${formatShortDate(start)} – ${formatDateWithYear(end)}`;
  }
  return `${formatDateWithYear(start)} – ${formatDateWithYear(end)}`;
}

function consistencyRows(weeks: readonly TrainingWeek[]): ConsistencyRowView[] {
  return weeks.map((week) => ({
    weekStart: week.weekStart,
    label: formatShortDate(week.weekStart),
    cells: week.days.map((day) => ({
      trained: day.trained,
      outside: !day.inHistory,
    })),
  }));
}

function spokenWeek(week: TrainingWeek): string {
  const names = week.days
    .filter((day) => day.trained)
    .map((day) => CONSISTENCY_WEEKDAYS[day.weekday]);
  const label = `Week of ${formatShortDate(week.weekStart)}`;
  if (names.length === 0) return `${label}: no training days`;
  return `${label}: ${names.join(', ')}`;
}

export function buildTrainingConsistencyView(
  consistency: TrainingConsistency,
  options: TrainingConsistencyViewOptions = {},
): TrainingConsistencyView {
  const today = options.today ?? consistency.anchor;
  const anchorWeek = consistency.anchorWeek;
  const isCurrentWeek = anchorWeek.weekStart === startOfWeekKey(today);
  const thisHeading = isCurrentWeek
    ? 'This week so far'
    : `Week of ${formatShortDate(anchorWeek.weekStart)}`;
  const thisRange = formatConsistencyRange(
    anchorWeek.weekStart,
    consistency.anchor,
  );
  const thisDays = anchorWeek.trainedDays;
  const thisNames = anchorWeek.days
    .filter((day) => day.trained)
    .map((day) => CONSISTENCY_WEEKDAYS[day.weekday]);
  const thisWeek: ConsistencySectionView = {
    heading: thisHeading,
    rangeLabel: thisRange,
    countValue: thisDays > 0 ? String(thisDays) : null,
    countLabel: thisDays > 0 ? dayCountLabel(thisDays) : null,
    countText:
      thisDays > 0
        ? dayCountText(thisDays)
        : 'No training days',
    rows: consistencyRows([anchorWeek]),
    aria: `${thisHeading}, ${thisRange}. ${
      thisDays > 0
        ? `${dayCountText(thisDays)}: ${thisNames.join(', ')}.`
        : 'No training days.'
    }`,
  };

  const last4Range = formatConsistencyRange(
    consistency.last4Start,
    consistency.last4End,
  );
  const coveredLast4Weeks = consistency.last4.filter(
    (week) => week.fullyInHistory,
  ).length;
  const noCompleteWeeks = coveredLast4Weeks === 0;
  const last4CountValue = noCompleteWeeks
    ? null
    : String(consistency.last4TrainedDays);
  const last4CountText = noCompleteWeeks
    ? 'No complete weeks in your file'
    : consistency.last4FullyInHistory
      ? dayCountText(consistency.last4TrainedDays)
      : `${dayCountText(consistency.last4TrainedDays)} in the days covered by your file`;
  const last4CountLabel = noCompleteWeeks
    ? null
    : consistency.last4FullyInHistory
      ? dayCountLabel(consistency.last4TrainedDays)
      : `${dayCountLabel(consistency.last4TrainedDays)} in the days covered by your file`;
  const historyLabel = formatDateWithYear(consistency.historyStart);
  let note: string | null = null;
  if (!consistency.last4FullyInHistory) {
    note = `Your file starts ${historyLabel}; earlier days are left blank and there are not 8 full weeks to compare.`;
  } else if (!consistency.canCompare) {
    note = `Your file starts ${historyLabel}, so there are not 8 full weeks to compare.`;
  }
  const last4: ConsistencySectionView = {
    heading: 'Last 4 complete weeks',
    rangeLabel: last4Range,
    countValue: last4CountValue,
    countLabel: last4CountLabel,
    countText: last4CountText,
    rows: consistencyRows(consistency.last4),
    aria: `Last 4 complete weeks, ${last4Range}. ${
      noCompleteWeeks
        ? 'No complete weeks in the file.'
        : consistency.last4FullyInHistory
          ? `${dayCountText(consistency.last4TrainedDays)}.`
          : `${dayCountText(consistency.last4TrainedDays)} in the days covered by the file.`
    } ${consistency.last4.map(spokenWeek).join('. ')}.${
      note ? ` ${note}` : ''
    }`,
  };

  let comparison: ConsistencyComparisonView | null = null;
  if (consistency.canCompare) {
    const previousRange = formatConsistencyRange(
      consistency.previous4Start,
      consistency.previous4End,
    );
    const previousDays = consistency.previous4TrainedDays;
    const diff = consistency.last4TrainedDays - previousDays;
    const deltaLine =
      diff > 0
        ? `${diff} more training ${diff === 1 ? 'day' : 'days'} than the previous 4 weeks.`
        : diff < 0
          ? `${Math.abs(diff)} fewer training ${Math.abs(diff) === 1 ? 'day' : 'days'} than the previous 4 weeks.`
          : 'The same number of training days as the previous 4 weeks.';
    comparison = {
      previousLabel: `Previous 4 weeks · ${previousRange}`,
      previousCountText: dayCountText(previousDays),
      deltaLine,
    };
  }

  return {
    title: 'Training days',
    subtitle: 'Each day with a working set counts once.',
    dayLabels: [...CONSISTENCY_DAY_LABELS],
    thisWeek,
    last4,
    note,
    comparison,
    aria: `Training days. ${consistency.canCompare ? `${dayCountText(consistency.last4TrainedDays)} in the last 4 complete weeks, ${dayCountText(consistency.previous4TrainedDays)} in the previous 4 weeks. ${comparison?.deltaLine ?? ''}` : last4.aria}`.trim(),
  };
}
