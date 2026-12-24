import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect, Text as SvgText } from 'react-native-svg';
import { BackButton } from '@/components/Buttons';
import { ChartRangeReveal } from '@/components/ChartRangeReveal';
import { Segmented } from '@/components/Segmented';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';
import { loadStrengthScreenData, type StrengthScreenData } from '@/db/strength';
import { listWeights } from '@/db/repo';
import type { WeightEntry } from '@/lib/weight';
import { onStrengthDataChanged } from '@/state/strengthEvents';
import { useSettings } from '@/state/Settings';
import type { StrengthRange } from '@/lib/strength/types';
import {
  buildStrengthWeightView,
  TRANSFORM_GRID_RIGHT,
  TRANSFORM_SHADE_HEIGHT,
  type StrengthWeightChartModel,
  type StrengthWeightSentenceView,
  type StrengthWeightThenNowRow,
  type StrengthWeightView,
} from '@/lib/strength/weightView';

const RANGE_OPTIONS: { label: string; value: StrengthRange }[] = [
  { label: '3M', value: '3M' },
  { label: '1Y', value: '1Y' },
  { label: 'All', value: 'All' },
];

function Header({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.headerRow}>
      <BackButton onPress={onBack} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.title}>Strength and weight</Text>
      </View>
    </View>
  );
}

function SentenceCard({ sentence }: { sentence: StrengthWeightSentenceView }) {
  return (
    <View
      style={styles.sentenceCard}
      accessible
      accessibilityLabel={sentence.aria}
    >
      <Text style={styles.sentenceTitle}>{sentence.title}</Text>
      <Text style={styles.sentenceBody}>{sentence.body}</Text>
      <Text style={styles.sentenceBreakdown}>{sentence.breakdown}</Text>
    </View>
  );
}

function OverTimeSvg({
  chart,
  range,
  onRange,
  hasSentence,
}: {
  chart: StrengthWeightChartModel;
  range: StrengthRange;
  onRange: (next: StrengthRange) => void;
  hasSentence: boolean;
}) {
  return (
    <>
      <View style={styles.cardHeader}>
        <Text style={{ fontSize: 20 }}>Over time</Text>
        <Segmented
          options={RANGE_OPTIONS}
          value={range}
          onChange={onRange}
          height={36}
          fontSize={13}
          width={140}
          variant="card"
          accessibilityLabel="Time range"
          hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
          style={{ backgroundColor: C.bgSunken }}
        />
      </View>
      <View style={{ width: '100%', height: chart.height }}>
        <Svg
          width="100%"
          height={chart.height}
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          preserveAspectRatio="xMidYMid meet"
          accessible
          accessibilityRole="image"
          accessibilityLabel={chart.aria}
        >
          {chart.shadeRects.map((rect, index) => (
            <Rect
              key={`shade-${index}`}
              x={rect.x}
              y={0}
              width={rect.width}
              height={TRANSFORM_SHADE_HEIGHT}
              rx={12}
              fill={C.bgCanvas}
            />
          ))}
          <SvgText x={0} y={14} fontSize={14} fill={C.ink1}>
            {chart.strength.title}
          </SvgText>
          <SvgText x={0} y={31} fontSize={12} fill={C.ink2}>
            {chart.strength.subtitle}
          </SvgText>
          {chart.strength.grid.map((grid, index) => (
            <React.Fragment key={`sg-${index}`}>
              <Path d={`M0 ${grid.y}H${TRANSFORM_GRID_RIGHT}`} stroke={C.line} strokeWidth={1} />
              <SvgText
                x={chart.width}
                y={grid.labelY}
                textAnchor="end"
                fontSize={11}
                fill={C.ink2}
              >
                {grid.label}
              </SvgText>
            </React.Fragment>
          ))}
          {chart.weight ? (
            <>
              <SvgText x={0} y={184} fontSize={14} fill={C.ink1}>
                {chart.weight.title}
              </SvgText>
              <SvgText x={0} y={201} fontSize={12} fill={C.ink2}>
                {chart.weight.subtitle}
              </SvgText>
              {chart.weight.grid.map((grid, index) => (
                <React.Fragment key={`wg-${index}`}>
                  <Path d={`M0 ${grid.y}H${TRANSFORM_GRID_RIGHT}`} stroke={C.line} strokeWidth={1} />
                  <SvgText
                    x={chart.width}
                    y={grid.labelY}
                    textAnchor="end"
                    fontSize={11}
                    fill={C.ink2}
                  >
                    {grid.label}
                  </SvgText>
                </React.Fragment>
              ))}
            </>
          ) : null}
          {chart.xLabels.map((label, index) => (
            <SvgText
              key={`xl-${index}`}
              x={label.x}
              y={label.y}
              textAnchor={label.anchor}
              fontSize={11}
              fill={C.ink2}
            >
              {label.label}
            </SvgText>
          ))}
        </Svg>
        <ChartRangeReveal range={range} style={StyleSheet.absoluteFill}>
          <Svg
            width="100%"
            height={chart.height}
            viewBox={`0 0 ${chart.width} ${chart.height}`}
            preserveAspectRatio="xMidYMid meet"
          >
            {chart.strength.path ? (
              <Path
                d={chart.strength.path}
                fill="none"
                stroke={C.ink1}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
            {chart.weight ? (
              <>
                <Path
                  d={chart.weight.path}
                  fill="none"
                  stroke={C.ink1}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {chart.weight.firstWeighLabel ? (
                  <SvgText
                    x={chart.weight.firstWeighLabel.x}
                    y={chart.weight.firstWeighLabel.y}
                    textAnchor={chart.weight.firstWeighLabel.anchor}
                    fontSize={12}
                    fill={C.ink2}
                  >
                    {chart.weight.firstWeighLabel.text}
                  </SvgText>
                ) : null}
              </>
            ) : null}
          </Svg>
        </ChartRangeReveal>
      </View>
      {chart.weight ? (
        hasSentence ? (
          <Text style={styles.chartCaption}>
            The sentence on top covers the shaded part, where there is both strength and weight.
          </Text>
        ) : null
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Log weight"
          android_ripple={{ color: C.rippleDark }}
          onPress={() => {
            haptics.tap();
            router.push('/weight' as never);
          }}
          style={({ pressed }) => [styles.logWeightRow, pressed && { opacity: 0.6 }]}
        >
          <Text style={{ fontSize: 16 }}>Log weight</Text>
          <Icon name="chevronRight" size={18} color={C.ink1} />
        </Pressable>
      )}
    </>
  );
}

function ThenRow({ row }: { row: StrengthWeightThenNowRow }) {
  return (
    <View style={styles.thenRow}>
      <View style={styles.thenTop}>
        <Text style={{ fontSize: 16 }}>{row.name}</Text>
        <Text style={{ flex: 1, fontSize: 13, color: C.ink2 }}>{row.since}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
          <Text style={{ fontSize: 16, color: C.ink2 }}>{`${row.fromText} →`}</Text>
          <Text style={{ fontSize: 16 }}>{row.toText}</Text>
        </View>
      </View>
      <Svg
        width="100%"
        height={16}
        viewBox="0 0 318 16"
        preserveAspectRatio="xMidYMid meet"
        accessible
        accessibilityRole="image"
        accessibilityLabel={row.aria}
      >
        <Path d={row.greyPath} stroke={C.quiet} strokeWidth={4} strokeLinecap="round" />
        {row.emberPath ? (
          <Path d={row.emberPath} stroke={C.ember} strokeWidth={4} strokeLinecap="round" />
        ) : null}
      </Svg>
    </View>
  );
}

function ThenAndNowCard({ rows }: { rows: StrengthWeightThenNowRow[] }) {
  return (
    <View style={styles.thenCard}>
      <Text style={{ fontSize: 20 }}>Then and now</Text>
      <Text style={styles.thenSubtitle}>
        Your first 90 days of each lift against the last 90
      </Text>
      {rows.map((row) => (
        <ThenRow key={row.exercise} row={row} />
      ))}
      <Text style={styles.thenFootnote}>
        Orange is what you gained. Estimated 1-rep max.
      </Text>
    </View>
  );
}

export default function StrengthWeightScreen() {
  const insets = useSafeAreaInsets();
  const { weightUnit } = useSettings();
  const [data, setData] = useState<StrengthScreenData | null>(null);
  const [weights, setWeights] = useState<WeightEntry[] | null>(null);
  const [range, setRange] = useState<StrengthRange>('1Y');

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      let revision = 0;
      const load = () => {
        const request = ++revision;
        Promise.all([loadStrengthScreenData(), listWeights()])
          .then(([nextData, nextWeights]) => {
            if (!alive || request !== revision) return;
            setData(nextData);
            setWeights(nextWeights);
          })
          .catch(() => {});
      };
      load();
      const unsubscribe = onStrengthDataChanged(load);
      return () => {
        alive = false;
        unsubscribe();
      };
    }, []),
  );

  const view: StrengthWeightView | null = useMemo(() => {
    if (!data || !weights || data.workoutCount === 0 || !data.anchor) return null;
    return buildStrengthWeightView(
      {
        sessions: data.sessions,
        prefs: data.prefs,
        anchor: data.anchor,
        weights,
        firstWorkout: data.firstWorkout,
      },
      { range, unit: weightUnit },
    );
  }, [data, weights, range, weightUnit]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/progress' as never);
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <Header onBack={goBack} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      >
        {view?.sentence ? <SentenceCard sentence={view.sentence} /> : null}
        {view?.chart ? (
          <View style={styles.overtimeCard}>
            <OverTimeSvg
              chart={view.chart}
              range={range}
              onRange={setRange}
              hasSentence={view.sentence !== null}
            />
          </View>
        ) : null}
        {view && view.thenNow.length > 0 ? <ThenAndNowCard rows={view.thenNow} /> : null}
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
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    lineHeight: 22,
  },
  content: {
    gap: 12,
  },
  sentenceCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 8,
  },
  sentenceTitle: {
    fontSize: 34,
    fontWeight: '300',
    letterSpacing: -1,
    lineHeight: 37,
  },
  sentenceBody: {
    fontSize: 16,
    lineHeight: 23,
  },
  sentenceBreakdown: {
    fontSize: 14,
    lineHeight: 20,
    color: C.ink2,
  },
  overtimeCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chartCaption: {
    fontSize: 13,
    color: C.ink2,
    lineHeight: 19,
  },
  logWeightRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingTop: 4,
  },
  thenCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 10,
    paddingHorizontal: 20,
  },
  thenSubtitle: {
    fontSize: 13,
    color: C.ink2,
    paddingTop: 3,
    paddingBottom: 10,
  },
  thenRow: {
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
    gap: 8,
  },
  thenTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    rowGap: 2,
    columnGap: 8,
  },
  thenFootnote: {
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingVertical: 12,
    fontSize: 13,
    color: C.ink2,
  },
});
