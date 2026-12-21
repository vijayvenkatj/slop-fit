import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { BackButton } from '@/components/Buttons';
import { CoachCard, HowSurePill } from '@/components/coach';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { todayKey } from '@/lib/dates';
import { loadCoachSnapshot, type CoachSnapshot } from '@/db/coach';
import { confidenceWord, formatNumberGroup } from '@/lib/coach/words';

function confidenceExplanation(snapshot: CoachSnapshot): string {
  const { confidence, countedDays, weighIns } = snapshot.burn;
  if (confidence === 'high') return 'Sure. You have enough fully logged days and weigh-ins.';
  if (confidence === 'medium') {
    return `Fairly sure. ${countedDays} fully logged days and ${weighIns} weigh-ins so far.`;
  }
  return `Rough guess. Learning: ${countedDays} of 21 days.`;
}

function BurnMathRow({
  op,
  label,
  sub,
  value,
  strong,
  topLine,
}: {
  op: string;
  label: string;
  sub: string;
  value: string;
  strong?: boolean;
  topLine?: boolean;
}) {
  return (
    <View style={[styles.mathRow, { borderTopWidth: topLine ? 1 : 0, borderTopColor: strong ? C.ink1 : C.line }]}>
      <Text style={{ width: 28, textAlign: 'center', fontSize: 20, fontWeight: '300', color: C.ink2 }}>{op}</Text>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 15, fontWeight: strong ? '500' : '400' }}>{label}</Text>
        <Text style={{ fontSize: 12, color: C.ink2 }}>{sub}</Text>
      </View>
      <Text style={{ fontSize: 17, fontWeight: strong ? '500' : '400' }}>{value}</Text>
    </View>
  );
}

export default function BurnScreen() {
  const insets = useSafeAreaInsets();
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);

  const load = useCallback(async () => {
    setSnapshot(await loadCoachSnapshot(todayKey()));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const chart = useMemo(() => {
    if (!snapshot) return null;
    const bars = snapshot.burnWeekly;
    const vals = bars.map((b) => b.value).filter((v): v is number => v !== null);
    if (vals.length === 0) return null;
    const lo = Math.min(2000, Math.min(...vals) - 200);
    const hi = Math.max(2800, Math.max(...vals) + 150);
    const chartBars = bars.map((b, i) => {
      if (b.value === null) return null;
      const h = Math.max(4, ((b.value - lo) / (hi - lo)) * 100);
      const x = i * 38.6 + 3;
      return { ...b, x, cx: x + 13, y: 126 - h, h, ty: 120 - h };
    });
    const first = bars.find((b) => b.value !== null);
    const last = [...bars].reverse().find((b) => b.value !== null);
    return { bars: chartBars, first, last };
  }, [snapshot]);

  if (!snapshot) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  const burn = snapshot.burn;
  const hasWeight = burn.weightKg > 0;
  const split = snapshot.burnValues;
  const totalDisplay = Math.max(1, snapshot.burnDisplay);
  const bodyW = snapshot.hasStepData ? Math.max(0, (310 - 2) * (split.body / totalDisplay)) : 310;
  const stepsW = snapshot.hasStepData ? Math.max(0, 310 - 2 - bodyW) : 0;
  const averageIntake = burn.averageIntake;
  const trendDelta = burn.effectiveTrendChange;
  const trendCaloriesPerDay =
    trendDelta !== null && burn.windowDays > 0 ? (-trendDelta * snapshot.profile.kcalPerKg) / burn.windowDays : null;
  const trendAbs = trendDelta !== null ? Math.abs(trendDelta) : null;
  const trendLabel =
    trendDelta === null
      ? 'Your weight trend'
      : trendDelta < -0.005
        ? 'Your weight trend fell'
        : trendDelta > 0.005
          ? 'Your weight trend rose'
          : 'Your weight trend held steady';
  const trendSub =
    trendAbs !== null
      ? trendDelta !== null && trendDelta < -0.005
        ? `${trendAbs.toFixed(2)} kg in ${burn.windowDays} days, so you burned extra`
        : trendDelta !== null && trendDelta > 0.005
          ? `${trendAbs.toFixed(2)} kg in ${burn.windowDays} days, so it lowered the total`
          : `in ${burn.windowDays} days`
      : `not enough weigh-ins in this window`;
  const waterCount = snapshot.waterShiftDates.size;
  const avgSteps = snapshot.averageSteps;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Daily burn</Text>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: insets.bottom + 28 }} showsVerticalScrollIndicator={false}>
        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontSize: 52, fontWeight: '300', letterSpacing: -2, lineHeight: 56 }}>
              {hasWeight ? formatNumberGroup(snapshot.burnDisplay) : '—'}
            </Text>
            <Text style={{ fontSize: 15, color: C.ink2 }}>kcal a day</Text>
            <View style={{ marginLeft: 'auto' }}>
              <HowSurePill level={burn.confidence} />
            </View>
          </View>
          <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink2 }}>
            {hasWeight
              ? 'What you burn on an average day, steps included. Your calorie target is built from this.'
              : 'Log your first weigh-in to calculate your daily burn.'}
          </Text>
          {!hasWeight ? null : snapshot.hasStepData ? (
            <>
              <View style={{ marginTop: 10 }}>
                <Svg
                  width="100%"
                  height={20}
                  viewBox="0 0 310 14"
                  preserveAspectRatio="none"
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={`${formatNumberGroup(Math.round(split.body))} from your body, ${formatNumberGroup(Math.round(split.steps))} from steps`}
                >
                  <Rect x={0} y={0} width={bodyW} height={14} rx={4} fill={C.ink1} />
                  <Rect x={bodyW + 2} y={0} width={stepsW} height={14} rx={4} fill={C.dockIdle} />
                </Svg>
              </View>
              <View>
                <View style={styles.splitRow}>
                  <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: C.ink1 }} />
                  <Text style={{ flex: 1, fontSize: 15 }}>Your body and daily life</Text>
                  <Text style={{ fontSize: 15 }}>{formatNumberGroup(Math.round(split.body))}</Text>
                </View>
                <View style={[styles.splitRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
                  <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: C.dockIdle }} />
                  <Text style={{ flex: 1, fontSize: 15 }}>
                    Steps
                    {avgSteps !== null ? (
                      <Text style={{ color: C.ink2 }}>{` · ${formatNumberGroup(Math.round(avgSteps))} a day`}</Text>
                    ) : null}
                  </Text>
                  <Text style={{ fontSize: 15 }}>{formatNumberGroup(Math.round(split.steps))}</Text>
                </View>
              </View>
            </>
          ) : (
            <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>
              Steps are off, so this uses your activity level from Coach settings.
            </Text>
          )}
        </CoachCard>

        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 8 }}>
          <Text style={{ fontSize: 20 }}>How sure is this?</Text>
          <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>{confidenceExplanation(snapshot)}</Text>
          <View style={[styles.sureRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
            <View style={styles.checkCircle}>
              {burn.countedDays >= 21 ? <Icon name="check" size={16} color={C.ink1} strokeWidth={2.2} /> : null}
            </View>
            <Text style={{ flex: 1, fontSize: 15 }}>{`${burn.countedDays} days fully logged`}</Text>
            <Text style={{ fontSize: 13, color: C.ink2 }}>needs 21</Text>
          </View>
          <View style={[styles.sureRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
            <View style={styles.checkCircle}>
              {burn.weighIns >= 12 ? <Icon name="check" size={16} color={C.ink1} strokeWidth={2.2} /> : null}
            </View>
            <Text style={{ flex: 1, fontSize: 15 }}>{`${burn.weighIns} weigh-ins`}</Text>
            <Text style={{ fontSize: 13, color: C.ink2 }}>needs 12</Text>
          </View>
        </CoachCard>

        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 4 }}>
          <Text style={{ fontSize: 20, marginBottom: 6 }}>How it's worked out</Text>
          <BurnMathRow
            op=""
            label="You ate"
            sub={
              averageIntake !== null
                ? `average of the ${burn.countedDays} logged days`
                : 'no fully logged days yet'
            }
            value={averageIntake !== null ? formatNumberGroup(Math.round(averageIntake)) : '—'}
          />
          <BurnMathRow
            op={trendCaloriesPerDay !== null && trendCaloriesPerDay >= 0 ? '+' : '−'}
            label={trendLabel}
            sub={trendSub}
            value={trendCaloriesPerDay !== null ? formatNumberGroup(Math.abs(Math.round(trendCaloriesPerDay))) : '—'}
            topLine
          />
          <BurnMathRow
            op="="
            label="Daily burn"
            sub="kcal a day"
            value={hasWeight ? formatNumberGroup(snapshot.burnDisplay) : '—'}
            strong
            topLine
          />
          <Text style={{ marginTop: 8, fontSize: 13, color: C.ink2, lineHeight: 19 }}>
            {`1 kg of body weight is about ${formatNumberGroup(snapshot.profile.kcalPerKg)} kcal.`}
            {waterCount > 0
              ? ' The 7 days after a big carb change are left out because the change there was water.'
              : ''}
            {hasWeight ? ` Before you have 3 weeks of logs, a formula guess is mixed in (yours: ${formatNumberGroup(Math.round(burn.formula))}).` : ''}
          </Text>
        </CoachCard>

        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 12 }}>
          <Text style={{ fontSize: 20 }}>Last 8 weeks</Text>
          {chart ? (
            <Svg
              width="100%"
              height={160}
              viewBox="0 0 310 150"
              preserveAspectRatio="xMidYMid meet"
              accessible
              accessibilityRole="image"
              accessibilityLabel={`Daily burn by week, from ${chart.first?.value ? formatNumberGroup(chart.first.value) : '—'} on ${chart.first?.label ?? ''} to ${chart.last?.value ? formatNumberGroup(chart.last.value) : '—'} this week`}
            >
              <Line x1={0} y1={126} x2={310} y2={126} stroke={C.line} strokeWidth={1} />
              {chart.bars.map((b, i) => {
                if (!b) return null;
                return (
                  <React.Fragment key={b.weekStart}>
                    <Rect x={b.x} y={b.y} width={26} height={b.h} rx={4} fill={b.current ? C.ink1 : C.quiet} />
                    {b.value !== null ? (
                      <SvgText x={b.cx} y={b.ty} textAnchor="middle" fontSize={10.5} fill={C.ink2}>
                        {formatNumberGroup(Math.round(b.value))}
                      </SvgText>
                    ) : null}
                    <SvgText x={b.cx} y={146} textAnchor="middle" fontSize={9.5} fill={C.ink2}>
                      {b.label}
                    </SvgText>
                  </React.Fragment>
                );
              })}
            </Svg>
          ) : (
            <Text style={{ fontSize: 14, color: C.ink2 }}>Your weekly estimates will appear here.</Text>
          )}
        </CoachCard>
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
  splitRow: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sureRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mathRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
