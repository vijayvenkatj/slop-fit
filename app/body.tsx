import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { Segmented } from '@/components/Segmented';
import { SwipeRow } from '@/components/SwipeRow';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useSettings } from '@/state/Settings';
import { useToast } from '@/state/Toast';
import { notifyDataChanged, onDataChanged } from '@/state/dataEvents';
import { addDaysKey, formatShortDate, todayKey } from '@/lib/dates';
import { formatNumber } from '@/lib/nutrition';
import * as haptics from '@/lib/haptics';
import {
  BODY_MEASUREMENT_FIELDS,
  cmToDisplay,
  formatDisplayLength,
  formatDisplayWeight,
  formatSigned,
  kgToDisplay,
  latestTrend,
  type LengthDisplayUnit,
  type Measurements,
} from '@/lib/weight';
import {
  deleteMeasurements,
  deleteWeight,
  listMeasurements,
  listWeights,
  saveMeasurements,
  upsertWeight,
} from '@/db/repo';

type Tab = 'weight' | 'measurements';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function measurementSummary(values: Measurements, lengthUnit: LengthDisplayUnit): string {
  const parts: string[] = [];
  for (const f of BODY_MEASUREMENT_FIELDS) {
    const v = values[f.key];
    if (v === undefined) continue;
    if (f.key === 'bodyFat') parts.push(`${f.name} ${formatNumber(v)}%`);
    else parts.push(`${f.name} ${formatDisplayLength(v, lengthUnit)}`);
  }
  if (parts.length <= 3) return parts.join(' · ');
  return `${parts.slice(0, 3).join(' · ')} · +${parts.length - 3}`;
}

function findReferenceEntry<T extends { date: string }>(sortedAsc: T[], latestDate: string): T | null {
  const cutoff = addDaysKey(latestDate, -21);
  const olderOrEqual = sortedAsc.filter((e) => e.date <= cutoff);
  if (olderOrEqual.length > 0) return olderOrEqual[olderOrEqual.length - 1];
  const earlier = sortedAsc.filter((e) => e.date < latestDate);
  return earlier.length > 0 ? earlier[0] : null;
}

export default function BodyScreen() {
  const insets = useSafeAreaInsets();
  const { weightUnit, lengthUnit } = useSettings();
  const { showToast } = useToast();
  const [tab, setTab] = useState<Tab>('weight');
  const [weights, setWeights] = useState<{ date: string; kg: number }[]>([]);
  const [measurements, setMeasurements] = useState<{ date: string; values: Measurements }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const today = todayKey();

  const reload = useCallback(async () => {
    const [w, m] = await Promise.all([listWeights(), listMeasurements()]);
    setWeights(w);
    setMeasurements(m);
    setLoaded(true);
  }, []);

  useEffect(() => onDataChanged(() => reload().catch(() => {})), [reload]);

  useFocusEffect(
    useCallback(() => {
      reload().catch(() => {});
    }, [reload]),
  );

  const weightDesc = useMemo(() => [...weights].sort((a, b) => b.date.localeCompare(a.date)), [weights]);
  const measureDesc = useMemo(() => [...measurements].sort((a, b) => b.date.localeCompare(a.date)), [measurements]);

  const latestWeight = weightDesc[0] ?? null;
  const weightRef = useMemo(() => {
    if (!latestWeight) return null;
    const asc = [...weights].sort((a, b) => a.date.localeCompare(b.date));
    return findReferenceEntry(asc, latestWeight.date);
  }, [weights, latestWeight]);
  const weightDiff = latestWeight && weightRef ? kgToDisplay(latestWeight.kg - weightRef.kg, weightUnit) : null;
  const weightTrendKg = weights.length > 0 ? latestTrend(weights, today) : null;

  const latestMeasure = measureDesc[0] ?? null;
  const measureRef = useMemo(() => {
    if (!latestMeasure) return null;
    const asc = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
    return findReferenceEntry(asc, latestMeasure.date);
  }, [measurements, latestMeasure]);

  const deleteWeightEntry = async (entry: { date: string; kg: number }) => {
    await deleteWeight(entry.date);
    notifyDataChanged();
    haptics.tap();
    await reload();
    showToast({
      message: `Deleted weight · ${formatShortDate(entry.date)}`,
      actionLabel: 'Undo',
      onAction: async () => {
        await upsertWeight(entry.date, entry.kg);
        notifyDataChanged();
        await reload();
      },
    });
  };

  const deleteMeasurementEntry = async (entry: { date: string; values: Measurements }) => {
    await deleteMeasurements(entry.date);
    notifyDataChanged();
    haptics.tap();
    await reload();
    showToast({
      message: `Deleted measurements · ${formatShortDate(entry.date)}`,
      actionLabel: 'Undo',
      onAction: async () => {
        await saveMeasurements(entry.date, entry.values);
        notifyDataChanged();
        await reload();
      },
    });
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={[styles.content, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
          <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Body</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={tab === 'measurements' ? 'Log measurements' : 'Log weight'}
            onPress={() => {
              haptics.tap();
              router.push(
                tab === 'measurements' ? ({ pathname: '/weight', params: { measurements: '1' } } as never) : '/weight',
              );
            }}
            style={styles.logBtn}
          >
            <Text style={{ fontSize: 14, color: C.inkInverse }}>+ Log</Text>
          </Pressable>
        </View>

        <Segmented
          accessibilityLabel="Show"
          value={tab}
          onChange={setTab}
          options={[
            { label: 'Weight', value: 'weight' },
            { label: 'Measurements', value: 'measurements' },
          ]}
        />

        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
          {!loaded ? null : tab === 'weight' ? (
            <>
              {latestWeight ? (
                <View style={styles.card}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Text style={{ fontSize: 18 }}>{`Latest · ${formatShortDate(latestWeight.date)}`}</Text>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>change vs 30 days ago</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={styles.tile}>
                      <Text style={{ fontSize: 12, color: C.ink2 }}>Weight</Text>
                      <Text style={styles.tileVal}>
                        {formatDisplayWeight(latestWeight.kg, weightUnit)}
                        <Text style={{ fontSize: 12, color: C.ink2, letterSpacing: 0 }}>{` ${weightUnit}`}</Text>
                      </Text>
                      <Text style={{ fontSize: 11, color: C.ink2 }}>{latestWeight.date === today ? 'today' : 'latest'}</Text>
                    </View>
                    <View style={styles.tile}>
                      <Text style={{ fontSize: 12, color: C.ink2 }}>Change</Text>
                      <Text style={styles.tileVal}>
                        {weightDiff !== null ? formatSigned(weightDiff) : '—'}
                        <Text style={{ fontSize: 12, color: C.ink2, letterSpacing: 0 }}>{` ${weightUnit}`}</Text>
                      </Text>
                      <Text style={{ fontSize: 11, color: C.ink2 }}>{weightRef ? formatShortDate(weightRef.date) : 'no earlier'}</Text>
                    </View>
                    <View style={styles.tile}>
                      <Text style={{ fontSize: 12, color: C.ink2 }}>7-day trend</Text>
                      <Text style={styles.tileVal}>
                        {weightTrendKg !== null ? formatDisplayWeight(weightTrendKg, weightUnit) : '—'}
                        <Text style={{ fontSize: 12, color: C.ink2, letterSpacing: 0 }}>{` ${weightUnit}`}</Text>
                      </Text>
                      <Text style={{ fontSize: 11, color: C.ink2 }}>avg</Text>
                    </View>
                  </View>
                </View>
              ) : (
                <View style={[styles.card, { alignItems: 'flex-start', gap: 10 }]}>
                  <Text style={{ fontSize: 16 }}>No weight entries yet</Text>
                  <PrimaryButton label="Log weight" onPress={() => router.push('/weight')} height={48} style={{ alignSelf: 'stretch' }} />
                </View>
              )}

              <View style={styles.historyCard}>
                <Text style={{ fontSize: 18, marginBottom: 8 }}>History</Text>
                {weightDesc.length === 0 ? (
                  <Text style={{ fontSize: 14, color: C.ink2, paddingVertical: 12 }}>No entries yet.</Text>
                ) : (
                  weightDesc.map((w, i) => (
                    <SwipeRow key={w.date} onDelete={() => deleteWeightEntry(w)}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Weight ${formatDisplayWeight(w.kg, weightUnit)} ${weightUnit} on ${formatShortDate(w.date)}`}
                        onPress={() => {
                          haptics.tap();
                          router.push({ pathname: '/weight', params: { date: w.date } } as never);
                        }}
                        style={[styles.histRow, i > 0 && styles.histLine]}
                      >
                        <Text style={{ width: 64, fontSize: 15 }}>{formatShortDate(w.date)}</Text>
                        <Text style={{ flex: 1, fontSize: 13, color: C.ink2 }}>
                          {`${formatDisplayWeight(w.kg, weightUnit)} ${weightUnit}`}
                        </Text>
                        <Icon name="chevronRight" size={18} color={C.ink1} />
                      </Pressable>
                    </SwipeRow>
                  ))
                )}
              </View>
              <Text style={{ fontSize: 12, color: C.ink2, textAlign: 'center' }}>
                Tap an entry to edit · swipe left to delete (with Undo)
              </Text>
            </>
          ) : (
            <>
              {latestMeasure ? (
                <View style={styles.card}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <Text style={{ fontSize: 18 }}>{`Latest · ${formatShortDate(latestMeasure.date)}`}</Text>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>change vs 30 days ago</Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {BODY_MEASUREMENT_FIELDS.map((f) => {
                      const v = latestMeasure.values[f.key];
                      if (v === undefined) return null;
                      const refV = measureRef?.values[f.key];
                      const isBodyFat = f.key === 'bodyFat';
                      let diffText = '—';
                      if (refV !== undefined) {
                        const diff = isBodyFat ? v - refV : cmToDisplay(v - refV, lengthUnit);
                        diffText = formatSigned(diff);
                      }
                      return (
                        <View key={f.key} style={styles.measureTile}>
                          <Text style={{ fontSize: 12, color: C.ink2 }}>{f.name}</Text>
                          <Text style={styles.measureVal}>
                            {isBodyFat ? formatNumber(v) : formatDisplayLength(v, lengthUnit)}
                            <Text style={{ fontSize: 12, color: C.ink2, letterSpacing: 0 }}>
                              {` ${isBodyFat ? '%' : lengthUnit}`}
                            </Text>
                          </Text>
                          <Text style={{ fontSize: 11, color: C.ink2 }}>{diffText}</Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ) : (
                <View style={[styles.card, { alignItems: 'flex-start', gap: 10 }]}>
                  <Text style={{ fontSize: 16 }}>No measurements yet</Text>
                  <PrimaryButton
                    label="Log measurements"
                    onPress={() => router.push({ pathname: '/weight', params: { measurements: '1' } } as never)}
                    height={48}
                    style={{ alignSelf: 'stretch' }}
                  />
                </View>
              )}

              <View style={styles.historyCard}>
                <Text style={{ fontSize: 18, marginBottom: 8 }}>History</Text>
                {measureDesc.length === 0 ? (
                  <Text style={{ fontSize: 14, color: C.ink2, paddingVertical: 12 }}>No entries yet.</Text>
                ) : (
                  measureDesc.map((m, i) => (
                    <SwipeRow key={m.date} onDelete={() => deleteMeasurementEntry(m)}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Measurements ${formatShortDate(m.date)}: ${measurementSummary(m.values, lengthUnit)}`}
                        onPress={() => {
                          haptics.tap();
                          router.push({ pathname: '/weight', params: { date: m.date, measurements: '1' } } as never);
                        }}
                        style={[styles.histRow, i > 0 && styles.histLine]}
                      >
                        <Text style={{ width: 64, fontSize: 15 }}>{formatShortDate(m.date)}</Text>
                        <Text style={{ flex: 1, fontSize: 13, color: C.ink2 }} numberOfLines={1}>
                          {measurementSummary(m.values, lengthUnit)}
                        </Text>
                        <Icon name="chevronRight" size={18} color={C.ink1} />
                      </Pressable>
                    </SwipeRow>
                  ))
                )}
              </View>
              <Text style={{ fontSize: 12, color: C.ink2, textAlign: 'center' }}>
                Tap an entry to edit · swipe left to delete (with Undo)
              </Text>
            </>
          )}
        </ScrollView>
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
  logBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: C.ink1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 10,
  },
  tile: {
    flex: 1,
    height: 76,
    borderRadius: 18,
    backgroundColor: C.bgSunken,
    paddingVertical: 10,
    paddingHorizontal: 10,
    justifyContent: 'space-between',
  },
  tileVal: {
    fontSize: 22,
    fontWeight: '300',
    letterSpacing: -0.5,
  },
  measureTile: {
    width: '30%',
    flexGrow: 1,
    height: 76,
    borderRadius: 18,
    backgroundColor: C.bgSunken,
    paddingVertical: 10,
    paddingHorizontal: 10,
    justifyContent: 'space-between',
  },
  measureVal: {
    fontSize: 22,
    fontWeight: '300',
    letterSpacing: -0.5,
  },
  historyCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 8,
    paddingLeft: 20,
    paddingRight: 8,
    overflow: 'hidden',
  },
  histRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingRight: 8,
  },
  histLine: {
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
