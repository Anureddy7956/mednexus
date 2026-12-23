import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { useReminders } from '@/hooks/useReminders';
import { useApp } from '@/state/AppContext';
import { colors } from '@/theme';

type Icon = ComponentProps<typeof Ionicons>['name'];
const icon = (name: Icon) =>
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} size={size} color={color as string} />;
  };

export default function TabsLayout() {
  const { t, profile, mode } = useApp();
  useReminders();
  const simple = mode === 'SIMPLE';
  const isDoctor = profile?.role === 'DOCTOR' && profile.doctorVerified;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        tabBarHideOnKeyboard: true,
        // Simple mode is one screen: no tabs at all.
        tabBarStyle: simple ? { display: 'none' } : { borderTopColor: colors.border, backgroundColor: colors.white },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabHome'), tabBarIcon: icon('mic'), href: simple ? undefined : null }} />
      <Tabs.Screen name="smart" options={{ title: t('tabSmart'), tabBarIcon: icon('chatbubbles') }} />
      <Tabs.Screen name="camera" options={{ title: t('tabCamera'), tabBarIcon: icon('camera') }} />
      <Tabs.Screen name="family" options={{ title: t('tabFamily'), tabBarIcon: icon('people') }} />
      <Tabs.Screen name="doctor" options={{ title: t('tabDoctor'), tabBarIcon: icon('medkit'), href: isDoctor ? undefined : null }} />
    </Tabs>
  );
}
