import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { colors, typography } from '../theme';
import { supabase } from '../lib/supabase';
import Card from '../components/Card';
import Input from '../components/Input';
import Button from '../components/Button';

const STORAGE_KEY = 'washtrack_customer_profile';

export default function PublicDropoffScreen({ shopCode }) {
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [identification, setIdentification] = useState('');
  const [notes, setNotes] = useState('');

  const [uppers, setUppers] = useState(0);
  const [lowers, setLowers] = useState(0);
  const [bedsheets, setBedsheets] = useState(0);
  const [jackets, setJackets] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState(null);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}');
        if (saved.name) setName(saved.name);
        if (saved.phone) setPhone(saved.phone);
        if (saved.identification) setIdentification(saved.identification);
      } catch {
        // Ignore storage read error
      }
    }
  }, []);

  useEffect(() => {
    const loadShop = async () => {
      if (!supabase) {
        setError('Supabase is not configured.');
        setLoading(false);
        return;
      }
      try {
        const { data, error: rpcErr } = await supabase.rpc('get_public_shop_by_code', {
          p_shop_code: shopCode,
        });
        if (rpcErr) throw rpcErr;
        const found = Array.isArray(data) ? data[0] : data;
        if (!found) {
          setError('This laundry shop QR code is currently disabled or invalid.');
        } else {
          setShop(found);
        }
      } catch (err) {
        setError(err?.message || 'Unable to load shop details.');
      } finally {
        setLoading(false);
      }
    };
    loadShop();
  }, [shopCode]);

  const prices = shop?.prices || { uppers: 10, lowers: 10, bedsheets: 20, jackets: 20 };
  const totalClothes = uppers + lowers + bedsheets + jackets;
  const totalAmount =
    uppers * (prices.uppers || 10) +
    lowers * (prices.lowers || 10) +
    bedsheets * (prices.bedsheets || 20) +
    jackets * (prices.jackets || 20);

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (totalClothes === 0) {
      setError('Please add at least one garment.');
      return;
    }
    setError('');
    setSubmitting(true);

    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ name: name.trim(), phone: phone.trim(), identification: identification.trim() })
        );
      }

      const returnDate = new Date(Date.now() + 86400000 * 2).toISOString();
      const { data, error: submitErr } = await supabase.rpc('submit_qr_dropoff', {
        p_shop_code: shopCode,
        p_customer_name: name.trim(),
        p_customer_phone: phone.trim() || null,
        p_identification: identification.trim() || null,
        p_uppers: uppers,
        p_lowers: lowers,
        p_bedsheets: bedsheets,
        p_jackets: jackets,
        p_return_date: returnDate,
        p_notes: notes.trim() || null,
      });

      if (submitErr) throw submitErr;
      const result = Array.isArray(data) ? data[0] : data;
      setReceipt(result);
    } catch (err) {
      setError(err?.message || 'Could not submit drop-off.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderCounter = (label, price, value, setter) => (
    <View style={styles.counterRow}>
      <Text style={typography.body}>{label} • ₹{price}</Text>
      <View style={styles.counterControls}>
        <TouchableOpacity style={styles.counterBtn} onPress={() => value > 0 && setter(value - 1)}>
          <Text style={styles.counterBtnText}>-</Text>
        </TouchableOpacity>
        <Text style={styles.counterVal}>{value}</Text>
        <TouchableOpacity style={styles.counterBtn} onPress={() => value < 25 && setter(value + 1)}>
          <Text style={styles.counterBtnText}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (receipt) {
    return (
      <View style={styles.center}>
        <Card style={{ width: '100%', maxWidth: 420, alignItems: 'center' }}>
          <Text style={[typography.caption, { color: colors.success, fontWeight: '700' }]}>
            SUBMITTED TO {shop?.shop_name?.toUpperCase()}
          </Text>
          <Text style={[typography.h1, { color: colors.primary, marginVertical: 10 }]}>
            Token {receipt.token_number}
          </Text>
          <Text style={typography.body}>
            {receipt.total_clothes} Clothes • Estimated ₹{receipt.total_amount}
          </Text>
          <Text style={[typography.caption, { textAlign: 'center', marginTop: 10 }]}>
            Leave your laundry bag with token {receipt.token_number}. The shop owner will review and confirm shortly.
          </Text>
        </Card>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.brand}>WashTrack Self Drop-Off</Text>
        <Text style={styles.shopTitle}>{shop?.shop_name || 'Laundry Shop'}</Text>
      </View>

      {Boolean(error) && (
        <Card style={{ backgroundColor: colors.dangerLight, borderColor: '#FECACA' }}>
          <Text style={{ color: colors.danger, fontWeight: '600' }}>{error}</Text>
        </Card>
      )}

      {shop && (
        <>
          <Card>
            <Input label="Your Name *" value={name} onChangeText={setName} placeholder="Full name" />
            <Input label="Phone Number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+91..." />
            <Input label="Room / Flat (Optional)" value={identification} onChangeText={setIdentification} placeholder="e.g. Room 102" />
          </Card>

          <Card>
            <Text style={[typography.h3, { marginBottom: 12 }]}>Select Clothes</Text>
            {renderCounter('Uppers', prices.uppers, uppers, setUppers)}
            {renderCounter('Lowers', prices.lowers, lowers, setLowers)}
            {renderCounter('Bedsheets', prices.bedsheets, bedsheets, setBedsheets)}
            {renderCounter('Jackets', prices.jackets, jackets, setJackets)}
          </Card>

          <Card style={{ backgroundColor: colors.primaryLight, borderColor: colors.primary }}>
            <View style={styles.summaryRow}>
              <Text style={typography.subtitle}>Total Clothes:</Text>
              <Text style={typography.h3}>{totalClothes}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={typography.subtitle}>Estimated Total:</Text>
              <Text style={[typography.h2, { color: colors.primary }]}>₹{totalAmount}</Text>
            </View>
          </Card>

          <Card>
            <Input
              label="Notes (Optional)"
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g. Stain on white shirt"
              containerStyle={{ marginBottom: 0 }}
            />
          </Card>

          <Button title="Submit Drop-Off" type="primary" loading={submitting} onPress={handleSubmit} />
        </>
      )}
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
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: 40,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: colors.background,
  },
  header: {
    backgroundColor: colors.primary,
    borderRadius: 18,
    padding: 20,
    marginBottom: 16,
  },
  brand: {
    color: colors.primaryLight,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  shopTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: 'bold',
    marginTop: 4,
  },
  counterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  counterControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  counterBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  counterBtnText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.primaryDark,
  },
  counterVal: {
    width: 26,
    textAlign: 'center',
    fontWeight: '700',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
});
