import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Switch,
  Alert,
  Share,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { colors, typography } from '../theme';
import { useAuth } from '../context/AuthContext';
import { WEB_BASE_URL } from '../lib/supabase';
import { confirmAsync } from '../lib/confirm';
import { getPendingOutboxCount } from '../database/queries';
import Card from '../components/Card';
import Input from '../components/Input';
import Button from '../components/Button';

export default function ShopSettingsScreen({ navigation }) {
  const {
    user,
    shop,
    isOnline,
    isSyncing,
    isCloudConnected,
    lastSyncedAt,
    pendingOutboxCount,
    pendingDropoffCount,
    syncError,
    signInWithGoogle,
    signOut,
    syncNow,
    updateShopSettings,
    registerPushNotifications,
  } = useAuth();

  const [shopName, setShopName] = useState(shop?.shop_name || 'My Laundry Shop');
  const [phone, setPhone] = useState(shop?.phone_number || '');
  const [uppersPrice, setUppersPrice] = useState(String(shop?.uppers_price ?? 10));
  const [lowersPrice, setLowersPrice] = useState(String(shop?.lowers_price ?? 10));
  const [bedsheetsPrice, setBedsheetsPrice] = useState(String(shop?.bedsheets_price ?? 20));
  const [jacketsPrice, setJacketsPrice] = useState(String(shop?.jackets_price ?? 20));
  const [qrEnabled, setQrEnabled] = useState(Boolean(shop?.qr_enabled));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!shop) return;
    setShopName(shop.shop_name || 'My Laundry Shop');
    setPhone(shop.phone_number || '');
    setUppersPrice(String(shop.uppers_price ?? 10));
    setLowersPrice(String(shop.lowers_price ?? 10));
    setBedsheetsPrice(String(shop.bedsheets_price ?? 20));
    setJacketsPrice(String(shop.jackets_price ?? 20));
    setQrEnabled(Boolean(shop.qr_enabled));
  }, [shop]);

  const qrUrl = shop?.shop_code ? `${WEB_BASE_URL}/drop/${shop.shop_code}` : null;

  const handleSaveShop = async () => {
    if (!shopName.trim()) {
      Alert.alert('Required', 'Shop name cannot be empty.');
      return;
    }
    setSaving(true);
    try {
      await updateShopSettings({
        shop_name: shopName.trim(),
        phone_number: phone.trim(),
        qr_enabled: qrEnabled ? 1 : 0,
        uppers_price: Math.max(1, parseInt(uppersPrice, 10) || 10),
        lowers_price: Math.max(1, parseInt(lowersPrice, 10) || 10),
        bedsheets_price: Math.max(1, parseInt(bedsheetsPrice, 10) || 20),
        jackets_price: Math.max(1, parseInt(jacketsPrice, 10) || 20),
      });
      Alert.alert('Saved', 'Shop settings and rates updated.');
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not save shop settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleQr = async (val) => {
    if (val && !isCloudConnected) {
      Alert.alert(
        'Google Sign-In Required',
        'Sign in with Google SSO above to generate your unique shop-front QR code and receive customer requests.'
      );
      return;
    }
    setQrEnabled(val);
    await updateShopSettings({ qr_enabled: val ? 1 : 0 });
    if (val) {
      await registerPushNotifications();
    }
  };

  const handleShareQrLink = async () => {
    if (!qrUrl) return;
    try {
      await Share.share({
        message: `Drop off your laundry at ${shopName} without waiting: ${qrUrl}`,
        url: qrUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleSignOut = async () => {
    // Signing out erases this phone's copy, so upload what we can first.
    if (isOnline) await syncNow();
    const unsent = await getPendingOutboxCount();
    if (unsent > 0) {
      const confirmed = await confirmAsync({
        title: 'Sign Out?',
        message: `${unsent} change${unsent === 1 ? " hasn't" : "s haven't"} been uploaded yet and will be removed from this phone if you sign out now.`,
        confirmLabel: 'Sign Out Anyway',
        destructive: true,
      });
      if (!confirmed) return;
    }
    try {
      await signOut();
    } catch (error) {
      console.error(error);
      Alert.alert('Sign Out', 'Could not sign out. Please try again.');
    }
  };

  const handleGoogleConnect = async () => {
    try {
      await signInWithGoogle();
    } catch (error) {
      Alert.alert('Google Sign-In', error?.message || 'Could not sign in with Google.');
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Cloud Sync & SSO Account */}
      <Card>
        <Text style={typography.h3}>Account & Cloud Sync</Text>
        {isCloudConnected ? (
          <View style={{ marginTop: 10, gap: 6 }}>
            <Text style={typography.body}>
              Signed in: <Text style={{ fontWeight: '700' }}>{user?.email || 'Google Account'}</Text>
            </Text>
            <Text style={typography.caption}>
              Status: {isOnline ? 'Online' : 'Offline'} • Pending local changes: {pendingOutboxCount}
            </Text>
            {Boolean(lastSyncedAt) && (
              <Text style={typography.caption}>
                Last synced: {new Date(lastSyncedAt).toLocaleString()}
              </Text>
            )}
            {Boolean(syncError) && (
              <Text style={[typography.caption, { color: colors.danger }]}>{syncError}</Text>
            )}
            <View style={styles.btnRow}>
              <Button
                title={isSyncing ? 'Syncing...' : 'Sync Now'}
                type="primary"
                loading={isSyncing}
                disabled={!isOnline}
                style={{ flex: 0.48 }}
                onPress={() => syncNow()}
              />
              <Button
                title="Sign Out"
                type="danger"
                style={{ flex: 0.48 }}
                onPress={handleSignOut}
              />
            </View>
          </View>
        ) : (
          <View style={{ marginTop: 10, gap: 10 }}>
            <Text style={typography.body}>
              Currently using offline local storage only. Sign in with Google to back up your data and enable shop-front QR intake.
            </Text>
            <Button title="Connect Google SSO" type="primary" onPress={handleGoogleConnect} />
          </View>
        )}
      </Card>

      {/* Shop Profile & Custom Rates */}
      <Card>
        <Text style={typography.h3}>Shop Profile & Rate Card (₹)</Text>
        <View style={{ marginTop: 14 }}>
          <Input label="Shop Name" value={shopName} onChangeText={setShopName} />
          <Input
            label="Shop Phone (Optional)"
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
            placeholder="+91..."
          />
          <View style={styles.rateGrid}>
            <View style={styles.rateCol}>
              <Input label="Uppers (₹)" keyboardType="numeric" value={uppersPrice} onChangeText={setUppersPrice} />
            </View>
            <View style={styles.rateCol}>
              <Input label="Lowers (₹)" keyboardType="numeric" value={lowersPrice} onChangeText={setLowersPrice} />
            </View>
            <View style={styles.rateCol}>
              <Input label="Bedsheets (₹)" keyboardType="numeric" value={bedsheetsPrice} onChangeText={setBedsheetsPrice} />
            </View>
            <View style={styles.rateCol}>
              <Input label="Jackets (₹)" keyboardType="numeric" value={jacketsPrice} onChangeText={setJacketsPrice} />
            </View>
          </View>
          <Button title="Save Shop & Rates" type="primary" loading={saving} onPress={handleSaveShop} />
        </View>
      </Card>

      {/* Optional Shop-Front QR Self-Intake */}
      <Card>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={typography.h3}>Shop-Front QR Intake (Optional)</Text>
            <Text style={[typography.caption, { marginTop: 2 }]}>
              Let walk-in customers scan a QR poster to submit clothes while you're busy. You approve orders later.
            </Text>
          </View>
          <Switch
            value={qrEnabled}
            onValueChange={handleToggleQr}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>

        {qrEnabled && Boolean(qrUrl) && (
          <View style={styles.qrSection}>
            <View style={styles.qrFrame}>
              <QRCode value={qrUrl} size={170} color={colors.text} backgroundColor="#FFFFFF" />
            </View>
            <Text style={styles.qrShopTitle}>{shopName}</Text>
            <Text style={styles.qrUrlText}>{qrUrl}</Text>

            <View style={styles.btnRow}>
              <Button
                title="Share QR Link"
                type="secondary"
                style={{ flex: 0.48 }}
                onPress={handleShareQrLink}
              />
              <Button
                title={`Approvals (${pendingDropoffCount})`}
                type="primary"
                style={{ flex: 0.48 }}
                onPress={() => navigation.navigate('DropoffApprovals')}
              />
            </View>
          </View>
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  rateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  rateCol: {
    width: '48%',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  qrSection: {
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    alignItems: 'center',
  },
  qrFrame: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  qrShopTitle: {
    ...typography.h3,
    marginTop: 12,
  },
  qrUrlText: {
    ...typography.caption,
    color: colors.primary,
    marginTop: 4,
    marginBottom: 8,
  },
});
