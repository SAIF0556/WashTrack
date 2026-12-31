import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import * as WebBrowser from 'expo-web-browser';
import { makeRedirectUri } from 'expo-auth-session';
import * as Notifications from 'expo-notifications';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  getMeta,
  getPendingOutboxCount,
  getShopSettings,
  saveShopSettings,
  setMeta,
  wipeLocalData,
} from '../database/queries';
import {
  ensureCloudShopForUser,
  fetchPendingDropoffs,
  syncAll,
  waitForSyncIdle,
} from '../services/sync';

WebBrowser.maybeCompleteAuthSession();

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

const AuthContext = createContext(null);

const parseAuthParamsFromUrl = (url) => {
  const params = {};
  if (!url) return params;
  const [withoutHash, hashPart] = url.split('#');
  const queryPart = withoutHash.split('?')[1];
  for (const part of [queryPart, hashPart]) {
    if (!part) continue;
    for (const pair of part.split('&')) {
      const [rawK, rawV] = pair.split('=');
      if (rawK) {
        params[decodeURIComponent(rawK)] = decodeURIComponent(rawV || '');
      }
    }
  }
  return params;
};

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [shop, setShop] = useState(null);
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [pendingDropoffCount, setPendingDropoffCount] = useState(0);
  const [syncError, setSyncError] = useState(null);
  // Shown on the Login screen, e.g. when another account's unsent changes are
  // still on this phone.
  const [authError, setAuthError] = useState(null);

  const refreshLocalMeta = useCallback(async () => {
    const [count, currentShop] = await Promise.all([
      getPendingOutboxCount(),
      getShopSettings(),
    ]);
    setPendingOutboxCount(count);
    setShop(currentShop);
    if (currentShop?.id && currentShop.id !== 'local-shop') {
      const synced = await getMeta(`last_synced_${currentShop.id}`);
      setLastSyncedAt(synced);
    }
  }, []);

  const refreshDropoffBadge = useCallback(async (targetShop) => {
    if (!supabase || !targetShop?.id || targetShop.id === 'local-shop' || !targetShop.qr_enabled) {
      setPendingDropoffCount(0);
      return;
    }
    try {
      const pending = await fetchPendingDropoffs(targetShop.id);
      setPendingDropoffCount(pending.length);
    } catch {
      // Offline or transient network error; leave badge unchanged
    }
  }, []);

  // Another account's unsent changes are on this phone: sign the new account
  // back out (keeping the data) and explain on the Login screen.
  const handleAccountMismatch = useCallback(async (err) => {
    if (supabase) await supabase.auth.signOut({ scope: 'local' });
    setSession(null);
    setAuthError(err.message);
    await refreshLocalMeta();
  }, [refreshLocalMeta]);

  const syncNow = useCallback(async (overrideShop = null) => {
    const activeShop = overrideShop || shop || (await getShopSettings());
    if (!supabase || !session?.user || !isOnline) {
      await refreshLocalMeta();
      return null;
    }
    setIsSyncing(true);
    setSyncError(null);
    try {
      let resolvedShop = activeShop;
      if (
        !resolvedShop?.id ||
        resolvedShop.id === 'local-shop' ||
        resolvedShop.owner_id !== session.user.id
      ) {
        resolvedShop = await ensureCloudShopForUser(session.user);
        setShop(resolvedShop);
      }
      const res = await syncAll(resolvedShop.id);
      setLastSyncedAt(res.syncedAt);
      await refreshLocalMeta();
      await refreshDropoffBadge(resolvedShop);
      return res;
    } catch (err) {
      if (err?.code === 'ACCOUNT_MISMATCH') {
        await handleAccountMismatch(err);
        return null;
      }
      setSyncError(err?.message || 'Sync paused until connection stabilizes');
      await refreshLocalMeta();
      return null;
    } finally {
      setIsSyncing(false);
    }
  }, [shop, session, isOnline, refreshLocalMeta, refreshDropoffBadge, handleAccountMismatch]);

  // Bootstrap local shop, offline preference, and Supabase auth session
  useEffect(() => {
    let mounted = true;

    const bootstrap = async () => {
      try {
        const [localShop, savedOfflineMode, outboxCount] = await Promise.all([
          getShopSettings(),
          getMeta('offline_mode_enabled'),
          getPendingOutboxCount(),
        ]);
        if (!mounted) return;
        setShop(localShop);
        setPendingOutboxCount(outboxCount);
        if (savedOfflineMode === 'true') {
          setOfflineMode(true);
        }

        if (supabase) {
          const { data } = await supabase.auth.getSession();
          if (mounted && data?.session) {
            setSession(data.session);
            setOfflineMode(false);
          }
        }
      } catch (err) {
        console.warn('Auth bootstrap warning:', err);
      } finally {
        if (mounted) setAuthReady(true);
      }
    };

    bootstrap();

    let authSub = null;
    if (supabase) {
      const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        setSession(nextSession);
        if (nextSession) {
          setOfflineMode(false);
          setMeta('offline_mode_enabled', 'false').catch(() => {});
        }
      });
      authSub = data?.subscription;
    }

    return () => {
      mounted = false;
      authSub?.unsubscribe();
    };
  }, []);

  // Track internet connectivity & auto-sync when connection returns
  useEffect(() => {
    const unsubscribeNet = NetInfo.addEventListener((state) => {
      const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline(connected);
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && session?.user && isOnline) {
        syncNow();
      }
    });

    return () => {
      unsubscribeNet();
      appStateSub.remove();
    };
  }, [session, isOnline, syncNow]);

  // Ensure cloud shop & run initial sync once signed in and online
  useEffect(() => {
    if (!session?.user || !isOnline || !supabase) return;
    let cancelled = false;

    const initCloud = async () => {
      try {
        const syncedShop = await ensureCloudShopForUser(session.user);
        if (cancelled) return;
        setAuthError(null);
        setShop(syncedShop);
        await syncNow(syncedShop);
      } catch (err) {
        if (cancelled) return;
        if (err?.code === 'ACCOUNT_MISMATCH') {
          await handleAccountMismatch(err);
        } else {
          setSyncError(err?.message || 'Cloud link pending');
        }
      }
    };

    initCloud();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id, isOnline]);

  // Subscribe to realtime QR drop-off inserts when QR self-intake is enabled
  useEffect(() => {
    if (!supabase || !session?.user || !shop?.id || shop.id === 'local-shop' || !shop.qr_enabled) {
      return;
    }

    const channel = supabase
      .channel(`dropoffs-${shop.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'dropoff_requests',
          filter: `shop_id=eq.${shop.id}`,
        },
        async (payload) => {
          const req = payload.new;
          setPendingDropoffCount((c) => c + 1);
          try {
            await Notifications.scheduleNotificationAsync({
              content: {
                title: `New QR Drop-off (${req.token_number})`,
                body: `${req.customer_name} • ${req.total_clothes} clothes (₹${req.total_amount})`,
              },
              trigger: null,
            });
          } catch {
            // Notifications permission may not be granted yet
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'dropoff_requests',
          filter: `shop_id=eq.${shop.id}`,
        },
        () => {
          refreshDropoffBadge(shop);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.user?.id, shop?.id, shop?.qr_enabled, refreshDropoffBadge]);

  const signInWithGoogle = async () => {
    if (!supabase || !isSupabaseConfigured) {
      throw new Error('Supabase keys are not configured. Copy .env.example to .env first.');
    }

    if (Platform.OS === 'web') {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      if (error) throw error;
      return;
    }

    const redirectTo = makeRedirectUri({
      scheme: 'washtrack',
      path: 'auth/callback',
    });

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: true,
        queryParams: { prompt: 'select_account' },
      },
    });

    if (error) throw error;
    if (!data?.url) throw new Error('Could not initialize Google login URL');

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success' || !result.url) {
      return null;
    }

    const params = parseAuthParamsFromUrl(result.url);
    if (params.error_description || params.error) {
      throw new Error(params.error_description || params.error);
    }

    if (params.code) {
      const { data: sessionData, error: exchangeErr } = await supabase.auth.exchangeCodeForSession(params.code);
      if (exchangeErr) throw exchangeErr;
      return sessionData.session;
    }

    if (params.access_token && params.refresh_token) {
      const { data: sessionData, error: setErr } = await supabase.auth.setSession({
        access_token: params.access_token,
        refresh_token: params.refresh_token,
      });
      if (setErr) throw setErr;
      return sessionData.session;
    }

    return null;
  };

  const continueOfflineMode = async () => {
    await setMeta('offline_mode_enabled', 'true');
    setOfflineMode(true);
  };

  /**
   * Signs out and erases this phone's copy of the shop's data, so the next
   * person to sign in never sees it. Callers confirm first when changes are
   * still unsent (see ShopSettingsScreen). `scope: 'local'` clears the stored
   * session before any network call, so this also works offline.
   */
  const signOut = async () => {
    if (supabase && session) {
      await supabase.auth.signOut({ scope: 'local' });
    }
    setSession(null);
    setOfflineMode(false);
    await waitForSyncIdle();
    await wipeLocalData();
    setLastSyncedAt(null);
    setSyncError(null);
    setPendingDropoffCount(0);
    await refreshLocalMeta();
  };

  /** Erases this phone's data after an ACCOUNT_MISMATCH, so a new account can sign in. */
  const eraseLocalData = async () => {
    await waitForSyncIdle();
    await wipeLocalData();
    setAuthError(null);
    setLastSyncedAt(null);
    setSyncError(null);
    await refreshLocalMeta();
  };

  const updateShopSettings = async (updates) => {
    const updated = await saveShopSettings(updates, { enqueue: true });
    setShop(updated);
    await refreshLocalMeta();
    if (isOnline && session?.user) {
      syncNow(updated);
    }
    return updated;
  };

  const registerPushNotifications = async () => {
    try {
      const { status: existing } = await Notifications.getPermissionsAsync();
      let finalStatus = existing;
      if (existing !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      if (finalStatus !== 'granted') return null;

      const tokenRes = await Notifications.getExpoPushTokenAsync();
      if (tokenRes?.data) {
        await updateShopSettings({ expo_push_token: tokenRes.data });
        return tokenRes.data;
      }
      return null;
    } catch {
      return null;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user || null,
        authReady,
        offlineMode,
        isAuthenticated: Boolean(session?.user) || offlineMode,
        isCloudConnected: Boolean(session?.user),
        shop,
        isOnline,
        isSyncing,
        lastSyncedAt,
        pendingOutboxCount,
        pendingDropoffCount,
        syncError,
        authError,
        signInWithGoogle,
        continueOfflineMode,
        signOut,
        eraseLocalData,
        syncNow,
        refreshLocalMeta,
        refreshDropoffBadge,
        updateShopSettings,
        registerPushNotifications,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
