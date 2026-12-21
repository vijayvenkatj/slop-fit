import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams, useScrollToTop } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabStyles } from '@/components/tabStyles';
import { Segmented } from '@/components/Segmented';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { useRecipeDraft } from '@/state/RecipeDraft';
import * as haptics from '@/lib/haptics';
import { onDataChanged } from '@/state/dataEvents';
import { resolveFoodsSync, resolveRecipesSync } from '@/state/libraryCache';
import { exportFoodsCSV } from '@/lib/csv';
import {
  kcalLabel,
  listUnitsLabel,
  matchesNormalized,
  queryTokens,
  searchNormalize,
  type LibraryItem,
} from '@/lib/foods';
import { shareTextFile } from '@/lib/files';
import { listFoods, listLibraryFoodsSync, listLibraryRecipesSync } from '@/db/repo';

interface LibraryRow {
  key: string;
  item: LibraryItem;
  searchName: string;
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

const FoodRow = React.memo(function FoodRow({
  row,
  first,
  last,
  onPress,
}: {
  row: LibraryRow;
  first: boolean;
  last: boolean;
  onPress: (item: LibraryItem) => void;
}) {
  const item = row.item;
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
        first && styles.rowFirst,
        last && styles.rowLast,
        !last && styles.rowLine,
      ]}
    >
      <View style={{ flex: 1, gap: 3 }}>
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
  );
});

export default function FoodsScreen() {
  const listRef = useRef<FlatList<LibraryRow>>(null);
  useScrollToTop(listRef);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'foods' | 'recipes'>(params.tab === 'recipes' ? 'recipes' : 'foods');
  const [library, setLibrary] = useState(safeResolveLibrary);
  const [query, setQuery] = useState('');
  const [exporting, setExporting] = useState(false);
  const { showToast } = useToast();
  const { startNew } = useRecipeDraft();
  const hasFocused = useRef(false);

  const reload = useCallback(() => {
    const next = safeResolveLibrary();
    setLibrary((prev) =>
      prev.foods === next.foods && prev.recipes === next.recipes ? prev : next,
    );
  }, []);

  useEffect(() => onDataChanged(reload), [reload]);

  useFocusEffect(
    useCallback(() => {
      if (!hasFocused.current) {
        hasFocused.current = true;
        return;
      }
      reload();
    }, [reload]),
  );

  useEffect(() => {
    if (params.tab !== 'foods' && params.tab !== 'recipes') return;
    setTab(params.tab);
    setQuery('');
    router.setParams({ tab: undefined });
  }, [params.tab]);

  const active = tab === 'foods' ? library.foods : library.recipes;
  const activeRows: LibraryRow[] = useMemo(
    () =>
      active.map((item) => ({
        key: `${item.kind}-${item.id}`,
        item,
        searchName: searchNormalize(item.name),
      })),
    [active],
  );
  const tokens = useMemo(() => queryTokens(query), [query]);
  const filtered = useMemo(
    () => activeRows.filter((row) => matchesNormalized(row.searchName, tokens)),
    [activeRows, tokens],
  );

  const onExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const all = await listFoods();
      const csv = exportFoodsCSV(all);
      await shareTextFile('foods-export.csv', csv, 'text/csv');
      showToast({ message: `Exported ${all.length} food${all.length === 1 ? '' : 's'}` });
    } catch {
      showToast({ message: 'Could not export foods' });
    } finally {
      setExporting(false);
    }
  };

  const onPressItem = useCallback((item: LibraryItem) => {
    if (item.kind === 'food') {
      router.push({ pathname: '/newfood', params: { id: String(item.id) } } as never);
    } else {
      router.push({ pathname: '/recipe', params: { id: String(item.id) } } as never);
    }
  }, []);

  const onNew = () => {
    if (tab === 'foods') {
      router.push('/newfood');
    } else {
      startNew();
      router.push('/recipe');
    }
  };

  const renderRow = ({ item: row, index }: ListRenderItemInfo<LibraryRow>) => (
    <FoodRow
      row={row}
      first={index === 0}
      last={index === filtered.length - 1}
      onPress={onPressItem}
    />
  );

  return (
    <View style={tabStyles.root}>
      <FlatList
        ref={listRef}
        style={{ flex: 1, marginTop: insets.top }}
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: 16, paddingBottom: 96 + insets.bottom },
        ]}
        data={filtered}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 12 }}>
            <View style={tabStyles.headerRow}>
              <Text style={tabStyles.title}>Foods</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tab === 'foods' ? 'New food' : 'New recipe'}
                onPress={() => {
                  haptics.tap();
                  onNew();
                }}
                style={styles.newBtn}
              >
                <Icon name="plus" size={16} color={C.inkInverse} strokeWidth={2.2} />
                <Text style={{ fontSize: 14, color: C.inkInverse }}>
                  {tab === 'foods' ? 'New food' : 'New recipe'}
                </Text>
              </Pressable>
            </View>

            <Segmented
              accessibilityLabel="Library"
              value={tab}
              onChange={setTab}
              options={[
                { label: `Foods · ${library.foods.length}`, value: 'foods' },
                { label: `Recipes · ${library.recipes.length}`, value: 'recipes' },
              ]}
            />

            <View style={styles.filterRow}>
              <Icon name="search" size={18} color={C.ink2} strokeWidth={1.8} />
              <TextInput
                accessibilityLabel={tab === 'foods' ? 'Filter foods' : 'Filter recipes'}
                value={query}
                onChangeText={setQuery}
                placeholder={`Filter ${active.length} ${tab === 'foods' ? 'foods' : 'recipes'}`}
                placeholderTextColor={C.placeholder}
                style={styles.filterInput}
                autoCorrect={false}
                autoCapitalize="none"
              />
              <Text style={{ fontSize: 13, color: C.ink2 }}>A–Z</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.listCard}>
            <Text style={{ paddingVertical: 24, fontSize: 15, color: C.ink2, textAlign: 'center' }}>
              {query.trim()
                ? `No matches for “${query.trim()}”`
                : tab === 'foods'
                  ? 'No foods yet. Create one or import a CSV.'
                  : 'No recipes yet. Build one from your foods.'}
            </Text>
          </View>
        }
        ListFooterComponent={
          <View style={[styles.footerRow, { marginTop: 12 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Import CSV"
              onPress={() => {
                haptics.tap();
                router.push('/import');
              }}
              style={styles.footerBtn}
            >
              <Icon name="import" size={18} color={C.ink1} strokeWidth={1.8} />
              <Text style={{ fontSize: 15 }}>Import CSV</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Export CSV"
              onPress={() => {
                haptics.tap();
                onExport();
              }}
              style={styles.footerBtn}
            >
              <Icon name="export" size={18} color={C.ink1} strokeWidth={1.8} />
              <Text style={{ fontSize: 15 }}>Export CSV</Text>
            </Pressable>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: 16,
  },
  newBtn: {
    ...tabStyles.button,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: C.ink1,
    flexDirection: 'row',
    gap: 6,
  },
  filterRow: {
    height: 52,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  filterInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    color: C.ink1,
    paddingVertical: 0,
  },
  listCard: {
    ...tabStyles.card,
    paddingLeft: 20,
    paddingRight: 8,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 20,
    paddingRight: 8,
    backgroundColor: C.bgCard,
  },
  rowFirst: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  rowLast: {
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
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
  footerRow: {
    flexDirection: 'row',
    gap: 8,
  },
  footerBtn: {
    ...tabStyles.button,
    flex: 1,
    borderRadius: 24,
    backgroundColor: C.bgCard,
    flexDirection: 'row',
    gap: 8,
  },
});
