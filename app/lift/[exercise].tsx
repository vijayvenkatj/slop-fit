import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { BackButton } from '@/components/Buttons';
import { ChartRangeReveal } from '@/components/ChartRangeReveal';
import { MovementSheet, ViewMovementButton } from '@/components/MovementSheet';
import { OptionSheet } from '@/components/OptionSheet';
import { PinButton } from '@/components/PinButton';
import { Segmented } from '@/components/Segmented';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import {
  loadLiftDetailData,
  loadLiftDetailDataSync,
  setLiftMuscle,
  type LiftDetailData,
} from '@/db/strength';
import * as haptics from '@/lib/haptics';
import {
  afterRenderedFrame,
  finishPerf,
  hasPendingPerf,
} from '@/lib/perf';
import {
  buildLiftChart,
  buildLiftDetail,
  liftChartPill,
  MAIN_MUSCLE_OPTIONS,
  nearestLiftDotIndex,
  type LiftChartModel,
  type LiftRecentComparison,
  type LiftWorkoutRow,
} from '@/lib/strength/lift';
import { liftAllWorkoutsRoute } from '@/lib/strength/routes';
import { liftMotionForExercise } from '@/lib/strength/motion';
import type { LiftKind, StrengthRange } from '@/lib/strength/types';
import { notifyStrengthDataChanged } from '@/state/strengthEvents';
import { useSettings } from '@/state/Settings';

const RANGE_OPTIONS: { label: string; value: StrengthRange }[] = [
  { label: '3M', value: '3M' },
  { label: '1Y', value: '1Y' },
  { label: 'All', value: 'All' },
];

const MUSCLE_OPTIONS = MAIN_MUSCLE_OPTIONS.map((label) => ({ label, value: label }));

function WorkoutRow({ row, first }: { row: LiftWorkoutRow; first?: boolean }) {
  return (
    <View
      accessible
      accessibilityLabel={row.aria}
      style={[styles.workoutRow, first && { borderTopWidth: 0 }]}
    >
      <Text style={styles.workoutDate}>{row.dateLabel}</Text>
      <Text style={[styles.workoutSets, { flex: 1, minWidth: 0 }]}>
        {row.setsText}
        {row.notesText ? (
          <Text
            style={[
              styles.workoutNotes,
              row.notesText.includes('\n') && { lineHeight: 19 },
            ]}
          >{`\n${row.notesText}`}</Text>
        ) : null}
      </Text>
      {row.labelsText ? <Text style={styles.workoutRight}>{row.labelsText}</Text> : null}
    </View>
  );
}

function RecentComparisonCard({ comparison }: { comparison: LiftRecentComparison }) {
  return (
    <View style={styles.compareCard}>
      <View style={{ gap: 3 }}>
        <Text style={styles.cardTitle}>{comparison.title}</Text>
        <Text style={styles.cardSubtitle}>{comparison.subtitle}</Text>
      </View>
      <View>
        {comparison.rows.map((row, index) => (
          <View
            key={row.workout}
            accessible
            accessibilityLabel={row.aria}
            style={[styles.compareRow, index > 0 && styles.compareRowBorder]}
          >
            <View style={styles.compareMetaRow}>
              <Text style={styles.compareRole}>{`${row.roleLabel} ·`}</Text>
              <Text style={styles.compareDate}>{row.dateLabel}</Text>
            </View>
            {row.lines.map((line) => (
              <Text key={line.label} style={styles.compareLine}>
                <Text style={styles.compareLineLabel}>{`${line.label}: `}</Text>
                <Text style={styles.compareLineValue}>{line.value}</Text>
              </Text>
            ))}
          </View>
        ))}
      </View>
      <Text style={styles.compareDelta}>{comparison.deltaLine}</Text>
    </View>
  );
}

function LiftChart({
  model,
  range,
  kind,
  unit,
}: {
  model: LiftChartModel;
  range: StrengthRange;
  kind: LiftKind;
  unit: 'kg' | 'lb';
}) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const selectedRef = useRef<number | null>(null);
  const dotsRef = useRef(model.dots);
  dotsRef.current = model.dots;
  const layoutRef = useRef({ width: 318, height: 200 });

  useLayoutEffect(() => {
    selectedRef.current = null;
    setSelectedIndex(null);
  }, [model, range]);

  const chooseAt = useCallback((locationX: number) => {
    const { width, height } = layoutRef.current;
    const scale = Math.min(width / 318, height / 200);
    const offsetX = (width - 318 * scale) / 2;
    const viewX = (locationX - offsetX) / (scale || 1);
    const index = nearestLiftDotIndex(dotsRef.current, viewX);
    if (index === null || index === selectedRef.current) return;
    selectedRef.current = index;
    setSelectedIndex(index);
    haptics.weightStep();
  }, []);

  const chooseRef = useRef(chooseAt);
  chooseRef.current = chooseAt;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gesture) =>
          dotsRef.current.length > 0 &&
          Math.abs(gesture.dx) > 3 &&
          Math.abs(gesture.dx) >= Math.abs(gesture.dy),
        onPanResponderGrant: (event) => chooseRef.current(event.nativeEvent.locationX),
        onPanResponderMove: (event) => chooseRef.current(event.nativeEvent.locationX),
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  );

  const selectedDot =
    selectedIndex !== null && selectedIndex < model.dots.length
      ? model.dots[selectedIndex]
      : null;
  const pill = selectedDot ? liftChartPill(kind, selectedDot, unit) : null;

  return (
    <View
      style={styles.chart}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) layoutRef.current = { width, height };
      }}
    >
      <Svg
        width="100%"
        height={200}
        viewBox="0 0 318 200"
        preserveAspectRatio="xMidYMid meet"
        accessible
        accessibilityRole="image"
        accessibilityLabel={model.aria}
      >
        {model.grid.map((g, index) => (
          <React.Fragment key={index}>
            <Path d={`M0 ${g.y.toFixed(1)}H286`} stroke={C.line} strokeWidth={1} />
            <SvgText
              x={318}
              y={g.labelY.toFixed(1)}
              textAnchor="end"
              fontSize={11}
              fill={C.ink2}
            >
              {g.label}
            </SvgText>
          </React.Fragment>
        ))}
        {selectedDot ? (
          <Line
            x1={selectedDot.x}
            y1={8}
            x2={selectedDot.x}
            y2={170}
            stroke={C.ink1}
            strokeWidth={1}
          />
        ) : null}
        {model.xLabels.map((label) => (
          <SvgText
            key={`${label.anchor}-${label.x}`}
            x={label.x.toFixed(1)}
            y={196}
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
          height={200}
          viewBox="0 0 318 200"
          preserveAspectRatio="xMidYMid meet"
        >
          <Path d={model.dotsPath} fill={C.dockIdle} />
          <Path
            d={model.path}
            fill="none"
            stroke={C.ink1}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {model.bestEver ? (
            <>
              <Circle cx={model.bestEver.x} cy={model.bestEver.y} r={7} fill={C.bgCard} />
              <Circle cx={model.bestEver.x} cy={model.bestEver.y} r={5} fill={C.ember} />
            </>
          ) : null}
        </Svg>
      </ChartRangeReveal>
      <View
        {...panResponder.panHandlers}
        style={StyleSheet.absoluteFill}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      {pill ? (
        <View pointerEvents="none" style={styles.pillWrap}>
          <View style={styles.pill}>
            <Text style={styles.pillText}>{pill.text}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function LegendRow() {
  return (
    <View style={styles.legend}>
      <View style={styles.legendDot} />
      <Text style={[styles.legendText, { marginRight: 8 }]}>One workout</Text>
      <View style={styles.legendLine} />
      <Text style={[styles.legendText, { marginRight: 8 }]}>Best of 90 days</Text>
      <View style={styles.legendEmber} />
      <Text style={styles.legendText}>Best ever</Text>
    </View>
  );
}

const LiftDetailScreen = React.memo(function LiftDetailScreen({
  exercise,
  showAll,
}: {
  exercise: string;
  showAll: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { weightUnit } = useSettings();

  const [data, setData] = useState<LiftDetailData | null>(() => {
    if (!exercise) return null;
    try {
      return loadLiftDetailDataSync(exercise);
    } catch {
      return null;
    }
  });
  const [range, setRange] = useState<StrengthRange>('1Y');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [motionOpen, setMotionOpen] = useState(false);
  const motion = useMemo(() => liftMotionForExercise(exercise), [exercise]);
  const focusedRef = useRef(false);
  const initialLoadedRef = useRef(data !== null);
  const firstFocusRef = useRef(true);
  const loadedExerciseRef = useRef(exercise);
  const dataRef = useRef(data);
  dataRef.current = data;
  const detailRef = useRef<ReturnType<typeof buildLiftDetail> | null>(null);
  const cancelFinishRef = useRef<(() => void) | null>(null);

  const scheduleFinish = useCallback(() => {
    if (!focusedRef.current || !dataRef.current || !detailRef.current) return;
    if (!hasPendingPerf('lift_open')) return;
    cancelFinishRef.current?.();
    cancelFinishRef.current = afterRenderedFrame(() => {
      cancelFinishRef.current = null;
      if (focusedRef.current) finishPerf('lift_open');
    });
  }, []);

  const focusEffect = useCallback(() => {
    let alive = true;
    focusedRef.current = true;
    if (!exercise) {
      setData(null);
      return () => {
        alive = false;
        focusedRef.current = false;
      };
    }
    const load = () => {
      try {
        const next = loadLiftDetailDataSync(exercise);
        setData(next);
      } catch {
        loadLiftDetailData(exercise)
          .then((next) => {
            if (alive) setData(next);
          })
          .catch(() => {});
      }
    };
    const sameExercise = loadedExerciseRef.current === exercise;
    const skippedLoad = firstFocusRef.current && initialLoadedRef.current && sameExercise;
    if (!skippedLoad) load();
    else scheduleFinish();
    loadedExerciseRef.current = exercise;
    firstFocusRef.current = false;
    return () => {
      alive = false;
      focusedRef.current = false;
      cancelFinishRef.current?.();
      cancelFinishRef.current = null;
    };
  }, [exercise, scheduleFinish]);
  const focusWatcher = <LiftFocusWatcher effect={focusEffect} />;

  const detail = useMemo(() => {
    if (!data || !data.exercise) return null;
    return buildLiftDetail({
      exercise: data.exercise,
      sessions: data.sessions,
      sets: data.sets,
      prefs: data.pref ? [data.pref] : [],
      anchor: data.anchor,
      firstWorkout: data.firstWorkout,
      unit: weightUnit,
      workoutLimit: showAll ? undefined : 4,
    });
  }, [data, weightUnit, showAll]);
  detailRef.current = detail;

  const chart = useMemo(() => {
    if (!data || !detail || !detail.anchor) return null;
    return buildLiftChart({
      sessions: data.sessions,
      kind: detail.kind,
      anchor: detail.anchor,
      range,
      name: detail.header.name,
      changeLine: detail.changeLine,
      unit: weightUnit,
    });
  }, [data, detail, range, weightUnit]);

  useEffect(() => {
    scheduleFinish();
  }, [data, detail, scheduleFinish]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/progress' as never);
  };

  const handleMuscleSelect = useCallback(
    (value: string) => {
      if (!exercise) return;
      setLiftMuscle(exercise, value)
        .then(() => {
          setData((current) =>
            current
              ? {
                  ...current,
                  pref: {
                    exercise: current.exercise,
                    pinOrder: current.pref?.pinOrder ?? null,
                    muscle: value,
                  },
                }
              : current,
          );
          notifyStrengthDataChanged();
        })
        .catch(() => {});
    },
    [exercise],
  );

  if (!data || !detail) {
    return (
      <View style={styles.root}>
        {focusWatcher}
        <View style={[styles.loading, { paddingTop: insets.top + 16 }]}>
          <BackButton onPress={goBack} />
          {!exercise ? <Text style={{ fontSize: 15 }}>Lift not found.</Text> : null}
        </View>
      </View>
    );
  }

  if (showAll) {
    const count = detail.workouts.length;
    return (
      <View style={styles.root}>
        {focusWatcher}
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <BackButton onPress={goBack} />
            <View style={styles.headerText}>
              <Text style={styles.headerTitle}>All workouts</Text>
              <Text style={styles.headerSubtitle}>
                {`${detail.header.name} · ${count} ${count === 1 ? 'workout' : 'workouts'}`}
              </Text>
            </View>
          </View>
          <View style={[styles.card, styles.allCard]}>
            {detail.workouts.map((row, index) => (
              <WorkoutRow key={row.workout} row={row} first={index === 0} />
            ))}
          </View>
        </ScrollView>
      </View>
    );
  }

  const pinned = data.pref?.pinOrder !== null && data.pref?.pinOrder !== undefined;

  return (
    <View style={styles.root}>
      {focusWatcher}
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <BackButton onPress={goBack} />
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>{detail.header.name}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Main muscle: ${detail.header.muscleLabel}. Change`}
              hitSlop={{ top: 15, bottom: 15, left: 8, right: 8 }}
              onPress={() => {
                haptics.tap();
                setSheetOpen(true);
              }}
              style={styles.muscleButton}
            >
              <Text style={styles.headerSubtitle}>{detail.header.subtitle}</Text>
            </Pressable>
          </View>
          <PinButton
            exercise={exercise}
            pinned={pinned}
            onChanged={(nextPinned) => {
              setData((current) =>
                current
                  ? {
                      ...current,
                      pref: {
                        exercise: current.exercise,
                        pinOrder: nextPinned ? (current.pref?.pinOrder ?? 0) : null,
                        muscle: current.pref?.muscle ?? null,
                      },
                    }
                  : current,
              );
            }}
          />
        </View>

        {motion ? <ViewMovementButton onPress={() => setMotionOpen(true)} /> : null}

        <View style={[styles.card, styles.scoreCard]}>
          <Text style={styles.scoreLabel}>{detail.scoreTitle}</Text>
          <View style={styles.scoreRow}>
            <Text style={styles.scoreValue}>{detail.scoreValue}</Text>
            {detail.scoreUnit ? (
              <Text style={styles.scoreUnit}>{detail.scoreUnit}</Text>
            ) : null}
          </View>
          {detail.changeLine ? (
            <Text style={styles.changeLine}>{detail.changeLine}</Text>
          ) : null}
          {detail.bestSetLine ? (
            <View style={styles.bestLine}>
              {detail.bestSetLineDot ? <View style={styles.bestDot} /> : null}
              <Text style={styles.bestLineText}>{detail.bestSetLine}</Text>
            </View>
          ) : null}
          {detail.addedNote ? (
            <Text style={styles.addedNote}>{detail.addedNote}</Text>
          ) : null}
        </View>

        <View style={[styles.card, styles.trendCard]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Trend</Text>
            <Segmented
              options={RANGE_OPTIONS}
              value={range}
              onChange={setRange}
              height={36}
              fontSize={13}
              width={140}
              variant="card"
              accessibilityLabel="Time range"
              hitSlop={{ top: 10, bottom: 10, left: 2, right: 2 }}
              style={{ backgroundColor: C.bgSunken }}
            />
          </View>
          {chart ? (
            <LiftChart
              model={chart}
              range={range}
              kind={detail.kind}
              unit={weightUnit}
            />
          ) : (
            <View style={{ height: 200, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 14, color: C.ink2 }}>No workouts in this range yet.</Text>
            </View>
          )}
          <LegendRow />
        </View>

        {detail.recentComparison ? (
          <RecentComparisonCard comparison={detail.recentComparison} />
        ) : null}

        {detail.heaviestTiles.length > 0 && detail.heaviestSubtitle ? (
          <View style={[styles.card, styles.heaviestCard]}>
            <View style={{ gap: 3 }}>
              <Text style={styles.cardTitle}>Heaviest for reps</Text>
              <Text style={styles.cardSubtitle}>{detail.heaviestSubtitle}</Text>
            </View>
            <View style={styles.tilesGrid}>
              {detail.heaviestTiles.map((tile) => (
                <View
                  key={tile.targetReps}
                  accessible
                  accessibilityLabel={tile.aria}
                  style={styles.tile}
                >
                  <Text style={styles.tileText}>
                    <Text style={styles.tileLabel}>{`${tile.label}\n`}</Text>
                    <Text style={styles.tileValue}>{tile.weightText}</Text>
                    <Text style={styles.tileUnit}>{` ${weightUnit}\n`}</Text>
                    <Text style={styles.tileDate}>{tile.dateText}</Text>
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View style={[styles.card, styles.workoutsCard]}>
          <Text style={[styles.cardTitle, { paddingBottom: 10 }]}>Workouts</Text>
          {detail.recentWorkouts.map((row) => (
            <WorkoutRow key={row.workout} row={row} />
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={detail.workoutsLinkLabel}
            android_ripple={{ color: C.rippleDark }}
            onPress={() => {
              haptics.tap();
              router.push(liftAllWorkoutsRoute(exercise) as never);
            }}
            style={({ pressed }) => [styles.allLink, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.allLinkText}>{detail.workoutsLinkLabel}</Text>
            <Icon name="chevronRight" size={18} color={C.ink1} />
          </Pressable>
        </View>
      </ScrollView>

      <OptionSheet
        visible={sheetOpen}
        title="Main muscle"
        options={MUSCLE_OPTIONS}
        selected={detail.header.selectedMuscle ?? undefined}
        onSelect={handleMuscleSelect}
        onClose={() => setSheetOpen(false)}
      />
      {motion ? (
        <MovementSheet
          visible={motionOpen}
          movement={motion}
          title={detail.header.name}
          onClose={() => setMotionOpen(false)}
        />
      ) : null}
    </View>
  );
});

function LiftFocusWatcher({ effect }: { effect: () => void | (() => void) }) {
  useFocusEffect(
    useCallback(() => effect(), [effect]),
  );
  return null;
}

export default function LiftDetailRoute() {
  const params = useLocalSearchParams<{ exercise?: string; all?: string }>();
  const rawExercise = Array.isArray(params.exercise) ? params.exercise[0] : params.exercise;
  const exercise = rawExercise ? String(rawExercise) : '';
  const showAll = params.all === '1';
  return <LiftDetailScreen exercise={exercise} showAll={showAll} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  loading: {
    paddingHorizontal: 16,
    gap: 12,
  },
  scroll: {
    paddingHorizontal: 16,
    gap: 12,
  },
  header: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  headerTitle: {
    fontSize: 18,
    lineHeight: 22,
  },
  headerSubtitle: {
    fontSize: 13,
    color: C.ink2,
    lineHeight: 18,
  },
  muscleButton: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
  },
  scoreCard: {
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 8,
  },
  scoreLabel: {
    fontSize: 15,
    color: C.ink2,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  scoreValue: {
    fontSize: 64,
    fontWeight: '300',
    letterSpacing: -2.5,
    lineHeight: 64,
  },
  scoreUnit: {
    fontSize: 17,
    color: C.ink2,
  },
  changeLine: {
    fontSize: 17,
    marginTop: 4,
  },
  bestLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bestDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.ember,
    flexShrink: 0,
  },
  bestLineText: {
    flex: 1,
    fontSize: 14,
    color: C.ink2,
    lineHeight: 20,
  },
  addedNote: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
    fontSize: 13,
    color: C.ink2,
    lineHeight: 19,
  },
  trendCard: {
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
  cardTitle: {
    fontSize: 20,
  },
  cardSubtitle: {
    fontSize: 13,
    color: C.ink2,
    lineHeight: 19,
  },
  chart: {
    width: '100%',
    height: 200,
  },
  pillWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  pill: {
    backgroundColor: C.ink1,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  pillText: {
    fontSize: 12,
    color: C.inkInverse,
    textAlign: 'center',
  },
  legend: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  legendDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.dockIdle,
  },
  legendLine: {
    width: 14,
    height: 3,
    borderRadius: 2,
    backgroundColor: C.ink1,
  },
  legendEmber: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.ember,
  },
  legendText: {
    fontSize: 12,
    color: C.ink2,
  },
  heaviestCard: {
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 14,
  },
  compareCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 8,
  },
  compareRow: {
    paddingVertical: 10,
    gap: 4,
  },
  compareRowBorder: {
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  compareMetaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    columnGap: 6,
    rowGap: 2,
  },
  compareRole: {
    fontSize: 12,
    color: C.ink2,
  },
  compareDate: {
    fontSize: 14,
    color: C.ink1,
  },
  compareLine: {
    fontSize: 16,
    lineHeight: 24,
  },
  compareLineLabel: {
    fontSize: 13,
    color: C.ink2,
  },
  compareLineValue: {
    fontSize: 16,
    lineHeight: 23,
  },
  compareDelta: {
    marginTop: 2,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
    fontSize: 15,
    lineHeight: 21,
  },
  tilesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tile: {
    width: '31%',
    backgroundColor: C.bgSunken,
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 2,
  },
  tileText: {
    fontSize: 13,
    color: C.ink2,
  },
  tileLabel: {
    fontSize: 13,
    lineHeight: 17,
    color: C.ink2,
  },
  tileValue: {
    fontSize: 19,
    lineHeight: 24,
  },
  tileUnit: {
    fontSize: 12,
    color: C.ink2,
  },
  tileDate: {
    fontSize: 12,
    lineHeight: 16,
    color: C.ink2,
  },
  workoutsCard: {
    paddingTop: 18,
    paddingBottom: 6,
    paddingHorizontal: 20,
  },
  workoutRow: {
    minHeight: 60,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  workoutDate: {
    width: 64,
    flexShrink: 0,
    fontSize: 15,
    color: C.ink2,
  },
  workoutSets: {
    fontSize: 16,
    lineHeight: 23,
  },
  workoutNotes: {
    fontSize: 13,
    lineHeight: 21,
    color: C.ink2,
  },
  workoutRight: {
    fontSize: 13,
    lineHeight: 23,
    color: C.ink2,
    textAlign: 'right',
    flexShrink: 0,
  },
  allLink: {
    minHeight: 52,
    borderTopWidth: 1,
    borderTopColor: C.line,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  allLinkText: {
    fontSize: 15,
  },
  allCard: {
    paddingVertical: 6,
    paddingHorizontal: 20,
  },
});
