import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { useReduceMotion } from '@/components/motion';
import { PinButton } from '@/components/PinButton';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import {
  loadStrengthScreenData,
  loadStrengthScreenDataSync,
  type StrengthScreenData,
} from '@/db/strength';
import { onStrengthDataChanged } from '@/state/strengthEvents';
import { useSettings } from '@/state/Settings';
import * as haptics from '@/lib/haptics';
import {
  afterRenderedFrame,
  beginPerf,
  logPerfSince,
  perfNow,
} from '@/lib/perf';
import {
  buildAllLifts,
  filterAllLifts,
  type AllLiftsGroup,
  type AllLiftsGroupCounts,
  type AllLiftsRow,
} from '@/lib/strength/allLifts';
import { formatCount } from '@/lib/strength/import';
import { liftDetailRoute } from '@/lib/strength/routes';

const GROUPS: { value: AllLiftsGroup; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'up', label: 'Up' },
  { value: 'level', label: 'Level' },
  { value: 'down', label: 'Down' },
  { value: 'new', label: 'New' },
  { value: 'stopped', label: 'Stopped' },
];

const EMPTY_COUNTS: AllLiftsGroupCounts = {
  all: 0,
  up: 0,
  level: 0,
  down: 0,
  new: 0,
  stopped: 0,
};

const GroupCountsContext = createContext<AllLiftsGroupCounts>(EMPTY_COUNTS);

interface LiftSectionHeader {
  title: string;
  right: string | null;
  first: boolean;
}

interface LiftListItem {
  /** Stable lift key: rows that survive a filter keep their mounted native views. */
  key: string;
  row: AllLiftsRow;
  last: boolean;
  header: LiftSectionHeader | null;
}

function useChipLabel(label: string, value: AllLiftsGroup): string {
  const counts = useContext(GroupCountsContext);
  return `${label} ${counts[value]}`;
}

/** Plain chip; subscribes to counts so typing does not re-render its parent. */
function PlainChip({
  label,
  value,
  onPress,
}: {
  label: string;
  value: AllLiftsGroup;
  onPress: () => void;
}) {
  const fullLabel = useChipLabel(label, value);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={fullLabel}
      accessibilityState={{ selected: false }}
      hitSlop={{ top: 4, bottom: 4 }}
      android_ripple={{ color: C.rippleDark, borderless: false }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, pressed && { opacity: 0.6 }]}
    >
      <Text style={styles.chipText} numberOfLines={1}>
        {fullLabel}
      </Text>
    </Pressable>
  );
}

function ActiveChipBody({
  label,
  value,
  onPress,
  onPressIn,
  onPressOut,
}: {
  label: string;
  value: AllLiftsGroup;
  onPress: () => void;
  onPressIn: () => void;
  onPressOut: () => void;
}) {
  const fullLabel = useChipLabel(label, value);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={fullLabel}
      accessibilityState={{ selected: true }}
      hitSlop={{ top: 4, bottom: 4 }}
      android_ripple={{ color: C.rippleLight, borderless: false }}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onPress={onPress}
      style={[styles.chip, styles.chipOn]}
    >
      <Text style={[styles.chipText, styles.chipTextOn]} numberOfLines={1}>
        {fullLabel}
      </Text>
    </Pressable>
  );
}

/** The selected chip settles from 0.95 to 1, with a press scale on the same value. */
function ActiveChip({
  label,
  value,
  reduce,
  onPress,
}: {
  label: string;
  value: AllLiftsGroup;
  reduce: boolean;
  onPress: () => void;
}) {
  const scale = useRef(new Animated.Value(reduce ? 1 : 0.95)).current;
  const animatedStyle = useMemo(
    () => ({ transform: [{ scale }] }),
    [scale],
  );

  useEffect(() => {
    scale.stopAnimation();
    if (reduce) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.95);
    const animation = Animated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 28,
      bounciness: 4,
    });
    animation.start();
    return () => animation.stop();
  }, [reduce, scale]);

  const pressTo = (to: number, release: boolean) => {
    if (reduce) return;
    scale.stopAnimation();
    Animated.spring(scale, {
      toValue: to,
      useNativeDriver: true,
      speed: release ? 26 : 42,
      bounciness: release ? 5 : 0,
    }).start();
  };

  return (
    <Animated.View style={animatedStyle}>
      <ActiveChipBody
        label={label}
        value={value}
        onPress={onPress}
        onPressIn={() => pressTo(0.95, false)}
        onPressOut={() => pressTo(1, true)}
      />
    </Animated.View>
  );
}

/** Filter chip: only the selected chip is animated, and counts update below it. */
const FilterChip = React.memo(function FilterChip({
  label,
  active,
  reduce,
  value,
  onSelect,
}: {
  label: string;
  active: boolean;
  reduce: boolean;
  value: AllLiftsGroup;
  onSelect: (value: AllLiftsGroup) => void;
}) {
  const onPress = useCallback(() => onSelect(value), [onSelect, value]);
  if (active) {
    return (
      <ActiveChip
        label={label}
        value={value}
        reduce={reduce}
        onPress={onPress}
      />
    );
  }
  return <PlainChip label={label} value={value} onPress={onPress} />;
});

const AllLiftsTopHeader = React.memo(function AllLiftsTopHeader({
  onBack,
}: {
  onBack: () => void;
}) {
  return (
    <View style={styles.topHeader}>
      <BackButton onPress={onBack} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={styles.title}>All lifts</Text>
      </View>
    </View>
  );
});

const AllLiftsSearchBox = React.memo(function AllLiftsSearchBox({
  placeholder,
  onChangeText,
}: {
  placeholder: string;
  onChangeText: (text: string) => void;
}) {
  return (
    <View style={styles.searchBox}>
      <Icon name="search" size={18} color={C.ink2} strokeWidth={1.8} />
      <TextInput
        accessibilityLabel="Search lifts"
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={C.placeholder}
        maxFontSizeMultiplier={1.3}
        autoCorrect={false}
        autoCapitalize="none"
        style={styles.searchInput}
      />
    </View>
  );
});

const LiftRow = React.memo(function LiftRow({
  row,
  last,
  onOpen,
}: {
  row: AllLiftsRow;
  last: boolean;
  onOpen: (row: AllLiftsRow) => void;
}) {
  return (
    <View style={[styles.rowCard, last && styles.rowCardLast]}>
      <View style={styles.rowInner}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={row.aria}
          android_ripple={{ color: C.rippleDark }}
          onPress={() => onOpen(row)}
          style={({ pressed }) => [styles.rowLink, pressed && { opacity: 0.6 }]}
        >
          <Text style={styles.rowName} numberOfLines={2}>
            {row.name}
            {'\n'}
            <Text style={styles.rowSub}>{row.subtitle}</Text>
          </Text>
          <Text
            style={[
              styles.rowRight,
              !row.scoreText && styles.rowRightSingle,
            ]}
          >
            {row.scoreText ? `${row.scoreText}\n` : ''}
            <Text style={styles.rowChange}>{row.changeText}</Text>
          </Text>
        </Pressable>
        <PinButton
          exercise={row.exercise}
          pinned={row.pinned}
          variant="row"
          accessibilityLabel={row.pinAria}
        />
      </View>
    </View>
  );
});

export default function AllLiftsScreen() {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const { weightUnit } = useSettings();
  const params = useLocalSearchParams<{ muscle?: string | string[] }>();
  const rawMuscle = Array.isArray(params.muscle) ? params.muscle[0] : params.muscle;
  const routeMuscle =
    typeof rawMuscle === 'string' && rawMuscle.trim() ? rawMuscle.trim() : null;

  const [data, setData] = useState<StrengthScreenData | null>(() => {
    try {
      return loadStrengthScreenDataSync();
    } catch {
      return null;
    }
  });
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<AllLiftsGroup>('all');
  const [muscleFilter, setMuscleFilter] = useState<string | null>(routeMuscle);
  const groupRef = useRef(group);
  groupRef.current = group;
  const pendingSearchRef = useRef<{ text: string; startedAt: number } | null>(null);
  const initialLoadedRef = useRef(data !== null);
  const firstFocusRef = useRef(true);

  useEffect(() => {
    setMuscleFilter(routeMuscle);
  }, [routeMuscle]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      let revision = 0;
      const load = () => {
        const request = ++revision;
        try {
          setData(loadStrengthScreenDataSync());
        } catch {
          loadStrengthScreenData()
            .then((next) => {
              if (alive && request === revision) setData(next);
            })
            .catch(() => {});
        }
      };
      if (!(firstFocusRef.current && initialLoadedRef.current)) {
        load();
      }
      firstFocusRef.current = false;
      const unsubscribe = onStrengthDataChanged(load);
      return () => {
        alive = false;
        unsubscribe();
      };
    }, []),
  );

  const model = useMemo(() => {
    if (!data) return null;
    return buildAllLifts({
      sessions: data.sessions,
      prefs: data.prefs,
      anchor: data.anchor,
      firstWorkout: data.firstWorkout,
      unit: weightUnit,
    });
  }, [data, weightUnit]);

  const filtered = useMemo(() => {
    if (!model) return null;
    return filterAllLifts(model.rows, {
      query,
      group,
      muscle: muscleFilter,
    });
  }, [model, query, group, muscleFilter]);

  useEffect(() => {
    const pending = pendingSearchRef.current;
    if (!pending || pending.text !== query || !filtered || !model) return;
    return afterRenderedFrame(() => {
      if (pendingSearchRef.current !== pending) return;
      pendingSearchRef.current = null;
      logPerfSince('search', pending.startedAt);
    });
  }, [query, filtered, model]);

  const changeQuery = useCallback((text: string) => {
    pendingSearchRef.current = { text, startedAt: perfNow() };
    setQuery(text);
  }, []);

  const listItems = useMemo<LiftListItem[]>(() => {
    if (!filtered || !model) return [];
    const pinned = filtered.rows.filter((row) => row.pinned);
    const other = filtered.rows.filter((row) => !row.pinned);
    const items: LiftListItem[] = [];
    pinned.forEach((row, index) => {
      items.push({
        key: `row:${row.exercise}`,
        row,
        last: index === pinned.length - 1,
        header:
          index === 0
            ? {
                title: 'Main lifts',
                right: `${model.pinnedCount} of ${model.maxPinned}`,
                first: true,
              }
            : null,
      });
    });
    other.forEach((row, index) => {
      items.push({
        key: `row:${row.exercise}`,
        row,
        last: index === other.length - 1,
        header:
          index === 0
            ? {
                title: 'Everything else',
                right: null,
                first: pinned.length === 0,
              }
            : null,
      });
    });
    return items;
  }, [filtered, model]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/progress' as never);
  }, []);

  const openLift = useCallback((row: AllLiftsRow) => {
    beginPerf('lift_open');
    haptics.tap();
    router.push(liftDetailRoute(row.exercise) as never);
  }, []);

  const selectGroup = useCallback((next: AllLiftsGroup) => {
    if (groupRef.current === next) return;
    haptics.segmentTick();
    setGroup(next);
  }, []);

  const removeMuscle = useCallback(() => {
    haptics.segmentTick();
    setMuscleFilter(null);
    router.setParams({ muscle: undefined });
  }, []);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<LiftListItem>) => (
      <>
        {item.header ? (
          <View
            key="header"
            style={[
              styles.sectionHeader,
              !item.header.first && styles.sectionHeaderNext,
            ]}
          >
            <Text style={{ fontSize: 18 }}>{item.header.title}</Text>
            {item.header.right ? (
              <Text style={{ fontSize: 13, color: C.ink2 }}>{item.header.right}</Text>
            ) : null}
          </View>
        ) : null}
        <LiftRow key="row" row={item.row} last={item.last} onOpen={openLift} />
      </>
    ),
    [openLift],
  );

  const counts = filtered?.counts ?? EMPTY_COUNTS;

  if (!model || !filtered) {
    return (
      <View style={styles.root}>
        <View
          style={[
            styles.content,
            { paddingTop: insets.top + 16, flex: 1 },
          ]}
        >
          <View style={styles.topHeader}>
            <BackButton onPress={goBack} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={styles.title}>All lifts</Text>
            </View>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={listItems}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={1}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 24,
          },
        ]}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 12 }}>
            <AllLiftsTopHeader onBack={goBack} />

            <AllLiftsSearchBox
              placeholder={`Search ${formatCount(model.counts.all)} lifts`}
              onChangeText={changeQuery}
            />

            <GroupCountsContext.Provider value={counts}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.chipsScroll}
                contentContainerStyle={styles.chipsContent}
              >
                {GROUPS.map((entry) => (
                  <FilterChip
                    key={entry.value}
                    label={entry.label}
                    active={group === entry.value}
                    reduce={reduceMotion}
                    value={entry.value}
                    onSelect={selectGroup}
                  />
                ))}
              </ScrollView>
            </GroupCountsContext.Provider>

            {muscleFilter ? (
              <View style={styles.muscleRow}>
                <Text style={{ fontSize: 13, color: C.ink2 }}>Muscle</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove muscle filter ${muscleFilter}`}
                  hitSlop={{ top: 4, bottom: 4 }}
                  android_ripple={{ color: C.rippleLight, borderless: false }}
                  onPress={removeMuscle}
                  style={({ pressed }) => [
                    styles.musclePill,
                    pressed && { opacity: 0.86 },
                  ]}
                >
                  <Text style={styles.musclePillText}>{muscleFilter}</Text>
                  <Icon name="close" size={14} color={C.inkInverse} strokeWidth={2} />
                </Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text style={{ fontSize: 15, color: C.ink2, textAlign: 'center' }}>
              {!filtered || filtered.counts.all === 0
                ? query.trim()
                  ? `No matches for “${query.trim()}”`
                  : muscleFilter
                    ? `No lifts for ${muscleFilter}`
                    : 'No lifts yet.'
                : group !== 'all'
                  ? `No lifts are ${GROUPS.find((g) => g.value === group)?.label.toLowerCase()} right now.`
                  : 'No lifts match.'}
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  content: {
    paddingHorizontal: 16,
  },
  topHeader: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontSize: 18,
    lineHeight: 22,
  },
  searchBox: {
    height: 52,
    borderRadius: 26,
    backgroundColor: C.bgCard,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    color: C.ink1,
    paddingVertical: 0,
  },
  chipsScroll: {
    marginRight: -16,
  },
  chipsContent: {
    gap: 8,
    paddingRight: 16,
  },
  chip: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'hidden',
  },
  chipOn: {
    backgroundColor: C.ink1,
  },
  chipText: {
    fontSize: 14,
    color: C.ink1,
  },
  chipTextOn: {
    color: C.inkInverse,
  },
  muscleRow: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  musclePill: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: C.ink1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  musclePillText: {
    fontSize: 14,
    color: C.inkInverse,
  },
  sectionHeader: {
    backgroundColor: C.bgCard,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingTop: 16,
    paddingBottom: 10,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  sectionHeaderNext: {
    marginTop: 12,
  },
  rowCard: {
    backgroundColor: C.bgCard,
    paddingHorizontal: 20,
  },
  rowCardLast: {
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    paddingBottom: 4,
  },
  rowInner: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  rowLink: {
    flex: 1,
    minWidth: 0,
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowName: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    lineHeight: 20,
  },
  rowSub: {
    fontSize: 13,
    color: C.ink2,
    lineHeight: 17,
  },
  rowRight: {
    fontSize: 16,
    lineHeight: 20,
    textAlign: 'right',
    flexShrink: 0,
  },
  rowRightSingle: {
    fontSize: 13,
    lineHeight: 17,
    color: C.ink2,
  },
  rowChange: {
    fontSize: 13,
    color: C.ink2,
    lineHeight: 17,
  },
  emptyCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 24,
    paddingHorizontal: 20,
  },
});
