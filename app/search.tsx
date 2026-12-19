import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { MealChips } from '@/components/MealChips';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useRecipeDraft } from '@/state/RecipeDraft';
import { useOverlay } from '@/state/Overlay';
import * as haptics from '@/lib/haptics';
import { foodIcon } from '@/lib/foodIcons';
import {
  kcalLabel,
  listUnitsLabel,
  matchesQuery,
  type LibraryItem,
} from '@/lib/foods';
import { foodToLibraryItem } from '@/lib/foods';
import { recipeToLibraryItem } from '@/lib/recipes';
import { MEAL_NAMES, MEAL_ORDER, todayKey, isValidDateKey, type Meal } from '@/lib/dates';
import { listFoods, listLogs, listRecipes } from '@/db/repo';
import type { LogEntry } from '@/lib/logs';

type Filter = 'all' | 'foods' | 'recipes' | 'recent';

interface SearchItem extends LibraryItem {
  key: string;
}

function defaultMeal(): Meal {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 19) return 'snacks';
  return 'dinner';
}

function ItemRow({
  item,
  last,
  onPress,
}: {
  item: SearchItem;
  last: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${item.source}, ${kcalLabel(item)}`}
      android_ripple={{ color: C.rippleDark }}
      onPress={() => {
        haptics.tap();
        onPress();
      }}
      style={[styles.row, !last && styles.rowLine]}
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
}

export default function SearchScreen() {
  const isFocused = useIsFocused();
  const { sheetOpen } = useOverlay();
  const hideA11y = !isFocused || sheetOpen;
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string; meal?: string; context?: string }>();
  const context = params.context === 'ingredient' ? 'ingredient' : 'log';
  const date = typeof params.date === 'string' && isValidDateKey(params.date) ? params.date : todayKey();
  const [meal, setMeal] = useState<Meal>(
    MEAL_ORDER.includes(params.meal as Meal) ? (params.meal as Meal) : defaultMeal(),
  );
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [foods, setFoods] = useState<LibraryItem[]>([]);
  const [recipes, setRecipes] = useState<LibraryItem[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const { startNew } = useRecipeDraft();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      Promise.all([listFoods(), listRecipes(), listLogs()])
        .then(([f, r, l]) => {
          if (!active) return;
          setFoods(f.map(foodToLibraryItem));
          setRecipes(r.map(recipeToLibraryItem));
          setLogs(l);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, []),
  );

  const entries: SearchItem[] = useMemo(
    () =>
      [...foods, ...recipes].map((it) => ({
        ...it,
        key: `${it.kind}:${it.id}`,
      })),
    [foods, recipes],
  );

  const mealStats = useMemo(() => {
    const last: Record<string, number> = {};
    const count: Record<string, number> = {};
    logs.forEach((l, idx) => {
      if (l.itemId === null || l.itemId === undefined) return;
      const key = `${l.itemType}:${l.itemId}`;
      if (l.meal === meal) last[key] = idx + 1;
      count[key] = (count[key] ?? 0) + 1;
    });
    return { last, count };
  }, [logs, meal]);

  const filterPool = useMemo(() => {
    let pool = entries;
    if (filter === 'foods') pool = pool.filter((e) => e.kind === 'food');
    if (filter === 'recipes') pool = pool.filter((e) => e.kind === 'recipe');
    return pool;
  }, [entries, filter]);

  const results = useMemo(() => {
    const matches = filterPool.filter(
      (e) => matchesQuery(e.name, query) && (filter !== 'recent' || (mealStats.last[e.key] ?? 0) > 0),
    );
    return matches.sort((a, b) => {
      if (filter === 'recent') {
        const diff = (mealStats.last[b.key] ?? 0) - (mealStats.last[a.key] ?? 0);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  }, [filterPool, query, filter, mealStats]);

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
    if (hasQuery || emptyLibrary) return [];
    const recentKeys = new Set(recentItems.map((r) => r.key));
    return filterPool
      .filter((e) => (mealStats.count[e.key] ?? 0) > 0 && !recentKeys.has(e.key))
      .sort((a, b) => (mealStats.count[b.key] ?? 0) - (mealStats.count[a.key] ?? 0) || a.name.localeCompare(b.name))
      .slice(0, 4);
  }, [filterPool, mealStats, recentItems, hasQuery, emptyLibrary]);

  const allItems = useMemo(() => {
    if (hasQuery || filter === 'recent') return [];
    const shown = new Set([...recentItems, ...frequentItems].map((e) => e.key));
    return filterPool
      .filter((e) => !shown.has(e.key))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [filterPool, hasQuery, filter, recentItems, frequentItems]);

  const openItem = (item: LibraryItem) => {
    const base = context === 'ingredient' ? { context: 'ingredient' as const } : { date, meal };
    router.push({
      pathname: '/log',
      params: { itemType: item.kind, id: String(item.id), ...base },
    } as never);
  };

  const createFood = () => {
    router.push({
      pathname: '/newfood',
      params: { name: query.trim(), log: '1', date, meal },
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

  return (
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

      <ScrollView
        contentContainerStyle={{ gap: 12, paddingTop: 12, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={{ marginTop: 0 }}
      >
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

        {hasQuery && !showNoMatchCard ? (
          <>
            <Text style={styles.sectionLabel}>
              {`${results.length} match${results.length === 1 ? '' : 'es'}`}
            </Text>
            <View style={styles.listCard}>
              {results.map((item, i) => (
                <ItemRow key={item.key} item={item} last={i === results.length - 1} onPress={() => openItem(item)} />
              ))}
            </View>
          </>
        ) : null}

        {!hasQuery && !emptyLibrary && filter === 'recent' ? (
          <>
            <Text style={styles.sectionLabel}>
              {`Recent${results.length > 0 ? ' · logged before' : ''}`}
            </Text>
            {results.length > 0 ? (
              <View style={styles.listCard}>
                {results.map((item, i) => (
                  <ItemRow key={item.key} item={item} last={i === results.length - 1} onPress={() => openItem(item)} />
                ))}
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={{ fontSize: 15 }}>Nothing logged yet</Text>
                <Text style={{ fontSize: 13, color: C.ink2, marginTop: 4 }}>
                  Log a food once and it will appear here first next time.
                </Text>
              </View>
            )}
          </>
        ) : null}

        {!hasQuery && !emptyLibrary && filter !== 'recent' ? (
          <>
            {recentItems.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>
                  {`Recent${context === 'log' ? ` for ${MEAL_NAMES[meal]}` : ''}`}
                </Text>
                <View style={styles.listCard}>
                  {recentItems.map((item, i) => (
                    <ItemRow key={item.key} item={item} last={i === recentItems.length - 1} onPress={() => openItem(item)} />
                  ))}
                </View>
              </>
            ) : null}

            {frequentItems.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>
                  {`Frequent${context === 'log' ? ` for ${MEAL_NAMES[meal]}` : ''}`}
                </Text>
                <View style={styles.listCard}>
                  {frequentItems.map((item, i) => (
                    <ItemRow key={item.key} item={item} last={i === frequentItems.length - 1} onPress={() => openItem(item)} />
                  ))}
                </View>
              </>
            ) : null}

            {allItems.length > 0 ? (
              <>
                <Text style={styles.sectionLabel}>
                  {recentItems.length > 0 || frequentItems.length > 0 ? 'All foods & recipes' : 'Foods & recipes'}
                </Text>
                <View style={styles.listCard}>
                  {allItems.map((item, i) => (
                    <ItemRow key={item.key} item={item} last={i === allItems.length - 1} onPress={() => openItem(item)} />
                  ))}
                </View>
              </>
            ) : null}
          </>
        ) : null}

        {emptyLibrary ? (
          <View style={[styles.card, { gap: 8 }]}>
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
                  router.push('/newfood');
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
        ) : null}

        {showNoMatchCard ? (
          <View style={[styles.card, { gap: 6 }]}>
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
  sectionLabel: {
    fontSize: 12,
    color: C.ink2,
    marginLeft: 4,
    marginBottom: -4,
  },
  listCard: {
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingLeft: 18,
    paddingRight: 8,
    overflow: 'hidden',
  },
  row: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  smallBtn: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
