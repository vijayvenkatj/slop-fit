import React, { useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import * as haptics from '@/lib/haptics';
import { C } from '@/theme';

const THRESHOLD = -80;

/** H8: swipe left past threshold deletes; haptic fires once per gesture at the threshold. */
export function SwipeRow({
  children,
  onDelete,
}: {
  children: React.ReactNode;
  onDelete: () => void;
}) {
  const translateX = useRef(new Animated.Value(0)).current;
  const fired = useRef(false);
  const onDeleteRef = useRef(onDelete);
  onDeleteRef.current = onDelete;

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, g) => g.dx < -10 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        fired.current = false;
      },
      onPanResponderMove: (_evt, g) => {
        translateX.setValue(Math.max(-120, Math.min(0, g.dx)));
        if (g.dx < THRESHOLD && !fired.current) {
          fired.current = true;
          haptics.swipeThreshold();
        }
      },
      onPanResponderRelease: (_evt, g) => {
        if (g.dx <= THRESHOLD || g.vx < -0.6) {
          translateX.setValue(0);
          onDeleteRef.current();
        } else {
          Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  return (
    <View style={styles.wrap}>
      <Animated.View style={{ transform: [{ translateX }] }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: C.bgCard,
  },
});
