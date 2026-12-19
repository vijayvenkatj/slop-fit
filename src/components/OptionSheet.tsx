import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from './Buttons';
import { Text } from './ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';

export interface SheetOption {
  label: string;
  value: string;
  sub?: string;
}

export function OptionSheet({
  visible,
  title,
  options,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: SheetOption[];
  selected?: string;
  onSelect: (value: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View style={[styles.card, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <BackButton label="Close" onPress={onClose} />
            <Text style={styles.title}>{title}</Text>
          </View>
          <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
            {options.map((opt, i) => {
              const active = selected !== undefined && opt.value === selected;
              return (
                <Pressable
                  key={opt.value}
                  accessibilityRole="button"
                  accessibilityLabel={opt.label}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    if (!active) haptics.segmentTick();
                    onSelect(opt.value);
                    onClose();
                  }}
                  style={[styles.row, i > 0 && styles.rowLine]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16 }}>{opt.label}</Text>
                    {opt.sub ? <Text style={{ fontSize: 12, color: C.ink2 }}>{opt.sub}</Text> : null}
                  </View>
                  {active ? (
                    <View style={styles.selectedDot}>
                      <Text style={{ fontSize: 12, color: C.inkInverse, fontWeight: '500' }}>✓</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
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
  card: {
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  title: {
    fontSize: 18,
  },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowLine: {
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  selectedDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: C.ink1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
