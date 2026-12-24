import type { StrengthRange } from './types';

export const CHART_REVEAL = {
  durationMs: 180,
  distance: 5,
  startOpacity: 0.35,
} as const;

export type RangeRevealDecision = 'none' | 'instant' | 'animate';

/**
 * Decide how a range change should reveal changed chart content.
 * First render is always instant so charts never start blank or delayed.
 * Reduced motion is always instant. Unchanged ranges never animate.
 */
export function rangeRevealDecision(
  previous: StrengthRange | null,
  next: StrengthRange,
  reduceMotion: boolean,
): RangeRevealDecision {
  if (previous === null) return 'instant';
  if (previous === next) return reduceMotion ? 'instant' : 'none';
  if (reduceMotion) return 'instant';
  return 'animate';
}
