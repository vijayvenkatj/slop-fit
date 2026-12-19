import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { FieldInput, Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { useRecipeDraft } from '@/state/RecipeDraft';
import * as haptics from '@/lib/haptics';
import { computeRecipe } from '@/lib/recipes';
import { formatAmount, formatGrams, formatGramsValue, formatKcal, parseNumberInput } from '@/lib/nutrition';
import { getRecipe, saveRecipe } from '@/db/repo';

function parsePositive(text: string): number | null {
  if (text.trim() === '') return null;
  const n = parseNumberInput(text);
  if (n === null || Number.isNaN(n) || n <= 0) return null;
  return n;
}

export default function RecipeScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const idParam = params.id ? Number(params.id) : null;
  const { draft, startNew, startEdit, setName, setCookedWeight, setPortions, removeItem, setEditingIndex, clear } =
    useRecipeDraft();
  const { showToast } = useToast();
  const [ready, setReady] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [weightError, setWeightError] = useState<string | null>(null);
  const [portionsError, setPortionsError] = useState<string | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (idParam) {
        if (draft.started && draft.recipeId === idParam) {
          if (active) setReady(true);
          return;
        }
        const recipe = await getRecipe(idParam);
        if (!active) return;
        if (recipe) startEdit(recipe);
        setReady(true);
      } else {
        if (!draft.started) startNew();
        if (active) setReady(true);
      }
    })().catch(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idParam]);

  const cookedWeight = parsePositive(draft.cookedWeight);
  const portions = parsePositive(draft.portions);
  const totals = useMemo(
    () => computeRecipe({ items: draft.items, portions, cookedWeight }),
    [draft.items, portions, cookedWeight],
  );
  const perPortion = totals.perPortion;
  const shown = perPortion ?? totals.total;
  const headerRight =
    totals.totalGrams > 0
      ? perPortion
        ? `Total ${formatKcal(totals.total.kcal)} kcal · ${Math.round(totals.per100.kcal)} per 100 g`
        : `${Math.round(totals.per100.kcal)} per 100 g`
      : '';
  const headerLeft = perPortion ? 'Per portion' : 'Total';

  const onSave = async () => {
    if (saving) return;
    const nextNameErr = !draft.name.trim() ? 'Recipe name is required' : null;
    const nextWeightErr =
      draft.cookedWeight.trim() !== '' && parsePositive(draft.cookedWeight) === null ? 'Must be more than 0' : null;
    const nextPortionsErr =
      draft.portions.trim() !== '' && parsePositive(draft.portions) === null ? 'Must be more than 0' : null;
    const nextItemsErr = draft.items.length === 0 ? 'Add at least one ingredient' : null;
    setNameError(nextNameErr);
    setWeightError(nextWeightErr);
    setPortionsError(nextPortionsErr);
    setItemsError(nextItemsErr);
    if (nextNameErr || nextWeightErr || nextPortionsErr || nextItemsErr) {
      haptics.reject();
      return;
    }
    setSaving(true);
    try {
      await saveRecipe({
        id: draft.recipeId,
        name: draft.name.trim(),
        portions,
        cookedWeight,
        items: draft.items,
      });
      const savedName = draft.name.trim();
      clear();
      haptics.confirm();
      showToast({ message: `Saved recipe ${savedName}` });
      if (router.canDismiss()) router.dismissAll();
      router.replace('/foods?tab=recipes' as never);
    } catch {
      showToast({ message: 'Could not save recipe' });
    } finally {
      setSaving(false);
    }
  };

  if (!ready) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  const macroCells = [
    { v: formatKcal(shown.kcal), l: 'kcal' },
    { v: formatGramsValue(shown.protein), l: 'Protein g' },
    { v: formatGramsValue(shown.carbs), l: 'Carbs g' },
    { v: formatGramsValue(shown.fat), l: 'Fat g' },
  ];

  const portionUnitText =
    totals.portionGrams !== null ? `portion · ${formatGrams(totals.portionGrams)}` : 'portion';

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>{draft.recipeId ? 'Edit recipe' : 'New recipe'}</Text>
      </View>

      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <FieldInput
            label="Recipe name"
            value={draft.name}
            onChangeText={(t) => {
              setName(t);
              setNameError(null);
            }}
            error={nameError}
            autoCorrect={false}
          />
          <Text style={{ fontSize: 12, color: C.ink2, marginTop: 4 }}>Ingredients · any unit each food has</Text>
          <View>
            {draft.items.length === 0 ? (
              <Text style={{ fontSize: 13, color: C.ink2, paddingVertical: 8 }}>No ingredients yet.</Text>
            ) : (
              draft.items.map((it, idx) => (
                <View key={`${it.name}-${idx}`} style={[styles.ingRow, idx < draft.items.length - 1 && styles.ingLine]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${it.name} amount`}
                    onPress={() => {
                      haptics.tap();
                      setEditingIndex(idx);
                      router.push({ pathname: '/log', params: { context: 'ingredient' } } as never);
                    }}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}
                  >
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text style={{ fontSize: 15 }} numberOfLines={1}>
                        {it.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: C.ink2 }}>
                        {formatAmount(it.amount)} {it.unit} · {formatGrams(it.grams)}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 14 }}>
                      {formatKcal((it.per100.kcal * it.grams) / 100)}{' '}
                      <Text style={{ color: C.ink2 }}>kcal</Text>
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${it.name}`}
                    onPress={() => {
                      haptics.tap();
                      removeItem(idx);
                    }}
                    style={styles.removeBtn}
                  >
                    <Icon name="close" size={14} color={C.ink2} strokeWidth={2.2} />
                  </Pressable>
                </View>
              ))
            )}
          </View>
          {itemsError ? <Text style={styles.err}>{itemsError}</Text> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add ingredient (food or recipe)"
            onPress={() => {
              haptics.tap();
              setEditingIndex(null);
              router.push({ pathname: '/search', params: { context: 'ingredient' } } as never);
            }}
            style={styles.dashBtn}
          >
            <Text style={{ fontSize: 14 }}>+ Add ingredient (food or recipe)</Text>
          </Pressable>
        </View>

        <View style={[styles.card, { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }]}>
          <FieldInput
            label="Cooked weight (g)"
            value={draft.cookedWeight}
            onChangeText={(t) => {
              setCookedWeight(t);
              setWeightError(null);
            }}
            error={weightError}
            keyboardType="decimal-pad"
            containerStyle={{ flex: 1, minWidth: 120 }}
          />
          <FieldInput
            label="Portions"
            value={draft.portions}
            onChangeText={(t) => {
              setPortions(t);
              setPortionsError(null);
            }}
            error={portionsError}
            keyboardType="decimal-pad"
            containerStyle={{ flex: 1, minWidth: 120 }}
          />
          <Text style={{ width: '100%', fontSize: 12, color: C.ink2 }}>
            Both optional. They become units: “g (cooked)” and “{portionUnitText}”.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 13, color: C.ink2 }}>{headerLeft}</Text>
            <Text style={{ fontSize: 13, color: C.ink2 }}>{headerRight || 'Add ingredients to see totals'}</Text>
          </View>
          <View style={{ flexDirection: 'row', marginTop: 4 }}>
            {macroCells.map((m, i) => (
              <View
                key={m.l}
                style={[
                  { flex: 1, gap: 2 },
                  i > 0 && { borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 12 },
                ]}
              >
                <Text style={{ fontSize: 26, fontWeight: '300', letterSpacing: -0.8 }}>{m.v}</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>{m.l}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      <PrimaryButton label="Save recipe" onPress={onSave} disabled={saving} silent />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
    paddingHorizontal: 16,
    gap: 12,
  },
  headerRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 10,
  },
  ingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ingLine: {
    borderBottomWidth: 1,
    borderBottomColor: C.line,
  },
  removeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dashBtn: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.dockIdle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  err: {
    fontSize: 12,
    color: C.danger,
  },
});
