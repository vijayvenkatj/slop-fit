import {
  addDaysKey,
  daysBetween,
  formatDateWithYear,
  formatShortDate,
  MONTHS,
  MONTHS_LONG,
  parseDateKey,
} from '../dates';
import { buildTrendSeries, trendOnDate, type TrendPoint } from '../coach/trend';
import { kgToDisplay, type WeightDisplayUnit, type WeightEntry } from '../weight';
import { lineValueOnDate, rangeStartDate, strengthIndexLine, strengthStartLine } from './line';
import {
  analyzeStrength,
  comparisonModeFor,
  earliestWorkoutDate,
  firstComparisonDate,
  type LiftMetrics,
} from './metrics';
import {
  buildStrengthWeightSentence,
  type StrengthWeightSentence,
} from './sentence';
import type {
  LiftChangeDirection,
  LiftKind,
  LiftPreferences,
  LiftSession,
  StrengthComparisonMode,
  StrengthLinePoint,
  StrengthRange,
  StrengthDirection,
  WeightDirection,
} from './types';
import {
  formatAxisDisplay,
  formatHalfDisplay,
  formatLoggedDisplay,
  formatMonthYear,
  formatScoreValue,
  headlineShortName,
  roundedPercentPoints,
  splitExerciseName,
  summarizeStoredSessions,
} from './view';

export const TRANSFORM_WIDTH = 318;
export const TRANSFORM_HEIGHT = 332;
export const TRANSFORM_AXIS_Y = 328;
export const TRANSFORM_SHADE_HEIGHT = 312;
export const TRANSFORM_NO_WEIGHT_HEIGHT = 180;
export const TRANSFORM_NO_WEIGHT_AXIS_Y = 176;
export const TRANSFORM_PLOT_LEFT = 2;
export const TRANSFORM_PLOT_WIDTH = 282;
export const TRANSFORM_PLOT_RIGHT = 284;
export const TRANSFORM_GRID_RIGHT = 286;
export const TRANSFORM_STRENGTH_TOP = 52;
export const TRANSFORM_STRENGTH_BOTTOM = 140;
export const TRANSFORM_STRENGTH_SPAN = 88;
export const TRANSFORM_WEIGHT_TOP = 224;
export const TRANSFORM_WEIGHT_BOTTOM = 294;
export const TRANSFORM_WEIGHT_SPAN = 70;
export const THEN_NOW_TICKS = 44;
export const THEN_NOW_WIDTH = 318;
export const THEN_NOW_HEIGHT = 16;
export const THEN_NOW_Y1 = 2;
export const THEN_NOW_Y2 = 14;

function f1(value: number): string {
  return value.toFixed(1);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function formatSignedWholePercent(value: number): string {
  const points = roundedPercentPoints(value);
  if (points === 0) return '0%';
  return `${points > 0 ? '+' : '−'}${Math.abs(points)}%`;
}

function strengthPercentText(value: number): string {
  const points = roundedPercentPoints(value);
  if (points === 0) return 'level';
  return `${points > 0 ? 'up' : 'down'} ${Math.abs(points)}%`;
}

function rangeSubtitleSuffix(
  range: StrengthRange,
  firstLineDate: string,
  comparison: StrengthComparisonMode,
): string {
  if (comparison === 'start' && range === '1Y') return 'since you started';
  if (range === '3M') return 'in 3 months';
  if (range === '1Y') return 'in a year';
  return `since ${formatMonthYear(firstLineDate)}`;
}

function rangeAriaSuffix(
  range: StrengthRange,
  firstLineDate: string,
  comparison: StrengthComparisonMode,
): string {
  if (comparison === 'start' && range === '1Y') return 'since you started';
  if (range === '3M') return 'over the last 3 months';
  if (range === '1Y') return 'over the last year';
  return `since ${formatMonthYear(firstLineDate)}`;
}

function formatBodyWeight(kg: number, unit: WeightDisplayUnit): string {
  return `${kgToDisplay(kg, unit).toFixed(1)} ${unit}`;
}

function formatDayMonthLong(date: string): string {
  const d = parseDateKey(date);
  return `${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`;
}

function axisLabel(date: string, longSpan: boolean): string {
  const d = parseDateKey(date);
  return longSpan ? `${MONTHS[d.getMonth()]} ${d.getFullYear()}` : MONTHS[d.getMonth()];
}

export interface StrengthWeightGridLine {
  y: number;
  labelY: number;
  label: string;
}

export interface StrengthWeightShadeRect {
  x: number;
  width: number;
}

export interface StrengthWeightFirstWeighLabel {
  x: number;
  y: number;
  anchor: 'start' | 'end';
  text: string;
}

export interface StrengthWeightAxisLabel {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  label: string;
}

export interface StrengthWeightChartModel {
  width: number;
  height: number;
  axisY: number;
  shadeRects: StrengthWeightShadeRect[];
  strength: {
    title: string;
    subtitle: string;
    grid: StrengthWeightGridLine[];
    path: string;
  };
  weight: {
    title: string;
    subtitle: string;
    grid: StrengthWeightGridLine[];
    path: string;
    firstWeighLabel: StrengthWeightFirstWeighLabel | null;
  } | null;
  xLabels: StrengthWeightAxisLabel[];
  aria: string;
}

export interface StrengthWeightThenNowRow {
  exercise: string;
  name: string;
  since: string;
  fromText: string;
  toText: string;
  greyPath: string;
  emberPath: string;
  aria: string;
}

export interface StrengthWeightSentenceView {
  title: string;
  body: string;
  breakdown: string;
  aria: string;
}

export interface StrengthWeightView {
  anchor: string;
  range: StrengthRange;
  headlineLifts: string[];
  strengthLine: StrengthLinePoint[];
  chart: StrengthWeightChartModel | null;
  hasWeights: boolean;
  sentence: StrengthWeightSentenceView | null;
  thenNow: StrengthWeightThenNowRow[];
  weightNowText: string | null;
  logWeightAria: string;
}

export interface StrengthWeightViewInput {
  sessions: readonly LiftSession[];
  prefs: readonly LiftPreferences[];
  anchor: string;
  weights: readonly WeightEntry[];
  firstWorkout?: string | null;
  unit?: WeightDisplayUnit;
}

export interface StrengthWeightViewOptions {
  range: StrengthRange;
  unit?: WeightDisplayUnit;
}

function thenNowFromText(
  kind: LiftKind,
  score: number,
  unit: WeightDisplayUnit,
): string {
  if (kind === 'weight') return formatHalfDisplay(score, unit);
  if (kind === 'added') return `+${formatHalfDisplay(score, unit)}`;
  if (kind === 'reps') return String(Math.round(score));
  return String(Math.round(score));
}

/** Board tick geometry for Then and now: 44 ticks inside 2..316 at y 2..14. */
export function thenNowTickPath(from: number, to: number): string {
  let d = '';
  for (let i = from; i < to; i++) {
    const x = f1(2 + (i * (THEN_NOW_WIDTH - 4)) / (THEN_NOW_TICKS - 1));
    d += `M${x} ${THEN_NOW_Y1}V${THEN_NOW_Y2}`;
  }
  return d;
}

function buildThenNowRow(
  lift: LiftMetrics,
  unit: WeightDisplayUnit,
): StrengthWeightThenNowRow | null {
  if (!lift.first90 || !lift.now) return null;
  const firstScore = lift.first90.score;
  const nowScore = lift.now.score;
  if (
    firstScore === null ||
    nowScore === null ||
    !Number.isFinite(firstScore) ||
    !Number.isFinite(nowScore) ||
    firstScore <= 0 ||
    nowScore <= 0
  ) {
    return null;
  }
  const gained = nowScore > firstScore;
  const greyTicks = gained
    ? clamp(Math.round(THEN_NOW_TICKS * (firstScore / nowScore)), 0, THEN_NOW_TICKS)
    : THEN_NOW_TICKS;
  const greyPath = thenNowTickPath(0, greyTicks);
  const emberPath = gained ? thenNowTickPath(greyTicks, THEN_NOW_TICKS) : '';
  const { name } = splitExerciseName(lift.exercise);
  const fromText = thenNowFromText(lift.kind, firstScore, unit);
  const toText = formatScoreValue(lift.kind, nowScore, unit);
  return {
    exercise: lift.exercise,
    name,
    since: `since ${formatMonthYear(lift.firstDate)}`,
    fromText,
    toText,
    greyPath,
    emberPath,
    aria: `${name} from ${fromText} to ${toText}`,
  };
}

function sentenceBody(
  sentence: StrengthWeightSentence,
  anchor: string,
  unit: WeightDisplayUnit,
): string {
  const first = parseDateKey(sentence.firstSharedDate);
  const now = parseDateKey(anchor);
  const startText =
    first.getFullYear() === now.getFullYear()
      ? formatShortDate(sentence.firstSharedDate)
      : formatDateWithYear(sentence.firstSharedDate);
  const date = startText;
  const amount = `${Math.abs(kgToDisplay(sentence.weightChangeKg, unit)).toFixed(1)} ${unit}`;
  let weightClause: string;
  switch (sentence.weightDirection as WeightDirection) {
    case 'lighter':
      weightClause = `you lost ${amount}`;
      break;
    case 'heavier':
      weightClause = `you gained ${amount}`;
      break;
    default:
      weightClause = 'your weight stayed about the same';
      break;
  }
  let strengthClause: string;
  switch (sentence.strengthDirection as StrengthDirection) {
    case 'stronger':
      strengthClause = 'your main lifts got stronger';
      break;
    case 'weaker':
      strengthClause = 'your main lifts got a bit weaker';
      break;
    default:
      strengthClause = 'your main lifts stayed level';
      break;
  }
  return `Since ${date} ${weightClause} and ${strengthClause}.`;
}

function liftDirectionPhrase(
  exercise: string,
  direction: LiftChangeDirection,
  percent: number,
): string {
  const short = headlineShortName(exercise);
  if (direction === 'level') return `${short} level`;
  return `${short} ${direction === 'up' ? 'up' : 'down'} ${Math.abs(percent)}%`;
}

function sentenceBreakdown(sentence: StrengthWeightSentence): string {
  const parts = sentence.lifts.map((lift) =>
    liftDirectionPhrase(lift.exercise, lift.direction, lift.percent),
  );
  if (parts.length === 0) return '';
  const joined = parts.join(', ');
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`;
}

function buildSentenceView(
  sentence: StrengthWeightSentence | null,
  anchor: string,
  unit: WeightDisplayUnit,
): StrengthWeightSentenceView | null {
  if (!sentence) return null;
  const body = sentenceBody(sentence, anchor, unit);
  const breakdown = sentenceBreakdown(sentence);
  return {
    title: sentence.title,
    body,
    breakdown,
    aria: breakdown ? `${sentence.title}. ${body} ${breakdown}` : `${sentence.title}. ${body}`,
  };
}

function overlapRuns(
  line: readonly StrengthLinePoint[],
  trend: TrendPoint[],
  domainStart: string,
  anchor: string,
): { start: string; end: string }[] {
  const runs: { start: string; end: string }[] = [];
  if (trend.length === 0) return runs;
  let runStart: string | null = null;
  let runEnd: string | null = null;
  let cursor = domainStart;
  while (cursor <= anchor) {
    const shared =
      lineValueOnDate(line, cursor) !== null && trendOnDate(trend, cursor) !== null;
    if (shared) {
      if (runStart === null) runStart = cursor;
      runEnd = cursor;
    } else if (runStart !== null && runEnd !== null) {
      runs.push({ start: runStart, end: runEnd });
      runStart = null;
      runEnd = null;
    }
    cursor = addDaysKey(cursor, 1);
  }
  if (runStart !== null && runEnd !== null) runs.push({ start: runStart, end: runEnd });
  return runs;
}

function buildAxisLabels(
  domainStart: string,
  anchor: string,
  y: number,
): StrengthWeightAxisLabel[] {
  const span = Math.max(1, daysBetween(domainStart, anchor));
  const longSpan = span > 500;
  const fractions = [0, 1 / 3, 2 / 3, 1];
  return fractions.map((fraction, index) => {
    const date = addDaysKey(domainStart, Math.round(span * fraction));
    const x = clamp(
      TRANSFORM_PLOT_LEFT + (daysBetween(domainStart, date) / span) * TRANSFORM_PLOT_WIDTH,
      TRANSFORM_PLOT_LEFT,
      TRANSFORM_PLOT_RIGHT,
    );
    return {
      x: Number(f1(x)),
      y,
      anchor: index === 0 ? 'start' : index === fractions.length - 1 ? 'end' : 'middle',
      label: axisLabel(date, longSpan),
    };
  });
}

export function buildStrengthWeightView(
  input: StrengthWeightViewInput,
  options: StrengthWeightViewOptions,
): StrengthWeightView {
  const { anchor, range } = { anchor: input.anchor, range: options.range };
  const unit = options.unit ?? input.unit ?? 'kg';
  const summary = summarizeStoredSessions(input.sessions);
  const firstWorkout =
    input.firstWorkout !== undefined
      ? input.firstWorkout
      : earliestWorkoutDate(summary.sessions);
  const comparison = comparisonModeFor(firstWorkout, anchor);
  const analysis = analyzeStrength(summary, {
    anchor,
    prefs: input.prefs,
    firstWorkout,
  });
  const sessionsByExercise = analysis.sessionsByExercise;
  const headlineLifts = analysis.headlineLifts;
  const firstCompare = firstWorkout ? firstComparisonDate(firstWorkout) : null;
  const line =
    headlineLifts.length === 0 || comparison === 'waiting'
      ? []
      : comparison === 'start' && range === '1Y'
        ? strengthStartLine({ sessionsByExercise, headlineLifts, anchor, assumeSorted: true })
        : strengthIndexLine({
            sessionsByExercise,
            headlineLifts,
            range,
            anchor,
            assumeSorted: true,
          });

  const rangeLowerBound = rangeStartDate(anchor, range);
  const preAnchorWeights = input.weights
    .filter((weight) => Number.isFinite(weight.kg) && weight.date <= anchor)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const inRangeWeights =
    rangeLowerBound === null
      ? preAnchorWeights
      : preAnchorWeights.filter((weight) => weight.date >= rangeLowerBound);
  const hasWeights = inRangeWeights.length > 0;
  const weightStart = hasWeights ? inRangeWeights[0].date : null;
  // Earlier weigh-ins still smooth the v2 trend, but coverage starts at the first actual in-range weigh-in.
  const trend = hasWeights ? buildTrendSeries(preAnchorWeights, anchor) : [];

  const liftByName = new Map(analysis.lifts.map((lift) => [lift.exercise, lift]));
  const thenNow: StrengthWeightThenNowRow[] = [];
  if (comparison !== 'waiting') {
    for (const exercise of analysis.mainLifts) {
      const lift = liftByName.get(exercise);
      if (!lift) continue;
      const row = buildThenNowRow(lift, unit);
      if (row) thenNow.push(row);
    }
  }

  const sentenceRaw =
    comparison !== 'waiting' && hasWeights && headlineLifts.length > 0
      ? buildStrengthWeightSentence({
          line,
          anchor,
          weights: preAnchorWeights,
          headlineLifts,
          sessionsByExercise,
          weightCoverageStart: weightStart ?? undefined,
        })
      : null;
  const sentence = buildSentenceView(sentenceRaw, anchor, unit);

  const lastWeight = hasWeights ? inRangeWeights[inRangeWeights.length - 1] : null;
  const firstWeight = hasWeights ? inRangeWeights[0] : null;
  const weightNowText = lastWeight
    ? `${formatLoggedDisplay(lastWeight.kg, unit)} ${unit}`
    : null;

  const lineStart = line[0]?.date ?? null;
  const openDomain =
    (comparison === 'start' && range === '1Y') ||
    comparison === 'waiting';
  const fixedStart = openDomain ? null : rangeStartDate(anchor, range);
  let domainStart: string;
  if (fixedStart !== null) {
    domainStart = fixedStart < anchor ? fixedStart : anchor;
  } else {
    const candidates = [lineStart, weightStart].filter(
      (value): value is string => value !== null && value <= anchor,
    );
    domainStart = candidates.length > 0 ? candidates.sort()[0] : anchor;
  }
  const domainEnd = anchor;
  const span = Math.max(1, daysBetween(domainStart, domainEnd));
  const xFor = (date: string): number =>
    TRANSFORM_PLOT_LEFT +
    (clamp(daysBetween(domainStart, date), 0, span) / span) * TRANSFORM_PLOT_WIDTH;

  const lineInDomain = line.filter(
    (point) => point.date >= domainStart && point.date <= domainEnd,
  );
  const lineValues = lineInDomain
    .map((point) => point.value)
    .filter((value): value is number => value !== null && Number.isFinite(value));
  const hasLine = lineValues.length > 0;

  const firstLineDate = lineInDomain.find((point) => point.value !== null)?.date ?? domainStart;
  const lastLineValue = [...lineInDomain]
    .reverse()
    .find((point) => point.value !== null)?.value;
  const strengthPercent =
    lastLineValue === undefined || lastLineValue === null
      ? 'level'
      : strengthPercentText(lastLineValue);
  const subtitleSuffix = rangeSubtitleSuffix(range, firstLineDate, comparison);
  const ariaSuffix = rangeAriaSuffix(range, firstLineDate, comparison);

  let chart: StrengthWeightChartModel | null = null;
  if (hasLine || hasWeights || comparison === 'waiting') {
    const hasWeightChart = hasWeights && weightStart !== null;
    const height = hasWeightChart ? TRANSFORM_HEIGHT : TRANSFORM_NO_WEIGHT_HEIGHT;
    const axisY = hasWeightChart ? TRANSFORM_AXIS_Y : TRANSFORM_NO_WEIGHT_AXIS_Y;

    let strengthPath = '';
    let pen = false;
    let strengthGrid: StrengthWeightGridLine[] = [];
    if (hasLine) {
      let minValue = 0;
      let maxValue = 0;
      for (const value of lineValues) {
        if (value < minValue) minValue = value;
        if (value > maxValue) maxValue = value;
      }
      const hasSpan = maxValue - minValue > 1e-12;
      const yStrength = (value: number): number =>
        hasSpan
          ? TRANSFORM_STRENGTH_BOTTOM -
            ((value - minValue) / (maxValue - minValue)) * TRANSFORM_STRENGTH_SPAN
          : TRANSFORM_STRENGTH_BOTTOM;
      for (const point of lineInDomain) {
        if (point.value === null) {
          pen = false;
          continue;
        }
        strengthPath += `${pen ? 'L' : 'M'}${f1(xFor(point.date))} ${f1(yStrength(point.value))}`;
        pen = true;
      }
      if (!hasSpan) {
        strengthGrid = [{ y: TRANSFORM_STRENGTH_BOTTOM, labelY: TRANSFORM_STRENGTH_BOTTOM + 4, label: '0%' }];
      } else {
        if (maxValue > 0) {
          strengthGrid.push({
            y: Number(f1(yStrength(maxValue))),
            labelY: Number(f1(yStrength(maxValue) + 4)),
            label: formatSignedWholePercent(maxValue),
          });
        }
        if (minValue < 0 || maxValue > 0) {
          strengthGrid.push({
            y: Number(f1(yStrength(0))),
            labelY: Number(f1(yStrength(0) + 4)),
            label: '0%',
          });
        }
        if (minValue < 0) {
          strengthGrid.push({
            y: Number(f1(yStrength(minValue))),
            labelY: Number(f1(yStrength(minValue) + 4)),
            label: formatSignedWholePercent(minValue),
          });
        }
      }
    } else {
      strengthGrid = [{ y: TRANSFORM_STRENGTH_BOTTOM, labelY: TRANSFORM_STRENGTH_BOTTOM + 4, label: '0%' }];
    }

    let weightModel: StrengthWeightChartModel['weight'] = null;
    if (hasWeightChart && weightStart !== null) {
      const drawStart = weightStart > domainStart ? weightStart : domainStart;
      const weightPoints: { date: string; value: number }[] = [];
      let cursor = drawStart;
      while (cursor <= domainEnd) {
        const value = trendOnDate(trend, cursor);
        if (value !== null) weightPoints.push({ date: cursor, value });
        cursor = addDaysKey(cursor, 1);
      }
      if (weightPoints.length > 0) {
        let minValue = weightPoints[0].value;
        let maxValue = weightPoints[0].value;
        for (const point of weightPoints) {
          if (point.value < minValue) minValue = point.value;
          if (point.value > maxValue) maxValue = point.value;
        }
        let top = Math.ceil(maxValue);
        let bottom = Math.floor(minValue);
        if (top === bottom) {
          top = bottom + 1;
          bottom = bottom - 1;
        }
        const yWeight = (value: number): number =>
          TRANSFORM_WEIGHT_TOP +
          ((top - value) / (top - bottom)) * TRANSFORM_WEIGHT_SPAN;
        let weightPath = '';
        for (const point of weightPoints) {
          weightPath += `${weightPath ? 'L' : 'M'}${f1(xFor(point.date))} ${f1(yWeight(point.value))}`;
        }
        const firstWeighX = xFor(weightStart);
        const showFirstLabel = weightStart >= domainStart;
        const firstAnchor: 'start' | 'end' = firstWeighX - 12 > 110 ? 'end' : 'start';
        const firstWeighLabel: StrengthWeightFirstWeighLabel | null = showFirstLabel
          ? {
              x: Number(f1(firstAnchor === 'end' ? firstWeighX - 12 : firstWeighX + 4)),
              y: 262,
              anchor: firstAnchor,
              text: `First weigh-in ${formatShortDate(weightStart)}`,
            }
          : null;
        weightModel = {
          title: 'Body weight',
          subtitle: `${weightNowText ?? ''} now`,
          grid: [
            {
              y: TRANSFORM_WEIGHT_TOP,
              labelY: TRANSFORM_WEIGHT_TOP + 4,
              label: `${formatAxisDisplay(top, unit)} ${unit}`,
            },
            {
              y: TRANSFORM_WEIGHT_BOTTOM,
              labelY: TRANSFORM_WEIGHT_BOTTOM + 4,
              label: `${formatAxisDisplay(bottom, unit)} ${unit}`,
            },
          ],
          path: weightPath,
          firstWeighLabel,
        };
      }
    }

    const overlapStart =
      weightStart !== null && weightStart > domainStart ? weightStart : domainStart;
    const shadeRects: StrengthWeightShadeRect[] =
      weightModel !== null
        ? overlapRuns(line, trend, overlapStart, domainEnd).map((run) => {
            const left = clamp(xFor(run.start) - 4, 0, TRANSFORM_WIDTH);
            const right = clamp(
              run.end === domainEnd ? 288 : xFor(run.end) + 4,
              0,
              TRANSFORM_WIDTH,
            );
            return {
              x: Number(f1(left)),
              width: Number(f1(Math.max(0, right - left))),
            };
          })
        : [];

    const strengthAria = hasLine
      ? `Strength ${strengthPercent} ${ariaSuffix}.`
      : comparison === 'waiting'
        ? firstCompare
          ? `No strength comparison yet. First comparison ${formatDateWithYear(firstCompare)}.`
          : 'No strength comparison yet.'
        : `No strength data ${ariaSuffix}.`;
    const domainWeights = inRangeWeights.filter(
      (weight) => weight.date >= domainStart && weight.date <= domainEnd,
    );
    let weightAria: string;
    if (weightModel !== null && firstWeight && lastWeight) {
      const firstInDomain = domainWeights[0] ?? null;
      const lastInDomain = domainWeights[domainWeights.length - 1] ?? null;
      if (firstInDomain && lastInDomain) {
        const fromText = `${formatBodyWeight(firstInDomain.kg, unit)} on ${formatDayMonthLong(firstInDomain.date)}`;
        const toText = `${formatBodyWeight(lastInDomain.kg, unit)} on ${formatDayMonthLong(lastInDomain.date)}`;
        weightAria =
          firstInDomain.date === lastInDomain.date
            ? `Body weight ${fromText}.`
            : `Body weight from ${fromText} to ${toText}.`;
      } else {
        weightAria = `Body weight ${formatBodyWeight(lastWeight.kg, unit)} last logged on ${formatDayMonthLong(lastWeight.date)}.`;
      }
    } else {
      weightAria = 'No weigh-ins logged.';
    }

    chart = {
      width: TRANSFORM_WIDTH,
      height: weightModel !== null ? height : TRANSFORM_NO_WEIGHT_HEIGHT,
      axisY: weightModel !== null ? axisY : TRANSFORM_NO_WEIGHT_AXIS_Y,
      shadeRects,
      strength: {
        title: 'Strength',
        subtitle: hasLine
          ? `${strengthPercent} ${subtitleSuffix}`
          : comparison === 'waiting'
            ? firstCompare
              ? `First comparison ${formatDateWithYear(firstCompare)}`
              : 'No strength comparison yet'
            : 'No strength data in this range',
        grid: strengthGrid,
        path: strengthPath,
      },
      weight: weightModel,
      xLabels: buildAxisLabels(
        domainStart,
        domainEnd,
        weightModel !== null ? TRANSFORM_AXIS_Y : TRANSFORM_NO_WEIGHT_AXIS_Y,
      ),
      aria: `${strengthAria} ${weightAria}`,
    };
  }

  return {
    anchor,
    range,
    headlineLifts,
    strengthLine: line,
    chart,
    hasWeights,
    sentence,
    thenNow,
    weightNowText,
    logWeightAria: 'Log weight',
  };
}
