import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Text } from './ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';

export interface SwapEffectDay {
  label: string;
  value: string;
  bold?: boolean;
}

export interface SwapOption {
  otherType: 'rest' | 'training';
  label: string;
  sentence: string;
  effect: SwapEffectDay[];
  effectA11y: string;
}

export function DayOptionsSheet({
  visible,
  dateTitle,
  subtitle,
  swap,
  onSwap,
  incompleteLabel,
  incompleteSub,
  onToggleIncomplete,
  onPickDate,
  onClose,
}: {
  visible: boolean;
  dateTitle: string;
  subtitle?: string;
  swap?: SwapOption | null;
  onSwap?: () => void;
  incompleteLabel: string;
  incompleteSub: string;
  onToggleIncomplete: () => void;
  onPickDate: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const rows = [
    { key: 'incomplete', title: incompleteLabel, sub: incompleteSub, onPress: onToggleIncomplete },
    { key: 'date', title: 'Pick a date', sub: 'Go to another day', onPress: onPickDate },
  ];
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />
          <View style={{ paddingHorizontal: 4, paddingBottom: 10, gap: 2 }}>
            <Text style={{ fontSize: 20 }}>{dateTitle}</Text>
            {subtitle ? <Text style={{ fontSize: 14, color: C.ink2 }}>{subtitle}</Text> : null}
          </View>
          <ScrollView style={{ maxHeight: 560 }} showsVerticalScrollIndicator={false}>
            {swap && onSwap ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={swap.label}
                  onPress={onSwap}
                  style={styles.swapCard}
                >
                  <View style={styles.swapIcon}>
                    <Icon name={swap.otherType === 'rest' ? 'moon' : 'dumbbell'} size={21} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ fontSize: 16, fontWeight: '500' }}>{swap.label}</Text>
                    <Text style={{ fontSize: 14, lineHeight: 20, color: C.ink2 }}>{swap.sentence}</Text>
                  </View>
                </Pressable>
                <View
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={swap.effectA11y}
                  style={styles.effectRow}
                >
                  {swap.effect.map((d, i) => (
                    <View key={i} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                      <Text style={{ fontSize: 12, color: C.ink2 }}>{d.label}</Text>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: d.bold ? '500' : '400',
                          color: d.value === '–' ? C.ink2 : C.ink1,
                        }}
                        numberOfLines={1}
                      >
                        {d.value}
                      </Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}
            {rows.map((r, i) => (
              <Pressable
                key={r.key}
                accessibilityRole="button"
                accessibilityLabel={r.title}
                onPress={() => {
                  haptics.tap();
                  r.onPress();
                }}
                style={[
                  styles.row,
                  (i > 0 || !swap) && {
                    borderTopWidth: 1,
                    borderTopColor: C.line,
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16 }}>{r.title}</Text>
                  <Text style={{ fontSize: 13, color: C.ink2 }}>{r.sub}</Text>
                </View>
                <Icon name="chevronRight" size={18} />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.bgTrack,
    alignSelf: 'center',
    marginBottom: 10,
  },
  swapCard: {
    borderRadius: 22,
    backgroundColor: C.bgSunken,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  swapIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  effectRow: {
    flexDirection: 'row',
    gap: 4,
    marginHorizontal: 4,
    marginTop: 6,
    marginBottom: 4,
  },
  row: {
    minHeight: 60,
    paddingVertical: 8,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
