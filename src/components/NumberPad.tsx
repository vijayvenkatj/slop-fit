import React, { useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text } from './ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';

export const NUMBER_PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'];

export const NumberPad = React.memo(function NumberPad({
  onKey,
  onDeleteLong,
  keyHeight = 56,
}: {
  onKey: (key: string) => void;
  onDeleteLong?: () => void;
  keyHeight?: number;
}) {
  const longFired = useRef(false);
  const rows = [NUMBER_PAD_KEYS.slice(0, 3), NUMBER_PAD_KEYS.slice(3, 6), NUMBER_PAD_KEYS.slice(6, 9), NUMBER_PAD_KEYS.slice(9, 12)];
  return (
    <View style={styles.grid}>
      {rows.map((row, ri) => (
        <View key={ri} style={styles.row}>
          {row.map((key) => {
            const isAction = key === '⌫' || key === '.';
            const label = key === '⌫' ? 'Delete' : key === '.' ? 'Decimal point' : key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={label}
                android_ripple={{ color: isAction ? C.rippleDark : C.rippleDark }}
                onPressIn={() => {
                  longFired.current = false;
                }}
                onLongPress={() => {
                  if (key === '⌫' && onDeleteLong) {
                    longFired.current = true;
                    haptics.longPress();
                    onDeleteLong();
                  }
                }}
                delayLongPress={450}
                onPress={() => {
                  if (longFired.current) {
                    longFired.current = false;
                    return;
                  }
                  haptics.numberPadKey();
                  onKey(key);
                }}
                style={({ pressed }) => [
                  styles.key,
                  { height: keyHeight, backgroundColor: isAction ? C.bgTrack : C.bgCard },
                  pressed && styles.pressed,
                ]}
              >
                {key === '⌫' ? (
                  <Icon name="trash" size={22} color={C.ink1} strokeWidth={1.6} />
                ) : (
                  <Text style={styles.keyText}>{key}</Text>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  grid: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  key: {
    flex: 1,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  keyText: {
    fontSize: 26,
    fontWeight: '300',
  },
  pressed: {
    opacity: 0.7,
  },
});
