import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { CoachCard, HowSurePill, OldNewRow } from '@/components/coach';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { todayKey } from '@/lib/dates';
import { loadCoachSnapshot, saveCheckin, type CoachSnapshot } from '@/db/coach';
import type { CheckinDecision, CheckinRecord } from '@/lib/coach/types';
import { checkinWeekRange } from '@/lib/coach/checkin';
import { normalizePhaseParams, rateKgPerWeek } from '@/lib/coach/targets';
import { timelinePhaseForDate } from '@/lib/coach/plans';
import { formatNumberGroup, targetRuleSentence } from '@/lib/coach/words';

function signedAimAbs(snapshot: CoachSnapshot, dueDate: string): number {
  const tl = snapshot.timeline;
  const phase = tl ? timelinePhaseForDate(tl, dueDate)?.phase ?? tl.current?.phase ?? null : null;
  if (!phase) return 0;
  if (phase.mode === 'cut' || phase.mode === 'gain') {
    const p = normalizePhaseParams(phase.mode, phase.params);
    return Math.abs(rateKgPerWeek(p, snapshot.trendRate.weightKg ?? snapshot.burn.weightKg));
  }
  return 0;
}

export default function CheckinScreen() {
  const insets = useSafeAreaInsets();
  const [snapshot, setSnapshot] = useState<CoachSnapshot | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const snap = await loadCoachSnapshot(todayKey());
    setSnapshot(snap);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const proposal = snapshot?.checkinProposal ?? null;
  const dueDate = snapshot?.dueCheckinDate ?? null;
  const rangeLabel = useMemo(() => (dueDate ? checkinWeekRange(dueDate).label : ''), [dueDate]);

  const act = async (decision: CheckinDecision | 'change') => {
    if (!snapshot || !proposal || !dueDate || saving) return;
    if (!snapshot.checkinBurn) return;
    setSaving(true);
    try {
      const useNew = decision === 'use';
      const eUsed = useNew ? proposal.burnNew : proposal.burnOld;
      const appliedTargets = useNew ? proposal.newTargets : proposal.oldTargets ?? proposal.newTargets;
      const record: CheckinRecord = {
        date: dueDate,
        eFormula: snapshot.checkinBurn.formula,
        eObserved: snapshot.checkinBurn.observed,
        eUsed,
        confidence: snapshot.checkinBurn.confidence,
        countedDays: snapshot.checkinBurn.countedDays,
        weighIns: snapshot.checkinBurn.weighIns,
        trendStart: snapshot.checkinBurn.trendStart,
        trendEnd: snapshot.checkinBurn.trendEnd,
        proposed: proposal,
        decision,
        applied: {
          appliedFrom: todayKey(),
          eUsed,
          targets: appliedTargets,
        },
      };
      await saveCheckin(record);
      notifyDataChanged();
      if (decision === 'use') {
        haptics.checkinApplied();
      } else {
        haptics.tap();
      }
      if (decision === 'change' && snapshot.activePlan?.id) {
        const tl = snapshot.timeline;
        const phaseItem = tl ? timelinePhaseForDate(tl, dueDate) ?? tl.current : null;
        const index = phaseItem
          ? snapshot.activePlan.phases.findIndex((p) => p.id === phaseItem.phase.id || p.position === phaseItem.phase.position)
          : -1;
        router.replace({
          pathname: '/phase',
          params:
            index >= 0
              ? {
                  index: String(index),
                  planId: String(snapshot.activePlan.id),
                  proposed: '1',
                  kcal: String(proposal.newTargets.kcal),
                  protein: String(proposal.newTargets.protein),
                  carbs: String(proposal.newTargets.carbs),
                  fat: String(proposal.newTargets.fat),
                }
              : {
                  index: 'new',
                  mode: phaseItem?.phase.mode ?? 'maintain',
                  planId: String(snapshot.activePlan.id),
                  proposed: '1',
                  kcal: String(proposal.newTargets.kcal),
                  protein: String(proposal.newTargets.protein),
                  carbs: String(proposal.newTargets.carbs),
                  fat: String(proposal.newTargets.fat),
                },
        } as never);
        return;
      }
      if (decision === 'use' && snapshot.activePlan?.id) {
        // check-in applied; back to Today/Progress
      }
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch {
      haptics.reject();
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

  if (!proposal || !dueDate) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton label="Close" />
          <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Weekly check-in</Text>
        </View>
        <CoachCard style={{ marginTop: 16, padding: 20, gap: 8 }}>
          <Text style={{ fontSize: 18 }}>No check-in ready</Text>
          <Text style={{ fontSize: 14, color: C.ink2 }}>
            Your next check-in appears on {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][snapshot.profile.checkinWeekday]}.
          </Text>
        </CoachCard>
      </View>
    );
  }

  const oldTargets = proposal.oldTargets ?? proposal.newTargets;
  const newTargets = proposal.newTargets;
  const activeMode =
    (snapshot.timeline ? timelinePhaseForDate(snapshot.timeline, dueDate)?.phase.mode : null) ??
    snapshot.currentPhase?.phase.mode ??
    'maintain';
  const aimAbs = signedAimAbs(snapshot, dueDate);
  const rule = targetRuleSentence(activeMode, proposal.burnNew, newTargets.kcal, aimAbs);
  const facts = [
    { v: `${proposal.daysLogged} of 7`, l: 'days logged' },
    { v: String(proposal.weighIns), l: 'weigh-ins' },
    {
      v: proposal.avgEatenKcal !== null ? formatNumberGroup(Math.round(proposal.avgEatenKcal)) : '—',
      l: 'kcal a day eaten',
    },
  ];

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton label="Close" />
        <View style={{ flex: 1, marginLeft: 10, gap: 1 }}>
          <Text style={{ fontSize: 18 }}>Weekly check-in</Text>
          <Text style={{ fontSize: 13, color: C.ink2 }}>{rangeLabel}</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 6 }}>
          <Text style={{ fontSize: 15, color: C.ink2 }}>1 · Last week</Text>
          {proposal.noWeighIns ? (
            <>
              <Text style={{ fontSize: 26, lineHeight: 31, letterSpacing: -0.6, marginTop: 6 }}>
                No weigh-ins, so targets stay the same
              </Text>
              <Text style={{ fontSize: 14, color: C.ink2 }}>Targets stay where they are until next week.</Text>
            </>
          ) : (
            <>
              <Text style={{ fontSize: 26, lineHeight: 31, letterSpacing: -0.6, marginTop: 6 }}>
                {(() => {
                  if (proposal.trendChangeKg === null) return 'Last week is ready.\nTargets are below.';
                  const abs = Math.abs(proposal.trendChangeKg);
                  const verb =
                    abs < 0.05
                      ? 'You held steady.'
                      : proposal.trendChangeKg < 0
                        ? `You lost ${abs.toFixed(2)} kg.`
                        : `You gained ${abs.toFixed(2)} kg.`;
                  const plan =
                    proposal.onPlan === true
                      ? "That's on plan."
                      : proposal.onPlan === false
                        ? 'Different from the plan.'
                        : '';
                  return `${verb}\n${plan}`;
                })()}
              </Text>
              {proposal.aimText ? (
                <Text style={{ fontSize: 14, color: C.ink2 }}>{proposal.aimText}</Text>
              ) : null}
            </>
          )}
          <View style={{ marginTop: 12, flexDirection: 'row', gap: 8 }}>
            {facts.map((f) => (
              <View key={f.l} style={styles.factTile}>
                <Text style={{ fontSize: 20, fontWeight: '300' }}>{f.v}</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>{f.l}</Text>
              </View>
            ))}
          </View>
        </CoachCard>

        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 6 }}>
          <Text style={{ fontSize: 15, color: C.ink2 }}>2 · Your daily burn</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 6 }}>
            <Text style={{ fontSize: 40, fontWeight: '300', letterSpacing: -1.2, lineHeight: 44 }}>
              {formatNumberGroup(proposal.burnNew)}
            </Text>
            <Text style={{ fontSize: 15, color: C.ink2 }}>kcal a day</Text>
            <View style={{ marginLeft: 'auto' }}>
              <HowSurePill level={proposal.confidence} />
            </View>
          </View>
          <Text style={{ fontSize: 15, lineHeight: 21 }}>{proposal.burnText}</Text>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="How this is worked out"
            onPress={() => {
              haptics.tap();
              router.push('/burn');
            }}
            style={{
              marginTop: 6,
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              borderTopWidth: 1,
              borderTopColor: C.line,
            }}
          >
            <Text style={{ flex: 1, fontSize: 15 }}>How this is worked out</Text>
            <Icon name="chevronRight" size={16} color={C.ink1} />
          </Pressable>
        </CoachCard>

        <CoachCard style={{ paddingVertical: 20, paddingHorizontal: 20, gap: 6 }}>
          <Text style={{ fontSize: 15, color: C.ink2 }}>3 · Next week</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 6 }}>
            <Text style={{ fontSize: 40, fontWeight: '300', letterSpacing: -1.2, lineHeight: 44 }}>
              {formatNumberGroup(newTargets.kcal)}
            </Text>
            <Text style={{ fontSize: 15, color: C.ink2 }}>kcal a day</Text>
            {proposal.oldKcalText ? (
              <Text style={{ marginLeft: 'auto', fontSize: 14, color: C.ink2 }}>{proposal.oldKcalText}</Text>
            ) : null}
          </View>
          <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>{rule}</Text>
          <View style={{ marginTop: 8 }}>
            <OldNewRow label="Protein" from={`${oldTargets.protein} g`} to={`${newTargets.protein} g`} />
            <OldNewRow label="Carbs" from={`${oldTargets.carbs} g`} to={`${newTargets.carbs} g`} />
            <OldNewRow label="Fat" from={`${oldTargets.fat} g`} to={`${newTargets.fat} g`} />
          </View>
          {proposal.nextStepText ? (
            <Text style={{ marginTop: 4, fontSize: 13, color: C.ink2, lineHeight: 18 }}>{proposal.nextStepText}</Text>
          ) : null}
        </CoachCard>

        {proposal.nextPhaseNews ? (
          <CoachCard style={{ paddingVertical: 16, paddingHorizontal: 20 }}>
            <Text style={{ fontSize: 15, lineHeight: 21 }}>{proposal.nextPhaseNews}</Text>
          </CoachCard>
        ) : null}
      </ScrollView>

      {proposal.noWeighIns ? (
        <PrimaryButton label="OK" onPress={() => act('keep')} disabled={saving} silent />
      ) : (
        <View style={{ gap: 10, paddingTop: 4 }}>
          <PrimaryButton
            label={`Use ${formatNumberGroup(newTargets.kcal)} kcal`}
            onPress={() => act('use')}
            disabled={saving}
            silent
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Keep ${formatNumberGroup(oldTargets.kcal)}`}
              onPress={() => act('keep')}
              disabled={saving}
              style={styles.secondaryBtn}
            >
              <Text style={{ fontSize: 15 }}>{`Keep ${formatNumberGroup(oldTargets.kcal)}`}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Change plan"
              onPress={() => act('change')}
              disabled={saving}
              style={styles.secondaryBtn}
            >
              <Text style={{ fontSize: 15 }}>Change plan</Text>
            </Pressable>
          </View>
        </View>
      )}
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
  factTile: {
    flex: 1,
    minHeight: 64,
    borderRadius: 18,
    backgroundColor: C.bgSunken,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 2,
    justifyContent: 'center',
  },
  secondaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
