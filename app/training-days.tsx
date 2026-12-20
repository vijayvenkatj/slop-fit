import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { NumberField, PillSegmented } from '@/components/coach';
import { Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { todayKey } from '@/lib/dates';
import { loadCoachSnapshot, saveTrainingConfig, type CoachSnapshot } from '@/db/coach';
import {
  trainingConfigForDate,
  trainingMaskCount,
  weekTargets,
  type DayMacros,
} from '@/lib/coach/training';
import { formatNumberGroup } from '@/lib/coach/words';

const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHIFT_PRESETS = ['5%', '10%', '15%', '20%', 'Other'];

function shiftText(kcal: number | null, pct: number): string {
  if (kcal !== null) return `+${formatNumberGroup(Math.round(kcal))} kcal`;
  return `+${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}

export default function TrainingDaysScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);
  const [mask, setMask] = useState(0);
  const [shiftMode, setShiftMode] = useState<'pct' | 'kcal'>('pct');
  const [pctText, setPctText] = useState('10');
  const [kcalText, setKcalText] = useState('');
  const [otherOpen, setOtherOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const snap = await loadCoachSnapshot(todayKey());
    setSnapshot(snap);
    const cfg = trainingConfigForDate(snap.profile, snap.today);
    setMask(cfg.weekdays);
    setShiftMode(cfg.kcal !== null ? 'kcal' : 'pct');
    setPctText(String(cfg.pct ?? 10));
    setKcalText(cfg.kcal !== null ? String(Math.round(cfg.kcal)) : '');
    setOtherOpen(cfg.kcal !== null || ![5, 10, 15, 20].includes(Number(cfg.pct ?? 10)));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const toggleDay = (idx: number) => {
    haptics.segmentTick();
    setMask((cur) => cur ^ (1 << idx));
  };

  const parsedPct = Number(pctText);
  const safePct = Number.isFinite(parsedPct) ? parsedPct : 10;
  const parsedKcal = Number(kcalText);
  const safeKcal = shiftMode === 'kcal' && kcalText.trim() !== '' && Number.isFinite(parsedKcal) ? parsedKcal : null;

  const activePreset = safeKcal !== null ? 'Other' : ['5', '10', '15', '20'].includes(String(safePct)) ? `${safePct}%` : 'Other';
  const dayCount = trainingMaskCount(mask);

  const preview = useMemo(() => {
    if (!snapshot) return null;
    const base: DayMacros = snapshot.trainingBase;
    const overrides = snapshot.todayTargets.params?.overrides ?? {};
    const res = weekTargets(
      snapshot.today,
      base,
      {
        trainingWeekdays: mask,
        trainingShiftPct: safePct,
        trainingShiftKcal: safeKcal,
        cycling: true,
        overrides,
      },
      [],
      {},
    );
    return res;
  }, [snapshot, mask, safePct, safeKcal]);

  const onSave = async () => {
    if (!snapshot || saving) return;
    setSaving(true);
    try {
      await saveTrainingConfig(
        {
          trainingWeekdays: mask,
          trainingShiftPct: safePct,
          trainingShiftKcal: safeKcal,
        },
        snapshot.today,
      );
      notifyDataChanged();
      haptics.confirm();
      showToast({ message: 'Training days saved · starts tomorrow' });
      if (router.canGoBack()) router.back();
      else router.replace('/coach-settings');
    } catch {
      haptics.reject();
      showToast({ message: 'Could not save training days' });
    } finally {
      setSaving(false);
    }
  };

  if (!snapshot || !preview) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  const training = preview.training;
  const rest = preview.rest;
  const baseKcal = snapshot.trainingBase.kcal;
  const trainDelta = training.kcal - baseKcal;
  const restDelta = rest.kcal - baseKcal;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Training days</Text>
      </View>
      <ScrollView
        contentContainerStyle={{ gap: 12, paddingBottom: insets.bottom + 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 17 }}>Which days do you train?</Text>
            <Text style={{ fontSize: 14, color: C.ink2 }}>
              {dayCount === 0
                ? 'No days yet'
                : dayCount === 1
                  ? '1 day a week'
                  : `${dayCount} days a week`}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="Training weekdays">
            {WEEKDAY_LETTERS.map((letter, i) => {
              const active = !!(mask & (1 << i));
              return (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={WEEKDAY_NAMES[i]}
                  accessibilityState={{ selected: active }}
                  onPress={() => toggleDay(i)}
                  style={[styles.dayChip, active ? styles.dayChipOn : styles.dayChipOff]}
                >
                  <Text style={{ fontSize: 14, color: active ? C.inkInverse : C.ink1 }}>{letter}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.card}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 17 }}>How much more on training days?</Text>
            <Text style={{ fontSize: 14, color: C.ink2 }}>Rest days get less, so the week adds up the same.</Text>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Training day extra">
            {SHIFT_PRESETS.map((label) => {
              const active = activePreset === label;
              return (
                <Pressable
                  key={label}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    haptics.segmentTick();
                    if (label === 'Other') {
                      setOtherOpen(true);
                      return;
                    }
                    setOtherOpen(false);
                    setShiftMode('pct');
                    setPctText(label.replace('%', ''));
                  }}
                  style={[styles.shiftChip, active ? styles.shiftChipOn : styles.shiftChipOff]}
                >
                  <Text style={{ fontSize: 14, color: active ? C.inkInverse : C.ink1 }}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          {otherOpen ? (
            <View style={{ gap: 10, marginTop: 2 }}>
              <PillSegmented
                accessibilityLabel="Training day extra unit"
                options={[
                  { label: 'Percent', value: 'pct' },
                  { label: 'kcal', value: 'kcal' },
                ]}
                value={shiftMode}
                height={40}
                fontSize={13}
                onChange={(v) => {
                  setShiftMode(v);
                  if (v === 'kcal' && kcalText.trim() === '') setKcalText(String(Math.round(baseKcal * safePct / 100)));
                }}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
                <Text style={{ flex: 1, fontSize: 15 }}>How much more</Text>
                {shiftMode === 'pct' ? (
                  <NumberField
                    title="Training day extra percent"
                    value={pctText}
                    unit="%"
                    onChange={setPctText}
                    style={{ width: 108 }}
                  />
                ) : (
                  <NumberField
                    title="Training day extra kcal"
                    value={kcalText}
                    unit="kcal"
                    allowDecimal={false}
                    onChange={setKcalText}
                    style={{ width: 128 }}
                  />
                )}
              </View>
            </View>
          ) : null}
        </View>

        <View style={[styles.card, { gap: 10 }]}>
          <Text style={{ fontSize: 15, color: C.ink2 }}>Your targets</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1, borderRadius: 20, backgroundColor: C.ink1, paddingVertical: 14, paddingHorizontal: 16, gap: 2 }}>
              <Text style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)' }}>Training day</Text>
              <Text style={{ fontSize: 30, fontWeight: '300', letterSpacing: -0.8, color: C.inkInverse }}>
                {formatNumberGroup(training.kcal)}
              </Text>
              <Text style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>{shiftText(trainDelta, safePct)}</Text>
            </View>
            <View style={{ flex: 1, borderRadius: 20, backgroundColor: C.bgSunken, paddingVertical: 14, paddingHorizontal: 16, gap: 2 }}>
              <Text style={{ fontSize: 13, color: C.ink2 }}>Rest day</Text>
              <Text style={{ fontSize: 30, fontWeight: '300', letterSpacing: -0.8 }}>{formatNumberGroup(rest.kcal)}</Text>
              <Text style={{ fontSize: 12, color: C.ink2 }}>
                {`${restDelta > 0 ? '+' : '−'}${formatNumberGroup(Math.abs(restDelta))} kcal`}
              </Text>
            </View>
          </View>
          <Text style={{ fontSize: 14, color: C.ink2 }}>
            {`Your week averages ${formatNumberGroup(baseKcal)}, the same as now.`}
          </Text>
          <View style={{ marginTop: 4 }}>
            <View style={styles.tableRow}>
              <Text style={[styles.tableHeadCell, { flex: 1 }]} />
              <Text style={[styles.tableHeadCell, { width: 70, textAlign: 'right' }]}>Training</Text>
              <Text style={[styles.tableHeadCell, { width: 70, textAlign: 'right' }]}>Rest</Text>
            </View>
            {[
              { label: 'Protein', train: `${training.protein} g`, rest: `${rest.protein} g` },
              { label: 'Carbs', train: `${training.carbs} g`, rest: `${rest.carbs} g` },
              { label: 'Fat', train: `${training.fat} g`, rest: `${rest.fat} g` },
            ].map((row) => (
              <View key={row.label} style={[styles.tableRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
                <Text style={{ flex: 1, fontSize: 15 }}>{row.label}</Text>
                <Text style={{ width: 70, textAlign: 'right', fontSize: 15 }}>{row.train}</Text>
                <Text style={{ width: 70, textAlign: 'right', fontSize: 15 }}>{row.rest}</Text>
              </View>
            ))}
          </View>
          <Text style={{ fontSize: 13, color: C.ink2 }}>
            Only carbs change. Protein and fat stay the same every day.
          </Text>
        </View>

        <PrimaryButton label="Save" onPress={() => onSave().catch(() => {})} disabled={saving} silent />
        <Text style={{ fontSize: 13, color: C.ink2, textAlign: 'center', lineHeight: 18, paddingHorizontal: 8 }}>
          Starts tomorrow. Turn it off for one phase in Edit phase › More options.
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bgCanvas, paddingHorizontal: 16 },
  headerRow: { height: 52, flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  card: { backgroundColor: C.bgCard, borderRadius: 30, padding: 20, gap: 12 },
  dayChip: { flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  dayChipOn: { backgroundColor: C.ink1 },
  dayChipOff: { backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.quiet },
  shiftChip: { height: 40, paddingHorizontal: 16, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  shiftChipOn: { backgroundColor: C.ink1 },
  shiftChipOff: { backgroundColor: C.bgCard, borderWidth: 1, borderColor: C.quiet },
  tableRow: { height: 44, flexDirection: 'row', alignItems: 'center' },
  tableHeadCell: { fontSize: 13, color: C.ink2 },
});
