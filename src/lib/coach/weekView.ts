import { parseDateKey, WEEKDAYS } from '../dates';
import type { ResolvedTargets } from './targets';
import { formatDeltaKcal, type DayType, type WeekTargetsResult } from './training';
import { formatNumberGroup } from './words';

export type DayLabels = Record<string, DayType>;

export function readDayLabels(raw: string | null): DayLabels {
  if (!raw) return {};
  try {
    const labels: DayLabels = {};
    for (const [date, value] of Object.entries(JSON.parse(raw))) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && (value === 'training' || value === 'rest')) labels[date] = value;
    }
    return labels;
  } catch {
    return {};
  }
}

// Resolve each row as Today does. Settings, steps and phases can change within a week.
export function weekView(
  week: WeekTargetsResult,
  resolve: (date: string) => Pick<ResolvedTargets, 'targets' | 'dayType' | 'refeed' | 'swapped' | 'week'>,
  today: string,
  labels: DayLabels,
) {
  const days = week.days.map(({ date }, index) => {
    const day = resolve(date);
    const name = WEEKDAYS[parseDateKey(date).getDay()];
    const type = day.refeed ? null : day.dayType;
    const editable = date < today && type !== null;
    const label = editable ? labels[date] ?? type : type;
    return {
      date, name, editable, label, type,
      relabeled: label !== type,
      refeed: day.refeed,
      swapped: day.swapped,
      kcal: Math.round(day.targets.kcal),
      delta: day.week?.days[index]?.rebalanceKcal ?? 0,
    };
  });
  const total = days.reduce((sum, day) => sum + day.kcal, 0);
  return { days, total, weekStart: week.weekStart, weekEnd: week.weekEnd, base: week.base.kcal };
}

export type WeekView = ReturnType<typeof weekView>;

export function weekComparison(week: WeekView): string {
  const difference = week.total - Math.round(week.base * 7);
  const reference = `7 days at ${formatNumberGroup(week.base)}`;
  if (!difference) return `Same as ${reference}.`;
  return `${formatNumberGroup(Math.abs(difference))} kcal ${difference > 0 ? 'more' : 'less'} than ${reference}.`;
}

export function describeSwap(before: WeekView, after: WeekView, date: string, otherType: DayType) {
  const index = before.days.findIndex((day) => day.date === date);
  if (index === -1) return null;
  const day = before.days[index];
  const changes = after.days.map((d, i) => ({ ...d, change: d.kcal - before.days[i].kcal }));
  const later = changes.slice(index + 1).filter((d) => d.change !== 0);
  const totalChange = after.total - before.total;
  const totalText = totalChange
    ? `Your week changes by ${formatDeltaKcal(totalChange)} kcal.`
    : `Your week stays at ${formatNumberGroup(after.total)}.`;
  const amount = changes[index].change;
  const first = amount
    ? `Today goes from ${formatNumberGroup(day.kcal)} to ${formatNumberGroup(changes[index].kcal)}.`
    : `Today stays at ${formatNumberGroup(day.kcal)} kcal.`;
  const short = later.map((d) => d.name.slice(0, 3));
  const range = short.length > 1 && later.length === changes.length - index - 1
    ? `${short[0]}–${short[short.length - 1]}`
    : short.join(', ');
  const share = later.length ? Math.round(Math.abs(later.reduce((sum, d) => sum + d.change, 0)) / later.length / 10) * 10 : 0;
  const even = later.every((d) => d.change === later[0].change);
  const direction = later[0]?.change > 0 ? 'more' : 'less';
  let spread = '';
  if (later.length === 1) spread = `${range} gets ${formatNumberGroup(Math.abs(later[0].change))} kcal ${direction}.`;
  else if (later.length > 1 && share) spread = `${range} get ${even ? '' : 'about '}${formatNumberGroup(share)} kcal ${direction} each.`;
  const effects = changes.filter((d) => d.change).map((d) =>
    `${d.name} ${d.change > 0 ? 'plus' : 'minus'} ${Math.abs(d.change)}`);
  return {
    otherType,
    label: `Make today a ${otherType} day`,
    sentence: [first, spread, totalText].filter(Boolean).join(' '),
    toastMessage: `${day.name} is a ${otherType} day now. ${spread || totalText}`,
    effect: changes.map((d) => ({
      label: d.name.slice(0, 3),
      value: formatDeltaKcal(d.change),
      bold: d.date === date && d.change !== 0,
    })),
    effectA11y: effects.length ? `Effect on the week: ${effects.join(', ')}` : 'No change to targets',
  };
}
