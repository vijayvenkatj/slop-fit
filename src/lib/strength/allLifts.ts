import { matchesNormalized, queryTokens, searchNormalize } from '../foods';
import { formatCount } from './import';
import {
  analyzeStrength,
  MAX_MAIN_LIFTS,
} from './metrics';
import type { WeightDisplayUnit } from '../weight';
import type {
  LiftPreferences,
  LiftSession,
  StrengthGroup,
} from './types';
import {
  formatLiftChange,
  formatScoreValue,
  splitExerciseName,
  summarizeStoredSessions,
} from './view';

export type AllLiftsGroup = 'all' | StrengthGroup;

export interface AllLiftsGroupCounts {
  all: number;
  up: number;
  level: number;
  down: number;
  new: number;
  stopped: number;
}

export interface AllLiftsRow {
  exercise: string;
  name: string;
  bracket: string | null;
  subtitle: string;
  workouts: number;
  group: StrengthGroup;
  scoreText: string;
  changeText: string;
  muscle: string;
  pinned: boolean;
  pinOrder: number | null;
  searchName: string;
  aria: string;
  pinAria: string;
}

export interface AllLiftsInput {
  sessions: readonly LiftSession[];
  prefs?: readonly LiftPreferences[];
  anchor?: string | null;
  firstWorkout?: string | null;
  unit?: WeightDisplayUnit;
}

export interface AllLiftsModel {
  rows: AllLiftsRow[];
  counts: AllLiftsGroupCounts;
  pinnedCount: number;
  maxPinned: number;
}

export interface AllLiftsFilter {
  query?: string;
  group?: AllLiftsGroup;
  muscle?: string | null;
}

export interface AllLiftsFiltered {
  rows: AllLiftsRow[];
  counts: AllLiftsGroupCounts;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function emptyGroupCounts(): AllLiftsGroupCounts {
  return { all: 0, up: 0, level: 0, down: 0, new: 0, stopped: 0 };
}

export function countAllLifts(rows: readonly AllLiftsRow[]): AllLiftsGroupCounts {
  const counts = emptyGroupCounts();
  for (const row of rows) {
    counts.all += 1;
    counts[row.group] += 1;
  }
  return counts;
}

function rowAria(row: AllLiftsRow): string {
  const parts = [row.name, row.subtitle];
  if (row.scoreText) parts.push(row.scoreText);
  if (row.changeText) parts.push(row.changeText);
  return parts.join(', ');
}

/** X9: all counted lifts, main lifts first in pin order then most workouts first. */
export function buildAllLifts(input: AllLiftsInput): AllLiftsModel {
  const unit = input.unit ?? 'kg';
  const summary = summarizeStoredSessions(input.sessions);
  const analysis = analyzeStrength(summary, {
    anchor: input.anchor ?? undefined,
    prefs: input.prefs,
    firstWorkout: input.firstWorkout,
  });
  const mainIndex = new Map(
    analysis.mainLifts.map((exercise, index) => [exercise, index]),
  );

  const rows: AllLiftsRow[] = analysis.lifts.map((lift) => {
    const { name, bracket } = splitExerciseName(lift.exercise);
    const workouts = lift.sessions;
    const subtitle = `${bracket ? `${bracket} · ` : ''}${formatCount(workouts)} ${
      workouts === 1 ? 'workout' : 'workouts'
    }`;
    const pinned = mainIndex.has(lift.exercise);
    const scoreText =
      lift.status === 'stopped' || !lift.now
        ? ''
        : formatScoreValue(lift.kind, lift.now.score, unit);
    const changeText = formatLiftChange(lift, unit);
    const row: AllLiftsRow = {
      exercise: lift.exercise,
      name,
      bracket,
      subtitle,
      workouts,
      group: lift.status,
      scoreText,
      changeText,
      muscle: lift.muscle,
      pinned,
      pinOrder: pinned ? (mainIndex.get(lift.exercise) as number) : null,
      searchName: searchNormalize(name),
      aria: '',
      pinAria: pinned
        ? `Remove ${name} from main lifts`
        : `Add ${name} to main lifts`,
    };
    row.aria = rowAria(row);
    return row;
  });

  rows.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.pinned && b.pinned) {
      const byPin = (a.pinOrder as number) - (b.pinOrder as number);
      if (byPin !== 0) return byPin;
    }
    if (a.workouts !== b.workouts) return b.workouts - a.workouts;
    return compareText(a.name, b.name) || compareText(a.exercise, b.exercise);
  });

  return {
    rows,
    counts: countAllLifts(rows),
    pinnedCount: rows.filter((row) => row.pinned).length,
    maxPinned: MAX_MAIN_LIFTS,
  };
}

/** X9/X11: search and filter prepared rows without touching storage. */
export function filterAllLifts(
  rows: readonly AllLiftsRow[],
  filter: AllLiftsFilter = {},
): AllLiftsFiltered {
  const tokens = queryTokens(filter.query ?? '');
  const muscle =
    typeof filter.muscle === 'string' && filter.muscle.trim()
      ? filter.muscle.trim()
      : null;
  const pool = rows.filter((row) => {
    if (muscle !== null && row.muscle !== muscle) return false;
    if (tokens.length > 0 && !matchesNormalized(row.searchName, tokens)) {
      return false;
    }
    return true;
  });
  const counts = countAllLifts(pool);
  const group = filter.group ?? 'all';
  const visible =
    group === 'all' ? pool : pool.filter((row) => row.group === group);
  return { rows: visible, counts };
}
