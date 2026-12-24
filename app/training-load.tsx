import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path, Rect, Text as SvgText } from 'react-native-svg';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { Text } from '@/components/ui';
import { C } from '@/theme';
import { todayKey } from '@/lib/dates';
import * as haptics from '@/lib/haptics';
import { loadStrengthScreenData, type StrengthScreenData } from '@/db/strength';
import { onStrengthDataChanged } from '@/state/strengthEvents';
import { buildTrainingConsistency, buildTrainingLoad } from '@/lib/strength/load';
import {
  buildTrainingConsistencyView,
  buildTrainingLoadView,
  LOAD_BAR_WIDTH,
  LOAD_CHART_HEIGHT,
  LOAD_CHART_WIDTH,
  WEEK_TICKS_HEIGHT,
  WEEK_TICKS_WIDTH,
  type ConsistencyRowView,
  type TrainingConsistencyView,
  type TrainingLoadView,
} from '@/lib/strength/loadView';
import { allLiftsRoute } from '@/lib/strength/routes';

function Header() {
  return (
    <View style={styles.headerRow}>
      <BackButton
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/progress' as never);
        }}
      />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.title}>Training load</Text>
      </View>
    </View>
  );
}

function SummaryCard({ view }: { view: TrainingLoadView }) {
  return (
    <View style={styles.summaryCard}>
      <View style={styles.summaryTop}>
        <Text style={styles.bigNumber}>{view.averageText}</Text>
        <Text style={{ fontSize: 17 }}>working sets a week</Text>
      </View>
      <Text style={{ fontSize: 14, color: C.ink2 }}>{view.yearAverageLine}</Text>
      <Svg
        width="100%"
        height={LOAD_CHART_HEIGHT}
        viewBox={`0 0 ${LOAD_CHART_WIDTH} ${LOAD_CHART_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        accessible
        accessibilityRole="image"
        accessibilityLabel={view.chartAria}
        style={{ marginTop: 10 }}
      >
        {view.bars.map((bar) => (
          <React.Fragment key={bar.weekStart}>
            <Rect
              x={bar.x}
              y={bar.y}
              width={LOAD_BAR_WIDTH}
              height={bar.h}
              rx={4}
              fill={C.quiet}
            />
            <Rect
              x={bar.x}
              y={bar.hy}
              width={LOAD_BAR_WIDTH}
              height={bar.hh}
              rx={4}
              fill={C.ink1}
            />
            <SvgText
              x={bar.cx}
              y={bar.ty}
              textAnchor="middle"
              fontSize={11}
              fill={C.ink2}
            >
              {bar.valueText}
            </SvgText>
          </React.Fragment>
        ))}
        <SvgText x={0} y={152} fontSize={11} fill={C.ink2}>
          {view.leftLabel}
        </SvgText>
        <SvgText x={LOAD_CHART_WIDTH} y={152} textAnchor="end" fontSize={11} fill={C.ink2}>
          {view.rightLabel}
        </SvgText>
      </Svg>
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: C.ink1 }]} />
          <Text style={{ fontSize: 12, color: C.ink2 }}>To failure or RPE 9+</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: C.quiet }]} />
          <Text style={{ fontSize: 12, color: C.ink2 }}>Other working sets</Text>
        </View>
      </View>
      <Text style={styles.hardLine}>{view.hardLine}</Text>
    </View>
  );
}

function WeeksTrainedCard({ view }: { view: TrainingLoadView }) {
  return (
    <View style={styles.weeksCard}>
      <Text style={{ fontSize: 20 }}>Weeks trained</Text>
      <Text style={{ fontSize: 15 }}>
        {view.weeksTrainedText}{' '}
        <Text style={{ fontSize: 15, color: C.ink2 }}>of the last 52</Text>
      </Text>
      <Svg
        width="100%"
        height={WEEK_TICKS_HEIGHT}
        viewBox={`0 0 ${WEEK_TICKS_WIDTH} ${WEEK_TICKS_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        accessible
        accessibilityRole="image"
        accessibilityLabel={view.weeksAria}
      >
        <Path
          d={view.trainedOffPath}
          stroke={C.line}
          strokeWidth={3.4}
          strokeLinecap="round"
        />
        <Path
          d={view.trainedOnPath}
          stroke={C.ember}
          strokeWidth={3.4}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

function ConsistencyGrid({
  rows,
  dayLabels,
  aria,
}: {
  rows: ConsistencyRowView[];
  dayLabels: string[];
  aria: string;
}) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={aria}
      style={styles.consistencyGrid}
    >
      <View style={styles.consistencyRow}>
        <View style={styles.consistencyLabelSpacer} />
        <View style={styles.consistencyCells}>
          {dayLabels.map((label, index) => (
            <Text
              key={`${label}-${index}`}
              style={styles.consistencyDayLabel}
            >
              {label}
            </Text>
          ))}
        </View>
      </View>
      {rows.map((row) => (
        <View key={row.weekStart} style={styles.consistencyRow}>
          <Text style={styles.consistencyWeekLabel}>{row.label}</Text>
          <View style={styles.consistencyCells}>
            {row.cells.map((cell, index) => (
              <View
                key={`${row.weekStart}-${index}`}
                style={[
                  styles.consistencyCell,
                  {
                    backgroundColor: cell.trained
                      ? C.ink1
                      : cell.outside
                        ? C.line
                        : C.quiet,
                  },
                ]}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function ConsistencyCount({
  countValue,
  countLabel,
  countText,
}: {
  countValue: string | null;
  countLabel: string | null;
  countText: string;
}) {
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={countText}
      style={styles.consistencyCountRow}
    >
      {countValue ? (
        <Text style={styles.consistencyCountValue}>{countValue}</Text>
      ) : null}
      <Text style={styles.consistencyCountText}>
        {countValue ? (countLabel ?? countText) : countText}
      </Text>
    </View>
  );
}

function ConsistencyCard({ view }: { view: TrainingConsistencyView }) {
  return (
    <View style={styles.consistencyCard}>
      <View style={{ gap: 3 }}>
        <Text style={{ fontSize: 20 }}>{view.title}</Text>
        <Text style={styles.consistencySubtitle}>{view.subtitle}</Text>
      </View>

      <View style={styles.consistencySection}>
        <View style={styles.consistencyHeadingRow}>
          <Text style={styles.consistencyHeading}>{view.thisWeek.heading}</Text>
          <Text style={styles.consistencyRange}>{view.thisWeek.rangeLabel}</Text>
        </View>
        <ConsistencyGrid
          rows={view.thisWeek.rows}
          dayLabels={view.dayLabels}
          aria={view.thisWeek.aria}
        />
        <ConsistencyCount
          countValue={view.thisWeek.countValue}
          countLabel={view.thisWeek.countLabel}
          countText={view.thisWeek.countText}
        />
      </View>

      <View style={styles.consistencySection}>
        <View style={styles.consistencyHeadingRow}>
          <Text style={styles.consistencyHeading}>{view.last4.heading}</Text>
          <Text style={styles.consistencyRange}>{view.last4.rangeLabel}</Text>
        </View>
        <ConsistencyGrid
          rows={view.last4.rows}
          dayLabels={view.dayLabels}
          aria={view.last4.aria}
        />
        <ConsistencyCount
          countValue={view.last4.countValue}
          countLabel={view.last4.countLabel}
          countText={view.last4.countText}
        />
        {view.note ? (
          <Text style={styles.consistencyNote}>{view.note}</Text>
        ) : null}
      </View>

      {view.comparison ? (
        <View style={styles.consistencyComparison}>
          <Text style={styles.consistencyPrevious}>
            {`${view.comparison.previousLabel} · ${view.comparison.previousCountText}`}
          </Text>
          <Text style={styles.consistencyDelta}>{view.comparison.deltaLine}</Text>
        </View>
      ) : null}
    </View>
  );
}

function MuscleCard({ view }: { view: TrainingLoadView }) {
  return (
    <View style={styles.muscleCard}>
      <Text style={{ fontSize: 20 }}>By muscle</Text>
      <Text style={styles.muscleSubtitle}>Sets a week, last 4 full weeks</Text>
      {view.muscles.map((row) => (
        <Pressable
          key={row.muscle}
          accessibilityRole="button"
          accessibilityLabel={row.aria}
          android_ripple={{ color: C.rippleDark }}
          onPress={() => {
            haptics.tap();
            router.push(allLiftsRoute(row.muscle) as never);
          }}
          style={({ pressed }) => [styles.muscleRow, pressed && { opacity: 0.6 }]}
        >
          <Text style={styles.muscleName} numberOfLines={1}>
            {row.muscle}
          </Text>
          <View style={styles.muscleTrack}>
            <View
              style={[
                styles.muscleFill,
                { width: `${row.widthPercent}%` },
              ]}
            />
          </View>
          <Text style={styles.muscleValue} numberOfLines={1}>
            {row.valueText}
          </Text>
        </Pressable>
      ))}
      <Text style={styles.muscleNote}>
        Each set counts once, for the main muscle. Tap a muscle to see its lifts or move one.
      </Text>
    </View>
  );
}

function EmptyLoad() {
  return (
    <View style={styles.emptyCard}>
      <Text style={{ fontSize: 20 }}>No workouts yet</Text>
      <Text style={{ fontSize: 15, color: C.ink2, lineHeight: 22 }}>
        Import a workout CSV from Progress to see your training load.
      </Text>
      <PrimaryButton
        label="Import CSV"
        style={{ marginTop: 8 }}
        onPress={() => router.push('/import-workouts')}
      />
    </View>
  );
}

export default function TrainingLoadScreen() {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<StrengthScreenData | null>(null);
  const today = todayKey();

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      let revision = 0;
      const load = () => {
        const request = ++revision;
        loadStrengthScreenData()
          .then((next) => {
            if (alive && request === revision) setData(next);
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

  const view = useMemo(() => {
    if (!data || data.workoutCount === 0 || !data.anchor) return null;
    const load = buildTrainingLoad(data.sessions, {
      anchor: data.anchor,
      prefs: data.prefs,
    });
    if (!load) return null;
    return buildTrainingLoadView(load, { today });
  }, [data, today]);

  const consistency = useMemo(() => {
    if (!data || data.workoutCount === 0 || !data.anchor) return null;
    const model = buildTrainingConsistency(data.sessions, {
      anchor: data.anchor,
      firstWorkout: data.firstWorkout,
    });
    if (!model) return null;
    return buildTrainingConsistencyView(model, { today });
  }, [data, today]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <Header />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
      >
        {view ? (
          <>
            <SummaryCard view={view} />
            <WeeksTrainedCard view={view} />
            {consistency ? <ConsistencyCard view={consistency} /> : null}
            <MuscleCard view={view} />
          </>
        ) : data ? (
          <EmptyLoad />
        ) : null}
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
  summaryCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 8,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 10,
  },
  bigNumber: {
    fontSize: 64,
    fontWeight: '300',
    letterSpacing: -2.5,
    lineHeight: 64,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  hardLine: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
    fontSize: 15,
  },
  weeksCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 10,
  },
  muscleCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 10,
    paddingHorizontal: 20,
  },
  muscleSubtitle: {
    fontSize: 13,
    color: C.ink2,
    paddingTop: 3,
    paddingBottom: 10,
  },
  muscleRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  muscleName: {
    width: 92,
    fontSize: 15,
  },
  muscleTrack: {
    flex: 1,
    height: 8,
  },
  muscleFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: C.ink1,
  },
  muscleValue: {
    width: 32,
    textAlign: 'right',
    fontSize: 15,
  },
  muscleNote: {
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingVertical: 12,
    fontSize: 13,
    color: C.ink2,
    lineHeight: 19,
  },
  consistencyCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 14,
  },
  consistencySubtitle: {
    fontSize: 13,
    color: C.ink2,
    lineHeight: 19,
  },
  consistencySection: {
    gap: 8,
  },
  consistencyHeadingRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 2,
  },
  consistencyHeading: {
    fontSize: 16,
  },
  consistencyRange: {
    fontSize: 13,
    color: C.ink2,
  },
  consistencyGrid: {
    gap: 6,
  },
  consistencyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  consistencyLabelSpacer: {
    width: 54,
  },
  consistencyWeekLabel: {
    width: 54,
    fontSize: 12,
    color: C.ink2,
  },
  consistencyCells: {
    flex: 1,
    flexDirection: 'row',
    gap: 4,
  },
  consistencyDayLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    color: C.ink2,
  },
  consistencyCell: {
    flex: 1,
    height: 18,
    borderRadius: 6,
  },
  consistencyCountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    columnGap: 6,
    rowGap: 2,
  },
  consistencyCountValue: {
    fontSize: 28,
    fontWeight: '300',
    letterSpacing: -0.5,
    lineHeight: 32,
  },
  consistencyCountText: {
    fontSize: 15,
    lineHeight: 21,
  },
  consistencyNote: {
    fontSize: 13,
    color: C.ink2,
    lineHeight: 19,
  },
  consistencyComparison: {
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingTop: 12,
    gap: 4,
  },
  consistencyPrevious: {
    fontSize: 14,
    color: C.ink2,
    lineHeight: 20,
  },
  consistencyDelta: {
    fontSize: 15,
    lineHeight: 21,
  },
  emptyCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 24,
    paddingHorizontal: 20,
    gap: 12,
  },
});
