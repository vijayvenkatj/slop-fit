import { addDaysKey, startOfWeekKey } from '../dates';
import { MUSCLE_NAMES, isNotCountedMuscle, muscleForExercise, type MuscleOverrides } from './muscles';
import { earliestWorkoutDate, latestWorkoutDate, resolvedMuscleOverrides } from './metrics';
import { isNotCountedExercise } from './score';
import type { LiftPreferences, LiftSession } from './types';

export interface WeeklySetCount {
  weekStart: string;
  sets: number;
  hardSets: number;
}

export interface TrainingLoadOptions {
  anchor?: string;
  prefs?: readonly LiftPreferences[];
  muscleOverrides?: MuscleOverrides;
}

export interface TrainingLoad {
  anchor: string;
  /** Last 12 full weeks before the week of now, oldest first. */
  weeks: WeeklySetCount[];
  /** Exact average working sets a week over those 12 full weeks. */
  averageSetsPerWeek: number;
  totalSets: number;
  totalHardSets: number;
  /** Hard sets share over the 12 full weeks (0..1), exact. */
  hardSetShare: number;
  /** Week of now so far. */
  thisWeek: WeeklySetCount;
  /** 52 full weeks before the week of now, oldest first. */
  trainedWeeks: boolean[];
  weeksTrained: number;
  /** Exact working sets a week over the last 52 full weeks. */
  setsPerWeekYear: number;
  /** Exact sets a week over the last 4 full weeks, per main muscle. */
  byMuscle: Record<string, number>;
}

/**
 * X5 training load. Weeks start Monday; no judgement of volume is produced.
 */
export function buildTrainingLoad(
  sessions: readonly LiftSession[],
  options: TrainingLoadOptions = {},
): TrainingLoad | null {
  const anchor = options.anchor ?? latestWorkoutDate(sessions);
  if (anchor === null) return null;
  const overrides = resolvedMuscleOverrides(options.prefs, options.muscleOverrides);
  const nowWeek = startOfWeekKey(anchor);

  const weeks: string[] = [];
  for (let i = 12; i >= 1; i--) weeks.push(addDaysKey(nowWeek, -7 * i));
  const last4Weeks = new Set(weeks.slice(-4));

  const weekCounts = new Map<string, { sets: number; hardSets: number }>();
  const muscleTotals = new Map<string, number>();
  const weekCache = new Map<string, string>();
  const muscleCache = new Map<string, string>();
  const oldestNeededWeek = addDaysKey(nowWeek, -52 * 7);

  for (const session of sessions) {
    if (session.date > anchor || session.date < oldestNeededWeek) continue;
    let week = weekCache.get(session.date);
    if (week === undefined) {
      week = startOfWeekKey(session.date);
      weekCache.set(session.date, week);
    }
    let count = weekCounts.get(week);
    if (!count) {
      count = { sets: 0, hardSets: 0 };
      weekCounts.set(week, count);
    }
    count.sets += session.sets;
    count.hardSets += session.hardSets;
    if (last4Weeks.has(week)) {
      let muscle = muscleCache.get(session.exercise);
      if (muscle === undefined) {
        muscle = muscleForExercise(session.exercise, overrides);
        muscleCache.set(session.exercise, muscle);
      }
      if (!isNotCountedMuscle(muscle)) {
        muscleTotals.set(muscle, (muscleTotals.get(muscle) ?? 0) + session.sets);
      }
    }
  }

  const weekRows: WeeklySetCount[] = weeks.map((weekStart) => {
    const count = weekCounts.get(weekStart);
    return {
      weekStart,
      sets: count?.sets ?? 0,
      hardSets: count?.hardSets ?? 0,
    };
  });
  const totalSets = weekRows.reduce((sum, row) => sum + row.sets, 0);
  const totalHardSets = weekRows.reduce((sum, row) => sum + row.hardSets, 0);
  const thisCount = weekCounts.get(nowWeek);
  const thisWeek: WeeklySetCount = {
    weekStart: nowWeek,
    sets: thisCount?.sets ?? 0,
    hardSets: thisCount?.hardSets ?? 0,
  };

  const yearWeeks: string[] = [];
  for (let i = 52; i >= 1; i--) yearWeeks.push(addDaysKey(nowWeek, -7 * i));
  const trainedWeeks = yearWeeks.map((week) => (weekCounts.get(week)?.sets ?? 0) > 0);
  let yearSets = 0;
  for (const week of yearWeeks) yearSets += weekCounts.get(week)?.sets ?? 0;

  const byMuscle: Record<string, number> = {};
  const setMuscle = (muscle: string, value: number) => {
    Object.defineProperty(byMuscle, muscle, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  };
  for (const muscle of MUSCLE_NAMES) {
    setMuscle(muscle, (muscleTotals.get(muscle) ?? 0) / 4);
  }
  for (const [muscle, total] of muscleTotals) {
    if (Object.prototype.hasOwnProperty.call(byMuscle, muscle)) continue;
    if (isNotCountedMuscle(muscle)) continue;
    setMuscle(muscle, total / 4);
  }

  return {
    anchor,
    weeks: weekRows,
    averageSetsPerWeek: totalSets / 12,
    totalSets,
    totalHardSets,
    hardSetShare: totalSets > 0 ? totalHardSets / totalSets : 0,
    thisWeek,
    trainedWeeks,
    weeksTrained: trainedWeeks.filter(Boolean).length,
    setsPerWeekYear: yearSets / 52,
    byMuscle,
  };
}

export interface TrainingDayCell {
  date: string;
  /** 0 Monday .. 6 Sunday */
  weekday: number;
  trained: boolean;
  /** Within the imported workout file's date range. */
  inHistory: boolean;
}

export interface TrainingWeek {
  weekStart: string;
  weekEnd: string;
  days: TrainingDayCell[];
  trainedDays: number;
  inHistoryDays: number;
  fullyInHistory: boolean;
}

export interface TrainingConsistencyOptions {
  anchor?: string;
  firstWorkout?: string | null;
}

export interface TrainingConsistency {
  anchor: string;
  historyStart: string;
  anchorWeek: TrainingWeek;
  /** Last 4 complete Monday-start weeks before the anchor week, oldest first. */
  last4: TrainingWeek[];
  /** The 4 complete weeks before those, oldest first. */
  previous4: TrainingWeek[];
  last4Start: string;
  last4End: string;
  previous4Start: string;
  previous4End: string;
  last4TrainedDays: number;
  last4InHistoryDays: number;
  last4FullyInHistory: boolean;
  previous4TrainedDays: number;
  previous4FullyInHistory: boolean;
  canCompare: boolean;
}

function buildConsistencyWeek(
  weekStart: string,
  trainedDates: ReadonlySet<string>,
  historyStart: string,
  anchor: string,
): TrainingWeek {
  const days: TrainingDayCell[] = [];
  let trainedDays = 0;
  let inHistoryDays = 0;
  for (let weekday = 0; weekday < 7; weekday++) {
    const date = addDaysKey(weekStart, weekday);
    const inHistory = date >= historyStart && date <= anchor;
    const trained = inHistory && trainedDates.has(date);
    if (inHistory) inHistoryDays += 1;
    if (trained) trainedDays += 1;
    days.push({ date, weekday, trained, inHistory });
  }
  return {
    weekStart,
    weekEnd: addDaysKey(weekStart, 6),
    days,
    trainedDays,
    inHistoryDays,
    fullyInHistory: inHistoryDays === 7,
  };
}

/**
 * X11 consistency: distinct local dates with at least one working session,
 * anchored to the latest imported workout. Days outside imported history are
 * neutral, never missed, and blocks missing history are not compared.
 */
export function buildTrainingConsistency(
  sessions: readonly LiftSession[],
  options: TrainingConsistencyOptions = {},
): TrainingConsistency | null {
  const anchor = options.anchor ?? latestWorkoutDate(sessions);
  if (anchor === null) return null;
  const earliest =
    options.firstWorkout !== undefined
      ? options.firstWorkout
      : earliestWorkoutDate(sessions);
  const historyStart =
    earliest !== null && earliest !== undefined && earliest <= anchor
      ? earliest
      : anchor;

  const trainedDates = new Set<string>();
  for (const session of sessions) {
    if (!session.date) continue;
    if (session.date < historyStart || session.date > anchor) continue;
    if (session.sets <= 0) continue;
    if (isNotCountedExercise(session.exercise)) continue;
    trainedDates.add(session.date);
  }

  const anchorWeekStart = startOfWeekKey(anchor);
  const anchorWeek = buildConsistencyWeek(
    anchorWeekStart,
    trainedDates,
    historyStart,
    anchor,
  );
  const last4Start = addDaysKey(anchorWeekStart, -28);
  const previous4Start = addDaysKey(anchorWeekStart, -56);
  const buildBlock = (start: string): TrainingWeek[] => {
    const weeks: TrainingWeek[] = [];
    for (let i = 0; i < 4; i++) {
      weeks.push(
        buildConsistencyWeek(
          addDaysKey(start, i * 7),
          trainedDates,
          historyStart,
          anchor,
        ),
      );
    }
    return weeks;
  };
  const last4 = buildBlock(last4Start);
  const previous4 = buildBlock(previous4Start);
  const sumTrained = (weeks: readonly TrainingWeek[]): number =>
    weeks.reduce((total, week) => total + week.trainedDays, 0);
  const sumInHistory = (weeks: readonly TrainingWeek[]): number =>
    weeks.reduce((total, week) => total + week.inHistoryDays, 0);
  const last4TrainedDays = sumTrained(last4);
  const previous4TrainedDays = sumTrained(previous4);
  const last4FullyInHistory = last4.every((week) => week.fullyInHistory);
  const previous4FullyInHistory = previous4.every((week) => week.fullyInHistory);

  return {
    anchor,
    historyStart,
    anchorWeek,
    last4,
    previous4,
    last4Start,
    last4End: addDaysKey(anchorWeekStart, -1),
    previous4Start,
    previous4End: addDaysKey(anchorWeekStart, -29),
    last4TrainedDays,
    last4InHistoryDays: sumInHistory(last4),
    last4FullyInHistory,
    previous4TrainedDays,
    previous4FullyInHistory,
    canCompare: last4FullyInHistory && previous4FullyInHistory,
  };
}
