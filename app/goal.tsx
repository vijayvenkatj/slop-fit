import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { ChoiceChip, CoachCard, NumberField, ResultCard } from '@/components/coach';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { formatShortDate, todayKey } from '@/lib/dates';
import { createPlan, loadCoachSnapshot, saveCheckin, type CoachSnapshot } from '@/db/coach';
import { getSetting } from '@/db/repo';
import type { Phase, PhaseMode, PhaseParams, RateUnit, StepMode } from '@/lib/coach/types';
import { computePhaseTargets, defaultPhaseParams, normalizePhaseParams } from '@/lib/coach/targets';
import { goalDateForWeight, weekdayFullForIndex } from '@/lib/coach/plans';
import { formatNumberGroup } from '@/lib/coach/words';

type GoalKind = 'lose' | 'maintain' | 'gain';
const PACE_PRESETS = ['0.25', '0.5', '0.75', '1.0'];

function modeForGoal(kind: GoalKind): PhaseMode {
  return kind === 'lose' ? 'cut' : kind === 'maintain' ? 'maintain' : 'gain';
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export default function GoalScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);
  const [kind, setKind] = useState<GoalKind>('lose');
  const [goalText, setGoalText] = useState('');
  const [goalTouched, setGoalTouched] = useState(false);
  const [rateText, setRateText] = useState('0.5');
  const [rateCustom, setRateCustom] = useState(false);
  const [rateType, setRateType] = useState<RateUnit>('kg');
  const [defaultStepMode, setDefaultStepMode] = useState<StepMode>('live');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [snap, stepRaw] = await Promise.all([loadCoachSnapshot(todayKey()), getSetting('coachStepMode', 'live')]);
    setSnapshot(snap);
    setDefaultStepMode(stepRaw === 'next' || stepRaw === 'off' ? stepRaw : 'live');
    const current = snap.trendRate.weightKg ?? snap.burn.weightKg;
    if (current > 0) {
      setGoalText(Math.max(0, round1(current - 5)).toFixed(1));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const currentWeight = snapshot ? snapshot.trendRate.weightKg ?? snapshot.burn.weightKg : 0;
  const hasWeight = currentWeight > 0;
  const defaultGoalFor = (k: GoalKind): string => {
    if (!(currentWeight > 0)) return '';
    if (k === 'lose') return Math.max(0, round1(currentWeight - 5)).toFixed(1);
    if (k === 'gain') return round1(currentWeight + 3).toFixed(1);
    return round1(currentWeight).toFixed(1);
  };

  const selectKind = (k: GoalKind) => {
    if (k === kind) return;
    setKind(k);
    if (!goalTouched) setGoalText(defaultGoalFor(k));
    if (k === 'maintain') {
      setRateCustom(false);
      setRateText('0');
    } else if (rateText === '0') {
      setRateText('0.5');
    }
  };

  const parsedGoal = useMemo(() => {
    const n = Number(goalText);
    return goalText.trim() !== '' && Number.isFinite(n) ? n : null;
  }, [goalText]);

  const parsedRate = useMemo(() => {
    const n = Number(rateText);
    return rateText.trim() !== '' && Number.isFinite(n) ? n : 0;
  }, [rateText]);

  const preview = useMemo(() => {
    if (!snapshot) return null;
    const mode = modeForGoal(kind);
    const params = normalizePhaseParams(mode, {
      rateType,
      rate: kind === 'maintain' ? 0 : parsedRate,
      stepMode: defaultStepMode,
    });
    const trendKg = currentWeight;
    const e = snapshot.burnDisplay;
    const base = hasWeight
      ? computePhaseTargets(mode, params, {
          e,
          trendKg,
          bodyFatPct: snapshot.bodyFatPct,
          refeed: false,
          kcalPerKg: snapshot.profile.kcalPerKg,
        })
      : {
          kcal: snapshot.v1Targets.kcal,
          protein: snapshot.v1Targets.protein,
          carbs: snapshot.v1Targets.carbs,
          fat: snapshot.v1Targets.fat,
          intendedKcal: snapshot.v1Targets.kcal,
          carbsZeroedByBudget: false,
        };
    const rateKg = kind === 'maintain' ? 0 : rateType === 'percent' ? (trendKg * parsedRate) / 100 : parsedRate;
    const goalDate =
      hasWeight && parsedGoal !== null && rateKg > 0
        ? goalDateForWeight(trendKg, parsedGoal, rateKg, snapshot.today)
        : null;
    const deltaKcal = hasWeight ? Math.round(Math.abs(e - base.kcal)) : 0;
    return { base, rateKg, goalDate, deltaKcal, mode, params };
  }, [snapshot, kind, rateType, parsedRate, parsedGoal, currentWeight, hasWeight, defaultStepMode]);

  const diffKg = parsedGoal !== null ? Math.abs(parsedGoal - currentWeight) : null;
  const goalDirectionWord = kind === 'lose' ? 'lose' : kind === 'gain' ? 'gain' : 'maintain';
  const goalHelper =
    currentWeight > 0
      ? parsedGoal !== null
        ? kind === 'maintain'
          ? `You're ${currentWeight.toFixed(1)} kg now (weight trend).`
          : `You're ${currentWeight.toFixed(1)} kg now (weight trend), so ${(diffKg ?? 0).toFixed(1)} kg to ${kind === 'lose' ? 'lose' : 'gain'}.`
        : `You're ${currentWeight.toFixed(1)} kg now (weight trend).`
      : '';
  void goalDirectionWord;

  const start = async (openPlan: boolean) => {
    if (!snapshot || saving) return;
    setSaving(true);
    try {
      const mode = modeForGoal(kind);
      const stepMode = mode === 'maintain' ? 'off' : defaultStepMode;
      const params: PhaseParams = {
        rateType,
        rate: kind === 'maintain' ? 0 : parsedRate,
        stepMode,
        ...(kind === 'maintain' ? { goalWeightKg: parsedGoal } : {}),
      };
      const phase: Phase = {
        position: 0,
        mode,
        startDate: todayKey(),
        endWeeks: null,
        endWeightKg: kind === 'maintain' ? null : parsedGoal,
        endDate: null,
        params,
      };
      await createPlan('My plan', [phase]);
      // Pin the first week's estimate once a weigh-in exists. Without one the
      // plan starts on the live burn so the first weigh-in personalises targets.
      if (hasWeight && snapshot.burnDisplay > 0) {
        await saveCheckin({
          date: snapshot.today,
          eFormula: snapshot.burn.formula,
          eObserved: snapshot.burn.observed,
          eUsed: snapshot.burnDisplay,
          confidence: snapshot.burn.confidence,
          countedDays: snapshot.burn.countedDays,
          weighIns: snapshot.burn.weighIns,
          trendStart: snapshot.burn.trendStart,
          trendEnd: snapshot.burn.trendEnd,
          proposed: null,
          decision: 'start',
          applied: {
            appliedFrom: snapshot.today,
            eUsed: snapshot.burnDisplay,
            targets: preview?.base
              ? {
                  kcal: preview.base.kcal,
                  protein: preview.base.protein,
                  carbs: preview.base.carbs,
                  fat: preview.base.fat,
                }
              : undefined,
          },
        });
      }
      notifyDataChanged();
      haptics.confirm();
      if (openPlan) {
        router.replace('/plan');
      } else if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/progress');
      }
    } catch {
      haptics.reject();
      showToast({ message: 'Could not start that plan' });
    } finally {
      setSaving(false);
    }
  };

  if (!snapshot) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton label="Close" />
        </View>
      </View>
    );
  }

  const activePace = rateCustom ? 'Other' : PACE_PRESETS.includes(rateText) ? rateText : 'Other';
  const checkinDay = weekdayFullForIndex(snapshot.profile.checkinWeekday);
  const goalWord = kind === 'lose' ? 'Lose' : kind === 'maintain' ? 'Maintain' : 'Gain';
  const resultLine =
    kind === 'maintain'
      ? `Stay around ${parsedGoal !== null ? parsedGoal.toFixed(1) : '—'} kg.`
      : preview?.goalDate
        ? `Reach ${parsedGoal !== null ? parsedGoal.toFixed(1) : '—'} kg around ${formatShortDate(preview.goalDate)}.`
        : `Reach ${parsedGoal !== null ? parsedGoal.toFixed(1) : '—'} kg at your own pace.`;
  const ruleLine = !hasWeight
    ? 'Log your first weigh-in to personalise this plan. Default targets apply until then.'
    : kind === 'maintain'
      ? `Eat your daily burn, ${formatNumberGroup(snapshot.burnDisplay)} kcal. Checked every ${checkinDay} and adjusted to how your weight actually moves.`
      : preview
        ? `Daily burn ${formatNumberGroup(snapshot.burnDisplay)} ${kind === 'lose' ? 'minus' : 'plus'} ${formatNumberGroup(preview.deltaKcal)}. Checked every ${checkinDay} and adjusted to how your weight actually moves.`
        : '';

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton label="Close" />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Set a goal</Text>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 12 }}>
          <Text style={{ fontSize: 20 }}>What do you want to do?</Text>
          <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Goal">
            {(
              [
                { key: 'lose', label: 'Lose', icon: 'arrowDown' },
                { key: 'maintain', label: 'Maintain', icon: 'minus' },
                { key: 'gain', label: 'Gain', icon: 'arrowUp' },
              ] as const
            ).map((g) => {
              const active = kind === g.key;
              return (
                <Pressable
                  key={g.key}
                  accessibilityRole="radio"
                  accessibilityLabel={g.label}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    haptics.segmentTick();
                    selectKind(g.key);
                  }}
                  style={{
                    flex: 1,
                    height: 96,
                    borderRadius: 22,
                    backgroundColor: active ? C.ink1 : C.bgSunken,
                    padding: 14,
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                  }}
                >
                  <Icon name={g.icon} size={22} color={active ? C.inkInverse : C.ink1} strokeWidth={1.8} />
                  <Text style={{ fontSize: 15, color: active ? C.inkInverse : C.ink1 }}>{g.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </CoachCard>

        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 12 }}>
          <Text style={{ fontSize: 20 }}>Goal weight</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <NumberField
              title="Goal weight"
              accessibilityLabel="Goal weight in kg"
              value={goalText}
              onChange={(v) => {
                setGoalTouched(true);
                setGoalText(v);
              }}
              style={{ flex: 1, height: 56, borderRadius: 16, justifyContent: 'flex-start' }}
              textStyle={{ fontSize: 24, fontWeight: '300', textAlign: 'left' }}
            />
            <Text style={{ fontSize: 16, color: C.ink2 }}>kg</Text>
          </View>
          <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 19 }}>{goalHelper}</Text>
        </CoachCard>

        {kind !== 'maintain' ? (
          <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 12 }}>
            <Text style={{ fontSize: 20 }}>How fast?</Text>
            <View style={{ flexDirection: 'row', gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel="Pace in kg per week">
              {[...PACE_PRESETS, 'Other'].map((p) => {
                const active = activePace === p;
                return (
                  <Pressable
                    key={p}
                    accessibilityRole="radio"
                    accessibilityLabel={p}
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      haptics.segmentTick();
                      if (p === 'Other') setRateCustom(true);
                      else {
                        setRateCustom(false);
                        setRateText(p);
                      }
                    }}
                    style={{
                      flex: 1,
                      height: 56,
                      borderRadius: 18,
                      backgroundColor: active ? C.ink1 : C.bgSunken,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: p === 'Other' ? 13 : 16, color: active ? C.inkInverse : C.ink1 }}>{p}</Text>
                  </Pressable>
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
            <Text style={{ fontSize: 14, color: C.ink2 }}>
              {rateType === 'percent' ? '% of body weight per week.' : 'kg per week.'} Pick any pace; the coach follows it.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={rateType === 'percent' ? 'Use kg per week' : 'Use percent of body weight per week'}
              onPress={() => {
                haptics.segmentTick();
                setRateType((t) => (t === 'percent' ? 'kg' : 'percent'));
              }}
              style={{ alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' }}
            >
              <Text style={{ fontSize: 13, textDecorationLine: 'underline' }}>
                {rateType === 'percent' ? 'Use kg instead' : 'Use % of body weight instead'}
              </Text>
            </Pressable>
          </CoachCard>
        ) : null}

        <ResultCard
          title="Your plan"
          kcal={preview?.base.kcal ?? 0}
          kcalUnit="kcal a day"
          lines={
            <>
              <Text style={{ fontSize: 15, lineHeight: 21 }}>{resultLine}</Text>
              <Text style={{ fontSize: 13, color: C.ink2, lineHeight: 18 }}>{ruleLine}</Text>
            </>
          }
        />

        <PrimaryButton label="Start" onPress={() => start(false)} disabled={saving} silent />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Build a plan with several phases"
          onPress={() => {
            haptics.tap();
            start(true);
          }}
          style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ fontSize: 15 }}>Build a plan with several phases</Text>
        </Pressable>
      </ScrollView>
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
});
