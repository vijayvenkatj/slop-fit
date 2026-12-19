import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { OptionSheet } from '@/components/OptionSheet';
import { NumberPad } from '@/components/NumberPad';
import { TickBar } from '@/components/TickBar';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { useRecipeDraft } from '@/state/RecipeDraft';
import { setLogPulse } from '@/state/logPulse';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import {
  convertToGrams,
  displayUnitNames,
  normalizeUnitName,
  resolveUnit,
  type UnitSource,
} from '@/lib/units';
import {
  formatAmount,
  formatGrams,
  formatKcal,
  scaleNutrients,
  scaleNutrientsBy,
  emptyNutrients,
  type Nutrients,
} from '@/lib/nutrition';
import { MEAL_NAMES, MEAL_ORDER, isValidDateKey, todayKey, type Meal } from '@/lib/dates';
import { itemFromFood, itemFromRecipe, computeRecipe } from '@/lib/recipes';
import { targetProgress, sumLogs } from '@/lib/analytics';
import type { LogEntry, Targets } from '@/lib/logs';
import type { Food, Recipe, RecipeItem } from '@/lib/foods';
import {
  addLog,
  deleteLog,
  getFood,
  getLog,
  getRecipe,
  getSetting,
  getTargets,
  logsByDate,
  restoreLog,
  setSetting,
  updateLog,
} from '@/db/repo';

interface SourceInfo {
  name: string;
  per100: Nutrients;
  unitSource: UnitSource;
  unitNames: string[];
  itemType: 'food' | 'recipe';
  itemId: number | null;
  recipe?: Recipe;
  food?: Food;
}

function addName(names: string[], name: string): string[] {
  if (!name) return names;
  if (names.some((n) => normalizeUnitName(n) === normalizeUnitName(name))) return names;
  return [...names, name];
}

function recipeSource(recipe: Recipe): { per100: Nutrients; unitSource: UnitSource; names: string[] } {
  const totals = computeRecipe(recipe);
  const unitSource: UnitSource = { density: null, customUnits: totals.units };
  const names: string[] = [];
  for (const u of totals.units) if (!names.includes(u.name)) names.push(u.name);
  if (!names.some((n) => normalizeUnitName(n) === 'g')) names.push('g');
  return { per100: totals.per100, unitSource, names };
}

function foodSource(food: Food): { per100: Nutrients; unitSource: UnitSource; names: string[] } {
  const unitSource: UnitSource = { density: food.density, customUnits: food.customUnits };
  return {
    per100: {
      kcal: food.kcal,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat,
      fiber: food.fiber,
      sugar: food.sugar,
      micros: food.micros,
    },
    unitSource,
    names: displayUnitNames(unitSource),
  };
}

function defaultMeal(): Meal {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 19) return 'snacks';
  return 'dinner';
}

export default function LogScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    itemType?: string;
    id?: string;
    date?: string;
    meal?: string;
    logId?: string;
    context?: string;
  }>();
  const ingredientMode = params.context === 'ingredient';
  const logId = params.logId ? Number(params.logId) : null;
  const { showToast } = useToast();
  const { draft, addItem, updateItem, setEditingIndex } = useRecipeDraft();
  const editingIngredientIndex = ingredientMode && draft.editingIndex !== null ? draft.editingIndex : null;
  const editingIngredient: RecipeItem | null =
    editingIngredientIndex !== null ? draft.items[editingIngredientIndex] ?? null : null;

  const [source, setSource] = useState<SourceInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [existingLog, setExistingLog] = useState<LogEntry | null>(null);
  const [date, setDate] = useState(
    typeof params.date === 'string' && isValidDateKey(params.date) ? params.date : todayKey(),
  );
  const [meal, setMeal] = useState<Meal>(
    MEAL_ORDER.includes(params.meal as Meal) ? (params.meal as Meal) : defaultMeal(),
  );
  const [mealSheetOpen, setMealSheetOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('g');
  const [blockedHint, setBlockedHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [beforeKcal, setBeforeKcal] = useState(0);

  // Load the item being logged/edited and the day total before this entry.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let info: SourceInfo | null = null;
        let initAmount = '1';
        let initUnit = 'g';
        let initMeal: Meal | null = null;
        let initDate: string | null = null;
        let oldLog: LogEntry | null = null;

        if (logId) {
          oldLog = await getLog(logId);
          if (!oldLog) throw new Error('missing');
          initAmount = formatAmount(oldLog.amount);
          initUnit = oldLog.unit;
          initMeal = oldLog.meal;
          initDate = oldLog.date;
          const per100 = oldLog.grams > 0 ? scaleNutrientsBy(oldLog.nutrients, 100 / oldLog.grams) : emptyNutrients();
          let unitSource: UnitSource = { density: null, customUnits: [] };
          let names: string[] = ['g'];
          let food: Food | undefined;
          let recipe: Recipe | undefined;
          if (oldLog.itemId) {
            if (oldLog.itemType === 'recipe') {
              recipe = (await getRecipe(oldLog.itemId)) ?? undefined;
              if (recipe) {
                const rs = recipeSource(recipe);
                unitSource = rs.unitSource;
                names = rs.names;
              }
            } else {
              food = (await getFood(oldLog.itemId)) ?? undefined;
              if (food) {
                const fs = foodSource(food);
                unitSource = fs.unitSource;
                names = fs.names;
              }
            }
          }
          names = addName(names, oldLog.unit);
          info = {
            name: oldLog.name,
            per100,
            unitSource,
            unitNames: names,
            itemType: oldLog.itemType,
            itemId: oldLog.itemId,
            food,
            recipe,
          };
        } else if (editingIngredient) {
          initAmount = formatAmount(editingIngredient.amount);
          initUnit = editingIngredient.unit;
          let unitSource: UnitSource = { density: null, customUnits: [] };
          let names: string[] = ['g'];
          let food: Food | undefined;
          let recipe: Recipe | undefined;
          if (editingIngredient.itemId) {
            if (editingIngredient.itemType === 'recipe') {
              recipe = (await getRecipe(editingIngredient.itemId)) ?? undefined;
              if (recipe) {
                const rs = recipeSource(recipe);
                unitSource = rs.unitSource;
                names = rs.names;
              }
            } else {
              food = (await getFood(editingIngredient.itemId)) ?? undefined;
              if (food) {
                const fs = foodSource(food);
                unitSource = fs.unitSource;
                names = fs.names;
              }
            }
          }
          names = addName(names, editingIngredient.unit);
          info = {
            name: editingIngredient.name,
            per100: editingIngredient.per100,
            unitSource,
            unitNames: names,
            itemType: editingIngredient.itemType,
            itemId: editingIngredient.itemId,
            food,
            recipe,
          };
        } else {
          const itemType = params.itemType === 'recipe' ? 'recipe' : 'food';
          const id = params.id ? Number(params.id) : null;
          if (!id) throw new Error('missing');
          if (itemType === 'recipe') {
            const recipe = await getRecipe(id);
            if (!recipe) throw new Error('missing');
            const rs = recipeSource(recipe);
            info = {
              name: recipe.name,
              per100: rs.per100,
              unitSource: rs.unitSource,
              unitNames: rs.names,
              itemType,
              itemId: recipe.id ?? null,
              recipe,
            };
            initAmount = rs.names[0] && rs.names[0] !== 'g' ? '1' : '100';
            initUnit = rs.names[0] && rs.names[0] !== 'g' ? rs.names[0] : 'g';
          } else {
            const food = await getFood(id);
            if (!food) throw new Error('missing');
            const fs = foodSource(food);
            info = {
              name: food.name,
              per100: fs.per100,
              unitSource: fs.unitSource,
              unitNames: fs.names,
              itemType,
              itemId: food.id ?? null,
              food,
            };
            const custom = (food.customUnits ?? []).find((u) => u.name.trim() && u.grams > 0);
            initAmount = custom ? '1' : '100';
            initUnit = custom ? custom.name.trim() : 'g';
          }
        }

        const [t, dayLogs] = await Promise.all([getTargets(), logsByDate(initDate ?? date)]);
        if (!active) return;
        setSource(info);
        setAmount(initAmount);
        setUnit(initUnit);
        setExistingLog(oldLog);
        if (initMeal) setMeal(initMeal);
        if (initDate) setDate(initDate);
        setTargets(t);
        const totalNow = sumLogs(dayLogs).kcal;
        setBeforeKcal(oldLog && oldLog.date === (initDate ?? date) ? totalNow - oldLog.nutrients.kcal : totalNow);
        setLoaded(true);
      } catch {
        if (active) {
          setLoadError('That food is no longer in your library.');
          setLoaded(true);
        }
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logId, params.id, params.itemType]);

  // While editing an existing log, refresh the base total when focused.
  useFocusEffect(
    useCallback(() => {
      if (!existingLog) return;
      let active = true;
      logsByDate(existingLog.date)
        .then((dayLogs) => {
          if (!active) return;
          setBeforeKcal(sumLogs(dayLogs).kcal - existingLog.nutrients.kcal);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [existingLog]),
  );

  const parsedAmount = useMemo(() => {
    const n = Number(amount);
    return amount === '' ? 0 : Number.isFinite(n) ? n : 0;
  }, [amount]);

  const gramsPreview = useMemo(() => {
    if (!source) return null;
    const res = convertToGrams(source.unitSource, parsedAmount, unit);
    return res.ok ? res.grams : null;
  }, [source, parsedAmount, unit]);

  const grams = gramsPreview ?? 0;
  const nutrients = useMemo(
    () => (source && grams > 0 ? scaleNutrients(source.per100, grams) : emptyNutrients()),
    [source, grams],
  );
  const afterKcal = beforeKcal + nutrients.kcal;

  if (!loaded) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  if (loadError || !source) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
        <View style={styles.card}>
          <Text style={{ fontSize: 16 }}>{loadError ?? 'Could not load this food.'}</Text>
        </View>
      </View>
    );
  }

  const per100Kcal = source.per100.kcal;
  const unitResolutions = source.unitNames.map((u) => ({ name: u, res: resolveUnit(source.unitSource, u) }));
  const blockedUnit = unitResolutions.find((u) => !u.res.ok)?.name ?? null;

  const pressKey = (key: string) => {
    setError(null);
    setBlockedHint(null);
    if (key === '⌫') {
      setAmount((a) => a.slice(0, -1));
      return;
    }
    if (key === '.') {
      if (amount.includes('.')) return;
      setAmount((a) => (a === '' ? '0.' : `${a}.`));
      return;
    }
    setAmount((a) => {
      if (a === '0') return key;
      if (a.replace('.', '').length >= 7) return a;
      return `${a}${key}`;
    });
  };

  const clearAmount = () => setAmount('');

  const selectUnit = (u: string) => {
    const res = resolveUnit(source.unitSource, u);
    if (!res.ok) {
      haptics.reject();
      setBlockedHint(res.reason);
      return;
    }
    setBlockedHint(null);
    setError(null);
    if (normalizeUnitName(u) !== normalizeUnitName(unit)) {
      haptics.segmentTick();
      setUnit(u);
    }
  };

  const onAddIngredient = () => {
    if (!ingredientMode) return;
    if (!(parsedAmount > 0)) {
      haptics.reject();
      setError('Enter an amount more than 0');
      return;
    }
    const conv = convertToGrams(source.unitSource, parsedAmount, unit);
    if (!conv.ok) {
      haptics.reject();
      setError(conv.reason);
      return;
    }
    if (editingIngredientIndex !== null) {
      updateItem(editingIngredientIndex, { amount: parsedAmount, unit, grams: conv.grams });
    } else {
      const item =
        source.itemType === 'recipe' && source.recipe
          ? itemFromRecipe(source.recipe, parsedAmount, unit, conv.grams)
          : source.food
            ? itemFromFood(source.food, parsedAmount, unit, conv.grams)
            : null;
      if (item) {
        addItem(item);
      } else {
        addItem({
          itemType: source.itemType,
          itemId: source.itemId,
          name: source.name,
          amount: parsedAmount,
          unit,
          grams: conv.grams,
          per100: source.per100,
        });
      }
    }
    setEditingIndex(null);
    showToast({ message: `Added ${source.name}` });
    router.dismissTo('/recipe');
  };

  const saveLog = async () => {
    if (!(parsedAmount > 0)) {
      haptics.reject();
      setError('Enter an amount more than 0');
      return;
    }
    const conv = convertToGrams(source.unitSource, parsedAmount, unit);
    if (!conv.ok) {
      haptics.reject();
      setError(conv.reason);
      return;
    }
    const snapshot = scaleNutrients(source.per100, conv.grams);

    // H10: crossing kcal target for the first time today (persisted once per day).
    if (targets && targets.kcal > 0) {
      const crosses = beforeKcal < targets.kcal && afterKcal >= targets.kcal;
      if (crosses) {
        const flagKey = `crossed_${date}`;
        const already = await getSetting(flagKey, '0');
        if (already !== '1') {
          await setSetting(flagKey, '1');
          haptics.targetCrossed();
        }
      }
    }

    if (date === todayKey()) {
      const lit = targets ? targetProgress(afterKcal, targets.kcal).lit : 0;
      setLogPulse(date, lit);
    }

    if (existingLog && existingLog.id) {
      const updated: LogEntry = {
        ...existingLog,
        meal,
        amount: parsedAmount,
        unit,
        grams: conv.grams,
        nutrients: snapshot,
      };
      await updateLog(existingLog.id, updated);
      haptics.confirm();
      showToast({
        message: `Updated ${source.name} · ${formatKcal(snapshot.kcal)} kcal`,
        actionLabel: 'Undo',
        onAction: async () => {
          await updateLog(existingLog.id!, existingLog);
          notifyDataChanged();
        },
      });
      if (router.canDismiss()) router.dismissAll();
      else router.replace('/');
      return;
    }

    const entry: LogEntry = {
      date,
      meal,
      itemType: source.itemType,
      itemId: source.itemId,
      name: source.name,
      amount: parsedAmount,
      unit,
      grams: conv.grams,
      nutrients: snapshot,
    };
    const newId = await addLog(entry);
    haptics.confirm();
    showToast({
      message: `Added ${source.name} · ${formatKcal(snapshot.kcal)} kcal`,
      actionLabel: 'Undo',
      onAction: async () => {
        await deleteLog(newId);
        notifyDataChanged();
      },
    });
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/');
  };

  const onDeleteLog = async () => {
    if (!existingLog || !existingLog.id) return;
    const old = existingLog;
    await deleteLog(old.id!);
    showToast({
      message: `Deleted ${old.name}`,
      actionLabel: 'Undo',
      onAction: async () => {
        await restoreLog(old);
        notifyDataChanged();
      },
    });
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/');
  };

  const fraction = targets && targets.kcal > 0 ? afterKcal / targets.kcal : 0;
  const pct = Math.round(fraction * 100);

  const nutCells = [
    { v: formatKcal(nutrients.kcal), l: 'kcal' },
    { v: formatGrams(nutrients.protein), l: 'Protein' },
    { v: formatGrams(nutrients.carbs), l: 'Carbs' },
    { v: formatGrams(nutrients.fat), l: 'Fat' },
  ];

  const isEditing = !!existingLog;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
          <Text style={{ fontSize: 18 }} numberOfLines={1}>
            {source.name}
          </Text>
          <Text style={{ fontSize: 12, color: C.ink2 }}>{`${formatKcal(per100Kcal)} kcal per 100 g`}</Text>
        </View>
        {!ingredientMode ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Meal ${MEAL_NAMES[meal]}, tap to change`}
            onPress={() => setMealSheetOpen(true)}
            style={styles.mealChip}
          >
            <Text style={{ fontSize: 14 }}>{MEAL_NAMES[meal]}</Text>
            <Icon name="chevronDown" size={14} color={C.ink1} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 4 }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: 'center', gap: 4, paddingTop: 4 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}
            accessible
            accessibilityRole="text"
            accessibilityLabel={`Amount ${amount || '0'} ${unit}`}
          >
            <Text style={styles.bigNum}>{amount === '' ? '0' : amount}</Text>
            <Text style={styles.bigUnit}>{unit}</Text>
          </View>
          <Text style={{ fontSize: 14, color: C.ink2 }}>
            {gramsPreview !== null ? `= ${formatGrams(gramsPreview)}` : '= — g'}
          </Text>
          {error ? <Text style={{ fontSize: 13, color: C.danger }}>{error}</Text> : null}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingHorizontal: 4, flexGrow: 1, justifyContent: 'center' }}
          accessibilityRole="tablist"
          accessibilityLabel="Unit"
        >
          {unitResolutions.map(({ name: u, res }) => {
            const active = normalizeUnitName(u) === normalizeUnitName(unit);
            const blocked = !res.ok;
            return (
              <Pressable
                key={u}
                accessibilityRole="button"
                accessibilityLabel={blocked ? `${u} blocked, ${(res as { reason: string }).reason}` : u}
                accessibilityState={{ selected: active, disabled: blocked }}
                onPress={() => selectUnit(u)}
                style={[
                  styles.unitPill,
                  active && { backgroundColor: C.ink1 },
                  !active && !blocked && { backgroundColor: C.bgCard },
                  blocked && styles.unitPillBlocked,
                ]}
              >
                <Text style={{ fontSize: 15, color: active ? C.inkInverse : blocked ? C.ink2 : C.ink1 }}>{u}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {blockedHint ? (
          <View style={{ alignItems: 'center', marginTop: -4 }}>
            <Text style={{ fontSize: 12, color: C.ink2, textAlign: 'center' }}>
              {blockedHint}
              {source.food?.id ? (
                <>
                  {' · '}
                  <Text
                    accessibilityRole="link"
                    accessibilityLabel="Add density"
                    style={{ fontSize: 12, color: C.ink1, textDecorationLine: 'underline' }}
                    onPress={() =>
                      router.push({ pathname: '/newfood', params: { id: String(source.food!.id), focus: 'density' } } as never)
                    }
                  >
                    Add density
                  </Text>
                </>
              ) : null}
            </Text>
          </View>
        ) : null}

        <View style={styles.nutCard}>
          {nutCells.map((n, i) => (
            <View key={n.l} style={[styles.nutCell, i > 0 && { borderLeftWidth: 1, borderLeftColor: C.line }]}>
              <Text style={{ fontSize: 20, fontWeight: '300', letterSpacing: -0.5 }}>{n.v}</Text>
              <Text style={{ fontSize: 12, color: C.ink2 }}>{n.l}</Text>
            </View>
          ))}
        </View>

        <View style={styles.afterCard}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 13, color: C.ink2 }}>After this</Text>
            {targets && targets.kcal > 0 ? (
              <Text style={{ fontSize: 13 }}>
                {formatKcal(afterKcal)}{' '}
                <Text style={{ color: C.ink2 }}>of {formatKcal(targets.kcal)} kcal</Text>
              </Text>
            ) : (
              <Text
                accessibilityRole="link"
                accessibilityLabel="Set a target"
                onPress={() => router.push('/targets')}
                style={{ fontSize: 13, textDecorationLine: 'underline' }}
              >
                Set a target
              </Text>
            )}
          </View>
          <TickBar
            n={44}
            fraction={fraction}
            color={C.ember}
            width={318}
            height={22}
            strokeWidth={4.5}
            y1={4}
            y2={18}
            accessibilityLabel={`${pct}% of daily calories after logging`}
          />
        </View>

        {isEditing ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete log entry"
            onPress={onDeleteLog}
            style={styles.deleteBtn}
          >
            <Icon name="trash" size={16} color={C.danger} strokeWidth={1.8} />
            <Text style={{ fontSize: 15, fontWeight: '500', color: C.danger }}>Delete log entry</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <NumberPad onKey={pressKey} onDeleteLong={clearAmount} />

      <PrimaryButton
        label={
          ingredientMode
            ? 'Add ingredient'
            : isEditing
              ? `Save to ${MEAL_NAMES[meal]}`
              : `Add to ${MEAL_NAMES[meal]}`
        }
        onPress={ingredientMode ? onAddIngredient : saveLog}
        style={{ marginTop: 4 }}
      />
      {!ingredientMode ? (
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
      ) : null}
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
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
  },
  mealChip: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: C.bgCard,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bigNum: {
    fontSize: 84,
    fontWeight: '300',
    letterSpacing: -4,
    lineHeight: 86,
  },
  bigUnit: {
    fontSize: 26,
    fontWeight: '300',
    color: C.ink2,
  },
  unitPill: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitPillBlocked: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.dockIdle,
    backgroundColor: 'transparent',
  },
  nutCard: {
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingVertical: 14,
    paddingHorizontal: 6,
    flexDirection: 'row',
  },
  nutCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  afterCard: {
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingVertical: 14,
    paddingHorizontal: 18,
    gap: 8,
  },
  deleteBtn: {
    alignSelf: 'center',
    height: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    padding: 20,
  },
});
