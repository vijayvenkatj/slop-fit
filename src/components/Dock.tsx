import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Text, type IconName } from './ui';
import * as haptics from '@/lib/haptics';
import { C } from '@/theme';
import { todayKey } from '@/lib/dates';
import { getViewedDate } from '@/state/viewedDate';

export type DockTab = 'today' | 'foods' | 'progress' | 'me';

const LEFT: { id: DockTab; label: string; icon: IconName; route: string }[] = [
  { id: 'today', label: 'Today', icon: 'flame', route: '/' },
  { id: 'foods', label: 'Foods', icon: 'carbs', route: '/foods' },
];

const RIGHT: { id: DockTab; label: string; icon: IconName; route: string }[] = [
  { id: 'progress', label: 'Progress', icon: 'scale', route: '/progress' },
  { id: 'me', label: 'Me', icon: 'target', route: '/me' },
];

function dockIcon(id: DockTab): IconName {
  switch (id) {
    case 'today':
      return 'home';
    case 'foods':
      return 'menu';
    case 'progress':
      return 'bars';
    case 'me':
      return 'user';
  }
}

function defaultMealParam(): string {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 19) return 'snacks';
  return 'dinner';
}

function DockTabButton({ tab, active }: { tab: { id: DockTab; label: string; route: string }; active: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected: active }}
      android_ripple={{ color: C.rippleLight, borderless: true }}
      onPress={() => {
        if (!active) {
          haptics.tap();
          router.replace(tab.route as never);
        }
      }}
      style={({ pressed }) => [styles.tab, pressed && { opacity: 0.75 }]}
    >
      <Icon name={dockIcon(tab.id)} size={22} color={active ? C.inkInverse : C.dockIdle} strokeWidth={1.8} />
      <View style={[styles.dot, { backgroundColor: active ? C.inkInverse : 'transparent' }]} />
    </Pressable>
  );
}

export function Dock({ active }: { active: DockTab }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.dock, { bottom: insets.bottom + 8 }]} accessibilityRole="tablist" accessibilityLabel="Main">
      {LEFT.map((t) => (
        <DockTabButton key={t.id} tab={t} active={active === t.id} />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Log food"
        android_ripple={{ color: C.rippleDark, borderless: true }}
        onPress={() => {
          haptics.tap();
          router.push({
            pathname: '/search',
            params: {
              meal: defaultMealParam(),
              date: active === 'today' ? getViewedDate(todayKey()) : todayKey(),
            },
          } as never);
        }}
        style={styles.plus}
      >
        <Icon name="plus" size={22} color={C.ink1} strokeWidth={2.4} />
      </Pressable>
      {RIGHT.map((t) => (
        <DockTabButton key={t.id} tab={t} active={active === t.id} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: 64,
    borderRadius: 32,
    backgroundColor: C.ink1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    elevation: 8,
    zIndex: 20,
  },
  tab: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  plus: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: C.inkInverse,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
