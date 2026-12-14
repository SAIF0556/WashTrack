import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, TouchableOpacity } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { colors, typography } from '../theme';
import Input from '../components/Input';
import Button from '../components/Button';
import Card from '../components/Card';
import { searchCustomers, createCustomer, createLaundryOrder } from '../database/queries';

const PRICES = {
  uppers: 10,
  lowers: 10,
  bedsheets: 20,
  jackets: 20
};

export default function NewOrderScreen({ navigation }) {
  // Customer State
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  
  const [name, setName] = useState('');
  const [identification, setIdentification] = useState('');
  const [phone, setPhone] = useState('');

  // Clothes State
  const [uppers, setUppers] = useState(0);
  const [lowers, setLowers] = useState(0);
  const [bedsheets, setBedsheets] = useState(0);
  const [jackets, setJackets] = useState(0);

  // Totals
  const [totalClothes, setTotalClothes] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);

  // Date
  const [returnDate, setReturnDate] = useState(new Date(Date.now() + 86400000 * 2)); // Default +2 days
  const [showDatePicker, setShowDatePicker] = useState(false);

  useEffect(() => {
    // Live calculation
    const clothes = uppers + lowers + bedsheets + jackets;
    const amount = (uppers * PRICES.uppers) + (lowers * PRICES.lowers) + 
                   (bedsheets * PRICES.bedsheets) + (jackets * PRICES.jackets);
    setTotalClothes(clothes);
    setTotalAmount(amount);
  }, [uppers, lowers, bedsheets, jackets]);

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
          onPress={() => value < 10 && setter(value + 1)}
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

    try {
      let customerId = selectedCustomer?.id;
      if (!customerId) {
        // Create new customer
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
        returnDate: returnDate.toISOString(),
      });

      Alert.alert('Success', 'Laundry order saved!', [
        { text: 'OK', onPress: () => navigation.goBack() }
      ]);
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Failed to save order');
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Customer Section */}
      <Card style={styles.section}>
        <Text style={typography.h2}>Customer Details</Text>
        <View style={{ marginTop: 16 }}>
          <Input 
            label="Customer Name *" 
            placeholder="Type name to search or add..."
            value={searchQuery}
            onChangeText={handleSearch}
            onFocus={() => { if (selectedCustomer) clearCustomerSelection(); }}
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

      {/* Clothes Section */}
      <Card style={styles.section}>
        <Text style={typography.h2}>Clothes</Text>
        <View style={{ marginTop: 16 }}>
          <QuantitySelector label="Uppers (Shirts/T-shirts) • ₹10" value={uppers} setter={setUppers} />
          <QuantitySelector label="Lowers (Jeans/Trousers) • ₹10" value={lowers} setter={setLowers} />
          <QuantitySelector label="Bedsheets • ₹20" value={bedsheets} setter={setBedsheets} />
          <QuantitySelector label="Jackets • ₹20" value={jackets} setter={setJackets} />
        </View>
      </Card>

      {/* Summary Section */}
      <Card style={[styles.section, styles.summaryCard]}>
        <View style={styles.summaryRow}>
          <Text style={typography.subtitle}>Total Clothes:</Text>
          <Text style={typography.h2}>{totalClothes}</Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={typography.subtitle}>Total Amount:</Text>
          <Text style={[typography.h1, { color: colors.primary }]}>₹{totalAmount}</Text>
        </View>
      </Card>

      {/* Date Section */}
      <Card style={styles.section}>
        <Text style={typography.h2}>Return Date</Text>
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
            onChange={(event, selectedDate) => {
              setShowDatePicker(false);
              if (selectedDate) setReturnDate(selectedDate);
            }}
          />
        )}
      </Card>

      {/* Actions */}
      <View style={styles.actions}>
        <Button title="Cancel" type="secondary" style={styles.actionBtn} onPress={() => navigation.goBack()} />
        <Button title="Save Order" type="primary" style={styles.actionBtn} onPress={handleSave} />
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
    width: 30,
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
  dateSelector: {
    marginTop: 16,
    padding: 16,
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
