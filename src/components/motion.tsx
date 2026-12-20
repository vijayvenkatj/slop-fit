import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

let reduceMotionEnabled = false;
let reduceMotionStarted = false;
const reduceMotionSubscribers = new Set<() => void>();

function notifyReduceMotion(value: boolean) {
  if (reduceMotionEnabled === value) return;
  reduceMotionEnabled = value;
  for (const fn of reduceMotionSubscribers) fn();
}

function subscribeReduceMotion(listener: () => void): () => void {
  if (!reduceMotionStarted) {
    reduceMotionStarted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(notifyReduceMotion)
      .catch(() => {});
    AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => notifyReduceMotion(!!value));
  }
  reduceMotionSubscribers.add(listener);
  return () => {
    reduceMotionSubscribers.delete(listener);
  };
}

/** Single shared reduce-motion subscription for every animated component. */
export function useReduceMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduceMotion,
    () => reduceMotionEnabled,
    () => false,
  );
}

/** Subtle entrance: fade up 10 px with an ease-out curve. Runs once on mount. */
export function Reveal({
  children,
  delay = 0,
  distance = 10,
  duration = 300,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  distance?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReduceMotion();
  const progress = useRef(new Animated.Value(reduce ? 1 : 0)).current;

  useEffect(() => {
    if (reduce) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [delay, duration, progress, reduce]);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] });
  return (
    <Animated.View style={[style, { opacity: progress, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

/** Subtle 0.96 -> 1 spring whenever its value changes (amount and weight readouts). */
export function PopValue({
  value,
  children,
  style,
  ...rest
}: ViewProps & { value: string | number; children?: React.ReactNode }) {
  const reduce = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const previous = useRef(String(value));
  useEffect(() => {
    const next = String(value);
    if (previous.current === next) return;
    previous.current = next;
    if (reduce) return;
    scale.stopAnimation();
    scale.setValue(0.95);
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 28, bounciness: 7 }).start();
  }, [reduce, scale, value]);
  return (
    <Animated.View {...rest} style={[style, { transform: [{ scale }] }]}>
      {children}
    </Animated.View>
  );
}

/** Small pop-in for dots and badges, with a springy settle. */
export function PopIn({
  children,
  delay = 0,
  style,
}: {
  children?: React.ReactNode;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReduceMotion();
  const scale = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) {
      scale.setValue(1);
      return;
    }
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 8 }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [delay, reduce, scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

/** Grows a bar upward from its bottom edge on mount. */
export function GrowBar({
  delay = 0,
  style,
  children,
}: {
  delay?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}) {
  const reduce = useReduceMotion();
  const grow = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) {
      grow.setValue(1);
      return;
    }
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(grow, {
        toValue: 1,
        duration: 460,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [delay, grow, reduce]);
  return (
    <Animated.View style={[style, { transformOrigin: 'bottom', transform: [{ scaleY: grow }] }]}>
      {children}
    </Animated.View>
  );
}

/**
 * Pressable with a tactile spring scale. Used on cards, tiles, dock tabs and
 * pill buttons. Haptics stay owned by the callers so each action fires once.
 */
export function ScalePressable({
  style,
  scaleTo = 0.97,
  onPressIn,
  onPressOut,
  disabled,
  children,
  ...rest
}: Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  children?: React.ReactNode;
}) {
  const reduce = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;

  const animateTo = (to: number, release: boolean) => {
    if (reduce) return;
    Animated.spring(scale, {
      toValue: to,
      useNativeDriver: true,
      speed: release ? 26 : 42,
      bounciness: release ? 5 : 0,
    }).start();
  };

  const handlePressIn = (e: GestureResponderEvent) => {
    if (!disabled) animateTo(scaleTo, false);
    onPressIn?.(e);
  };
  const handlePressOut = (e: GestureResponderEvent) => {
    animateTo(1, true);
    onPressOut?.(e);
  };

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[style, { transform: [{ scale }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}
