import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';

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
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  height?: number;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  width?: number;
}) {
  const radius = height / 2;
  const padding = 4;
  const itemRadius = radius - padding;
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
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
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="button"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                haptics.segmentTick();
                onChange(opt.value);
              }
            }}
            style={[
              styles.item,
              { borderRadius: itemRadius, backgroundColor: active ? C.ink1 : 'transparent' },
            ]}
          >
            <Text style={[styles.label, { fontSize, color: active ? C.inkInverse : C.ink1 }]}>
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
