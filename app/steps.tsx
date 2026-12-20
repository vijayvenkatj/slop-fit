import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { NumberField } from '@/components/coach';
import { Text } from '@/components/ui';
import { C } from '@/theme';
import { onDataChanged, notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { addDaysKey, formatShortDate, todayKey } from '@/lib/dates';
import { deleteSteps, listSteps, setManualSteps } from '@/db/coach';
import { getStepSource, hasHealthConnectPermission, syncHealthConnectSteps } from '@/lib/healthConnect';
import type { StepSource } from '@/lib/stepSource';

type StepRowView = { date: string; count: number | null; source: 'manual' | 'health_connect' | null };

export default function StepsScreen() {
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<StepRowView[]>([]);
  const [source, setSource] = useState<StepSource>('on');
  const [syncNote, setSyncNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const selected = await getStepSource();
    setSource(selected);
    const steps = await listSteps();
    const byDate = new Map(steps.map((s) => [s.date, s]));
    const today = todayKey();
    const list: StepRowView[] = [];
    for (let i = 0; i < 28; i++) {
      const date = addDaysKey(today, -i);
      const e = byDate.get(date);
      list.push({ date, count: e ? e.count : null, source: e ? e.source : null });
    }
    setRows(list);
    const perm = selected === 'off' || (await hasHealthConnectPermission());
    setSyncNote(perm ? null : 'Health Connect steps read only when access is allowed.');
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
      return onDataChanged(() => load().catch(() => {}));
    }, [load]),
  );

  const changeCount = async (date: string, text: string) => {
    if (text.trim() === '') {
      await deleteSteps(date);
      notifyDataChanged();
      haptics.tap();
      await syncHealthConnectSteps().catch(() => {});
      await load();
      return;
    }
    const n = Number(text);
    if (!Number.isFinite(n)) return;
    await setManualSteps(date, n);
    notifyDataChanged();
    haptics.tap();
    await load();
  };

  const today = todayKey();
  const autoSourceLabel = source === 'samsung' ? 'Samsung Health' : 'Health Connect';
  const hint =
    source === 'off'
      ? 'Manual entry. Type or correct any day.'
      : `Type or correct any day. A number you type wins over ${autoSourceLabel}.`;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Steps</Text>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        <Text style={{ fontSize: 13, color: C.ink2, paddingHorizontal: 4, lineHeight: 18 }}>
          {hint}
          {syncNote ? ` ${syncNote}` : ''}
        </Text>
        <View style={[styles.card, { paddingVertical: 4, paddingHorizontal: 20 }]}>
          {rows.map((row, idx) => {
            const label =
              row.date === today
                ? 'Today'
                : row.date === addDaysKey(today, -1)
                  ? 'Yesterday'
                  : formatShortDate(row.date);
            const sourceLabel =
              row.source === 'manual' ? 'Typed' : row.source === 'health_connect' ? autoSourceLabel : 'No steps';
            return (
              <View
                key={row.date}
                style={[styles.row, { borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: C.line }]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16 }}>{label}</Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>{sourceLabel}</Text>
                </View>
                <NumberField
                  title={`Steps for ${label}`}
                  accessibilityLabel={`Steps for ${label}`}
                  value={row.count !== null ? String(row.count) : ''}
                  placeholder="0"
                  allowDecimal={false}
                  unit="steps"
                  onChange={(v) => changeCount(row.date, v).catch(() => {})}
                  style={{ width: 138 }}
                />
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
    paddingHorizontal: 16,
  },
  headerRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
