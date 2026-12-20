import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { TickBar } from '@/components/TickBar';
import { Text } from '@/components/ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';
import { formatKcal } from '@/lib/nutrition';
import { todayKey } from '@/lib/dates';
import { formatDayRange, checkinWeekRange } from '@/lib/coach/checkin';
import { loadCoachSnapshot, type CoachSnapshot } from '@/db/coach';
import { formatNumberGroup, phaseModeWord } from '@/lib/coach/words';
import { formatDeltaKcal } from '@/lib/coach/training';
import { timelinePhaseForDate } from '@/lib/coach/plans';

const WEEKDAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function WeekScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const today = todayKey();
  const anchorDate = typeof params.date === 'string' && params.date ? params.date : today;
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);

  const load = useCallback(async () => {
    const snap = await loadCoachSnapshot(todayKey());
    setSnapshot(snap);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const week = useMemo(() => (snapshot ? snapshot.targetsForDate(anchorDate).week : null), [snapshot, anchorDate]);

  const eatenByDate = useMemo(() => {
    const map = new Map<string, number>();
    if (!snapshot) return map;
    for (const l of snapshot.logs) {
      map.set(l.date, (map.get(l.date) ?? 0) + (l.nutrients.kcal ?? 0));
    }
    return map;
  }, [snapshot]);

  if (!snapshot || !week) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
          <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>This week</Text>
        </View>
        {snapshot ? (
          <View style={[styles.card, { gap: 12 }]}>
            <Text style={{ fontSize: 15, color: C.ink2 }}>
              Pick training days to split the week into training and rest days.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change training days"
              onPress={() => {
                haptics.tap();
                router.push('/training-days');
              }}
              style={styles.changeBtn}
            >
              <Text style={{ fontSize: 15 }}>Change training days</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  const phaseForWeek = snapshot.timeline ? timelinePhaseForDate(snapshot.timeline, week.weekStart) : null;
  const mode = phaseForWeek?.phase.mode ?? snapshot.currentPhase?.phase.mode ?? null;
  const rangeLabel = (() => {
    try {
      return formatDayRange(week.weekStart, week.weekEnd);
    } catch {
      return checkinWeekRange(week.weekStart).label;
    }
  })();
  const subtitle = `${rangeLabel}${mode ? ` · ${phaseModeWord(mode)}` : ''}`;
  const baseKcal = week.base.kcal;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <View style={{ flex: 1, marginLeft: 10, gap: 1 }}>
          <Text style={{ fontSize: 18 }}>This week</Text>
          <Text style={{ fontSize: 13, color: C.ink2 }}>{subtitle}</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontSize: 40, fontWeight: '300', letterSpacing: -1.2, lineHeight: 44 }}>
              {formatNumberGroup(week.weekTotal)}
            </Text>
            <Text style={{ fontSize: 15, color: C.ink2 }}>kcal this week</Text>
          </View>
          <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>
            {`Same as 7 days at ${formatNumberGroup(Math.round(baseKcal))}. Swaps move calories, they don't add any.`}
          </Text>
          <View style={{ flexDirection: 'row', gap: 16, marginTop: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.ink1 }} />
              <Text style={{ fontSize: 13, color: C.ink2 }}>Training</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.line }} />
              <Text style={{ fontSize: 13, color: C.ink2 }}>Rest</Text>
            </View>
          </View>
        </View>

        <View style={[styles.card, { paddingVertical: 8, paddingHorizontal: 20, gap: 0 }]}>
          {week.days.map((d, i) => {
            const dayName = WEEKDAY_FULL[i];
            const isToday = d.date === today;
            const isTraining = d.dayType === 'training';
            const isRefeed = d.refeed;
            const typeText = isRefeed
              ? 'Refeed'
              : `${isTraining ? 'Training' : 'Rest'}${d.swapped ? ' · swapped' : ''}${isToday ? ' · today' : ''}`;
            const eaten = eatenByDate.get(d.date) ?? 0;
            const showEaten = d.date <= today;
            const deltaText = isRefeed ? '' : formatDeltaKcal(d.rebalanceKcal);
            const eatenText = showEaten ? `, ${formatKcal(eaten)} eaten` : '';
            return (
              <View
                key={d.date}
                accessible
                accessibilityLabel={`${dayName}, ${typeText}, ${formatNumberGroup(d.kcal)} kcal${eatenText}`}
                style={[styles.dayRow, i > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}
              >
                {isToday ? (
                  <View style={styles.todayRing}>
                    <View style={[styles.dateCircleInner, { backgroundColor: isTraining ? C.ink1 : C.bgSunken }]}>
                      <Text style={{ fontSize: 13, color: isTraining ? C.inkInverse : C.ink1 }}>
                        {Number(d.date.slice(8, 10))}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <View style={[styles.dateCircle, { backgroundColor: isTraining ? C.ink1 : C.bgSunken }]}>
                    <Text style={{ fontSize: 13, color: isTraining ? C.inkInverse : C.ink1 }}>
                      {Number(d.date.slice(8, 10))}
                    </Text>
                  </View>
                )}
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16 }}>{dayName}</Text>
                  <Text style={{ fontSize: 13, color: C.ink2 }}>{typeText}</Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                    <Text style={{ fontSize: 16 }}>{formatNumberGroup(d.kcal)}</Text>
                    {deltaText !== '' ? (
                      <Text style={{ fontSize: 13, color: C.ink2 }}>{deltaText}</Text>
                    ) : null}
                  </View>
                  {showEaten ? (
                    <>
                      <Text style={{ fontSize: 12, color: C.ink2 }}>{`${formatKcal(eaten)} eaten`}</Text>
                      <TickBar
                        n={12}
                        fraction={d.kcal > 0 ? eaten / d.kcal : 0}
                        color={C.ember}
                        width={72}
                        height={8}
                        strokeWidth={3}
                        y1={2}
                        y2={6}
                        accessibilityLabel={`${dayName}: ${formatKcal(eaten)} eaten of ${formatNumberGroup(d.kcal)} kcal`}
                      />
                    </>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change training days"
          onPress={() => {
            haptics.tap();
            router.push('/training-days');
          }}
          style={styles.changeBtn}
        >
          <Text style={{ fontSize: 15 }}>Change training days</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bgCanvas, paddingHorizontal: 16 },
  headerRow: { height: 52, flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  card: { backgroundColor: C.bgCard, borderRadius: 30, padding: 20 },
  dayRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dateCircle: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  todayRing: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: C.ink1,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCircleInner: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  changeBtn: {
    height: 48,
    borderRadius: 24,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
