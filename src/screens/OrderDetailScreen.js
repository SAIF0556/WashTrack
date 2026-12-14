import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Switch, ActivityIndicator, Alert } from 'react-native';
import { colors, typography } from '../theme';
import Card from '../components/Card';
import { getLaundryOrderById, updateLaundryOrderStatus } from '../database/queries';

export default function OrderDetailScreen({ route, navigation }) {
  const { orderId } = route.params;
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadOrder();
  }, []);

  const loadOrder = async () => {
    try {
      const data = await getLaundryOrderById(orderId);
      setOrder(data);
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not load order details');
    } finally {
      setLoading(false);
    }
  };

  const toggleStatus = async (value) => {
    setSaving(true);
    try {
      await updateLaundryOrderStatus(orderId, value);
      setOrder(prev => ({ ...prev, returned: value ? 1 : 0 }));
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not update status');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!order) {
    return (
      <View style={styles.center}>
        <Text style={typography.body}>Order not found.</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      
      {/* Status Card */}
      <Card style={[styles.section, { alignItems: 'center' }]}>
        <Text style={typography.subtitle}>Order Status</Text>
        <View style={styles.statusRow}>
          <Text style={typography.h2}>{order.returned ? 'RETURNED' : 'PENDING'}</Text>
          <Switch 
            value={!!order.returned} 
            onValueChange={toggleStatus}
            disabled={saving}
            trackColor={{ false: colors.border, true: colors.success }}
          />
        </View>
      </Card>

      {/* Customer Info */}
      <Card style={styles.section}>
        <Text style={typography.subtitle}>Customer Information</Text>
        <Text style={[typography.h1, { marginTop: 8 }]}>{order.customer_name}</Text>
        {Boolean(order.identification) && (
          <Text style={typography.body}>ID: {order.identification}</Text>
        )}
        {Boolean(order.phone_number) && (
          <Text style={typography.body}>Phone: {order.phone_number}</Text>
        )}
      </Card>

      {/* Order Details */}
      <Card style={styles.section}>
        <Text style={typography.subtitle}>Clothes Breakdown</Text>
        <View style={styles.table}>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Uppers</Text>
            <Text style={styles.tableValue}>{order.uppers_count}</Text>
          </View>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Lowers</Text>
            <Text style={styles.tableValue}>{order.lowers_count}</Text>
          </View>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Bedsheets</Text>
            <Text style={styles.tableValue}>{order.bedsheets_count}</Text>
          </View>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>Jackets</Text>
            <Text style={styles.tableValue}>{order.jackets_count}</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.summaryRow}>
          <Text style={typography.subtitle}>Total Items:</Text>
          <Text style={typography.h2}>{order.total_clothes}</Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={typography.subtitle}>Total Amount:</Text>
          <Text style={[typography.h1, { color: colors.primary }]}>₹{order.total_amount}</Text>
        </View>
      </Card>

      {/* Dates */}
      <Card style={styles.section}>
        <View style={styles.dateRow}>
          <Text style={typography.subtitle}>Intake Date:</Text>
          <Text style={typography.body}>{new Date(order.intake_date).toLocaleDateString()}</Text>
        </View>
        <View style={[styles.dateRow, { marginTop: 8 }]}>
          <Text style={typography.subtitle}>Return Date:</Text>
          <Text style={typography.body}>{new Date(order.return_date).toLocaleDateString()}</Text>
        </View>
      </Card>

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: 16,
  },
  section: {
    marginBottom: 16,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: 12,
    paddingHorizontal: 16,
  },
  table: {
    marginTop: 12,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  tableLabel: {
    ...typography.body,
    color: colors.textSecondary,
  },
  tableValue: {
    ...typography.body,
    fontWeight: 'bold',
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 12,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  dateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
