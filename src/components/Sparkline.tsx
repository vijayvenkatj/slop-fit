import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { C } from '@/theme';

export function Sparkline({
  values,
  width = 96,
  height = 30,
  strokeWidth = 2,
  color = C.ink1,
}: {
  values: number[];
  width?: number;
  height?: number;
  strokeWidth?: number;
  color?: string;
}) {
  const path = useMemo(() => {
    if (!values || values.length === 0) return '';
    const clean = values.map((v) => (Number.isFinite(v) ? v : 0));
    const min = Math.min(...clean);
    const max = Math.max(...clean);
    const span = max - min || 1;
    const n = clean.length;
    return clean
      .map((v, i) => {
        const x = n === 1 ? width / 2 : 3 + (i * (width - 6)) / (n - 1);
        const y = height - 4 - ((v - min) / span) * (height - 8);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [values, width, height]);
  if (!path) {
    return (
      <View
        style={{
          width: '100%',
          height,
          borderBottomWidth: 1,
          borderBottomColor: C.line,
        }}
      />
    );
  }
  return (
    <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <Path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </Svg>
  );
}
