import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, TouchableOpacity, Switch } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors, typography } from '../theme';
import Input from '../components/Input';
import Button from '../components/Button';
import Card from '../components/Card';
import { searchCustomers, createCustomer, createLaundryOrder } from '../database/queries';
import { useAuth } from '../context/AuthContext';

export default function NewOrderScreen({ navigation }) {
  const { shop, isOnline, isCloudConnected, syncNow, refreshLocalMeta } = useAuth();

  const prices = useMemo(() => ({
    uppers: Number(shop?.uppers_price) || 10,
    lowers: Number(shop?.lowers_price) || 10,
    bedsheets: Number(shop?.bedsheets_price) || 20,
    jackets: Number(shop?.jackets_price) || 20,
  }), [shop]);

  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);

  const [name, setName] = useState('');
  const [identification, setIdentification] = useState('');
  const [phone, setPhone] = useState('');

  const [uppers, setUppers] = useState(0);
  const [lowers, setLowers] = useState(0);
  const [bedsheets, setBedsheets] = useState(0);
  const [jackets, setJackets] = useState(0);

  const [totalClothes, setTotalClothes] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [paidAtIntake, setPaidAtIntake] = useState(false);
  const [notes, setNotes] = useState('');

  const [returnDate, setReturnDate] = useState(new Date(Date.now() + 86400000 * 2));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const clothes = uppers + lowers + bedsheets + jackets;
    const amount =
      uppers * prices.uppers +
      lowers * prices.lowers +
      bedsheets * prices.bedsheets +
      jackets * prices.jackets;
    setTotalClothes(clothes);
    setTotalAmount(amount);
  }, [uppers, lowers, bedsheets, jackets, prices]);

  const handleSearch = async (text) => {
    setSearchQuery(text);
    if (!selectedCustomer) {
      setName(text);
    }

    if (text.length > 1 && !selectedCustomer) {
      try {
        const results = await searchCustomers(text);
        setSuggestions(results);
      } catch (error) {
        console.error(error);
        setSuggestions([]);
      }
    } else {
      setSuggestions([]);
    }
  };

  const selectCustomer = (customer) => {
    setSelectedCustomer(customer);
    setName(customer.name);
    setIdentification(customer.identification || '');
    setPhone(customer.phone_number || '');
    setSearchQuery(customer.name);
    setSuggestions([]);
  };

  const clearCustomerSelection = () => {
    setSelectedCustomer(null);
    setSearchQuery(name);
  };

  const QuantitySelector = ({ label, value, setter }) => (
    <View style={styles.quantityRow}>
      <Text style={styles.quantityLabel}>{label}</Text>
      <View style={styles.counter}>
        <TouchableOpacity
          style={styles.counterBtn}
          onPress={() => value > 0 && setter(value - 1)}
        >
          <Text style={styles.counterBtnText}>-</Text>
        </TouchableOpacity>
        <Text style={styles.counterValue}>{value}</Text>
        <TouchableOpacity
          style={styles.counterBtn}
          onPress={() => value < 25 && setter(value + 1)}
        >
          <Text style={styles.counterBtnText}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('Error', 'Customer name is required');
      return;
    }
    if (totalClothes === 0) {
      Alert.alert('Error', 'Please add at least one cloth item');
      return;
    }

    setSaving(true);
    try {
      let customerId = selectedCustomer?.id;
      if (!customerId) {
        const newCustomer = await createCustomer(name.trim(), identification.trim(), phone.trim());
        customerId = newCustomer.id;
      }

      await createLaundryOrder({
        customerId,
        uppersCount: uppers,
        lowersCount: lowers,
        bedsheetsCount: bedsheets,
        jacketsCount: jackets,
        totalClothes,
        totalAmount,
        paidAmount: paidAtIntake ? totalAmount : 0,
        returnDate: returnDate.toISOString(),
        notes: notes.trim() || null,
        source: 'manual',
      });

      await refreshLocalMeta();
      if (isCloudConnected && isOnline) {
        syncNow();
      }

      Alert.alert('Success', 'Laundry order saved!', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Failed to save order');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Card style={styles.section}>
        <Text style={typography.h2}>Customer Details</Text>
        <View style={{ marginTop: 16 }}>
          <Input
            label="Customer Name *"
            placeholder="Type name to search or add..."
            value={searchQuery}
            onChangeText={handleSearch}
            onFocus={() => {
              if (selectedCustomer) clearCustomerSelection();
            }}
          />
          {suggestions.length > 0 && (
            <View style={styles.suggestionsContainer}>
              {suggestions.map((s) => (
                <TouchableOpacity key={s.id} style={styles.suggestionItem} onPress={() => selectCustomer(s)}>
                  <Text style={typography.body}>{s.name}</Text>
                  {Boolean(s.phone_number) && <Text style={typography.caption}>{s.phone_number}</Text>}
                </TouchableOpacity>
              ))}
            </View>
          )}

          <Input
            label="Identification (Optional)"
            placeholder="e.g. Room 102"
            value={identification}
            onChangeText={setIdentification}
            editable={!selectedCustomer}
          />
          <Input
            label="Phone Number (Optional)"
            placeholder="+91..."
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
            editable={!selectedCustomer}
          />
        </View>
      </Card>

      <Card style={styles.section}>
        <Text style={typography.h2}>Clothes</Text>
        <View style={{ marginTop: 16 }}>
          <QuantitySelector label={`Uppers (Shirts/T-shirts) • ₹${prices.uppers}`} value={uppers} setter={setUppers} />
          <QuantitySelector label={`Lowers (Jeans/Trousers) • ₹${prices.lowers}`} value={lowers} setter={setLowers} />
          <QuantitySelector label={`Bedsheets • ₹${prices.bedsheets}`} value={bedsheets} setter={setBedsheets} />
          <QuantitySelector label={`Jackets • ₹${prices.jackets}`} value={jackets} setter={setJackets} />
        </View>
      </Card>

      <Card style={[styles.section, styles.summaryCard]}>
        <View style={styles.summaryRow}>
          <Text style={typography.subtitle}>Total Clothes:</Text>
          <Text style={typography.h2}>{totalClothes}</Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={typography.subtitle}>Total Amount:</Text>
          <Text style={[typography.h1, { color: colors.primary }]}>₹{totalAmount}</Text>
        </View>
        <View style={styles.paidRow}>
          <Text style={typography.body}>Mark Paid Now (Hisab)</Text>
          <Switch
            value={paidAtIntake}
            onValueChange={setPaidAtIntake}
            trackColor={{ false: colors.border, true: colors.success }}
          />
        </View>
      </Card>

      <Card style={styles.section}>
        <Text style={typography.h2}>Return Date & Notes</Text>
        <TouchableOpacity
          style={styles.dateSelector}
          onPress={() => setShowDatePicker(true)}
        >
          <Text style={typography.body}>{returnDate.toLocaleDateString()}</Text>
        </TouchableOpacity>

        {showDatePicker && (
          <DateTimePicker
            value={returnDate}
            mode="date"
            display="default"
            minimumDate={new Date()}
            onChange={(_event, selectedDate) => {
              setShowDatePicker(false);
              if (selectedDate) setReturnDate(selectedDate);
            }}
          />
        )}

        <Input
          label="Notes (Optional)"
          placeholder="e.g. Starch shirts, stain on collar"
          value={notes}
          onChangeText={setNotes}
          containerStyle={{ marginTop: 14, marginBottom: 0 }}
        />
      </Card>

      <View style={styles.actions}>
        <Button title="Cancel" type="secondary" style={styles.actionBtn} onPress={() => navigation.goBack()} />
        <Button title="Save Order" type="primary" loading={saving} style={styles.actionBtn} onPress={handleSave} />
      </View>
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
  section: {
    marginBottom: 16,
  },
  suggestionsContainer: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    marginTop: -8,
    marginBottom: 16,
    maxHeight: 150,
  },
  suggestionItem: {
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  quantityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  quantityLabel: {
    ...typography.body,
    flex: 1,
  },
  counter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  counterBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  counterBtnText: {
    fontSize: 20,
    color: colors.primaryDark,
    fontWeight: 'bold',
  },
  counterValue: {
    ...typography.subtitle,
    width: 34,
    textAlign: 'center',
  },
  summaryCard: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  paidRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(79,70,229,0.2)',
  },
  dateSelector: {
    marginTop: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    alignItems: 'center',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  actionBtn: {
    flex: 0.48,
  },
});
