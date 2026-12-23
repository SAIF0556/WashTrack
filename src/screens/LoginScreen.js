import React, { useState } from 'react';
import { View, Text, StyleSheet, Alert, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, shadows } from '../theme';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured } from '../lib/supabase';
import { confirmAsync } from '../lib/confirm';

export default function LoginScreen() {
  const { signInWithGoogle, continueOfflineMode, authError, eraseLocalData } = useAuth();
  const [loading, setLoading] = useState(false);

  const handleEraseLocalData = async () => {
    const confirmed = await confirmAsync({
      title: "Erase this phone's data?",
      message: "The other account's unsent changes will be lost. This can't be undone.",
      confirmLabel: 'Erase',
      destructive: true,
    });
    if (confirmed) await eraseLocalData();
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (error) {
      Alert.alert(
        'Google Sign-In',
        error?.message || 'Could not complete Google sign-in. You can still use WashTrack offline.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.heroCard}>
        <View style={styles.logoBadge}>
          <Ionicons name="water" size={44} color="#FFFFFF" />
        </View>
        <Text style={styles.brandTitle}>WashTrack</Text>
        <Text style={styles.tagline}>Track every wash. Deliver on time.</Text>
        <Text style={styles.subtitle}>
          Manage laundry intake, calendar pickups, customer hisab, expenses, and optional shop-front QR orders—online or offline.
        </Text>
      </View>

      <View style={styles.actions}>
        {Boolean(authError) && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{authError}</Text>
            <TouchableOpacity onPress={handleEraseLocalData} disabled={loading}>
              <Text style={styles.eraseText}>Erase this phone's data</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity
          style={[styles.googleBtn, shadows.sm, (!isSupabaseConfigured || loading) && styles.btnDisabled]}
          onPress={handleGoogleSignIn}
          disabled={loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color={colors.text} />
          ) : (
            <>
              <Ionicons name="logo-google" size={20} color="#EA4335" style={{ marginRight: 10 }} />
              <Text style={styles.googleBtnText}>Continue with Google</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.offlineBtn}
          onPress={continueOfflineMode}
          disabled={loading}
          activeOpacity={0.8}
        >
          <Ionicons name="cloud-offline-outline" size={18} color={colors.primaryDark} style={{ marginRight: 8 }} />
          <Text style={styles.offlineBtnText}>Use Offline Without Account</Text>
        </TouchableOpacity>

        <Text style={styles.noteText}>
          {isSupabaseConfigured
            ? 'Your orders save locally first and sync automatically to the cloud when connected.'
            : 'Supabase environment keys not found — offline mode saves everything locally on this device.'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: 24,
    justifyContent: 'space-between',
  },
  heroCard: {
    marginTop: 48,
    backgroundColor: colors.primary,
    borderRadius: 24,
    padding: 28,
    alignItems: 'center',
  },
  logoBadge: {
    width: 84,
    height: 84,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.18)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  brandTitle: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  tagline: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.primaryLight,
    marginTop: 6,
  },
  subtitle: {
    ...typography.body,
    color: 'rgba(255,255,255,0.88)',
    textAlign: 'center',
    marginTop: 14,
    lineHeight: 20,
  },
  actions: {
    marginBottom: 24,
    gap: 12,
  },
  googleBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 15,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDisabled: {
    opacity: 0.7,
  },
  googleBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  offlineBtn: {
    backgroundColor: colors.primaryLight,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  errorBox: {
    backgroundColor: colors.dangerLight,
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  errorText: {
    ...typography.body,
    color: colors.danger,
  },
  eraseText: {
    ...typography.body,
    color: colors.danger,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  noteText: {
    ...typography.caption,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 4,
  },
});
