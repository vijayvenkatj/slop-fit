import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { Dock } from '@/components/Dock';
import { TickBar } from '@/components/TickBar';
import { GrowBar, PopIn, Reveal, ScalePressable } from '@/components/motion';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useSettings } from '@/state/Settings';
import { onDataChanged } from '@/state/dataEvents';
import { useTabBack } from '@/hooks/useTabBack';
import * as haptics from '@/lib/haptics';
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
import { formatSigned, kgToDisplay, weightSeries, type WeightRange } from '@/lib/weight';
import { todayKey, formatWeekLabel, formatShortDate } from '@/lib/dates';
import type { LogEntry, Targets } from '@/lib/logs';
import { getTargets, listLogs, listWeights } from '@/db/repo';

const RANGE_LABELS: Record<WeightRange, string> = {
  '7': 'Last 7 days',
  '30': 'Last 30 days',
  '90': 'Last 90 days',
  all: 'All time',
};
const RANGE_ORDER: WeightRange[] = ['7', '30', '90', 'all'];

export default function ProgressScreen() {
  useTabBack();
  const insets = useSafeAreaInsets();
  const { weightUnit } = useSettings();
  const [range, setRange] = useState<WeightRange>('30');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [weights, setWeights] = useState<{ date: string; kg: number }[]>([]);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [showAllGaps, setShowAllGaps] = useState(false);

  const loadAll = useCallback(async (active: () => boolean = () => true) => {
    const [l, w, t] = await Promise.all([listLogs(), listWeights(), getTargets()]);
    if (!active()) return;
    setLogs(l);
    setWeights(w);
    setTargets(t);
    setLoaded(true);
  }, []);

  useEffect(() => onDataChanged(() => loadAll().catch(() => {})), [loadAll]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadAll(() => active).catch(() => {});
      return () => {
        active = false;
      };
    }, [loadAll]),
  );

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
    <View style={styles.root}>
      <ScrollView
        style={{ marginTop: insets.top }}
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: 16, paddingBottom: 96 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Text style={styles.title}>Progress</Text>
          <ScalePressable
            accessibilityRole="button"
            accessibilityLabel={`Range ${RANGE_LABELS[range]}, tap to change`}
            scaleTo={0.94}
            onPress={cycleRange}
            style={styles.rangeBtn}
          >
            <Text style={{ fontSize: 14, color: C.inkInverse }}>{RANGE_LABELS[range]}</Text>
            <Icon name="chevronDown" size={14} color={C.inkInverse} strokeWidth={2} />
          </ScalePressable>
        </View>

        {!loaded ? null : (
          <>
            <Reveal delay={0}>
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <IconCircle name="scale" size={44} iconSize={20} />
                <Text style={{ flex: 1, fontSize: 22 }}>Weight</Text>
                <ScalePressable
                  accessibilityRole="button"
                  accessibilityLabel="Log weight"
                  scaleTo={0.94}
                  onPress={() => {
                    haptics.tap();
                    router.push('/weight');
                  }}
                  style={styles.smallPill}
                >
                  <Text style={{ fontSize: 14 }}>+ Log</Text>
                </ScalePressable>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                <Text style={{ fontSize: 12, color: C.ink2 }}>Dots: daily · Line: 7-day trend</Text>
                {rangeMin !== null && rangeMax !== null ? (
                  <Text style={{ fontSize: 12, color: C.ink2 }}>
                    {`${formatWeight(kgToDisplay(rangeMin, weightUnit))}–${formatWeight(kgToDisplay(rangeMax, weightUnit))} ${weightUnit}`}
                  </Text>
                ) : null}
              </View>
              {series.points.length === 0 ? (
                <View style={{ height: chartH, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 14, color: C.ink2 }}>No weight entries for this range</Text>
                </View>
              ) : (
                <>
                  <Svg
                    width="100%"
                    height={chartH}
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    preserveAspectRatio="xMidYMid meet"
                    accessible
                    accessibilityRole="image"
                    accessibilityLabel={weightChartA11y}
                  >
                    {dots.map((d, i) => (
                      <Circle key={i} cx={d.x} cy={d.y} r={3} fill={C.dotIdle} />
                    ))}
                    {series.points.length > 1 ? (
                      <Path d={trendPath} fill="none" stroke={C.ink1} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                    ) : null}
                  </Svg>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -4 }}>
                    <Text style={{ fontSize: 11, color: C.ink2 }}>{firstDate ? formatShortDate(firstDate) : ''}</Text>
                    <Text style={{ fontSize: 11, color: C.ink2 }}>{lastDate ? formatShortDate(lastDate) : ''}</Text>
                  </View>
                </>
              )}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 4 }}>
                <Text style={{ fontSize: 56, fontWeight: '300', letterSpacing: -2, lineHeight: 58 }}>
                  {latest ? formatWeight(kgToDisplay(latest.kg, weightUnit)) : '—'}
                  <Text style={{ fontSize: 20, color: C.ink2, letterSpacing: 0 }}>{` ${weightUnit}`}</Text>
                </Text>
                <View style={{ alignItems: 'flex-end' }}>
                  {changeDisplay !== null ? (
                    <Text style={{ fontSize: 14, color: C.ink2 }}>
                      {`${formatSigned(changeDisplay)} ${weightUnit} in ${range === 'all' ? `${series.days} days` : `${range} days`}`}
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 14, color: C.ink2 }}>Not enough entries yet</Text>
                  )}
                  {perWeekDisplay !== null ? (
                    <Text style={{ fontSize: 16 }}>{`${formatSigned(perWeekDisplay)} ${weightUnit} / week`}</Text>
                  ) : null}
                </View>
              </View>
            </View>
            </Reveal>

            <Reveal delay={50}>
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
            </Reveal>

            <Reveal delay={100}>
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
                        color={C.ink1}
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
            </Reveal>

            <Reveal delay={150}>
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
            </Reveal>

            <Reveal delay={200}>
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
                        color={C.ink1}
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
            </Reveal>

            <Reveal delay={250}>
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
                        backgroundColor: logged ? C.ink1 : C.bgSunken,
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
            </Reveal>
          </>
        )}
      </ScrollView>
      <Dock active="progress" />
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
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 26,
    letterSpacing: -0.5,
  },
  rangeBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: C.ink1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 12,
  },
  smallPill: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
