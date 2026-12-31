import { Stack, ThemeProvider, DarkTheme, DefaultTheme } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NotesColors } from '@/constants/notes-theme';
import { Appearance } from '@/hooks/appearance';
import { collectOrphans } from '@/lib/attachments';
import { cleanupDeleted, prepareWebDatabase } from '@/lib/database';
import { initializeApp } from '@/lib/startup';

type StartupState =
  { status: 'loading' } | { status: 'ready'; theme: string } | { status: 'error'; message: string };

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'An unexpected startup error occurred.';
}

async function loadStartup(): Promise<StartupState> {
  try {
    if (Platform.OS === 'web') await prepareWebDatabase();
    const settings = initializeApp();
    return { status: 'ready', theme: settings.theme };
  } catch (error) {
    const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    return { status: 'error', message: errorMessage(reason) };
  }
}

export default function RootLayout() {
  const systemScheme = useColorScheme();
  const [startup, setStartup] = useState<StartupState>({ status: 'loading' });
  const retry = () => setStartup({ status: 'loading' });
  useEffect(() => {
    if (startup.status !== 'loading') return;
    let cancelled = false;
    void loadStartup().then((result) => {
      if (!cancelled) setStartup(result);
    });
    return () => {
      cancelled = true;
    };
  }, [startup.status]);

  const ready = startup.status === 'ready';
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => {
      try {
        cleanupDeleted(initializeApp().retentionDays);
        if (Platform.OS !== 'web') collectOrphans();
      } catch (error) {
        console.warn('Retention cleanup failed', error);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [ready]);
  const dark =
    startup.status === 'ready'
      ? startup.theme === 'dark' || (startup.theme === 'system' && systemScheme === 'dark')
      : systemScheme === 'dark';
  const colors = NotesColors[dark ? 'dark' : 'light'];

  if (startup.status === 'loading') {
    return (
      <SafeAreaProvider>
        <View style={[styles.center, { backgroundColor: colors.background }]}>
          <ActivityIndicator color={colors.accent} />
          <Text style={{ color: colors.secondary, marginTop: 12 }}>Opening your notes…</Text>
        </View>
      </SafeAreaProvider>
    );
  }

  if (startup.status === 'error') {
    return (
      <SafeAreaProvider>
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
        <View style={[styles.errorContainer, { backgroundColor: colors.background }]}>
          <Text style={[styles.errorTitle, { color: colors.text }]}>Notes couldn’t be opened</Text>
          <Text accessibilityRole="alert" style={[styles.errorMessage, { color: colors.secondary }]}>
            {startup.message}
          </Text>
          <Text style={[styles.recovery, { color: colors.secondary }]}>
            Your saved data has not been reset.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={retry}
            style={[styles.retry, { backgroundColor: colors.accent }]}
          >
            <Text style={{ color: colors.accentText, fontWeight: '700' }}>Retry</Text>
          </Pressable>
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <Appearance.Provider
        value={{
          colors,
          theme: startup.theme,
          setTheme: (theme) => setStartup({ status: 'ready', theme }),
        }}
      >
        <ThemeProvider
          value={{
            ...(dark ? DarkTheme : DefaultTheme),
            colors: {
              ...(dark ? DarkTheme : DefaultTheme).colors,
              background: colors.background,
              card: colors.surface,
            },
          }}
        >
          <Stack
            screenOptions={{
              headerShown: false,
              animation: 'slide_from_right',
              contentStyle: { backgroundColor: colors.background },
            }}
          />
        </ThemeProvider>
      </Appearance.Provider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  errorContainer: { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  errorTitle: { fontSize: 24, fontWeight: '700', textAlign: 'center' },
  errorMessage: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 16 },
  recovery: { fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 12 },
  retry: {
    alignSelf: 'center',
    minWidth: 120,
    minHeight: 48,
    borderRadius: 12,
    marginTop: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
