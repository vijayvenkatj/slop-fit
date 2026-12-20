import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton, RoundButton } from '@/components/Buttons';
import { Text } from '@/components/ui';
import { C, F } from '@/theme';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import {
  formatKcal,
  formatNumber,
  nutrientName,
  nutrientUnit,
  NUTRIENT_DEFS,
  NUTRIENT_KEYS,
  parseNumberInput,
} from '@/lib/nutrition';
import { rdaTargets } from '@/lib/rda';
import { getTargets, saveTargets } from '@/db/repo';

const TARGET_ORDER = [
  'vitamin_d',
  'calcium',
  'iron',
  'magnesium',
  'vitamin_b12',
  'vitamin_c',
  'potassium',
  'sodium',
  'zinc',
  'vitamin_a',
  'vitamin_e',
  'vitamin_k',
  'folate',
  'vitamin_b6',
  'thiamin',
  'riboflavin',
  'niacin',
  'phosphorus',
];

export default function TargetsScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ add?: string }>();
  const { showToast } = useToast();
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [microTargets, setMicroTargets] = useState<Record<string, string>>({});
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [microErrors, setMicroErrors] = useState<Record<string, string | null>>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    getTargets()
      .then((t) => {
        if (!active) return;
        const loadedTargets = t ?? rdaTargets();
        setKcal(formatNumber(loadedTargets.kcal));
        setProtein(formatNumber(loadedTargets.protein));
        setCarbs(formatNumber(loadedTargets.carbs));
        setFat(formatNumber(loadedTargets.fat));
        const m: Record<string, string> = {};
        for (const [k, v] of Object.entries(loadedTargets.micros ?? {})) {
          if (v > 0) m[k] = formatNumber(v);
        }
        setMicroTargets(m);
        const addKey = typeof params.add === 'string' ? params.add : null;
        if (addKey && addKey in NUTRIENT_DEFS && !(t?.micros && t.micros[addKey] > 0)) {
          setEditingKey(addKey);
          setEditingValue('');
        }
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => {
      active = false;
    };
  }, []);

  const macroStats = useMemo(() => {
    const p = Number(protein);
    const c = Number(carbs);
    const f = Number(fat);
    const pk = Number.isFinite(p) && p > 0 ? p * 4 : 0;
    const ck = Number.isFinite(c) && c > 0 ? c * 4 : 0;
    const fk = Number.isFinite(f) && f > 0 ? f * 9 : 0;
    const total = pk + ck + fk;
    const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
    return { pk, ck, fk, total, pct: { protein: pct(pk), carbs: pct(ck), fat: pct(fk) } };
  }, [protein, carbs, fat]);

  const kcalNumber = Number(kcal);
  const hint =
    macroStats.total > 0
      ? (() => {
          const target = Number.isFinite(kcalNumber) ? kcalNumber : 0;
          const diff = Math.round(target - macroStats.total);
          if (target <= 0) return `Macros add up to ${formatKcal(macroStats.total)} kcal. Set a calorie target above.`;
          if (Math.abs(diff) < 1) return `Macros add up to ${formatKcal(macroStats.total)} kcal, matching your calorie target. That's fine; it's only a hint.`;
          if (diff > 0)
            return `Macros add up to ${formatKcal(macroStats.total)} kcal, ${diff} under your calorie target. That's fine; it's only a hint.`;
          return `Macros add up to ${formatKcal(macroStats.total)} kcal, ${Math.abs(diff)} over your calorie target. That's fine; it's only a hint.`;
        })()
      : 'Empty energy = 4 × protein + 4 × carbs + 9 × fat.';

  const adjustKcal = (delta: number) => {
    const cur = parseNumberInput(kcal);
    const base = cur !== null && !Number.isNaN(cur) ? cur : 0;
    const next = Math.max(0, Math.round(base + delta));
    setKcal(next === 0 ? '' : String(next));
    setErrors((e) => ({ ...e, kcal: null }));
  };

  const resetToRda = () => {
    const rda = rdaTargets();
    setKcal(formatNumber(rda.kcal));
    setProtein(formatNumber(rda.protein));
    setCarbs(formatNumber(rda.carbs));
    setFat(formatNumber(rda.fat));
    const m: Record<string, string> = {};
    for (const [k, v] of Object.entries(rda.micros)) m[k] = formatNumber(v);
    setMicroTargets(m);
    setEditingKey(null);
    setEditingValue('');
    setErrors({});
    setMicroErrors({});
    haptics.segmentTick();
  };

  const commitMicro = (key: string) => {
    const n = parseNumberInput(editingValue);
    if (n === null || Number.isNaN(n) || n <= 0) {
      haptics.reject();
      setMicroErrors((e) => ({ ...e, [key]: 'Must be more than 0' }));
      return;
    }
    haptics.tap();
    setMicroTargets((m) => ({ ...m, [key]: formatNumber(n) }));
    setMicroErrors((e) => ({ ...e, [key]: null }));
    setEditingKey(null);
    setEditingValue('');
  };

  const removeMicro = (key: string) => {
    haptics.tap();
    setMicroTargets((m) => {
      const next = { ...m };
      delete next[key];
      return next;
    });
    setMicroErrors((e) => ({ ...e, [key]: null }));
  };

  const onSave = async () => {
    const nextErrors: Record<string, string | null> = {};
    let bad = false;
    const kcalN = parseNumberInput(kcal);
    if (kcal.trim() === '' || kcalN === null || Number.isNaN(kcalN)) {
      nextErrors.kcal = 'Enter a calorie target';
      bad = true;
    } else if (kcalN <= 0) {
      nextErrors.kcal = 'Must be more than 0';
      bad = true;
    }

    const macroCheck = (val: string, key: string, label: string): number => {
      if (val.trim() === '') {
        nextErrors[key] = `${label} target is required`;
        bad = true;
        return 0;
      }
      const n = parseNumberInput(val);
      if (n === null || Number.isNaN(n)) {
        nextErrors[key] = 'Must be a number';
        bad = true;
        return 0;
      }
      if (n < 0) {
        nextErrors[key] = 'Must be 0 or more';
        bad = true;
        return 0;
      }
      return n;
    };
    const pN = macroCheck(protein, 'protein', 'Protein');
    const cN = macroCheck(carbs, 'carbs', 'Carbs');
    const fN = macroCheck(fat, 'fat', 'Fat');

    const micros: Record<string, number> = {};
    const nextMicroErrors: Record<string, string | null> = {};
    for (const [key, val] of Object.entries(microTargets)) {
      const n = parseNumberInput(val);
      if (n === null || Number.isNaN(n) || n <= 0) {
        nextMicroErrors[key] = 'Must be more than 0';
        bad = true;
        continue;
      }
      micros[key] = n;
    }
    setErrors(nextErrors);
    setMicroErrors(nextMicroErrors);
    if (bad) {
      haptics.reject();
      return;
    }
    try {
      await saveTargets({ kcal: kcalN!, protein: pN, carbs: cN, fat: fN, micros });
      notifyDataChanged();
      haptics.confirm();
      showToast({ message: 'Targets saved' });
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch {
      showToast({ message: 'Could not save targets' });
    }
  };

  const orderedKeys = useMemo(() => {
    const extra = NUTRIENT_KEYS.filter((k) => !TARGET_ORDER.includes(k));
    return [...TARGET_ORDER.filter((k) => k in NUTRIENT_DEFS), ...extra,
      ...Object.keys(microTargets).filter((k) => !TARGET_ORDER.includes(k) && !(k in NUTRIENT_DEFS))];
  }, [microTargets]);

  if (!loaded) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Daily targets</Text>
      </View>

      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
          <Text style={{ flex: 1, fontSize: 12, color: C.ink2 }}>
            Recommended daily allowances are prefilled. Adjust to fit you.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset targets to RDA defaults"
            onPress={resetToRda}
            hitSlop={8}
          >
            <Text style={{ fontSize: 13, textDecorationLine: 'underline' }}>Reset to RDA</Text>
          </Pressable>
        </View>
        <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 12, color: C.ink2 }}>Calories</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
              <TextInput
                accessibilityLabel="Calories target"
                value={kcal}
                onChangeText={(t) => {
                  setKcal(t.replace(/,/g, ''));
                  setErrors((e) => ({ ...e, kcal: null }));
                }}
                placeholder="2200"
                placeholderTextColor={C.placeholder}
                keyboardType="number-pad"
                style={styles.kcalInput}
              />
              <Text style={{ fontSize: 16, color: C.ink2 }}>kcal</Text>
            </View>
            {errors.kcal ? <Text style={styles.err}>{errors.kcal}</Text> : null}
          </View>
          <RoundButton icon="minus" label="Decrease by 50" onPress={() => adjustKcal(-50)} bg={C.bgSunken} iconSize={20} strokeWidth={2.2} />
          <RoundButton icon="plus" label="Increase by 50" onPress={() => adjustKcal(50)} bg={C.bgSunken} iconSize={20} strokeWidth={2.2} />
        </View>

        <View style={styles.card}>
          <Text style={{ fontSize: 18 }}>Macros</Text>
          {[
            { key: 'protein', name: 'Protein', val: protein, set: setProtein, stat: macroStats.pk, pct: macroStats.pct.protein },
            { key: 'carbs', name: 'Carbs', val: carbs, set: setCarbs, stat: macroStats.ck, pct: macroStats.pct.carbs },
            { key: 'fat', name: 'Fat', val: fat, set: setFat, stat: macroStats.fk, pct: macroStats.pct.fat },
          ].map((m) => (
            <View key={m.key} style={styles.macroRow}>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 16 }}>{m.name}</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>{`${Math.round(m.stat)} kcal · ${m.pct}%`}</Text>
                {errors[m.key] ? <Text style={styles.err}>{errors[m.key]}</Text> : null}
              </View>
              <TextInput
                accessibilityLabel={`${m.name} target in grams`}
                value={m.val}
                onChangeText={(t) => {
                  m.set(t);
                  setErrors((e) => ({ ...e, [m.key]: null }));
                }}
                placeholder={m.key === 'protein' ? '150' : m.key === 'carbs' ? '230' : '70'}
                placeholderTextColor={C.placeholder}
                keyboardType="decimal-pad"
                style={styles.macroInput}
              />
              <Text style={{ width: 14, fontSize: 14, color: C.ink2 }}>g</Text>
            </View>
          ))}
          <Text style={{ fontSize: 12, color: C.ink2, marginTop: 6 }}>{hint}</Text>
        </View>

        <View style={styles.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
            <Text style={{ fontSize: 18 }}>Micronutrients</Text>
            <Text style={{ fontSize: 12, color: C.ink2 }}>optional</Text>
          </View>
          {orderedKeys.map((key, i) => {
            const unit = nutrientUnit(key);
            const setVal = microTargets[key];
            const isEditing = editingKey === key;
            return (
              <View key={key} style={[styles.microRow, i > 0 && styles.microLine]}>
                <Text style={{ flex: 1, fontSize: 15 }}>{nutrientName(key)}</Text>
                {isEditing ? (
                  <>
                    <TextInput
                      accessibilityLabel={`${nutrientName(key)} target value`}
                      value={editingValue}
                      onChangeText={(t) => {
                        setEditingValue(t);
                        setMicroErrors((e) => ({ ...e, [key]: null }));
                      }}
                      placeholder="0"
                      placeholderTextColor={C.placeholder}
                      keyboardType="decimal-pad"
                      style={styles.microInput}
                      autoFocus
                    />
                    <Text style={{ fontSize: 13, color: C.ink2 }}>{unit}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Save ${nutrientName(key)} target`}
                      onPress={() => commitMicro(key)}
                      style={styles.microSave}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '500', color: C.inkInverse }}>Save</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Cancel ${nutrientName(key)} target`}
                      onPress={() => {
                        haptics.tap();
                        setEditingKey(null);
                        setEditingValue('');
                        setMicroErrors((e) => ({ ...e, [key]: null }));
                      }}
                      style={styles.microRemove}
                    >
                      <Text style={{ fontSize: 13, color: C.ink2 }}>Cancel</Text>
                    </Pressable>
                  </>
                ) : setVal !== undefined ? (
                  <>
                    <Text style={{ fontSize: 15 }}>{`${setVal} ${unit}`}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${nutrientName(key)} target`}
                      onPress={() => removeMicro(key)}
                      style={styles.microRemove}
                    >
                      <Text style={{ fontSize: 13, color: C.ink2 }}>×</Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${nutrientName(key)} target`}
                    onPress={() => {
                      haptics.tap();
                      setEditingKey(key);
                      setEditingValue('');
                      setMicroErrors((e) => ({ ...e, [key]: null }));
                    }}
                    style={styles.addMicroBtn}
                  >
                    <Text style={{ fontSize: 13 }}>No target · Add</Text>
                  </Pressable>
                )}
                {microErrors[key] ? (
                  <Text style={{ position: 'absolute', right: 8, top: 46, fontSize: 11, color: C.danger }}>
                    {microErrors[key]}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      </ScrollView>

      <PrimaryButton label="Save targets" onPress={onSave} silent />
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
  },
  kcalInput: {
    width: 140,
    padding: 0,
    fontSize: 52,
    fontWeight: '300',
    letterSpacing: -2,
    color: C.ink1,
    fontFamily: F.light,
  },
  macroRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  macroInput: {
    width: 72,
    height: 44,
    borderRadius: 16,
    backgroundColor: C.bgSunken,
    paddingHorizontal: 12,
    fontSize: 16,
    textAlign: 'right',
    color: C.ink1,
    fontFamily: F.regular,
    paddingVertical: 0,
  },
  microRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    fontSize: 15,
  },
  microLine: {
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  microInput: {
    width: 80,
    height: 36,
    borderRadius: 16,
    backgroundColor: C.bgSunken,
    paddingHorizontal: 10,
    fontSize: 15,
    textAlign: 'right',
    color: C.ink1,
    fontFamily: F.regular,
    paddingVertical: 0,
  },
  microSave: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: C.ink1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  microRemove: {
    height: 36,
    minWidth: 36,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMicroBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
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
