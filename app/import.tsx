import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import * as haptics from '@/lib/haptics';
import { pickCSVFile, shareTextFile } from '@/lib/files';
import type { SkippedRow } from '@/lib/csv';
import { importFoodsCSV } from '@/db/repo';

const TEMPLATE_CSV = `name,per_amount,per_unit,kcal,kj,protein,carbs,fat,fiber,units,density,sodium_mg,iron_mg,vit_d_mcg
Roti,1,roti,120,,3.9,23.2,1.5,3.9,roti=40,,,,
Toor dal (raw),100,g,343,,22.3,57.6,1.7,15,bowl=60,,28,2.7,
`;

interface ImportedState {
  fileName: string;
  totalRows: number;
  added: number;
  updated: number;
  skipped: SkippedRow[];
  report: string;
}

export default function ImportScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const [state, setState] = useState<ImportedState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [chosenName, setChosenName] = useState<string | null>(null);

  const chooseFile = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const picked = await pickCSVFile();
      if (!picked) return;
      setChosenName(picked.name);
      const result = await importFoodsCSV(picked.text);
      if (result.error) {
        setState(null);
        setError(result.error);
        setBusy(false);
        haptics.reject();
        return;
      }
      setState({
        fileName: picked.name,
        totalRows: result.added + result.updated + result.skipped.length,
        added: result.added,
        updated: result.updated,
        skipped: result.skipped,
        report: result.report,
      });
      haptics.confirm();
    } catch {
      setError('Could not read that file.');
      haptics.reject();
    } finally {
      setBusy(false);
    }
  };

  const saveTemplate = async () => {
    haptics.tap();
    try {
      await shareTextFile('foods-template.csv', TEMPLATE_CSV, 'text/csv');
    } catch {
      showToast({ message: 'Could not share the template' });
    }
  };

  const done = () => {
    if (router.canDismiss()) router.dismissAll();
    router.replace('/foods' as never);
  };

  const summary = state
    ? [
        { v: String(state.added), l: 'added', c: C.ink1 },
        { v: String(state.updated), l: 'updated', c: C.ink1 },
        { v: String(state.skipped.length), l: 'skipped', c: state.skipped.length > 0 ? C.danger : C.ink1 },
      ]
    : [];

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Import foods</Text>
      </View>

      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
        <View style={styles.fileCard}>
          <IconCircle name="doc" size={44} iconSize={20} bg={C.bgSunken} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16 }} numberOfLines={1}>
              {state?.fileName ?? chosenName ?? 'Choose a CSV file'}
            </Text>
            <Text style={{ fontSize: 12, color: C.ink2 }}>
              {state ? `${state.totalRows} rows · imported just now` : 'CSV with a header row'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose file"
            onPress={() => {
              haptics.tap();
              chooseFile();
            }}
            disabled={busy}
            style={styles.chooseBtn}
          >
            <Text style={{ fontSize: 14 }}>{busy ? 'Reading…' : 'Choose file'}</Text>
          </Pressable>
        </View>

        {error ? (
          <View style={styles.card}>
            <Text style={{ fontSize: 14, color: C.danger }}>{error}</Text>
          </View>
        ) : null}

        {state ? (
          <>
            <View style={styles.card} accessible accessibilityLabel={`Import summary: ${state.report}`}>
              <View style={{ flexDirection: 'row' }}>
                {summary.map((s, i) => (
                  <View
                    key={s.l}
                    style={[
                      { flex: 1, gap: 2 },
                      i > 0 && { borderLeftWidth: 1, borderLeftColor: C.line, paddingLeft: 16 },
                    ]}
                  >
                    <Text style={{ fontSize: 34, fontWeight: '300', letterSpacing: -1, lineHeight: 38, color: s.c }}>
                      {s.v}
                    </Text>
                    <Text style={{ fontSize: 13, color: C.ink2 }}>{s.l}</Text>
                  </View>
                ))}
              </View>
              <Text style={{ fontSize: 12, color: C.ink2, marginTop: 8 }}>{state.report}</Text>
            </View>

            {state.skipped.length > 0 ? (
              <View style={styles.card}>
                <Text style={{ fontSize: 18, marginBottom: 6 }}>Skipped rows</Text>
                {state.skipped.map((r, i) => (
                  <View key={`${r.row}-${i}`} style={[styles.skipRow, i > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
                    <Icon name="alert" size={18} color={C.danger} strokeWidth={2} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 15 }}>{`Row ${r.row} · ${r.name}`}</Text>
                      <Text style={{ fontSize: 13, color: C.danger }}>{r.why}</Text>
                    </View>
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel={`Add ${r.name} by hand`}
                      onPress={() => {
                        haptics.tap();
                        router.push({ pathname: '/newfood', params: { name: r.name === 'no name' ? '' : r.name } } as never);
                      }}
                    >
                      <Text style={{ fontSize: 14, textDecorationLine: 'underline', color: C.ink1 }}>Add by hand</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        ) : null}

        <View style={styles.card}>
          <Text style={{ fontSize: 18 }}>CSV format</Text>
          <Text style={{ fontSize: 13, lineHeight: 19 }}>
            <Text style={{ fontWeight: '500' }}>Required: </Text>
            name, protein, carbs, fat
          </Text>
          <Text style={{ fontSize: 13, lineHeight: 19 }}>
            <Text style={{ fontWeight: '500' }}>Optional: </Text>
            per_amount, per_unit (default 100 g), kcal or kj, units (roti=45;bowl=150), density, micros named with a
            unit: iron_mg, vit_d_mcg.
          </Text>
          <Text style={{ fontSize: 13, lineHeight: 19, color: C.ink2 }}>
            Same name (any case) updates the existing food. Past logs never change.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save a template CSV"
            onPress={saveTemplate}
            style={styles.templateBtn}
          >
            <Text style={{ fontSize: 14 }}>Save a template CSV</Text>
          </Pressable>
        </View>
      </ScrollView>

      <PrimaryButton label="Done" onPress={done} />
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
  fileCard: {
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingVertical: 14,
    paddingLeft: 16,
    paddingRight: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  chooseBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 4,
  },
  skipRow: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  templateBtn: {
    marginTop: 6,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
