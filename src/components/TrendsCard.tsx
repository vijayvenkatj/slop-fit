import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { ScalePressable } from './motion';
import { Text, Icon } from './ui';
import { TickBar } from './TickBar';
import { Sparkline } from './Sparkline';
import { C } from '@/theme';
import { macroAverages, streakStats, sumLogs, weeklyDeltas, lastNDateKeys } from '@/lib/analytics';
import { weightSeries, kgToDisplay, formatSigned, formatDisplayWeight } from '@/lib/weight';
import { formatKcal } from '@/lib/nutrition';
import { todayKey } from '@/lib/dates';
import type { LogEntry, Targets } from '@/lib/logs';
import * as haptics from '@/lib/haptics';

export function TrendsCard({
  logs,
  weights,
  targets,
  weightUnit,
}: {
  logs: LogEntry[];
  weights: { date: string; kg: number }[];
  targets: Targets | null;
  weightUnit: 'kg' | 'lb';
}) {
  const today = todayKey();
  const avg = macroAverages(logs, today, 7);
  const deltas = weeklyDeltas(logs, today);
  const streak = streakStats(logs, today);
  const series = weightSeries(weights, '30', today);
  const last7 = lastNDateKeys(today, 7);
  const dailyKcal = useMemo(
    () =>
      last7
        .map((d) => logs.filter((l) => l.date === d))
        .filter((dayLogs) => dayLogs.length > 0)
        .map((dayLogs) => sumLogs(dayLogs).kcal),
    [logs, last7],
  );
  const weightSpark = series.points.map((p) => p.trend);
  const latest = series.latest;
  const change = series.changeKg !== null ? kgToDisplay(series.changeKg, weightUnit) : null;
  const kcalDelta = deltas.kcal.previous > 0 ? deltas.kcal.delta : null;
  const proteinFraction = targets && targets.protein > 0 ? avg.protein / targets.protein : 0;
  const a11y =
    `Weekly trends. 7-day calorie average ${formatKcal(avg.kcal)}${targets ? ` of ${formatKcal(targets.kcal)}` : ''}` +
    `${kcalDelta !== null ? `, ${formatSigned(kcalDelta, 0)} vs prior 7 days` : ''}. ` +
    `Protein average ${Math.round(avg.protein)} grams${targets ? ` of ${Math.round(targets.protein)}` : ''}. ` +
    `Weight ${latest ? `${formatDisplayWeight(latest.kg, weightUnit)} ${weightUnit}` : 'not logged'}` +
    `${change !== null ? `, change ${formatSigned(change)} ${weightUnit}` : ''}. ` +
    `Days logged ${streak.last7} of 7 and ${streak.last30} of 30.`;

  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      android_ripple={{ color: C.rippleDark }}
      scaleTo={0.985}
      onPress={() => {
        haptics.tap();
        router.replace('/progress' as never);
      }}
      style={styles.card}
    >
      <View style={styles.header}>
        <Text style={{ fontSize: 18 }}>Trends</Text>
        <Text style={{ fontSize: 12, color: C.ink2 }}>Last 7 days ›</Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={styles.label}>Calories avg</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text style={{ fontSize: 26, fontWeight: '300', letterSpacing: -0.7 }}>{formatKcal(avg.kcal)}</Text>
            <Text style={{ fontSize: 12, color: C.ink2 }}>
              {targets ? `of ${formatKcal(targets.kcal)} kcal` : 'no target'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
            {kcalDelta !== null ? (
              <>
                <Icon
                  name={kcalDelta > 0 ? 'arrowUp' : 'arrowDown'}
                  size={12}
                  color={C.ink1}
                  strokeWidth={2}
                />
                <Text style={{ fontSize: 11, color: C.ink2 }}>
                  {`${formatSigned(kcalDelta, 0)} vs prior week`}
                </Text>
              </>
            ) : (
              <Text style={{ fontSize: 11, color: C.ink2 }}>Building a weekly baseline</Text>
            )}
          </View>
        </View>
        <View style={{ width: 112 }}>
          <Sparkline values={dailyKcal} width={112} height={46} strokeWidth={2.2} />
        </View>
      </View>

      <View style={{ height: 1, backgroundColor: C.line }} />

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={styles.label} numberOfLines={1}>Protein avg</Text>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {Math.round(avg.protein)}
            <Text style={{ fontSize: 11, color: C.ink2 }}>
              {targets ? `/${Math.round(targets.protein)} g` : ' g'}
            </Text>
          </Text>
          <View style={{ height: 22, justifyContent: 'center' }}>
            <TickBar
              n={20}
              fraction={proteinFraction}
              color={C.ember}
              width={96}
              height={9}
              strokeWidth={3.5}
              y1={1.5}
              y2={7.5}
              accessibilityLabel={`Protein average ${Math.round(avg.protein)} grams`}
            />
          </View>
        </View>
        <View style={{ width: 1, backgroundColor: C.line }} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={styles.label} numberOfLines={1}>Weight</Text>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {latest ? formatDisplayWeight(latest.kg, weightUnit) : '—'}
            <Text style={{ fontSize: 11, color: C.ink2 }}>{latest ? ` ${weightUnit}` : ''}</Text>
          </Text>
          <View style={{ height: 22 }}>
            <Sparkline values={weightSpark} height={22} strokeWidth={2} />
          </View>
        </View>
        <View style={{ width: 1, backgroundColor: C.line }} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={styles.label} numberOfLines={1}>Logged</Text>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {streak.last7}/7
          </Text>
          <View style={{ height: 22, justifyContent: 'center' }}>
            <TickBar
              n={7}
              fraction={streak.last7 / 7}
              color={C.ember}
              width={96}
              height={10}
              strokeWidth={3.5}
              y1={1.5}
              y2={8.5}
              accessibilityLabel={`${streak.last7} of last 7 days logged`}
            />
          </View>
          <Text style={styles.sub} numberOfLines={1}>{streak.last30}/30 · 30d</Text>
        </View>
      </View>
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 16,
    paddingHorizontal: 18,
    gap: 12,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 11,
    color: C.ink2,
  },
  value: {
    fontSize: 20,
    fontWeight: '300',
    letterSpacing: -0.4,
  },
  sub: {
    fontSize: 11,
    color: C.ink2,
  },
});
