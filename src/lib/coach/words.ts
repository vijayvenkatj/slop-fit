import type { ConfidenceLevel, PhaseMode, StepMode } from '../coach/types';

export const CONFIDENCE_WORD: Record<ConfidenceLevel, string> = {
  high: 'Sure',
  medium: 'Fairly sure',
  low: 'Rough guess',
};

export function confidenceWord(level: ConfidenceLevel): string {
  return CONFIDENCE_WORD[level];
}

export const STEP_MODE_WORD: Record<StepMode, string> = {
  live: 'Add to today',
  next: 'Add tomorrow',
  off: "Don't add",
};

export function stepModeWord(mode: StepMode): string {
  return STEP_MODE_WORD[mode];
}

export const ACTIVITY_WORD: Record<string, string> = {
  sedentary: 'Sedentary',
  light: 'Light',
  moderate: 'Moderate',
  active: 'Active',
};

export function formatNumberGroup(n: number, decimals = 0): string {
  const fixed = n.toFixed(decimals);
  const [whole, frac] = fixed.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${grouped}.${frac}` : grouped;
}

export function formatKcalGroup(n: number): string {
  return formatNumberGroup(Math.round(n));
}

export function phaseModeWord(mode: PhaseMode): string {
  switch (mode) {
    case 'cut':
      return 'Lose';
    case 'psmf':
      return 'PSMF';
    case 'diet_break':
      return 'Diet break';
    case 'maintain':
      return 'Maintain';
    case 'gain':
      return 'Gain';
    case 'manual':
      return 'Manual';
  }
}

/** Renewed target headline: "Daily burn minus 550 kcal, to lose 0.5 kg a week." */
export function targetRuleSentence(
  mode: PhaseMode,
  burn: number,
  kcal: number,
  rateKgWeek: number,
): string {
  const diff = Math.round(Math.abs(burn - kcal));
  const rate = Math.abs(rateKgWeek).toFixed(2).replace(/\.?0+$/, '');
  if (mode === 'cut') return `Daily burn minus ${formatKcalGroup(diff)} kcal, to lose ${rate} kg a week.`;
  if (mode === 'gain') return `Daily burn plus ${formatKcalGroup(diff)} kcal, to gain ${rate} kg a week.`;
  if (mode === 'maintain' || mode === 'diet_break') return 'Eat your daily burn.';
  if (mode === 'psmf') return 'Protein, carbs and fat add up to this.';
  return 'Your own numbers.';
}

/** Both Today surfaces describe the adjustment actually applied to the day. */
export function stepAdjustmentCopy(day: { stepMode: StepMode | null; stepKcal: number } | null) {
  if (day?.stepMode !== 'live' || !day.stepKcal) return { header: null, reached: 'Goal reached.' };
  const value = formatNumberGroup(Math.abs(day.stepKcal));
  const positive = day.stepKcal > 0;
  return {
    header: positive
      ? `Includes ${value} kcal for extra steps`
      : `Uses ${value} kcal less for fewer steps than usual`,
    reached: `Goal reached. Step adjustment ${positive ? '+' : '−'}${value} kcal.`,
  };
}
