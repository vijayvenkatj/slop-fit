import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dock } from '@/components/Dock';
import { Segmented } from '@/components/Segmented';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { useRecipeDraft } from '@/state/RecipeDraft';
import * as haptics from '@/lib/haptics';
import { onDataChanged } from '@/state/dataEvents';
import { useTabBack } from '@/hooks/useTabBack';
import { exportFoodsCSV } from '@/lib/csv';
import { kcalLabel, listUnitsLabel, matchesQuery, type LibraryItem } from '@/lib/foods';
import { foodToLibraryItem } from '@/lib/foods';
import { recipeToLibraryItem } from '@/lib/recipes';
import { shareTextFile } from '@/lib/files';
import { listFoods, listRecipes } from '@/db/repo';

export default function FoodsScreen() {
  useTabBack();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'foods' | 'recipes'>(params.tab === 'recipes' ? 'recipes' : 'foods');
  const [foods, setFoods] = useState<LibraryItem[]>([]);
  const [recipes, setRecipes] = useState<LibraryItem[]>([]);
  const [query, setQuery] = useState('');
  const [exporting, setExporting] = useState(false);
  const { showToast } = useToast();
  const { startNew } = useRecipeDraft();

  const load = useCallback(async () => {
    const [f, r] = await Promise.all([listFoods(), listRecipes()]);
    setFoods(f.map(foodToLibraryItem));
    setRecipes(r.map(recipeToLibraryItem));
  }, []);

  useEffect(() => onDataChanged(() => load().catch(() => {})), [load]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const active = tab === 'foods' ? foods : recipes;
  const filtered = useMemo(() => active.filter((it) => matchesQuery(it.name, query)), [active, query]);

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

  const onPressItem = (item: LibraryItem) => {
    if (item.kind === 'food') {
      router.push({ pathname: '/newfood', params: { id: String(item.id) } } as never);
    } else {
      router.push({ pathname: '/recipe', params: { id: String(item.id) } } as never);
    }
  };

  const onNew = () => {
    if (tab === 'foods') {
      router.push('/newfood');
    } else {
      startNew();
      router.push('/recipe');
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView
        style={{ marginTop: insets.top }}
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: 16, paddingBottom: 96 + insets.bottom },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerRow}>
          <Text style={styles.title}>Foods</Text>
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
            <Text style={{ fontSize: 14, color: C.inkInverse }}>{tab === 'foods' ? 'New food' : 'New recipe'}</Text>
          </Pressable>
        </View>

        <Segmented
          accessibilityLabel="Library"
          value={tab}
          onChange={setTab}
          options={[
            { label: `Foods · ${foods.length}`, value: 'foods' },
            { label: `Recipes · ${recipes.length}`, value: 'recipes' },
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

        <View style={styles.listCard}>
          {filtered.length === 0 ? (
            <Text style={{ paddingVertical: 24, fontSize: 15, color: C.ink2, textAlign: 'center' }}>
              {query.trim()
                ? `No matches for “${query.trim()}”`
                : tab === 'foods'
                  ? 'No foods yet. Create one or import a CSV.'
                  : 'No recipes yet. Build one from your foods.'}
            </Text>
          ) : (
            filtered.map((item, i) => (
              <Pressable
                key={`${item.kind}-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${item.source}, ${kcalLabel(item)}`}
                android_ripple={{ color: C.rippleDark }}
                onPress={() => {
                  haptics.tap();
                  onPressItem(item);
                }}
                style={[styles.row, i < filtered.length - 1 && styles.rowLine]}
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
            ))
          )}
        </View>

        <View style={styles.footerRow}>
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
      </ScrollView>
      <Dock active="foods" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  scroll: {
    paddingHorizontal: 16,
    gap: 12,
  },
  headerRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 26,
    letterSpacing: -0.5,
  },
  newBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: C.ink1,
    flexDirection: 'row',
    alignItems: 'center',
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
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingLeft: 20,
    paddingRight: 8,
  },
  row: {
    minHeight: 64,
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
  footerRow: {
    flexDirection: 'row',
    gap: 8,
  },
  footerBtn: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    backgroundColor: C.bgCard,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
