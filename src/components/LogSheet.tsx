import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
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
import { clearLogPulse, setLogPulse } from '@/state/logPulse';
import { notifyDataChanged } from '@/state/dataEvents';
import { setSheetOpen } from '@/state/Overlay';
import { useReduceMotion } from '@/components/motion';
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
  addLogSync,
  deleteLogSync,
  getFoodSync,
  getLogSync,
  getRecipeSync,
  getSettingSync,
  logsByDateSync,
  restoreLogSync,
  setSetting,
  updateLogSync,
} from '@/db/repo';
import { resolveTargetsForDateSync } from '@/db/coach';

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

function targetsEqual(a: Targets, b: Targets): boolean {
  if (a.kcal !== b.kcal || a.protein !== b.protein || a.carbs !== b.carbs || a.fat !== b.fat) return false;
  const aKeys = Object.keys(a.micros ?? {});
  const bMicros = b.micros ?? {};
  if (aKeys.length !== Object.keys(bMicros).length) return false;
  return aKeys.every((key) => (a.micros ?? {})[key] === bMicros[key]);
}

interface InitialState {
  source: SourceInfo | null;
  amount: string;
  unit: string;
  date: string;
  meal: Meal;
  existingLog: LogEntry | null;
  targets: Targets | null;
  beforeKcal: number;
  crossed: boolean;
  error: string | null;
}

function buildInitialState(input: {
  logId: number | null;
  itemType: 'food' | 'recipe' | null;
  itemId: number | null;
  date: string;
  meal: Meal;
  ingredientMode: boolean;
  editingIngredient: RecipeItem | null;
}): InitialState {
  const { logId, itemType, itemId, ingredientMode, editingIngredient } = input;
  try {
    let info: SourceInfo | null = null;
    let initAmount = '1';
    let initUnit = 'g';
    let effectiveMeal = input.meal;
    let effectiveDate = input.date;
    let oldLog: LogEntry | null = null;

    if (logId) {
      oldLog = getLogSync(logId);
      if (!oldLog) throw new Error('missing');
      initAmount = formatAmount(oldLog.amount);
      initUnit = oldLog.unit;
      effectiveMeal = oldLog.meal;
      effectiveDate = oldLog.date;
      const per100 = oldLog.grams > 0 ? scaleNutrientsBy(oldLog.nutrients, 100 / oldLog.grams) : emptyNutrients();
      let unitSource: UnitSource = { density: null, customUnits: [] };
      let names: string[] = ['g'];
      let food: Food | undefined;
      let recipe: Recipe | undefined;
      if (oldLog.itemId) {
        if (oldLog.itemType === 'recipe') {
          recipe = getRecipeSync(oldLog.itemId) ?? undefined;
          if (recipe) {
            const rs = recipeSource(recipe);
            unitSource = rs.unitSource;
            names = rs.names;
          }
        } else {
          food = getFoodSync(oldLog.itemId) ?? undefined;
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
    } else if (ingredientMode && editingIngredient) {
      initAmount = formatAmount(editingIngredient.amount);
      initUnit = editingIngredient.unit;
      let unitSource: UnitSource = { density: null, customUnits: [] };
      let names: string[] = ['g'];
      let food: Food | undefined;
      let recipe: Recipe | undefined;
      if (editingIngredient.itemId) {
        if (editingIngredient.itemType === 'recipe') {
          recipe = getRecipeSync(editingIngredient.itemId) ?? undefined;
          if (recipe) {
            const rs = recipeSource(recipe);
            unitSource = rs.unitSource;
            names = rs.names;
          }
        } else {
          food = getFoodSync(editingIngredient.itemId) ?? undefined;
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
      const kind = itemType === 'recipe' ? 'recipe' : 'food';
      if (!itemId) throw new Error('missing');
      if (kind === 'recipe') {
        const recipe = getRecipeSync(itemId);
        if (!recipe) throw new Error('missing');
        const rs = recipeSource(recipe);
        info = {
          name: recipe.name,
          per100: rs.per100,
          unitSource: rs.unitSource,
          unitNames: rs.names,
          itemType: kind,
          itemId: recipe.id ?? null,
          recipe,
        };
        initAmount = rs.names[0] && rs.names[0] !== 'g' ? '1' : '100';
        initUnit = rs.names[0] && rs.names[0] !== 'g' ? rs.names[0] : 'g';
      } else {
        const food = getFoodSync(itemId);
        if (!food) throw new Error('missing');
        const fs = foodSource(food);
        info = {
          name: food.name,
          per100: fs.per100,
          unitSource: fs.unitSource,
          unitNames: fs.names,
          itemType: kind,
          itemId: food.id ?? null,
          food,
        };
        const custom = (food.customUnits ?? []).find((u) => u.name.trim() && u.grams > 0);
        initAmount = custom ? '1' : '100';
        initUnit = custom ? custom.name.trim() : 'g';
      }
    }

    const targets = resolveTargetsForDateSync(effectiveDate);
    const dayLogs = logsByDateSync(effectiveDate);
    const totalNow = sumLogs(dayLogs).kcal;
    const beforeKcal =
      oldLog && oldLog.date === effectiveDate ? totalNow - oldLog.nutrients.kcal : totalNow;
    return {
      source: info,
      amount: initAmount,
      unit: initUnit,
      date: effectiveDate,
      meal: effectiveMeal,
      existingLog: oldLog,
      targets,
      beforeKcal,
      crossed: getSettingSync(`crossed_${effectiveDate}`, '0') === '1',
      error: null,
    };
  } catch {
    return {
      source: null,
      amount: '1',
      unit: 'g',
      date: input.date,
      meal: input.meal,
      existingLog: null,
      targets: null,
      beforeKcal: 0,
      crossed: false,
      error: 'That food is no longer in your library.',
    };
  }
}

export interface LogSheetProps {
  logId?: number | null;
  itemType?: 'food' | 'recipe' | null;
  itemId?: number | null;
  date?: string;
  meal?: string;
  ingredientMode?: boolean;
  animateIn?: boolean;
  onClose: () => void;
  onDone: (result: 'logged' | 'ingredient') => void;
}

export function LogSheet({
  logId = null,
  itemType = null,
  itemId = null,
  date: dateParam,
  meal: mealParam,
  ingredientMode = false,
  animateIn = false,
  onClose,
  onDone,
}: LogSheetProps) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const { showToast } = useToast();
  useEffect(() => {
    setSheetOpen(true);
    return () => setSheetOpen(false);
  }, []);

  const { draft, addItem, updateItem, setEditingIndex } = useRecipeDraft();
  const editingIngredientIndex =
    ingredientMode && draft.editingIndex !== null ? draft.editingIndex : null;
  const editingIngredient: RecipeItem | null =
    editingIngredientIndex !== null ? draft.items[editingIngredientIndex] ?? null : null;

  const [initial] = useState<InitialState>(() =>
    buildInitialState({
      logId,
      itemType,
      itemId,
      date: typeof dateParam === 'string' && isValidDateKey(dateParam) ? dateParam : todayKey(),
      meal: MEAL_ORDER.includes(mealParam as Meal) ? (mealParam as Meal) : defaultMeal(),
      ingredientMode,
      editingIngredient,
    }),
  );
  const source = initial.source;
  const loadError = initial.error;
  const existingLog = initial.existingLog;
  const date = initial.date;
  const [meal, setMeal] = useState<Meal>(initial.meal);
  const [amount, setAmount] = useState(initial.amount);
  const [unit, setUnit] = useState(initial.unit);
  const [blockedHint, setBlockedHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [targets, setTargets] = useState<Targets | null>(initial.targets);
  const [beforeKcal, setBeforeKcal] = useState(initial.beforeKcal);
  const crossedRef = useRef(initial.crossed);
  const savingRef = useRef(false);

  const enter = useRef(new Animated.Value(animateIn && !reduceMotion ? 0 : 1)).current;
  useEffect(() => {
    if (!animateIn) return;
    if (reduceMotion) {
      enter.setValue(1);
      return;
    }
    enter.setValue(0);
    const anim = Animated.timing(enter, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [animateIn, enter, reduceMotion]);

  useFocusEffect(
    useCallback(() => {
      const nextTargets = resolveTargetsForDateSync(existingLog?.date ?? date);
      setTargets((prev) => (prev && targetsEqual(prev, nextTargets) ? prev : nextTargets));
      if (!existingLog) return;
      const next = sumLogs(logsByDateSync(existingLog.date)).kcal - existingLog.nutrients.kcal;
      setBeforeKcal((prev) => (prev === next ? prev : next));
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

  const pressKey = useCallback((key: string) => {
    setError(null);
    setBlockedHint(null);
    if (key === '⌫') {
      setAmount((a) => a.slice(0, -1));
      return;
    }
    if (key === '.') {
      setAmount((a) => {
        if (a.includes('.')) return a;
        return a === '' ? '0.' : `${a}.`;
      });
      return;
    }
    setAmount((a) => {
      if (a === '0') return key;
      if (a.replace('.', '').length >= 7) return a;
      return `${a}${key}`;
    });
  }, []);
  const clearAmount = useCallback(() => setAmount(''), []);

  const stepAmount = (delta: number) => {
    if (!source) return;
    const step = normalizeUnitName(unit) === 'g' ? 10 : 1;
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
    if (!source) return;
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

  if (loadError || !source) {
    return (
      <View style={styles.overlay}>
        <View style={styles.scrim}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessible={false}
            importantForAccessibility="no"
          />
        </View>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <View style={styles.headerRow}>
            <RoundButton icon="close" label="Close" onPress={onClose} />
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
    onDone('ingredient');
  };

  const saveLog = () => {
    if (savingRef.current) return;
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
    savingRef.current = true;
    try {
      let crossedTarget = false;
      if (targets && targets.kcal > 0) {
        const crosses = beforeKcal < targets.kcal && afterKcal >= targets.kcal;
        if (crosses && !crossedRef.current) {
          crossedRef.current = true;
          const flagKey = `crossed_${date}`;
          setSetting(flagKey, '1').catch(() => {});
          haptics.targetCrossed();
          crossedTarget = true;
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
        updateLogSync(existingLog.id, updated);
        notifyDataChanged({ type: 'logUpdated', before: existingLog, after: updated });
        if (!crossedTarget) haptics.confirm();
        showToast({
          message: `Updated ${source.name} · ${formatKcal(snapshot.kcal)} kcal`,
          actionLabel: 'Undo',
          onAction: () => {
            clearLogPulse();
            updateLogSync(existingLog.id!, existingLog);
            notifyDataChanged({ type: 'logUpdated', before: updated, after: existingLog });
          },
        });
        onDone('logged');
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
      const newId = addLogSync(entry);
      const savedEntry: LogEntry = { ...entry, id: newId };
      notifyDataChanged({ type: 'logAdded', entry: savedEntry });
      if (!crossedTarget) haptics.confirm();
      showToast({
        message: `Added ${source.name} · ${formatKcal(snapshot.kcal)} kcal`,
        actionLabel: 'Undo',
        onAction: () => {
          clearLogPulse();
          deleteLogSync(newId);
          notifyDataChanged({ type: 'logDeleted', entry: savedEntry });
        },
      });
      onDone('logged');
    } catch {
      savingRef.current = false;
      haptics.reject();
      showToast({ message: 'Could not save that log' });
    }
  };

  const onDeleteLog = () => {
    if (!existingLog || savingRef.current) return;
    const old = existingLog;
    const oldId = old.id;
    if (oldId === undefined) return;
    savingRef.current = true;
    try {
      deleteLogSync(oldId);
      notifyDataChanged({ type: 'logDeleted', entry: old });
      haptics.tap();
      showToast({
        message: `Deleted ${old.name}`,
        actionLabel: 'Undo',
        onAction: () => {
          const restoredId = restoreLogSync(old);
          notifyDataChanged({ type: 'logAdded', entry: { ...old, id: restoredId } });
        },
      });
      onDone('logged');
    } catch {
      savingRef.current = false;
      haptics.reject();
      showToast({ message: 'Could not delete that log' });
    }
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
  const translateY = enter.interpolate({ inputRange: [0, 1], outputRange: [900, 0] });

  return (
    <View style={styles.overlay}>
      <Animated.View style={[styles.scrim, animateIn ? { opacity: enter } : null]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessible={false}
          importantForAccessibility="no"
        />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          { paddingBottom: Math.max(insets.bottom, 10) + 8 },
          animateIn ? { transform: [{ translateY }] } : null,
        ]}
        accessibilityViewIsModal
      >
        <View style={styles.handle} />
        <View style={styles.headerRow}>
          <RoundButton icon="close" label="Close" onPress={onClose} />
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
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'flex-end',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.scrim,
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
