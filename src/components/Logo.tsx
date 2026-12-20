import React from 'react';
import Svg, { ClipPath, Defs, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import { Text } from './ui';
import { BRAND, C } from '@/theme';

// Geometry lives in a 64 x 64 artboard and mirrors scripts/build-logo.py.
const PILL_P1 = [18.055, 46.773] as const;
const PILL_P2 = [43.648, 32.008] as const;
const PILL_W = 11.484;
const TOP_P1 = [16.25, 28.398] as const;
const TOP_P2 = [39.219, 14.781] as const;
const TOP_W = 10.828;
const CUT_POINTS = '0,0 34.683,0 32.127,40 0,40';
const LEAF_D =
  'M36.102 23.477 C35.70 21.95 35.78 19.75 36.85 17.85 C37.85 15.65 39.62 13.45 41.95 12.32 ' +
  'C44.40 11.15 47.65 11.02 50.40 11.38 C52.10 11.58 53.32 11.95 53.30 12.95 ' +
  'C53.28 13.72 52.90 14.50 52.32 15.30 C50.60 17.90 48.20 19.70 45.62 21.18 ' +
  'C42.30 22.78 39.00 23.30 36.102 23.477 Z';

export type LogoVariant = 'tile' | 'mark';

/**
 * SlopFit symbol: two forward-leaning strokes and an ember leaf petal.
 * Reads as an S / progress bars with a food-leaf accent; works without the wordmark.
 */
export function LogoMark({ size = 32, variant = 'tile' }: { size?: number; variant?: LogoVariant }) {
  const tile = variant === 'tile';
  const primary = tile ? C.bgCanvas : C.ink1;
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessible={false}>
      <Defs>
        <ClipPath id="slopfit-cut">
          <Polygon points={CUT_POINTS} />
        </ClipPath>
      </Defs>
      {tile ? <Rect x="0" y="0" width="64" height="64" rx="15" fill={C.ink1} /> : null}
      <G transform={tile ? 'translate(32 32) scale(0.94) translate(-32 -32)' : undefined}>
        <Line
          x1={PILL_P1[0]}
          y1={PILL_P1[1]}
          x2={PILL_P2[0]}
          y2={PILL_P2[1]}
          stroke={primary}
          strokeWidth={PILL_W}
          strokeLinecap="round"
        />
        <G clipPath="url(#slopfit-cut)">
          <Line
            x1={TOP_P1[0]}
            y1={TOP_P1[1]}
            x2={TOP_P2[0]}
            y2={TOP_P2[1]}
            stroke={primary}
            strokeWidth={TOP_W}
            strokeLinecap="round"
          />
        </G>
        <Path d={LEAF_D} fill={C.ember} />
      </G>
    </Svg>
  );
}

/** Inter Tight Bold wordmark. Use next to the symbol or standalone. */
export function LogoWordmark({
  size = 20,
  color = C.ink1,
  style,
}: {
  size?: number;
  color?: string;
  style?: object;
}) {
  return (
    <Text
      maxFontSizeMultiplier={1.1}
      style={[
        {
          fontSize: size,
          fontWeight: '700',
          letterSpacing: -size * 0.02,
          color,
          lineHeight: size * 1.12,
        },
        style,
      ]}
    >
      {BRAND.name}
    </Text>
  );
}
