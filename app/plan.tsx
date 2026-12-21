import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { TickBar } from '@/components/TickBar';
import { Text, Icon } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { notifyDataChanged, onDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { formatShortDate, todayKey } from '@/lib/dates';
import { loadCoachSnapshot, replacePlanPhases, type CoachSnapshot } from '@/db/coach';
import type { Phase } from '@/lib/coach/types';
import {
  computePhaseTargets,
  normalizePhaseParams,
  rateKgPerWeek,
} from '@/lib/coach/targets';
import { goalDateForWeight, phaseActionWord, phaseWord } from '@/lib/coach/plans';
import { formatKgChange, formatPhaseDates } from '@/lib/coach/metrics';
import { goalSummary } from '@/lib/coach/goalSummary';
import { formatNumberGroup } from '@/lib/coach/words';
import { trainingSummary } from '@/lib/coach/training';

function rateText(phase: Phase, trendKg: number): string {
  const p = normalizePhaseParams(phase.mode, phase.params);
  if (p.rateType === 'percent') return `${p.rate}% a week`;
  return `${p.rate} kg a week`;
}

function ruleLine(phase: Phase, snapshot: CoachSnapshot, kcal: number): string {
  const rate = rateText(phase, snapshot.burn.weightKg);
  if (phase.mode === 'cut' || phase.mode === 'gain') {
    return `${rate} · ${formatNumberGroup(kcal)} kcal a day`;
  }
  if (phase.mode === 'maintain' || phase.mode === 'diet_break') {
    return `eat your daily burn · ${formatNumberGroup(kcal)} kcal a day`;
  }
  if (phase.mode === 'psmf') return `high protein, low calories · ${formatNumberGroup(kcal)} kcal a day`;
  return `your own numbers · ${formatNumberGroup(kcal)} kcal a day`;
}

function nextRule(phase: Phase): string {
  if (phase.mode === 'maintain' || phase.mode === 'diet_break') return 'eat your daily burn';
  if (phase.mode === 'cut') return 'lose at your planned pace';
  if (phase.mode === 'gain') return 'gain at your planned pace';
  if (phase.mode === 'psmf') return 'high protein, low calories';
  return 'your own numbers';
}

export default function PlanScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);

  const load = useCallback(async () => {
    const snap = await loadCoachSnapshot(todayKey());
    setSnapshot(snap);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
      const unsub = onDataChanged(() => load().catch(() => {}));
      return unsub;
    }, [load]),
  );

  const snapshotForPhase = (phase: Phase): number => {
    if (!snapshot) return 0;
    const eff = normalizePhaseParams(phase.mode, phase.params);
    const trendKg = snapshot.trendRate.weightKg ?? snapshot.burn.weightKg;
    if (snapshot.currentE <= 0 || trendKg <= 0) return snapshot.v1Targets.kcal;
    const base = computePhaseTargets(phase.mode, eff, {
      e: snapshot.currentE,
      trendKg,
      bodyFatPct: eff.bodyFatPct ?? snapshot.bodyFatPct,
      refeed: false,
      kcalPerKg: snapshot.profile.kcalPerKg,
      overrides: eff.overrides,
    });
    return base.kcal;
  };

  const movePhase = async (delta: -1 | 1) => {
    if (!snapshot?.activePlan || !snapshot.timeline?.current) return;
    const plan = snapshot.activePlan;
    const index = plan.phases.findIndex((p) => p.position === snapshot.timeline!.current!.phase.position);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= plan.phases.length) return;
    const next = [...plan.phases];
    const earliestStart = plan.phases.map((p) => p.startDate).sort()[0] ?? todayKey();
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    const normalized = next.map((p, i) => ({ ...p, position: i }));
    if (normalized.length > 0) normalized[0].startDate = earliestStart;
    await replacePlanPhases(plan.id!, normalized);
    notifyDataChanged();
    haptics.tap();
    await load();
  };

  const deleteCurrent = async () => {
    if (!snapshot?.activePlan || !snapshot.timeline?.current) return;
    const plan = snapshot.activePlan;
    const currentPosition = snapshot.timeline.current.phase.position;
    const before = plan.phases.map((p) => ({ ...p }));
    const deleted = plan.phases.find((p) => p.position === currentPosition);
    const next = plan.phases.filter((p) => p.position !== currentPosition);
    const earliestStart = [deleted?.startDate ?? todayKey(), ...next.map((p) => p.startDate)].sort()[0];
    const normalizedNext = next.map((p, i) => ({ ...p, position: i }));
    if (normalizedNext.length > 0) normalizedNext[0].startDate = earliestStart;
    await replacePlanPhases(plan.id!, normalizedNext);
    notifyDataChanged();
    haptics.tap();
    await load();
    showToast({
      message: 'Deleted phase',
      actionLabel: 'Undo',
      onAction: async () => {
        await replacePlanPhases(plan.id!, before);
        notifyDataChanged();
        await load();
      },
    });
  };

  if (!snapshot) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  const plan = snapshot.activePlan;
  const timeline = snapshot.timeline;
  const current = timeline?.current ?? null;
  const next = timeline?.next ?? null;

  if (!plan || !current) {
    const summary = goalSummary(timeline, kg => `${kg.toFixed(1)} kg`);
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
          <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Your plan</Text>
        </View>
        <View style={[styles.card, { gap: 12, marginTop: 16 }]}>
          <Text style={{ fontSize: 20 }}>{plan ? summary.title : 'No plan yet'}</Text>
          <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>
            {plan ? summary.detail : 'Set a goal to create a plan with calorie and macro targets that update each week.'}
          </Text>
          <PrimaryButton
            label={plan ? 'Add a phase' : 'Set a goal'}
            onPress={() => {
              haptics.tap();
              if (plan) router.push({ pathname: '/phase', params: { index: 'new', planId: String(plan.id) } } as never);
              else router.push('/goal');
            }}
            silent
          />
        </View>
      </View>
    );
  }

  const trendKg = snapshot.trendRate.weightKg ?? snapshot.burn.weightKg;
  const currentMode = current.phase.mode;
  const currentParams = normalizePhaseParams(currentMode, current.phase.params);
  const currentKcal = snapshotForPhase(current.phase);
  const currentRateKg = currentMode === 'cut' || currentMode === 'gain' ? rateKgPerWeek(currentParams, trendKg) : 0;
  const phaseStartLabel = current.startDate ? `Since ${formatShortDate(current.startDate)}` : '';
  let endLabel = '';
  if (current.phase.endWeightKg !== null && current.phase.endWeightKg !== undefined) {
    const est = goalDateForWeight(trendKg, current.phase.endWeightKg, Math.abs(currentRateKg), snapshot.today);
    endLabel = `ends at ${current.phase.endWeightKg.toFixed(1)} kg${est ? `, around ${formatShortDate(est)}` : ''}`;
  } else if (current.phase.endWeeks !== null && current.phase.endWeeks !== undefined) {
    endLabel = `after ${current.phase.endWeeks} weeks`;
  } else if (current.phase.endDate) {
    endLabel = `ends ${formatShortDate(current.phase.endDate)}`;
  }
  const nowMeta = [phaseStartLabel, endLabel].filter(Boolean).join(' · ');
  const estimatedWeeks = current.estimatedWeeks;
  const weekIndex = current.weekIndex;
  const weekLabel = estimatedWeeks
    ? `Week ${weekIndex} of about ${estimatedWeeks}`
    : `Week ${weekIndex}`;
  const weekFraction = estimatedWeeks && estimatedWeeks > 0 ? Math.min(1, weekIndex / estimatedWeeks) : 0;

  const currentIsImplicit = current.implicit;
  const currentPhasePlanIndex = currentIsImplicit
    ? -1
    : plan.phases.findIndex((p) => p.id === current.phase.id || p.position === current.phase.position);
  const canMoveUp = !currentIsImplicit && currentPhasePlanIndex > 0;
  const canMoveDown = !currentIsImplicit && currentPhasePlanIndex >= 0 && currentPhasePlanIndex < plan.phases.length - 1;

  const nextExplicit = next && !next.implicitMaintain ? next.phase : null;
  const nextExplicitIndex = nextExplicit
    ? plan.phases.findIndex((p) => p.id === nextExplicit.id || p.position === nextExplicit.position)
    : -1;

  let nextSubtitle = '';
  if (next) {
    if (next.implicitMaintain) {
      const target = current.phase.endWeightKg;
      const starts =
        current.endReason === 'weeks' && current.estimatedEndDate
          ? `Starts ${formatShortDate(current.estimatedEndDate)}`
          : target !== null && target !== undefined
            ? `Starts when you reach ${target.toFixed(1)} kg`
            : 'Starts when this phase ends';
      nextSubtitle = `${starts} · eat your daily burn`;
    } else if (nextExplicit) {
      let starts = '';
      if (current.endReason === 'weight' && current.phase.endWeightKg !== null && current.phase.endWeightKg !== undefined) {
        starts = `Starts when you reach ${current.phase.endWeightKg.toFixed(1)} kg`;
      } else if (current.estimatedEndDate) {
        starts = `Starts ${formatShortDate(next.startDate ?? current.estimatedEndDate)}`;
      } else if (next.startDate) {
        starts = `Starts ${formatShortDate(next.startDate)}`;
      } else {
        starts = 'Starts when this phase ends';
      }
      nextSubtitle = `${starts} · ${nextRule(nextExplicit)}`;
    }
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Your plan</Text>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: insets.bottom + 24 }} showsVerticalScrollIndicator={false}>
        <Text style={styles.section}>Now</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${phaseActionWord(currentMode)} phase, edit`}
          onPress={() => {
            haptics.tap();
            router.push({
              pathname: '/phase',
              params: currentIsImplicit
                ? { index: 'new', planId: String(plan.id), mode: current.phase.mode }
                : { index: String(currentPhasePlanIndex >= 0 ? currentPhasePlanIndex : 0), planId: String(plan.id) },
            } as never);
          }}
          style={[styles.card, { gap: 8, paddingVertical: 20 }]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 22 }}>{phaseActionWord(currentMode)}</Text>
            <Text style={{ fontSize: 14, color: C.ink2 }}>Edit</Text>
            <Icon name="chevronRight" size={16} color={C.ink1} />
          </View>
          <Text style={{ fontSize: 15 }}>{ruleLine(current.phase, snapshot, currentKcal)}</Text>
          {nowMeta ? <Text style={{ fontSize: 14, color: C.ink2 }}>{nowMeta}</Text> : null}
          <View style={{ marginTop: 6 }}>
            <TickBar
              n={40}
              fraction={weekFraction}
              color={C.ember}
              width={310}
              height={24}
              strokeWidth={4}
              y1={4}
              y2={20}
              accessibilityLabel={weekLabel}
            />
          </View>
          <Text style={{ fontSize: 13, color: C.ink2 }}>{weekLabel}</Text>
        </Pressable>

        {currentIsImplicit ? null : (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 18, paddingHorizontal: 4 }}>
          {canMoveUp ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Move phase earlier"
              onPress={() => movePhase(-1).catch(() => {})}
              style={{ minHeight: 36, justifyContent: 'center' }}
            >
              <Text style={{ fontSize: 13, color: C.ink2 }}>Move earlier</Text>
            </Pressable>
          ) : null}
          {canMoveDown ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Move phase later"
              onPress={() => movePhase(1).catch(() => {})}
              style={{ minHeight: 36, justifyContent: 'center' }}
            >
              <Text style={{ fontSize: 13, color: C.ink2 }}>Move later</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete phase"
            onPress={() => deleteCurrent().catch(() => {})}
            style={{ minHeight: 36, justifyContent: 'center' }}
          >
            <Text style={{ fontSize: 13, color: C.ink2 }}>Delete phase</Text>
          </Pressable>
        </View>
        )}

        <Text style={styles.section}>Next</Text>
        {next ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={next.implicitMaintain ? 'Next: Maintain' : `Next: ${phaseWord(nextExplicit!.mode)}`}
            disabled={!nextExplicit}
            onPress={() => {
              if (!nextExplicit) return;
              haptics.tap();
              router.push({ pathname: '/phase', params: { index: String(nextExplicitIndex), planId: String(plan.id) } } as never);
            }}
            style={styles.nextCard}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 17 }}>
                {next.implicitMaintain ? 'Maintain' : phaseActionWord(nextExplicit!.mode)}
              </Text>
              <Text style={{ fontSize: 13, color: C.ink2 }}>{nextSubtitle}</Text>
            </View>
            {nextExplicit ? <Icon name="chevronRight" size={16} color={C.ink1} /> : null}
          </Pressable>
        ) : (
          <Text style={{ fontSize: 14, color: C.ink2, paddingHorizontal: 4 }}>This is the last phase.</Text>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a phase"
          onPress={() => {
            haptics.tap();
            router.push({ pathname: '/phase', params: { index: 'new', planId: String(plan.id) } } as never);
          }}
          style={styles.addBtn}
        >
          <Icon name="plus" size={18} color={C.ink1} />
          <Text style={{ fontSize: 15 }}>Add a phase</Text>
        </Pressable>
        <Text style={{ fontSize: 13, color: C.ink2, paddingHorizontal: 8, lineHeight: 18 }}>
          For example a diet break, a gain phase, or refeed days.
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Training days"
          onPress={() => {
            haptics.tap();
            router.push('/training-days');
          }}
          style={styles.nextCard}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 16 }}>Training days</Text>
            <Text style={{ fontSize: 13, color: C.ink2 }}>Training and rest days</Text>
          </View>
          <Text style={{ fontSize: 14, color: C.ink2 }} numberOfLines={1}>
            {trainingSummary(
              snapshot.profile.trainingWeekdays ?? 0,
              snapshot.profile.trainingShiftPct ?? 10,
              snapshot.profile.trainingShiftKcal ?? null,
            )}
          </Text>
          <Icon name="chevronRight" size={16} color={C.ink1} />
        </Pressable>

        <Text style={styles.section}>Done</Text>
        <View style={[styles.card, { paddingVertical: 4, paddingHorizontal: 20 }]}>
          {snapshot.phaseHistory.length === 0 ? (
            <Text style={{ fontSize: 14, color: C.ink2, paddingVertical: 16 }}>No finished phases yet.</Text>
          ) : (
            snapshot.phaseHistory.map((row, i) => (
              <View
                key={row.key}
                style={[styles.doneRow, { borderTopWidth: i === 0 ? 0 : 1, borderTopColor: C.line }]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16 }}>{row.name}</Text>
                  <Text style={{ fontSize: 13, color: C.ink2 }}>
                    {`${row.dates}${row.summary ? ` · ${row.summary}` : ''}`}
                  </Text>
                </View>
                <Text style={{ fontSize: 15 }}>{formatKgChange(row.kgChange)}</Text>
              </View>
            ))
          )}
        </View>
        <Text style={{ fontSize: 13, color: C.ink2, paddingHorizontal: 8, lineHeight: 18 }}>
          Changes apply from today. Check-ins adjust the numbers each week.
        </Text>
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
  section: {
    fontSize: 15,
    color: C.ink2,
    marginLeft: 4,
    marginTop: 8,
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
  },
  nextCard: {
    minHeight: 76,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingVertical: 12,
    paddingLeft: 20,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  addBtn: {
    height: 56,
    borderRadius: 26,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.dockIdle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  doneRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
