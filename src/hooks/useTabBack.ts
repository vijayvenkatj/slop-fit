import { useCallback } from 'react';
import { BackHandler } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

/** On a tab root, Android back returns to Today instead of closing the app. */
export function useTabBack(): void {
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (router.canGoBack()) return false;
        router.replace('/' as never);
        return true;
      });
      return () => sub.remove();
    }, []),
  );
}
