import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { TickBar } from '@/components/TickBar';
import { Icon, Text } from '@/components/ui';
import { DayDot } from '@/components/DayDot';
import { weekComparison, weekView, type DayLabels } from '@/lib/coach/weekView';
import { logsForDate } from '@/lib/logs';
import { setSetting } from '@/db/repo';
import { notifyDataChanged } from '@/state/dataEvents';
import { useToast } from '@/state/Toast';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';
import { formatKcal } from '@/lib/nutrition';
import { todayKey } from '@/lib/dates';
import { formatDayRange } from '@/lib/coach/checkin';
import { loadCoachSnapshot, type CoachSnapshot } from '@/db/coach';
import { formatNumberGroup, phaseModeWord } from '@/lib/coach/words';
import { formatDeltaKcal } from '@/lib/coach/training';
import { timelinePhaseForDate } from '@/lib/coach/plans';

export default function WeekScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const today = todayKey();
  const anchorDate = typeof params.date === 'string' && params.date ? params.date : today;
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);

  const [expanded, setExpanded] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const { showToast } = useToast();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadCoachSnapshot(today).then((next) => {
        if (!active) return;
        setSnapshot(next);
        setFailed(false);
      }).catch(() => {
        if (active) setFailed(true);
      });
      return () => { active = false; };
    }, [today, retry]),
  );

  const week = useMemo(() => {
    const schedule = snapshot?.targetsForDate(anchorDate).week;
    if (!snapshot || !schedule) return null;
    return weekView(schedule, snapshot.targetsForDate, today, snapshot.dayLabels);
  }, [snapshot, anchorDate, today]);

  const eatenByDate = useMemo(() => {
    const map = new Map<string, number>();
    if (!snapshot || !week) return map;
    for (const { date } of week.days) {
      const logs = logsForDate(snapshot.logs, date);
      if (logs.length) map.set(date, logs.reduce((sum, log) => sum + log.nutrients.kcal, 0));
    }
    return map;
  }, [snapshot, week]);

  const saveLabels = async (labels: DayLabels, message?: string) => {
    if (saving || !snapshot) return;
    setSaving(true);
    const previous = snapshot.dayLabels;
    try {
      await setSetting('trainingDayLabels', JSON.stringify(labels));
      setSnapshot((current) => current && { ...current, dayLabels: labels });
      setExpanded(null);
      notifyDataChanged();
      haptics.confirm();
      if (message) {
        showToast({
          message,
          actionLabel: 'Undo',
          silentAction: true,
          onAction: () => { void saveLabels(previous); },
        });
      }
    } catch {
      haptics.reject();
      showToast({ message: 'Couldn’t save the label. Try again.' });
    } finally {
      setSaving(false);
    }
  };

  if (failed) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16, gap: 12 }]}>
        <BackButton />
        <Pressable style={styles.card} accessibilityRole="button" accessibilityLabel="Retry loading week"
          onPress={() => setRetry((value) => value + 1)}>
          <Text>Couldn’t load this week. Tap to retry.</Text>
        </Pressable>
      </View>
    );
  }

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
  const rangeLabel = formatDayRange(week.weekStart, week.weekEnd);
  const subtitle = `${rangeLabel}${mode ? ` · ${phaseModeWord(mode)}` : ''}`;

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
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontSize: 40, fontWeight: '300', letterSpacing: -1.2, lineHeight: 44 }}>
              {formatNumberGroup(week.total)}
            </Text>
            <Text style={{ fontSize: 15, color: C.ink2 }}>kcal this week</Text>
          </View>
          <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>
            {weekComparison(week)}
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
            const isToday = d.date === today;
            const isOpen = expanded === d.date;
            const other = d.label === 'training' ? 'rest' : 'training';
            const type = d.refeed ? 'Refeed' : d.label === 'training' ? 'Training' : d.label === 'rest' ? 'Rest' : 'No schedule';
            const typeText = [type, d.relabeled ? 'relabeled' : d.swapped ? 'swapped' : '', isToday ? 'today' : '']
              .filter(Boolean).join(' · ');
            const eaten = eatenByDate.get(d.date);
            const showEaten = d.date <= today && eaten !== undefined;
            const deltaText = d.delta ? formatDeltaKcal(d.delta) : '';
            const eatenText = showEaten ? `, ${formatKcal(eaten)} eaten` : '';
            return (
              <View key={d.date} style={i > 0 && styles.divider}>
                <Pressable
                  disabled={!d.editable || saving}
                  accessibilityRole={d.editable ? 'button' : 'text'}
                  accessibilityState={d.editable ? { expanded: isOpen } : undefined}
                  accessibilityHint={d.editable ? 'Change the day label without changing targets' : undefined}
                  accessibilityLabel={`${d.name} ${Number(d.date.slice(-2))}, ${typeText}, ${formatNumberGroup(d.kcal)} kcal${eatenText}`}
                  onPress={() => {
                    haptics.tap();
                    setExpanded(isOpen ? null : d.date);
                  }}
                  style={styles.dayRow}
                >
                  <DayDot date={d.date} today={today} type={d.label} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text style={{ fontSize: 16, flexShrink: 1 }}>{d.name}</Text>
                      {d.editable && <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={15} color={C.ink2} />}
                    </View>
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
                          accessibilityLabel={`${d.name}: ${formatKcal(eaten)} eaten of ${formatNumberGroup(d.kcal)} kcal`}
                        />
                      </>
                    ) : null}
                  </View>
                </Pressable>
                {isOpen && d.editable && (
                  <View style={styles.editLabel}>
                    <Text style={{ fontSize: 14, color: C.ink2 }}>Only the label changes. Targets stay the same.</Text>
                    <Pressable
                      accessibilityLabel={`Label ${d.name} as a ${other} day`}
                      accessibilityRole="button"
                      disabled={saving}
                      style={styles.labelButton}
                      onPress={() => {
                        const labels = { ...snapshot.dayLabels };
                        if (other === d.type) delete labels[d.date];
                        else labels[d.date] = other;
                        void saveLabels(labels, `${d.name} labeled as a ${other} day.`);
                      }}
                    >
                      <Text style={{ fontSize: 15 }}>Label as a {other} day</Text>
                    </Pressable>
                  </View>
                )}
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
  headerRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  card: { backgroundColor: C.bgCard, borderRadius: 30, padding: 20, gap: 4 },
  dayRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: { borderTopWidth: 1, borderTopColor: C.line },
  editLabel: { gap: 8, paddingBottom: 12 },
  labelButton: { minHeight: 48, backgroundColor: C.bgSunken, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  changeBtn: {
    height: 48,
    borderRadius: 24,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
