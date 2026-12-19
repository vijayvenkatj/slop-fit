import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Text } from './ui';
import { C } from '@/theme';
import { dateKey, MONTHS_LONG, monthGrid, parseDateKey, todayKey } from '@/lib/dates';
import * as haptics from '@/lib/haptics';

const WEEKDAY_HEADS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function DatePickerModal({
  visible,
  initialDate,
  onClose,
  onSelect,
}: {
  visible: boolean;
  initialDate: string;
  onClose: () => void;
  onSelect: (date: string) => void;
}) {
  const initial = parseDateKey(initialDate);
  const [year, setYear] = useState(initial.getFullYear());
  const [month, setMonth] = useState(initial.getMonth());

  useEffect(() => {
    if (visible) {
      const d = parseDateKey(initialDate);
      setYear(d.getFullYear());
      setMonth(d.getMonth());
    }
  }, [visible, initialDate]);

  const insets = useSafeAreaInsets();
  const rows = monthGrid(year, month);
  const today = todayKey();

  const shiftMonth = (delta: number) => {
    haptics.tap();
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
        <View style={[styles.card, { paddingBottom: insets.bottom + 16 }]} accessibilityViewIsModal>
          <View style={styles.handle} />
          <View style={styles.topRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => shiftMonth(-1)} style={styles.navBtn}>
              <Icon name="back" size={20} color={C.ink1} strokeWidth={1.8} />
            </Pressable>
            <Text style={styles.monthTitle}>{`${MONTHS_LONG[month]} ${year}`}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => shiftMonth(1)} style={styles.navBtn}>
              <Icon name="chevronRight" size={20} color={C.ink1} strokeWidth={1.8} />
            </Pressable>
          </View>
          <View style={styles.weekRow}>
            {WEEKDAY_HEADS.map((w, i) => (
              <Text key={i} style={styles.weekHead}>
                {w}
              </Text>
            ))}
          </View>
          {rows.map((row, ri) => (
            <View key={ri} style={styles.dayRow}>
              {row.map((key, ci) => {
                if (!key) return <View key={ci} style={styles.dayCell} />;
                const selected = key === initialDate;
                const isToday = key === today;
                const day = parseDateKey(key).getDate();
                return (
                  <Pressable
                    key={ci}
                    accessibilityRole="button"
                    accessibilityLabel={key}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      haptics.segmentTick();
                      onSelect(key);
                      onClose();
                    }}
                    style={[
                      styles.dayCell,
                      styles.dayBtn,
                      selected && { backgroundColor: C.ink1 },
                      isToday && !selected && { borderWidth: 1.5, borderColor: C.ink1 },
                    ]}
                  >
                    <Text style={{ fontSize: 15, color: selected ? C.inkInverse : C.ink1 }}>{day}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Today"
            onPress={() => {
              haptics.segmentTick();
              onSelect(today);
              onClose();
            }}
            style={styles.todayBtn}
          >
            <Text style={{ fontSize: 15, fontWeight: '500' }}>Today</Text>
          </Pressable>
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
    marginBottom: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  navBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    fontSize: 18,
    fontWeight: '500',
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekHead: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    color: C.ink2,
  },
  dayRow: {
    flexDirection: 'row',
  },
  dayCell: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBtn: {
    borderRadius: 22,
  },
  todayBtn: {
    marginTop: 12,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
