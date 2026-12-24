import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { BackButton } from './Buttons';
import { useReduceMotion } from './motion';
import { Text } from './ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';
import {
  BAR_HALF,
  HEAD_RADIUS,
  MOTION_TIMING,
  PLATE_RADIUS,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  WEIGHT_RADIUS,
  initialMotionPlayback,
  motionPlayback,
  motionPrimaryControl,
  type LiftMotion,
  type MotionPlaybackState,
  type MotionPose,
  type MotionPrimaryKind,
  type Point,
} from '@/lib/strength/motion';

type AnimatedNumber = Animated.AnimatedInterpolation<number> | number;
type AnimPoint = {
  x: Animated.AnimatedInterpolation<number>;
  y: Animated.AnimatedInterpolation<number>;
};

const AnimatedLine = Animated.createAnimatedComponent(Line) as unknown as React.ComponentType<{
  x1: AnimatedNumber;
  y1: AnimatedNumber;
  x2: AnimatedNumber;
  y2: AnimatedNumber;
  stroke: string;
  strokeWidth: number;
  strokeLinecap?: 'round' | 'butt';
  strokeLinejoin?: 'round';
}>;

const AnimatedCircle = Animated.createAnimatedComponent(Circle) as unknown as React.ComponentType<{
  cx: AnimatedNumber;
  cy: AnimatedNumber;
  r: number;
  fill: string;
}>;

type Direction = 'toEnd' | 'toStart';

function buildAnimatedPoints(pose: Animated.Value, frames: MotionPose[]) {
  const inputRange = frames.map((_, index) => index / (frames.length - 1));
  const point = (key: keyof MotionPose, offsetX = 0): AnimPoint | null => {
    const first = frames[0][key];
    if (!first) return null;
    const xs = frames.map((frame) => (frame[key] as Point).x + offsetX);
    const ys = frames.map((frame) => (frame[key] as Point).y);
    return {
      x: pose.interpolate({ inputRange, outputRange: xs }),
      y: pose.interpolate({ inputRange, outputRange: ys }),
    };
  };
  return {
    head: point('head')!,
    shoulder: point('shoulder')!,
    hip: point('hip')!,
    elbow: point('elbow')!,
    wrist: point('wrist')!,
    knee: point('knee')!,
    ankle: point('ankle')!,
    toe: point('toe')!,
    bar: point('bar'),
    barLeft: point('bar', -BAR_HALF),
    barRight: point('bar', BAR_HALF),
    weight: point('weight'),
  };
}

function MotionIllustration({
  movement,
  pose,
}: {
  movement: LiftMotion;
  pose: Animated.Value;
}) {
  const points = useMemo(
    () => buildAnimatedPoints(pose, movement.frames),
    [pose, movement.frames],
  );
  const scene = movement.scene;
  const hasBar = points.bar !== null && points.barLeft !== null && points.barRight !== null;
  const hasWeight = points.weight !== null;

  const renderBar = () => {
    if (!hasBar || !points.barLeft || !points.barRight) return null;
    return (
      <G>
        <AnimatedLine
          x1={points.barLeft.x}
          y1={points.barLeft.y}
          x2={points.barRight.x}
          y2={points.barRight.y}
          stroke={C.ink2}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <AnimatedCircle
          cx={points.barLeft.x}
          cy={points.barLeft.y}
          r={PLATE_RADIUS}
          fill={C.dockIdle}
        />
        <AnimatedCircle cx={points.barLeft.x} cy={points.barLeft.y} r={4} fill={C.bgSunken} />
        <AnimatedCircle
          cx={points.barRight.x}
          cy={points.barRight.y}
          r={PLATE_RADIUS}
          fill={C.dockIdle}
        />
        <AnimatedCircle cx={points.barRight.x} cy={points.barRight.y} r={4} fill={C.bgSunken} />
      </G>
    );
  };

  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
      accessible={false}
    >
      {scene.groundY !== null ? (
        <Line
          x1={20}
          y1={scene.groundY}
          x2={STAGE_WIDTH - 20}
          y2={scene.groundY}
          stroke={C.quiet}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      ) : null}

      {scene.bench ? (
        <G>
          {scene.bench.legXs.map((legX) => (
            <Line
              key={legX}
              x1={legX}
              y1={scene.bench!.legTop}
              x2={legX}
              y2={scene.bench!.legBottom}
              stroke={C.quiet}
              strokeWidth={5}
              strokeLinecap="round"
            />
          ))}
          <Rect
            x={scene.bench.x}
            y={scene.bench.y}
            width={scene.bench.width}
            height={scene.bench.height}
            rx={scene.bench.height / 2}
            fill={C.quiet}
          />
        </G>
      ) : null}

      {scene.rack ? (
        <G>
          {scene.rack.postXs.map((postX) => (
            <Line
              key={postX}
              x1={postX}
              y1={scene.rack!.postTopY}
              x2={postX}
              y2={scene.rack!.postBottomY}
              stroke={C.quiet}
              strokeWidth={5}
              strokeLinecap="round"
            />
          ))}
          <Line
            x1={scene.rack.x1}
            y1={scene.rack.barY}
            x2={scene.rack.x2}
            y2={scene.rack.barY}
            stroke={C.ink2}
            strokeWidth={5}
            strokeLinecap="round"
          />
        </G>
      ) : null}

      {scene.barLayer === 'back' ? renderBar() : null}

      <G>
        <AnimatedLine
          x1={points.shoulder.x}
          y1={points.shoulder.y}
          x2={points.hip.x}
          y2={points.hip.y}
          stroke={C.ink1}
          strokeWidth={16}
          strokeLinecap="round"
        />
        <AnimatedLine
          x1={points.hip.x}
          y1={points.hip.y}
          x2={points.knee.x}
          y2={points.knee.y}
          stroke={C.ink1}
          strokeWidth={12}
          strokeLinecap="round"
        />
        <AnimatedLine
          x1={points.knee.x}
          y1={points.knee.y}
          x2={points.ankle.x}
          y2={points.ankle.y}
          stroke={C.ink1}
          strokeWidth={10}
          strokeLinecap="round"
        />
        <AnimatedLine
          x1={points.ankle.x}
          y1={points.ankle.y}
          x2={points.toe.x}
          y2={points.toe.y}
          stroke={C.ink1}
          strokeWidth={8}
          strokeLinecap="round"
        />
        <AnimatedLine
          x1={points.shoulder.x}
          y1={points.shoulder.y}
          x2={points.elbow.x}
          y2={points.elbow.y}
          stroke={C.ink1}
          strokeWidth={10}
          strokeLinecap="round"
        />
        <AnimatedLine
          x1={points.elbow.x}
          y1={points.elbow.y}
          x2={points.wrist.x}
          y2={points.wrist.y}
          stroke={C.ink1}
          strokeWidth={9}
          strokeLinecap="round"
        />
        <AnimatedLine
          x1={points.shoulder.x}
          y1={points.shoulder.y}
          x2={points.head.x}
          y2={points.head.y}
          stroke={C.ink1}
          strokeWidth={7}
          strokeLinecap="round"
        />
        <AnimatedCircle
          cx={points.head.x}
          cy={points.head.y}
          r={HEAD_RADIUS}
          fill={C.ink1}
        />
      </G>

      {scene.barLayer === 'front' ? renderBar() : null}

      {hasWeight && points.weight ? (
        <G>
          <AnimatedLine
            x1={points.hip.x}
            y1={points.hip.y}
            x2={points.weight.x}
            y2={points.weight.y}
            stroke={C.dockIdle}
            strokeWidth={3}
            strokeLinecap="round"
          />
          <AnimatedCircle
            cx={points.weight.x}
            cy={points.weight.y}
            r={WEIGHT_RADIUS}
            fill={C.dockIdle}
          />
          <AnimatedCircle cx={points.weight.x} cy={points.weight.y} r={4} fill={C.bgSunken} />
        </G>
      ) : null}
    </Svg>
  );
}

function ControlGlyph({
  kind,
  color,
  size = 18,
}: {
  kind: MotionPrimaryKind | 'replay';
  color: string;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      {kind === 'play' ? <Path d="M8.5 6.8v10.4l8.6-5.2z" fill={color} /> : null}
      {kind === 'pause' ? (
        <Path
          d="M9 7v10M15 7v10"
          fill="none"
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
        />
      ) : null}
      {kind === 'endPose' ? (
        <>
          <Path d="M7 7.5 13.5 12 7 16.5z" fill={color} />
          <Path d="M16.5 7v10" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" />
        </>
      ) : null}
      {kind === 'startPose' ? (
        <>
          <Path d="M17 7.5 10.5 12 17 16.5z" fill={color} />
          <Path d="M7.5 7v10" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" />
        </>
      ) : null}
      {kind === 'replay' ? (
        <Path
          d="M5 12a7 7 0 1 0 2.1-5M5 4.5V8h3.5"
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
    </Svg>
  );
}

/** Compact play affordance on lift detail. Only rendered for mapped exercises. */
export function ViewMovementButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="View movement"
      android_ripple={{ color: C.rippleDark, borderless: false }}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}
    >
      <View style={styles.triggerIcon}>
        <ControlGlyph kind="play" color={C.inkInverse} size={15} />
      </View>
      <Text style={styles.triggerText}>View movement</Text>
    </Pressable>
  );
}

export function MovementSheet({
  visible,
  movement,
  title,
  onClose,
}: {
  visible: boolean;
  movement: LiftMotion;
  title: string;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const reduceMotionRef = useRef(reduceMotion);
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const appActiveRef = useRef(appActive);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [playback, setPlayback] = useState<MotionPlaybackState>(() =>
    initialMotionPlayback(reduceMotion),
  );
  const playbackRef = useRef(playback);
  const pose = useRef(new Animated.Value(0)).current;
  const poseValueRef = useRef(0);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const directionRef = useRef<Direction>('toEnd');
  const playingRef = useRef(false);

  const clearAnimation = useCallback(() => {
    const current = animationRef.current;
    animationRef.current = null;
    if (current) current.stop();
  }, []);

  const setPoseValue = useCallback(
    (value: number) => {
      poseValueRef.current = value;
      pose.setValue(value);
    },
    [pose],
  );

  const applyPlayback = useCallback((next: MotionPlaybackState) => {
    playbackRef.current = next;
    setPlayback(next);
  }, []);

  const animateLegRef = useRef<(from: Direction) => void>(() => {});
  const animateLeg = useCallback(
    (from: Direction) => {
      clearAnimation();
      directionRef.current = from;
      const target = from === 'toEnd' ? 1 : 0;
      const fullDuration = from === 'toEnd' ? MOTION_TIMING.downMs : MOTION_TIMING.upMs;
      const remaining = Math.min(1, Math.max(0.001, Math.abs(target - poseValueRef.current)));
      const leg = Animated.timing(pose, {
        toValue: target,
        duration: Math.max(MOTION_TIMING.minLegMs, fullDuration * remaining),
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      });
      const holdMs = from === 'toEnd' ? MOTION_TIMING.bottomHoldMs : MOTION_TIMING.topHoldMs;
      const sequence = Animated.sequence([leg, Animated.delay(holdMs)]);
      animationRef.current = sequence;
      sequence.start(({ finished }) => {
        if (!finished || animationRef.current !== sequence) return;
        animationRef.current = null;
        if (
          !playingRef.current ||
          !visibleRef.current ||
          !appActiveRef.current ||
          reduceMotionRef.current
        ) {
          return;
        }
        animateLegRef.current(from === 'toEnd' ? 'toStart' : 'toEnd');
      });
    },
    [clearAnimation, pose],
  );
  animateLegRef.current = animateLeg;

  useEffect(() => {
    const id = pose.addListener(({ value }) => {
      poseValueRef.current = value;
    });
    return () => {
      pose.removeListener(id);
      clearAnimation();
      playingRef.current = false;
    };
  }, [clearAnimation, pose]);

  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
    clearAnimation();
    playingRef.current = false;
    directionRef.current = 'toEnd';
    setPoseValue(0);
    const next = motionPlayback(playbackRef.current, {
      type: 'setReducedMotion',
      value: reduceMotion,
    });
    if (next !== playbackRef.current) applyPlayback(next);
  }, [applyPlayback, clearAnimation, reduceMotion, setPoseValue]);

  useEffect(() => {
    clearAnimation();
    playingRef.current = false;
    directionRef.current = 'toEnd';
    setPoseValue(0);
    const next = initialMotionPlayback(reduceMotionRef.current);
    if (visible) {
      applyPlayback(next);
    } else if (
      playbackRef.current.playing ||
      playbackRef.current.atEnd ||
      playbackRef.current.reducedMotion !== next.reducedMotion
    ) {
      applyPlayback(next);
    }
  }, [applyPlayback, clearAnimation, setPoseValue, visible]);

  const stopForBackground = useCallback(() => {
    playingRef.current = false;
    clearAnimation();
    const next = motionPlayback(playbackRef.current, { type: 'background' });
    if (next !== playbackRef.current) applyPlayback(next);
  }, [applyPlayback, clearAnimation]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const active = state === 'active';
      setAppActive(active);
      appActiveRef.current = active;
      if (!active) stopForBackground();
    });
    return () => sub.remove();
  }, [stopForBackground]);

  const handlePlayPause = useCallback(() => {
    haptics.tap();
    const next = motionPlayback(playbackRef.current, { type: 'playPause' });
    applyPlayback(next);
    if (next.reducedMotion) {
      clearAnimation();
      playingRef.current = false;
      setPoseValue(next.atEnd ? 1 : 0);
      return;
    }
    if (next.playing) {
      playingRef.current = true;
      if (visibleRef.current && appActiveRef.current) animateLeg(directionRef.current);
    } else {
      playingRef.current = false;
      clearAnimation();
    }
  }, [animateLeg, applyPlayback, clearAnimation, setPoseValue]);

  const handleReplay = useCallback(() => {
    haptics.tap();
    const next = motionPlayback(playbackRef.current, { type: 'replay' });
    applyPlayback(next);
    clearAnimation();
    directionRef.current = 'toEnd';
    setPoseValue(0);
    if (next.reducedMotion) {
      playingRef.current = false;
      return;
    }
    playingRef.current = true;
    if (visibleRef.current && appActiveRef.current) animateLeg('toEnd');
  }, [animateLeg, applyPlayback, clearAnimation, setPoseValue]);

  const handleClose = useCallback(() => {
    clearAnimation();
    playingRef.current = false;
    setPoseValue(0);
    applyPlayback(initialMotionPlayback(reduceMotionRef.current));
    onClose();
  }, [applyPlayback, clearAnimation, onClose, setPoseValue]);

  const primary = motionPrimaryControl(playback);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
      statusBarTranslucent
    >
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <BackButton label="Close" onPress={handleClose} />
            <Text style={styles.title} numberOfLines={2}>
              {title}
            </Text>
          </View>
          <View
            style={styles.stage}
            accessible
            accessibilityRole="image"
            accessibilityLabel={movement.aria}
          >
            <MotionIllustration movement={movement} pose={pose} />
          </View>
          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={primary.accessibilityLabel}
              android_ripple={{ color: C.rippleLight }}
              onPress={handlePlayPause}
              style={({ pressed }) => [
                styles.control,
                styles.primaryControl,
                pressed && styles.pressed,
              ]}
            >
              <ControlGlyph kind={primary.kind} color={C.inkInverse} />
              <Text style={styles.primaryLabel}>{primary.text}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Replay"
              android_ripple={{ color: C.rippleDark }}
              onPress={handleReplay}
              style={({ pressed }) => [
                styles.control,
                styles.replayControl,
                pressed && styles.pressed,
              ]}
            >
              <ControlGlyph kind="replay" color={C.ink1} />
              <Text style={styles.replayLabel}>Replay</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  trigger: {
    alignSelf: 'flex-start',
    minHeight: 48,
    borderRadius: 24,
    paddingLeft: 8,
    paddingRight: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.bgCard,
    overflow: 'hidden',
  },
  triggerIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.ink1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  triggerText: {
    fontSize: 15,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.86,
  },
  overlay: {
    flex: 1,
    backgroundColor: C.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    backgroundColor: C.bgCard,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.bgTrack,
    alignSelf: 'center',
    marginBottom: 8,
  },
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    flex: 1,
    fontSize: 18,
    lineHeight: 22,
  },
  stage: {
    marginTop: 12,
    width: '100%',
    aspectRatio: STAGE_WIDTH / STAGE_HEIGHT,
    borderRadius: 26,
    backgroundColor: C.bgSunken,
    overflow: 'hidden',
  },
  controls: {
    marginTop: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  control: {
    minHeight: 48,
    minWidth: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  primaryControl: {
    backgroundColor: C.ink1,
  },
  replayControl: {
    backgroundColor: C.bgSunken,
  },
  primaryLabel: {
    color: C.inkInverse,
    fontSize: 15,
    fontWeight: '500',
  },
  replayLabel: {
    color: C.ink1,
    fontSize: 15,
    fontWeight: '500',
  },
});
