import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { LogSheet } from '@/components/LogSheet';
import { MealChips } from '@/components/MealChips';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useRecipeDraft } from '@/state/RecipeDraft';
import { useSheetHiding } from '@/state/Overlay';
import { resolveFoodsSync, resolveRecipesSync } from '@/state/libraryCache';
import * as haptics from '@/lib/haptics';
import { foodIcon } from '@/lib/foodIcons';
import {
  kcalLabel,
  listUnitsLabel,
  matchesNormalized,
  queryTokens,
  searchNormalize,
  type LibraryItem,
} from '@/lib/foods';
import { MEAL_NAMES, MEAL_ORDER, todayKey, isValidDateKey, type Meal } from '@/lib/dates';
import {
  listLibraryFoodsSync,
  listLibraryRecipesSync,
  listLogMealRefsSync,
} from '@/db/repo';
import type { LogMealRef } from '@/lib/logs';
import { consumePendingLogItem } from '@/state/pendingLog';

type Filter = 'all' | 'foods' | 'recipes' | 'recent';

interface SelectedLogItem {
  kind: LibraryItem['kind'];
  id: number;
  date: string;
  meal: Meal;
}

interface SearchItem extends LibraryItem {
  key: string;
  searchName: string;
}

type Row =
  | { type: 'label'; key: string; label: string }
  | { type: 'item'; key: string; item: SearchItem; first: boolean; last: boolean }
  | { type: 'card'; key: string; kind: 'empty-recent' | 'empty-library' | 'no-match' };

function defaultMeal(): Meal {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 19) return 'snacks';
  return 'dinner';
}

function safeResolveLibrary(): { foods: LibraryItem[]; recipes: LibraryItem[] } {
  try {
    return {
      foods: resolveFoodsSync(listLibraryFoodsSync),
      recipes: resolveRecipesSync(listLibraryRecipesSync),
    };
  } catch {
    return { foods: [], recipes: [] };
  }
}

function safeLogRefs(): LogMealRef[] {
  try {
    return listLogMealRefsSync();
  } catch {
    return [];
  }
}

const ItemRow = React.memo(function ItemRow({
  item,
  first,
  last,
  onPress,
}: {
  item: SearchItem;
  first: boolean;
  last: boolean;
  onPress: (item: LibraryItem) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${item.source}, ${kcalLabel(item)}`}
      android_ripple={{ color: C.rippleDark }}
      onPress={() => {
        haptics.tap();
        onPress(item);
      }}
      style={[
        styles.row,
        styles.rowCard,
        first && styles.rowFirst,
        last && styles.rowLast,
        !last && styles.rowLine,
      ]}
    >
      <IconCircle name={foodIcon(item.name)} size={36} iconSize={17} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={{ fontSize: 16 }} numberOfLines={1}>
          {item.name}
        </Text>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <View style={styles.tag}>
            <Text style={{ fontSize: 12 }}>{item.source}</Text>
          </View>
          <Text style={{ fontSize: 12, color: C.ink2 }} numberOfLines={1}>
            {listUnitsLabel(item)}
          </Text>
        </View>
      </View>
      <Text style={{ fontSize: 14, color: C.ink2 }} numberOfLines={1}>
        {kcalLabel(item)}
      </Text>
      <Icon name="chevronRight" size={17} color={C.ink2} strokeWidth={1.8} />
    </Pressable>
  );
});

export default function SearchScreen() {
  const isFocused = useIsFocused();
  const hiddenBySheet = useSheetHiding(isFocused);
  const hideA11y = !isFocused || hiddenBySheet;
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string; meal?: string; context?: string }>();
  const context = params.context === 'ingredient' ? 'ingredient' : 'log';
  const date = typeof params.date === 'string' && isValidDateKey(params.date) ? params.date : todayKey();
  const [meal, setMeal] = useState<Meal>(
    MEAL_ORDER.includes(params.meal as Meal) ? (params.meal as Meal) : defaultMeal(),
  );
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [library, setLibrary] = useState(safeResolveLibrary);
  const [logRefs] = useState(safeLogRefs);
  const [selectedItem, setSelectedItem] = useState<SelectedLogItem | null>(null);
  const { startNew } = useRecipeDraft();

  useFocusEffect(
    useCallback(() => {
      const next = safeResolveLibrary();
      setLibrary((prev) =>
        prev.foods === next.foods && prev.recipes === next.recipes ? prev : next,
      );
      const pending = consumePendingLogItem();
      if (pending) setSelectedItem(pending);
    }, []),
  );

  useEffect(() => {
    if (!selectedItem || !isFocused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelectedItem(null);
      return true;
    });
    return () => sub.remove();
  }, [selectedItem, isFocused]);

  const entries: SearchItem[] = useMemo(() => {
    const list = [...library.foods, ...library.recipes].map((it) => ({
      ...it,
      key: `${it.kind}:${it.id}`,
      searchName: searchNormalize(it.name),
    }));
    return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [library]);

  const mealStats = useMemo(() => {
    const last: Record<string, number> = {};
    const count: Record<string, number> = {};
    for (let i = 0; i < logRefs.length; i++) {
      const l = logRefs[i];
      const key = `${l.itemType}:${l.itemId}`;
      if (l.meal === meal) last[key] = i + 1;
      count[key] = (count[key] ?? 0) + 1;
    }
    return { last, count };
  }, [logRefs, meal]);

  const filterPool = useMemo(() => {
    if (filter === 'foods') return entries.filter((e) => e.kind === 'food');
    if (filter === 'recipes') return entries.filter((e) => e.kind === 'recipe');
    return entries;
  }, [entries, filter]);

  const tokens = useMemo(() => queryTokens(query), [query]);

  const results = useMemo(() => {
    const matches = filterPool.filter(
      (e) =>
        matchesNormalized(e.searchName, tokens) &&
        (filter !== 'recent' || (mealStats.last[e.key] ?? 0) > 0),
    );
    if (filter === 'recent') {
      return matches.sort(
        (a, b) =>
          (mealStats.last[b.key] ?? 0) - (mealStats.last[a.key] ?? 0) ||
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
      );
    }
    return matches;
  }, [filterPool, tokens, filter, mealStats]);

  const hasQuery = query.trim().length > 0;
  const showNoMatchCard = hasQuery && results.length === 0;
  const emptyLibrary = entries.length === 0;

  const recentItems = useMemo(() => {
    if (hasQuery || filter === 'recent' || emptyLibrary) return [];
    return filterPool
      .filter((e) => (mealStats.last[e.key] ?? 0) > 0)
      .sort((a, b) => (mealStats.last[b.key] ?? 0) - (mealStats.last[a.key] ?? 0))
      .slice(0, 4);
  }, [filterPool, mealStats, hasQuery, filter, emptyLibrary]);

  const frequentItems = useMemo(() => {
    if (hasQuery || emptyLibrary || filter === 'recent') return [];
    const recentKeys = new Set(recentItems.map((r) => r.key));
    return filterPool
      .filter((e) => (mealStats.count[e.key] ?? 0) > 0 && !recentKeys.has(e.key))
      .sort(
        (a, b) =>
          (mealStats.count[b.key] ?? 0) - (mealStats.count[a.key] ?? 0) ||
          a.name.localeCompare(b.name),
      )
      .slice(0, 4);
  }, [filterPool, mealStats, recentItems, hasQuery, emptyLibrary, filter]);

  const allItems = useMemo(() => {
    if (hasQuery || filter === 'recent' || emptyLibrary) return [];
    const shown = new Set([...recentItems, ...frequentItems].map((e) => e.key));
    return filterPool.filter((e) => !shown.has(e.key));
  }, [filterPool, hasQuery, filter, recentItems, frequentItems, emptyLibrary]);

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const addGroup = (group: string, label: string, items: SearchItem[]) => {
      if (items.length === 0) return;
      out.push({ type: 'label', key: `label-${group}`, label });
      items.forEach((item, index) => {
        out.push({
          type: 'item',
          key: `${group}:${item.key}`,
          item,
          first: index === 0,
          last: index === items.length - 1,
        });
      });
    };

    if (hasQuery) {
      if (!showNoMatchCard) {
        addGroup(
          'results',
          `${results.length} match${results.length === 1 ? '' : 'es'}`,
          results,
        );
      }
    } else if (!emptyLibrary && filter === 'recent') {
      if (results.length > 0) {
        addGroup('recent-filter', 'Recent · logged before', results);
      } else {
        out.push({ type: 'card', key: 'card-empty-recent', kind: 'empty-recent' });
      }
    } else if (!emptyLibrary && filter !== 'recent') {
      addGroup('recent', `Recent${context === 'log' ? ` for ${MEAL_NAMES[meal]}` : ''}`, recentItems);
      addGroup('frequent', `Frequent${context === 'log' ? ` for ${MEAL_NAMES[meal]}` : ''}`, frequentItems);
      if (allItems.length > 0) {
        addGroup(
          'all',
          recentItems.length > 0 || frequentItems.length > 0 ? 'All foods & recipes' : 'Foods & recipes',
          allItems,
        );
      }
    }

    if (emptyLibrary) {
      out.push({ type: 'card', key: 'card-empty-library', kind: 'empty-library' });
    }
    if (showNoMatchCard) {
      out.push({ type: 'card', key: 'card-no-match', kind: 'no-match' });
    }
    return out;
  }, [
    hasQuery,
    showNoMatchCard,
    results,
    emptyLibrary,
    filter,
    context,
    meal,
    recentItems,
    frequentItems,
    allItems,
  ]);

  const openItem = useCallback(
    (item: LibraryItem) => {
      setSelectedItem({ kind: item.kind, id: item.id, date, meal });
    },
    [date, meal],
  );

  const closeLogSheet = useCallback(() => {
    setSelectedItem(null);
  }, []);

  const finishLogSheet = useCallback(() => {
    setSelectedItem(null);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);

  const createFood = () => {
    router.push({
      pathname: '/newfood',
      params: { name: query.trim(), log: '1', date, meal, origin: 'search' },
    } as never);
  };

  const buildRecipe = () => {
    startNew();
    router.push('/recipe');
  };

  const filterOptions: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'foods', label: 'Foods' },
    { value: 'recipes', label: 'Recipes' },
    { value: 'recent', label: 'Recent' },
  ];

  const renderRow = ({ item: row }: ListRenderItemInfo<Row>) => {
    if (row.type === 'label') {
      return (
        <View style={styles.sectionLabelWrap}>
          <Text style={styles.sectionLabel}>{row.label}</Text>
        </View>
      );
    }
    if (row.type === 'item') {
      return <ItemRow item={row.item} first={row.first} last={row.last} onPress={openItem} />;
    }
    if (row.kind === 'empty-recent') {
      return (
        <View style={[styles.card, styles.standaloneCard]}>
          <Text style={{ fontSize: 15 }}>Nothing logged yet</Text>
          <Text style={{ fontSize: 13, color: C.ink2, marginTop: 4 }}>
            Log a food once and it will appear here first next time.
          </Text>
        </View>
      );
    }
    if (row.kind === 'empty-library') {
      return (
        <View style={[styles.card, styles.standaloneCard, { gap: 8 }]}>
          <Text style={{ fontSize: 19 }}>Your food library is empty</Text>
          <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>
            Add a food you eat, or import a CSV to get started.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Create food"
              android_ripple={{ color: C.rippleLight }}
              onPress={() => {
                haptics.tap();
                router.push({ pathname: '/newfood', params: { origin: 'search' } } as never);
              }}
              style={[styles.smallBtn, { backgroundColor: C.ink1 }]}
            >
              <Text style={{ fontSize: 15, fontWeight: '500', color: C.inkInverse }}>Create food</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Import CSV"
              android_ripple={{ color: C.rippleDark }}
              onPress={() => {
                haptics.tap();
                router.push('/import');
              }}
              style={[styles.smallBtn, { backgroundColor: C.bgSunken }]}
            >
              <Text style={{ fontSize: 15, fontWeight: '500' }}>Import CSV</Text>
            </Pressable>
          </View>
        </View>
      );
    }
    return (
      <View style={[styles.card, styles.standaloneCard, { gap: 6 }]}>
        <Text style={{ fontSize: 20 }}>{`No “${query.trim()}” yet`}</Text>
        <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>
          Add it once and it will show up here every time. You will come straight back to log it.
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create food"
            android_ripple={{ color: C.rippleLight }}
            onPress={() => {
              haptics.tap();
              createFood();
            }}
            style={[styles.smallBtn, { backgroundColor: C.ink1 }]}
          >
            <Text style={{ fontSize: 15, fontWeight: '500', color: C.inkInverse }}>Create food</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Build recipe"
            android_ripple={{ color: C.rippleDark }}
            onPress={() => {
              haptics.tap();
              buildRecipe();
            }}
            style={[styles.smallBtn, { backgroundColor: C.bgSunken }]}
          >
            <Text style={{ fontSize: 15, fontWeight: '500' }}>Build recipe</Text>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <View
        style={[styles.root, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}
        accessibilityElementsHidden={hideA11y}
        importantForAccessibility={hideA11y ? 'no-hide-descendants' : 'auto'}
      >
      <View style={styles.headerRow}>
        <BackButton label="Close" />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>
          {context === 'ingredient' ? 'Add ingredient' : 'Add food'}
        </Text>
      </View>

      {context === 'log' ? (
        <View style={{ marginBottom: 10 }}>
          <MealChips value={meal} onChange={setMeal} accessibilityLabel="Choose meal" />
        </View>
      ) : null}

      <View style={styles.searchBar}>
        <Icon name="search" size={20} color={C.ink2} strokeWidth={1.8} />
        <TextInput
          accessibilityLabel="Search your foods and recipes"
          value={query}
          onChangeText={setQuery}
          placeholder="Search foods and recipes"
          placeholderTextColor={C.placeholder}
          style={styles.searchInput}
          autoCorrect={false}
          autoCapitalize="none"
          autoFocus
          maxFontSizeMultiplier={1.3}
        />
        {query.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => {
              haptics.tap();
              setQuery('');
            }}
            style={styles.clearBtn}
          >
            <Icon name="close" size={14} color={C.ink1} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      <FlatList
        data={rows}
        renderItem={renderRow}
        keyExtractor={(row) => row.key}
        ListHeaderComponent={
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingRight: 8 }}
            accessibilityRole="tablist"
            accessibilityLabel="Show"
            style={{ flexGrow: 0 }}
          >
            {filterOptions.map((opt) => {
              const active = filter === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  accessibilityRole="button"
                  accessibilityLabel={opt.label}
                  accessibilityState={{ selected: active }}
                  android_ripple={{ color: active ? C.rippleLight : C.rippleDark }}
                  onPress={() => {
                    if (!active) {
                      haptics.segmentTick();
                      setFilter(opt.value);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.filterPill,
                    { backgroundColor: active ? C.ink1 : C.bgCard },
                    pressed && !active && { opacity: 0.75 },
                  ]}
                >
                  <Text style={{ fontSize: 14, color: active ? C.inkInverse : C.ink1 }}>{opt.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        }
        contentContainerStyle={{ paddingTop: 12, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={7}
        style={{ marginTop: 0, flex: 1 }}
      />

      </View>

      {selectedItem ? (
        <LogSheet
          key={`${selectedItem.kind}:${selectedItem.id}`}
          itemType={selectedItem.kind}
          itemId={selectedItem.id}
          date={selectedItem.date}
          meal={selectedItem.meal}
          ingredientMode={context === 'ingredient'}
          animateIn
          onClose={closeLogSheet}
          onDone={finishLogSheet}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
    paddingHorizontal: 16,
  },
  headerRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  searchBar: {
    height: 54,
    backgroundColor: C.bgCard,
    borderRadius: 27,
    paddingLeft: 18,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 17,
    color: C.ink1,
    paddingVertical: 0,
  },
  clearBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPill: {
    height: 38,
    paddingHorizontal: 15,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  sectionLabelWrap: {
    marginLeft: 4,
    marginTop: 12,
    marginBottom: 8,
  },
  sectionLabel: {
    fontSize: 12,
    color: C.ink2,
  },
  row: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 18,
    paddingRight: 8,
  },
  rowCard: {
    backgroundColor: C.bgCard,
  },
  rowFirst: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
  },
  rowLast: {
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
  },
  rowLine: {
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  tag: {
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 10,
    backgroundColor: C.bgTrack,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    padding: 20,
  },
  standaloneCard: {
    marginTop: 12,
  },
  smallBtn: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
