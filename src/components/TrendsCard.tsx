import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Text } from './ui';
import { TickBar } from './TickBar';
import { C } from '@/theme';
import { router } from 'expo-router';
import { macroAverages, streakStats } from '@/lib/analytics';
import { lastNDateKeys, sumLogs } from '@/lib/analytics';
import { weightSeries, kgToDisplay, formatSigned } from '@/lib/weight';
import { formatDisplayWeight } from '@/lib/weight';
import { formatKcal } from '@/lib/nutrition';
import { todayKey } from '@/lib/dates';
import type { LogEntry, Targets } from '@/lib/logs';

function Sparkline({
  values,
  width = 96,
  height = 30,
  testID,
}: {
  values: number[];
  width?: number;
  height?: number;
  testID?: string;
}) {
  const path = useMemo(() => {
    if (!values || values.length === 0) return '';
    const clean = values.map((v) => (Number.isFinite(v) ? v : 0));
    const min = Math.min(...clean);
    const max = Math.max(...clean);
    const span = max - min || 1;
    const n = clean.length;
    return clean
      .map((v, i) => {
        const x = n === 1 ? width / 2 : 3 + (i * (width - 6)) / (n - 1);
        const y = height - 4 - ((v - min) / span) * (height - 8);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [values, width, height]);
  if (!path) {
    return (
      <View
        style={{
          width: '100%',
          height,
          borderBottomWidth: 1,
          borderBottomColor: C.line,
        }}
      />
    );
  }
  return (
    <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <Path d={path} fill="none" stroke={C.ink1} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </Svg>
  );
}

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
  const streak = streakStats(logs, today);
  const series = weightSeries(weights, '30', today);
  const last7 = lastNDateKeys(today, 7);
  const dailyKcal = last7
    .map((d) => logs.filter((l) => l.date === d))
    .filter((dayLogs) => dayLogs.length > 0)
    .map((dayLogs) => sumLogs(dayLogs).kcal);
  const weightSpark = series.points.map((p) => p.trend);
  const latest = series.latest;
  const change = series.changeKg !== null ? kgToDisplay(series.changeKg, weightUnit) : null;
  const a11y =
    `Weekly trends. 7-day calorie average ${formatKcal(avg.kcal)}${targets ? ` of ${formatKcal(targets.kcal)}` : ''}. ` +
    `Weight ${latest ? `${formatDisplayWeight(latest.kg, weightUnit)} ${weightUnit}` : 'not logged'}` +
    `${change !== null ? `, change ${formatSigned(change)} ${weightUnit}` : ''}. ` +
    `Days logged ${streak.last7} of 7 and ${streak.last30} of 30.`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      android_ripple={{ color: C.rippleDark }}
      onPress={() => router.replace('/progress' as never)}
      style={styles.card}
    >
      <View style={styles.header}>
        <Text style={{ fontSize: 18 }}>Trends</Text>
        <Text style={{ fontSize: 12, color: C.ink2 }}>Last 7 days ›</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={styles.label} numberOfLines={1}>Calories avg</Text>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {formatKcal(avg.kcal)}
          </Text>
          <Sparkline values={dailyKcal} height={26} />
          <Text style={styles.sub} numberOfLines={1}>
            {targets ? `of ${formatKcal(targets.kcal)} kcal` : 'no target'}
          </Text>
        </View>
        <View style={{ width: 1, backgroundColor: C.line }} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={styles.label} numberOfLines={1}>Weight</Text>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {latest ? formatDisplayWeight(latest.kg, weightUnit) : '—'}
            <Text style={{ fontSize: 11, color: C.ink2 }}>{latest ? ` ${weightUnit}` : ''}</Text>
          </Text>
          <Sparkline values={weightSpark} height={26} />
          <Text style={styles.sub} numberOfLines={1}>
            {change !== null ? `${formatSigned(change)} ${weightUnit} · 30d` : 'log a weight'}
          </Text>
        </View>
        <View style={{ width: 1, backgroundColor: C.line }} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={styles.label} numberOfLines={1}>Logged</Text>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {streak.last7}/7
          </Text>
          <View style={{ height: 26, justifyContent: 'center' }}>
            <TickBar
              n={7}
              fraction={streak.last7 / 7}
              color={C.ink1}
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
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 16,
    paddingHorizontal: 18,
    gap: 10,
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
