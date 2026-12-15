import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import AppNavigator from './src/navigation/AppNavigator';
import PublicDropoffScreen from './src/screens/PublicDropoffScreen';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { initDB } from './src/database/db';
import { colors } from './src/theme';

const getPublicShopCodeFromWeb = () => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const pathMatch = window.location.pathname.match(/^\/drop\/([a-zA-Z0-9_-]+)/);
  if (pathMatch) return pathMatch[1];
  const params = new URLSearchParams(window.location.search);
  return params.get('shop');
};

function RootContent() {
  const { authReady } = useAuth();

  if (!authReady) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return <AppNavigator />;
}

export default function App() {
  const [dbReady, setDbReady] = useState(false);
  const publicShopCode = getPublicShopCodeFromWeb();

  useEffect(() => {
    if (publicShopCode) {
      setDbReady(true);
      return;
    }
    const setupDB = async () => {
      try {
        await initDB();
      } catch (err) {
        console.error('Database setup failed:', err);
      } finally {
        setDbReady(true);
      }
    };
    setupDB();
  }, [publicShopCode]);

  if (publicShopCode) {
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <PublicDropoffScreen shopCode={publicShopCode} />
      </SafeAreaProvider>
    );
  }

  if (!dbReady) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <AuthProvider>
        <RootContent />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
