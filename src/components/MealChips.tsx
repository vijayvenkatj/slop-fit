import React from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';
import { C } from '@/theme';
import { MEAL_NAMES, MEAL_ORDER, type Meal } from '@/lib/dates';
import * as haptics from '@/lib/haptics';
import { Text } from './ui';

export function MealChips({
  value,
  onChange,
  compact,
  accessibilityLabel = 'Meal',
}: {
  value: Meal;
  onChange: (meal: Meal) => void;
  compact?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingRight: 8 }}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={{ flexGrow: 0 }}
    >
      {MEAL_ORDER.map((meal) => {
        const active = meal === value;
        return (
          <Pressable
            key={meal}
            accessibilityRole="button"
            accessibilityLabel={MEAL_NAMES[meal]}
            accessibilityState={{ selected: active }}
            android_ripple={{ color: active ? C.rippleLight : C.rippleDark }}
            onPress={() => {
              if (!active) {
                haptics.segmentTick();
                onChange(meal);
              }
            }}
            style={({ pressed }) => [
              styles.chip,
              compact && styles.chipCompact,
              { backgroundColor: active ? C.ink1 : C.bgCard },
              pressed && !active && { opacity: 0.75 },
            ]}
          >
            <Text style={{ fontSize: compact ? 13 : 14, color: active ? C.inkInverse : C.ink1 }}>
              {MEAL_NAMES[meal]}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chip: {
    height: 40,
    paddingHorizontal: 15,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  chipCompact: {
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 18,
  },
});
