import React from 'react';
import Svg, { Path } from 'react-native-svg';
import { C } from '@/theme';

export function tickBarPaths(
  n: number,
  fraction: number,
  width: number,
  y1: number,
  y2: number,
): { on: string; off: string } {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const k = Math.round(n * clamped);
  let on = '';
  let off = '';
  for (let i = 0; i < n; i++) {
    const x = (3 + (i * (width - 6)) / (n - 1)).toFixed(1);
    const seg = `M${x} ${y1}V${y2}`;
    if (i < k) on += seg;
    else off += seg;
  }
  return { on, off };
}

export function TickBar({
  n,
  fraction,
  color = C.ember,
  width = 318,
  height = 12,
  strokeWidth = 4,
  y1 = 2,
  y2 = 10,
  accessibilityLabel,
}: {
  n: number;
  fraction: number;
  color?: string;
  width?: number;
  height?: number;
  strokeWidth?: number;
  y1?: number;
  y2?: number;
  accessibilityLabel?: string;
}) {
  const { on, off } = tickBarPaths(n, fraction, width, y1, y2);
  return (
    <Svg
      width="100%"
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      accessible={!!accessibilityLabel}
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      <Path d={off} stroke={C.line} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Path d={on} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}
