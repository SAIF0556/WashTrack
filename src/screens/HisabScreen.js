import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  Alert,
  TextInput,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { colors, typography } from '../theme';
import { getCustomerHisabLedger, recordHisabPayment } from '../database/queries';
import { useAuth } from '../context/AuthContext';
import Card from '../components/Card';
import Badge from '../components/Badge';
import Button from '../components/Button';
import Input from '../components/Input';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'due', label: 'Unpaid' },
  { key: 'settled', label: 'Settled' },
];

export default function HisabScreen() {
  const isFocused = useIsFocused();
  const { isOnline, isCloudConnected, syncNow, refreshLocalMeta } = useAuth();
  const [ledger, setLedger] = useState([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [activeCustomer, setActiveCustomer] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [saving, setSaving] = useState(false);

  const loadLedger = useCallback(async () => {
    try {
      const data = await getCustomerHisabLedger();
      setLedger(data || []);
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    if (isFocused) loadLedger();
  }, [isFocused, loadLedger]);

  const totals = useMemo(() => {
    return ledger.reduce(
      (acc, row) => {
        acc.due += Math.max(0, row.balance_due || 0);
        acc.collected += row.total_paid || 0;
        return acc;
      },
      { due: 0, collected: 0 }
    );
  }, [ledger]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledger.filter((row) => {
      if (filter === 'due' && row.balance_due <= 0) return false;
      if (filter === 'settled' && row.balance_due > 0) return false;
      if (!q) return true;
      return (
        row.customer_name?.toLowerCase().includes(q) ||
        row.identification?.toLowerCase().includes(q) ||
        row.phone_number?.toLowerCase().includes(q)
      );
    });
  }, [ledger, filter, search]);

  const openPaymentModal = (customer) => {
    setActiveCustomer(customer);
    setPayAmount(String(customer.balance_due));
    setPayNote('Hisab settlement');
  };

  const handleSavePayment = async () => {
    const amt = Math.round(Number(payAmount) || 0);
    if (amt <= 0) {
      Alert.alert('Invalid Amount', 'Please enter an amount greater than ₹0.');
      return;
    }
    setSaving(true);
    try {
      await recordHisabPayment({
        customerId: activeCustomer.customer_id,
        amount: amt,
        note: payNote.trim() || null,
      });
      setActiveCustomer(null);
      await loadLedger();
      await refreshLocalMeta();
      if (isCloudConnected && isOnline) syncNow();
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not record payment.');
    } finally {
      setSaving(false);
    }
  };

  const renderItem = ({ item }) => {
    const hasDue = item.balance_due > 0;
    return (
      <Card>
        <View style={styles.row}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Text style={typography.h3}>{item.customer_name}</Text>
            <Text style={styles.metaText}>
              {item.order_count} order{item.order_count === 1 ? '' : 's'} • Billed ₹{item.total_billed}
              {Boolean(item.identification) ? ` • ${item.identification}` : ''}
            </Text>
          </View>
          {hasDue ? (
            <TouchableOpacity
              style={styles.settleBtn}
              onPress={() => openPaymentModal(item)}
            >
              <Text style={styles.settleBtnText}>Settle ₹{item.balance_due}</Text>
            </TouchableOpacity>
          ) : item.credit > 0 ? (
            <Badge label={`Credit ₹${item.credit}`} type="primary" />
          ) : (
            <Badge label="SETTLED" type="success" />
          )}
        </View>
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.summaryRow}>
        <View style={[styles.summaryBox, styles.dueBox]}>
          <Text style={styles.dueLabel}>To Collect</Text>
          <Text style={styles.dueValue}>₹{totals.due}</Text>
        </View>
        <View style={[styles.summaryBox, styles.paidBox]}>
          <Text style={styles.paidLabel}>Collected</Text>
          <Text style={styles.paidValue}>₹{totals.collected}</Text>
        </View>
      </View>

      <View style={styles.controls}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search customer hisab..."
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
        <View style={styles.filterRow}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(f.key)}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.customer_id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.emptyText}>No customer ledger entries yet.</Text>
        }
      />

      <Modal visible={Boolean(activeCustomer)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={typography.h2}>Record Payment</Text>
            <Text style={[typography.body, { color: colors.textSecondary, marginTop: 4, marginBottom: 14 }]}>
              {activeCustomer?.customer_name} • Due ₹{activeCustomer?.balance_due}
            </Text>

            <Input
              label="Amount Received (₹)"
              keyboardType="numeric"
              value={payAmount}
              onChangeText={setPayAmount}
            />
            <Input
              label="Note (Optional)"
              placeholder="e.g. UPI / Cash"
              value={payNote}
              onChangeText={setPayNote}
            />

            <View style={styles.modalActions}>
              <Button
                title="Cancel"
                type="secondary"
                style={{ flex: 0.48 }}
                onPress={() => setActiveCustomer(null)}
              />
              <Button
                title="Confirm"
                type="primary"
                loading={saving}
                style={{ flex: 0.48 }}
                onPress={handleSavePayment}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  summaryBox: {
    flex: 1,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
  },
  dueBox: {
    backgroundColor: colors.dangerLight,
    borderColor: '#FECACA',
  },
  paidBox: {
    backgroundColor: colors.successLight,
    borderColor: '#A7F3D0',
  },
  dueLabel: {
    ...typography.caption,
    color: colors.danger,
    fontWeight: '700',
  },
  dueValue: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#B91C1C',
    marginTop: 4,
  },
  paidLabel: {
    ...typography.caption,
    color: colors.success,
    fontWeight: '700',
  },
  paidValue: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#047857',
    marginTop: 4,
  },
  controls: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  searchInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterText: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  filterTextActive: {
    color: '#FFFFFF',
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metaText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 4,
  },
  settleBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  settleBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  emptyText: {
    ...typography.body,
    textAlign: 'center',
    marginTop: 32,
    color: colors.textMuted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 20,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
});
