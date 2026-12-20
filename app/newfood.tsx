import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { FieldInput, Icon, Text } from '@/components/ui';
import { Segmented } from '@/components/Segmented';
import { OptionSheet } from '@/components/OptionSheet';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import { setPendingLogItem } from '@/state/pendingLog';
import * as haptics from '@/lib/haptics';
import {
  convertMicro,
  formatNumber,
  nutrientName,
  nutrientUnit,
  NUTRIENT_DEFS,
  NUTRIENT_KEYS,
  parseNumberInput,
  per100FromReference,
  macroKcal,
  type MicroUnit,
  type Micros,
} from '@/lib/nutrition';
import { convertToGrams, referenceUnitChoices, unitLabel, type CustomUnit } from '@/lib/units';
import { todayKey, isValidDateKey, type Meal, MEAL_ORDER } from '@/lib/dates';
import type { Food } from '@/lib/foods';
import { deleteFood, getFood, restoreFood, upsertFood } from '@/db/repo';

interface MicroEntry {
  key: string;
  value: string;
  unit: MicroUnit;
}

function defaultMeal(): Meal {
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 19) return 'snacks';
  return 'dinner';
}

function microUnitOptions(key: string): MicroUnit[] {
  const opts: MicroUnit[] = ['g', 'mg', 'µg'];
  if (NUTRIENT_DEFS[key]?.iu) opts.push('IU');
  return opts;
}

export default function NewFoodScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    id?: string;
    name?: string;
    log?: string;
    date?: string;
    meal?: string;
    focus?: string;
    origin?: string;
  }>();
  const idParam = params.id ? Number(params.id) : null;
  const { showToast } = useToast();

  const [editingFood, setEditingFood] = useState<Food | null>(null);
  const [ready, setReady] = useState(!idParam);
  const [name, setName] = useState(typeof params.name === 'string' ? params.name : '');
  const [refAmount, setRefAmount] = useState('100');
  const [refUnit, setRefUnit] = useState('g');
  const [energy, setEnergy] = useState('');
  const [energyUnit, setEnergyUnit] = useState<'kcal' | 'kJ'>('kcal');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [fiber, setFiber] = useState('');
  const [sugar, setSugar] = useState('');
  const [units, setUnits] = useState<CustomUnit[]>([]);
  const [addingUnit, setAddingUnit] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitGrams, setNewUnitGrams] = useState('');
  const [unitError, setUnitError] = useState<string | null>(null);
  const [densityEnabled, setDensityEnabled] = useState(params.focus === 'density');
  const [density, setDensity] = useState('');
  const [densityError, setDensityError] = useState<string | null>(null);
  const [micros, setMicros] = useState<MicroEntry[]>([]);
  const [microsOpen, setMicrosOpen] = useState(false);
  const [unitSheetOpen, setUnitSheetOpen] = useState(false);
  const [microPickerOpen, setMicroPickerOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [refError, setRefError] = useState<string | null>(null);
  const [microErrors, setMicroErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!idParam) return;
    let active = true;
    getFood(idParam)
      .then((f) => {
        if (!active) return;
        if (f) {
          setEditingFood(f);
          setName(f.name);
          setRefAmount('100');
          setRefUnit('g');
          setEnergy(formatNumber(f.kcal));
          setEnergyUnit('kcal');
          setProtein(formatNumber(f.protein));
          setCarbs(formatNumber(f.carbs));
          setFat(formatNumber(f.fat));
          setFiber(f.fiber ? formatNumber(f.fiber) : '');
          setSugar(f.sugar ? formatNumber(f.sugar) : '');
          setUnits(f.customUnits ?? []);
          setDensityEnabled((f.density !== null && f.density !== undefined) || params.focus === 'density');
          setDensity(f.density !== null && f.density !== undefined ? formatNumber(f.density) : '');
          setMicros(
            Object.entries(f.micros ?? {}).map(([key, v]) => ({
              key,
              value: formatNumber(v),
              unit: nutrientUnit(key),
            })),
          );
        }
        setReady(true);
      })
      .catch(() => setReady(true));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idParam]);

  const energyPlaceholder = useMemo(() => {
    const p = Number(protein);
    const c = Number(carbs);
    const f = Number(fat);
    if (protein.trim() === '' || carbs.trim() === '' || fat.trim() === '') return 'From macros';
    if (!Number.isFinite(p) || !Number.isFinite(c) || !Number.isFinite(f) || p < 0 || c < 0 || f < 0) return 'From macros';
    const val = energyUnit === 'kJ' ? macroKcal(p, c, f) * 4.184 : macroKcal(p, c, f);
    return `${Math.round(val)} (from macros)`;
  }, [protein, carbs, fat, energyUnit]);

  const unitSource = useMemo(() => {
    const d = parseNumberInput(density);
    const dens = densityEnabled && d !== null && !Number.isNaN(d) && d > 0 ? d : null;
    return { density: dens, customUnits: units };
  }, [density, densityEnabled, units]);

  const currentRefLabel = useMemo(() => unitLabel(unitSource, refUnit), [unitSource, refUnit]);

  if (!ready) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  const addUnit = () => {
    const n = newUnitName.trim();
    const g = parseNumberInput(newUnitGrams);
    if (!n) {
      setUnitError('Unit name is required');
      haptics.reject();
      return;
    }
    if (units.some((u) => u.name.trim().toLowerCase() === n.toLowerCase())) {
      setUnitError(`There is already a unit called ${n}`);
      haptics.reject();
      return;
    }
    if (g === null || Number.isNaN(g) || g <= 0) {
      setUnitError('Grams must be more than 0');
      haptics.reject();
      return;
    }
    setUnits((u) => [...u, { name: n, grams: g }]);
    setNewUnitName('');
    setNewUnitGrams('');
    setUnitError(null);
    setAddingUnit(false);
    haptics.tap();
  };

  const removeUnit = (idx: number) => {
    const removed = units[idx];
    setUnits((u) => u.filter((_, i) => i !== idx));
    if (removed && refUnit.trim().toLowerCase() === removed.name.trim().toLowerCase()) setRefUnit('g');
  };

  const removeMicro = (key: string) => {
    setMicros((m) => m.filter((e) => e.key !== key));
    setMicroErrors((e) => {
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const addMicro = (key: string) => {
    setMicros((m) => [...m, { key, value: '', unit: nutrientUnit(key) }]);
    setMicrosOpen(true);
  };

  const save = async () => {
    if (saving) return;
    const nextErrors: Record<string, string | null> = {};
    const nextMicroErrors: Record<string, string> = {};
    let hasError = false;

    if (!name.trim()) {
      nextErrors.name = 'Name is required';
      hasError = true;
    }

    const refAmt = parseNumberInput(refAmount);
    if (refAmt === null || Number.isNaN(refAmt) || refAmt <= 0) {
      nextErrors.refAmount = 'Enter an amount more than 0';
      hasError = true;
    }

    const checkRequiredMacro = (val: string, key: string) => {
      if (val.trim() === '') {
        nextErrors[key] = 'Required';
        hasError = true;
        return 0;
      }
      const n = parseNumberInput(val);
      if (n === null || Number.isNaN(n)) {
        nextErrors[key] = 'Must be a number';
        hasError = true;
        return 0;
      }
      if (n < 0) {
        nextErrors[key] = 'Must be 0 or more';
        hasError = true;
        return 0;
      }
      return n;
    };
    const pVal = checkRequiredMacro(protein, 'protein');
    const cVal = checkRequiredMacro(carbs, 'carbs');
    const fVal = checkRequiredMacro(fat, 'fat');

    const checkOptional = (val: string, key: string): number | null => {
      if (val.trim() === '') return null;
      const n = parseNumberInput(val);
      if (n === null || Number.isNaN(n) || n < 0) {
        nextErrors[key] = 'Must be 0 or more';
        hasError = true;
        return null;
      }
      return n;
    };
    const energyVal = checkOptional(energy, 'energy');
    const fiberVal = checkOptional(fiber, 'fiber');
    const sugarVal = checkOptional(sugar, 'sugar');

    let densityVal: number | null = null;
    if (densityEnabled) {
      const d = parseNumberInput(density);
      if (d === null || Number.isNaN(d) || d <= 0) {
        setDensityError('Density must be more than 0');
        hasError = true;
      } else {
        densityVal = d;
        setDensityError(null);
      }
    } else {
      setDensityError(null);
    }

    // Reference unit must convert for this food (U1 + U9).
    const testSource = { density: densityVal, customUnits: units };
    const refRes = resolveRef(testSource, refAmt ?? 0, refUnit);
    if (!refRes.ok) {
      setRefError(refRes.reason);
      hasError = true;
    } else {
      setRefError(null);
    }

    const convertedMicros: Micros = {};
    for (const e of micros) {
      if (e.value.trim() === '') continue;
      const n = parseNumberInput(e.value);
      if (n === null || Number.isNaN(n) || n < 0) {
        nextMicroErrors[e.key] = 'Must be 0 or more';
        hasError = true;
        continue;
      }
      const conv = convertMicro(n, e.unit, e.key);
      if (!conv.ok) {
        nextMicroErrors[e.key] = conv.reason;
        hasError = true;
        continue;
      }
      convertedMicros[e.key] = conv.value;
    }
    setMicroErrors(nextMicroErrors);
    setErrors(nextErrors);

    if (hasError) {
      haptics.reject();
      return;
    }

    setSaving(true);
    try {
      const built = per100FromReference({
        referenceAmount: refAmt!,
        referenceUnit: refUnit,
        kcal: energyUnit === 'kcal' ? energyVal : null,
        kj: energyUnit === 'kJ' ? energyVal : null,
        protein: pVal,
        carbs: cVal,
        fat: fVal,
        fiber: fiberVal,
        sugar: sugarVal,
        micros: convertedMicros,
        density: densityVal,
        customUnits: units,
      });
      if (!built.ok) {
        setRefError(built.error);
        haptics.reject();
        return;
      }
      const food: Food = {
        id: editingFood?.id,
        name: name.trim(),
        kcal: built.nutrients.kcal,
        protein: built.nutrients.protein,
        carbs: built.nutrients.carbs,
        fat: built.nutrients.fat,
        fiber: built.nutrients.fiber ?? 0,
        sugar: built.nutrients.sugar ?? 0,
        micros: built.nutrients.micros,
        customUnits: units,
        density: densityVal,
        source: editingFood?.source ?? 'Custom',
      };
      const savedId = await upsertFood(food);
      haptics.confirm();
      if (editingFood) {
        showToast({ message: 'Saved changes' });
        router.back();
      } else {
        const date = typeof params.date === 'string' && isValidDateKey(params.date) ? params.date : todayKey();
        const meal = MEAL_ORDER.includes(params.meal as Meal) ? (params.meal as Meal) : defaultMeal();
        if (params.origin === 'search') {
          setPendingLogItem({ kind: 'food', id: savedId, date, meal });
          router.back();
        } else {
          router.push({
            pathname: '/log',
            params: { itemType: 'food', id: String(savedId), date, meal },
          } as never);
        }
      }
    } catch {
      showToast({ message: 'Could not save food' });
    } finally {
      setSaving(false);
    }
  };

  const deleteCurrent = async () => {
    if (!editingFood) return;
    const old = editingFood;
    const oldId = old.id;
    if (oldId === undefined) return;
    await deleteFood(oldId);
    haptics.tap();
    showToast({
      message: `Deleted ${old.name}`,
      actionLabel: 'Undo',
      onAction: async () => {
        await restoreFood(old);
        notifyDataChanged();
      },
    });
    router.back();
  };

  const unitOptions = referenceUnitChoices(units).map((u) => ({
    value: u,
    label: unitLabel(unitSource, u),
  }));
  const missingMicroKeys = NUTRIENT_KEYS.filter((k) => !micros.some((e) => e.key === k));

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>{editingFood ? 'Edit food' : 'New food'}</Text>
        {!editingFood ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Import CSV instead"
            onPress={() => {
              haptics.tap();
              router.replace('/import');
            }}
          >
            <Text style={{ fontSize: 14, color: C.ink2 }}>Import CSV instead</Text>
          </Pressable>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <FieldInput
            label="Name"
            value={name}
            onChangeText={setName}
            error={errors.name}
            autoCorrect={false}
          />
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, color: C.ink2 }}>Nutrition values are per (any amount, any unit)</Text>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <FieldInput
                accessibilityLabel="Reference amount"
                value={refAmount}
                onChangeText={setRefAmount}
                containerStyle={{ width: 72 }}
                error={null}
                keyboardType="decimal-pad"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reference unit"
                onPress={() => {
                  haptics.tap();
                  setUnitSheetOpen(true);
                }}
                style={styles.unitBtn}
              >
                <Text style={{ fontSize: 16 }} numberOfLines={1}>
                  {currentRefLabel}
                </Text>
                <Icon name="chevronDown" size={16} color={C.ink1} strokeWidth={2} />
              </Pressable>
            </View>
            {errors.refAmount ? <Text style={styles.err}>{errors.refAmount}</Text> : null}
            {refError ? <Text style={styles.err}>{refError}</Text> : null}
          </View>
        </View>

        <View style={styles.card}>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, color: C.ink2 }}>Energy (optional)</Text>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <FieldInput
                accessibilityLabel="Energy (optional)"
                value={energy}
                onChangeText={setEnergy}
                placeholder={energyPlaceholder}
                error={null}
                keyboardType="decimal-pad"
                containerStyle={{ flex: 1 }}
              />
              <Segmented
                accessibilityLabel="Energy unit"
                value={energyUnit}
                onChange={setEnergyUnit}
                options={[
                  { label: 'kcal', value: 'kcal' },
                  { label: 'kJ', value: 'kJ' },
                ]}
                height={48}
                fontSize={14}
                style={{ width: 132 }}
              />
            </View>
            {errors.energy ? <Text style={styles.err}>{errors.energy}</Text> : null}
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <FieldInput
              label="Protein (g)"
              value={protein}
              onChangeText={setProtein}
              error={errors.protein}
              keyboardType="decimal-pad"
              containerStyle={{ flex: 1 }}
              inputStyle={{ paddingHorizontal: 12 }}
            />
            <FieldInput
              label="Carbs (g)"
              value={carbs}
              onChangeText={setCarbs}
              error={errors.carbs}
              keyboardType="decimal-pad"
              containerStyle={{ flex: 1 }}
              inputStyle={{ paddingHorizontal: 12 }}
            />
            <FieldInput
              label="Fat (g)"
              value={fat}
              onChangeText={setFat}
              error={errors.fat}
              keyboardType="decimal-pad"
              containerStyle={{ flex: 1 }}
              inputStyle={{ paddingHorizontal: 12 }}
            />
          </View>
          <Text style={{ fontSize: 12, color: C.ink2, marginTop: 8 }}>
            Empty energy = 4 × protein + 4 × carbs + 9 × fat.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <FieldInput
              label="Fibre (g, optional)"
              value={fiber}
              onChangeText={setFiber}
              error={errors.fiber}
              keyboardType="decimal-pad"
              containerStyle={{ flex: 1 }}
            />
            <FieldInput
              label="Sugar (g, optional)"
              value={sugar}
              onChangeText={setSugar}
              error={errors.sugar}
              keyboardType="decimal-pad"
              containerStyle={{ flex: 1 }}
            />
          </View>
        </View>

        <View style={styles.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={{ fontSize: 18 }}>Units</Text>
            <Text style={{ fontSize: 12, color: C.ink2 }}>g always works</Text>
          </View>
          {units.map((u, idx) => (
            <View key={`${u.name}-${idx}`} style={styles.unitRow}>
              <Text style={{ flex: 1, fontSize: 15 }}>
                {'1 '}
                {u.name}
                {' = '}
                <Text style={{ fontWeight: '500' }}>{`${formatNumber(u.grams)} g`}</Text>
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove unit ${u.name}`}
                onPress={() => {
                  haptics.tap();
                  removeUnit(idx);
                }}
                style={styles.removeBtn}
              >
                <Icon name="close" size={14} color={C.ink2} strokeWidth={2.2} />
              </Pressable>
            </View>
          ))}
          {densityEnabled ? (
            <View style={styles.unitRow}>
              <Text style={{ fontSize: 15 }}>Density</Text>
              <FieldInput
                accessibilityLabel="Density"
                value={density}
                onChangeText={(t) => {
                  setDensity(t);
                  setDensityError(null);
                }}
                keyboardType="decimal-pad"
                containerStyle={{ flex: 1 }}
                inputStyle={{ height: 40, backgroundColor: C.bgCard, textAlign: 'right' }}
                placeholder="1.0"
              />
              <Text style={{ fontSize: 15 }}>g/ml</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove density"
                onPress={() => {
                  haptics.tap();
                  setDensityEnabled(false);
                  setDensity('');
                  setDensityError(null);
                }}
                style={styles.removeBtn}
              >
                <Icon name="close" size={14} color={C.ink2} strokeWidth={2.2} />
              </Pressable>
            </View>
          ) : null}
          {densityError ? <Text style={styles.err}>{densityError}</Text> : null}
          {unitError ? <Text style={styles.err}>{unitError}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add unit"
              onPress={() => {
                haptics.tap();
                setAddingUnit((v) => !v);
                setUnitError(null);
              }}
              style={styles.dashBtn}
            >
              <Text style={{ fontSize: 14 }}>+ Add unit</Text>
            </Pressable>
            {!densityEnabled ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add density"
                onPress={() => {
                  haptics.tap();
                  setDensityEnabled(true);
                }}
                style={styles.dashBtn}
              >
                <Text style={{ fontSize: 14 }}>+ Density (g/ml)</Text>
              </Pressable>
            ) : null}
          </View>
          {addingUnit ? (
            <View style={{ gap: 8, marginTop: 4 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <FieldInput
                  accessibilityLabel="Unit name"
                  placeholder="Unit name"
                  value={newUnitName}
                  onChangeText={setNewUnitName}
                  containerStyle={{ flex: 1 }}
                  inputStyle={{ height: 44 }}
                />
                <FieldInput
                  accessibilityLabel="Unit grams"
                  placeholder="Grams"
                  value={newUnitGrams}
                  onChangeText={setNewUnitGrams}
                  keyboardType="decimal-pad"
                  containerStyle={{ width: 96 }}
                  inputStyle={{ height: 44 }}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Confirm add unit"
                  onPress={addUnit}
                  style={[styles.smallAction, { backgroundColor: C.ink1 }]}
                >
                  <Text style={{ fontSize: 14, fontWeight: '500', color: C.inkInverse }}>Add unit</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancel add unit"
                  onPress={() => {
                    haptics.tap();
                    setAddingUnit(false);
                    setNewUnitName('');
                    setNewUnitGrams('');
                    setUnitError(null);
                  }}
                  style={[styles.smallAction, { backgroundColor: C.bgSunken }]}
                >
                  <Text style={{ fontSize: 14, fontWeight: '500' }}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Micronutrients optional"
          accessibilityState={{ expanded: microsOpen }}
          onPress={() => {
            haptics.tap();
            setMicrosOpen((v) => !v);
          }}
          style={styles.microLink}
        >
          <Text style={{ flex: 1, fontSize: 15 }}>
            Micronutrients{' '}
            <Text style={{ color: C.ink2 }}>· optional · g, mg, µg or IU</Text>
          </Text>
          <Icon name={microsOpen ? 'chevronDown' : 'chevronRight'} size={18} color={C.ink1} />
        </Pressable>

        {microsOpen ? (
          <View style={styles.card}>
            {micros.length === 0 ? (
              <Text style={{ fontSize: 13, color: C.ink2 }}>No micronutrients added.</Text>
            ) : (
              micros.map((e) => (
                <View key={e.key} style={{ gap: 6, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ flex: 1, fontSize: 15 }}>{nutrientName(e.key)}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${nutrientName(e.key)}`}
                      onPress={() => {
                        haptics.tap();
                        removeMicro(e.key);
                      }}
                      style={styles.removeBtn}
                    >
                      <Icon name="close" size={14} color={C.ink2} strokeWidth={2.2} />
                    </Pressable>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                    <FieldInput
                      accessibilityLabel={`${nutrientName(e.key)} amount`}
                      value={e.value}
                      onChangeText={(t) => {
                        setMicros((list) => list.map((x) => (x.key === e.key ? { ...x, value: t } : x)));
                        setMicroErrors((err) => {
                          const next = { ...err };
                          delete next[e.key];
                          return next;
                        });
                      }}
                      placeholder={`Amount in ${e.unit}`}
                      keyboardType="decimal-pad"
                      containerStyle={{ flex: 1 }}
                      inputStyle={{ height: 44 }}
                    />
                    <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap', maxWidth: 190 }}>
                      {microUnitOptions(e.key).map((u) => {
                        const active = e.unit === u;
                        return (
                          <Pressable
                            key={u}
                            accessibilityRole="button"
                            accessibilityLabel={`Unit ${u} for ${nutrientName(e.key)}`}
                            accessibilityState={{ selected: active }}
                            onPress={() => {
                              if (!active) {
                                haptics.segmentTick();
                                setMicros((list) => list.map((x) => (x.key === e.key ? { ...x, unit: u } : x)));
                              }
                            }}
                            style={[styles.microUnitPill, { backgroundColor: active ? C.ink1 : C.bgTrack }]}
                          >
                            <Text style={{ fontSize: 13, color: active ? C.inkInverse : C.ink1 }}>{u}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                  {microErrors[e.key] ? <Text style={styles.err}>{microErrors[e.key]}</Text> : null}
                </View>
              ))
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add micronutrient"
              onPress={() => {
                haptics.tap();
                setMicroPickerOpen(true);
              }}
              style={[styles.dashBtn, { marginTop: 4 }]}
            >
              <Text style={{ fontSize: 14 }}>+ Add micronutrient</Text>
            </Pressable>
          </View>
        ) : null}

        {editingFood ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Delete food" onPress={deleteCurrent} style={styles.deleteBtn}>
            <Text style={{ fontSize: 15, fontWeight: '500', color: C.danger }}>Delete food</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <PrimaryButton label={editingFood ? 'Save changes' : 'Save and log'} onPress={save} disabled={saving} silent />

      <OptionSheet
        visible={unitSheetOpen}
        title="Reference unit"
        options={unitOptions}
        selected={refUnit}
        onSelect={(u) => {
          setRefUnit(u);
          setRefError(null);
        }}
        onClose={() => setUnitSheetOpen(false)}
      />
      <OptionSheet
        visible={microPickerOpen}
        title="Add micronutrient"
        options={missingMicroKeys.map((k) => ({
          value: k,
          label: nutrientName(k),
          sub: `Stored in ${nutrientUnit(k)}`,
        }))}
        onSelect={(k) => addMicro(k)}
        onClose={() => setMicroPickerOpen(false)}
      />
    </View>
  );
}

function resolveRef(
  source: { density: number | null; customUnits: CustomUnit[] },
  amount: number,
  unit: string,
): { ok: true; grams: number } | { ok: false; reason: string } {
  const res = convertToGrams(source, amount, unit);
  if (!res.ok) {
    return {
      ok: false,
      reason: res.needsDensity ? `${res.reason}. Add a density or define the unit.` : res.reason,
    };
  }
  return { ok: true, grams: res.grams };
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
    gap: 12,
  },
  unitBtn: {
    flex: 1,
    height: 48,
    borderRadius: 16,
    backgroundColor: C.bgSunken,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  unitRow: {
    minHeight: 44,
    borderRadius: 16,
    backgroundColor: C.bgSunken,
    paddingLeft: 16,
    paddingRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  removeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dashBtn: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.dockIdle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallAction: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  microLink: {
    height: 52,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  microUnitPill: {
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  err: {
    fontSize: 12,
    color: C.danger,
  },
  deleteBtn: {
    alignSelf: 'center',
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
});
