import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { router, useFocusEffect, useScrollToTop } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tabStyles } from '@/components/tabStyles';
import { LogoMark, LogoWordmark } from '@/components/Logo';
import { Segmented } from '@/components/Segmented';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useSettings } from '@/state/Settings';
import { useToast } from '@/state/Toast';
import { notifyDataChanged, onDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { formatKcal } from '@/lib/nutrition';
import { formatShortDate, isValidDateKey, todayKey } from '@/lib/dates';
import { exportFoodsCSV } from '@/lib/csv';
import { formatBackupTime } from '@/lib/autoBackup';
import { serializeBackup, parseBackup } from '@/lib/backup';
import { shareTextFile, pickTextFile } from '@/lib/files';
import {
  clearAutoBackupFiles,
  getAutoBackupFolderUri,
  getAutoBackupOverview,
  isAutoBackupEnabled,
  onAutoBackupChanged,
  runAutoBackup,
  setAutoBackupEnabled,
  setAutoBackupFolderUri,
  type AutoBackupOverview,
} from '@/lib/backupFiles';
import { listFoods, clearAllData, exportBackupInput, getSetting, getTargets, restoreBackupData, setSetting } from '@/db/repo';
import { syncHealthConnectStepsWithPrompt } from '@/lib/healthConnect';

export default function MeScreen() {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  const insets = useSafeAreaInsets();
  const { weightUnit, lengthUnit, hapticsEnabled, setWeightUnit, setLengthUnit, setHapticsEnabled, reload } =
    useSettings();
  const { showToast } = useToast();
  const [targetSummary, setTargetSummary] = useState('Set your daily targets');
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [autoOverview, setAutoOverview] = useState<AutoBackupOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [systemFeedback, setSystemFeedback] = useState<boolean | null>(null);
  const focusedRef = useRef(false);
  const dirtyRef = useRef(true);

  const load = useCallback(async () => {
    const [t, last, overview] = await Promise.all([
      getTargets(),
      getSetting('lastBackup', null),
      getAutoBackupOverview(),
    ]);
    dirtyRef.current = false;
    if (t) {
      setTargetSummary(
        `${formatKcal(t.kcal)} kcal · P ${Math.round(t.protein)} · C ${Math.round(t.carbs)} · F ${Math.round(t.fat)}`,
      );
    } else {
      setTargetSummary('Set your daily targets');
    }
    setLastBackup(last);
    setAutoOverview(overview);
    setSystemFeedback(haptics.systemFeedbackEnabled());
  }, []);

  const onFreshData = useCallback(() => {
    if (!focusedRef.current) {
      dirtyRef.current = true;
      return;
    }
    load().catch(() => {});
  }, [load]);

  useEffect(() => onDataChanged(onFreshData), [onFreshData]);
  useEffect(() => onAutoBackupChanged(onFreshData), [onFreshData]);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      if (dirtyRef.current) load().catch(() => {});
      return () => {
        focusedRef.current = false;
        setConfirmDelete(false);
      };
    }, [load]),
  );

  const onToggleHaptics = async (next: boolean) => {
    if (next) {
      await setHapticsEnabled(true);
      haptics.toggleOn();
    } else {
      haptics.toggleOff();
      await setHapticsEnabled(false);
    }
  };

  const onToggleAutoBackup = async (next: boolean) => {
    if (busy) return;
    if (next) haptics.toggleOn();
    else haptics.toggleOff();
    setAutoOverview((prev) => (prev ? { ...prev, enabled: next } : prev));
    try {
      await setAutoBackupEnabled(next);
      if (next) await runAutoBackup({ force: true });
      showToast({ message: next ? 'Automatic backup on' : 'Automatic backup off' });
      await load();
    } catch {
      haptics.reject();
      showToast({ message: 'Could not change automatic backup' });
      await load();
    }
  };

  const onBackup = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const input = await exportBackupInput();
      const json = serializeBackup(input);
      const filename = `slopfit-backup-${todayKey()}.json`;
      await shareTextFile(filename, json, 'application/json');
      await setSetting('lastBackup', todayKey());
      setLastBackup(todayKey());
      await runAutoBackup().catch(() => {});
      await load();
      haptics.confirm();
      showToast({ message: `Backup saved · ${filename}` });
    } catch {
      showToast({ message: 'Could not save backup' });
    } finally {
      setBusy(false);
    }
  };

  const onRestore = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const picked = await pickTextFile();
      if (!picked) return;
      const parsed = parseBackup(picked.text);
      if (!parsed.ok) {
        showToast({ message: parsed.error });
        return;
      }
      // Keep a safety snapshot and the backup switch/folder before a manual restore.
      const keepEnabled = await isAutoBackupEnabled();
      const keepFolder = await getAutoBackupFolderUri();
      if (keepEnabled) {
        await runAutoBackup({ force: true }).catch(() => {});
      }
      await restoreBackupData(parsed.data);
      await setAutoBackupEnabled(keepEnabled);
      await setAutoBackupFolderUri(keepFolder);
      await reload();
      await load();
      notifyDataChanged();
      await syncHealthConnectStepsWithPrompt().catch(() => {});
      haptics.confirm();
      showToast({ message: 'Restored from backup' });
    } catch {
      showToast({ message: 'Could not restore that backup' });
    } finally {
      setBusy(false);
    }
  };

  const onExportFoods = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const foods = await listFoods();
      const csv = exportFoodsCSV(foods);
      await shareTextFile('foods-export.csv', csv, 'text/csv');
      showToast({ message: `Exported ${foods.length} food${foods.length === 1 ? '' : 's'}` });
    } catch {
      showToast({ message: 'Could not export foods' });
    } finally {
      setBusy(false);
    }
  };

  const onDeleteAll = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setConfirmDelete(false);
    const folderUri = await getAutoBackupFolderUri().catch(() => '');
    await clearAllData();
    await clearAutoBackupFiles(folderUri).catch(() => {});
    await reload();
    await load();
    notifyDataChanged();
    haptics.tap();
    showToast({ message: 'All data deleted' });
  };

  const lastBackupLabel =
    lastBackup && isValidDateKey(lastBackup) ? ` · last ${formatShortDate(lastBackup)}` : lastBackup ? ` · last ${lastBackup}` : '';

  const autoStatus = autoOverview
    ? autoOverview.enabled
      ? autoOverview.latest
        ? `Last ${formatBackupTime(autoOverview.latest.exportedAt)} · ${autoOverview.count} snapshot${
            autoOverview.count === 1 ? '' : 's'
          }`
        : 'Waiting for first snapshot'
      : 'Off · rolling snapshots of your data'
    : 'Rolling snapshots after changes';

  const snapshotsDesc = autoOverview
    ? `${autoOverview.count} snapshot${autoOverview.count === 1 ? '' : 's'} on this phone${
        autoOverview.folderUri
          ? autoOverview.folderConnected
            ? ` · ${autoOverview.folderLabel}`
            : ' · folder needs reconnecting'
          : ''
      }`
    : 'Automatic snapshots and restore';

  const dataRows = [
    {
      key: 'backup',
      title: 'Back up now',
      desc: `Shares a .json backup to Files or iCloud${lastBackupLabel}`,
      icon: 'import' as const,
      onPress: onBackup,
    },
    {
      key: 'restore',
      title: 'Restore from backup',
      desc: 'Replaces everything on this phone',
      icon: 'restore' as const,
      onPress: onRestore,
    },
    {
      key: 'export',
      title: 'Export foods (CSV)',
      desc: 'Same format as import',
      icon: 'export' as const,
      onPress: onExportFoods,
    },
  ];

  return (
    <View style={tabStyles.root}>
      <ScrollView
        ref={scrollRef}
        style={{ marginTop: insets.top }}
        contentContainerStyle={[
          tabStyles.scroll,
          { paddingTop: 16, paddingBottom: 96 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={tabStyles.headerRow}>
          <LogoMark size={34} />
          <Text style={[tabStyles.title, { marginLeft: 10 }]}>Me</Text>
          <View style={{ flex: 1 }} />
          <LogoWordmark size={17} />
        </View>

        <View style={styles.navCard}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Daily targets"
            onPress={() => {
              haptics.tap();
              router.push('/targets');
            }}
            style={[styles.navRow, { borderBottomWidth: 1, borderBottomColor: C.line }]}
          >
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontSize: 16 }}>Daily targets</Text>
              <Text style={{ fontSize: 12, color: C.ink2 }}>{targetSummary}</Text>
            </View>
            <Icon name="chevronRight" size={18} color={C.ink1} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Body"
            onPress={() => {
              haptics.tap();
              router.push('/body');
            }}
            style={[styles.navRow, { borderTopWidth: 1, borderTopColor: C.line }]}
          >
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontSize: 16 }}>Body</Text>
              <Text style={{ fontSize: 12, color: C.ink2 }}>Weight and measurements history</Text>
            </View>
            <Icon name="chevronRight" size={18} color={C.ink1} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Coach settings"
            onPress={() => {
              haptics.tap();
              router.push('/coach-settings');
            }}
            style={[styles.navRow, { borderTopWidth: 1, borderTopColor: C.line }]}
          >
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontSize: 16 }}>Coach settings</Text>
              <Text style={{ fontSize: 12, color: C.ink2 }}>About you, steps, check-in day and Advanced diets</Text>
            </View>
            <Icon name="chevronRight" size={18} color={C.ink1} />
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={{ fontSize: 18, marginBottom: 6 }}>Display units</Text>
          <View style={[styles.unitRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
            <Text style={{ flex: 1, fontSize: 16 }} nativeID="st-w">
              Weight
            </Text>
            <Segmented
              accessibilityLabel="Weight display unit"
              options={[
                { label: 'kg', value: 'kg' },
                { label: 'lb', value: 'lb' },
              ]}
              value={weightUnit}
              onChange={(v) => setWeightUnit(v).catch(() => {})}
              height={48}
              fontSize={14}
              style={{ width: 140 }}
            />
          </View>
          <View style={[styles.unitRow, { borderTopWidth: 1, borderTopColor: C.line }]}>
            <Text style={{ flex: 1, fontSize: 16 }} nativeID="st-l">
              Length
            </Text>
            <Segmented
              accessibilityLabel="Length display unit"
              options={[
                { label: 'cm', value: 'cm' },
                { label: 'in', value: 'in' },
              ]}
              value={lengthUnit}
              onChange={(v) => setLengthUnit(v).catch(() => {})}
              height={48}
              fontSize={14}
              style={{ width: 140 }}
            />
          </View>
        </View>

        <View style={styles.card}>
          <View style={styles.unitRow}>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontSize: 16 }} nativeID="st-h">
                Haptics
              </Text>
              <Text style={{ fontSize: 12, color: C.ink2 }}>Feedback on taps, selections, saves and errors</Text>
            </View>
            <Switch
              accessibilityLabel="Haptics"
              accessibilityRole="switch"
              accessibilityState={{ checked: hapticsEnabled }}
              value={hapticsEnabled}
              onValueChange={(v) => onToggleHaptics(v).catch(() => {})}
              trackColor={{ false: C.bgTrack, true: C.ink1 }}
              thumbColor={C.bgCard}
            />
          </View>
          {systemFeedback !== null ? (
            <View style={[styles.unitRow, { borderTopWidth: 1, borderTopColor: C.line, minHeight: 52 }]}>
              <Text
                style={{
                  flex: 1,
                  fontSize: 12,
                  color: systemFeedback ? C.ink2 : C.danger,
                }}
              >
                {systemFeedback
                  ? 'Android Touch feedback is on'
                  : 'Android Touch feedback is off — enable it in Sound & vibration'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Test haptics"
                onPress={() => {
                  if (!hapticsEnabled) {
                    showToast({ message: 'Turn Haptics on to test' });
                    return;
                  }
                  haptics.tap();
                  setTimeout(() => haptics.segmentTick(), 180);
                  setTimeout(() => haptics.confirm(), 360);
                }}
                style={styles.testBtn}
              >
                <Text style={{ fontSize: 13, fontWeight: '500' }}>Test</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        <View style={styles.card}>
          <View style={styles.unitRow}>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontSize: 16 }}>Automatic backup</Text>
              <Text style={{ fontSize: 12, color: C.ink2 }}>{autoStatus}</Text>
            </View>
            <Switch
              accessibilityLabel="Automatic backup"
              accessibilityRole="switch"
              accessibilityState={{ checked: autoOverview?.enabled ?? true }}
              value={autoOverview?.enabled ?? true}
              onValueChange={(v) => onToggleAutoBackup(v).catch(() => {})}
              trackColor={{ false: C.bgTrack, true: C.ink1 }}
              thumbColor={C.bgCard}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Backups"
            onPress={() => {
              haptics.tap();
              router.push('/backups');
            }}
            style={[styles.dataRow, { borderTopWidth: 1, borderTopColor: C.line }]}
          >
            <IconCircle name="shield" size={40} iconSize={18} bg={C.bgSunken} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ fontSize: 16 }}>Backups</Text>
              <Text style={{ fontSize: 12, color: C.ink2 }} numberOfLines={1}>
                {snapshotsDesc}
              </Text>
            </View>
            <Icon name="chevronRight" size={18} color={C.ink1} />
          </Pressable>
        </View>

        <View style={styles.card}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 6 }}>
            <Text style={{ fontSize: 18 }}>Your data</Text>
            <Text style={{ fontSize: 12, color: C.ink2 }}>stored on this phone only</Text>
          </View>
          {dataRows.map((row) => (
            <Pressable
              key={row.key}
              accessibilityRole="button"
              accessibilityLabel={row.title}
              onPress={() => {
                haptics.tap();
                row.onPress();
              }}
              disabled={busy}
              style={[styles.dataRow, { borderTopWidth: 1, borderTopColor: C.line }]}
            >
              <IconCircle name={row.icon} size={40} iconSize={18} bg={C.bgSunken} />
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 16 }}>{row.title}</Text>
                <Text style={{ fontSize: 12, color: C.ink2 }}>{row.desc}</Text>
              </View>
            </Pressable>
          ))}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={confirmDelete ? 'Confirm delete all data' : 'Delete all data'}
          onPress={() => {
            haptics.tap();
            onDeleteAll();
          }}
          style={styles.deleteBtn}
        >
          <Text style={{ fontSize: 15, fontWeight: '500', color: C.danger }}>
            {confirmDelete ? 'Tap again to delete everything' : 'Delete all data…'}
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  navCard: {
    ...tabStyles.card,
    paddingTop: 4,
    paddingBottom: 4,
    paddingLeft: 20,
    paddingRight: 8,
  },
  navRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingRight: 8,
  },
  card: {
    ...tabStyles.card,
    paddingVertical: 18,
    paddingHorizontal: 20,
  },
  unitRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dataRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  deleteBtn: {
    ...tabStyles.button,
    alignSelf: 'center',
    paddingHorizontal: 16,
  },
  testBtn: {
    ...tabStyles.button,
    paddingHorizontal: 14,
    borderRadius: 24,
    backgroundColor: C.bgSunken,
  },
});
