import React, { useLayoutEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useReduceMotion } from './motion';
import { CHART_REVEAL, rangeRevealDecision } from '@/lib/strength/chartMotion';
import type { StrengthRange } from '@/lib/strength/types';

/**
 * Reveals changed chart data (not axes) with a short native opacity and
 * translation settle when the user changes range. Instant on mount, on passive
 * updates and when reduced motion is on. Re-runs always settle fully at 1.
 */
export function ChartRangeReveal({
  range,
  style,
  children,
}: {
  range: StrengthRange;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduce = useReduceMotion();
  const progress = useRef(new Animated.Value(1)).current;
  const previousRange = useRef<StrengthRange | null>(null);

  useLayoutEffect(() => {
    const decision = rangeRevealDecision(previousRange.current, range, reduce);
    previousRange.current = range;
    if (decision === 'none') return;
    progress.stopAnimation();
    if (decision === 'instant') {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: CHART_REVEAL.durationMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [progress, range, reduce]);

  const opacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [CHART_REVEAL.startOpacity, 1],
  });
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [CHART_REVEAL.distance, 0],
  });

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[style, { opacity, transform: [{ translateY }] }]}
    >
      {children}
    </Animated.View>
  );
}
