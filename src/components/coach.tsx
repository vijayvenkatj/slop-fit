import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NumberPad } from './NumberPad';
import { Icon, Text } from './ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';
import type { ConfidenceLevel, PhaseMode, StepMode } from '@/lib/coach/types';
import { confidenceWord, stepModeWord } from '@/lib/coach/words';

export function HowSurePill({ level, small }: { level: ConfidenceLevel; small?: boolean }) {
  const word = confidenceWord(level);
  const high = level === 'high';
  const medium = level === 'medium';
  return (
    <View
      style={[
        styles.surePill,
        small && styles.surePillSmall,
        { borderColor: high ? C.ink1 : C.dockIdle },
        !high && !medium && styles.surePillDashed,
      ]}
      accessible
      accessibilityLabel={`How sure: ${word}`}
    >
      {high ? <Icon name="check" size={14} color={C.ink1} strokeWidth={2.2} /> : null}
      <Text style={{ fontSize: small ? 12 : 13, color: medium ? C.ink1 : high ? C.ink1 : C.ink2 }}>{word}</Text>
    </View>
  );
}

export function ResultCard({
  title,
  kcal,
  kcalUnit = 'kcal',
  lines,
  children,
  style,
}: {
  title: string;
  kcal?: number | string;
  kcalUnit?: string;
  lines?: React.ReactNode;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.resultCard, style]}>
      <Text style={{ fontSize: 15, color: C.ink2 }}>{title}</Text>
      {kcal !== undefined ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text style={styles.resultBig}>{typeof kcal === 'number' ? Math.round(kcal).toLocaleString('en-US') : kcal}</Text>
          <Text style={{ fontSize: 15, color: C.ink2 }}>{kcalUnit}</Text>
        </View>
      ) : null}
      {lines}
      {children}
    </View>
  );
}

export function OldNewRow({ label, from, to }: { label: string; from: string; to: string }) {
  return (
    <View style={styles.oldNewRow}>
      <Text style={{ flex: 1, fontSize: 15 }}>{label}</Text>
      <Text style={{ color: C.ink2, width: 64, textAlign: 'right', fontSize: 15 }}>{from}</Text>
      <View style={{ width: 28, height: 16, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 16, height: 1.6, backgroundColor: C.ink2 }} />
        <View
          style={{
            position: 'absolute',
            right: 4,
            width: 7,
            height: 7,
            borderTopWidth: 1.6,
            borderRightWidth: 1.6,
            borderColor: C.ink2,
            transform: [{ rotate: '45deg' }],
          }}
        />
      </View>
      <Text style={{ width: 56, textAlign: 'right', fontWeight: '500', fontSize: 15 }}>{to}</Text>
    </View>
  );
}

export function ChoiceChip({
  label,
  selected,
  onPress,
  height = 44,
  fontSize = 15,
  style,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  height?: number;
  fontSize?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      onPress={() => {
        if (!selected) haptics.segmentTick();
        onPress();
      }}
      style={[
        {
          height,
          paddingHorizontal: 18,
          borderRadius: height / 2,
          backgroundColor: selected ? C.ink1 : C.bgSunken,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      <Text style={{ fontSize, color: selected ? C.inkInverse : C.ink1 }}>{label}</Text>
    </Pressable>
  );
}

export function PillSegmented<T extends string>({
  options,
  value,
  onChange,
  height = 44,
  fontSize = 14,
  accessibilityLabel,
  style,
}: {
  options: { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
  height?: number;
  fontSize?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const radius = height / 2;
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          height,
          borderRadius: radius,
          backgroundColor: C.bgSunken,
          padding: 4,
          flexDirection: 'row',
          gap: 4,
        },
        style,
      ]}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="button"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                haptics.segmentTick();
                onChange(opt.value);
              }
            }}
            style={{
              flex: 1,
              borderRadius: radius - 4,
              backgroundColor: active ? C.ink1 : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 6,
            }}
          >
            <Text style={{ fontSize, color: active ? C.inkInverse : C.ink1 }} numberOfLines={1}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const WEEKDAYS_JS = [1, 2, 3, 4, 5, 6, 0];
export const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function WeekdayPicker({
  selected,
  onToggle,
  single,
  size = 40,
}: {
  selected: number[];
  onToggle: (jsDay: number) => void;
  single?: boolean;
  size?: number;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {WEEKDAYS_JS.map((jsDay, i) => {
        const active = selected.includes(jsDay);
        return (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={WEEKDAY_NAMES[i]}
            accessibilityState={{ selected: active }}
            onPress={() => {
              haptics.segmentTick();
              onToggle(jsDay);
            }}
            style={{
              flex: 1,
              height: size,
              borderRadius: size / 2,
              backgroundColor: active ? C.ink1 : C.bgSunken,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 14, color: active ? C.inkInverse : C.ink1 }}>{WEEKDAY_LETTERS[i]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * v2 numeric entry: the board's field is a button that opens the v1 number
 * pad in a bottom sheet instead of the system keyboard.
 */
export function NumberField({
  value,
  onChange,
  unit,
  title,
  placeholder = '—',
  allowDecimal = true,
  allowEmpty = true,
  groupThousands = true,
  style,
  textStyle,
  accessibilityLabel,
  testID,
}: {
  value: string;
  onChange: (next: string) => void;
  unit?: string;
  title?: string;
  placeholder?: string;
  allowDecimal?: boolean;
  allowEmpty?: boolean;
  groupThousands?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: object;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (!open) setDraft(value);
  }, [value, open]);

  const display =
    groupThousands && /^\d+$/.test(value) && value.length > 3
      ? Number(value).toLocaleString('en-US')
      : value || placeholder;

  const pressKey = (key: string) => {
    if (key === '⌫') {
      setDraft((a) => a.slice(0, -1));
      return;
    }
    if (key === '.') {
      if (!allowDecimal) return;
      setDraft((a) => {
        if (a.includes('.')) return a;
        return a === '' ? '0.' : `${a}.`;
      });
      return;
    }
    setDraft((a) => {
      if (a === '0') return key;
      if (a.replace('.', '').length >= 8) return a;
      return `${a}${key}`;
    });
  };

  const commit = () => {
    const cleaned = draft.trim() === '' ? '' : String(Number(draft));
    onChange(cleaned === 'NaN' ? '' : cleaned);
    setOpen(false);
  };

  return (
    <>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title ?? 'Value'}
        accessibilityValue={{ text: value ? `${value}${unit ? ` ${unit}` : ''}` : placeholder }}
        onPress={() => {
          haptics.tap();
          setDraft(value);
          setOpen(true);
        }}
        style={[styles.numberField, style]}
      >
        <Text
          style={[
            {
              fontSize: 16,
              color: value ? C.ink1 : C.ink2,
              textAlign: 'right',
            },
            textStyle,
          ]}
          numberOfLines={1}
        >
          {display}
        </Text>
        {unit ? <Text style={{ fontSize: 13, color: C.ink2, marginLeft: 6 }}>{unit}</Text> : null}
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <View style={styles.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessible={false} importantForAccessibility="no" />
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 12 }]} accessibilityViewIsModal>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                onPress={() => {
                  haptics.tap();
                  setOpen(false);
                }}
                style={styles.modalCancel}
              >
                <Text style={{ fontSize: 15, color: C.ink2 }}>Cancel</Text>
              </Pressable>
              <Text style={{ flex: 1, textAlign: 'center', fontSize: 16 }} numberOfLines={1}>
                {title ?? 'Enter number'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Set"
                onPress={commit}
                style={styles.modalSet}
              >
                <Text style={{ fontSize: 15, color: C.inkInverse, fontWeight: '500' }}>Set</Text>
              </Pressable>
            </View>
            <View style={{ alignItems: 'center', paddingVertical: 8 }}>
              <Text style={{ fontSize: 52, fontWeight: '300', letterSpacing: -2, lineHeight: 56 }}>
                {draft || '0'}
                {unit ? <Text style={{ fontSize: 22, color: C.ink2 }}> {unit}</Text> : null}
              </Text>
            </View>
            <NumberPad onKey={pressKey} />
            {allowEmpty && draft !== '' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear"
                onPress={() => {
                  haptics.tap();
                  setDraft('');
                }}
                style={{ alignSelf: 'center', minHeight: 40, justifyContent: 'center', paddingHorizontal: 16 }}
              >
                <Text style={{ fontSize: 14, color: C.ink2 }}>Clear</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>
    </>
  );
}

export const PHASE_MODE_WORD: Record<PhaseMode, string> = {
  cut: 'Lose',
  psmf: 'PSMF',
  diet_break: 'Diet break',
  maintain: 'Maintain',
  gain: 'Gain',
  manual: 'Manual',
};

export const STEP_MODES: StepMode[] = ['live', 'next', 'off'];
export const STEP_MODE_OPTIONS = STEP_MODES.map((m) => ({ label: stepModeWord(m), value: m }));

export function CoachCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionEyebrow({ children }: { children: React.ReactNode }) {
  return <Text style={{ fontSize: 15, color: C.ink2, marginLeft: 4, marginTop: 8 }}>{children}</Text>;
}

export function ArrowIcon({ color = C.ink2 }: { color?: string }) {
  return (
    <View style={{ width: 28, height: 16, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 16, height: 1.6, backgroundColor: color }} />
      <View
        style={{
          position: 'absolute',
          right: 4,
          width: 7,
          height: 7,
          borderTopWidth: 1.6,
          borderRightWidth: 1.6,
          borderColor: color,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  surePill: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  surePillSmall: {
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  surePillDashed: {
    borderStyle: 'dashed',
  },
  resultCard: {
    borderWidth: 2,
    borderColor: C.ink1,
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 4,
    backgroundColor: C.bgCard,
  },
  resultBig: {
    fontSize: 40,
    fontWeight: '300',
    letterSpacing: -1.2,
  },
  oldNewRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  numberField: {
    height: 44,
    borderRadius: 14,
    backgroundColor: C.bgSunken,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    minWidth: 72,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: C.scrim,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: C.bgCanvas,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingTop: 12,
    paddingHorizontal: 16,
    gap: 8,
  },
  modalCancel: {
    height: 40,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSet: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 20,
    backgroundColor: C.ink1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: C.bgCard,
    borderRadius: 30,
    paddingVertical: 18,
    paddingHorizontal: 20,
  },
});
