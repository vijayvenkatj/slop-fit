import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';
import { C } from '@/theme';
import { formatDateWithYear, todayKey } from '@/lib/dates';
import * as haptics from '@/lib/haptics';
import {
  afterRenderedFrame,
  beginPerf,
  finishPerf,
  hasPendingPerf,
} from '@/lib/perf';
import { PrimaryButton } from './Buttons';
import { TickBar } from './TickBar';
import { Icon, Text } from './ui';
import {
  loadStrengthScreenData,
  loadStrengthScreenDataSync,
  type StrengthScreenData,
} from '@/db/strength';
import { onStrengthDataChanged } from '@/state/strengthEvents';
import { useSettings } from '@/state/Settings';
import {
  buildStrengthOverview,
  type StrengthOverview,
} from '@/lib/strength/view';
import { allLiftsRoute, liftDetailRoute } from '@/lib/strength/routes';

const EMPTY_PREVIEW_ROWS = [
  { title: 'Main lifts', subtitle: 'How strong you are now, and a year ago' },
  { title: 'Strength and weight', subtitle: 'What happens to your lifts as your weight changes' },
  { title: 'Training load', subtitle: 'Working sets a week, by muscle' },
];

function EmptyStrength() {
  return (
    <>
      <View style={[styles.card, styles.emptyCard]}>
        <Text style={styles.emptyTitle}>See how your strength changes</Text>
        <Text style={styles.emptyBody}>
          Export your workouts as a CSV file from your workout app, then open it here. It stays on
          this phone.
        </Text>
        <PrimaryButton
          label="Choose CSV file"
          style={{ marginTop: 8 }}
          onPress={() => router.push('/import-workouts')}
        />
      </View>
      <View style={[styles.card, styles.previewCard]}>
        {EMPTY_PREVIEW_ROWS.map((row, index) => (
          <View
            key={row.title}
            style={[styles.previewRow, index > 0 && styles.previewDivider]}
          >
            <Text style={{ fontSize: 16 }}>{row.title}</Text>
            <Text style={{ fontSize: 13, color: C.ink2 }}>{row.subtitle}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

function HeadlineCard({ overview }: { overview: StrengthOverview }) {
  const chart = overview.headlineChart;
  if (overview.headline === null || !chart) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={overview.headlineAria ?? 'Open strength and weight'}
      android_ripple={{ color: C.rippleDark }}
      onPress={() => {
        haptics.tap();
        router.push('/strength-weight' as never);
      }}
      style={({ pressed }) => [
        styles.card,
        styles.headlineCard,
        pressed && { opacity: 0.86 },
      ]}
    >
      <View style={styles.headlineHeader}>
        <Text style={{ flex: 1, fontSize: 15, color: C.ink2 }}>Main lifts, together</Text>
        <Icon name="chevronRight" size={18} color={C.ink1} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <Text style={styles.headlineValue}>{overview.headlineText}</Text>
        <Text style={{ fontSize: 17 }}>{overview.headlineWord}</Text>
      </View>
      <Svg
        width="100%"
        height={112}
        viewBox="0 0 318 112"
        preserveAspectRatio="xMidYMid meet"
        accessible
        accessibilityRole="image"
        accessibilityLabel={chart.aria}
        style={{ marginTop: 6 }}
      >
        <Path d={chart.baseline} stroke={C.quiet} strokeWidth={1} strokeDasharray="3 4" />
        <SvgText x={318} y={chart.zeroLabelY} textAnchor="end" fontSize={11} fill={C.ink2}>
          0%
        </SvgText>
        {chart.topLabel ? (
          <SvgText x={318} y={chart.topLabelY} textAnchor="end" fontSize={11} fill={C.ink2}>
            {chart.topLabel}
          </SvgText>
        ) : null}
        {chart.bottomLabel && chart.bottomLabelY !== null ? (
          <SvgText x={318} y={chart.bottomLabelY} textAnchor="end" fontSize={11} fill={C.ink2}>
            {chart.bottomLabel}
          </SvgText>
        ) : null}
        {chart.path ? (
          <Path
            d={chart.path}
            fill="none"
            stroke={C.ink1}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        <SvgText x={0} y={110} fontSize={11} fill={C.ink2}>
          {chart.leftLabel}
        </SvgText>
        <SvgText x={286} y={110} textAnchor="end" fontSize={11} fill={C.ink2}>
          {chart.rightLabel}
        </SvgText>
      </Svg>
      <Text style={{ fontSize: 13, color: C.ink2, lineHeight: 19 }}>
        {overview.headlineCaption}
      </Text>
    </Pressable>
  );
}

function MainLiftsCard({ overview }: { overview: StrengthOverview }) {
  const subtitle =
    overview.comparison === 'waiting'
      ? 'Estimated 1-rep max'
      : overview.comparison === 'start'
        ? 'Estimated 1-rep max, and the change since you started'
        : 'Estimated 1-rep max, and the change in a year';
  return (
    <View style={[styles.card, styles.mainCard]}>
      <Text style={{ fontSize: 20 }}>Main lifts</Text>
      <Text style={styles.mainSubtitle}>{subtitle}</Text>
      {overview.mainRows.map((row) => (
        <Pressable
          key={row.exercise}
          accessibilityRole="button"
          accessibilityLabel={row.aria}
          android_ripple={{ color: C.rippleDark }}
          onPress={() => {
            beginPerf('lift_open');
            haptics.tap();
            router.push(liftDetailRoute(row.exercise) as never);
          }}
          style={({ pressed }) => [styles.mainRow, pressed && { opacity: 0.6 }]}
        >
          <Text style={styles.mainName} numberOfLines={2}>
            {row.name}
            {'\n'}
            <Text style={styles.mainBest}>{row.bestSet}</Text>
          </Text>
          <Svg width={84} height={36} viewBox="0 0 84 36" style={{ flexShrink: 0 }}>
            {row.spark.path ? (
              <Path
                d={row.spark.path}
                fill="none"
                stroke={C.ink1}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
            {row.atBestEver && row.spark.end ? (
              <Circle cx={row.spark.end.x} cy={row.spark.end.y} r={4} fill={C.ember} />
            ) : null}
          </Svg>
          <Text style={styles.mainRight}>
            {row.scoreText}
            {row.changeText ? `\n` : ''}
            <Text style={styles.mainChange}>{row.changeText}</Text>
          </Text>
        </Pressable>
      ))}
      {overview.comparison === 'waiting' && overview.firstComparisonDate ? (
        <View style={styles.firstCompareRow}>
          <Text style={{ fontSize: 15 }}>
            {`First comparison ${formatDateWithYear(overview.firstComparisonDate)}`}
          </Text>
        </View>
      ) : null}
      {overview.atBestEver ? (
        <View style={styles.bestEverLegend}>
          <View style={styles.bestEverDot} />
          <Text style={{ fontSize: 13, color: C.ink2 }}>At your best ever right now</Text>
        </View>
      ) : null}
    </View>
  );
}

function NewBestsCard({ overview }: { overview: StrengthOverview }) {
  return (
    <View style={[styles.card, styles.bestsCard]}>
      <View style={styles.bestsHeader}>
        <Text style={{ fontSize: 20 }}>New bests</Text>
        <Text style={{ fontSize: 14, color: C.ink2 }}>{overview.newBestsCountLabel}</Text>
      </View>
      {overview.newBestRows.map((row) => (
        <Pressable
          key={`${row.exercise}-${row.date}`}
          accessibilityRole="button"
          accessibilityLabel={row.aria}
          android_ripple={{ color: C.rippleDark }}
          onPress={() => {
            beginPerf('lift_open');
            haptics.tap();
            router.push(liftDetailRoute(row.exercise) as never);
          }}
          style={({ pressed }) => [styles.bestRow, pressed && { opacity: 0.6 }]}
        >
          <View style={styles.bestDot} />
          <Text style={styles.bestName} numberOfLines={2}>
            {row.name}
            {'\n'}
            <Text style={styles.bestDetail}>{row.detail}</Text>
          </Text>
          <Text style={{ fontSize: 16 }}>{row.value}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function AllLiftsCard({ overview }: { overview: StrengthOverview }) {
  const all = overview.allLifts;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={all.aria}
      android_ripple={{ color: C.rippleDark }}
      onPress={() => {
        haptics.tap();
        router.push(allLiftsRoute() as never);
      }}
      style={({ pressed }) => [
        styles.card,
        styles.allLiftsCard,
        pressed && { opacity: 0.86 },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ flex: 1, fontSize: 20 }}>All lifts</Text>
        <Icon name="chevronRight" size={18} color={C.ink1} />
      </View>
      <Text style={{ fontSize: 15 }}>{all.headline}</Text>
      {all.compared > 0 ? (
        <TickBar
          n={Math.max(2, all.compared)}
          fraction={all.fraction}
          width={318}
          height={28}
          strokeWidth={4}
          y1={4}
          y2={24}
          accessibilityLabel={all.aria}
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <Text style={{ fontSize: 14 }}>{`Up ${all.up}`}</Text>
        <Text style={{ fontSize: 14 }}>{`Level ${all.level}`}</Text>
        <Text style={{ fontSize: 14 }}>{`Down ${all.down}`}</Text>
        <Text style={{ fontSize: 14, color: C.ink2, marginLeft: 'auto' }}>
          {`New ${all.newCount}`}
        </Text>
      </View>
    </Pressable>
  );
}

function TrainingLoadCard({ overview }: { overview: StrengthOverview }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={overview.trainingLoadAria}
      android_ripple={{ color: C.rippleDark }}
      onPress={() => {
        haptics.tap();
        router.push('/training-load' as never);
      }}
      style={({ pressed }) => [
        styles.loadCard,
        pressed && { opacity: 0.86 },
      ]}
    >
      <Text style={styles.loadText}>
        Training load
        {'\n'}
        <Text style={styles.loadSub}>Working sets, average of 12 weeks</Text>
      </Text>
      <Text style={{ fontSize: 17 }}>
        {overview.trainingLoadAverage}{' '}
        <Text style={{ fontSize: 13, color: C.ink2 }}>a week</Text>
      </Text>
      <Icon name="chevronRight" size={18} color={C.ink1} />
    </Pressable>
  );
}

function FreshnessLine({ overview }: { overview: StrengthOverview }) {
  const { text, isOld } = overview.freshness;
  if (!isOld) {
    return <Text style={styles.freshText}>{text}</Text>;
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={text}
      onPress={() => {
        haptics.tap();
        router.push('/import-workouts');
      }}
      style={({ pressed }) => [styles.freshLink, pressed && { opacity: 0.6 }]}
    >
      <Text style={styles.freshLinkText}>{text}</Text>
    </Pressable>
  );
}

function StrengthFocusWatcher({ effect }: { effect: () => void | (() => void) }) {
  useFocusEffect(
    useCallback(() => effect(), [effect]),
  );
  return null;
}

export const StrengthPanel = React.memo(function StrengthPanel({
  onLoaded,
}: {
  onLoaded: (hasWorkouts: boolean) => void;
}) {
  const [data, setData] = useState<StrengthScreenData | null>(() => {
    try {
      return loadStrengthScreenDataSync();
    } catch {
      return null;
    }
  });
  const { weightUnit } = useSettings();
  const focusedRef = useRef(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  const cancelFinishRef = useRef<(() => void) | null>(null);
  const initialLoadedRef = useRef(data !== null);
  const firstFocusRef = useRef(true);

  const scheduleFinish = useCallback(() => {
    if (!focusedRef.current || !dataRef.current) return;
    if (!hasPendingPerf('import') && !hasPendingPerf('strength_open')) return;
    cancelFinishRef.current?.();
    cancelFinishRef.current = afterRenderedFrame(() => {
      cancelFinishRef.current = null;
      if (!focusedRef.current) return;
      finishPerf('import');
      finishPerf('strength_open');
    });
  }, []);

  const focusEffect = useCallback(() => {
    let alive = true;
    focusedRef.current = true;
    const load = () => {
      try {
        const next = loadStrengthScreenDataSync();
        setData(next);
      } catch {
        loadStrengthScreenData()
          .then((next) => {
            if (alive) setData(next);
          })
          .catch(() => {});
      }
    };
    const skippedLoad = firstFocusRef.current && initialLoadedRef.current;
    if (!skippedLoad) load();
    firstFocusRef.current = false;
    if (skippedLoad) scheduleFinish();
    const unsubscribe = onStrengthDataChanged(load);
    return () => {
      alive = false;
      focusedRef.current = false;
      cancelFinishRef.current?.();
      cancelFinishRef.current = null;
      unsubscribe();
    };
  }, [scheduleFinish]);

  useLayoutEffect(() => {
    if (data) onLoaded(data.workoutCount > 0);
  }, [data, onLoaded]);

  useEffect(() => {
    scheduleFinish();
  }, [data, scheduleFinish]);

  const today = todayKey();
  const overview = useMemo(() => {
    if (!data || data.workoutCount === 0 || !data.anchor) return null;
    return buildStrengthOverview(data, { today, unit: weightUnit });
  }, [data, today, weightUnit]);

  if (!data) return <StrengthFocusWatcher effect={focusEffect} />;
  if (data.workoutCount === 0 || !overview) {
    return (
      <>
        <StrengthFocusWatcher effect={focusEffect} />
        <EmptyStrength />
      </>
    );
  }

  return (
    <>
      <StrengthFocusWatcher effect={focusEffect} />
      <HeadlineCard overview={overview} />
      <MainLiftsCard overview={overview} />
      <NewBestsCard overview={overview} />
      <AllLiftsCard overview={overview} />
      <TrainingLoadCard overview={overview} />
      <FreshnessLine overview={overview} />
    </>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
  },
  emptyCard: {
    paddingVertical: 24,
    paddingHorizontal: 20,
    gap: 12,
  },
  emptyTitle: {
    fontSize: 34,
    fontWeight: '300',
    letterSpacing: -1,
    lineHeight: 37,
  },
  emptyBody: {
    fontSize: 16,
    lineHeight: 24,
    color: C.ink2,
  },
  previewCard: {
    paddingVertical: 8,
    paddingHorizontal: 20,
  },
  previewRow: {
    minHeight: 64,
    justifyContent: 'center',
    gap: 2,
  },
  previewDivider: {
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  headlineCard: {
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 10,
    overflow: 'hidden',
  },
  headlineHeader: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headlineValue: {
    fontSize: 64,
    fontWeight: '300',
    letterSpacing: -2.5,
    lineHeight: 64,
  },
  mainCard: {
    paddingTop: 18,
    paddingBottom: 8,
    paddingHorizontal: 20,
  },
  mainSubtitle: {
    fontSize: 13,
    color: C.ink2,
    paddingTop: 3,
    paddingBottom: 8,
  },
  mainRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  mainName: {
    flex: 1,
    minWidth: 0,
    fontSize: 17,
    lineHeight: 21,
  },
  mainBest: {
    fontSize: 13,
    lineHeight: 18,
    color: C.ink2,
  },
  mainRight: {
    minWidth: 78,
    flexShrink: 0,
    fontSize: 17,
    lineHeight: 21,
    textAlign: 'right',
  },
  mainChange: {
    fontSize: 13,
    lineHeight: 18,
    color: C.ink2,
  },
  firstCompareRow: {
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingVertical: 12,
  },
  bestEverLegend: {
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bestEverDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.ember,
  },
  bestsCard: {
    paddingTop: 18,
    paddingBottom: 8,
    paddingHorizontal: 20,
  },
  bestsHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingBottom: 10,
  },
  bestRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  bestName: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    lineHeight: 20,
  },
  bestDetail: {
    fontSize: 13,
    lineHeight: 17,
    color: C.ink2,
  },
  bestDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.ember,
    flexShrink: 0,
  },
  allLiftsCard: {
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 12,
    overflow: 'hidden',
  },
  loadCard: {
    minHeight: 72,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingVertical: 12,
    paddingLeft: 20,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  loadText: {
    flex: 1,
    minWidth: 0,
    fontSize: 17,
    lineHeight: 21,
  },
  loadSub: {
    fontSize: 13,
    lineHeight: 17,
    color: C.ink2,
  },
  freshText: {
    fontSize: 13,
    color: C.ink2,
    paddingHorizontal: 8,
  },
  freshLink: {
    minHeight: 48,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
  },
  freshLinkText: {
    fontSize: 13,
    color: C.ink2,
    textDecorationLine: 'underline',
  },
});
