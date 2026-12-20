import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dock } from '@/components/Dock';
import { Gauge } from '@/components/Gauge';
import { TickBar } from '@/components/TickBar';
import { RoundButton } from '@/components/Buttons';
import { DatePickerModal } from '@/components/DatePickerModal';
import { TrendsCard } from '@/components/TrendsCard';
import { Reveal, ScalePressable } from '@/components/motion';
import { SwipeRow } from '@/components/SwipeRow';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useSettings } from '@/state/Settings';
import { useToast } from '@/state/Toast';
import { consumeLogPulse, peekLogPulse } from '@/state/logPulse';
import { notifyDataChanged, onDataChanged } from '@/state/dataEvents';
import { prefetchLibraryCache } from '@/state/libraryCache';
import { setViewedDate } from '@/state/viewedDate';
import { useSheetHiding } from '@/state/Overlay';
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
import { formatAmount, formatKcal, nutrientName } from '@/lib/nutrition';
import { formatDisplayWeight } from '@/lib/weight';
import { microRowsForDay, sumLogs, targetProgress } from '@/lib/analytics';
import { foodIcon } from '@/lib/foodIcons';
import type { LogEntry, Targets } from '@/lib/logs';
import { addLogsToList, addLogToList, removeLogsFromList, replaceLogInList } from '@/lib/logs';
import {
  addLog,
  deleteLog,
  deleteLogSync,
  getTargets,
  listLibraryFoods,
  listLibraryRecipes,
  listLogs,
  listWeights,
  logsByDate,
  restoreLogSync,
} from '@/db/repo';

export default function TodayScreen() {
  const isFocused = useIsFocused();
  const hiddenBySheet = useSheetHiding(isFocused);
  const hideA11y = !isFocused || hiddenBySheet;
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const initialDate = typeof params.date === 'string' && params.date ? params.date : todayKey();
  const [date, setDate] = useState(initialDate);
  const [allLogs, setAllLogs] = useState<LogEntry[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [weights, setWeights] = useState<{ date: string; kg: number }[]>([]);
  const [latestWeight, setLatestWeight] = useState<{ date: string; kg: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [animLit, setAnimLit] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const animRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const animTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);
  const reduceMotionRef = useRef(false);
  const prevLitRef = useRef<number | null>(null);
  const prevDateRef = useRef<string | null>(null);
  const hasLoadedRef = useRef(false);
  const loadedDateRef = useRef<string | null>(null);
  const { weightUnit } = useSettings();
  const { showToast } = useToast();

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        reduceMotionRef.current = enabled;
      })
      .catch(() => {});
  }, []);

  const clearGaugeAnimation = useCallback(() => {
    if (animRef.current) {
      clearInterval(animRef.current);
      animRef.current = null;
    }
    if (animTimeoutRef.current) {
      clearTimeout(animTimeoutRef.current);
      animTimeoutRef.current = null;
    }
  }, []);

  const animateGaugeTo = useCallback((from: number, to: number, withLogHaptic: boolean) => {
    if (reduceMotionRef.current || from === to) {
      setAnimLit(null);
      if (withLogHaptic) {
        animTimeoutRef.current = setTimeout(() => {
          animTimeoutRef.current = null;
          haptics.todayGauge(to);
        }, 170);
      }
      return;
    }
    // Match the native H9 composition: up to 8 ticks beat ~100 ms each,
    // while longer gauges spread across the ~900 ms 8-tick burst. Both
    // start 170 ms after the log so the H4 confirm click finishes first.
    const tickMs = withLogHaptic ? (to <= 8 ? 100 : Math.max(12, Math.round(900 / Math.max(to, 1)))) : 12;
    const startTicks = () => {
      setAnimLit(from);
      const step = to > from ? 1 : -1;
      let cur = from;
      animRef.current = setInterval(() => {
        cur += step;
        if (cur === to) {
          if (animRef.current) clearInterval(animRef.current);
          animRef.current = null;
          setAnimLit(null);
        } else {
          setAnimLit(cur);
        }
      }, tickMs);
    };
    if (withLogHaptic) {
      animTimeoutRef.current = setTimeout(() => {
        animTimeoutRef.current = null;
        startTicks();
        haptics.todayGauge(to);
      }, 170);
    } else {
      startTicks();
    }
  }, []);

  const load = useCallback(
    async (active: () => boolean) => {
      const [t, weights, everyLog] = await Promise.all([getTargets(), listWeights(), listLogs()]);
      if (!active()) return;
      setAllLogs(everyLog);
      setTargets(t);
      setWeights(weights);
      const upToDate = weights.filter((w) => w.date <= date);
      setLatestWeight(upToDate.length ? upToDate[upToDate.length - 1] : null);
      setLoaded(true);
      hasLoadedRef.current = true;
      loadedDateRef.current = date;

      const dayKcal = sumLogs(everyLog.filter((l) => l.date === date)).kcal;
      const newLit = t && t.kcal > 0 ? targetProgress(dayKcal, t.kcal).lit : 0;
      const pulse = consumeLogPulse(date);
      clearGaugeAnimation();
      if (pulse !== null && t && t.kcal > 0) {
        // Hold the gauge at the old level until the H9 tick burst starts.
        if (!reduceMotionRef.current) setAnimLit(0);
        animateGaugeTo(0, pulse, true);
        prevLitRef.current = pulse;
        prevDateRef.current = date;
        return;
      }
      if (!reduceMotionRef.current) {
        const from = prevDateRef.current === date && prevLitRef.current !== null ? prevLitRef.current : 0;
        animateGaugeTo(from, newLit, false);
      } else {
        setAnimLit(null);
      }
      prevLitRef.current = newLit;
      prevDateRef.current = date;
    },
    [animateGaugeTo, clearGaugeAnimation, date],
  );

  useEffect(() => {
    setViewedDate(date);
  }, [date]);

  useEffect(
    () =>
      onDataChanged((change) => {
        if (change.type === 'logAdded') {
          if (peekLogPulse(date) !== null && !reduceMotionRef.current) setAnimLit(0);
          setAllLogs((cur) => addLogToList(cur, change.entry));
          return;
        }
        if (change.type === 'logsAdded') {
          setAllLogs((cur) => addLogsToList(cur, change.entries));
          return;
        }
        if (change.type === 'logUpdated') {
          if (peekLogPulse(date) !== null && !reduceMotionRef.current) setAnimLit(0);
          setAllLogs((cur) => replaceLogInList(cur, change.before, change.after));
          return;
        }
        if (change.type === 'logDeleted') {
          setAllLogs((cur) => removeLogsFromList(cur, [change.entry]));
          return;
        }
        if (change.type === 'logsDeleted') {
          setAllLogs((cur) => removeLogsFromList(cur, change.entries));
          return;
        }
        load(() => true).catch(() => {});
      }),
    [load, date],
  );

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      if (!hasLoadedRef.current || loadedDateRef.current !== date) {
        load(() => isActive).catch(() => {});
      } else {
        clearGaugeAnimation();
        const pulse = consumeLogPulse(date);
        if (pulse !== null) {
          if (!reduceMotionRef.current) setAnimLit(0);
          animateGaugeTo(0, pulse, true);
          prevLitRef.current = pulse;
          prevDateRef.current = date;
        } else {
          setAnimLit((current) => (current === null ? current : null));
        }
      }
      return () => {
        isActive = false;
        clearGaugeAnimation();
      };
    }, [load, date, animateGaugeTo, clearGaugeAnimation]),
  );

  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => {
      prefetchLibraryCache(listLibraryFoods, listLibraryRecipes);
    }, 300);
    return () => clearTimeout(timer);
  }, [loaded]);

  const logs = useMemo(() => allLogs.filter((l) => l.date === date), [allLogs, date]);

  const today = todayKey();
  const yesterday = addDaysKey(today, -1);
  const caption = date === today ? 'Today' : date === yesterday ? 'Yesterday' : WEEKDAYS[parseDateKey(date).getDay()];
  const longDate = formatLongDate(date);

  const totals = sumLogs(logs);
  const progress = targetProgress(totals.kcal, targets?.kcal ?? null);
  const microRows = microRowsForDay(totals, targets?.micros);
  const lowRows = microRows.targeted.filter((r) => r.low && r.amount > 0);
  const lowCount = lowRows.length;
  const lowNames =
    lowRows
      .slice(0, 3)
      .map((r) => nutrientName(r.key))
      .join(' · ') + (lowCount > 3 ? ` +${lowCount - 3}` : '');

  const deleteEntry = (entry: LogEntry) => {
    if (!entry.id) return;
    deleteLogSync(entry.id);
    notifyDataChanged({ type: 'logDeleted', entry });
    showToast({
      message: `Deleted ${entry.name}`,
      actionLabel: 'Undo',
      onAction: () => {
        const restoredId = restoreLogSync(entry);
        notifyDataChanged({ type: 'logAdded', entry: { ...entry, id: restoredId } });
      },
    });
  };

  const copyEntries = async (source: LogEntry[], label: string) => {
    if (source.length === 0) {
      showToast({ message: `Nothing logged to copy for ${label}` });
      return;
    }
    const saved: LogEntry[] = [];
    for (const l of source) {
      const entry: LogEntry = {
        date,
        meal: l.meal,
        itemType: l.itemType,
        itemId: l.itemId,
        name: l.name,
        amount: l.amount,
        unit: l.unit,
        grams: l.grams,
        nutrients: l.nutrients,
      };
      const id = await addLog(entry);
      saved.push({ ...entry, id });
    }
    notifyDataChanged({ type: 'logsAdded', entries: saved });
    showToast({
      message: `Copied ${source.length} item${source.length === 1 ? '' : 's'} from yesterday`,
      actionLabel: 'Undo',
      onAction: async () => {
        for (const e of saved) if (e.id) await deleteLog(e.id);
        notifyDataChanged({ type: 'logsDeleted', entries: saved });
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

  const macroTiles = [
    {
      name: 'Protein',
      icon: 'meat' as const,
      val: String(Math.round(totals.protein)),
      unit: targets ? `/${Math.round(targets.protein)} g` : ' g',
      fraction: targets && targets.protein > 0 ? totals.protein / targets.protein : 0,
      showBar: true,
      onPress: () => router.push({ pathname: '/nutrition', params: { date } } as never),
    },
    {
      name: 'Carbs',
      icon: 'carbs' as const,
      val: String(Math.round(totals.carbs)),
      unit: targets ? `/${Math.round(targets.carbs)} g` : ' g',
      fraction: targets && targets.carbs > 0 ? totals.carbs / targets.carbs : 0,
      showBar: true,
      onPress: () => router.push({ pathname: '/nutrition', params: { date } } as never),
    },
    {
      name: 'Fat',
      icon: 'oil' as const,
      val: String(Math.round(totals.fat)),
      unit: targets ? `/${Math.round(targets.fat)} g` : ' g',
      fraction: targets && targets.fat > 0 ? totals.fat / targets.fat : 0,
      showBar: true,
      onPress: () => router.push({ pathname: '/nutrition', params: { date } } as never),
    },
    {
      name: 'Weight',
      icon: 'scale' as const,
      val: latestWeight ? formatDisplayWeight(latestWeight.kg, weightUnit) : '—',
      unit: latestWeight ? ` ${weightUnit}` : '',
      fraction: 0,
      showBar: false,
      onPress: () => router.replace('/progress' as never),
    },
  ];

  return (
    <View
      style={styles.root}
      accessibilityElementsHidden={hideA11y}
      importantForAccessibility={hideA11y ? 'no-hide-descendants' : 'auto'}
    >
      <ScrollView
        style={{ marginTop: insets.top }}
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: 16, paddingBottom: 96 + insets.bottom },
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
            <Reveal delay={0}>
            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel="Calories detail"
              android_ripple={{ color: C.rippleDark }}
              scaleTo={0.985}
              onPress={() => {
                haptics.tap();
                router.push({ pathname: '/nutrition', params: { date } } as never);
              }}
              style={[styles.card, { overflow: 'hidden' }]}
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
                      : `Target ${formatKcal(targets.kcal)} kcal`}
                  </Text>
                  <View style={styles.pctPill}>
                    <Text style={{ fontSize: 13, fontWeight: '500' }}>{`${progress.pct}%`}</Text>
                  </View>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Set a target"
                  onPress={() => {
                    haptics.tap();
                    router.push('/targets');
                  }}
                  style={styles.leftPill}
                >
                  <Text style={{ fontSize: 14 }}>Set a target</Text>
                </Pressable>
              )}
            </ScalePressable>
            </Reveal>

            <Reveal delay={45} style={styles.tileGrid}>
              {macroTiles.map((t) => (
                <ScalePressable
                  key={t.name}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.name} ${t.val}${t.unit}`}
                  android_ripple={{ color: C.rippleDark }}
                  scaleTo={0.96}
                  onPress={() => {
                    haptics.tap();
                    t.onPress();
                  }}
                  style={styles.tile}
                >
                  <View style={styles.tileTop}>
                    <IconCircle name={t.icon} size={40} iconSize={19} />
                    <Text
                      style={styles.tileVal}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {t.val}
                      <Text style={{ color: C.ink2 }}>{t.unit}</Text>
                    </Text>
                  </View>
                  <View style={{ gap: 6 }}>
                    <Text style={styles.tileName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                      {t.name}
                    </Text>
                    {t.showBar ? (
                      <TickBar
                        n={20}
                        fraction={t.fraction}
                        color={C.ink1}
                        width={100}
                        height={8}
                        strokeWidth={3}
                        y1={1.5}
                        y2={6.5}
                        accessibilityLabel={`${t.name} progress ${t.val}${t.unit}`}
                      />
                    ) : null}
                  </View>
                </ScalePressable>
              ))}
            </Reveal>

            <Reveal delay={90}>
              <TrendsCard logs={allLogs} weights={weights} targets={targets} weightUnit={weightUnit} />
            </Reveal>

            <Reveal delay={130}>
            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel={lowCount > 0 ? `Micronutrients, ${lowCount} low: ${lowNames}` : 'Micronutrients'}
              android_ripple={{ color: C.rippleDark }}
              scaleTo={0.98}
              onPress={() => {
                haptics.tap();
                router.push({ pathname: '/nutrition', params: { date } } as never);
              }}
              style={styles.microRow}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 17 }}>Micronutrients</Text>
                {lowCount > 0 ? (
                  <Text style={{ fontSize: 12, color: C.ink2 }} numberOfLines={1}>
                    {lowNames}
                  </Text>
                ) : null}
              </View>
              {lowCount > 0 ? (
                <View style={styles.lowChip}>
                  <Icon name="arrowDown" size={12} color={C.ink1} strokeWidth={2.4} />
                  <Text style={{ fontSize: 12, fontWeight: '500' }}>{`${lowCount} low`}</Text>
                </View>
              ) : null}
              <Icon name="chevronRight" size={18} color={C.ink1} strokeWidth={1.8} />
            </ScalePressable>
            </Reveal>

            <Reveal delay={160}>
            <View style={styles.mealsHeader}>
              <Text style={{ fontSize: 26, letterSpacing: -0.5 }}>Meals</Text>
              <ScalePressable
                accessibilityRole="button"
                accessibilityLabel="Copy yesterday"
                android_ripple={{ color: C.rippleDark }}
                scaleTo={0.95}
                onPress={() => {
                  haptics.tap();
                  copyYesterdayAll();
                }}
                style={styles.pillWhite}
              >
                <Text style={{ fontSize: 14 }} numberOfLines={1}>
                  Copy yesterday
                </Text>
              </ScalePressable>
            </View>
            </Reveal>

            {MEAL_ORDER.map((meal, mealIdx) => {
              const items = logs.filter((l) => l.meal === meal);
              const sub = sumLogs(items);
              if (items.length === 0) {
                return (
                  <Reveal key={meal} delay={190 + mealIdx * 35}>
                  <View style={styles.emptyMeal}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 18 }}>{MEAL_NAMES[meal]}</Text>
                      <Text style={{ fontSize: 13, color: C.ink2 }}>Nothing logged</Text>
                    </View>
                    <View style={styles.twoCol}>
                      <ScalePressable
                        accessibilityRole="button"
                        accessibilityLabel={`Add to ${MEAL_NAMES[meal]}`}
                        android_ripple={{ color: C.rippleLight }}
                        scaleTo={0.96}
                        onPress={() => {
                          haptics.tap();
                          router.push({ pathname: '/search', params: { date, meal } } as never);
                        }}
                        style={[styles.mealBtn, { backgroundColor: C.ink1 }]}
                      >
                        <Text
                          style={[styles.mealBtnText, { color: C.inkInverse }]}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                        >
                          + Add food
                        </Text>
                      </ScalePressable>
                      <ScalePressable
                        accessibilityRole="button"
                        accessibilityLabel={`Same as yesterday ${MEAL_NAMES[meal]}`}
                        android_ripple={{ color: C.rippleDark }}
                        scaleTo={0.96}
                        onPress={() => {
                          haptics.tap();
                          copyMeal(meal);
                        }}
                        style={[styles.mealBtn, { backgroundColor: C.bgSunken }]}
                      >
                        <Text
                          style={styles.mealBtnText}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                        >
                          Same as yesterday
                        </Text>
                      </ScalePressable>
                    </View>
                  </View>
                  </Reveal>
                );
              }
              return (
                <Reveal key={meal} delay={190 + mealIdx * 35}>
                <View style={styles.card}>
                  <View style={styles.mealHeader}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 20 }} numberOfLines={1}>
                        {MEAL_NAMES[meal]}
                      </Text>
                      <Text style={{ fontSize: 12, color: C.ink2, marginTop: 1 }} numberOfLines={1}>
                        {`P ${Math.round(sub.protein)} · C ${Math.round(sub.carbs)} · F ${Math.round(sub.fat)} g`}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 15 }} numberOfLines={1}>
                      {formatKcal(sub.kcal)}{' '}
                      <Text style={{ color: C.ink2, fontSize: 13 }}>kcal</Text>
                    </Text>
                    <ScalePressable
                      accessibilityRole="button"
                      accessibilityLabel={`Add to ${MEAL_NAMES[meal]}`}
                      android_ripple={{ color: C.rippleDark }}
                      scaleTo={0.94}
                      onPress={() => {
                        haptics.tap();
                        router.push({ pathname: '/search', params: { date, meal } } as never);
                      }}
                      style={styles.addPill}
                    >
                      <Icon name="plus" size={14} color={C.ink1} strokeWidth={2.2} />
                      <Text style={{ fontSize: 14, fontWeight: '500' }}>Add</Text>
                    </ScalePressable>
                  </View>
                  {items.map((it) => (
                    <SwipeRow key={it.id} onDelete={() => deleteEntry(it)}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${it.name} ${formatAmount(it.amount)} ${it.unit}, ${formatKcal(it.nutrients.kcal)} kcal`}
                        android_ripple={{ color: C.rippleDark }}
                        onPressIn={() => {
                          longPressedRef.current = false;
                        }}
                        onPress={() => {
                          if (longPressedRef.current) {
                            longPressedRef.current = false;
                            return;
                          }
                          haptics.tap();
                          router.push({ pathname: '/log', params: { logId: String(it.id) } } as never);
                        }}
                        onLongPress={() => {
                          longPressedRef.current = true;
                          haptics.longPress();
                          router.push({ pathname: '/log', params: { logId: String(it.id) } } as never);
                        }}
                        delayLongPress={450}
                        style={styles.logRow}
                      >
                        <IconCircle name={foodIcon(it.name)} size={28} iconSize={14} />
                        <Text style={{ flex: 1, fontSize: 15 }} numberOfLines={1}>
                          {it.name}{' '}
                          <Text style={{ color: C.ink2 }}>
                            · {formatAmount(it.amount)} {it.unit}
                          </Text>
                        </Text>
                        <Text style={{ fontSize: 15 }}>{formatKcal(it.nutrients.kcal)}</Text>
                        <Icon name="chevronRight" size={15} color={C.ink2} strokeWidth={1.8} />
                      </Pressable>
                    </SwipeRow>
                  ))}
                </View>
                </Reveal>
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
    height: 118,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingVertical: 13,
    paddingHorizontal: 16,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  tileTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  tileVal: {
    flexShrink: 1,
    fontSize: 15,
    textAlign: 'right',
  },
  tileName: {
    fontSize: 19,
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
    overflow: 'hidden',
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
    overflow: 'hidden',
  },
  emptyMeal: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 10,
  },
  mealBtn: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  addPill: {
    height: 38,
    paddingHorizontal: 13,
    borderRadius: 19,
    backgroundColor: C.bgSunken,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    overflow: 'hidden',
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
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 4,
  },
  logRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
