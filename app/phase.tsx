import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import {
  ChoiceChip,
  CoachCard,
  NumberField,
  PillSegmented,
  ResultCard,
  STEP_MODE_OPTIONS,
  WeekdayPicker,
} from '@/components/coach';
import { DatePickerModal } from '@/components/DatePickerModal';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { addDaysKey, formatShortDate, todayKey } from '@/lib/dates';
import { getActivePlan, getPlan, checkinRecord, replacePlanPhases, loadCoachSnapshot, type CoachSnapshot } from '@/db/coach';
import { getSetting } from '@/db/repo';
import type { Phase, PhaseMode, PhaseParams, Plan, RateUnit, StepMode } from '@/lib/coach/types';
import {
  computePhaseTargets,
  defaultPhaseParams,
  normalizePhaseParams,
  PSMF_MICRO_PRESET,
} from '@/lib/coach/targets';
import { goalDateForWeight, phaseActionWord } from '@/lib/coach/plans';
import { formatNumberGroup, phaseModeWord, stepModeWord } from '@/lib/coach/words';

const PACE_PRESETS = ['0.25', '0.5', '0.75', '1.0'];

type EndKind = 'weight' | 'weeks' | 'date' | 'none';
type OptionKey = 'refeed' | 'steps' | 'cycling' | 'overrides' | 'micros' | 'ends' | null;

function parseNum(text: string, fallback: number): number {
  const cleaned = text.trim();
  if (cleaned === '') return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function parseOptional(text: string): number | null {
  const cleaned = text.trim();
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function numText(v: number | null | undefined, fallback = ''): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return fallback;
  return String(v);
}

function endKindOf(phase: Phase): EndKind {
  if (phase.endWeightKg !== null && phase.endWeightKg !== undefined) return 'weight';
  if (phase.endWeeks !== null && phase.endWeeks !== undefined) return 'weeks';
  if (phase.endDate) return 'date';
  return 'none';
}

function endsSummary(kind: EndKind, weight: string, weeks: string, date: string): string {
  if (kind === 'weight') return weight ? `When I reach ${weight} kg` : 'When I reach';
  if (kind === 'weeks') return weeks ? `After ${weeks} weeks` : 'After';
  if (kind === 'date') return date ? `On ${formatShortDate(date)}` : 'On a date';
  return 'No end';
}

function weekdaySummary(days: number[]): string {
  if (days.length === 0) return 'None';
  const short = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return days.map((d) => short[d]).join(', ');
}

export default function PhaseScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    index?: string;
    planId?: string;
    proposed?: string;
    dueDate?: string;
    kcal?: string;
    protein?: string;
    carbs?: string;
    fat?: string;
    mode?: string;
  }>();
  const isNew = params.index === 'new' || params.index === undefined;
  const editIndex = isNew ? -1 : Number(params.index);
  const { showToast } = useToast();

  const [ready, setReady] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);
  const [saving, setSaving] = useState(false);
  const existingGoalWeightRef = useRef<number | null>(null);

  const [mode, setMode] = useState<PhaseMode>('cut');
  const [rateType, setRateType] = useState<RateUnit>('kg');
  const [rateText, setRateText] = useState('0.5');
  const [rateCustom, setRateCustom] = useState(false);
  const [endKind, setEndKind] = useState<EndKind>('weight');
  const [endWeightText, setEndWeightText] = useState('');
  const [endWeeksText, setEndWeeksText] = useState('');
  const [endDate, setEndDate] = useState('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [openOption, setOpenOption] = useState<OptionKey>(null);

  const [proteinPerKgText, setProteinPerKgText] = useState('2.0');
  const [fatPerKgText, setFatPerKgText] = useState('0.8');
  const [overrideKcal, setOverrideKcal] = useState('');
  const [overrideProtein, setOverrideProtein] = useState('');
  const [overrideCarbs, setOverrideCarbs] = useState('');
  const [overrideFat, setOverrideFat] = useState('');
  const [refeedDays, setRefeedDays] = useState<number[]>([]);
  const [refeedCountText, setRefeedCountText] = useState('');
  const [stepMode, setStepMode] = useState<StepMode>('live');
  const [cycling, setCycling] = useState(true);
  const [plannedStepsText, setPlannedStepsText] = useState('');
  const [refeedDaysOpen, setRefeedDaysOpen] = useState(true);

  const [psmfProteinText, setPsmfProteinText] = useState('2.6');
  const [psmfCarbText, setPsmfCarbText] = useState('30');
  const [psmfFatText, setPsmfFatText] = useState('20');
  const [psmfRefeedFatText, setPsmfRefeedFatText] = useState('50');
  const [psmfBodyFatText, setPsmfBodyFatText] = useState('');
  const [micros, setMicros] = useState<Record<string, string>>({
    sodium: String(PSMF_MICRO_PRESET.sodium),
    potassium: String(PSMF_MICRO_PRESET.potassium),
    magnesium: String(PSMF_MICRO_PRESET.magnesium),
    calcium: String(PSMF_MICRO_PRESET.calcium),
  });
  const [microsCustom, setMicrosCustom] = useState(false);

  const [manualKcal, setManualKcal] = useState('2000');
  const [manualProtein, setManualProtein] = useState('150');
  const [manualCarbs, setManualCarbs] = useState('225');
  const [manualFat, setManualFat] = useState('65');

  const load = useCallback(async () => {
    const [snap, p, defaultStep] = await Promise.all([
      loadCoachSnapshot(todayKey()),
      params.planId ? getPlan(Number(params.planId)) : getActivePlan(),
      getSetting('coachStepMode', 'live'),
    ]);
    setSnapshot(snap);
    const activePlan = p ?? snap.activePlan;
    setPlan(activePlan);
    const defaultModeStep: StepMode = defaultStep === 'next' || defaultStep === 'off' ? defaultStep : 'live';
    if (activePlan && !isNew && editIndex >= 0 && activePlan.phases[editIndex]) {
      const phase = activePlan.phases[editIndex];
      const np = normalizePhaseParams(phase.mode, phase.params);
      existingGoalWeightRef.current = phase.params.goalWeightKg ?? null;
      setMode(phase.mode);
      setRateType(np.rateType);
      setRateText(String(np.rate));
      setRateCustom(!PACE_PRESETS.includes(String(np.rate)));
      setEndKind(endKindOf(phase));
      setEndWeightText(numText(phase.endWeightKg));
      setEndWeeksText(numText(phase.endWeeks));
      setEndDate(phase.endDate ?? '');
      setProteinPerKgText(String(np.proteinPerKg));
      setFatPerKgText(String(np.fatPerKg));
      setOverrideKcal(params.proposed === '1' && params.kcal ? params.kcal : numText(np.overrides.kcal));
      setOverrideProtein(params.proposed === '1' && params.protein ? params.protein : numText(np.overrides.protein));
      setOverrideCarbs(params.proposed === '1' && params.carbs ? params.carbs : numText(np.overrides.carbs));
      setOverrideFat(params.proposed === '1' && params.fat ? params.fat : numText(np.overrides.fat));
      if (params.proposed === '1') setOpenOption('overrides');
      setRefeedDays(np.refeedDays);
      setRefeedCountText(np.refeedCount ? String(np.refeedCount) : '');
      setStepMode(np.stepMode);
      setCycling(np.cycling);
      setPlannedStepsText(numText(np.plannedSteps));
      setPsmfProteinText(String(np.psmfProteinPerKg));
      setPsmfCarbText(String(np.psmfCarbCap));
      setPsmfFatText(String(np.psmfFatCap));
      setPsmfRefeedFatText(String(np.psmfRefeedFatCap));
      setPsmfBodyFatText(numText(np.bodyFatPct));
      if (np.micros && phase.mode === 'psmf') {
        setMicros({
          sodium: numText(np.micros.sodium),
          potassium: numText(np.micros.potassium),
          magnesium: numText(np.micros.magnesium),
          calcium: numText(np.micros.calcium),
        });
        setMicrosCustom(phase.params.micros !== undefined && phase.params.micros !== null);
      } else if (np.micros && phase.params.micros) {
        setMicros({
          sodium: numText(np.micros.sodium),
          potassium: numText(np.micros.potassium),
          magnesium: numText(np.micros.magnesium),
          calcium: numText(np.micros.calcium),
        });
        setMicrosCustom(true);
      } else {
        setMicros({ sodium: '', potassium: '', magnesium: '', calcium: '' });
        setMicrosCustom(false);
      }
      if (np.manual) {
        setManualKcal(String(np.manual.kcal));
        setManualProtein(String(np.manual.protein));
        setManualCarbs(String(np.manual.carbs));
        setManualFat(String(np.manual.fat));
      }
      setRefeedDaysOpen(np.refeedDays.length > 0);
    } else {
      const modeParam = params.mode;
      const initialMode: PhaseMode =
        modeParam === 'psmf' ||
        modeParam === 'diet_break' ||
        modeParam === 'maintain' ||
        modeParam === 'gain' ||
        modeParam === 'manual'
          ? modeParam
          : 'cut';
      const defaults = defaultPhaseParams(initialMode);
      setMode(initialMode);
      setRateType(defaults.rateType);
      setRateText(String(defaults.rate));
      setEndKind('weeks');
      setEndWeeksText('4');
      setStepMode(
        initialMode === 'psmf' || initialMode === 'manual'
          ? 'off'
          : initialMode === 'maintain' || initialMode === 'diet_break'
            ? 'live'
            : defaultModeStep,
      );
      setCycling(initialMode !== 'psmf' && initialMode !== 'manual');
      setProteinPerKgText(String(defaults.proteinPerKg));
      setFatPerKgText(String(defaults.fatPerKg));
      setRefeedDays([]);
      if (params.proposed === '1') {
        setOverrideKcal(params.kcal ?? '');
        setOverrideProtein(params.protein ?? '');
        setOverrideCarbs(params.carbs ?? '');
        setOverrideFat(params.fat ?? '');
        setOpenOption('overrides');
      }
      if (initialMode === 'psmf') {
        setMicros({
          sodium: String(PSMF_MICRO_PRESET.sodium),
          potassium: String(PSMF_MICRO_PRESET.potassium),
          magnesium: String(PSMF_MICRO_PRESET.magnesium),
          calcium: String(PSMF_MICRO_PRESET.calcium),
        });
        setMicrosCustom(false);
      }
    }
    setReady(true);
  }, [
    editIndex,
    isNew,
    params.planId,
    params.proposed,
    params.kcal,
    params.protein,
    params.carbs,
    params.fat,
    params.mode,
  ]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => setReady(true));
    }, [load]),
  );

  const changeMode = (next: PhaseMode) => {
    if (next === mode) return;
    setMode(next);
    const d = defaultPhaseParams(next);
    if (next === 'psmf' || next === 'manual') {
      setCycling(false);
    } else {
      setCycling(true);
    }
    if (next === 'psmf') {
      setStepMode('off');
      setMicros({
        sodium: String(PSMF_MICRO_PRESET.sodium),
        potassium: String(PSMF_MICRO_PRESET.potassium),
        magnesium: String(PSMF_MICRO_PRESET.magnesium),
        calcium: String(PSMF_MICRO_PRESET.calcium),
      });
      setMicrosCustom(false);
    } else if (next === 'manual') {
      setStepMode('off');
      setOpenOption(null);
    } else {
      setProteinPerKgText(String(d.proteinPerKg));
      setFatPerKgText(String(d.fatPerKg));
      setRateType('kg');
      setRateText(String(d.rate));
      setRateCustom(false);
      if (next === 'maintain' || next === 'diet_break') setStepMode('live');
      if (next === 'cut' || next === 'gain') setStepMode((prev) => (prev === 'off' ? 'live' : prev));
    }
  };

  const bodyFatForPreview = useMemo(() => {
    const parsed = parseOptional(psmfBodyFatText);
    if (parsed !== null && parsed > 0) return parsed;
    return snapshot?.bodyFatPct ?? null;
  }, [psmfBodyFatText, snapshot?.bodyFatPct]);

  const buildParams = useCallback((): PhaseParams => {
    const base = normalizePhaseParams(mode, {});
    const rateNum = parseNum(rateText, mode === 'cut' ? 0.5 : 0.25);
    const overrides: PhaseParams['overrides'] = {};
    const oKcal = parseOptional(overrideKcal);
    const oP = parseOptional(overrideProtein);
    const oC = parseOptional(overrideCarbs);
    const oF = parseOptional(overrideFat);
    if (oKcal !== null) overrides.kcal = oKcal;
    if (oP !== null) overrides.protein = oP;
    if (oC !== null) overrides.carbs = oC;
    if (oF !== null) overrides.fat = oF;
    const refeedCount = parseOptional(refeedCountText);
    const planned = parseOptional(plannedStepsText);
    const microOut: Record<string, number> = {};
    for (const [k, v] of Object.entries(micros)) {
      const n = parseOptional(v);
      if (n !== null && n > 0) microOut[k] = n;
    }
    const hasMicros = mode === 'psmf' ? true : microsCustom;
    const psmfBf = parseOptional(psmfBodyFatText);
    return {
      rateType,
      rate: rateNum,
      proteinPerKg: parseNum(proteinPerKgText, base.proteinPerKg),
      fatPerKg: parseNum(fatPerKgText, base.fatPerKg),
      psmfProteinPerKg: parseNum(psmfProteinText, base.psmfProteinPerKg),
      psmfCarbCap: parseNum(psmfCarbText, base.psmfCarbCap),
      psmfFatCap: parseNum(psmfFatText, base.psmfFatCap),
      psmfRefeedFatCap: parseNum(psmfRefeedFatText, base.psmfRefeedFatCap),
      refeedDays,
      refeedCount: refeedCount !== null ? refeedCount : 0,
      stepMode,
      cycling: mode === 'psmf' || mode === 'manual' ? false : cycling,
      plannedSteps: planned,
      bodyFatPct: psmfBf,
      overrides,
      manual: {
        kcal: parseNum(manualKcal, 2000),
        protein: parseNum(manualProtein, 150),
        carbs: parseNum(manualCarbs, 225),
        fat: parseNum(manualFat, 65),
      },
      micros: hasMicros ? microOut : undefined,
      goalWeightKg: existingGoalWeightRef.current,
    };
  }, [
    mode,
    rateType,
    rateText,
    proteinPerKgText,
    fatPerKgText,
    psmfProteinText,
    psmfCarbText,
    psmfFatText,
    psmfRefeedFatText,
    refeedDays,
    refeedCountText,
    stepMode,
    cycling,
    plannedStepsText,
    psmfBodyFatText,
    overrideKcal,
    overrideProtein,
    overrideCarbs,
    overrideFat,
    manualKcal,
    manualProtein,
    manualCarbs,
    manualFat,
    micros,
    microsCustom,
  ]);

  const preview = useMemo(() => {
    if (!snapshot) return null;
    const p = buildParams();
    const eff = normalizePhaseParams(mode, p);
    const trendKg = snapshot.trendRate.weightKg ?? snapshot.burn.weightKg;
    const hasBasis = trendKg > 0 && snapshot.currentE > 0;
    const fallback = {
      kcal: snapshot.v1Targets.kcal,
      protein: snapshot.v1Targets.protein,
      carbs: snapshot.v1Targets.carbs,
      fat: snapshot.v1Targets.fat,
      intendedKcal: snapshot.v1Targets.kcal,
      carbsZeroedByBudget: false,
    };
    const base = hasBasis
      ? computePhaseTargets(mode, eff, {
          e: snapshot.currentE,
          trendKg,
          bodyFatPct: eff.bodyFatPct ?? snapshot.bodyFatPct,
          refeed: false,
          kcalPerKg: snapshot.profile.kcalPerKg,
          overrides: eff.overrides,
        })
      : fallback;
    const refeed = hasBasis
      ? computePhaseTargets(mode, eff, {
          e: snapshot.currentE,
          trendKg,
          bodyFatPct: eff.bodyFatPct ?? snapshot.bodyFatPct,
          refeed: true,
          kcalPerKg: snapshot.profile.kcalPerKg,
          overrides: eff.overrides,
        })
      : fallback;
    const leanKg = trendKg * (1 - (bodyFatForPreview ?? 20) / 100);
    const rateKg = eff.rateType === 'percent' ? (trendKg * eff.rate) / 100 : eff.rate;
    const targetWeight = parseOptional(endWeightText);
    const estimatedGoalDate =
      targetWeight !== null && trendKg > 0
        ? goalDateForWeight(trendKg, targetWeight, Math.abs(rateKg), snapshot.today)
        : null;
    return { base, refeed, leanKg, trendKg, rateKg, estimatedGoalDate, eff };
  }, [snapshot, mode, buildParams, bodyFatForPreview, endWeightText]);

  const onSave = async () => {
    if (!plan || saving) return;
    setSaving(true);
    try {
      const phases = [...plan.phases];
      const existing = !isNew && editIndex >= 0 ? phases[editIndex] : null;
      let startDate = existing?.startDate ?? todayKey();
      if (!existing && phases.length > 0) {
        const tl = snapshot?.timeline;
        const last = tl?.phases[tl.phases.length - 1];
        if (last?.actualEndDate) startDate = addDaysKey(last.actualEndDate, 1);
        else if (last?.estimatedEndDate) startDate = addDaysKey(last.estimatedEndDate, 1);
        else startDate = todayKey();
      }
      const p = buildParams();
      if (existing) {
        const oldCycling = normalizePhaseParams(existing.mode, existing.params).cycling;
        if (cycling !== oldCycling) {
          p.cyclingFrom = addDaysKey(todayKey(), 1);
          p.cyclingPrev = oldCycling;
        } else {
          if (existing.params.cyclingFrom) p.cyclingFrom = existing.params.cyclingFrom;
          if (typeof existing.params.cyclingPrev === 'boolean') p.cyclingPrev = existing.params.cyclingPrev;
        }
      }
      const endWeight = endKind === 'weight' ? parseOptional(endWeightText) : null;
      const endWeeks = endKind === 'weeks' ? parseOptional(endWeeksText) : null;
      const endDateOut = endKind === 'date' ? endDate || null : null;
      const nextPhase: Phase = {
        id: existing?.id,
        planId: plan.id,
        position: existing ? existing.position : phases.length,
        mode,
        startDate,
        endWeeks,
        endWeightKg: endWeight,
        endDate: endDateOut,
        params: p,
      };
      if (existing) phases[editIndex] = nextPhase;
      else phases.push(nextPhase);
      const normalized = phases.map((ph, idx) => ({ ...ph, position: idx }));
      let checkin;
      if (params.dueDate) {
        if (snapshot?.dueCheckinDate !== params.dueDate || snapshot.activePlan?.id !== plan.id || !preview) {
          showToast({ message: 'Check-in changed. Reopen it from Today.' });
          return;
        }
        const { kcal, protein, carbs, fat } = preview.base;
        checkin = checkinRecord(snapshot, 'change', { kcal, protein, carbs, fat });
      }
      await replacePlanPhases(plan.id!, normalized, checkin);
      notifyDataChanged();
      haptics.confirm();
      if (router.canGoBack()) router.back();
      else router.replace('/plan');
    } catch {
      haptics.reject();
      showToast({ message: 'Could not save phase' });
    } finally {
      setSaving(false);
    }
  };

  if (!ready || !snapshot) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  const showPsmf = mode === 'psmf';
  const advanced = snapshot.profile.advancedDiets;
  const typeOptions: PhaseMode[] = ['cut', 'maintain', 'gain', 'diet_break', 'manual'];
  if (advanced || mode === 'psmf') typeOptions.push('psmf');
  const showPace = mode === 'cut' || mode === 'gain';
  const base = preview?.base;
  const trendKg = preview?.trendKg ?? snapshot.burn.weightKg;

  const paceChips = [...PACE_PRESETS, 'Other'];
  const activePace = rateCustom ? 'Other' : PACE_PRESETS.includes(rateText) ? rateText : 'Other';

  const endsValue = endsSummary(endKind, endWeightText, endWeeksText, endDate);
  const refeedSummary = refeedDays.length > 0 ? weekdaySummary(refeedDays) : refeedCountText ? `${refeedCountText} a week` : 'None';
  const hasOverrides = [overrideKcal, overrideProtein, overrideCarbs, overrideFat].some((v) => v.trim() !== '');
  const microsSummary = microsCustom ? 'Custom' : showPsmf ? 'Preset' : 'Default';
  const refeedNames = refeedDays
    .slice()
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((d) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]);

  const renderEndsEditor = () => (
    <View style={{ gap: 0 }}>
      <View style={[styles.endRow, { borderTopWidth: 0 }]}>
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel="When I reach"
          accessibilityState={{ selected: endKind === 'weight' }}
          onPress={() => {
            haptics.segmentTick();
            setEndKind('weight');
          }}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}
        >
          <View style={[styles.radioRing, { borderColor: endKind === 'weight' ? C.ink1 : C.dockIdle }]}>
            {endKind === 'weight' ? <View style={styles.radioDot} /> : null}
          </View>
          <Text style={{ fontSize: 16 }}>When I reach</Text>
        </Pressable>
        <NumberField
          title="End weight"
          accessibilityLabel="End weight in kg"
          value={endWeightText}
          unit="kg"
          onChange={setEndWeightText}
          style={{ width: 108, backgroundColor: C.bgSunken }}
        />
      </View>
      <View style={[styles.endRow, { borderTopWidth: 1 }]}>
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel="After weeks"
          accessibilityState={{ selected: endKind === 'weeks' }}
          onPress={() => {
            haptics.segmentTick();
            setEndKind('weeks');
          }}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}
        >
          <View style={[styles.radioRing, { borderColor: endKind === 'weeks' ? C.ink1 : C.dockIdle }]}>
            {endKind === 'weeks' ? <View style={styles.radioDot} /> : null}
          </View>
          <Text style={{ fontSize: 16 }}>After</Text>
        </Pressable>
        <NumberField
          title="Weeks"
          accessibilityLabel="End after weeks"
          value={endWeeksText}
          unit="weeks"
          allowDecimal={false}
          onChange={setEndWeeksText}
          style={{ width: 118, backgroundColor: C.bgSunken }}
        />
      </View>
      <View style={[styles.endRow, { borderTopWidth: 1 }]}>
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel="On a date"
          accessibilityState={{ selected: endKind === 'date' }}
          onPress={() => {
            haptics.segmentTick();
            setEndKind('date');
          }}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}
        >
          <View style={[styles.radioRing, { borderColor: endKind === 'date' ? C.ink1 : C.dockIdle }]}>
            {endKind === 'date' ? <View style={styles.radioDot} /> : null}
          </View>
          <Text style={{ fontSize: 16 }}>On a date</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="End date"
          onPress={() => {
            haptics.tap();
            setDatePickerOpen(true);
          }}
          style={[styles.dateField, { borderColor: endDate ? C.ink1 : C.line }]}
        >
          <Icon name="calendar" size={15} color={C.ink2} />
          <Text style={{ fontSize: 14 }}>{endDate ? formatShortDate(endDate) : 'Pick date'}</Text>
        </Pressable>
      </View>
      {preview?.estimatedGoalDate && endKind === 'weight' ? (
        <Text style={{ fontSize: 13, color: C.ink2, paddingBottom: 8 }}>
          Around {formatShortDate(preview.estimatedGoalDate)} at this pace.
        </Text>
      ) : null}
    </View>
  );

  const renderOverrides = () => (
    <View style={{ gap: 10, paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 12, color: C.ink2 }}>Protein g/kg</Text>
          <NumberField title="Protein g/kg" value={proteinPerKgText} onChange={setProteinPerKgText} style={{ width: '100%' }} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 12, color: C.ink2 }}>Fat g/kg</Text>
          <NumberField title="Fat g/kg" value={fatPerKgText} onChange={setFatPerKgText} style={{ width: '100%' }} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 12, color: C.ink2 }}>Kcal override</Text>
          <NumberField title="Kcal override" value={overrideKcal} placeholder="Auto" onChange={setOverrideKcal} style={{ width: '100%' }} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 12, color: C.ink2 }}>Protein g</Text>
          <NumberField title="Protein override" value={overrideProtein} placeholder="Auto" onChange={setOverrideProtein} style={{ width: '100%' }} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 12, color: C.ink2 }}>Carbs g</Text>
          <NumberField title="Carbs override" value={overrideCarbs} placeholder="Auto" onChange={setOverrideCarbs} style={{ width: '100%' }} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: 12, color: C.ink2 }}>Fat g</Text>
          <NumberField title="Fat override" value={overrideFat} placeholder="Auto" onChange={setOverrideFat} style={{ width: '100%' }} />
        </View>
      </View>
    </View>
  );

  const renderMicros = () => (
    <View style={{ gap: 10, paddingBottom: 12 }}>
      {[
        { key: 'sodium', label: 'Sodium', unit: 'mg' },
        { key: 'potassium', label: 'Potassium', unit: 'mg' },
        { key: 'magnesium', label: 'Magnesium', unit: 'mg' },
        { key: 'calcium', label: 'Calcium', unit: 'mg' },
      ].map((m) => (
        <View key={m.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
          <Text style={{ flex: 1, fontSize: 15 }}>{m.label}</Text>
          <NumberField
            title={`${m.label} target`}
            value={micros[m.key] ?? ''}
            unit={m.unit}
            onChange={(v) => {
              setMicrosCustom(true);
              setMicros((cur) => ({ ...cur, [m.key]: v }));
            }}
            style={{ width: 108 }}
          />
        </View>
      ))}
    </View>
  );

  const renderStepsEditor = () => (
    <View style={{ gap: 10, paddingBottom: 12 }}>
      <PillSegmented
        accessibilityLabel="Extra steps"
        options={STEP_MODE_OPTIONS}
        value={stepMode}
        fontSize={13}
        onChange={setStepMode}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15 }}>Daily step goal</Text>
          <Text style={{ fontSize: 12, color: C.ink2 }}>
            {plannedStepsText ? 'for this phase' : `uses ${formatNumberGroup(snapshot.profile.stepGoal)} from settings`}
          </Text>
        </View>
        <NumberField
          title="Daily step goal"
          value={plannedStepsText}
          unit="steps"
          allowDecimal={false}
          placeholder={String(snapshot.profile.stepGoal)}
          onChange={setPlannedStepsText}
          style={{ width: 120 }}
        />
      </View>
    </View>
  );

  const renderRefeedEditor = () => (
    <View style={{ gap: 10, paddingBottom: 12 }}>
      <WeekdayPicker
        selected={refeedDays}
        onToggle={(day) =>
          setRefeedDays((cur) => (cur.includes(day) ? cur.filter((d) => d !== day) : [...cur, day]))
        }
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 15 }}>Or days a week</Text>
          <Text style={{ fontSize: 12, color: C.ink2 }}>picked evenly across the week</Text>
        </View>
        <NumberField
          title="Refeed days a week"
          value={refeedCountText}
          allowDecimal={false}
          placeholder="0"
          onChange={setRefeedCountText}
          style={{ width: 84 }}
        />
      </View>
    </View>
  );

  const moreRow = (
    key: Exclude<OptionKey, null>,
    label: string,
    value: string,
  ) => {
    const open = openOption === key;
    return (
      <Pressable
        key={key}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          haptics.tap();
          setOpenOption((cur) => (cur === key ? null : key));
        }}
        style={[styles.moreRow, { borderTopWidth: 1, borderTopColor: C.line }]}
      >
        <Text style={{ flex: 1, fontSize: 16 }}>{label}</Text>
        <Text style={{ fontSize: 14, color: C.ink2 }} numberOfLines={1}>
          {value}
        </Text>
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={16} color={C.ink1} />
      </Pressable>
    );
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Edit phase</Text>
      </View>
      <ScrollView
        contentContainerStyle={{ gap: 12, paddingBottom: 16 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 12 }}>
          <Text style={{ fontSize: 20 }}>Type</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {typeOptions.map((m) => (
              <ChoiceChip
                key={m}
                label={phaseModeWord(m)}
                selected={mode === m}
                onPress={() => changeMode(m)}
              />
            ))}
          </View>
          {showPsmf ? (
            <Text style={{ fontSize: 13, color: C.ink2 }}>
              PSMF shows here because Advanced diets is on in Coach settings.
            </Text>
          ) : null}
        </CoachCard>

        {!showPsmf && showPace ? (
          <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 12 }}>
            <Text style={{ fontSize: 20 }}>How fast?</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {paceChips.map((p) => {
                const active = activePace === p;
                return (
                  <ChoiceChip
                    key={p}
                    label={p}
                    selected={active}
                    height={48}
                    fontSize={15}
                    style={{ flex: 1, paddingHorizontal: 0, borderRadius: 18 }}
                    onPress={() => {
                      if (p === 'Other') {
                        setRateCustom(true);
                      } else {
                        setRateCustom(false);
                        setRateText(p);
                      }
                    }}
                  />
                );
              })}
            </View>
            {activePace === 'Other' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={{ flex: 1, fontSize: 15 }}>Your pace</Text>
                <NumberField
                  title="Your pace"
                  value={rateText}
                  unit={rateType === 'percent' ? '% a week' : 'kg a week'}
                  onChange={setRateText}
                  style={{ width: 132 }}
                />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 14, color: C.ink2 }}>
                {rateType === 'percent' ? '% of body weight per week' : 'kg per week'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={rateType === 'percent' ? 'Use kg per week' : 'Use percent of body weight per week'}
                onPress={() => {
                  haptics.segmentTick();
                  setRateType((t) => (t === 'percent' ? 'kg' : 'percent'));
                }}
                style={{ minHeight: 36, justifyContent: 'center' }}
              >
                <Text style={{ fontSize: 13, textDecorationLine: 'underline' }}>
                  {rateType === 'percent' ? 'Use kg' : 'Use % of body weight'}
                </Text>
              </Pressable>
            </View>
          </CoachCard>
        ) : null}

        {mode === 'manual' ? (
          <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 12 }}>
            <Text style={{ fontSize: 20 }}>Manual numbers</Text>
            {[
              { label: 'Calories', value: manualKcal, set: setManualKcal, unit: 'kcal' },
              { label: 'Protein', value: manualProtein, set: setManualProtein, unit: 'g' },
              { label: 'Carbs', value: manualCarbs, set: setManualCarbs, unit: 'g' },
              { label: 'Fat', value: manualFat, set: setManualFat, unit: 'g' },
            ].map((f) => (
              <View key={f.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
                <Text style={{ flex: 1, fontSize: 16 }}>{f.label}</Text>
                <NumberField
                  title={f.label}
                  value={f.value}
                  unit={f.unit}
                  onChange={f.set}
                  style={{ width: 118 }}
                />
              </View>
            ))}
          </CoachCard>
        ) : null}

        {!showPsmf ? (
          <CoachCard style={{ paddingVertical: 8, paddingHorizontal: 20, gap: 0 }}>
            <Text style={{ fontSize: 20, marginTop: 12, marginBottom: 4 }}>Ends</Text>
            {renderEndsEditor()}
          </CoachCard>
        ) : null}

        {showPsmf ? (
          <>
            <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 6 }}>
              <Text style={{ fontSize: 20 }}>PSMF</Text>
              <Text style={{ fontSize: 15, lineHeight: 22, color: C.ink2 }}>
                Very low calories, mostly protein. You set protein, and caps for carbs and fat; calories are what those add up to.
              </Text>
            </CoachCard>
            <CoachCard style={{ paddingVertical: 4, paddingHorizontal: 20, gap: 8 }}>
              <View style={styles.psmfRow}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16 }}>Protein</Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>
                    {`per kg of lean mass (${(preview?.leanKg ?? 0).toFixed(1)} kg) = ${Math.round(parseNum(psmfProteinText, 2.6) * (preview?.leanKg ?? 0))} g`}
                  </Text>
                </View>
                <NumberField
                  title="Protein per kg of lean mass"
                  value={psmfProteinText}
                  allowDecimal
                  onChange={setPsmfProteinText}
                  style={{ width: 72, paddingHorizontal: 8 }}
                />
                <Text style={{ width: 22, fontSize: 13, color: C.ink2 }}>g</Text>
              </View>
              <View style={[styles.psmfRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16 }}>Carbs, at most</Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>total carbs a day</Text>
                </View>
                <NumberField
                  title="Carbs at most"
                  value={psmfCarbText}
                  onChange={setPsmfCarbText}
                  style={{ width: 72, paddingHorizontal: 8 }}
                />
                <Text style={{ width: 22, fontSize: 13, color: C.ink2 }}>g</Text>
              </View>
              <View style={[styles.psmfRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16 }}>Fat, at most</Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>a day</Text>
                </View>
                <NumberField
                  title="Fat at most"
                  value={psmfFatText}
                  onChange={setPsmfFatText}
                  style={{ width: 72, paddingHorizontal: 8 }}
                />
                <Text style={{ width: 22, fontSize: 13, color: C.ink2 }}>g</Text>
              </View>
              {snapshot.bodyFatPct === null ? (
                <View style={[styles.psmfRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: 16 }}>Body fat</Text>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>needed for lean mass</Text>
                  </View>
                  <NumberField
                    title="Body fat"
                    value={psmfBodyFatText}
                    unit="%"
                    onChange={setPsmfBodyFatText}
                    style={{ width: 84, paddingHorizontal: 8 }}
                  />
                </View>
              ) : null}
            </CoachCard>
            <ResultCard
              title="Each PSMF day"
              kcal={base?.kcal ?? 0}
              lines={
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  {[
                    { v: `${base?.protein ?? 0} g`, n: 'protein' },
                    { v: `≤ ${base?.carbs ?? 0} g`, n: 'carbs' },
                    { v: `≤ ${base?.fat ?? 0} g`, n: 'fat' },
                  ].map((m) => (
                    <View key={m.n} style={styles.macroTile}>
                      <Text style={{ fontSize: 18, fontWeight: '300' }}>{m.v}</Text>
                      <Text style={{ fontSize: 12, color: C.ink2 }}>{m.n}</Text>
                    </View>
                  ))}
                </View>
              }
              style={{ backgroundColor: C.bgCard }}
            />
          </>
        ) : (
          <ResultCard
            title="Each day in this phase"
            kcal={base?.kcal ?? 0}
            kcalUnit="kcal"
            lines={
              <>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  {[
                    { v: `${base?.protein ?? 0} g`, n: 'protein' },
                    { v: `${base?.carbs ?? 0} g`, n: 'carbs' },
                    { v: `${base?.fat ?? 0} g`, n: 'fat' },
                  ].map((m) => (
                    <View key={m.n} style={styles.macroTile}>
                      <Text style={{ fontSize: 18, fontWeight: '300' }}>{m.v}</Text>
                      <Text style={{ fontSize: 12, color: C.ink2 }}>{m.n}</Text>
                    </View>
                  ))}
                </View>
                <Text style={{ fontSize: 13, color: C.ink2, marginTop: 4 }}>
                  Updates every check-in as your daily burn changes.
                </Text>
              </>
            }
            style={{ backgroundColor: C.bgCard }}
          />
        )}

        {showPsmf ? (
          <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 10 }}>
            <Text style={{ fontSize: 20 }}>Refeed days</Text>
            <WeekdayPicker
              selected={refeedDays}
              onToggle={(day) =>
                setRefeedDays((cur) => (cur.includes(day) ? cur.filter((d) => d !== day) : [...cur, day]))
              }
            />
            <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 19 }}>
              {refeedNames.length > 0
                ? `${refeedNames.join(', ')}: eat your daily burn, ${formatNumberGroup(Math.round(preview?.refeed.kcal ?? 0))} kcal, with fat up to ${preview?.refeed.fat ?? 0} g.`
                : 'Pick weekdays for refeed days; they use maintenance calories with carbs high and fat low.'}
            </Text>
          </CoachCard>
        ) : null}

        <CoachCard style={{ paddingVertical: 4, paddingHorizontal: 20, gap: 0 }}>
          <Text style={{ fontSize: 15, color: C.ink2, marginTop: 14, marginBottom: 4 }}>More options</Text>
          {!showPsmf ? moreRow('refeed', 'Refeed days', refeedSummary) : null}
          {!showPsmf && openOption === 'refeed' ? <View style={{ paddingTop: 4 }}>{renderRefeedEditor()}</View> : null}
          {moreRow('steps', 'Extra steps', stepModeWord(stepMode))}
          {openOption === 'steps' ? <View style={{ paddingTop: 4 }}>{renderStepsEditor()}</View> : null}
          {!showPsmf && snapshot.profile.trainingWeekdays ? (
            <>
              {moreRow('cycling', 'Training and rest days', cycling ? 'On' : 'Off')}
              {openOption === 'cycling' ? (
                <View style={{ paddingTop: 6, paddingBottom: 12 }}>
                  <PillSegmented
                    accessibilityLabel="Training and rest days"
                    options={[
                      { label: 'On', value: 'on' },
                      { label: 'Off', value: 'off' },
                    ]}
                    value={cycling ? 'on' : 'off'}
                    height={40}
                    fontSize={14}
                    onChange={(v) => setCycling(v === 'on')}
                  />
                  <Text style={{ fontSize: 13, color: C.ink2, marginTop: 8, lineHeight: 18 }}>
                    More calories on days you train, fewer on rest days. Changes start tomorrow.
                  </Text>
                </View>
              ) : null}
            </>
          ) : null}
          {!showPsmf ? moreRow('overrides', 'Protein and fat', hasOverrides ? 'Custom' : 'Auto') : null}
          {!showPsmf && openOption === 'overrides' ? renderOverrides() : null}
          {showPsmf ? moreRow('ends', 'Ends', endsValue) : null}
          {showPsmf && openOption === 'ends' ? (
            <View style={{ paddingTop: 4 }}>{renderEndsEditor()}</View>
          ) : null}
          {moreRow('micros', 'Micronutrient targets', microsSummary)}
          {openOption === 'micros' ? renderMicros() : null}
        </CoachCard>
      </ScrollView>

      <PrimaryButton label="Save" onPress={onSave} disabled={saving} silent style={{ marginTop: 8 }} />

      <DatePickerModal
        visible={datePickerOpen}
        initialDate={endDate || todayKey()}
        onClose={() => setDatePickerOpen(false)}
        onSelect={(d) => {
          setEndDate(d);
          setDatePickerOpen(false);
        }}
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
    marginBottom: 4,
  },
  endRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopColor: C.line,
  },
  radioRing: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: C.ink1,
  },
  dateField: {
    height: 40,
    minWidth: 100,
    borderRadius: 14,
    backgroundColor: C.bgSunken,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  moreRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  psmfRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopColor: C.line,
  },
  macroTile: {
    flex: 1,
    borderRadius: 16,
    backgroundColor: C.bgSunken,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 2,
  },
});
