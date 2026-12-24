import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, PrimaryButton } from '@/components/Buttons';
import { TickBar } from '@/components/TickBar';
import { Icon, IconCircle, Text } from '@/components/ui';
import { C } from '@/theme';
import { useToast } from '@/state/Toast';
import * as haptics from '@/lib/haptics';
import { CSVStreamParser } from '@/lib/csv';
import { formatDateWithYear, formatShortDate } from '@/lib/dates';
import {
  pickWorkoutCSVFile,
  readTextFileChunks,
  type PickedWorkoutFile,
} from '@/lib/files';
import {
  analyzeStrengthImport,
  formatCount,
  formatFileSize,
  readingProgressFraction,
  savingProgress,
  type StrengthImportAnalysis,
} from '@/lib/strength/import';
import {
  REQUIRED_STRENGTH_COLUMNS,
  StrengthCSVStreamParser,
  strengthHeaderIndex,
} from '@/lib/strength/parse';
import { ImportCancelledError } from '@/lib/strength/store';
import { beginPerf, cancelPerf } from '@/lib/perf';
import type { SkippedStrengthRow, WorkoutSet } from '@/lib/strength/types';
import { listSavedWorkoutKeys, replaceWorkoutData } from '@/db/strength';
import { notifyStrengthDataChanged } from '@/state/strengthEvents';

type Phase = 'idle' | 'reading' | 'error' | 'preview' | 'fewer' | 'saving';

interface ParsedWorkoutFile {
  sets: WorkoutSet[];
  skipped: SkippedStrengthRow[];
}

interface ProgressState {
  label: string;
  fraction: number;
}

class WrongStrengthFileError extends Error {
  missingColumns: string[];

  constructor(missingColumns: string[]) {
    super('Wrong workout file');
    this.name = 'WrongStrengthFileError';
    this.missingColumns = missingColumns;
  }
}

export default function ImportWorkoutsScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();

  const [phase, setPhase] = useState<Phase>('idle');
  const [savingBase, setSavingBase] = useState<'preview' | 'fewer'>('preview');
  const [file, setFile] = useState<PickedWorkoutFile | null>(null);
  const [parsed, setParsed] = useState<ParsedWorkoutFile | null>(null);
  const [analysis, setAnalysis] = useState<StrengthImportAnalysis | null>(null);
  const [missingColumns, setMissingColumns] = useState<string[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState>({ label: '', fraction: 0 });

  const aliveRef = useRef(true);
  const startedRef = useRef(false);
  const runIdRef = useRef(0);
  const cancelRef = useRef(false);
  const leaveOnCancelRef = useRef(false);

  const busy = phase === 'reading' || phase === 'saving';

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const leaveToCaller = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/' as never);
  }, []);

  const leaveAfterCancel = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    if (parsed && analysis) {
      setPhase(analysis.isFewer ? 'fewer' : 'preview');
    } else {
      setFile(null);
      setPhase('idle');
    }
    setProgress({ label: '', fraction: 0 });
  }, [analysis, parsed]);

  const readAndPreview = useCallback(
    async (picked: PickedWorkoutFile, runId: number) => {
      const isCancelled = () =>
        cancelRef.current || runIdRef.current !== runId || !aliveRef.current;

      // Pass 1: validate the header and count rows so reading progress has a total.
      let sawHeader = false;
      let totalRows = 0;
      const countParser = new CSVStreamParser();
      const handleCountRow = (cells: string[]) => {
        if (!sawHeader) {
          sawHeader = true;
          const { missingColumns: missing } = strengthHeaderIndex(
            cells.map((cell) => cell.trim()),
          );
          if (missing.length > 0) throw new WrongStrengthFileError(missing);
        } else {
          totalRows += 1;
        }
      };

      const counted = await readTextFileChunks(
        picked.uri,
        (text, bytesRead) => {
          if (isCancelled()) throw new ImportCancelledError();
          for (const row of countParser.push(text)) handleCountRow(row.cells);
          setProgress({
            label: 'Reading…',
            fraction: readingProgressFraction(
              'counting',
              picked.size > 0 ? bytesRead / picked.size : 0,
            ),
          });
        },
        { isCancelled },
      );
      if (!counted || isCancelled()) throw new ImportCancelledError();
      for (const row of countParser.finish()) handleCountRow(row.cells);
      if (!sawHeader) throw new WrongStrengthFileError([...REQUIRED_STRENGTH_COLUMNS]);

      // Pass 2: parse sets in chunks, updating set progress without blocking the UI.
      const parser = new StrengthCSVStreamParser();
      const parsedChunks = await readTextFileChunks(
        picked.uri,
        (text) => {
          if (isCancelled()) throw new ImportCancelledError();
          parser.push(text);
          const done = Math.min(totalRows, parser.rowsParsed);
          setProgress({
            label: `Reading ${formatCount(done)} of ${formatCount(totalRows)} sets`,
            fraction: readingProgressFraction('parsing', totalRows > 0 ? done / totalRows : 1),
          });
        },
        { isCancelled },
      );
      if (!parsedChunks || isCancelled()) throw new ImportCancelledError();
      const result = parser.finish();
      if (result.error) throw new WrongStrengthFileError(result.missingColumns);

      const savedKeys = await listSavedWorkoutKeys();
      if (isCancelled()) throw new ImportCancelledError();

      const nextAnalysis = analyzeStrengthImport(result.sets, result.skipped, savedKeys);
      setParsed({ sets: result.sets, skipped: result.skipped });
      setAnalysis(nextAnalysis);
      setPhase('preview');
    },
    [],
  );

  const chooseFile = useCallback(async () => {
    if (busy) return;
    const hadFile = file !== null;
    let picked: PickedWorkoutFile | null = null;
    try {
      picked = await pickWorkoutCSVFile();
    } catch {
      if (!aliveRef.current) return;
      haptics.reject();
      if (!hadFile) {
        setFile(null);
        setPhase('idle');
      } else {
        showToast({ message: 'Could not open the file picker' });
      }
      return;
    }
    if (!aliveRef.current) return;
    if (!picked) {
      if (!hadFile) leaveToCaller();
      return;
    }

    const runId = ++runIdRef.current;
    cancelRef.current = false;
    leaveOnCancelRef.current = false;
    setFile(picked);
    setParsed(null);
    setAnalysis(null);
    setMissingColumns([]);
    setReadError(null);
    setProgress({ label: 'Reading…', fraction: 0 });
    setPhase('reading');

    try {
      await readAndPreview(picked, runId);
    } catch (err) {
      if (runIdRef.current !== runId || !aliveRef.current) return;
      if (err instanceof WrongStrengthFileError) {
        setMissingColumns(err.missingColumns);
        setReadError(null);
        setPhase('error');
        haptics.reject();
        return;
      }
      if (err instanceof ImportCancelledError) {
        if (leaveOnCancelRef.current) leaveAfterCancel();
        else {
          setFile(null);
          setPhase('idle');
        }
        return;
      }
      setMissingColumns([]);
      setReadError('This file can’t be read. Nothing in SlopFit has changed.');
      setPhase('error');
      haptics.reject();
    }
  }, [busy, file, leaveAfterCancel, leaveToCaller, readAndPreview, showToast]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    chooseFile().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (busy) {
          leaveOnCancelRef.current = true;
          cancelRef.current = true;
          return true;
        }
        if (phase === 'fewer') {
          setPhase('preview');
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [busy, phase]),
  );

  const handleBack = () => {
    if (busy) {
      leaveOnCancelRef.current = true;
      cancelRef.current = true;
      return;
    }
    if (phase === 'fewer') {
      setPhase('preview');
      return;
    }
    leaveToCaller();
  };

  const startImport = async () => {
    if (!parsed || parsed.sets.length === 0 || !file || !analysis || busy) return;
    beginPerf('import');
    const base: 'preview' | 'fewer' = phase === 'fewer' ? 'fewer' : 'preview';
    const runId = ++runIdRef.current;
    cancelRef.current = false;
    leaveOnCancelRef.current = false;
    setSavingBase(base);
    setProgress(
      savingProgress({
        setsWritten: 0,
        totalSets: parsed.sets.length,
        sessionsWritten: 0,
        totalSessions: 0,
      }),
    );
    setPhase('saving');

    try {
      await replaceWorkoutData(parsed.sets, {
        isCancelled: () =>
          cancelRef.current || runIdRef.current !== runId || !aliveRef.current,
        onProgress: (p) => {
          if (runIdRef.current !== runId || !aliveRef.current) return;
          setProgress(savingProgress(p));
        },
      });
      if (runIdRef.current !== runId || !aliveRef.current) return;
      notifyStrengthDataChanged();
      haptics.confirm();
      leaveToCaller();
    } catch (err) {
      if (runIdRef.current !== runId || !aliveRef.current) return;
      if (err instanceof ImportCancelledError) {
        cancelPerf('import');
        if (leaveOnCancelRef.current) leaveAfterCancel();
        else setPhase(base);
        return;
      }
      cancelPerf('import');
      haptics.reject();
      showToast({ message: 'Could not save workouts. Nothing changed.' });
      setPhase(base);
    }
  };

  const contentPhase: Phase = phase === 'saving' ? savingBase : phase;
  const showFooter = phase !== 'idle';
  const fileName = file?.name ?? 'Choose a workout CSV';
  const sizeLabel = file ? formatFileSize(file.size) : '';
  const fileState = file
    ? phase === 'error'
      ? 'not read'
      : phase === 'reading'
        ? 'reading'
        : 'read just now'
    : '';
  const fileSubtitle = file
    ? sizeLabel
      ? `${sizeLabel} · ${fileState}`
      : fileState
    : 'CSV with a header row';

  const preview = analysis?.preview ?? null;
  const newWorkouts = useMemo(() => preview?.newWorkouts ?? [], [preview]);

  const footer = (() => {
    if (phase === 'saving' || phase === 'reading') {
      return (
        <View
          style={styles.progressBox}
          accessible
          accessibilityLabel={progress.label}
        >
          <Text style={styles.progressLabel} numberOfLines={2}>
            {progress.label}
          </Text>
          <TickBar
            n={44}
            fraction={progress.fraction}
            width={318}
            height={12}
            strokeWidth={4}
            accessibilityLabel={progress.label}
          />
        </View>
      );
    }
    if (phase === 'error') {
      return (
        <View style={styles.footer}>
          <PrimaryButton label="Choose another file" onPress={() => chooseFile()} />
        </View>
      );
    }
    if (analysis && analysis.preview.workoutCount === 0) {
      return (
        <View style={styles.footer}>
          <PrimaryButton label="Choose another file" onPress={() => chooseFile()} />
        </View>
      );
    }
    if (phase === 'fewer' && analysis) {
      return (
        <View style={styles.footer}>
          <PrimaryButton label="Choose another file" onPress={() => chooseFile()} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Import anyway"
            onPress={() => startImport()}
            style={({ pressed }) => [styles.ghostButton, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.ghostLabel}>Import anyway</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.footer}>
        <Text style={styles.footnote}>
          Replaces the workouts saved in SlopFit. Your main lifts and muscle changes stay.
        </Text>
        <PrimaryButton
          label="Import"
          silent={!analysis?.isFewer}
          onPress={() => {
            if (analysis?.isFewer) setPhase('fewer');
            else startImport();
          }}
        />
      </View>
    );
  })();

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16 }]}>
      <View style={styles.headerRow}>
        <BackButton onPress={handleBack} />
        <Text style={styles.headerTitle}>Import workouts</Text>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 168 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.fileCard}>
          <IconCircle name="doc" size={44} iconSize={20} bg={C.bgSunken} />
          <View style={styles.fileText}>
            <Text style={styles.fileName} numberOfLines={1}>
              {fileName}
            </Text>
            <Text style={styles.fileMeta}>{fileSubtitle}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={file ? 'Change file' : 'Choose file'}
            accessibilityState={{ disabled: busy }}
            hitSlop={4}
            disabled={busy}
            onPress={() => {
              haptics.tap();
              chooseFile().catch(() => {});
            }}
            style={({ pressed }) => [
              styles.changeBtn,
              busy && { opacity: 0.5 },
              pressed && { opacity: 0.7 },
            ]}
          >
            <Text style={styles.changeLabel}>{file ? 'Change' : 'Choose file'}</Text>
          </Pressable>
        </View>

        {contentPhase === 'error' ? (
          <View style={styles.errorCard}>
            <View style={styles.errorHeader}>
              <Icon name="alert" size={22} color={C.danger} strokeWidth={2} />
              <Text style={styles.errorTitle}>This isn’t a workout file</Text>
            </View>
            <Text style={styles.errorBody}>
              {readError ?? 'These columns are missing. Nothing in SlopFit has changed.'}
            </Text>
            {missingColumns.length > 0 ? (
              <View style={styles.missingWrap}>
                {missingColumns.map((column) => (
                  <View key={column} style={styles.missingChip}>
                    <Text style={styles.missingChipText}>{column}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {contentPhase === 'fewer' && analysis && preview ? (
          <>
            <View style={styles.fewerCard}>
              <Text style={styles.fewerTitle}>This file has fewer workouts</Text>
              <Text style={styles.fewerBody}>
                {`Importing it would remove ${formatCount(analysis.removedCount)} ${
                  analysis.removedCount === 1 ? 'workout' : 'workouts'
                } from SlopFit. It may be an older export.`}
              </Text>
            </View>
            <View style={styles.rowsCard}>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>In SlopFit now</Text>
                <Text style={styles.rowValue}>
                  {`${formatCount(analysis.saved.workoutCount)}, ${
                    analysis.saved.latestDate
                      ? `up to ${formatDateWithYear(analysis.saved.latestDate)}`
                      : 'no dates'
                  }`}
                </Text>
              </View>
              <View style={[styles.row, styles.rowDivider]}>
                <Text style={styles.rowLabel}>In this file</Text>
                <Text style={styles.rowValue}>
                  {`${formatCount(analysis.incoming.workoutCount)}, ${
                    analysis.incoming.latestDate
                      ? `up to ${formatDateWithYear(analysis.incoming.latestDate)}`
                      : 'no dates'
                  }`}
                </Text>
              </View>
            </View>
          </>
        ) : null}

        {contentPhase === 'preview' && preview ? (
          <>
            <View
              style={styles.statsCard}
              accessible
              accessibilityLabel={`${formatCount(preview.workoutCount)} workouts, ${formatCount(
                preview.newWorkoutCount,
              )} new, ${formatCount(preview.setCount)} sets`}
            >
              {[
                { value: formatCount(preview.workoutCount), label: 'workouts' },
                { value: formatCount(preview.newWorkoutCount), label: 'new' },
                { value: formatCount(preview.setCount), label: 'sets' },
              ].map((item, index) => (
                <View
                  key={item.label}
                  style={[styles.stat, index > 0 && styles.statDivider]}
                >
                  <Text style={styles.statValue}>{item.value}</Text>
                  <Text style={styles.statLabel}>{item.label}</Text>
                </View>
              ))}
            </View>

            <View style={styles.rowsCard}>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>From</Text>
                <Text style={styles.rowValue}>
                  {preview.firstDate ? formatDateWithYear(preview.firstDate) : '—'}
                </Text>
              </View>
              <View style={[styles.row, styles.rowDivider]}>
                <Text style={styles.rowLabel}>To</Text>
                <Text style={styles.rowValue}>
                  {preview.lastDate ? formatDateWithYear(preview.lastDate) : '—'}
                </Text>
              </View>
              <View style={[styles.row, styles.rowDivider]}>
                <Text style={styles.rowLabel}>Exercises</Text>
                <Text style={styles.rowValue}>{formatCount(preview.exerciseCount)}</Text>
              </View>
              <View style={[styles.row, styles.rowDivider]}>
                <Text style={styles.rowLabel}>Rows skipped</Text>
                <Text style={styles.rowValue}>{formatCount(preview.skippedCount)}</Text>
              </View>
            </View>

            {preview.workoutCount === 0 ? (
              <View style={styles.fewerCard}>
                <Text style={styles.fewerTitle}>No usable workouts</Text>
                <Text style={styles.fewerBody}>Nothing in SlopFit has changed.</Text>
              </View>
            ) : null}

            {newWorkouts.length > 0 ? (
              <View style={styles.newCard}>
                <Text style={styles.cardTitle}>New since last time</Text>
                {newWorkouts.map((item) => (
                  <View key={item.workout} style={[styles.newRow, styles.newRowDivider]}>
                    <Text style={styles.newDate}>{formatShortDate(item.date)}</Text>
                    <Text style={styles.newTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.newSets}>{`${formatCount(item.sets)} ${
                      item.sets === 1 ? 'set' : 'sets'
                    }`}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {preview.skipped.length > 0 ? (
              <View style={styles.skippedCard}>
                <Text style={styles.skippedTitle}>Skipped rows</Text>
                {preview.skipped.map((row, index) => (
                  <View
                    key={`${row.row}-${index}`}
                    style={[styles.skippedRow, index > 0 && styles.rowDivider]}
                  >
                    <Icon name="alert" size={18} color={C.danger} strokeWidth={2} />
                    <View style={styles.skippedText}>
                      <Text style={styles.skippedName}>
                        {`Row ${row.row} · ${row.exercise || 'no exercise'}`}
                      </Text>
                      <Text style={styles.skippedWhy}>{row.why}</Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      {showFooter ? (
        <View style={[styles.footerHost, { paddingBottom: insets.bottom + 16 }]}>{footer}</View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bgCanvas,
  },
  headerRow: {
    height: 52,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerTitle: {
    flex: 1,
    fontSize: 18,
    marginLeft: 10,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 12,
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
  fileText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  fileName: {
    fontSize: 16,
  },
  fileMeta: {
    fontSize: 13,
    color: C.ink2,
  },
  changeBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeLabel: {
    fontSize: 14,
  },
  statsCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
    flexDirection: 'row',
  },
  stat: {
    flex: 1,
    gap: 2,
  },
  statDivider: {
    borderLeftWidth: 1,
    borderLeftColor: C.line,
    paddingLeft: 16,
  },
  statValue: {
    fontSize: 32,
    fontWeight: '300',
    letterSpacing: -1,
    lineHeight: 35,
  },
  statLabel: {
    fontSize: 13,
    color: C.ink2,
  },
  rowsCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 8,
    paddingHorizontal: 20,
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  rowLabel: {
    fontSize: 15,
    color: C.ink2,
  },
  rowValue: {
    fontSize: 15,
    textAlign: 'right',
    flexShrink: 1,
  },
  newCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 16,
    paddingBottom: 4,
    paddingHorizontal: 20,
  },
  cardTitle: {
    fontSize: 18,
    paddingBottom: 8,
  },
  newRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  newRowDivider: {
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  newDate: {
    width: 56,
    fontSize: 15,
    color: C.ink2,
  },
  newTitle: {
    flex: 1,
    fontSize: 15,
  },
  newSets: {
    fontSize: 15,
    color: C.ink2,
  },
  skippedCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 16,
    paddingBottom: 8,
    paddingHorizontal: 20,
  },
  skippedTitle: {
    fontSize: 18,
    marginBottom: 4,
  },
  skippedRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  skippedText: {
    flex: 1,
    gap: 2,
  },
  skippedName: {
    fontSize: 15,
  },
  skippedWhy: {
    fontSize: 13,
    color: C.danger,
  },
  errorCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 8,
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  errorTitle: {
    flex: 1,
    fontSize: 22,
    letterSpacing: -0.4,
  },
  errorBody: {
    fontSize: 15,
    lineHeight: 22,
    color: C.ink2,
  },
  missingWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  missingChip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: C.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missingChipText: {
    fontSize: 13,
  },
  fewerCard: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 20,
    gap: 8,
  },
  fewerTitle: {
    fontSize: 26,
    fontWeight: '300',
    letterSpacing: -0.6,
    lineHeight: 31,
  },
  fewerBody: {
    fontSize: 15,
    lineHeight: 22,
    color: C.ink2,
  },
  footerHost: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 0,
    backgroundColor: C.bgCanvas,
    paddingTop: 6,
  },
  footer: {
    gap: 8,
  },
  footnote: {
    fontSize: 13,
    color: C.ink2,
    textAlign: 'center',
    lineHeight: 19,
    paddingHorizontal: 12,
    paddingBottom: 4,
  },
  ghostButton: {
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostLabel: {
    fontSize: 15,
  },
  progressBox: {
    minHeight: 56,
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  progressLabel: {
    fontSize: 15,
    textAlign: 'center',
  },
});
