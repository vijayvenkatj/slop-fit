import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dock } from '@/components/Dock';
import { Gauge } from '@/components/Gauge';
import { RoundButton } from '@/components/Buttons';
import { DatePickerModal } from '@/components/DatePickerModal';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useSettings } from '@/state/Settings';
import { useToast } from '@/state/Toast';
import { consumeLogPulse } from '@/state/logPulse';
import { onDataChanged } from '@/state/dataEvents';
import { setViewedDate } from '@/state/viewedDate';
import * as haptics from '@/lib/haptics';
import {
  formatLongDate,
  MEAL_NAMES,
  MEAL_ORDER,
  addDaysKey,
  daysBetween,
  todayKey,
  WEEKDAYS,
  parseDateKey,
  type Meal,
} from '@/lib/dates';
import { formatAmount, formatGramsValue, formatKcal, formatWeight } from '@/lib/nutrition';
import { formatDisplayWeight } from '@/lib/weight';
import { microRowsForDay, sumLogs, targetProgress } from '@/lib/analytics';
import type { LogEntry, Targets } from '@/lib/logs';
import {
  addLog,
  deleteLog,
  getTargets,
  isEmptyState,
  listWeights,
  logsByDate,
} from '@/db/repo';

export default function TodayScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const initialDate = typeof params.date === 'string' && params.date ? params.date : todayKey();
  const [date, setDate] = useState(initialDate);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [latestWeight, setLatestWeight] = useState<{ date: string; kg: number } | null>(null);
  const [firstRun, setFirstRun] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [animLit, setAnimLit] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const animRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { weightUnit } = useSettings();
  const { showToast } = useToast();

  const load = useCallback(
    async (active: () => boolean) => {
      const [dayLogs, t, weights, empty] = await Promise.all([
        logsByDate(date),
        getTargets(),
        listWeights(),
        isEmptyState(),
      ]);
      if (!active()) return;
      setLogs(dayLogs);
      setTargets(t);
      const upToDate = weights.filter((w) => w.date <= date);
      setLatestWeight(upToDate.length ? upToDate[upToDate.length - 1] : null);
      setFirstRun(empty);
      setLoaded(true);

      const pulse = consumeLogPulse(date);
      if (animRef.current) {
        clearInterval(animRef.current);
        animRef.current = null;
      }
      if (pulse !== null && t && t.kcal > 0) {
        setAnimLit(0);
        let cur = 0;
        haptics.todayGauge(pulse);
        animRef.current = setInterval(() => {
          cur += 1;
          if (cur >= pulse) {
            if (animRef.current) clearInterval(animRef.current);
            animRef.current = null;
            setAnimLit(null);
          } else {
            setAnimLit(cur);
          }
        }, 12);
      } else {
        setAnimLit(null);
      }
    },
    [date],
  );

  useEffect(() => {
    setViewedDate(date);
  }, [date]);

  useEffect(() => onDataChanged(() => load(() => true).catch(() => {})), [load]);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      load(() => isActive).catch(() => {});
      return () => {
        isActive = false;
        if (animRef.current) {
          clearInterval(animRef.current);
          animRef.current = null;
        }
      };
    }, [load]),
  );

  const today = todayKey();
  const yesterday = addDaysKey(today, -1);
  const diff = daysBetween(date, today);
  const caption = date === today ? 'Today' : date === yesterday ? 'Yesterday' : WEEKDAYS[parseDateKey(date).getDay()];
  const longDate = formatLongDate(date);

  const totals = sumLogs(logs);
  const progress = targetProgress(totals.kcal, targets?.kcal ?? null);
  const microRows = microRowsForDay(totals, targets?.micros);
  const lowCount = microRows.targeted.filter((r) => r.low).length;

  const copyEntries = async (source: LogEntry[], label: string) => {
    if (source.length === 0) {
      showToast({ message: `Nothing logged to copy for ${label}` });
      return;
    }
    const newIds: number[] = [];
    for (const l of source) {
      const id = await addLog({
        date,
        meal: l.meal,
        itemType: l.itemType,
        itemId: l.itemId,
        name: l.name,
        amount: l.amount,
        unit: l.unit,
        grams: l.grams,
        nutrients: l.nutrients,
      });
      newIds.push(id);
    }
    await load(() => true);
    showToast({
      message: `Copied ${source.length} item${source.length === 1 ? '' : 's'} from yesterday`,
      actionLabel: 'Undo',
      onAction: async () => {
        for (const id of newIds) await deleteLog(id);
        await load(() => true);
      },
    });
  };

  const copyYesterdayAll = async () => {
    const prev = await logsByDate(addDaysKey(date, -1));
    if (prev.length === 0) {
      showToast({ message: 'Nothing logged yesterday' });
      return;
    }
    await copyEntries(prev, 'yesterday');
  };

  const copyMeal = async (meal: Meal) => {
    const prev = await logsByDate(addDaysKey(date, -1));
    const mealLogs = prev.filter((l) => l.meal === meal);
    if (mealLogs.length === 0) {
      showToast({ message: `No ${MEAL_NAMES[meal].toLowerCase()} logged yesterday` });
      return;
    }
    await copyEntries(mealLogs, MEAL_NAMES[meal]);
  };

  if (firstRun && loaded) {
    return (
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingTop: insets.top + 16, paddingBottom: 96 + insets.bottom },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerRow}>
            <View style={{ flex: 1, gap: 2, justifyContent: 'center' }}>
              <Text style={styles.caption}>Welcome</Text>
              <Text style={styles.dateTitle}>{longDate}</Text>
            </View>
          </View>
          <View style={styles.card}>
            <View style={styles.cardTitleRow}>
              <Text style={styles.cardTitle}>Calories</Text>
            </View>
            <Gauge eaten={0} target={null} state="firstrun" />
            <Text style={styles.firstRunHint}>Your gauge fills as you log food.</Text>
          </View>
          <View style={[styles.card, { gap: 6 }]}>
            <Text style={[styles.cardTitle, { marginBottom: 6 }]}>Get set up</Text>
            {[
              { n: '1', t: 'Set your targets', d: 'Calories and macros, micros optional', route: '/targets' },
              { n: '2', t: 'Add your foods', d: 'Type them in, or import a spreadsheet', route: '/newfood' },
              { n: '3', t: 'Log your first meal', d: 'Tap + in the dock', route: '/search' },
            ].map((s, i, arr) => (
              <Pressable
                key={s.n}
                accessibilityRole="button"
                accessibilityLabel={`${s.t}. ${s.d}`}
                onPress={() => router.push(s.route as never)}
                style={[styles.stepRow, i < arr.length - 1 && styles.stepRowLine]}
              >
                <View style={styles.stepNum}>
                  <Text style={{ fontSize: 14 }}>{s.n}</Text>
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={{ fontSize: 16 }}>{s.t}</Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>{s.d}</Text>
                </View>
                <Icon name="chevronRight" size={18} color={C.ink1} />
              </Pressable>
            ))}
            <View style={styles.twoCol}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create food"
                onPress={() => router.push('/newfood')}
                style={[styles.smallBtn, { backgroundColor: C.ink1 }]}
              >
                <Text style={[styles.smallBtnText, { color: C.inkInverse }]}>Create food</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Import CSV"
                onPress={() => router.push('/import')}
                style={[styles.smallBtn, { backgroundColor: C.bgSunken }]}
              >
                <Text style={styles.smallBtnText}>Import CSV</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
        <Dock active="today" />
      </View>
    );
  }

  const macroTiles = [
    {
      name: 'Protein',
      icon: 'protein' as const,
      val: String(Math.round(totals.protein)),
      unit: targets ? `/${Math.round(targets.protein)} g` : ' g',
      onPress: () => router.push({ pathname: '/nutrition', params: { date } } as never),
    },
    {
      name: 'Carbs',
      icon: 'carbs' as const,
      val: String(Math.round(totals.carbs)),
      unit: targets ? `/${Math.round(targets.carbs)} g` : ' g',
      onPress: () => router.push({ pathname: '/nutrition', params: { date } } as never),
    },
    {
      name: 'Fat',
      icon: 'fat' as const,
      val: String(Math.round(totals.fat)),
      unit: targets ? `/${Math.round(targets.fat)} g` : ' g',
      onPress: () => router.push({ pathname: '/nutrition', params: { date } } as never),
    },
    {
      name: 'Weight',
      icon: 'scale' as const,
      val: latestWeight ? formatDisplayWeight(latestWeight.kg, weightUnit) : '—',
      unit: latestWeight ? ` ${weightUnit}` : '',
      onPress: () => router.push({ pathname: '/weight', params: { date } } as never),
    },
  ];

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 16, paddingBottom: 96 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <View style={{ flex: 1, gap: 2, justifyContent: 'center' }}>
            <Text style={styles.caption}>{caption}</Text>
            <Text style={styles.dateTitle}>{longDate}</Text>
          </View>
          <RoundButton
            icon="back"
            label="Previous day"
            onPress={() => setDate(addDaysKey(date, -1))}
          />
          <RoundButton icon="calendar" label="Pick a date" onPress={() => setPickerOpen(true)} />
        </View>

        {!loaded ? null : (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Calories detail"
              onPress={() => router.push({ pathname: '/nutrition', params: { date } } as never)}
              style={styles.card}
            >
              <View style={styles.cardTitleRow}>
                <Text style={styles.cardTitle}>Calories</Text>
                <Icon name="chevronRight" size={18} color={C.ink1} strokeWidth={1.8} />
              </View>
              <Gauge eaten={totals.kcal} target={targets?.kcal ?? null} litOverride={animLit ?? undefined} />
              {targets && targets.kcal > 0 ? (
                <View style={styles.leftPill}>
                  <Text style={{ fontSize: 14 }}>
                    {progress.remaining !== null
                      ? `${formatKcal(progress.remaining)} kcal left`
                      : `Over by ${formatKcal(progress.over ?? 0)} kcal`}
                  </Text>
                  <View style={styles.pctPill}>
                    <Text style={{ fontSize: 13, fontWeight: '500' }}>{`${progress.pct}%`}</Text>
                  </View>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Set a target"
                  onPress={() => router.push('/targets')}
                  style={styles.leftPill}
                >
                  <Text style={{ fontSize: 14 }}>Set a target</Text>
                </Pressable>
              )}
            </Pressable>

            <View style={styles.tileGrid}>
              {macroTiles.map((t) => (
                <Pressable
                  key={t.name}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.name} ${t.val}${t.unit}`}
                  onPress={t.onPress}
                  style={styles.tile}
                >
                  <View style={styles.tileTop}>
                    <IconCircle name={t.icon} size={44} iconSize={20} />
                    <Text style={styles.tileVal}>
                      {t.val}
                      <Text style={{ color: C.ink2 }}>{t.unit}</Text>
                    </Text>
                  </View>
                  <Text style={styles.tileName}>{t.name}</Text>
                </Pressable>
              ))}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Micronutrients"
              onPress={() => router.push({ pathname: '/nutrition', params: { date } } as never)}
              style={styles.microRow}
            >
              <Text style={{ flex: 1, fontSize: 17 }}>Micronutrients</Text>
              {lowCount > 0 ? (
                <View style={styles.lowChip}>
                  <Icon name="arrowDown" size={12} color={C.ink1} strokeWidth={2.4} />
                  <Text style={{ fontSize: 12, fontWeight: '500' }}>{`${lowCount} low`}</Text>
                </View>
              ) : null}
              <Icon name="chevronRight" size={18} color={C.ink1} strokeWidth={1.8} />
            </Pressable>

            <View style={styles.mealsHeader}>
              <Text style={{ fontSize: 26, letterSpacing: -0.5 }}>Meals</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy yesterday"
                onPress={copyYesterdayAll}
                style={styles.pillWhite}
              >
                <Text style={{ fontSize: 14 }}>Copy yesterday</Text>
              </Pressable>
            </View>

            {MEAL_ORDER.map((meal) => {
              const items = logs.filter((l) => l.meal === meal);
              const sub = sumLogs(items);
              if (items.length === 0) {
                return (
                  <View key={meal} style={styles.emptyMeal}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 20 }}>{MEAL_NAMES[meal]}</Text>
                      <Text style={{ fontSize: 14, color: C.ink2 }}>Nothing logged</Text>
                    </View>
                    <View style={styles.twoCol}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Add to ${MEAL_NAMES[meal]}`}
                        onPress={() => router.push({ pathname: '/search', params: { date, meal } } as never)}
                        style={[styles.mealBtn, { backgroundColor: C.ink1 }]}
                      >
                        <Text style={[styles.mealBtnText, { color: C.inkInverse }]}>+ Add food</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Same as yesterday ${MEAL_NAMES[meal]}`}
                        onPress={() => copyMeal(meal)}
                        style={[styles.mealBtn, { backgroundColor: C.bgCard }]}
                      >
                        <Text style={styles.mealBtnText}>Same as yesterday</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              }
              return (
                <View key={meal} style={styles.card}>
                  <View style={styles.mealHeader}>
                    <Text style={{ flex: 1, fontSize: 20 }}>{MEAL_NAMES[meal]}</Text>
                    <Text style={{ fontSize: 15 }}>
                      {formatKcal(sub.kcal)}{' '}
                      <Text style={{ color: C.ink2, fontSize: 13 }}>kcal</Text>
                    </Text>
                    <RoundButton
                      icon="plus"
                      label={`Add to ${MEAL_NAMES[meal]}`}
                      onPress={() => router.push({ pathname: '/search', params: { date, meal } } as never)}
                      size={44}
                      bg={C.bgSunken}
                      iconSize={18}
                      strokeWidth={2}
                    />
                  </View>
                  {items.map((it) => (
                    <Pressable
                      key={it.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${it.name} ${formatAmount(it.amount)} ${it.unit}, ${formatKcal(it.nutrients.kcal)} kcal`}
                      onPress={() => router.push({ pathname: '/log', params: { logId: String(it.id) } } as never)}
                      onLongPress={() => {
                        haptics.longPress();
                        router.push({ pathname: '/log', params: { logId: String(it.id) } } as never);
                      }}
                      delayLongPress={450}
                      style={styles.logRow}
                    >
                      <Text style={{ flex: 1, fontSize: 15 }} numberOfLines={1}>
                        {it.name}{' '}
                        <Text style={{ color: C.ink2 }}>
                          · {formatAmount(it.amount)} {it.unit}
                        </Text>
                      </Text>
                      <Text style={{ fontSize: 15 }}>{formatKcal(it.nutrients.kcal)}</Text>
                    </Pressable>
                  ))}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
      <DatePickerModal
        visible={pickerOpen}
        initialDate={date}
        onClose={() => setPickerOpen(false)}
        onSelect={(d) => setDate(d)}
      />
      <Dock active="today" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  scroll: {
    paddingHorizontal: 16,
    gap: 12,
  },
  headerRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  caption: {
    fontSize: 14,
    color: C.ink2,
  },
  dateTitle: {
    fontSize: 22,
    fontWeight: '500',
    letterSpacing: -0.4,
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
  },
  cardTitleRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: {
    fontSize: 20,
  },
  firstRunHint: {
    marginTop: 12,
    height: 40,
    fontSize: 14,
    color: C.ink2,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  leftPill: {
    marginTop: 12,
    height: 40,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 20,
    paddingLeft: 16,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  pctPill: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    width: '48.5%',
    flexGrow: 1,
    height: 130,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingVertical: 14,
    paddingHorizontal: 16,
    justifyContent: 'space-between',
  },
  tileTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  tileVal: {
    fontSize: 15,
    paddingTop: 12,
  },
  tileName: {
    fontSize: 22,
  },
  microRow: {
    height: 60,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingLeft: 20,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lowChip: {
    height: 26,
    paddingHorizontal: 9,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: C.ink1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  mealsHeader: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  pillWhite: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyMeal: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.dockIdle,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 12,
  },
  mealBtn: {
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealBtnText: {
    fontSize: 15,
    fontWeight: '500',
  },
  twoCol: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  smallBtn: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtnText: {
    fontSize: 15,
    fontWeight: '500',
  },
  stepRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  stepRowLine: {
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  stepNum: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: C.ink1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mealHeader: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  logRow: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
