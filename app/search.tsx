import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { OptionSheet } from '@/components/OptionSheet';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useRecipeDraft } from '@/state/RecipeDraft';
import * as haptics from '@/lib/haptics';
import {
  kcalLabel,
  listUnitsLabel,
  rankSearchResults,
  type LibraryItem,
  type LibraryKind,
} from '@/lib/foods';
import { foodToLibraryItem } from '@/lib/foods';
import { recipeToLibraryItem } from '@/lib/recipes';
import { MEAL_NAMES, MEAL_ORDER, todayKey, isValidDateKey, type Meal } from '@/lib/dates';
import { listFoods, listLogs, listRecipes } from '@/db/repo';

type Filter = 'all' | 'foods' | 'recipes' | 'recent';

interface SearchItem extends LibraryItem {
  key: string;
  lastLogged: number;
}

function defaultMeal(): Meal {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 19) return 'snacks';
  return 'dinner';
}

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string; meal?: string; context?: string }>();
  const context = params.context === 'ingredient' ? 'ingredient' : 'log';
  const date = typeof params.date === 'string' && isValidDateKey(params.date) ? params.date : todayKey();
  const [meal, setMeal] = useState<Meal>(
    MEAL_ORDER.includes(params.meal as Meal) ? (params.meal as Meal) : defaultMeal(),
  );
  const [mealSheetOpen, setMealSheetOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [foods, setFoods] = useState<LibraryItem[]>([]);
  const [recipes, setRecipes] = useState<LibraryItem[]>([]);
  const [lastLogged, setLastLogged] = useState<Record<string, number>>({});
  const { startNew } = useRecipeDraft();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      Promise.all([listFoods(), listRecipes(), listLogs()]).then(([f, r, logs]) => {
        if (!active) return;
        setFoods(f.map(foodToLibraryItem));
        setRecipes(r.map(recipeToLibraryItem));
        const map: Record<string, number> = {};
        logs.forEach((l, idx) => {
          if (l.itemId !== null && l.itemId !== undefined) {
            const key = `${l.itemType}:${l.itemId}`;
            map[key] = idx + 1;
          }
        });
        setLastLogged(map);
      }).catch(() => {});
      return () => {
        active = false;
      };
    }, []),
  );

  const entries: SearchItem[] = useMemo(() => {
    const list: SearchItem[] = [...foods, ...recipes].map((it) => {
      const key = `${it.kind}:${it.id}`;
      return { ...it, key, lastLogged: lastLogged[key] ?? 0 };
    });
    return list;
  }, [foods, recipes, lastLogged]);

  const results = useMemo(() => {
    let pool = entries;
    if (filter === 'foods') pool = pool.filter((e) => e.kind === 'food');
    if (filter === 'recipes') pool = pool.filter((e) => e.kind === 'recipe');
    if (filter === 'recent') pool = pool.filter((e) => e.lastLogged > 0);
    return rankSearchResults(pool, query);
  }, [entries, filter, query]);

  const hasQuery = query.trim().length > 0;
  const showNoMatchCard = hasQuery && results.length === 0;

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
    <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton label="Close" />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>{context === 'ingredient' ? 'Add ingredient' : 'Add to'}</Text>
        {context === 'log' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Meal ${MEAL_NAMES[meal]}, tap to change`}
            onPress={() => setMealSheetOpen(true)}
            style={styles.mealChip}
          >
            <Text style={{ fontSize: 14, color: C.inkInverse }}>{MEAL_NAMES[meal]}</Text>
            <Icon name="chevronDown" size={14} color={C.inkInverse} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={{ gap: 12, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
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
            autoFocus={false}
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setQuery('')}
              style={styles.clearBtn}
            >
              <Icon name="close" size={14} color={C.ink1} strokeWidth={2.2} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingRight: 8 }}
          accessibilityRole="tablist"
          accessibilityLabel="Show"
        >
          {filterOptions.map((opt) => {
            const active = filter === opt.value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                accessibilityLabel={opt.label}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (!active) {
                    haptics.segmentTick();
                    setFilter(opt.value);
                  }
                }}
                style={[styles.filterPill, { backgroundColor: active ? C.ink1 : C.bgCard }]}
              >
                <Text style={{ fontSize: 14, color: active ? C.inkInverse : C.ink1 }}>{opt.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!showNoMatchCard ? (
          <>
            <Text style={{ fontSize: 12, color: C.ink2, marginLeft: 4, marginBottom: -4 }}>
              {hasQuery
                ? `${results.length} close match${results.length === 1 ? '' : 'es'}`
                : `Recent and frequent${context === 'log' ? ` for ${MEAL_NAMES[meal]}` : ''}`}
            </Text>
            <View style={styles.listCard}>
              {results.length === 0 ? (
                <Text style={{ paddingVertical: 20, fontSize: 14, color: C.ink2, textAlign: 'center' }}>
                  No foods or recipes yet
                </Text>
              ) : (
                results.map((item, i) => (
                  <Pressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, ${item.source}, ${kcalLabel(item)}`}
                    android_ripple={{ color: C.rippleDark }}
                    onPress={() => openItem(item)}
                    style={[styles.row, i < results.length - 1 && styles.rowLine]}
                  >
                    <View style={{ flex: 1, gap: 4 }}>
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
                    <Text style={{ fontSize: 14, color: C.ink2 }}>{kcalLabel(item)}</Text>
                    <Icon name="chevronRight" size={18} color={C.ink1} />
                  </Pressable>
                ))
              )}
            </View>
          </>
        ) : null}

        {showNoMatchCard ? (
          <View style={[styles.card, { gap: 6 }]}>
            <Text style={{ fontSize: 20 }}>{`No “${query.trim()}” yet`}</Text>
            <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>
              Add it once and it&apos;ll show up here every time. You&apos;ll come straight back to log it.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create food"
                onPress={createFood}
                style={[styles.smallBtn, { backgroundColor: C.ink1 }]}
              >
                <Text style={{ fontSize: 15, fontWeight: '500', color: C.inkInverse }}>Create food</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Build recipe"
                onPress={buildRecipe}
                style={[styles.smallBtn, { backgroundColor: C.bgSunken }]}
              >
                <Text style={{ fontSize: 15, fontWeight: '500' }}>Build recipe</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <View style={styles.rulesCard}>
          <Text style={{ fontSize: 14 }}>Search rules</Text>
          <Text style={{ fontSize: 13, color: C.ink2, lineHeight: 19 }}>
            Matches any word, ignores case and accents. Recently logged first, then name. With an empty query this
            screen shows Recent and Frequent for the chosen meal.
          </Text>
        </View>
      </ScrollView>
      <OptionSheet
        visible={mealSheetOpen}
        title="Add to meal"
        options={MEAL_ORDER.map((m) => ({ value: m, label: MEAL_NAMES[m] }))}
        selected={meal}
        onSelect={(v) => {
          const next = v as Meal;
          if (next !== meal) {
            haptics.segmentTick();
            setMeal(next);
          }
        }}
        onClose={() => setMealSheetOpen(false)}
      />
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
    marginBottom: 12,
  },
  mealChip: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: C.ink1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  searchBar: {
    height: 56,
    backgroundColor: C.bgCard,
    borderRadius: 28,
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
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPill: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listCard: {
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingLeft: 20,
    paddingRight: 8,
  },
  row: {
    minHeight: 66,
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
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rulesCard: {
    marginTop: 8,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingVertical: 14,
    paddingHorizontal: 18,
    gap: 4,
  },
});
