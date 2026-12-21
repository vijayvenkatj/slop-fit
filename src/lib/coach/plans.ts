import { addDaysKey, daysBetween, parseDateKey, todayKey } from '../dates';
import { findTrendCrossing, trendOnDate, type TrendPoint } from './trend';
import { computePhaseTargets, normalizePhaseParams, rateKgPerWeek } from './targets';
import type { Phase, PhaseMode, Plan, Profile } from './types';

export const PHASE_WORD: Record<PhaseMode, string> = {
  cut: 'Lose',
  psmf: 'PSMF',
  diet_break: 'Diet break',
  maintain: 'Maintain',
  gain: 'Gain',
  manual: 'Manual',
};

export const PHASE_ACTION_WORD: Record<PhaseMode, string> = {
  cut: 'Lose weight',
  psmf: 'PSMF',
  diet_break: 'Diet break',
  maintain: 'Maintain',
  gain: 'Gain weight',
  manual: 'Manual',
};

export function phaseWord(mode: PhaseMode): string {
  return PHASE_WORD[mode];
}

export function phaseActionWord(mode: PhaseMode): string {
  return PHASE_ACTION_WORD[mode];
}

export type PhaseEndReason = 'weeks' | 'date' | 'weight';

export function phaseEndReason(phase: Phase): PhaseEndReason | null {
  if (phase.endWeeks !== null && phase.endWeeks !== undefined) return 'weeks';
  if (phase.endDate) return 'date';
  if (phase.endWeightKg !== null && phase.endWeightKg !== undefined) return 'weight';
  return null;
}

export interface TimelinePhase {
  phase: Phase;
  index: number;
  startDate: string | null;
  /** Inclusive last active day when the phase has actually ended. */
  actualEndDate: string | null;
  /** Inclusive last active day, estimated while ongoing. */
  estimatedEndDate: string | null;
  ended: boolean;
  endReason: PhaseEndReason | null;
  weekIndex: number;
  estimatedWeeks: number | null;
  implicit: boolean;
}

export interface PlanNext {
  phase: Phase | null;
  implicitMaintain: boolean;
  startDate: string | null;
  estimated: boolean;
}

export interface PlanTimeline {
  plan: Plan;
  today: string;
  phases: TimelinePhase[];
  currentIndex: number;
  current: TimelinePhase | null;
  next: PlanNext | null;
  done: TimelinePhase[];
  goalReached: { weightKg: number; date: string; phase: Phase } | null;
  implicitMaintainStart: string | null;
}

function trendDirection(phase: Phase, startTrend: number | null): 'down' | 'up' {
  if (phase.mode === 'gain') return 'up';
  if (phase.mode === 'cut' || phase.mode === 'psmf') return 'down';
  if (startTrend !== null && phase.endWeightKg !== null) {
    return phase.endWeightKg < startTrend ? 'down' : 'up';
  }
  return 'down';
}

export function goalDateForWeight(
  currentKg: number,
  targetKg: number,
  rateKgPerWeek: number,
  fromDate: string,
): string | null {
  if (!Number.isFinite(currentKg) || !Number.isFinite(targetKg)) return null;
  const diff = targetKg - currentKg;
  if (Math.abs(diff) < 0.05) return fromDate;
  if (!(rateKgPerWeek > 0)) return null;
  const days = Math.ceil((Math.abs(diff) / rateKgPerWeek) * 7);
  return addDaysKey(fromDate, days);
}

function estimateWeightEnd(
  phase: Phase,
  startDate: string,
  today: string,
  series: TrendPoint[],
): { lastActive: string | null; weeks: number | null } {
  if (phase.endWeightKg === null || phase.endWeightKg === undefined) return { lastActive: null, weeks: null };
  const params = normalizePhaseParams(phase.mode, phase.params);
  const currentTrend = trendOnDate(series, today) ?? trendOnDate(series, startDate);
  if (currentTrend === null) return { lastActive: null, weeks: null };
  const rate = rateKgPerWeek(params, currentTrend);
  const date = goalDateForWeight(currentTrend, phase.endWeightKg, rate, today);
  if (!date) return { lastActive: null, weeks: null };
  const totalDays = daysBetween(startDate, date);
  return {
    lastActive: date,
    weeks: totalDays > 0 ? Math.max(1, Math.ceil(totalDays / 7)) : 1,
  };
}

function syntheticMaintain(plan: Plan, position: number, startDate: string): Phase {
  return {
    planId: plan.id,
    position,
    mode: 'maintain',
    startDate,
    endWeeks: null,
    endWeightKg: null,
    endDate: null,
    params: {},
  };
}

/** G2/G4: ordered phases, one active, automatic next phase, weeks/date/weight ends. */
export function resolvePlanTimeline(plan: Plan, series: TrendPoint[], today: string): PlanTimeline {
  const explicit = [...plan.phases].sort((a, b) => a.position - b.position);
  const items: TimelinePhase[] = [];
  let currentIndex = -1;
  let cursorStart: string | null = explicit.length > 0 ? explicit[0].startDate : null;
  let goalReached: PlanTimeline['goalReached'] = null;
  let goalReachedToday: PlanTimeline['goalReached'] = null;
  let implicitMaintainStart: string | null = null;
  let lastEnded: TimelinePhase | null = null;

  for (let i = 0; i < explicit.length; i++) {
    const phase = explicit[i];
    if (currentIndex !== -1 || cursorStart === null) {
      items.push({
        phase,
        index: i,
        startDate: null,
        actualEndDate: null,
        estimatedEndDate: null,
        ended: false,
        endReason: phaseEndReason(phase),
        weekIndex: 0,
        estimatedWeeks: null,
        implicit: false,
      });
      continue;
    }
    if (cursorStart > today) {
      items.push({
        phase,
        index: i,
        startDate: cursorStart,
        actualEndDate: null,
        estimatedEndDate: null,
        ended: false,
        endReason: phaseEndReason(phase),
        weekIndex: 0,
        estimatedWeeks: null,
        implicit: false,
      });
      break;
    }
    const startDate = cursorStart;
    const startTrend =
      trendOnDate(series, startDate) ?? trendOnDate(series, addDaysKey(startDate, -1));
    const reason = phaseEndReason(phase);
    let actualEnd: string | null = null;

    if (reason === 'weeks' && phase.endWeeks !== null) {
      const boundary = addDaysKey(startDate, Math.max(0, Math.round(phase.endWeeks * 7)));
      const lastActive = addDaysKey(boundary, -1);
      if (boundary <= today) {
        actualEnd = lastActive;
      }
      if (actualEnd === null) {
        const weekIndex = Math.max(1, Math.floor(daysBetween(startDate, today) / 7) + 1);
        items.push({
          phase,
          index: i,
          startDate,
          actualEndDate: null,
          estimatedEndDate: lastActive,
          ended: false,
          endReason: reason,
          weekIndex,
          estimatedWeeks: Math.max(1, Math.round(phase.endWeeks)),
          implicit: false,
        });
        currentIndex = i;
        continue;
      }
    } else if (reason === 'date' && phase.endDate) {
      const lastActive = phase.endDate;
      if (today > lastActive) actualEnd = lastActive;
      if (actualEnd === null) {
        const weekIndex = Math.max(1, Math.floor(daysBetween(startDate, today) / 7) + 1);
        items.push({
          phase,
          index: i,
          startDate,
          actualEndDate: null,
          estimatedEndDate: lastActive,
          ended: false,
          endReason: reason,
          weekIndex,
          estimatedWeeks: Math.max(1, Math.ceil((daysBetween(startDate, lastActive) + 1) / 7)),
          implicit: false,
        });
        currentIndex = i;
        continue;
      }
    } else if (reason === 'weight' && phase.endWeightKg !== null && phase.endWeightKg !== undefined) {
      const direction = trendDirection(phase, startTrend);
      const crossing = findTrendCrossing(series, startDate, phase.endWeightKg, direction);
      if (crossing !== null && crossing < today) {
        actualEnd = crossing;
      } else if (crossing === today) {
        goalReachedToday = { weightKg: phase.endWeightKg, date: crossing, phase };
      }
      if (actualEnd === null) {
        const est = estimateWeightEnd(phase, startDate, today, series);
        const weekIndex = Math.max(1, Math.floor(daysBetween(startDate, today) / 7) + 1);
        items.push({
          phase,
          index: i,
          startDate,
          actualEndDate: null,
          estimatedEndDate: est.lastActive,
          ended: false,
          endReason: reason,
          weekIndex,
          estimatedWeeks: est.weeks,
          implicit: false,
        });
        currentIndex = i;
        continue;
      }
    } else {
      // Open-ended phase.
      const weekIndex = Math.max(1, Math.floor(daysBetween(startDate, today) / 7) + 1);
      items.push({
        phase,
        index: i,
        startDate,
        actualEndDate: null,
        estimatedEndDate: null,
        ended: false,
        endReason: null,
        weekIndex,
        estimatedWeeks: null,
        implicit: false,
      });
      currentIndex = i;
      continue;
    }

    const endedItem: TimelinePhase = {
      phase,
      index: i,
      startDate,
      actualEndDate: actualEnd,
      estimatedEndDate: actualEnd,
      ended: true,
      endReason: reason,
      weekIndex: 0,
      estimatedWeeks: null,
      implicit: false,
    };
    items.push(endedItem);
    lastEnded = endedItem;
    if (reason === 'weight' && phase.endWeightKg !== null && phase.endWeightKg !== undefined && actualEnd) {
      goalReached = { weightKg: phase.endWeightKg, date: actualEnd, phase };
    }
    cursorStart = actualEnd ? addDaysKey(actualEnd, 1) : null;
  }

  // If the last phase ended at its weight goal and no phase follows, Maintain starts automatically.
  if (currentIndex === -1 && lastEnded && lastEnded.endReason === 'weight' && lastEnded.actualEndDate) {
    const implicitStart = addDaysKey(lastEnded.actualEndDate, 1);
    if (implicitStart <= today) {
      const phase = syntheticMaintain(plan, explicit.length, implicitStart);
      const item: TimelinePhase = {
        phase,
        index: explicit.length,
        startDate: implicitStart,
        actualEndDate: null,
        estimatedEndDate: null,
        ended: false,
        endReason: null,
        weekIndex: Math.max(1, Math.floor(daysBetween(implicitStart, today) / 7) + 1),
        estimatedWeeks: null,
        implicit: true,
      };
      items.push(item);
      currentIndex = explicit.length;
      implicitMaintainStart = implicitStart;
    }
  }

  if (goalReachedToday !== null) {
    goalReached = goalReachedToday;
  }
  const current = currentIndex >= 0 ? items[currentIndex] ?? null : null;
  const done = items.filter((it) => it.ended && it.actualEndDate !== null && it.startDate !== null);

  let next: PlanNext | null = null;
  if (current) {
    const explicitNext = items.slice(current.index + 1).find((it) => !it.implicit) ?? null;
    if (explicitNext) {
      next = {
        phase: explicitNext.phase,
        implicitMaintain: false,
        startDate: explicitNext.startDate,
        estimated: explicitNext.startDate === null,
      };
    } else if (
      !current.implicit &&
      current.phase.endWeightKg !== null &&
      current.phase.endWeightKg !== undefined &&
      (current.phase.mode === 'cut' || current.phase.mode === 'psmf' || current.phase.mode === 'gain')
    ) {
      next = {
        phase: null,
        implicitMaintain: true,
        startDate: null,
        estimated: true,
      };
    }
  }

  return {
    plan,
    today,
    phases: items,
    currentIndex,
    current,
    next,
    done,
    goalReached,
    implicitMaintainStart,
  };
}

/** Which phase is active on a given date (past, today or still-current future day). */
export function timelinePhaseForDate(timeline: PlanTimeline, date: string): TimelinePhase | null {
  if (date > timeline.today) {
    const current = timeline.current;
    const crossed = current && timeline.goalReached?.phase === current.phase;
    // A weight projection alone is never a boundary. Only a recorded crossing
    // or an actual calendar end can advance a preview into the next phase.
    if (current && !crossed && (current.endReason === 'weight' ||
        !current.estimatedEndDate || date <= current.estimatedEndDate)) return current;
    const startDate = current
      ? addDaysKey(crossed ? timeline.today : current.estimatedEndDate!, 1)
      : timeline.phases.find(item => !item.ended)?.startDate;
    if (!startDate || date < startDate) return null;
    const offset = current ? current.index + 1 : 0;
    const phases = [...timeline.plan.phases].sort((a, b) => a.position - b.position).slice(offset);
    const implicit = crossed && !phases.length;
    if (implicit) phases.push(syntheticMaintain(timeline.plan, offset, startDate));
    if (!phases.length) return null;
    phases[0] = { ...phases[0], startDate };
    const projected = resolvePlanTimeline({ ...timeline.plan, phases }, [], date).current;
    return projected ? { ...projected, index: offset + projected.index, implicit: !!implicit } : null;
  }
  for (const item of timeline.phases) {
    if (item.startDate === null) continue;
    if (item.ended && item.actualEndDate) {
      if (date >= item.startDate && date <= item.actualEndDate) return item;
    } else if (item === timeline.current && date >= item.startDate) {
      return item;
    }
  }
  return null;
}

/** First start date on which a phase other than the first begins, for water-shift detection. */
export function phaseTransitionStarts(timeline: PlanTimeline): { date: string; previous: Phase; next: Phase }[] {
  const out: { date: string; previous: Phase; next: Phase }[] = [];
  const started = timeline.phases.filter((it) => it.startDate !== null);
  for (let i = 1; i < started.length; i++) {
    const prev = started[i - 1];
    const cur = started[i];
    if (!cur.startDate) continue;
    if (!prev.ended && prev !== timeline.current) continue;
    if (cur.startDate === prev.startDate) continue;
    // Only a transition that actually happened by today counts.
    if (cur.startDate > timeline.today) continue;
    out.push({ date: cur.startDate, previous: prev.phase, next: cur.phase });
  }
  return out;
}

/** E5: 7 days after a phase change whose planned daily carbs shift by ≥100 g. */
export function waterShiftDates(
  timeline: PlanTimeline,
  profile: Profile,
  trendKg: number,
  bodyFatPct: number | null,
  formulaE: number,
): Set<string> {
  const out = new Set<string>();
  const transitions = phaseTransitionStarts(timeline);
  for (const t of transitions) {
    const prevParams = normalizePhaseParams(t.previous.mode, t.previous.params);
    const nextParams = normalizePhaseParams(t.next.mode, t.next.params);
    const prev = computePhaseTargets(t.previous.mode, prevParams, {
      e: formulaE,
      trendKg,
      bodyFatPct: prevParams.bodyFatPct ?? bodyFatPct,
      refeed: false,
      kcalPerKg: profile.kcalPerKg,
    });
    const next = computePhaseTargets(t.next.mode, nextParams, {
      e: formulaE,
      trendKg,
      bodyFatPct: nextParams.bodyFatPct ?? bodyFatPct,
      refeed: false,
      kcalPerKg: profile.kcalPerKg,
    });
    if (Math.abs(prev.carbs - next.carbs) >= 100) {
      for (let i = 0; i < 7; i++) out.add(addDaysKey(t.date, i));
    }
  }
  return out;
}

export function weekdayShortForIndex(jsDay: number): string {
  return ['S', 'M', 'T', 'W', 'T', 'F', 'S'][jsDay] ?? '';
}

export function weekdayFullForIndex(jsDay: number): string {
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][jsDay] ?? '';
}

export function weekdayLabel(date: string): string {
  return parseDateKey(date).toLocaleDateString('en-US', { weekday: 'long' });
}

export function todayOr(date: string | undefined): string {
  return date ?? todayKey();
}
