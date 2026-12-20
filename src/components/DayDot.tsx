import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { DayType } from '@/lib/coach/training';
import { C } from '@/theme';
import { Text } from './ui';

export function DayDot({ date, today, type, compact = false }: {
  date: string;
  today: string;
  type: DayType | null;
  compact?: boolean;
}) {
  const training = type === 'training';
  const size = compact ? 34 : 36;
  return (
    <View style={[styles.circle, { width: size, height: size, backgroundColor: training ? C.ink1 : C.bgSunken }]}>
      {date === today && <View style={styles.ring} />}
      <Text style={{ fontSize: 13, color: training ? C.inkInverse : C.ink1 }}>{Number(date.slice(-2))}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', inset: -4, borderWidth: 2, borderRadius: 24, borderColor: C.ink1 },
});
