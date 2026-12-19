import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Text } from './ui';
import { C } from '@/theme';
import { formatKcal } from '@/lib/nutrition';
import { targetProgress } from '@/lib/analytics';

const N = 29;

export function gaugeTickPaths(litCount: number): { on: string; off: string } {
  let on = '';
  let off = '';
  for (let i = 0; i < N; i++) {
    const a = Math.PI + (Math.PI * i) / (N - 1);
    const x1 = (150 + 104 * Math.cos(a)).toFixed(1);
    const y1 = (150 + 104 * Math.sin(a)).toFixed(1);
    const x2 = (150 + 138 * Math.cos(a)).toFixed(1);
    const y2 = (150 + 138 * Math.sin(a)).toFixed(1);
    const seg = `M${x1} ${y1}L${x2} ${y2}`;
    if (i < litCount) on += seg;
    else off += seg;
  }
  return { on, off };
}

export type GaugeState = 'normal' | 'over' | 'none' | 'firstrun';

export function Gauge({
  eaten,
  target,
  litOverride,
  state,
  bigOverride,
  smallOverride,
}: {
  eaten: number;
  target: number | null;
  litOverride?: number;
  state?: GaugeState;
  bigOverride?: string;
  smallOverride?: string;
}) {
  const progress = targetProgress(eaten, target);
  const derivedState: GaugeState = !target || target <= 0 ? (state === 'firstrun' ? 'firstrun' : 'none') : eaten > target ? 'over' : 'normal';
  const gaugeState = state === 'firstrun' ? 'firstrun' : derivedState;
  const lit = litOverride !== undefined ? Math.max(0, Math.min(N, litOverride)) : progress.lit;
  const { on, off } = gaugeTickPaths(lit);
  const big = bigOverride ?? formatKcal(eaten);
  const small =
    smallOverride ??
    (gaugeState === 'firstrun'
      ? 'No target set yet'
      : gaugeState === 'none'
        ? 'Set a target'
        : gaugeState === 'over'
          ? `Over by ${formatKcal(eaten - (target ?? 0))} kcal`
          : `of ${formatKcal(target ?? 0)} kcal`);
  const a11y =
    target && target > 0
      ? `${formatKcal(eaten)} of ${formatKcal(target)} kcal eaten, ${progress.pct}%`
      : `${formatKcal(eaten)} kcal eaten, no target set`;
  const numberOpacity = useRef(new Animated.Value(1)).current;
  const previousKey = useRef(`${big}|${small}`);
  useEffect(() => {
    const key = `${big}|${small}`;
    if (previousKey.current !== key) {
      previousKey.current = key;
      Animated.sequence([
        Animated.timing(numberOpacity, { toValue: 0.35, duration: 75, useNativeDriver: true }),
        Animated.timing(numberOpacity, { toValue: 1, duration: 75, useNativeDriver: true }),
      ]).start();
    }
  }, [big, small, numberOpacity]);
  return (
    <View style={styles.wrap} accessible accessibilityRole="image" accessibilityLabel={a11y}>
      <Svg width={300} height={160} viewBox="0 0 300 160">
        <Path d={off} stroke={C.line} strokeWidth={8} strokeLinecap="round" />
        <Path d={on} stroke={C.ember} strokeWidth={8} strokeLinecap="round" />
      </Svg>
      <Animated.View style={[styles.center, { opacity: numberOpacity }]} pointerEvents="none">
        <Text style={styles.big}>{big}</Text>
        <Text style={styles.small}>{small}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 300,
    height: 160,
    alignSelf: 'center',
  },
  center: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 4,
    alignItems: 'center',
  },
  big: {
    fontSize: 52,
    fontWeight: '300',
    letterSpacing: -2,
    lineHeight: 54,
  },
  small: {
    fontSize: 14,
    color: C.ink2,
    marginTop: 4,
  },
});
