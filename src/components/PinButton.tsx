import React, { useRef } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';
import { toggleLiftPin } from '@/db/strength';
import { notifyStrengthDataChanged } from '@/state/strengthEvents';
import { useToast } from '@/state/Toast';

/** X8/X9 reusable persisted main-lift pin toggle with H5 and the 6-lift cap. */
export function PinButton({
  exercise,
  pinned,
  onChanged,
  size = 48,
}: {
  exercise: string;
  pinned: boolean;
  onChanged?: (pinned: boolean) => void;
  size?: number;
}) {
  const { showToast } = useToast();
  const pending = useRef(false);

  const onPress = async () => {
    if (pending.current) return;
    pending.current = true;
    try {
      const result = await toggleLiftPin(exercise);
      if (result.blocked) {
        showToast({ message: 'Up to 6 main lifts' });
        return;
      }
      if (result.pinned) haptics.toggleOn();
      else haptics.toggleOff();
      notifyStrengthDataChanged();
      onChanged?.(result.pinned);
    } catch {
      // A failed preference write must never break the screen.
    } finally {
      pending.current = false;
    }
  };

  const fg = pinned ? C.inkInverse : C.ink1;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={pinned ? 'Remove from main lifts' : 'Add to main lifts'}
      accessibilityState={{ selected: pinned }}
      android_ripple={{ color: pinned ? C.rippleLight : C.rippleDark, borderless: false }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: pinned ? C.ink1 : C.bgCard,
        },
        pressed && { opacity: 0.86 },
      ]}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24" aria-hidden>
        <Path
          d="M9 4h6l-.7 6 3.2 3.2H6.5L9.7 10z M12 13.2V20"
          fill={pinned ? C.inkInverse : 'none'}
          stroke={fg}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
});
