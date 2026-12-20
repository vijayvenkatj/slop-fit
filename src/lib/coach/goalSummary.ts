import { formatShortDate } from '../dates';
import { phaseWord, type PlanTimeline } from './plans';

export interface GoalSummary {
  title: string;
  detail: string;
}

/** A saved plan can exist before a trend, or without a weight endpoint. */
export function goalSummary(
  timeline: PlanTimeline | null,
  formatWeight: (kg: number) => string,
): GoalSummary {
  if (!timeline) {
    return {
      title: 'Set a goal',
      detail: 'Lose, maintain or gain with a weekly check-in and a daily burn that learns from your own data.',
    };
  }
  const current = timeline.current;
  const phaseItem = current ?? timeline.phases.find((item) => !item.ended && item.startDate);
  if (!phaseItem) {
    return timeline.done.length > 0
      ? { title: 'Plan complete', detail: 'View your plan or add another phase.' }
      : { title: 'Your plan', detail: 'Add a phase to get started.' };
  }

  const { phase } = phaseItem;
  const target = phase.endWeightKg ?? phase.params.goalWeightKg ?? null;
  const mode = phaseWord(phase.mode);
  const title =
    target == null
      ? mode
      : `${mode} ${phase.mode === 'maintain' ? 'at' : 'to'} ${formatWeight(target)}`;
  if (!current && phaseItem.startDate) {
    return { title, detail: `Starts ${formatShortDate(phaseItem.startDate)}` };
  }

  const week = phase.endWeeks
    ? `Week ${phaseItem.weekIndex} of ${phase.endWeeks}`
    : `Week ${phaseItem.weekIndex}`;
  const detail = phase.endDate ? `${week} · Ends ${formatShortDate(phase.endDate)}` : week;
  return { title, detail };
}
