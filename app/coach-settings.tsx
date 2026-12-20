import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { NumberField, PillSegmented, SectionEyebrow, STEP_MODE_OPTIONS, WeekdayPicker } from '@/components/coach';
import { OptionSheet } from '@/components/OptionSheet';
import { Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { getProfile, saveProfile } from '@/db/coach';
import { listMeasurements, getSetting, setSetting } from '@/db/repo';
import type { Profile, StepMode } from '@/lib/coach/types';
import { ACTIVITY_WORD } from '@/lib/coach/words';
import { trainingSummary } from '@/lib/coach/training';
import { STEP_SOURCES, STEP_SOURCE_KEY, stepSource, stepSourceLabel, type StepSource } from '@/lib/stepSource';
import {
  formatLastRead,
  getHealthConnectLastRead,
  getStepSource,
  hasHealthConnectPermission,
  requestHealthConnectPermission,
  syncHealthConnectSteps,
} from '@/lib/healthConnect';

const STEP_DEFAULT_KEY = 'coachStepMode';

function validStepMode(v: string | null): StepMode {
  return v === 'next' || v === 'off' ? v : 'live';
}

export default function CoachSettingsScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [bodyFatText, setBodyFatText] = useState('');
  const [latestBodyFat, setLatestBodyFat] = useState<string | null>(null);
  const [stepDefault, setStepDefault] = useState<StepMode>('live');
  const [source, setSource] = useState<StepSource>('on');
  const [sourceOpen, setSourceOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [hcLastRead, setHcLastRead] = useState<string | null>(null);
  const [hcPermission, setHcPermission] = useState<boolean | null>(null);
  const sourceLabel = stepSourceLabel(source);
  const [activityOpen, setActivityOpen] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);

  const load = useCallback(async () => {
    const [p, ms, stepModeRaw, selectedSource, lastRead, permission] = await Promise.all([
      getProfile(),
      listMeasurements(),
      getSetting(STEP_DEFAULT_KEY, 'live'),
      getStepSource(),
      getHealthConnectLastRead(),
      hasHealthConnectPermission(),
    ]);
    setProfile(p);
    let latest: number | null = null;
    for (const m of ms) {
      if (typeof m.values.bodyFat === 'number' && m.values.bodyFat > 0) latest = m.values.bodyFat;
    }
    setLatestBodyFat(latest !== null ? String(latest) : null);
    setBodyFatText(
      typeof p.bodyFatPct === 'number' && p.bodyFatPct > 0
        ? String(p.bodyFatPct)
        : latest !== null
          ? String(latest)
          : '',
    );
    setStepDefault(validStepMode(stepModeRaw));
    setSource(selectedSource);
    setHcLastRead(lastRead);
    setHcPermission(permission);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const patch = async (next: Partial<Profile>, bodyFatOverride?: string) => {
    if (!profile) return;
    const merged: Profile = { ...profile, ...next };
    if (bodyFatOverride !== undefined) {
      const cleaned = bodyFatOverride.trim();
      const n = cleaned === '' ? NaN : Number(cleaned);
      merged.bodyFatPct = Number.isFinite(n) ? n : null;
    }
    setProfile(merged);
    try {
      await saveProfile(merged);
      notifyDataChanged();
    } catch {
      showToast({ message: 'Could not save settings' });
    }
  };

  const selectSource = async (next: StepSource) => {
    if (syncing) return;
    setSyncing(true);
    try {
      if (next !== 'off' && !(await hasHealthConnectPermission()) && !(await requestHealthConnectPermission())) {
        showToast({ message: 'Allow Steps in Health Connect to sync' });
        return;
      }
      await setSetting(STEP_SOURCE_KEY, next);
      setSource(next);
      setHcLastRead(null);
      setHcPermission(next === 'off' ? null : await hasHealthConnectPermission());
      notifyDataChanged();
      if (next === 'off') return;
      const result = await syncHealthConnectSteps();
      setHcLastRead(await getHealthConnectLastRead());
      setHcPermission(await hasHealthConnectPermission());
      if (result.status === 'stale') return;
      if (result.status !== 'ok') {
        showToast({ message: 'Could not sync steps' });
        return;
      }
      if (result.days === 0) {
        showToast({ message: next === 'samsung' ? 'No Samsung Health steps shared yet' : 'No steps shared yet' });
      }
    } catch {
      showToast({ message: 'Could not sync steps' });
    } finally {
      setSyncing(false);
    }
  };

  const setStepDefaultValue = async (mode: StepMode) => {
    setStepDefault(mode);
    await setSetting(STEP_DEFAULT_KEY, mode);
  };

  const onBodyFatChange = (text: string) => {
    setBodyFatText(text);
    patch({}, text).catch(() => {});
  };

  if (!profile) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerRow}>
          <BackButton />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Coach settings</Text>
      </View>
      <ScrollView
        contentContainerStyle={{ gap: 12, paddingBottom: insets.bottom + 32 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View>
          <SectionEyebrow>About you</SectionEyebrow>
          <View style={[styles.card, { gap: 12, paddingTop: 16, paddingBottom: 4, paddingHorizontal: 20 }]}>
            <PillSegmented
              accessibilityLabel="Sex"
              options={[
                { label: 'Male', value: 'male' },
                { label: 'Female', value: 'female' },
              ]}
              value={profile.sex}
              onChange={(v) => patch({ sex: v }).catch(() => {})}
            />
            <View>
              <View style={styles.fieldRow}>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={{ fontSize: 16 }}>Birth year</Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>for the starting guess</Text>
                </View>
                <NumberField
                  title="Birth year"
                  accessibilityLabel="Birth year"
                  value={profile.birthYear ? String(profile.birthYear) : ''}
                  allowDecimal={false}
                  groupThousands={false}
                  onChange={(v) => patch({ birthYear: v === '' ? 0 : Number(v) }).catch(() => {})}
                  style={{ width: 96 }}
                />
              </View>
              <View style={styles.fieldRow}>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={{ fontSize: 16 }}>Height</Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>for the starting guess</Text>
                </View>
                <NumberField
                  title="Height"
                  accessibilityLabel="Height in cm"
                  value={profile.heightCm ? String(profile.heightCm) : ''}
                  unit="cm"
                  onChange={(v) => patch({ heightCm: v === '' ? 0 : Number(v) }).catch(() => {})}
                  style={{ width: 108 }}
                />
              </View>
              <View style={styles.fieldRow}>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={{ fontSize: 16 }}>Body fat</Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>
                    {latestBodyFat !== null ? 'optional · from Body history' : 'optional'}
                  </Text>
                </View>
                <NumberField
                  title="Body fat"
                  accessibilityLabel="Body fat percent"
                  value={bodyFatText}
                  unit="%"
                  onChange={onBodyFatChange}
                  style={{ width: 108 }}
                />
              </View>
            </View>
          </View>
        </View>

        <View>
          <SectionEyebrow>Steps</SectionEyebrow>
          <View style={[styles.card, { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 0 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Step source, ${sourceLabel}`}
              disabled={syncing}
              onPress={() => {
                haptics.tap();
                setSourceOpen(true);
              }}
              style={[styles.switchRow, { paddingVertical: 12 }]}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontSize: 16 }}>Step source</Text>
                <Text style={{ fontSize: 13, color: C.ink2 }}>{sourceLabel}</Text>
                {syncing ? (
                  <Text style={{ fontSize: 12, color: C.ink2 }}>Syncing…</Text>
                ) : source !== 'off' ? (
                  <Text style={{ fontSize: 12, color: C.ink2 }}>
                    {hcPermission === false ? 'Not connected · tap to allow' : formatLastRead(hcLastRead)}
                  </Text>
                ) : null}
              </View>
              <Icon name="chevronRight" size={18} color={C.ink1} />
            </Pressable>
            <View style={[styles.fieldRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
              <Text style={{ flex: 1, fontSize: 16 }}>Daily step goal</Text>
              <NumberField
                title="Daily step goal"
                accessibilityLabel="Daily step goal"
                value={profile.stepGoal ? String(profile.stepGoal) : ''}
                allowDecimal={false}
                onChange={(v) => patch({ stepGoal: v === '' ? 0 : Number(v) }).catch(() => {})}
                style={{ width: 108 }}
              />
            </View>
            <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 14 }}>
              <Text style={{ fontSize: 16 }}>Steps over your goal</Text>
              <PillSegmented
                accessibilityLabel="Steps over your goal"
                options={STEP_MODE_OPTIONS}
                value={stepDefault}
                fontSize={13}
                onChange={(v) => setStepDefaultValue(v).catch(() => {})}
              />
              <Text style={{ fontSize: 13, color: C.ink2, lineHeight: 18 }}>
                Add to today: walk more, eat more the same day. Each phase can change this.
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Steps by day"
              onPress={() => {
                haptics.tap();
                router.push('/steps');
              }}
              style={[styles.linkRow, { borderTopWidth: 1, borderTopColor: C.line, marginTop: 12 }]}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 16 }}>Steps by day</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>Type or correct any day</Text>
              </View>
              <Icon name="chevronRight" size={16} color={C.ink1} />
            </Pressable>
          </View>
        </View>

        <View>
          <SectionEyebrow>Training days</SectionEyebrow>
          <View style={[styles.card, { paddingHorizontal: 20, paddingVertical: 4 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Training days"
              onPress={() => {
                haptics.tap();
                router.push('/training-days');
              }}
              style={[styles.linkRow, { borderTopWidth: 0 }]}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 16 }}>Training days</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>
                  More calories on days you train, fewer on rest days
                </Text>
              </View>
              <Text style={{ fontSize: 14, color: C.ink2 }} numberOfLines={1}>
                {trainingSummary(
                  profile.trainingWeekdays ?? 0,
                  profile.trainingShiftPct ?? 10,
                  profile.trainingShiftKcal ?? null,
                )}
              </Text>
              <Icon name="chevronRight" size={16} color={C.ink1} />
            </Pressable>
          </View>
        </View>

        <View>
          <SectionEyebrow>Check-in</SectionEyebrow>
          <View style={[styles.card, { paddingTop: 16, paddingBottom: 16, paddingHorizontal: 20, gap: 10 }]}>
            <Text style={{ fontSize: 16 }}>Day of the week</Text>
            <WeekdayPicker
              selected={[profile.checkinWeekday]}
              single
              onToggle={(day) => {
                if (day !== profile.checkinWeekday) patch({ checkinWeekday: day }).catch(() => {});
              }}
            />
          </View>
        </View>

        <View>
          <SectionEyebrow>Advanced</SectionEyebrow>
          <View style={[styles.card, { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 4, gap: 0 }]}>
            <View style={[styles.switchRow, { minHeight: 84 }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 16 }}>Advanced diets</Text>
                <Text style={{ fontSize: 12, color: C.ink2, lineHeight: 17 }}>
                  Adds PSMF to phase types: very low calories, mostly protein.
                </Text>
              </View>
              <Switch
                accessibilityLabel="Advanced diets"
                accessibilityRole="switch"
                accessibilityState={{ checked: profile.advancedDiets }}
                value={profile.advancedDiets}
                onValueChange={(v) => {
                  if (v) haptics.toggleOn();
                  else haptics.toggleOff();
                  patch({ advancedDiets: v }).catch(() => {});
                }}
                trackColor={{ false: C.quiet, true: C.ink1 }}
                thumbColor={C.bgCard}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Activity level"
              onPress={() => {
                haptics.tap();
                setActivityOpen(true);
              }}
              style={[styles.linkRow, { borderTopWidth: 1, borderTopColor: C.line }]}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 16 }}>Activity level</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>used only when there are no steps</Text>
              </View>
              <Text style={{ fontSize: 14, color: C.ink2 }}>{ACTIVITY_WORD[profile.activity] ?? 'Light'}</Text>
              <Icon name="chevronRight" size={16} color={C.ink1} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Formula numbers"
              onPress={() => {
                haptics.tap();
                setFormulaOpen((v) => !v);
              }}
              style={[styles.linkRow, { borderTopWidth: 1, borderTopColor: C.line }]}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 16 }}>Formula numbers</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>kcal per kg, kcal per step</Text>
              </View>
              <Icon name={formulaOpen ? 'chevronDown' : 'chevronRight'} size={16} color={C.ink1} />
            </Pressable>
            {formulaOpen ? (
              <View style={{ borderTopWidth: 1, borderTopColor: C.line }}>
                <View style={styles.fieldRow}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ fontSize: 16 }}>Kcal per kg</Text>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>about 7,700 kcal per kg</Text>
                  </View>
                  <NumberField
                    title="Kcal per kg"
                    accessibilityLabel="Kcal per kg"
                    value={profile.kcalPerKg ? String(profile.kcalPerKg) : ''}
                    onChange={(v) => patch({ kcalPerKg: v === '' ? 0 : Number(v) }).catch(() => {})}
                    style={{ width: 108 }}
                  />
                </View>
                <View style={styles.fieldRow}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ fontSize: 16 }}>Kcal per step per kg</Text>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>about 0.0005</Text>
                  </View>
                  <NumberField
                    title="Kcal per step per kg"
                    accessibilityLabel="Kcal per step per kg"
                    value={profile.kcalPerStepKg ? String(profile.kcalPerStepKg) : ''}
                    onChange={(v) => patch({ kcalPerStepKg: v === '' ? 0 : Number(v) }).catch(() => {})}
                    style={{ width: 108 }}
                  />
                </View>
              </View>
            ) : null}
          </View>
        </View>
        {__DEV__ ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Debug test steps"
            onPress={() => {
              haptics.tap();
              router.push('/debug-steps');
            }}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
          >
            <Text style={{ fontSize: 13, color: C.ink2, textDecorationLine: 'underline' }}>
              Debug · write test steps to Health Connect
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <OptionSheet
        visible={sourceOpen}
        title="Step source"
        selected={source}
        options={[...STEP_SOURCES]}
        onSelect={(value) => void selectSource(stepSource(value))}
        onClose={() => setSourceOpen(false)}
      />
      <OptionSheet
        visible={activityOpen}
        title="Activity level"
        selected={profile.activity}
        options={[
          { label: 'Sedentary', value: 'sedentary' },
          { label: 'Light', value: 'light' },
          { label: 'Moderate', value: 'moderate' },
          { label: 'Active', value: 'active' },
        ]}
        onSelect={(v) => patch({ activity: v as Profile['activity'] }).catch(() => {})}
        onClose={() => setActivityOpen(false)}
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
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
  },
  fieldRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  switchRow: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  linkRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
