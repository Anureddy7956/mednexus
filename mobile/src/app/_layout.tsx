import { StatusBar } from 'expo-status-bar';
import { Stack } from 'expo-router/stack';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { UpdateBanner } from '@/components/UpdateBanner';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { AppProvider, useApp } from '@/state/AppContext';
import { getUiMode } from '@/state/uiMode';
import { colors } from '@/theme';

function RootStack() {
  const { ready, signedIn } = useApp();
  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="sos" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="locker" options={{ presentation: 'modal' }} />
        <Stack.Screen name="profile" />
        <Stack.Screen name="medicines" />
        <Stack.Screen name="notifications" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" />
      </Stack.Protected>
    </Stack>
  );
}

function UpdateLayer() {
  const update = useAppUpdate();
  return <UpdateBanner state={update} mode={getUiMode()} />;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="dark" />
        <RootStack />
        <UpdateLayer />
      </AppProvider>
    </SafeAreaProvider>
  );
}
