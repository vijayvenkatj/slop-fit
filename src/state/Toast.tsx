import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '@/components/ui';
import { C } from '@/theme';
import * as haptics from '@/lib/haptics';

export interface ToastOptions {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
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
}: {
  toast: ToastState;
  onAction: () => void;
}) {
  const insets = useSafeAreaInsets();
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(14)).current;
  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacity, translateY]);
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.host,
        { bottom: insets.bottom + 8 + 64 + 12, opacity, transform: [{ translateY }] },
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
              haptics.tap();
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const showToast = useCallback((options: ToastOptions) => {
    clearTimer();
    const id = Date.now() + Math.random();
    setToast({ id, ...options });
    timer.current = setTimeout(() => {
      setToast((cur) => (cur && cur.id === id ? null : cur));
    }, options.duration ?? 4000);
  }, []);

  useEffect(() => clearTimer, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <ToastHost
          toast={toast}
          onAction={() => {
            clearTimer();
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
