import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, Switch, ActivityIndicator, Alert } from 'react-native';
import { colors, typography } from '../theme';
import Card from '../components/Card';
import Button from '../components/Button';
import {
  deleteLaundryOrder,
  getLaundryOrderById,
  recordHisabPayment,
  updateLaundryOrderStatus,
} from '../database/queries';
import { useAuth } from '../context/AuthContext';

export default function OrderDetailScreen({ route, navigation }) {
  const { orderId } = route.params;
  const { isOnline, isCloudConnected, syncNow, refreshLocalMeta } = useAuth();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadOrder = useCallback(async () => {
    try {
      const data = await getLaundryOrderById(orderId);
      setOrder(data);
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not load order details');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const toggleStatus = async (value) => {
    setSaving(true);
    try {
      await updateLaundryOrderStatus(orderId, value);
      setOrder((prev) => ({ ...prev, returned: value ? 1 : 0 }));
      await refreshLocalMeta();
      if (isCloudConnected && isOnline) syncNow();
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not update status');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPaid = async () => {
    const due = Math.max(0, order.total_amount - (order.paid_amount || 0));
    if (due <= 0) return;

    setSaving(true);
    try {
      await recordHisabPayment({
        customerId: order.customer_id,
        orderId: order.id,
        amount: due,
        note: 'Order settled',
      });
      await loadOrder();
      await refreshLocalMeta();
      if (isCloudConnected && isOnline) syncNow();
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not record payment');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    Alert.alert('Delete Order', 'Are you sure you want to delete this order?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteLaundryOrder(orderId);
          await refreshLocalMeta();
          if (isCloudConnected && isOnline) syncNow();
          navigation.goBack();
        },
      },
    ]);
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

  const due = Math.max(0, order.total_amount - (order.paid_amount || 0));

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Card style={[styles.section, { alignItems: 'center' }]}>
        <Text style={typography.subtitle}>Order Status</Text>
        <View style={styles.statusRow}>
          <Text style={[typography.h2, { color: order.returned ? colors.success : colors.warning }]}>
            {order.returned ? 'RETURNED' : 'PENDING'}
          </Text>
          <Switch
            value={Boolean(order.returned)}
            onValueChange={toggleStatus}
            disabled={saving}
            trackColor={{ false: colors.border, true: colors.success }}
          />
        </View>
      </Card>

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
        <View style={styles.summaryRow}>
          <Text style={typography.subtitle}>Hisab Balance:</Text>
          <Text style={[typography.h2, { color: due > 0 ? colors.danger : colors.success }]}>
            {due > 0 ? `₹${due} Due` : 'Paid'}
          </Text>
        </View>

        {due > 0 && (
          <Button
            title={`Mark Paid (₹${due})`}
            type="primary"
            loading={saving}
            onPress={handleMarkPaid}
            style={{ marginTop: 10 }}
          />
        )}
      </Card>

      <Card style={styles.section}>
        <View style={styles.dateRow}>
          <Text style={typography.subtitle}>Intake Date:</Text>
          <Text style={typography.body}>{new Date(order.intake_date).toLocaleDateString()}</Text>
        </View>
        <View style={[styles.dateRow, { marginTop: 8 }]}>
          <Text style={typography.subtitle}>Return Date:</Text>
          <Text style={typography.body}>{new Date(order.return_date).toLocaleDateString()}</Text>
        </View>
        {Boolean(order.notes) && (
          <View style={{ marginTop: 10 }}>
            <Text style={typography.subtitle}>Notes:</Text>
            <Text style={[typography.body, { marginTop: 2 }]}>{order.notes}</Text>
          </View>
        )}
      </Card>

      <Button
        title="Delete Order"
        type="danger"
        onPress={handleDelete}
        style={{ marginBottom: 24 }}
      />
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
