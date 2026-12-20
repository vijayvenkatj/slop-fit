import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoundButton, PrimaryButton } from '@/components/Buttons';
import { NumberPad } from '@/components/NumberPad';
import { PopValue } from '@/components/motion';
import { Segmented } from '@/components/Segmented';
import { DatePickerModal } from '@/components/DatePickerModal';
import { FieldInput, Icon, Text } from '@/components/ui';
import { C } from '@/theme';
import { useSettings } from '@/state/Settings';
import { useToast } from '@/state/Toast';
import { notifyDataChanged } from '@/state/dataEvents';
import * as haptics from '@/lib/haptics';
import { addDaysKey, formatShortDate, isValidDateKey, todayKey } from '@/lib/dates';
import { formatNumber, formatWeight, parseNumberInput } from '@/lib/nutrition';
import {
  BODY_MEASUREMENT_FIELDS,
  cmToDisplay,
  displayToCm,
  displayToKg,
  formatDisplayLength,
  formatDisplayWeight,
  kgToDisplay,
  latestTrend,
  type LengthDisplayUnit,
  type MeasurementKey,
  type Measurements,
  type WeightDisplayUnit,
} from '@/lib/weight';
import {
  deleteMeasurements,
  deleteWeight,
  getMeasurements,
  getWeight,
  listWeights,
  saveMeasurements,
  upsertWeight,
} from '@/db/repo';

function relativeDayLabel(day: string, today: string): string {
  if (day === today) return 'today';
  if (day === addDaysKey(today, -1)) return 'yesterday';
  return formatShortDate(day);
}

export default function WeightScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string; measurements?: string }>();
  const { weightUnit, lengthUnit, setWeightUnit } = useSettings();
  const { showToast } = useToast();
  const today = todayKey();
  const [date, setDate] = useState(
    typeof params.date === 'string' && isValidDateKey(params.date) ? params.date : today,
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [input, setInput] = useState('');
  const [replaceOnNext, setReplaceOnNext] = useState(true);
  const [weights, setWeights] = useState<{ date: string; kg: number }[]>([]);
  const [measurementsOpen, setMeasurementsOpen] = useState(params.measurements === '1');
  const [measurements, setMeasurements] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [measurementError, setMeasurementError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const loadDate = useCallback(
    async (d: string, unit: WeightDisplayUnit, active?: () => boolean) => {
      const [w, m, all] = await Promise.all([getWeight(d), getMeasurements(d), listWeights()]);
      if (active && !active()) return;
      setWeights(all);
      let initial = '';
      if (w) {
        initial = formatDisplayWeight(w.kg, unit);
      } else if (all.length > 0) {
        initial = formatDisplayWeight(all[all.length - 1].kg, unit);
      }
      setInput(initial);
      setReplaceOnNext(initial !== '');
      const nextM: Record<string, string> = {};
      if (m) {
        for (const f of BODY_MEASUREMENT_FIELDS) {
          const v = m.values[f.key];
          if (v !== undefined && v !== null) {
            nextM[f.key] = f.key === 'bodyFat' ? formatNumber(v) : formatDisplayLength(v, lengthUnit);
          }
        }
      }
      setMeasurements(nextM);
      setLoaded(true);
    },
    [lengthUnit],
  );

  useEffect(() => {
    let active = true;
    loadDate(date, weightUnit, () => active).catch(() => setLoaded(true));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  useFocusEffect(
    useCallback(() => {
      loadDate(date, weightUnit).catch(() => {});
      return () => {};
    }, [date, weightUnit, loadDate]),
  );

  const parsed = useMemo(() => {
    const n = parseNumberInput(input);
    return n === null || Number.isNaN(n) ? null : n;
  }, [input]);

  const stepWeight = (delta: number) => {
    const base = parsed ?? 0;
    const next = Math.max(0, Math.round((base + delta) * 10) / 10);
    setInput(formatWeight(next));
    setReplaceOnNext(false);
    setError(null);
    haptics.weightStep();
  };

  const pressKey = (key: string) => {
    setError(null);
    if (replaceOnNext) {
      setReplaceOnNext(false);
      if (key !== '⌫') {
        if (key === '.') {
          setInput('0.');
          return;
        }
        setInput(key);
        return;
      }
    }
    if (key === '⌫') {
      setInput((a) => a.slice(0, -1));
      return;
    }
    if (key === '.') {
      if (input.includes('.')) return;
      setInput((a) => (a === '' ? '0.' : `${a}.`));
      return;
    }
    setInput((a) => {
      if (a === '0') return key;
      if (a.replace('.', '').length >= 6) return a;
      return `${a}${key}`;
    });
  };

  const clearInput = () => {
    setInput('');
    setReplaceOnNext(false);
    setError(null);
  };

  const changeUnit = async (next: WeightDisplayUnit) => {
    const kg = parsed !== null ? displayToKg(parsed, weightUnit) : null;
    await setWeightUnit(next);
    if (kg !== null) {
      setInput(formatDisplayWeight(kg, next));
      setReplaceOnNext(true);
    }
  };

  const save = async () => {
    setMeasurementError(null);
    if (parsed === null || parsed <= 0) {
      haptics.reject();
      setError('Enter a weight more than 0');
      return;
    }
    const kg = displayToKg(parsed, weightUnit);

    const values: Measurements = {};
    let hasMeasurement = false;
    for (const f of BODY_MEASUREMENT_FIELDS) {
      const raw = (measurements[f.key] ?? '').trim();
      if (raw === '') continue;
      const n = parseNumberInput(raw);
      if (n === null || Number.isNaN(n) || n <= 0) {
        haptics.reject();
        setMeasurementError(`${f.name} must be more than 0`);
        return;
      }
      if (f.key === 'bodyFat') {
        values.bodyFat = n;
      } else {
        values[f.key] = displayToCm(n, lengthUnit);
      }
      hasMeasurement = true;
    }

    const prevWeight = await getWeight(date);
    const prevMeasurements = await getMeasurements(date);
    await upsertWeight(date, kg);
    if (measurementsOpen && hasMeasurement) {
      await saveMeasurements(date, values);
    }
    notifyDataChanged();
    haptics.confirm();
    showToast({
      message: `${prevWeight ? 'Updated' : 'Saved'} weight · ${formatDisplayWeight(kg, weightUnit)} ${weightUnit}`,
      actionLabel: 'Undo',
      onAction: async () => {
        if (prevWeight) await upsertWeight(date, prevWeight.kg);
        else await deleteWeight(date);
        if (measurementsOpen && hasMeasurement) {
          if (prevMeasurements) await saveMeasurements(date, prevMeasurements.values);
          else await deleteMeasurements(date);
        }
        notifyDataChanged();
      },
    });
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const dateLabel = date === today ? 'Today' : date === addDaysKey(today, -1) ? 'Yesterday' : formatShortDate(date);
  const upToDate = weights.filter((w) => w.date <= date);
  const trendKg = upToDate.length > 0 ? latestTrend(upToDate, date) : null;
  const previous = [...upToDate].reverse().find((w) => w.date < date) ?? null;
  const trendDisplay = trendKg !== null ? formatWeight(kgToDisplay(trendKg, weightUnit)) : null;

  const stepperLabel = weightUnit === 'kg' ? 'kg' : 'lb';

  return (
    <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.headerRow}>
        <RoundButton
          icon="close"
          label="Close"
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/');
          }}
        />
        <Text style={{ flex: 1, fontSize: 18, marginLeft: 10 }}>Log weight</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Date ${date}, tap to change`}
          onPress={() => {
            haptics.tap();
            setPickerOpen(true);
          }}
          style={styles.dateChip}
        >
          <Text style={{ fontSize: 14 }}>{dateLabel}</Text>
          <Icon name="chevronDown" size={14} color={C.ink1} strokeWidth={2} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
        <View style={{ alignItems: 'center', gap: 6, paddingTop: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <RoundButton
              icon="minus"
              label={`Decrease weight by 0.1 ${stepperLabel}`}
              silent
              onPress={() => stepWeight(-0.1)}
            />
            <PopValue
              value={input}
              accessible
              accessibilityRole="text"
              accessibilityLabel={`${input || '0'} ${weightUnit === 'kg' ? 'kilograms' : 'pounds'}`}
              style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: 4 }}
            >
              <Text style={styles.bigNum}>{input === '' ? '0' : input}</Text>
              <Text style={styles.bigUnit}>{weightUnit}</Text>
            </PopValue>
            <RoundButton
              icon="plus"
              label={`Increase weight by 0.1 ${stepperLabel}`}
              silent
              onPress={() => stepWeight(0.1)}
            />
          </View>
          <Text style={{ fontSize: 14, color: C.ink2, textAlign: 'center' }}>
            {trendDisplay !== null
              ? `Trend ${trendDisplay} ${weightUnit} · last entry ${
                  previous
                    ? `${formatDisplayWeight(previous.kg, weightUnit)} ${weightUnit} ${relativeDayLabel(previous.date, today)}`
                    : 'none'
                }`
              : 'No entries yet'}
          </Text>
          {error ? <Text style={{ fontSize: 13, color: C.danger }}>{error}</Text> : null}
        </View>

        <Segmented
          accessibilityLabel="Weight unit"
          options={[
            { label: 'kg', value: 'kg' },
            { label: 'lb', value: 'lb' },
          ]}
          value={weightUnit}
          onChange={(v) => changeUnit(v as WeightDisplayUnit).catch(() => {})}
          height={48}
          fontSize={15}
          width={180}
          style={{ alignSelf: 'center' }}
        />
        <Text style={{ fontSize: 12, color: C.ink2, textAlign: 'center' }}>
          One weight per day. Saving again today replaces this entry.
        </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add measurements optional"
          accessibilityState={{ expanded: measurementsOpen }}
          onPress={() => {
            haptics.tap();
            setMeasurementsOpen((v) => !v);
          }}
          style={styles.measureRow}
        >
          <Text style={{ flex: 1, fontSize: 15 }}>
            {measurementsOpen ? 'Measurements' : 'Add measurements'}{' '}
            <Text style={{ color: C.ink2 }}>· optional</Text>
          </Text>
          <Icon name={measurementsOpen ? 'chevronDown' : 'chevronRight'} size={18} color={C.ink1} />
        </Pressable>

        {measurementsOpen ? (
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {BODY_MEASUREMENT_FIELDS.map((f) => (
                <FieldInput
                  key={f.key}
                  label={
                    f.key === 'bodyFat'
                      ? 'Body fat (%)'
                      : `${f.name} (${lengthUnit})`
                  }
                  accessibilityLabel={
                    f.key === 'bodyFat' ? 'Body fat' : `${f.name} in ${lengthUnit}`
                  }
                  value={measurements[f.key] ?? ''}
                  onChangeText={(t) => {
                    setMeasurements((m) => ({ ...m, [f.key]: t }));
                    setMeasurementError(null);
                  }}
                  keyboardType="decimal-pad"
                  containerStyle={{ width: '47%', flexGrow: 1 }}
                  inputStyle={{ height: 44, paddingHorizontal: 12 }}
                />
              ))}
            </View>
            {measurementError ? <Text style={{ fontSize: 12, color: C.danger }}>{measurementError}</Text> : null}
          </View>
        ) : null}
      </ScrollView>

      <NumberPad onKey={pressKey} onDeleteLong={clearInput} />

      <PrimaryButton label="Save weight" onPress={save} silent />

      <DatePickerModal
        visible={pickerOpen}
        initialDate={date}
        onClose={() => setPickerOpen(false)}
        onSelect={(d) => {
          setDate(d);
          setMeasurementsOpen((v) => v);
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
    gap: 12,
  },
  headerRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateChip: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: C.bgCard,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bigNum: {
    fontSize: 84,
    fontWeight: '300',
    letterSpacing: -4,
    lineHeight: 86,
  },
  bigUnit: {
    fontSize: 26,
    fontWeight: '300',
    color: C.ink2,
  },
  measureRow: {
    height: 56,
    backgroundColor: C.bgCard,
    borderRadius: 26,
    paddingLeft: 20,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 10,
  },
});
