import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';
import { useReduceMotion } from './motion';

export interface SegmentOption<T extends string> {
  label: string;
  value: T;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  height = 56,
  fontSize = 16,
  style,
  accessibilityLabel,
  width,
  variant = 'ink',
  hitSlop,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  height?: number;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  width?: number;
  variant?: 'ink' | 'card';
  hitSlop?: { top?: number; right?: number; bottom?: number; left?: number };
}) {
  const radius = height / 2;
  const padding = 4;
  const itemRadius = radius - padding;
  const reduce = useReduceMotion();
  const [trackWidth, setTrackWidth] = useState(width ?? 0);
  const thumbX = useRef(new Animated.Value(0)).current;
  const laidOut = useRef(false);
  const activeIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );
  const contentWidth = Math.max(0, trackWidth - padding * 2);
  const itemWidth = contentWidth > 0 ? contentWidth / options.length : 0;
  const targetX = activeIndex * itemWidth;

  useEffect(() => {
    if (itemWidth <= 0) return;
    if (!laidOut.current) {
      laidOut.current = true;
      thumbX.setValue(targetX);
      return;
    }
    if (reduce) {
      thumbX.setValue(targetX);
      return;
    }
    const anim = Animated.spring(thumbX, {
      toValue: targetX,
      useNativeDriver: true,
      speed: 22,
      bounciness: 3,
    });
    anim.start();
    return () => anim.stop();
  }, [itemWidth, reduce, targetX, thumbX]);

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - trackWidth) > 0.5) {
          if (!laidOut.current) {
            const initialItemWidth = (w - padding * 2) / options.length;
            thumbX.setValue(activeIndex * Math.max(0, initialItemWidth));
            laidOut.current = true;
          }
          setTrackWidth(w);
        }
      }}
      style={[
        styles.track,
        {
          height,
          borderRadius: radius,
          padding,
          width,
        },
        style,
      ]}
    >
      {itemWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              left: padding,
              top: padding,
              width: itemWidth,
              height: height - padding * 2,
              borderRadius: itemRadius,
              backgroundColor: variant === 'card' ? C.bgCard : C.ink1,
              transform: [{ translateX: thumbX }],
            },
          ]}
        />
      ) : null}
      {options.map((opt) => {
        const active = opt.value === value;
        const activeText = variant === 'card' ? C.ink1 : C.inkInverse;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="button"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected: active }}
            hitSlop={hitSlop}
            android_ripple={{ color: active ? C.rippleLight : C.rippleDark, borderless: false }}
            onPress={() => {
              if (!active) {
                haptics.segmentTick();
                onChange(opt.value);
              }
            }}
            style={({ pressed }) => [
              styles.item,
              { borderRadius: itemRadius, overflow: 'hidden' },
              pressed && !active && { opacity: 0.7 },
            ]}
          >
            <Text style={[styles.label, { fontSize, color: active ? activeText : C.ink1 }]}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: C.bgTrack,
    overflow: 'hidden',
  },
  thumb: {
    position: 'absolute',
    backgroundColor: C.ink1,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    textAlign: 'center',
  },
});
