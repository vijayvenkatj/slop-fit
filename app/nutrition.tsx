import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, RoundButton } from '@/components/Buttons';
import { Segmented } from '@/components/Segmented';
import { TickBar } from '@/components/TickBar';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { formatMicroRowAmount, microRowsForDay, sumLogs } from '@/lib/analytics';
import { formatKcal, nutrientName } from '@/lib/nutrition';
import { formatShortDate, isValidDateKey, todayKey } from '@/lib/dates';
import type { LogEntry, Targets } from '@/lib/logs';
import { logsByDate } from '@/db/repo';
import { loadCoachSnapshot } from '@/db/coach';
import * as haptics from '@/lib/haptics';

type Filter = 'all' | 'below';

export default function NutritionScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = typeof params.date === 'string' && isValidDateKey(params.date) ? params.date : todayKey();
  const [filter, setFilter] = useState<Filter>('all');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [loaded, setLoaded] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      Promise.all([logsByDate(date), loadCoachSnapshot(todayKey())])
        .then(([l, snap]) => {
          if (!active) return;
          setLogs(l);
          setTargets(snap.targetsForDate(date).targets);
          setLoaded(true);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [date]),
  );

  const totals = useMemo(() => sumLogs(logs), [logs]);
  const rows = useMemo(() => microRowsForDay(totals, targets?.micros), [totals, targets]);
  const targeted = rows.targeted;
  const untargeted = filter === 'below' ? [] : rows.untargeted;
  const shownTargeted = filter === 'below' ? targeted.filter((r) => (r.fraction ?? 0) < 1) : targeted;
  const hasTarget = !!targets && targets.kcal > 0;
  const fraction = hasTarget ? totals.kcal / (targets as Targets).kcal : 0;
  const pct = Math.round(fraction * 100);
  const hasAnyMicro = targeted.length > 0 || rows.untargeted.length > 0;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={[styles.content, { paddingBottom: 16 + insets.bottom }]}>
        <View style={styles.headerRow}>
          <BackButton />
          <Text style={{ flex: 1, fontSize: 18, textAlign: 'center', marginHorizontal: 8 }} numberOfLines={1}>
            {`Nutrition · ${formatShortDate(date)}`}
          </Text>
          <RoundButton icon="target" label="Edit targets" onPress={() => router.push('/targets')} />
        </View>

        <Segmented
          accessibilityLabel="Filter"
          value={filter}
          onChange={setFilter}
          options={[
            { label: 'All', value: 'all' },
            { label: 'Below target', value: 'below' },
          ]}
        />

        {!loaded ? null : (
          <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <IconCircle name="flame" size={44} iconSize={20} />
                <Text style={{ flex: 1, fontSize: 22 }}>Calories</Text>
                <Text style={{ fontSize: 14, color: C.ink2 }}>
                  {hasTarget ? `target ${formatKcal((targets as Targets).kcal)}` : 'no target'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 8 }}>
                <Text style={{ fontSize: 60, fontWeight: '300', letterSpacing: -2.5, lineHeight: 62 }}>
                  {formatKcal(totals.kcal)}
                </Text>
                <Text style={{ fontSize: 18, color: C.ink2 }}>kcal</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
                <Text style={{ fontSize: 12, color: C.ink2 }}>0</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>
                  {hasTarget ? formatKcal((targets as Targets).kcal) : '—'}
                </Text>
              </View>
              <TickBar
                n={44}
                fraction={fraction}
                color={C.ember}
                width={318}
                height={60}
                strokeWidth={4.5}
                y1={4}
                y2={56}
                accessibilityLabel={`${pct}% of daily calories`}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12, rowGap: 4, marginTop: 6 }}>
                <Text style={{ fontSize: 14, color: C.ink2 }}>
                  Protein <Text style={{ color: C.ink1, fontWeight: '500' }}>{`${Math.round(totals.protein)} g`}</Text>
                </Text>
                <Text style={{ fontSize: 14, color: C.ink2 }}>
                  Carbs <Text style={{ color: C.ink1, fontWeight: '500' }}>{`${Math.round(totals.carbs)} g`}</Text>
                </Text>
                <Text style={{ fontSize: 14, color: C.ink2 }}>
                  Fat <Text style={{ color: C.ink1, fontWeight: '500' }}>{`${Math.round(totals.fat)} g`}</Text>
                </Text>
                <Text style={{ fontSize: 14, color: C.ink2 }}>
                  Sugar <Text style={{ color: C.ink1, fontWeight: '500' }}>{`${Math.round(totals.sugar ?? 0)} g`}</Text>
                </Text>
              </View>
            </View>

            <View style={[styles.card, { gap: 14 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <IconCircle name="micro" size={44} iconSize={20} />
                <Text style={{ flex: 1, fontSize: 22 }}>Micronutrients</Text>
                <Text style={{ fontSize: 14, color: C.ink2 }}>lowest first</Text>
              </View>

              {!hasAnyMicro ? (
                <Text style={{ fontSize: 14, color: C.ink2 }}>
                  No micronutrients logged yet. Add them when you create a food, or set targets.
                </Text>
              ) : null}

              {shownTargeted.length === 0 && untargeted.length === 0 && hasAnyMicro ? (
                <Text style={{ fontSize: 14, color: C.ink2 }}>Nothing below target.</Text>
              ) : null}

              {shownTargeted.map((row) => (
                <View key={row.key} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ flex: 1, fontSize: 15 }}>{nutrientName(row.key)}</Text>
                    {row.low ? (
                      <View style={styles.lowChip}>
                        <Icon name="arrowDown" size={11} color={C.ink1} strokeWidth={2.6} />
                        <Text style={{ fontSize: 12, fontWeight: '500' }}>Low</Text>
                      </View>
                    ) : null}
                    <Text style={{ color: C.ink2, fontSize: 14 }}>{formatMicroRowAmount(row)}</Text>
                  </View>
                  <TickBar
                    n={40}
                    fraction={row.fraction ?? 0}
                    color={C.ember}
                    width={318}
                    height={14}
                    strokeWidth={4}
                    y1={3}
                    y2={11}
                    accessibilityLabel={`${nutrientName(row.key)} ${formatMicroRowAmount(row)}`}
                  />
                </View>
              ))}

              {untargeted.map((row, i) => (
                <View
                  key={row.key}
                  style={[
                    { flexDirection: 'row', alignItems: 'center', gap: 8 },
                    (shownTargeted.length > 0 || i > 0) && { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12 },
                  ]}
                >
                  <Text style={{ flex: 1, fontSize: 15 }}>
                    {nutrientName(row.key)}{' '}
                    <Text style={{ color: C.ink2, fontSize: 14 }}>{`· ${formatMicroRowAmount(row)}`}</Text>
                  </Text>
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={`Set ${nutrientName(row.key)} target`}
                    onPress={() => {
                      haptics.tap();
                      router.push({ pathname: '/targets', params: { add: row.key } } as never);
                    }}
                  >
                    <Text style={{ fontSize: 14, textDecorationLine: 'underline', color: C.ink1 }}>Set target</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    gap: 12,
  },
  headerRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 6,
  },
  lowChip: {
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: C.ink1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
});
