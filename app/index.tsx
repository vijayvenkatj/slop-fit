import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dock } from '@/components/Dock';
import { Gauge } from '@/components/Gauge';
import { TickBar } from '@/components/TickBar';
import { RoundButton } from '@/components/Buttons';
import { DatePickerModal } from '@/components/DatePickerModal';
import { DayOptionsSheet, type SwapOption } from '@/components/DayOptionsSheet';
import { Reveal, ScalePressable } from '@/components/motion';
import { SwipeRow } from '@/components/SwipeRow';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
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
import { microRowsForDay, sumLogs, targetProgress } from '@/lib/analytics';
import { foodIcon } from '@/lib/foodIcons';
import type { LogEntry } from '@/lib/logs';
import { addLogsToList, addLogToList, removeLogsFromList, replaceLogInList } from '@/lib/logs';
import {
  addLog,
  deleteLog,
  deleteLogSync,
  listLibraryFoods,
  listLibraryRecipes,
  logsByDate,
  restoreLogSync,
} from '@/db/repo';
import { deleteDayType, loadCoachSnapshot, setDayIncomplete, setDayType, type CoachSnapshot } from '@/db/coach';
import { timelinePhaseForDate } from '@/lib/coach/plans';
import { formatNumberGroup } from '@/lib/coach/words';
import {
  dayTypeForDate,
  formatDeltaKcal,
  trainingConfigForDate,
  weekTargets,
  weekdayMonIndex,
  type DayMacros,
  type DaySwap,
  type RefeedMap,
} from '@/lib/coach/training';
import { handleCoachOpenHaptics } from '@/lib/coach/events';

const WEEK_STRIP_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function TodayScreen() {
  const isFocused = useIsFocused();
  const hiddenBySheet = useSheetHiding(isFocused);
  const hideA11y = !isFocused || hiddenBySheet;
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const initialDate = typeof params.date === 'string' && params.date ? params.date : todayKey();
  const [date, setDate] = useState(initialDate);
  const [allLogs, setAllLogs] = useState<LogEntry[]>([]);
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [animLit, setAnimLit] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dayOptionsOpen, setDayOptionsOpen] = useState(false);
  const animRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const animTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);
  const reduceMotionRef = useRef(false);
  const prevLitRef = useRef<number | null>(null);
  const prevDateRef = useRef<string | null>(null);
  const hasLoadedRef = useRef(false);
  const loadedDateRef = useRef<string | null>(null);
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
      const snap = await loadCoachSnapshot(todayKey());
      if (!active()) return;
      setSnapshot(snap);
      setAllLogs(snap.logs);
      setLoaded(true);
      hasLoadedRef.current = true;
      loadedDateRef.current = date;
      const dayTargets = snap.targetsForDate(date).targets;
      const dayKcal = sumLogs(snap.logs.filter((l) => l.date === date)).kcal;
      const newLit = dayTargets.kcal > 0 ? targetProgress(dayKcal, dayTargets.kcal).lit : 0;
      const pulse = consumeLogPulse(date);
      clearGaugeAnimation();
      if (pulse !== null && dayTargets.kcal > 0) {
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

  useEffect(() => {
    if (!snapshot || !isFocused) return;
    handleCoachOpenHaptics(snapshot).catch(() => {});
  }, [snapshot, isFocused]);

  const logs = useMemo(() => allLogs.filter((l) => l.date === date), [allLogs, date]);

  const today = todayKey();
  const yesterday = addDaysKey(today, -1);
  const dayResolved = snapshot ? snapshot.targetsForDate(date) : null;
  const targets = dayResolved?.targets ?? null;
  const dayIncomplete = snapshot?.dayFlags.some((f) => f.date === date && f.incomplete) ?? false;
  const baseCaption = date === today ? 'Today' : date === yesterday ? 'Yesterday' : WEEKDAYS[parseDateKey(date).getDay()];
  const caption = dayIncomplete ? `${baseCaption} · not counted` : baseCaption;
  const longDate = formatLongDate(date);
  const dayPhaseItem = snapshot?.timeline ? timelinePhaseForDate(snapshot.timeline, date) : null;
  let phasePillText: string | null = null;
  let phaseWeekText: string | null = null;
  if (dayResolved?.mode) {
    const label =
      dayResolved.mode === 'cut'
        ? 'Losing weight'
        : dayResolved.mode === 'gain'
          ? 'Gaining weight'
          : dayResolved.mode === 'diet_break'
            ? 'Diet break'
            : dayResolved.mode === 'psmf'
              ? 'PSMF'
              : dayResolved.mode === 'maintain'
                ? 'Maintain'
                : 'Manual';
    const weekIndex = dayPhaseItem?.startDate
      ? Math.max(1, Math.floor(daysBetween(dayPhaseItem.startDate, date) / 7) + 1)
      : 1;
    phaseWeekText = `${label} · week ${weekIndex}`;
    phasePillText = dayResolved.refeed ? `${label} · refeed day` : phaseWeekText;
  }
  const cyclingActive = !!(dayResolved?.cyclingActive && dayResolved.week);
  const weekCycle = dayResolved?.week ?? null;
  const todayDayType = dayResolved?.dayType ?? null;
  const canSwapToday = !!(
    snapshot &&
    date === today &&
    cyclingActive &&
    todayDayType &&
    !dayResolved?.refeed &&
    weekCycle
  );
  const stepMode = dayResolved?.stepMode ?? null;
  const stepPlannedGoal = dayResolved?.params?.plannedSteps ?? snapshot?.stepGoal ?? 10000;
  const todayStepsCount = snapshot?.hasStepData ? snapshot.stepMap.get(date)?.count ?? 0 : 0;
  const stepTrendKg = snapshot ? snapshot.trendRate.weightKg ?? snapshot.burn.weightKg : 0;
  const extraSteps = Math.max(0, todayStepsCount - stepPlannedGoal);
  const extraStepsKcal =
    stepMode === 'live' && snapshot ? Math.round(snapshot.profile.kcalPerStepKg * stepTrendKg * extraSteps) : 0;
  const stepsGoalReached = stepPlannedGoal > 0 && todayStepsCount >= stepPlannedGoal;
  const showCheckinPrompt = date === today && !!snapshot?.checkinDue;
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

  const swapPreview = useMemo((): (SwapOption & {
    otherType: 'training' | 'rest';
    toastMessage: string;
  }) | null => {
    if (!snapshot || !canSwapToday || !weekCycle || !todayDayType) return null;
    const cfg = trainingConfigForDate(snapshot.profile, date);
    const beforeDay = weekCycle.days.find((d) => d.date === date) ?? weekCycle.days[0];
    const otherType: 'training' | 'rest' = todayDayType === 'training' ? 'rest' : 'training';
    const base: DayMacros = weekCycle.base;
    const overrides = dayResolved?.params?.overrides ?? {};
    const swaps: DaySwap[] = [];
    for (const [d, t] of Object.entries(snapshot.dayTypes)) {
      if (d >= weekCycle.weekStart && d <= weekCycle.weekEnd && d !== date) swaps.push({ date: d, type: t });
    }
    if (otherType !== dayTypeForDate(cfg.weekdays, date)) swaps.push({ date, type: otherType });
    const refeeds: RefeedMap = {};
    for (const d of weekCycle.days) {
      if (d.refeed) refeeds[d.date] = { kcal: d.kcal, protein: d.protein, carbs: d.carbs, fat: d.fat };
    }
    const preview = weekTargets(
      weekCycle.weekStart,
      base,
      {
        trainingWeekdays: cfg.weekdays,
        trainingShiftPct: cfg.pct,
        trainingShiftKcal: cfg.kcal,
        cycling: true,
        overrides,
      },
      swaps,
      refeeds,
    );
    const afterDay = preview.days.find((d) => d.date === date) ?? preview.days[0];
    const beforeKcal = beforeDay.kcal;
    const afterKcal = afterDay.kcal;
    const diff = afterKcal - beforeKcal;
    const deltaList = preview.days.map((d, i) => d.kcal - weekCycle.days[i].kcal);
    const todayIdx = weekdayMonIndex(date);
    const laterIdx = weekCycle.days.map((_, i) => i).filter((i) => i > todayIdx && !weekCycle.days[i].refeed);
    const range = laterIdx.length === 1
      ? WEEKDAY_SHORT[laterIdx[0]]
      : laterIdx.length > 1
        ? `${WEEKDAY_SHORT[laterIdx[0]]}–${WEEKDAY_SHORT[laterIdx[laterIdx.length - 1]]}`
        : '';
    const share = laterIdx.length > 0 && Math.abs(diff) > 0
      ? Math.round(Math.abs(diff) / laterIdx.length / 10) * 10
      : 0;
    let sentence: string;
    let toastMessage: string;
    if (laterIdx.length === 0) {
      sentence = `Today goes from ${formatNumberGroup(beforeKcal)} to ${formatNumberGroup(afterKcal)}. There are no days left this week, so the week changes by ${formatDeltaKcal(preview.weekTotal - weekCycle.weekTotal)}.`;
      toastMessage = `${WEEKDAY_FULL[todayIdx]} is a ${otherType} day now. The week changes by ${formatDeltaKcal(preview.weekTotal - weekCycle.weekTotal)}.`;
    } else if (diff < 0) {
      sentence = `Today goes from ${formatNumberGroup(beforeKcal)} to ${formatNumberGroup(afterKcal)}. The ${formatNumberGroup(Math.abs(diff))} kcal moves to ${range}, about ${formatNumberGroup(share)} more each day. Your week stays at ${formatNumberGroup(preview.weekTotal)}.`;
      toastMessage = `${WEEKDAY_FULL[todayIdx]} is a ${otherType} day now. ${range} got about ${formatNumberGroup(share)} more.`;
    } else if (diff > 0) {
      sentence = `Today goes from ${formatNumberGroup(beforeKcal)} to ${formatNumberGroup(afterKcal)}. The ${formatNumberGroup(diff)} kcal comes from ${range}, about ${formatNumberGroup(share)} less each day. Your week stays at ${formatNumberGroup(preview.weekTotal)}.`;
      toastMessage = `${WEEKDAY_FULL[todayIdx]} is a ${otherType} day now. ${range} got about ${formatNumberGroup(share)} less.`;
    } else {
      sentence = `Today goes from ${formatNumberGroup(beforeKcal)} to ${formatNumberGroup(afterKcal)}. Your week stays at ${formatNumberGroup(preview.weekTotal)}.`;
      toastMessage = `${WEEKDAY_FULL[todayIdx]} is a ${otherType} day now.`;
    }
    const effect = preview.days.map((_, i) => ({
      label: WEEKDAY_SHORT[i],
      value: formatDeltaKcal(deltaList[i]),
      bold: i === todayIdx && Math.abs(deltaList[i]) > 0,
    }));
    const effectParts = preview.days
      .map((_, i) =>
        Math.round(deltaList[i]) === 0
          ? null
          : `${WEEKDAY_FULL[i]} ${deltaList[i] > 0 ? 'plus' : 'minus'} ${Math.abs(Math.round(deltaList[i]))}`,
      )
      .filter(Boolean);
    return {
      label: `Make today a ${otherType} day`,
      sentence,
      effect,
      effectA11y: `Effect on the week: ${effectParts.join(', ')}`,
      otherType,
      toastMessage,
    };
  }, [snapshot, canSwapToday, weekCycle, todayDayType, date, dayResolved]);

  const swapToday = async () => {
    if (!snapshot || !swapPreview) return;
    const prior = snapshot.dayTypes[date];
    const pattern = dayTypeForDate(trainingConfigForDate(snapshot.profile, date).weekdays, date);
    if (swapPreview.otherType === pattern) await deleteDayType(date);
    else await setDayType(date, swapPreview.otherType);
    notifyDataChanged();
    haptics.daySwapped();
    setDayOptionsOpen(false);
    showToast({
      message: swapPreview.toastMessage,
      actionLabel: 'Undo',
      silentAction: true,
      onAction: async () => {
        if (prior) await setDayType(date, prior);
        else await deleteDayType(date);
        notifyDataChanged();
        haptics.daySwapped();
      },
    });
  };

  const toggleIncomplete = async () => {
    const next = !dayIncomplete;
    await setDayIncomplete(date, next);
    haptics.tap();
    setDayOptionsOpen(false);
    notifyDataChanged();
    showToast({ message: next ? 'Day marked incomplete' : 'Day marked complete' });
  };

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
      val: String(Math.round(totals.protein)),
      target: targets ? Math.round(targets.protein) : null,
      fraction: targets && targets.protein > 0 ? totals.protein / targets.protein : 0,
    },
    {
      name: 'Carbs',
      val: String(Math.round(totals.carbs)),
      target: targets ? Math.round(targets.carbs) : null,
      fraction: targets && targets.carbs > 0 ? totals.carbs / targets.carbs : 0,
    },
    {
      name: 'Fat',
      val: String(Math.round(totals.fat)),
      target: targets ? Math.round(targets.fat) : null,
      fraction: targets && targets.fat > 0 ? totals.fat / targets.fat : 0,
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
          <RoundButton icon="dots" label="Day options" onPress={() => setDayOptionsOpen(true)} />
        </View>

        {!loaded ? null : (
          <>
            {showCheckinPrompt ? (
              <Reveal delay={0}>
                <ScalePressable
                  accessibilityRole="button"
                  accessibilityLabel="Your weekly check-in is ready. See last week and set next week's calories"
                  android_ripple={{ color: C.rippleDark }}
                  scaleTo={0.985}
                  onPress={() => {
                    haptics.tap();
                    router.push('/checkin');
                  }}
                  style={styles.checkinPrompt}
                >
                  <View style={styles.checkinIcon}>
                    <Icon name="calendarCheck" size={22} color={C.ember} strokeWidth={1.8} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: 16, fontWeight: '500' }}>Your weekly check-in is ready</Text>
                    <Text style={{ fontSize: 13, color: C.ink2 }}>See last week and set next week's calories</Text>
                  </View>
                  <Icon name="chevronRight" size={18} color={C.ink1} strokeWidth={1.8} />
                </ScalePressable>
              </Reveal>
            ) : null}

            <Reveal delay={showCheckinPrompt ? 20 : 0}>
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
                {cyclingActive && todayDayType ? (
                  dayResolved?.refeed ? (
                    <View style={styles.phasePill}>
                      <Text style={{ fontSize: 13 }}>Refeed day</Text>
                    </View>
                  ) : todayDayType === 'training' ? (
                    <View style={styles.dayPillInk}>
                      <Icon name="dumbbell" size={14} color={C.inkInverse} strokeWidth={2} />
                      <Text style={{ fontSize: 13, color: C.inkInverse }}>Training day</Text>
                    </View>
                  ) : (
                    <View style={styles.dayPillRest}>
                      <Text style={{ fontSize: 13 }}>Rest day</Text>
                    </View>
                  )
                ) : phasePillText ? (
                  <View style={styles.phasePill}>
                    <Text style={{ fontSize: 13 }} numberOfLines={1}>
                      {phasePillText}
                    </Text>
                  </View>
                ) : (
                  <Icon name="chevronRight" size={18} color={C.ink1} strokeWidth={1.8} />
                )}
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
              {cyclingActive && todayDayType ? (
                <View style={{ marginTop: 8, alignItems: 'center', gap: 2 }}>
                  <Text style={{ fontSize: 13, color: C.ink2 }}>
                    {dayResolved?.dayType === 'training'
                      ? `Rest days are ${formatNumberGroup(Math.round(dayResolved?.restKcal ?? 0))}. Your week averages ${formatNumberGroup(Math.round(dayResolved?.weekBaseKcal ?? 0))}.`
                      : `Training days are ${formatNumberGroup(Math.round(dayResolved?.trainingKcal ?? 0))}. Your week averages ${formatNumberGroup(Math.round(dayResolved?.weekBaseKcal ?? 0))}.`}
                  </Text>
                  {dayResolved?.stepMode === 'live' && dayResolved.extraStepsKcal > 0 ? (
                    <Text style={{ fontSize: 13, color: C.ink2 }}>
                      {`Includes ${formatNumberGroup(dayResolved.extraStepsKcal)} kcal for your extra steps`}
                    </Text>
                  ) : null}
                </View>
              ) : dayResolved?.stepMode === 'live' && dayResolved.extraStepsKcal > 0 ? (
                <Text style={{ marginTop: 8, fontSize: 13, color: C.ink2 }}>
                  {`Includes ${formatNumberGroup(dayResolved.extraStepsKcal)} kcal for your extra steps`}
                </Text>
              ) : null}
            </ScalePressable>
            </Reveal>

            {cyclingActive && weekCycle ? (
              <Reveal delay={25}>
                <ScalePressable
                  accessibilityRole="button"
                  accessibilityLabel={`Week of ${formatLongDate(weekCycle.weekStart)}: ${weekCycle.days
                    .map(
                      (d, i) =>
                        `${WEEKDAY_FULL[i]} ${d.dayType}${d.date === today ? ' (today)' : ''}`,
                    )
                    .join(', ')}`}
                  android_ripple={{ color: C.rippleDark }}
                  scaleTo={0.985}
                  onPress={() => {
                    haptics.tap();
                    router.push({ pathname: '/week', params: { date } } as never);
                  }}
                  style={styles.weekCard}
                >
                  <View style={{ height: 28, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Text style={{ fontSize: 17, flex: 1 }}>This week</Text>
                    {phaseWeekText ? (
                      <Text style={{ fontSize: 13, color: C.ink2 }}>{phaseWeekText}</Text>
                    ) : null}
                    <Icon name="chevronRight" size={18} color={C.ink1} strokeWidth={1.8} />
                  </View>
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    {weekCycle.days.map((d, i) => {
                      const isToday = d.date === today;
                      const isTraining = d.dayType === 'training';
                      return (
                        <View key={d.date} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              color: isToday ? C.ink1 : C.ink2,
                              fontWeight: isToday ? '500' : '400',
                            }}
                          >
                            {WEEK_STRIP_LETTERS[i]}
                          </Text>
                          {isToday ? (
                            <View style={styles.weekTodayRing}>
                              <View
                                style={[
                                  styles.weekCircleInner,
                                  { backgroundColor: isTraining ? C.ink1 : C.bgSunken },
                                ]}
                              >
                                <Text
                                  style={{
                                    fontSize: 13,
                                    color: isTraining ? C.inkInverse : C.ink1,
                                  }}
                                >
                                  {parseDateKey(d.date).getDate()}
                                </Text>
                              </View>
                            </View>
                          ) : (
                            <View
                              style={[
                                styles.weekCircle,
                                { backgroundColor: isTraining ? C.ink1 : C.bgSunken },
                              ]}
                            >
                              <Text
                                style={{
                                  fontSize: 13,
                                  color: isTraining ? C.inkInverse : C.ink1,
                                }}
                              >
                                {parseDateKey(d.date).getDate()}
                              </Text>
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 16 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.ink1 }} />
                      <Text style={{ fontSize: 12, color: C.ink2 }}>
                        {`Training ${formatNumberGroup(Math.round(weekCycle.trainingKcal))}`}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.line }} />
                      <Text style={{ fontSize: 12, color: C.ink2 }}>
                        {`Rest ${formatNumberGroup(Math.round(weekCycle.restKcal))}`}
                      </Text>
                    </View>
                  </View>
                </ScalePressable>
              </Reveal>
            ) : null}

            <Reveal delay={45} style={styles.tileGrid}>
              {macroTiles.map((t) => (
                <ScalePressable
                  key={t.name}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.name} ${t.val}${t.target !== null ? `/${t.target} g` : ' g'}`}
                  android_ripple={{ color: C.rippleDark }}
                  scaleTo={0.96}
                  onPress={() => {
                    haptics.tap();
                    router.push({ pathname: '/nutrition', params: { date } } as never);
                  }}
                  style={styles.tile}
                >
                  <Text style={{ fontSize: 15 }}>{t.name}</Text>
                  <View style={{ gap: 6 }}>
                    <Text
                      style={{ fontSize: 20, fontWeight: '300', letterSpacing: -0.4 }}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {t.val}
                      <Text style={{ fontSize: 12, color: C.ink2, letterSpacing: 0 }}>
                        {t.target !== null ? ` / ${t.target} g` : ' g'}
                      </Text>
                    </Text>
                    <TickBar
                      n={14}
                      fraction={t.fraction}
                      color={C.ember}
                      width={78}
                      height={10}
                      strokeWidth={3}
                      y1={2}
                      y2={8}
                      accessibilityLabel={`${t.name} progress ${t.val}${t.target !== null ? ` of ${t.target} g` : ' g'}`}
                    />
                  </View>
                </ScalePressable>
              ))}
            </Reveal>

            {snapshot?.hasStepData ? (
              <Reveal delay={90}>
                <ScalePressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    stepsGoalReached
                      ? `Steps ${formatNumberGroup(todayStepsCount)} of ${formatNumberGroup(Math.max(0, stepPlannedGoal))}, goal reached`
                      : `Steps ${formatNumberGroup(todayStepsCount)} of ${formatNumberGroup(Math.max(0, stepPlannedGoal))}`
                  }
                  android_ripple={{ color: C.rippleDark }}
                  scaleTo={0.985}
                  onPress={() => {
                    haptics.tap();
                    router.push('/steps');
                  }}
                  style={styles.stepsCard}
                >
                  <View style={{ height: 28, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Text style={{ fontSize: 17, flex: 1 }}>Steps</Text>
                    <Text style={{ fontSize: 15 }}>
                      {formatNumberGroup(todayStepsCount)}{' '}
                      <Text style={{ color: C.ink2 }}>/ {formatNumberGroup(Math.max(0, stepPlannedGoal))}</Text>
                    </Text>
                    <Icon name="chevronRight" size={18} color={C.ink1} strokeWidth={1.8} />
                  </View>
                  <TickBar
                    n={40}
                    fraction={stepPlannedGoal > 0 ? todayStepsCount / stepPlannedGoal : 0}
                    color={C.ember}
                    width={318}
                    height={12}
                    strokeWidth={4}
                    y1={2}
                    y2={10}
                    accessibilityLabel={stepsGoalReached ? 'Steps goal reached' : 'Steps progress'}
                  />
                  <Text style={{ fontSize: 13, color: C.ink2 }}>
                    {stepsGoalReached
                      ? extraStepsKcal > 0
                        ? `Goal reached. The extra ${formatNumberGroup(extraSteps)} steps added ${formatNumberGroup(extraStepsKcal)} kcal.`
                        : 'Goal reached.'
                      : cyclingActive && stepMode === 'live'
                        ? `Steps over ${formatNumberGroup(Math.max(0, stepPlannedGoal))} add to today's target.`
                        : `${formatNumberGroup(Math.max(0, stepPlannedGoal - todayStepsCount))} steps to go.`}
                  </Text>
                </ScalePressable>
              </Reveal>
            ) : null}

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
              <Text style={{ flex: 1, fontSize: 17 }}>Micronutrients</Text>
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
      <DayOptionsSheet
        visible={dayOptionsOpen}
        dateTitle={`${longDate}`}
        subtitle={
          cyclingActive && todayDayType
            ? `${dayResolved?.refeed ? 'Refeed day' : todayDayType === 'training' ? 'Training day' : 'Rest day'} · ${formatNumberGroup(Math.round(weekCycle?.days.find((d) => d.date === date)?.kcal ?? targets?.kcal ?? 0))} kcal`
            : undefined
        }
        swap={
          swapPreview
            ? {
                label: swapPreview.label,
                sentence: swapPreview.sentence,
                effect: swapPreview.effect,
                effectA11y: swapPreview.effectA11y,
              }
            : null
        }
        onSwap={() => {
          swapToday().catch(() => {});
        }}
        incompleteLabel={dayIncomplete ? 'Mark day complete' : 'Mark day incomplete'}
        incompleteSub={dayIncomplete ? 'Count this day again' : 'Leave this day out of your daily burn'}
        onToggleIncomplete={() => {
          toggleIncomplete().catch(() => {});
        }}
        onPickDate={() => {
          setDayOptionsOpen(false);
          setPickerOpen(true);
        }}
        onClose={() => setDayOptionsOpen(false)}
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
    gap: 10,
  },
  tile: {
    flex: 1,
    height: 104,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 12,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  phasePill: {
    height: 32,
    maxWidth: 200,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPillInk: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: C.ink1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dayPillRest: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: C.bgCard,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekCard: {
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingTop: 14,
    paddingBottom: 16,
    paddingLeft: 20,
    paddingRight: 16,
    gap: 12,
  },
  weekCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekTodayRing: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: C.ink1,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekCircleInner: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkinPrompt: {
    minHeight: 72,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingTop: 12,
    paddingBottom: 12,
    paddingLeft: 12,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    overflow: 'hidden',
  },
  checkinIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: C.emberSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepsCard: {
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingTop: 14,
    paddingBottom: 16,
    paddingLeft: 20,
    paddingRight: 16,
    gap: 10,
    overflow: 'hidden',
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
