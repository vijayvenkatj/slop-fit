import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import {
  formatLastRead,
  getHealthConnectLastRead,
  healthConnectAvailable,
  requestHealthConnectPermission,
  seedTestStepsToHealthConnect,
  syncHealthConnectSteps,
} from '@/lib/healthConnect';

/**
 * N9: debug-only screen that writes test steps to Health Connect.
 * Release builds do not declare WRITE_STEPS and this does nothing.
 */
export default function DebugStepsScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      getHealthConnectLastRead()
        .then((last) => setStatus(formatLastRead(last)))
        .catch(() => {});
    }, []),
  );

  const seed = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!__DEV__) {
        setStatus('Test steps are only available in a debug build.');
        return;
      }
      if (!healthConnectAvailable()) {
        setStatus('Health Connect is not available on this device.');
        return;
      }
      const granted = await requestHealthConnectPermission();
      if (!granted) {
        setStatus('Steps permission was not granted.');
        return;
      }
      const wrote = await seedTestStepsToHealthConnect();
      if (!wrote) {
        setStatus('Could not write test steps to Health Connect.');
        return;
      }
      const synced = await syncHealthConnectSteps();
      notifyDataChanged();
      setStatus(
        synced.status === 'ok'
          ? `Wrote 28 test days and read ${synced.days}. ${formatLastRead(await getHealthConnectLastRead())}`
          : `Wrote test steps, but reading returned ${synced.status}.`,
      );
      showToast({ message: 'Test steps seeded' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Debug · test steps</Text>
      </View>
      <ScrollView contentContainerStyle={{ gap: 12 }}>
        <View style={styles.card}>
          <Text style={{ fontSize: 18 }}>Health Connect test steps</Text>
          <Text style={{ fontSize: 14, color: C.ink2, lineHeight: 20 }}>
            Writes 28 days of sample step counts into Health Connect, then reads them back through the normal
            path. Debug builds request WRITE_STEPS; release builds never do.
          </Text>
          <Text style={{ fontSize: 13, color: C.ink2 }}>{status}</Text>
          <PrimaryButton label="Write and read test steps" onPress={() => seed().catch(() => {})} disabled={busy} silent />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bgCanvas, paddingHorizontal: 16 },
  headerRow: { height: 52, flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    padding: 20,
    gap: 12,
  },
});
