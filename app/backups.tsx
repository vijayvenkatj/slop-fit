import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/Buttons';
import { Reveal, ScalePressable } from '@/components/motion';
import { IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useSettings } from '@/state/Settings';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { AUTO_BACKUP_KEEP, formatBackupTime, formatBytes } from '@/lib/autoBackup';
import {
  getAutoBackupFolderUri,
  getAutoBackupOverview,
  isAutoBackupEnabled,
  listAutoBackups,
  onAutoBackupChanged,
  pickAutoBackupFolder,
  readAutoBackup,
  runAutoBackup,
  setAutoBackupEnabled,
  setAutoBackupFolderUri,
  type AutoBackupMeta,
  type AutoBackupOverview,
} from '@/lib/backupFiles';
import { restoreBackupData } from '@/db/repo';
import { syncHealthConnectStepsWithPrompt } from '@/lib/healthConnect';

export default function BackupsScreen() {
  const insets = useSafeAreaInsets();
  const { reload } = useSettings();
  const { showToast } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [overview, setOverview] = useState<AutoBackupOverview | null>(null);
  const [snapshots, setSnapshots] = useState<AutoBackupMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmFile, setConfirmFile] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [ov, list] = await Promise.all([getAutoBackupOverview(), listAutoBackups()]);
    setOverview(ov);
    setSnapshots(list);
    setLoaded(true);
  }, []);

  useEffect(() => onAutoBackupChanged(() => refresh().catch(() => {})), [refresh]);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => {});
    }, [refresh]),
  );

  const onToggle = async (next: boolean) => {
    if (busy || !overview) return;
    if (next) haptics.toggleOn();
    else haptics.toggleOff();
    setOverview((prev) => (prev ? { ...prev, enabled: next } : prev));
    try {
      await setAutoBackupEnabled(next);
      if (next) {
        const result = await runAutoBackup({ force: true });
        if (result.external.status === 'failed') {
          showToast({ message: 'Automatic backup on · folder unavailable' });
        } else {
          showToast({ message: 'Automatic backup on' });
        }
      } else {
        showToast({ message: 'Automatic backup off' });
      }
      await refresh();
    } catch {
      haptics.reject();
      showToast({ message: 'Could not change automatic backup' });
      await refresh();
    }
  };

  const onSaveNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await runAutoBackup({ force: true });
      haptics.confirm();
      if (result.external.status === 'failed') {
        showToast({ message: 'Snapshot saved · backup folder unavailable' });
      } else if (result.external.status === 'written') {
        showToast({ message: `Snapshot saved · copied to ${overview?.folderLabel ?? 'folder'}` });
      } else {
        showToast({ message: 'Snapshot saved on this phone' });
      }
      await refresh();
    } catch {
      haptics.reject();
      showToast({ message: 'Could not save snapshot' });
    } finally {
      setBusy(false);
    }
  };

  const onChooseFolder = async () => {
    if (busy || !overview) return;
    setBusy(true);
    try {
      const uri = await pickAutoBackupFolder();
      if (!uri) return;
      await setAutoBackupFolderUri(uri);
      const result = await runAutoBackup({ force: true });
      if (result.external.status === 'failed') {
        await setAutoBackupFolderUri('');
        haptics.reject();
        showToast({ message: 'Could not write to that folder' });
      } else {
        haptics.confirm();
        showToast({ message: 'Folder connected · snapshots copied' });
      }
      await refresh();
    } catch {
      haptics.reject();
      showToast({ message: 'Could not connect that folder' });
    } finally {
      setBusy(false);
    }
  };

  const onDisconnectFolder = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await setAutoBackupFolderUri('');
      haptics.tap();
      showToast({ message: 'Backup folder disconnected' });
      await refresh();
    } catch {
      haptics.reject();
      showToast({ message: 'Could not disconnect the folder' });
    } finally {
      setBusy(false);
    }
  };

  const onRestorePress = async (item: AutoBackupMeta) => {
    if (busy) return;
    if (confirmFile !== item.fileName) {
      haptics.tap();
      setConfirmFile(item.fileName);
      return;
    }
    setBusy(true);
    try {
      const stored = await readAutoBackup(item.fileName);
      if (!stored) {
        haptics.reject();
        setConfirmFile(null);
        showToast({ message: 'That snapshot is no longer there' });
        await refresh();
        return;
      }
      // Keep a safety snapshot and the backup folder/switch settings before restoring.
      const keepEnabled = await isAutoBackupEnabled();
      const keepFolder = await getAutoBackupFolderUri();
      await runAutoBackup({ force: true }).catch(() => {});
      await restoreBackupData(stored.data);
      await setAutoBackupEnabled(keepEnabled);
      await setAutoBackupFolderUri(keepFolder);
      await reload();
      notifyDataChanged();
      await syncHealthConnectStepsWithPrompt().catch(() => {});
      setConfirmFile(null);
      haptics.confirm();
      showToast({ message: `Restored ${formatBackupTime(item.exportedAt)}` });
      await refresh();
    } catch {
      haptics.reject();
      showToast({ message: 'Could not restore that snapshot' });
    } finally {
      setBusy(false);
    }
  };

  const folderLabel = overview?.folderUri
    ? overview.folderConnected
      ? overview.folderLabel
      : 'Needs reconnecting'
    : 'On this phone only';

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={[styles.content, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.headerRow}>
          <BackButton />
          <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Backups</Text>
        </View>

        {!loaded || !overview ? null : (
          <ScrollView
            contentContainerStyle={{ gap: 12, paddingBottom: 16 }}
            showsVerticalScrollIndicator={false}
          >
            <Reveal delay={0}>
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: 16 }}>Automatic backup</Text>
                    <Text style={{ fontSize: 12, color: C.ink2, lineHeight: 17 }}>
                      Saves a snapshot after changes, when you leave the app, and once a day.
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel="Automatic backup"
                    accessibilityRole="switch"
                    accessibilityState={{ checked: overview.enabled }}
                    value={overview.enabled}
                    onValueChange={(v) => onToggle(v).catch(() => {})}
                    trackColor={{ false: C.bgTrack, true: C.ink1 }}
                    thumbColor={C.bgCard}
                  />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>
                    {overview.latest ? `Latest ${formatBackupTime(overview.latest.exportedAt)}` : 'No snapshots yet'}
                  </Text>
                  <Text style={{ fontSize: 12, color: C.ink2 }}>
                    {`${overview.count} of ${AUTO_BACKUP_KEEP} kept`}
                  </Text>
                </View>
              </View>
            </Reveal>

            <Reveal delay={45}>
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <IconCircle name="folder" size={40} iconSize={18} />
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ fontSize: 16 }}>Backup folder</Text>
                    <Text
                      style={{ fontSize: 12, color: overview.folderUri && !overview.folderConnected ? C.danger : C.ink2 }}
                      numberOfLines={1}
                    >
                      {folderLabel}
                    </Text>
                  </View>
                </View>
                <Text style={{ fontSize: 12, color: C.ink2, lineHeight: 17 }}>
                  Pick a folder in Files or cloud storage to keep copies outside the app. The last {AUTO_BACKUP_KEEP}{' '}
                  snapshots are kept there too.
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ScalePressable
                    accessibilityRole="button"
                    accessibilityLabel={overview.folderUri ? 'Change backup folder' : 'Choose backup folder'}
                    disabled={busy}
                    scaleTo={0.95}
                    onPress={() => onChooseFolder().catch(() => {})}
                    style={[styles.folderBtn, { backgroundColor: C.ink1 }]}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '500', color: C.inkInverse }}>
                      {overview.folderUri
                        ? overview.folderConnected
                          ? 'Change folder'
                          : 'Reconnect folder'
                        : 'Choose folder'}
                    </Text>
                  </ScalePressable>
                  {overview.folderUri ? (
                    <ScalePressable
                      accessibilityRole="button"
                      accessibilityLabel="Disconnect backup folder"
                      disabled={busy}
                      scaleTo={0.95}
                      onPress={() => onDisconnectFolder().catch(() => {})}
                      style={[styles.folderBtn, { backgroundColor: C.bgSunken }]}
                    >
                      <Text style={{ fontSize: 14 }}>Disconnect</Text>
                    </ScalePressable>
                  ) : null}
                </View>
              </View>
            </Reveal>

            <Reveal delay={90}>
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ fontSize: 18 }}>Snapshots</Text>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>
                      {overview.folderUri && overview.folderConnected
                        ? `On this phone and ${overview.folderLabel}`
                        : 'Kept on this phone'}
                    </Text>
                  </View>
                  <ScalePressable
                    accessibilityRole="button"
                    accessibilityLabel="Save snapshot now"
                    disabled={busy}
                    scaleTo={0.94}
                    onPress={() => onSaveNow().catch(() => {})}
                    style={styles.savePill}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '500' }}>{busy ? 'Working…' : 'Save now'}</Text>
                  </ScalePressable>
                </View>

                {snapshots.length === 0 ? (
                  <View style={{ paddingVertical: 8, gap: 3 }}>
                    <Text style={{ fontSize: 15 }}>No snapshots yet</Text>
                    <Text style={{ fontSize: 12, color: C.ink2 }}>
                      They appear here automatically once backups run, or tap Save now.
                    </Text>
                  </View>
                ) : (
                  snapshots.map((item, idx) => {
                    const confirming = confirmFile === item.fileName;
                    return (
                      <View key={item.fileName} style={[styles.snapRow, idx > 0 && styles.snapLine]}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={{ fontSize: 15 }}>{formatBackupTime(item.exportedAt)}</Text>
                          <Text style={{ fontSize: 12, color: C.ink2 }}>
                            {`${item.counts.logs} ${item.counts.logs === 1 ? 'entry' : 'entries'} · ${item.counts.weights} weigh-in${
                              item.counts.weights === 1 ? '' : 's'
                            } · ${item.counts.foods} food${item.counts.foods === 1 ? '' : 's'} · ${formatBytes(item.size)}`}
                          </Text>
                          {confirming ? (
                            <Text style={{ fontSize: 12, color: C.danger }}>
                              Replaces everything now. Tap confirm to restore.
                            </Text>
                          ) : null}
                        </View>
                        <ScalePressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            confirming
                              ? `Confirm restore ${formatBackupTime(item.exportedAt)}`
                              : `Restore ${formatBackupTime(item.exportedAt)}`
                          }
                          disabled={busy}
                          scaleTo={0.94}
                          onPress={() => onRestorePress(item).catch(() => {})}
                          style={[styles.restoreBtn, confirming && { backgroundColor: C.ink1, borderColor: C.ink1 }]}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: '500',
                              color: confirming ? C.inkInverse : C.ink1,
                            }}
                          >
                            {confirming ? 'Confirm' : 'Restore'}
                          </Text>
                        </ScalePressable>
                      </View>
                    );
                  })
                )}

                <Text style={{ fontSize: 12, color: C.ink2, lineHeight: 17 }}>
                  Restoring replaces everything on this phone. A snapshot of the current state is saved first.
                </Text>
              </View>
            </Reveal>
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  content: {
    flex: 1,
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
  folderBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePill: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  snapRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  snapLine: {
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  restoreBtn: {
    minWidth: 84,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
