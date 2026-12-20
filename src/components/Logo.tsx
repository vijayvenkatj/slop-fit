import React from 'react';
import Svg, { Line, Rect } from 'react-native-svg';
import { C } from '@/theme';

export type LogoVariant = 'tile' | 'mark';

/**
 * Fitness x Health mark: a forward-facing geometric F with an ember top bar.
 * The ink tile and off-white letter match the app's Gauge palette; the ember
 * bar is the daily calorie accent, never used for text.
 */
export function LogoMark({ size = 32, variant = 'tile' }: { size?: number; variant?: LogoVariant }) {
  const tile = variant === 'tile';
  const primary = tile ? C.bgCanvas : C.ink1;
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
      {tile ? <Rect x="0" y="0" width="64" height="64" rx="16" fill={C.ink1} /> : null}
      <Line x1="19.875" y1="18.25" x2="19.875" y2="45.75" stroke={primary} strokeWidth="6" strokeLinecap="round" />
      <Line x1="19.875" y1="18.25" x2="44.375" y2="18.25" stroke={C.ember} strokeWidth="6" strokeLinecap="round" />
      <Line x1="19.875" y1="32" x2="37.5" y2="32" stroke={primary} strokeWidth="6" strokeLinecap="round" />
    </Svg>
  );
}
