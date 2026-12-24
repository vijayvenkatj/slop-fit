import { transitionMessage } from '@/lib/coach/flow';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useScrollToTop, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { Segmented } from '@/components/Segmented';
import { StrengthPanel } from '@/components/StrengthPanel';
import { hasSavedStrengthWorkoutsSync } from '@/db/strength';
import { tabStyles } from '@/components/tabStyles';
import { TickBar } from '@/components/TickBar';
import { Sparkline } from '@/components/Sparkline';
import { GrowBar, PopIn, ScalePressable } from '@/components/motion';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useSettings } from '@/state/Settings';
import { onDataChanged } from '@/state/dataEvents';
import { loadTabCoachSnapshot } from '@/state/tabSnapshotCache';
import * as haptics from '@/lib/haptics';
import { beginPerf } from '@/lib/perf';
import {
  dailyKcalTrend,
  daysOnTarget,
  macroAverages,
  microAverages,
  microGaps,
  streakStats,
  weeklyCalories,
  weeklyDeltas,
} from '@/lib/analytics';
import { nutrientName, nutrientUnit, formatKcal, formatWeight } from '@/lib/nutrition';
import { cmToDisplay, formatSigned, kgToDisplay, weightSeries, type WeightRange } from '@/lib/weight';
import { addDaysKey, daysBetween, todayKey, formatWeekLabel, formatShortDate } from '@/lib/dates';
import type { CoachSnapshot, GoalSnapshot } from '@/db/coach';
import type { AdherenceWeek, BodyRow, StepChartData } from '@/lib/coach/metrics';
import { goalSummary } from '@/lib/coach/goalSummary';
import { formatNumberGroup } from '@/lib/coach/words';
import { getSettingSync, setSetting } from '@/db/repo';

type ProgressSide = 'body' | 'strength';
const PROGRESS_SIDE_KEY = 'progressSide';
const PROGRESS_SIDE_OPTIONS: { label: string; value: ProgressSide }[] = [
  { label: 'Body', value: 'body' },
  { label: 'Strength', value: 'strength' },
];

function initialProgressSide(): ProgressSide {
  try {
    return getSettingSync(PROGRESS_SIDE_KEY, 'body') === 'strength' ? 'strength' : 'body';
  } catch {
    return 'body';
  }
}

function peekStrengthWorkouts(): boolean {
  try {
    return hasSavedStrengthWorkoutsSync();
  } catch {
    return false;
  }
}

function kgText(kg: number, unit: 'kg' | 'lb', decimals = 1): string {
  return kgToDisplay(kg, unit).toFixed(decimals);
}

function GoalCard({
  snapshot,
  goal,
  weightUnit,
  onPress,
}: {
  snapshot: CoachSnapshot;
  goal: GoalSnapshot | null;
  weightUnit: 'kg' | 'lb';
  onPress: () => void;
}) {
  const percent = goal ? Math.round(goal.fraction * 100) : 0;
  if (!goal) {
    const { title, detail } = goalSummary(snapshot.timeline, (kg) => `${kgText(kg, weightUnit)} ${weightUnit}`);
    const trend = snapshot.trendRate.weightKg;
    const caption =
      snapshot.currentPhase && trend !== null
        ? `${detail} · ${kgText(trend, weightUnit)} ${weightUnit} now`
        : detail;
    return (
      <ScalePressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${caption}`}
        android_ripple={{ color: C.rippleDark }}
        scaleTo={0.985}
        onPress={onPress}
        style={[styles.card, { paddingVertical: 20, gap: 8 }]}
      >
        <View style={{ height: 28, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ flex: 1, fontSize: 15, color: C.ink2 }}>Goal</Text>
          <Icon name="chevronRight" size={18} color={C.ink1} />
        </View>
        <Text style={{ fontSize: 26, letterSpacing: -0.6 }}>{title}</Text>
        <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>{caption}</Text>
      </ScalePressable>
    );
  }
  const targetText = `${kgText(goal.targetWeightKg, weightUnit)} ${weightUnit}`;
  const action = goal.actionWord;
  const header = goal.reached
    ? 'Goal · reached'
    : action === 'Maintain'
      ? `Goal · maintain at ${targetText}`
      : `Goal · ${action.toLowerCase()} to ${targetText}`;
  const isGain = action === 'Gain';
  const progressValue = kgToDisplay(goal.progressKg, weightUnit).toFixed(1);
  const toGoValue = kgToDisplay(goal.toGoKg, weightUnit).toFixed(1);
  const startTrend = snapshot.trendRate.weightKg ?? goal.currentWeightKg;
  const totalSpan = isGain
    ? Math.abs(goal.targetWeightKg - (goal.startWeightKg ?? startTrend))
    : Math.abs((goal.startWeightKg ?? startTrend) - goal.targetWeightKg);
  const progressWord = isGain ? 'gained' : 'lost';
  const a11y = goal.reached
    ? `Goal reached. You reached ${targetText}.`
    : `${kgText(goal.progressKg, weightUnit)} of ${kgText(totalSpan || goal.progressKg + goal.toGoKg, weightUnit)} ${weightUnit} ${progressWord}, ${percent}%`;
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      android_ripple={{ color: C.rippleDark }}
      scaleTo={0.985}
      onPress={onPress}
      style={[styles.card, { paddingVertical: 18, paddingHorizontal: 20, paddingBottom: 20, gap: 10 }]}
    >
      <View style={{ height: 28, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 15, color: C.ink2 }}>{header}</Text>
        <Icon name="chevronRight" size={18} color={C.ink1} />
      </View>
      {goal.reached ? (
        <Text style={{ fontSize: 32, fontWeight: '300', letterSpacing: -1.2, lineHeight: 38 }}>
          {`You reached ${targetText}`}
        </Text>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text style={{ fontSize: 52, fontWeight: '300', letterSpacing: -2, lineHeight: 56 }}>
            {kgText(goal.currentWeightKg, weightUnit)}
          </Text>
          <Text style={{ fontSize: 15, color: C.ink2 }}>{`${weightUnit} now`}</Text>
        </View>
      )}
      <TickBar
        n={44}
        fraction={goal.fraction}
        color={C.ember}
        width={318}
        height={28}
        strokeWidth={4}
        y1={4}
        y2={24}
        accessibilityLabel={a11y}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 14 }}>
          {goal.reached ? `You reached ${targetText}` : `${progressValue} ${weightUnit} ${progressWord}`}
        </Text>
        <Text style={{ fontSize: 14, color: C.ink2 }}>
          {goal.reached ? 'Goal reached' : `${toGoValue} ${weightUnit} to go`}
        </Text>
      </View>
      <View style={{ marginTop: 2, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line, gap: 2 }}>
        <Text style={{ fontSize: 15, lineHeight: 21 }}>{goal.rateText}</Text>
        {goal.reached ? (
          <Text style={{ fontSize: 15, color: C.ink2 }}>
            {transitionMessage(goal.kind === 'maintain_after_goal', !!snapshot.timeline?.next?.phase)}
          </Text>
        ) : goal.goalDate ? (
          <Text style={{ fontSize: 15, color: C.ink2, lineHeight: 21 }}>
            {`At this pace you reach ${targetText} around ${formatShortDate(goal.goalDate)}.`}
          </Text>
        ) : null}
      </View>
    </ScalePressable>
  );
}

const COACH_RANGES = [
  { key: '1M', days: 30, label: '1 month' },
  { key: '3M', days: 90, label: '3 months' },
  { key: '6M', days: 180, label: '6 months' },
  { key: 'All', days: 0, label: 'All time' },
] as const;
type CoachRangeKey = (typeof COACH_RANGES)[number]['key'];

function CoachWeightCard({ snapshot, weightUnit }: { snapshot: CoachSnapshot; weightUnit: 'kg' | 'lb' }) {
  const [rangeKey, setRangeKey] = useState<CoachRangeKey>('3M');
  const rangeDef = COACH_RANGES.find((r) => r.key === rangeKey) ?? COACH_RANGES[1];
  const today = snapshot.today;
  const allSeries = snapshot.trendSeries;
  const firstSeriesDate = allSeries[0]?.date ?? today;
  const rangeStart =
    rangeDef.days > 0 ? addDaysKey(today, -(rangeDef.days - 1)) : firstSeriesDate;
  const startDate = rangeStart < firstSeriesDate && rangeDef.days > 0 ? rangeStart : rangeStart;
  const points = allSeries.filter((p) => p.date >= startDate && p.date <= today);
  const endDate = today;
  const spanDays = Math.max(1, daysBetween(startDate, endDate));
  const values = points.flatMap((p) => [p.trend, ...(p.weightKg !== null ? [p.weightKg] : [])]);
  let min = values.length ? Math.min(...values) : 0;
  let max = values.length ? Math.max(...values) : 0;
  if (values.length) {
    const pad = Math.max(0.5, (max - min) * 0.12);
    min -= pad;
    max += pad;
  }
  const xFor = (date: string) => 4 + (daysBetween(startDate, date) / spanDays) * 286;
  const yFor = (v: number) => 6 + ((max - v) / Math.max(0.01, max - min)) * 138;
  const trendPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(p.date).toFixed(1)} ${yFor(p.trend).toFixed(1)}`)
    .join(' ');
  const weighIns = points.filter((p) => p.weightKg !== null);
  const gridVals = [max, (max + min) / 2, min];
  const gridLabels = gridVals.map((v) =>
    Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1),
  );
  const phaseItems = (snapshot.timeline?.phases ?? [])
    .filter((it) => it.startDate && (it.ended ? it.actualEndDate : it === snapshot.timeline?.current))
    .map((it) => {
      const s = it.startDate! < startDate ? startDate : it.startDate!;
      const rawEnd = it.ended ? it.actualEndDate! : today;
      const e = rawEnd > today ? today : rawEnd;
      if (e < s || e < startDate || s > today) return null;
      const x = xFor(s) + 1;
      const w = Math.max(4, xFor(e) - xFor(s) - 2);
      const fullName =
        it.phase.mode === 'diet_break'
          ? 'Break'
          : it.phase.mode === 'maintain'
            ? 'Maintain'
            : it.phase.mode === 'cut'
              ? 'Lose'
              : it.phase.mode === 'gain'
                ? 'Gain'
                : it.phase.mode === 'psmf'
                  ? 'PSMF'
                  : 'Manual';
      const name = w < 46 && fullName === 'Maintain' ? 'Maint' : fullName;
      return { key: `${it.index}-${it.startDate}`, x, w, name, cx: x + w / 2, fs: w < 46 ? 10 : 11 };
    })
    .filter((p): p is NonNullable<typeof p> => !!p);
  const firstTrend = points[0];
  const lastTrend = points[points.length - 1];
  const chartA11y =
    points.length > 0 && firstTrend && lastTrend
      ? `Weight trend from ${kgText(firstTrend.trend, weightUnit)} ${weightUnit} on ${formatShortDate(firstTrend.date)} to ${kgText(lastTrend.trend, weightUnit)} ${weightUnit} on ${formatShortDate(lastTrend.date)}`
      : 'No weight entries for this range';
  return (
    <View style={[styles.card, { paddingVertical: 18, paddingHorizontal: 20, paddingBottom: 20, gap: 12 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 20 }}>Weight</Text>
        <View style={{ minHeight: 48, paddingHorizontal: 3, borderRadius: 24, backgroundColor: C.bgSunken, flexDirection: 'row', gap: 2 }}>
          {COACH_RANGES.map((r) => {
            const active = rangeKey === r.key;
            return (
              <Pressable
                key={r.key}
                accessibilityRole="button"
                accessibilityLabel={r.label}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!active) {
                    haptics.segmentTick();
                    setRangeKey(r.key);
                  }
                }}
                style={{
                  minWidth: 48,
                  minHeight: 48,
                  borderRadius: 24,
                  backgroundColor: active ? C.bgCard : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 13 }}>{r.key}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {points.length === 0 ? (
        <View style={{ height: 190, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 14, color: C.ink2 }}>No weight entries for this range</Text>
        </View>
      ) : (
        <Svg
          width="100%"
          height={200}
          viewBox="0 0 318 190"
          preserveAspectRatio="xMidYMid meet"
          accessible
          accessibilityRole="image"
          accessibilityLabel={chartA11y}
        >
          {gridVals.map((v, i) => (
            <React.Fragment key={i}>
              <Path d={`M0 ${yFor(v).toFixed(1)}H290`} stroke={C.line} strokeWidth={1} />
              <SvgText x={318} y={(yFor(v) + 4).toFixed(1)} textAnchor="end" fontSize={11} fill={C.ink2}>
                {gridLabels[i]}
              </SvgText>
            </React.Fragment>
          ))}
          {weighIns.map((p) => {
            const water = snapshot.waterShiftDates.has(p.date);
            return (
              <Circle
                key={p.date}
                cx={xFor(p.date)}
                cy={yFor(p.weightKg!)}
                r={water ? 2.4 : 3}
                fill={water ? C.bgCard : C.dockIdle}
                stroke={water ? C.dockIdle : 'none'}
                strokeWidth={water ? 1.5 : 0}
              />
            );
          })}
          {points.length > 1 ? (
            <Path d={trendPath} fill="none" stroke={C.ink1} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
          {phaseItems.map((p) => {
            const labelFits = p.w >= p.name.length * p.fs * 0.6 + 8;
            return (
              <React.Fragment key={p.key}>
                <Rect x={p.x} y={166} width={p.w} height={24} rx={12} fill={C.bgSunken} />
                {labelFits ? (
                  <SvgText x={p.cx} y={182} textAnchor="middle" fontSize={p.fs} fill={C.ink1}>
                    {p.name}
                  </SvgText>
                ) : null}
              </React.Fragment>
            );
          })}
        </Svg>
      )}
      <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.dockIdle }} />
          <Text style={{ fontSize: 12, color: C.ink2 }}>Weigh-in</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: C.ink1 }} />
          <Text style={{ fontSize: 12, color: C.ink2 }}>Trend</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, borderWidth: 1.5, borderColor: C.dockIdle }} />
          <Text style={{ fontSize: 12, color: C.ink2 }}>Water weight, not counted</Text>
        </View>
      </View>
    </View>
  );
}

function CoachThisWeekCard({ week }: { week: AdherenceWeek }) {
  const rows = [
    { name: 'Calories on target', value: week.onTargetCount, hits: week.days.map((d) => d.onTarget), a11y: 'on calorie target' },
    { name: 'Protein reached', value: week.proteinCount, hits: week.days.map((d) => d.proteinHit), a11y: 'reached protein' },
  ];
  return (
    <View style={[styles.card, { paddingVertical: 18, paddingHorizontal: 20, gap: 14 }]}>
      <Text style={{ fontSize: 20 }}>This week</Text>
      {rows.map((w) => (
        <View key={w.name} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 15 }}>{w.name}</Text>
            <Text style={{ fontSize: 15 }}>
              {w.value}{' '}
              <Text style={{ color: C.ink2 }}>of 7 days</Text>
            </Text>
          </View>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={`${w.value} of 7 days ${w.a11y}`}
            style={{ flexDirection: 'row', gap: 6 }}
          >
            {week.days.map((d, i) => (
              <View key={d.date} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                <View
                  style={{
                    width: '100%',
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: w.hits[i] ? C.ember : C.line,
                  }}
                />
                <Text style={{ fontSize: 11, color: C.ink2 }}>{d.initial}</Text>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function CoachStepsCard({ chart, onPress }: { chart: StepChartData; onPress: () => void }) {
  const maxVal = Math.max(chart.goal * 1.6, ...chart.days.map((d) => d.count), 1);
  const sy = (v: number) => 110 - (v / maxVal) * 104;
  const planY = sy(chart.goal);
  const planLabelY = Math.max(11, planY - 5);
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={`Steps for the last 14 days; ${chart.reachedCount} days reached ${formatNumberGroup(chart.goal)}`}
      android_ripple={{ color: C.rippleDark }}
      scaleTo={0.985}
      onPress={onPress}
      style={[styles.card, { paddingVertical: 18, paddingHorizontal: 20, gap: 12 }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 20 }}>Steps</Text>
        <Text style={{ fontSize: 14, color: C.ink2 }}>last 14 days</Text>
      </View>
      <Svg width="100%" height={128} viewBox="0 0 318 120" preserveAspectRatio="xMidYMid meet">
        {chart.days.map((d, i) => {
          const y = sy(d.count);
          return (
            <Rect
              key={d.date}
              x={i * 22.4 + 3}
              y={y}
              width={16}
              height={Math.max(1, 110 - y)}
              rx={4}
              fill={d.reached ? C.ember : C.quiet}
            />
          );
        })}
        <Path d={`M0 ${planY.toFixed(1)}H318`} stroke={C.ink2} strokeWidth={1} strokeDasharray="3 4" />
        <SvgText x={0} y={planLabelY.toFixed(1)} fontSize={11} fill={C.ink2}>
          {`Goal ${formatNumberGroup(chart.goal)}`}
        </SvgText>
      </Svg>
      <Text style={{ fontSize: 13, color: C.ink2 }}>
        {chart.reachedCount > 0 ? 'Orange days reached the goal.' : 'No days reached the goal yet.'}
        {chart.lastWeekAverage !== null
          ? ` Last week averaged ${formatNumberGroup(Math.round(chart.lastWeekAverage))}.`
          : ''}
      </Text>
    </ScalePressable>
  );
}

function CoachBodyCard({
  rows,
  lengthUnit,
  onPress,
}: {
  rows: BodyRow[];
  lengthUnit: 'cm' | 'in';
  onPress: () => void;
}) {
  const visible = rows.filter((r) => r.values.length > 0);
  if (visible.length === 0) return null;
  const fmt = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
  return (
    <View style={{ ...tabStyles.card, paddingHorizontal: 20, paddingVertical: 6 }}>
      {visible.map((r, idx) => {
        const isWaist = r.key === 'waist';
        const vals = r.values.map((v) => (isWaist ? cmToDisplay(v.value, lengthUnit) : v.value));
        const first = vals[0];
        const latest = vals[vals.length - 1];
        const unit = isWaist ? ` ${lengthUnit}` : '%';
        const sub =
          vals.length > 1
            ? `${fmt(first)} → ${fmt(latest)}${unit}${isWaist ? ` since ${formatShortDate(r.values[0].date)}` : ' · optional'}`
            : `${fmt(latest)}${unit}${isWaist ? '' : ' · optional'}`;
        return (
          <Pressable
            key={r.key}
            accessibilityRole="button"
            accessibilityLabel={`${r.label} ${fmt(latest)}${unit}`}
            android_ripple={{ color: C.rippleDark }}
            onPress={() => {
              haptics.tap();
              onPress();
            }}
            style={{
              minHeight: 72,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              borderTopWidth: idx === 0 ? 0 : 1,
              borderTopColor: C.line,
            }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 16 }}>{r.label}</Text>
              <Text style={{ fontSize: 13, color: C.ink2 }} numberOfLines={1}>
                {sub}
              </Text>
            </View>
            <View style={{ width: 96 }}>
              <Sparkline values={vals} width={96} height={32} strokeWidth={2} color={C.ink1} />
            </View>
            <Text style={{ width: 62, textAlign: 'right', fontSize: 17 }}>{`${fmt(latest)}${unit}`}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const RANGE_LABELS: Record<WeightRange, string> = {
  '7': 'Last 7 days',
  '30': 'Last 30 days',
  '90': 'Last 90 days',
  all: 'All time',
};
const RANGE_ORDER: WeightRange[] = ['7', '30', '90', 'all'];

export default function ProgressScreen() {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  const insets = useSafeAreaInsets();
  const { weightUnit, lengthUnit } = useSettings();
  const [range, setRange] = useState<WeightRange>('30');
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);
  const [showAllGaps, setShowAllGaps] = useState(false);
  const [side, setSide] = useState<ProgressSide>(initialProgressSide);
  const [strengthHasWorkouts, setStrengthHasWorkouts] = useState<boolean | null>(() =>
    side === 'strength' ? peekStrengthWorkouts() : null,
  );

  useFocusEffect(
    useCallback(() => {
      if (side !== 'body') return;
      let revision = 0;
      const refresh = () => {
        const request = ++revision;
        loadTabCoachSnapshot(todayKey()).then(next => {
          if (request === revision) setSnapshot(next);
        }).catch(() => {});
      };
      refresh();
      const unsubscribe = onDataChanged(refresh);
      const foreground = AppState.addEventListener('change', state => {
        if (state === 'active') refresh();
      });
      return () => {
        revision++;
        unsubscribe();
        foreground.remove();
      };
    }, [side]),
  );

  const logs = snapshot?.logs ?? [];
  const weights = snapshot?.weights ?? [];
  const targets = snapshot?.todayTargets.targets;
  const today = todayKey();
  const series = useMemo(() => weightSeries(weights, range, today), [weights, range, today]);
  const avgs = useMemo(() => macroAverages(logs, today, 7), [logs, today]);
  const weeks = useMemo(() => weeklyCalories(logs, today, 6), [logs, today]);
  const microAvg = useMemo(() => microAverages(logs, today, 7), [logs, today]);
  const gaps = useMemo(
    () => microGaps(microAvg.averages, targets?.micros).filter((g) => g.average > 0),
    [microAvg, targets],
  );
  const hasMicroTargets = !!targets && Object.keys(targets.micros ?? {}).length > 0;
  const streak = useMemo(() => streakStats(logs, today), [logs, today]);
  const deltas = useMemo(() => weeklyDeltas(logs, today), [logs, today]);
  const trendDays = range === 'all' ? 365 : Number(range);
  const kcalPoints = useMemo(() => dailyKcalTrend(logs, today, trendDays), [logs, today, trendDays]);
  const targetKcal = targets?.kcal ?? 0;
  const kcalStats = useMemo(() => daysOnTarget(kcalPoints, targetKcal, 0.1), [kcalPoints, targetKcal]);
  const loggedPoints = kcalPoints.filter((p) => p.logged);

  const cycleRange = () => {
    const next = RANGE_ORDER[(RANGE_ORDER.indexOf(range) + 1) % RANGE_ORDER.length];
    haptics.segmentTick();
    setRange(next);
  };

  // Chart geometry
  const chartW = 318;
  const chartH = 130;
  let dots: { x: number; y: number }[] = [];
  let trendPath = '';
  if (series.points.length > 0) {
    const vals = series.points.flatMap((p) => [p.kg, p.trend]);
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    if (max - min < 0.5) {
      const mid = (max + min) / 2;
      min = mid - 0.5;
      max = mid + 0.5;
    } else {
      const pad = (max - min) * 0.12;
      min -= pad;
      max += pad;
    }
    const xFor = (i: number) => (series.points.length === 1 ? chartW / 2 : 6 + (i * (chartW - 12)) / (series.points.length - 1));
    const yFor = (v: number) => 10 + ((max - v) / (max - min)) * (chartH - 22);
    dots = series.points.map((p, i) => ({ x: xFor(i), y: yFor(p.kg) }));
    trendPath = series.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)} ${yFor(p.trend).toFixed(1)}`).join(' ');
  }

  const latest = series.latest;
  const rawValues = series.points.map((p) => p.kg);
  const rangeMin = rawValues.length ? Math.min(...rawValues) : null;
  const rangeMax = rawValues.length ? Math.max(...rawValues) : null;
  const firstDate = series.points.length ? series.points[0].date : null;
  const lastDate = series.points.length ? series.points[series.points.length - 1].date : null;
  const changeDisplay = series.changeKg !== null ? kgToDisplay(series.changeKg, weightUnit) : null;
  const perWeekDisplay = series.perWeekKg !== null ? kgToDisplay(series.perWeekKg, weightUnit) : null;
  const trendStart = series.points.length > 0 ? series.points[0].trend : null;
  const trendEnd = series.points.length > 0 ? series.points[series.points.length - 1].trend : null;
  const weightChartA11y =
    series.points.length > 0 && trendStart !== null && trendEnd !== null
      ? `Weight over ${RANGE_LABELS[range]}: 7-day trend from ${formatWeight(kgToDisplay(trendStart, weightUnit))} to ${formatWeight(kgToDisplay(trendEnd, weightUnit))} ${weightUnit}`
      : 'No weight entries';

  const weekMax = Math.max(...weeks.map((w) => w.average), targets?.kcal ?? 0, 1) * 1.1;
  const targetPct = targets && targets.kcal > 0 ? (targets.kcal / weekMax) * 100 : null;

  const macroRows = [
    {
      name: 'Calories',
      v: formatKcal(avgs.kcal),
      t: targets ? `${formatKcal(targets.kcal)} kcal` : null,
      fraction: targets && targets.kcal > 0 ? avgs.kcal / targets.kcal : 0,
      delta: deltas.kcal,
    },
    {
      name: 'Protein',
      v: `${Math.round(avgs.protein)} g`,
      t: targets ? `${Math.round(targets.protein)} g` : null,
      fraction: targets && targets.protein > 0 ? avgs.protein / targets.protein : 0,
      delta: deltas.protein,
    },
    {
      name: 'Carbs',
      v: `${Math.round(avgs.carbs)} g`,
      t: targets ? `${Math.round(targets.carbs)} g` : null,
      fraction: targets && targets.carbs > 0 ? avgs.carbs / targets.carbs : 0,
      delta: deltas.carbs,
    },
    {
      name: 'Fat',
      v: `${Math.round(avgs.fat)} g`,
      t: targets ? `${Math.round(targets.fat)} g` : null,
      fraction: targets && targets.fat > 0 ? avgs.fat / targets.fat : 0,
      delta: deltas.fat,
    },
    {
      name: 'Sugar',
      v: `${Math.round(avgs.sugar)} g`,
      t: null,
      fraction: 0,
      delta: deltas.sugar,
    },
  ];

  // Calories trend chart geometry
  const trendW = 318;
  const trendH = 132;
  const barTop = 8;
  const barBottom = 112;
  const trendMax =
    Math.max(
      targetKcal,
      ...kcalPoints.map((p) => Math.max(p.kcal, p.avg7 ?? 0)),
      1,
    ) * 1.1;
  const barGap = trendDays > 60 ? 0.5 : trendDays > 40 ? 1 : 2;
  const barW = Math.max(1, (trendW - (trendDays - 1) * barGap) / trendDays);
  const yForKcal = (v: number) => barBottom - (v / trendMax) * (barBottom - barTop);
  const xCenter = (i: number) => i * (barW + barGap) + barW / 2;
  let avgPath = '';
  let inSegment = false;
  kcalPoints.forEach((p, i) => {
    if (p.avg7 === null) {
      inSegment = false;
      return;
    }
    const cmd = inSegment ? 'L' : 'M';
    avgPath += `${cmd}${xCenter(i).toFixed(1)} ${yForKcal(p.avg7).toFixed(1)} `;
    inSegment = true;
  });
  const targetY = targetKcal > 0 ? yForKcal(targetKcal) : null;

  return (
    <View style={tabStyles.root}>
      <ScrollView
        ref={scrollRef}
        style={{ marginTop: insets.top }}
        contentContainerStyle={[
          tabStyles.scroll,
          { paddingTop: 16, paddingBottom: 96 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Text style={tabStyles.title}>Progress</Text>
          {side === 'body' ? (
            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel="Log weight"
              scaleTo={0.94}
              onPress={() => {
                haptics.tap();
                router.push('/weight');
              }}
              style={styles.logWeightBtn}
            >
              <Text style={{ fontSize: 14, fontWeight: '500', color: C.inkInverse }}>
                Log weight
              </Text>
            </ScalePressable>
          ) : strengthHasWorkouts === true ? (
            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel="Import CSV"
              scaleTo={0.94}
              onPress={() => {
                haptics.tap();
                router.push('/import-workouts');
              }}
              style={styles.logWeightBtn}
            >
              <Text style={{ fontSize: 14, fontWeight: '500', color: C.inkInverse }}>
                Import CSV
              </Text>
            </ScalePressable>
          ) : null}
        </View>

        <Segmented
          options={PROGRESS_SIDE_OPTIONS}
          value={side}
          height={48}
          fontSize={15}
          accessibilityLabel="Progress section"
          onChange={(next) => {
            if (next === 'strength') {
              beginPerf('strength_open');
              setStrengthHasWorkouts(peekStrengthWorkouts());
            }
            setSide(next);
            const sideToSave = next;
            setTimeout(() => {
              setSetting(PROGRESS_SIDE_KEY, sideToSave).catch(() => {});
            }, 0);
          }}
        />

        {side === 'body' ? (
          !snapshot ? null : (
          <>
            <GoalCard
              snapshot={snapshot}
              goal={snapshot.goal}
              weightUnit={weightUnit}
              onPress={() => {
                haptics.tap();
                if (snapshot.activePlan) router.push('/plan');
                else router.push('/goal');
              }}
            />

            <CoachWeightCard snapshot={snapshot} weightUnit={weightUnit} />

            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel={`Daily burn ${formatNumberGroup(snapshot.burnDisplay)} kcal`}
              android_ripple={{ color: C.rippleDark }}
              scaleTo={0.985}
              onPress={() => {
                haptics.tap();
                router.push('/burn');
              }}
              style={{
                minHeight: 72,
                backgroundColor: C.bgCard,
                borderRadius: 26,
                paddingVertical: 12,
                paddingLeft: 20,
                paddingRight: 16,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 17 }}>Daily burn</Text>
                <Text style={{ fontSize: 13, color: C.ink2 }}>What you burn on an average day</Text>
              </View>
              <Text style={{ fontSize: 17 }}>
                {formatNumberGroup(snapshot.burnDisplay)}{' '}
                <Text style={{ fontSize: 13, color: C.ink2 }}>kcal</Text>
              </Text>
              <Icon name="chevronRight" size={18} color={C.ink1} strokeWidth={1.8} />
            </ScalePressable>

            <CoachThisWeekCard week={snapshot.thisWeek} />

            {snapshot.hasStepData ? (
              <CoachStepsCard
                chart={snapshot.stepsChart}
                onPress={() => {
                  haptics.tap();
                  router.push('/steps');
                }}
              />
            ) : null}

            <CoachBodyCard
              rows={snapshot.bodyRows}
              lengthUnit={lengthUnit}
              onPress={() => router.push('/body')}
            />

            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <IconCircle name="flame" size={44} iconSize={20} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 22 }}>Calories trend</Text>
                  <Text style={{ fontSize: 12, color: C.ink2, marginTop: 1 }}>
                    {targetKcal > 0
                      ? `Bars: daily · Line: 7-day avg · Target ${formatKcal(targetKcal)}`
                      : 'Bars: daily · Line: 7-day avg'}
                  </Text>
                </View>
                <Text style={{ fontSize: 12, color: C.ink2 }}>{range === 'all' ? 'last year' : `last ${trendDays}d`}</Text>
              </View>
              {loggedPoints.length === 0 ? (
                <Text style={{ fontSize: 14, color: C.ink2 }}>Log foods to see your calorie trend.</Text>
              ) : (
                <>
                  <Svg
                    width="100%"
                    height={trendH}
                    viewBox={`0 0 ${trendW} ${trendH}`}
                    preserveAspectRatio="xMidYMid meet"
                    accessible
                    accessibilityRole="image"
                    accessibilityLabel={`Calories trend over last ${trendDays} days, average ${formatKcal(avgs.kcal)} kcal${targetKcal > 0 ? `, target ${formatKcal(targetKcal)} kcal` : ''}`}
                  >
                    {kcalPoints.map((p, i) => {
                      if (!p.logged) return null;
                      const y = yForKcal(p.kcal);
                      return (
                        <Rect
                          key={p.date}
                          x={i * (barW + barGap)}
                          y={y}
                          width={barW}
                          height={Math.max(1, barBottom - y)}
                          rx={Math.min(2, barW / 2)}
                          fill={C.ink1}
                          opacity={0.2}
                        />
                      );
                    })}
                    {targetY !== null ? (
                      <Line
                        x1={0}
                        x2={trendW}
                        y1={targetY}
                        y2={targetY}
                        stroke={C.ink2}
                        strokeWidth={1.2}
                        strokeDasharray="4 4"
                      />
                    ) : null}
                    {avgPath ? (
                      <Path d={avgPath} fill="none" stroke={C.ink1} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                    ) : null}
                  </Svg>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -4 }}>
                    <Text style={{ fontSize: 11, color: C.ink2 }}>
                      {loggedPoints.length > 0 ? formatShortDate(loggedPoints[0].date) : ''}
                    </Text>
                    <Text style={{ fontSize: 11, color: C.ink2 }}>
                      {loggedPoints.length > 0 ? formatShortDate(loggedPoints[loggedPoints.length - 1].date) : ''}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>
                      Avg <Text style={{ color: C.ink1, fontWeight: '500' }}>{`${formatKcal(avgs.kcal)} kcal`}</Text>
                    </Text>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>
                      {kcalStats.logged > 0
                        ? `${kcalStats.onTarget} of ${kcalStats.logged} logged days within 10% of target`
                        : 'No logged days yet'}
                    </Text>
                  </View>
                </>
              )}
            </View>

            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <IconCircle name="bars" size={44} iconSize={20} />
                <Text style={{ flex: 1, fontSize: 22 }}>Daily average</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>7d avg · vs prior week</Text>
              </View>
              {macroRows.map((r) => {
                const showDelta = r.delta.previous > 0 && Math.abs(r.delta.delta) >= 0.5;
                return (
                  <View key={r.name} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={{ fontSize: 15 }}>{r.name}</Text>
                        {showDelta ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                            <Icon
                              name={r.delta.delta > 0 ? 'arrowUp' : 'arrowDown'}
                              size={11}
                              color={C.ink2}
                              strokeWidth={2}
                            />
                            <Text style={{ fontSize: 11, color: C.ink2 }}>
                              {`${formatSigned(r.delta.delta, 0)} vs prior`}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={{ fontSize: 15 }}>
                        {r.v}
                        {r.t ? <Text style={{ color: C.ink2, fontSize: 14 }}>{` / ${r.t}`}</Text> : null}
                      </Text>
                    </View>
                    {r.t ? (
                      <TickBar
                        n={40}
                        fraction={r.fraction}
                        color={C.ember}
                        width={318}
                        height={12}
                        strokeWidth={4}
                        y1={2}
                        y2={10}
                        accessibilityLabel={`${r.name} average ${r.v}${r.t ? ` of ${r.t}` : ''}`}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>

            <View style={[styles.card, { gap: 10 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 22 }}>Calories by week</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>
                  {`- - target ${targets && targets.kcal > 0 ? formatKcal(targets.kcal) : '—'}`}
                </Text>
              </View>
              <View style={{ position: 'relative' }}>
                <View style={{ height: 100, flexDirection: 'row', gap: 12, alignItems: 'flex-end' }}>
                  {weeks.map((w, wi) => {
                    const pct = Math.max(0, Math.min(100, (w.average / weekMax) * 100));
                    return (
                      <View
                        key={w.weekStart}
                        style={{ flex: 1, height: 100, borderRadius: 14, backgroundColor: C.bgSunken, justifyContent: 'flex-end', overflow: 'hidden' }}
                        accessible
                        accessibilityLabel={`Week ${formatWeekLabel(w.weekStart)}: ${formatKcal(w.average)} kcal average`}
                      >
                        <GrowBar
                          delay={wi * 55}
                          style={{ width: '100%', height: `${pct}%`, backgroundColor: C.ink1, borderRadius: 14 }}
                        />
                      </View>
                    );
                  })}
                </View>
                {targetPct !== null ? (
                  <View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: -4,
                      right: -4,
                      bottom: `${Math.min(100, Math.max(0, targetPct))}%`,
                      borderTopWidth: 1.5,
                      borderStyle: 'dashed',
                      borderColor: C.ink2,
                    }}
                  />
                ) : null}
              </View>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                {weeks.map((w) => (
                  <Text key={w.weekStart} style={{ flex: 1, fontSize: 11, color: C.ink2, textAlign: 'center' }}>
                    {w.label}
                  </Text>
                ))}
              </View>
            </View>

            <View style={[styles.card, { gap: 14 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 22 }}>Micronutrient gaps</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>7-day avg</Text>
              </View>
              {gaps.length === 0 ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 14, color: C.ink2 }}>
                    {hasMicroTargets
                      ? 'Log foods to see your 7-day micronutrient averages.'
                      : 'Set micronutrient targets to see your gaps.'}
                  </Text>
                  {!hasMicroTargets ? (
                    <ScalePressable
                      accessibilityRole="link"
                      accessibilityLabel="Set targets"
                      scaleTo={0.95}
                      onPress={() => {
                        haptics.tap();
                        router.push('/targets');
                      }}
                    >
                      <Text style={{ fontSize: 14, textDecorationLine: 'underline' }}>Set targets</Text>
                    </ScalePressable>
                  ) : null}
                </View>
              ) : (
                <>
                  {(showAllGaps ? gaps : gaps.slice(0, 5)).map((g) => (
                    <View key={g.key} style={{ gap: 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ flex: 1, fontSize: 15 }} numberOfLines={1}>
                          {nutrientName(g.key)}
                        </Text>
                        <Text style={{ color: C.ink2, fontSize: 14 }}>{`${Math.round(g.fraction * 100)}% of target`}</Text>
                      </View>
                      <TickBar
                        n={40}
                        fraction={g.fraction}
                        color={C.ember}
                        width={318}
                        height={12}
                        strokeWidth={4}
                        y1={2}
                        y2={10}
                        accessibilityLabel={`${nutrientName(g.key)} ${Math.round(g.fraction * 100)}% of target, average ${g.average.toFixed(1)} ${nutrientUnit(g.key)}`}
                      />
                    </View>
                  ))}
                  {gaps.length > 5 ? (
                    <ScalePressable
                      accessibilityRole="button"
                      accessibilityLabel={showAllGaps ? 'Show fewer micronutrient gaps' : 'Show all micronutrient gaps'}
                      scaleTo={0.95}
                      onPress={() => {
                        haptics.tap();
                        setShowAllGaps((v) => !v);
                      }}
                      style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
                    >
                      <Text style={{ fontSize: 14, textDecorationLine: 'underline' }}>
                        {showAllGaps ? 'Show fewer' : `Show all ${gaps.length}`}
                      </Text>
                    </ScalePressable>
                  ) : null}
                </>
              )}
            </View>

            <View style={[styles.card, { gap: 10 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 16 }}>Days logged</Text>
                <Text style={{ fontSize: 16 }}>
                  {streak.last7}
                  <Text style={{ color: C.ink2 }}> / 7</Text>
                  {' · '}
                  {streak.last30}
                  <Text style={{ color: C.ink2 }}> / 30</Text>
                </Text>
              </View>
              <View
                accessible
                accessibilityRole="image"
                accessibilityLabel={`${streak.last30} of last 30 days logged, ${streak.last7} of last 7 days logged`}
                style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, width: 314 }}
              >
                {streak.daysLoggedLast30.map((logged, i) => {
                  const isToday = i === streak.daysLoggedLast30.length - 1;
                  return (
                    <PopIn
                      key={i}
                      delay={Math.min(i * 12, 280)}
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 13,
                        backgroundColor: logged ? C.ember : C.bgSunken,
                        borderWidth: isToday ? 2 : 0,
                        borderColor: logged ? C.ink2 : C.ink1,
                      }}
                    />
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, color: C.ink2 }}>Oldest</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>Today</Text>
              </View>
              <Text style={{ fontSize: 12, color: C.ink2 }}>
                A day counts when at least one food is logged.
              </Text>
            </View>

            <View style={[styles.card, { gap: 8 }]}>
              <Text style={{ fontSize: 20 }}>Check-in history</Text>
              {snapshot &&
              snapshot.checkins.filter((c) => c.decision === 'use' || c.decision === 'keep' || c.decision === 'change')
                .length > 0 ? (
                [...snapshot.checkins]
                  .filter((c) => c.decision === 'use' || c.decision === 'keep' || c.decision === 'change')
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .map((c, idx) => {
                    const decisionWord =
                      c.decision === 'use' ? 'Used new targets' : c.decision === 'keep' ? 'Kept targets' : 'Changed plan';
                    const burnValue = c.proposed?.burnNew ?? c.eUsed;
                    const kcalValue = c.applied?.targets?.kcal ?? c.proposed?.newTargets?.kcal;
                    const split = c.proposed?.split ?? null;
                    return (
                      <View
                        key={c.date}
                        style={{
                          minHeight: 48,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          borderTopWidth: idx === 0 ? 0 : 1,
                          borderTopColor: C.line,
                        }}
                      >
                        <View style={{ flex: 1, gap: 1 }}>
                          <Text style={{ fontSize: 15 }}>{formatShortDate(c.date)}</Text>
                          <Text style={{ fontSize: 12, color: C.ink2 }}>
                            {decisionWord}
                            {burnValue != null ? ` · daily burn ${formatNumberGroup(Math.round(burnValue))} kcal` : ''}
                            {kcalValue != null ? ` · ${formatNumberGroup(Math.round(kcalValue))} kcal a day` : ''}
                            {split
                              ? ` · training ${formatNumberGroup(split.trainNew.kcal)} kcal, rest ${formatNumberGroup(split.restNew.kcal)} kcal`
                              : ''}
                          </Text>
                        </View>
                      </View>
                    );
                  })
              ) : (
                <Text style={{ fontSize: 14, color: C.ink2 }}>
                  No check-ins yet. Your weekly check-in appears on Today.
                </Text>
              )}
            </View>
          </>
          )
        ) : (
          <StrengthPanel onLoaded={setStrengthHasWorkouts} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { ...tabStyles.headerRow, gap: 8 },
  logWeightBtn: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: C.ink1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    ...tabStyles.card,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 12,
  },
});
