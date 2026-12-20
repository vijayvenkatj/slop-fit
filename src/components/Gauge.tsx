import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Text } from './ui';
import { C } from '@/theme';
import { formatKcal } from '@/lib/nutrition';
import { targetProgress } from '@/lib/analytics';
import { useReduceMotion } from './motion';
import { consumeLogPulse } from '@/state/logPulse';
import { todayGauge } from '@/lib/haptics';

const N = 29;

const segments = Array.from({ length: N }, (_, i) => {
  const angle = Math.PI + (Math.PI * i) / (N - 1);
  const point = (radius: number) =>
    `${(150 + radius * Math.cos(angle)).toFixed(1)} ${(150 + radius * Math.sin(angle)).toFixed(1)}`;
  return `M${point(104)}L${point(138)}`;
});

function GaugeTicks({ date, focused, lit }: { date: string; focused: boolean; lit: number }) {
  const reduce = useReduceMotion();
  const [shown, setShown] = useState(0);
  const previousDate = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (!focused) return;
    const pulse = consumeLogPulse(date);
    const entering = previousDate.current !== date;
    previousDate.current = date;
    const animate = !reduce && lit > 0 && (entering || pulse !== null);
    setShown(animate ? 0 : lit);
    if (!animate && pulse === null) return;

    // Give the save confirmation time to finish before starting the tick composition.
    let interval: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      if (pulse !== null) todayGauge(lit);
      if (!animate) return;
      const tickMs = pulse === null ? 12 : Math.min(100, Math.round(900 / lit));
      let count = 0;
      interval = setInterval(() => {
        setShown(++count);
        if (count === lit) clearInterval(interval);
      }, tickMs);
    }, pulse === null ? 0 : 170);
    return () => {
      clearTimeout(start);
      clearInterval(interval);
    };
  }, [date, focused, lit, reduce]);

  return (
    <Svg width={300} height={160} viewBox="0 0 300 160">
      <Path d={segments.slice(shown).join('')} stroke={C.line} strokeWidth={8} strokeLinecap="round" />
      <Path d={segments.slice(0, shown).join('')} stroke={C.ember} strokeWidth={8} strokeLinecap="round" />
    </Svg>
  );
}

export type GaugeState = 'normal' | 'over' | 'none' | 'firstrun';

export function Gauge({
  eaten,
  target,
  date,
  focused,
  state,
  bigOverride,
  smallOverride,
}: {
  eaten: number;
  target: number | null;
  date: string;
  focused: boolean;
  state?: GaugeState;
  bigOverride?: string;
  smallOverride?: string;
}) {
  const progress = targetProgress(eaten, target);
  const derivedState: GaugeState = !target || target <= 0 ? (state === 'firstrun' ? 'firstrun' : 'none') : eaten > target ? 'over' : 'normal';
  const gaugeState = state === 'firstrun' ? 'firstrun' : derivedState;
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
  const reduce = useReduceMotion();
  const [displayed, setDisplayed] = useState({ big, small });
  const shownKey = useRef(`${big}|${small}`);
  const numberAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const key = `${big}|${small}`;
    if (shownKey.current === key) return;
    shownKey.current = key;
    if (reduce) {
      setDisplayed({ big, small });
      numberAnim.setValue(1);
      return;
    }
    // Old value eases up and fades, then the new value settles in with a
    // soft 6 px slide. The gauge ticks are the main event; this stays light.
    const out = Animated.timing(numberAnim, {
      toValue: 0,
      duration: 85,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    out.start(({ finished }) => {
      if (!finished) return;
      setDisplayed({ big, small });
      numberAnim.setValue(0);
      Animated.timing(numberAnim, {
        toValue: 1,
        duration: 230,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });
    return () => out.stop();
  }, [big, small, numberAnim, reduce]);

  const numberY = numberAnim.interpolate({ inputRange: [0, 1], outputRange: [6, 0] });
  const numberScale = numberAnim.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] });
  return (
    <View style={styles.wrap} accessible accessibilityRole="image" accessibilityLabel={a11y}>
      <GaugeTicks date={date} focused={focused} lit={progress.lit} />
      <Animated.View
        style={[
          styles.center,
          {
            opacity: numberAnim,
            transform: [{ translateY: numberY }, { scale: numberScale }],
          },
        ]}
        pointerEvents="none"
      >
        <Text style={styles.big}>{displayed.big}</Text>
        <Text style={styles.small}>{displayed.small}</Text>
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
