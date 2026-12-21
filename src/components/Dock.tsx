import React, { useEffect, useRef, useState } from 'react';
import { Animated, Keyboard, Platform, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Icon, type IconName } from './ui';
import { ScalePressable, useReduceMotion } from './motion';
import * as haptics from '@/lib/haptics';
import { C } from '@/theme';
import { todayKey } from '@/lib/dates';
import { getViewedDate } from '@/state/viewedDate';

const icons: Record<string, IconName> = {
  index: 'home',
  foods: 'menu',
  progress: 'bars',
  me: 'user',
};

function DockTabButton({
  label,
  icon,
  active,
  onPress,
}: {
  label: string;
  icon: IconName;
  active: boolean;
  onPress: () => void;
}) {
  const reduce = useReduceMotion();
  const selected = useRef(new Animated.Value(active ? 1 : 0)).current;
  useEffect(() => {
    const toValue = active ? 1 : 0;
    if (reduce) selected.setValue(toValue);
    else Animated.timing(selected, { toValue, duration: 160, useNativeDriver: true }).start();
  }, [active, reduce, selected]);
  const iconScale = selected.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });

  return (
    <ScalePressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      android_ripple={{ color: C.rippleLight, borderless: true }}
      scaleTo={0.9}
      onPress={onPress}
      style={styles.tab}
    >
      <Animated.View style={{ transform: [{ scale: iconScale }] }}>
        <Icon name={icon} size={22} color={active ? C.inkInverse : C.dockIdle} strokeWidth={1.8} />
      </Animated.View>
      <Animated.View
        style={[
          styles.dot,
          { backgroundColor: C.inkInverse, transform: [{ scale: selected }] },
        ]}
      />
    </ScalePressable>
  );
}

export function Dock({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const [keyboardShown, setKeyboardShown] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => setKeyboardShown(true));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const focused = state.routes[state.index];
  const tabs = state.routes.map(route => (
    <DockTabButton
      key={route.key}
      label={descriptors[route.key].options.title ?? route.name}
      icon={icons[route.name]}
      active={route.key === focused.key}
      onPress={() => {
        haptics.tap();
        const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
        if (route.key !== focused.key && !event.defaultPrevented) navigateToTab(route.key);
      }}
    />
  ));

  return (
    <View
      style={[styles.dock, { bottom: insets.bottom + 8 }, keyboardShown && styles.hidden]}
      accessibilityRole="tablist"
      accessibilityLabel="Main"
    >
      {tabs.slice(0, 2)}
      <ScalePressable
        accessibilityRole="button"
        accessibilityLabel="Log food"
        android_ripple={{ color: C.rippleDark, borderless: true }}
        scaleTo={0.9}
        onPress={() => {
          haptics.tap();
          router.push({
            pathname: '/search',
            params: {
              date: focused.name === 'index' ? getViewedDate(todayKey()) : todayKey(),
            },
          });
        }}
        style={styles.plus}
      >
        <Icon name="plus" size={22} color={C.ink1} strokeWidth={2.4} />
      </ScalePressable>
      {tabs.slice(2)}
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
  hidden: {
    display: 'none',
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
