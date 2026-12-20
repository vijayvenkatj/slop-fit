import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PrimaryButton, RoundButton } from '@/components/Buttons';
import { MealChips } from '@/components/MealChips';
import { PopValue } from '@/components/motion';
import { NumberPad } from '@/components/NumberPad';
import { TickBar } from '@/components/TickBar';
import { Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { useRecipeDraft } from '@/state/RecipeDraft';
import { setLogPulse } from '@/state/logPulse';
import { notifyDataChanged } from '@/state/dataEvents';
import { useOverlay } from '@/state/Overlay';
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

function quickLabel(n: number, unit: string, isGrams: boolean): string {
  if (isGrams) return `${n} g`;
  if (n === 0.5) return '½';
  if (n === 1.5) return '1½';
  return String(n);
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
  const { setSheetOpen } = useOverlay();
  useEffect(() => {
    setSheetOpen(true);
    return () => setSheetOpen(false);
  }, [setSheetOpen]);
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
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('g');
  const [blockedHint, setBlockedHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [beforeKcal, setBeforeKcal] = useState(0);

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

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  if (!loaded) {
    return (
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessible={false}
          importantForAccessibility="no"
        />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <RoundButton icon="close" label="Close" onPress={close} />
          </View>
        </View>
      </View>
    );
  }

  if (loadError || !source) {
    return (
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessible={false}
          importantForAccessibility="no"
        />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <RoundButton icon="close" label="Close" onPress={close} />
            <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Log food</Text>
          </View>
          <View style={{ padding: 16 }}>
            <Text style={{ fontSize: 15 }}>{loadError ?? 'Could not load this food.'}</Text>
          </View>
        </View>
      </View>
    );
  }

  const per100Kcal = source.per100.kcal;
  const unitResolutions = source.unitNames.map((u) => ({ name: u, res: resolveUnit(source.unitSource, u) }));
  const isGrams = normalizeUnitName(unit) === 'g';
  const quickValues = isGrams ? [50, 100, 150, 200] : [0.5, 1, 1.5, 2];
  const isEditing = !!existingLog;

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

  const stepAmount = (delta: number) => {
    const step = isGrams ? 10 : 1;
    const next = Math.max(0, Math.round((parsedAmount + delta * step) * 100) / 100);
    setAmount(formatAmount(next));
    setError(null);
    setBlockedHint(null);
  };

  const pickAmount = (value: number) => {
    haptics.segmentTick();
    setAmount(formatAmount(value));
    setError(null);
    setBlockedHint(null);
  };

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
      const previousGrams = convertToGrams(source.unitSource, parsedAmount, unit);
      if (previousGrams.ok && parsedAmount > 0) {
        const nextAmount = previousGrams.grams / res.gramsPerUnit;
        setAmount(formatAmount(Math.round(nextAmount * 100) / 100));
      }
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
      if (item) addItem(item);
      else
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
    setEditingIndex(null);
    haptics.confirm();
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

    let crossedTarget = false;
    if (targets && targets.kcal > 0) {
      const crosses = beforeKcal < targets.kcal && afterKcal >= targets.kcal;
      if (crosses) {
        const flagKey = `crossed_${date}`;
        const already = await getSetting(flagKey, '0');
        if (already !== '1') {
          await setSetting(flagKey, '1');
          haptics.targetCrossed();
          crossedTarget = true;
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
      if (!crossedTarget) haptics.confirm();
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
    if (!crossedTarget) haptics.confirm();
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
    if (!existingLog) return;
    const old = existingLog;
    const oldId = old.id;
    if (oldId === undefined) return;
    await deleteLog(oldId);
    haptics.tap();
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
  const ctaLabel = ingredientMode
    ? 'Add ingredient'
    : isEditing
      ? `Save to ${MEAL_NAMES[meal]}`
      : `Add to ${MEAL_NAMES[meal]}`;

  const nutCells = [
    { v: formatKcal(nutrients.kcal), l: 'kcal' },
    { v: formatGrams(nutrients.protein), l: 'Protein' },
    { v: formatGrams(nutrients.carbs), l: 'Carbs' },
    { v: formatGrams(nutrients.fat), l: 'Fat' },
  ];

  return (
    <View style={styles.overlay}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={close}
        accessible={false}
        importantForAccessibility="no"
      />
      <View
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 10) + 8 }]}
        accessibilityViewIsModal
      >
        <View style={styles.handle} />
        <View style={styles.headerRow}>
          <RoundButton icon="close" label="Close" onPress={close} />
          <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
            <Text style={{ fontSize: 18 }} numberOfLines={1}>
              {source.name}
            </Text>
            <Text style={{ fontSize: 12, color: C.ink2 }}>{`${formatKcal(per100Kcal)} kcal per 100 g`}</Text>
          </View>
          {isEditing ? (
            <RoundButton icon="bin" label="Delete log entry" onPress={onDeleteLog} />
          ) : null}
        </View>

        <ScrollView
          style={{ flexShrink: 1 }}
          contentContainerStyle={{ gap: 10, paddingTop: 8, paddingBottom: 4 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {!ingredientMode ? (
            <MealChips value={meal} onChange={setMeal} compact accessibilityLabel="Choose meal" />
          ) : null}

          <View style={{ alignItems: 'center', gap: 2, paddingTop: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <RoundButton
                icon="minus"
                label="Decrease amount"
                size={44}
                bg={C.bgCard}
                onPress={() => stepAmount(-1)}
                iconSize={18}
                strokeWidth={2}
              />
              <PopValue
                value={amount}
                style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}
                accessible
                accessibilityRole="text"
                accessibilityLabel={`Amount ${amount || '0'} ${unit}`}
              >
                <Text style={styles.bigNum}>{amount === '' ? '0' : amount}</Text>
                <Text style={styles.bigUnit}>{unit}</Text>
              </PopValue>
              <RoundButton
                icon="plus"
                label="Increase amount"
                size={44}
                bg={C.bgCard}
                onPress={() => stepAmount(1)}
                iconSize={18}
                strokeWidth={2}
              />
            </View>
            <Text style={{ fontSize: 13, color: C.ink2 }}>
              {gramsPreview !== null ? `= ${formatGrams(gramsPreview)}` : '= — g'}
            </Text>
            {error ? <Text style={{ fontSize: 12, color: C.danger }}>{error}</Text> : null}
          </View>

          <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }} accessibilityRole="group" accessibilityLabel="Quick amounts">
            {quickValues.map((v) => {
              const active = parsedAmount === v;
              return (
                <Pressable
                  key={v}
                  accessibilityRole="button"
                  accessibilityLabel={`Set amount ${quickLabel(v, unit, isGrams)}`}
                  accessibilityState={{ selected: active }}
                  android_ripple={{ color: active ? C.rippleLight : C.rippleDark }}
                  onPress={() => pickAmount(v)}
                  style={[
                    styles.quickChip,
                    { backgroundColor: active ? C.ink1 : C.bgCard },
                  ]}
                >
                  <Text style={{ fontSize: 13, fontWeight: active ? '500' : '400', color: active ? C.inkInverse : C.ink1 }}>
                    {quickLabel(v, unit, isGrams)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 2 }}
            accessibilityRole="tablist"
            accessibilityLabel="Unit"
            style={{ flexGrow: 0 }}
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
                  android_ripple={{ color: active ? C.rippleLight : C.rippleDark }}
                  onPress={() => selectUnit(u)}
                  style={[
                    styles.unitPill,
                    active && { backgroundColor: C.ink1 },
                    !active && !blocked && { backgroundColor: C.bgCard },
                    blocked && styles.unitPillBlocked,
                  ]}
                >
                  <Text style={{ fontSize: 14, color: active ? C.inkInverse : blocked ? C.ink2 : C.ink1 }}>{u}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {blockedHint ? (
            <Text style={{ fontSize: 12, color: C.ink2, textAlign: 'center' }}>
              {blockedHint}
              {source.food?.id ? (
                <>
                  {' · '}
                  <Text
                    accessibilityRole="link"
                    accessibilityLabel="Add density"
                    style={{ fontSize: 12, color: C.ink1, textDecorationLine: 'underline' }}
                    onPress={() => {
                      haptics.tap();
                      router.push({ pathname: '/newfood', params: { id: String(source.food!.id), focus: 'density' } } as never);
                    }}
                  >
                    Add density
                  </Text>
                </>
              ) : null}
            </Text>
          ) : null}

          <View style={styles.nutCard}>
            {nutCells.map((n) => (
              <View key={n.l} style={{ flex: 1, alignItems: 'center', gap: 1 }}>
                <Text style={{ fontSize: 18, fontWeight: '300', letterSpacing: -0.4 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {n.v}
                </Text>
                <Text style={{ fontSize: 11, color: C.ink2 }}>{n.l}</Text>
              </View>
            ))}
          </View>

          <View style={styles.afterCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 12, color: C.ink2 }}>After this</Text>
              {targets && targets.kcal > 0 ? (
                <Text style={{ fontSize: 12 }}>
                  {formatKcal(afterKcal)}{' '}
                  <Text style={{ color: C.ink2 }}>of {formatKcal(targets.kcal)} kcal</Text>
                </Text>
              ) : (
                <Text
                  accessibilityRole="link"
                  accessibilityLabel="Set a target"
                  onPress={() => {
                    haptics.tap();
                    router.push('/targets');
                  }}
                  style={{ fontSize: 12, textDecorationLine: 'underline' }}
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
              height={16}
              strokeWidth={4.5}
              y1={2}
              y2={14}
              accessibilityLabel={`${pct}% of daily calories after logging`}
            />
          </View>
        </ScrollView>

        <NumberPad onKey={pressKey} onDeleteLong={clearAmount} keyHeight={52} />

        <PrimaryButton
          label={ctaLabel}
          onPress={ingredientMode ? onAddIngredient : saveLog}
          height={54}
          silent
          style={{ marginTop: 8 }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: C.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '94%',
    backgroundColor: C.bgCanvas,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingTop: 8,
    paddingHorizontal: 16,
    gap: 6,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.bgTrack,
    alignSelf: 'center',
    marginBottom: 4,
  },
  headerRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
  },
  bigNum: {
    fontSize: 68,
    fontWeight: '300',
    letterSpacing: -3,
    lineHeight: 72,
  },
  bigUnit: {
    fontSize: 24,
    fontWeight: '300',
    color: C.ink2,
  },
  quickChip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  unitPill: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  unitPillBlocked: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.dockIdle,
    backgroundColor: 'transparent',
  },
  nutCard: {
    backgroundColor: C.bgCard,
    borderRadius: 22,
    paddingVertical: 10,
    paddingHorizontal: 10,
    flexDirection: 'row',
  },
  afterCard: {
    backgroundColor: C.bgCard,
    borderRadius: 22,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 6,
  },
});
