import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  Alert,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography } from '../theme';
import { createExpense, deleteExpense, getExpenses } from '../database/queries';
import { useAuth } from '../context/AuthContext';
import Card from '../components/Card';
import Button from '../components/Button';
import Input from '../components/Input';

const CATEGORIES = ['Supplies', 'Utilities', 'Transport', 'Staff', 'Other'];

export default function ExpensesScreen() {
  const isFocused = useIsFocused();
  const { isOnline, isCloudConnected, syncNow, refreshLocalMeta } = useAuth();
  const [expenses, setExpenses] = useState([]);
  const [selectedCat, setSelectedCat] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Supplies');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const loadExpenses = useCallback(async () => {
    try {
      const data = await getExpenses();
      setExpenses(data || []);
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    if (isFocused) loadExpenses();
  }, [isFocused, loadExpenses]);

  const filtered = useMemo(() => {
    if (selectedCat === 'All') return expenses;
    return expenses.filter((e) => e.category === selectedCat);
  }, [expenses, selectedCat]);

  const totalSpend = useMemo(
    () => filtered.reduce((sum, e) => sum + (e.amount || 0), 0),
    [filtered]
  );

  const handleAddExpense = async () => {
    const numeric = Math.round(Number(amount) || 0);
    if (!title.trim()) {
      Alert.alert('Required', 'Please enter an expense title.');
      return;
    }
    if (numeric <= 0) {
      Alert.alert('Required', 'Please enter a valid amount greater than ₹0.');
      return;
    }

    setSaving(true);
    try {
      await createExpense({
        title: title.trim(),
        category,
        amount: numeric,
        note: note.trim() || null,
      });
      setTitle('');
      setAmount('');
      setNote('');
      setModalOpen(false);
      await loadExpenses();
      await refreshLocalMeta();
      if (isCloudConnected && isOnline) syncNow();
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not save expense.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (item) => {
    Alert.alert('Delete Expense', `Remove "${item.title}" (₹${item.amount})?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteExpense(item.id);
          await loadExpenses();
          await refreshLocalMeta();
          if (isCloudConnected && isOnline) syncNow();
        },
      },
    ]);
  };

  const renderItem = ({ item }) => (
    <Card>
      <View style={styles.row}>
        <View style={{ flex: 1, marginRight: 10 }}>
          <Text style={typography.h3}>{item.title}</Text>
          <Text style={styles.metaText}>
            {item.category} • {new Date(item.expense_date).toLocaleDateString()}
          </Text>
          {Boolean(item.note) && <Text style={typography.caption}>{item.note}</Text>}
        </View>
        <View style={styles.rightCol}>
          <Text style={styles.amountText}>-₹{item.amount}</Text>
          <TouchableOpacity onPress={() => handleDelete(item)} style={styles.deleteBtn}>
            <Ionicons name="trash-outline" size={16} color={colors.danger} />
          </TouchableOpacity>
        </View>
      </View>
    </Card>
  );

  return (
    <View style={styles.container}>
      <View style={styles.headerCard}>
        <View>
          <Text style={typography.caption}>
            {selectedCat === 'All' ? 'Total Shop Spend' : `${selectedCat} Spend`}
          </Text>
          <Text style={styles.totalValue}>₹{totalSpend}</Text>
        </View>
        <TouchableOpacity style={styles.addBtn} onPress={() => setModalOpen(true)}>
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.addBtnText}>Add Expense</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filterBar}>
        {['All', ...CATEGORIES].map((cat) => {
          const active = selectedCat === cat;
          return (
            <TouchableOpacity
              key={cat}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setSelectedCat(cat)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{cat}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.emptyText}>No expenses logged yet. Tap "Add Expense" to start.</Text>
        }
      />

      <Modal visible={modalOpen} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={typography.h2}>Log Shop Expense</Text>

            <View style={{ marginTop: 14 }}>
              <Input
                label="Title *"
                placeholder="e.g. Detergent & Softener"
                value={title}
                onChangeText={setTitle}
              />
              <Input
                label="Amount (₹) *"
                placeholder="e.g. 500"
                keyboardType="numeric"
                value={amount}
                onChangeText={setAmount}
              />

              <Text style={styles.catLabel}>Category</Text>
              <View style={styles.catGrid}>
                {CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setCategory(cat)}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{cat}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Input
                label="Note (Optional)"
                placeholder="Vendor or details"
                value={note}
                onChangeText={setNote}
              />
            </View>

            <View style={styles.modalActions}>
              <Button
                title="Cancel"
                type="secondary"
                style={{ flex: 0.48 }}
                onPress={() => setModalOpen(false)}
              />
              <Button
                title="Save"
                type="primary"
                loading={saving}
                style={{ flex: 0.48 }}
                onPress={handleAddExpense}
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
  headerCard: {
    margin: 16,
    marginBottom: 10,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalValue: {
    fontSize: 26,
    fontWeight: 'bold',
    color: colors.danger,
    marginTop: 2,
  },
  addBtn: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  filterBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 4,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    ...typography.caption,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metaText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 4,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  amountText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.danger,
  },
  deleteBtn: {
    padding: 4,
  },
  emptyText: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 32,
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
  catLabel: {
    ...typography.subtitle,
    color: colors.textSecondary,
    marginBottom: 8,
  },
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
