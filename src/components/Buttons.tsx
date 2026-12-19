import React from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import { Icon, Text, type IconName } from './ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';

export function RoundButton({
  icon,
  label,
  onPress,
  size = 48,
  bg = C.bgCard,
  color = C.ink1,
  iconSize = 20,
  strokeWidth = 1.6,
  style,
  silent,
}: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  size?: number;
  bg?: string;
  color?: string;
  iconSize?: number;
  strokeWidth?: number;
  style?: StyleProp<ViewStyle>;
  silent?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: bg === C.ink1 ? C.rippleLight : C.rippleDark, borderless: false }}
      onPress={() => {
        if (!silent) haptics.tap();
        if (onPress) onPress();
      }}
      style={({ pressed }) => [
        styles.round,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg },
        pressed && styles.pressed,
        style,
      ]}
    >
      <Icon name={icon} size={iconSize} color={color} strokeWidth={strokeWidth} />
    </Pressable>
  );
}

export function BackButton({ label = 'Back', onPress }: { label?: string; onPress?: () => void }) {
  return (
    <RoundButton
      icon={label === 'Close' ? 'close' : 'back'}
      label={label}
      onPress={() => {
        if (onPress) onPress();
        else if (router.canGoBack()) router.back();
        else router.replace('/' as never);
      }}
    />
  );
}

export function PrimaryButton({
  label,
  onPress,
  disabled,
  variant = 'primary',
  height = 56,
  style,
  accessibilityLabel,
  silent,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'sunken';
  height?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  silent?: boolean;
}) {
  const bg = disabled
    ? C.bgTrack
    : variant === 'primary'
      ? C.ink1
      : variant === 'secondary'
        ? C.bgCard
        : C.bgSunken;
  const fg = disabled ? C.ink2 : variant === 'primary' ? C.inkInverse : C.ink1;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      android_ripple={{ color: variant === 'primary' ? C.rippleLight : C.rippleDark }}
      disabled={disabled}
      onPress={() => {
        if (!silent) haptics.tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.primary,
        { height, borderRadius: height / 2, backgroundColor: bg },
        pressed && styles.pressed,
        style,
      ]}
    >
      <Text style={[styles.primaryLabel, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function LinkText({
  label,
  onPress,
  color = C.ink1,
  style,
}: {
  label: string;
  onPress: () => void;
  color?: string;
  style?: object;
}) {
  return (
    <Text
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={[{ textDecorationLine: 'underline', fontSize: 14, color }, style]}
    >
      {label}
    </Text>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected }}
      onPress={() => {
        if (onPress) {
          haptics.segmentTick();
          onPress();
        }
      }}
      style={[
        styles.chip,
        { backgroundColor: selected ? C.ink1 : C.bgCard },
      ]}
    >
      <Text style={{ fontSize: 14, color: selected ? C.inkInverse : C.ink1 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  round: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pressed: {
    opacity: 0.86,
    transform: [{ scale: 0.96 }],
  },
  primary: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  primaryLabel: {
    fontSize: 16,
    fontWeight: '500',
  },
  chip: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
