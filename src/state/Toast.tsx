import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/ui';
import { useReduceMotion } from '@/components/motion';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';

export interface ToastOptions {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
  /** Skip the generic tap on the action button when the action fires its own haptic (H15 Undo). */
  silentAction?: boolean;
}

interface ToastState extends ToastOptions {
  id: number;
}

const ToastContext = createContext<{ showToast: (options: ToastOptions) => void }>({
  showToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

function ToastHost({
  toast,
  onAction,
  onExpire,
}: {
  toast: ToastState;
  onAction: () => void;
  onExpire: (id: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const opacity = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const translateY = useRef(new Animated.Value(reduce ? 0 : 16)).current;
  const scale = useRef(new Animated.Value(reduce ? 1 : 0.94)).current;

  useEffect(() => {
    if (!reduce) {
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 190,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          speed: 22,
          bounciness: 5,
        }),
        Animated.spring(scale, {
          toValue: 1,
          useNativeDriver: true,
          speed: 22,
          bounciness: 6,
        }),
      ]).start();
    }
    let exit: Animated.CompositeAnimation | null = null;
    const timer = setTimeout(() => {
      if (reduce) {
        onExpire(toast.id);
        return;
      }
      exit = Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: 160,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(translateY, { toValue: 8, duration: 160, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 0.97, duration: 160, useNativeDriver: true }),
      ]);
      exit.start(({ finished }) => {
        if (finished) onExpire(toast.id);
      });
    }, toast.duration ?? 4000);
    return () => {
      clearTimeout(timer);
      exit?.stop();
    };
  }, [opacity, onExpire, reduce, scale, toast.duration, toast.id, translateY]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.host,
        {
          bottom: insets.bottom + 8 + 64 + 12,
          opacity,
          transform: [{ translateY }, { scale }],
        },
      ]}
    >
      <View style={styles.toast} accessibilityRole="alert" accessibilityLiveRegion="polite" accessibilityLabel={toast.message}>
        <Text style={styles.message} numberOfLines={2}>
          {toast.message}
        </Text>
        {toast.onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={toast.actionLabel ?? 'Undo'}
            onPress={() => {
              if (!toast.silentAction) haptics.tap();
              onAction();
            }}
            style={styles.action}
          >
            <Text style={styles.actionText}>{toast.actionLabel ?? 'Undo'}</Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((options: ToastOptions) => {
    setToast({ id: Date.now() + Math.random(), ...options });
  }, []);

  const expireToast = useCallback((id: number) => {
    setToast((cur) => (cur && cur.id === id ? null : cur));
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <ToastHost
          toast={toast}
          onExpire={expireToast}
          onAction={() => {
            const action = toast.onAction;
            setToast(null);
            if (action) action();
          }}
        />
      ) : null}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 100,
    elevation: 12,
  },
  toast: {
    minHeight: 56,
    borderRadius: 28,
    backgroundColor: C.ink1,
    paddingLeft: 20,
    paddingRight: 8,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  message: {
    flex: 1,
    fontSize: 15,
    color: C.inkInverse,
  },
  action: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: C.bgCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    fontSize: 14,
    fontWeight: '500',
    color: C.ink1,
  },
});
