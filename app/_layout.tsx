import React, { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import {
  InterTight_300Light,
  InterTight_400Regular,
  InterTight_500Medium,
  InterTight_600SemiBold,
  InterTight_700Bold,
} from '@expo-google-fonts/inter-tight';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { View } from 'react-native';
import { initDb } from '@/db/database';
import { SettingsProvider } from '@/state/Settings';
import { ToastProvider } from '@/state/Toast';
import { RecipeDraftProvider } from '@/state/RecipeDraft';
import { AutoBackupWatcher } from '@/state/AutoBackupWatcher';
import { HealthConnectWatcher } from '@/state/HealthConnectWatcher';
import { C } from '@/theme';

SplashScreen.setOptions({ duration: 320, fade: true });
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    InterTight_300Light,
    InterTight_400Regular,
    InterTight_500Medium,
    InterTight_600SemiBold,
    InterTight_700Bold,
  });
  const [dbReady, setDbReady] = useState(false);

  useEffect(() => {
    initDb()
      .then(() => setDbReady(true))
      .catch(() => setDbReady(true));
  }, []);

  const ready = (fontsLoaded || !!fontError) && dbReady;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) {
    return <View style={{ flex: 1, backgroundColor: C.bgCanvas }} />;
  }

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: C.bgCanvas }}>
        <StatusBar style="dark" />
        <SettingsProvider>
          <ToastProvider>
            <AutoBackupWatcher />
            <HealthConnectWatcher />
            <RecipeDraftProvider>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: C.bgCanvas },
                  animation: 'default',
                }}
              >
                <Stack.Screen name="(tabs)" />
                <Stack.Screen
                  name="log"
                  options={{
                    presentation: 'transparentModal',
                    animation: 'slide_from_bottom',
                    contentStyle: { backgroundColor: 'transparent' },
                  }}
                />
              </Stack>
            </RecipeDraftProvider>
          </ToastProvider>
        </SettingsProvider>
      </View>
    </SafeAreaProvider>
  );
}
