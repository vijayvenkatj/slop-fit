import React from 'react';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { Dock } from '@/components/Dock';
import { C } from '@/theme';

function renderDock(props: BottomTabBarProps) {
  return <Dock {...props} />;
}

export default function TabsLayout() {
  return (
    <Tabs
      backBehavior="firstRoute"
      tabBar={renderDock}
      screenOptions={{
        headerShown: false,
        animation: 'none',
        sceneStyle: { backgroundColor: C.bgCanvas },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="foods" options={{ title: 'Foods' }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress' }} />
      <Tabs.Screen name="me" options={{ title: 'Me' }} />
    </Tabs>
  );
}
