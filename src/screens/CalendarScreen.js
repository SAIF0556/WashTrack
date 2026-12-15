import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography } from '../theme';
import { getActiveLaundryOrders } from '../database/queries';
import Card from '../components/Card';
import Badge from '../components/Badge';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const toDateKey = (dateObj) => {
  const d = new Date(dateObj);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export default function CalendarScreen({ navigation }) {
  const isFocused = useIsFocused();
  const [orders, setOrders] = useState([]);
  const [cursorDate, setCursorDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedKey, setSelectedKey] = useState(() => toDateKey(new Date()));

  const loadOrders = useCallback(async () => {
    try {
      const data = await getActiveLaundryOrders();
      setOrders(data || []);
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    if (isFocused) loadOrders();
  }, [isFocused, loadOrders]);

  const ordersByDate = useMemo(() => {
    const map = {};
    for (const order of orders) {
      const key = toDateKey(order.return_date);
      if (!map[key]) map[key] = [];
      map[key].push(order);
    }
    return map;
  }, [orders]);

  const calendarCells = useMemo(() => {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Monday-first offset (0 = Mon ... 6 = Sun)
    const leadingBlanks = (firstDay.getDay() + 6) % 7;

    const cells = [];
    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ empty: true, key: `blank-${i}` });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(year, month, day);
      const dateKey = toDateKey(dateObj);
      cells.push({ empty: false, day, dateKey });
    }
    return cells;
  }, [cursorDate]);

  const selectedOrders = ordersByDate[selectedKey] || [];
  const monthLabel = cursorDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const shiftMonth = (delta) => {
    setCursorDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Card>
        <View style={styles.monthHeader}>
          <TouchableOpacity style={styles.navBtn} onPress={() => shiftMonth(-1)}>
            <Ionicons name="chevron-back" size={20} color={colors.primary} />
          </TouchableOpacity>
          <Text style={typography.h3}>{monthLabel}</Text>
          <TouchableOpacity style={styles.navBtn} onPress={() => shiftMonth(1)}>
            <Ionicons name="chevron-forward" size={20} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <View style={styles.weekRow}>
          {WEEKDAYS.map((w) => (
            <Text key={w} style={styles.weekLabel}>{w}</Text>
          ))}
        </View>

        <View style={styles.grid}>
          {calendarCells.map((cell) => {
            if (cell.empty) {
              return <View key={cell.key} style={styles.dayCell} />;
            }
            const dayOrders = ordersByDate[cell.dateKey] || [];
            const hasPending = dayOrders.some((o) => !o.returned);
            const hasReturned = dayOrders.length > 0 && !hasPending;
            const isSelected = cell.dateKey === selectedKey;

            return (
              <TouchableOpacity
                key={cell.dateKey}
                style={[styles.dayCell, isSelected && styles.dayCellSelected]}
                onPress={() => setSelectedKey(cell.dateKey)}
              >
                <Text style={[styles.dayText, isSelected && styles.dayTextSelected]}>
                  {cell.day}
                </Text>
                <View
                  style={[
                    styles.dot,
                    isSelected && dayOrders.length > 0 && { backgroundColor: '#FFFFFF' },
                    !isSelected && hasPending && { backgroundColor: colors.warning },
                    !isSelected && hasReturned && { backgroundColor: colors.success },
                  ]}
                />
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.warning }]} />
            <Text style={typography.caption}>Pending Returns</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: colors.success }]} />
            <Text style={typography.caption}>All Returned</Text>
          </View>
        </View>
      </Card>

      <View style={styles.agendaHeader}>
        <Text style={typography.subtitle}>
          Due on {new Date(`${selectedKey}T00:00:00`).toLocaleDateString()}
        </Text>
        <Text style={styles.countText}>
          {selectedOrders.length} Order{selectedOrders.length === 1 ? '' : 's'}
        </Text>
      </View>

      {selectedOrders.length === 0 ? (
        <Card>
          <Text style={styles.emptyText}>No laundry returns scheduled for this date.</Text>
        </Card>
      ) : (
        selectedOrders.map((order) => (
          <Card
            key={order.id}
            onPress={() => navigation.navigate('OrderDetail', { orderId: order.id })}
          >
            <View style={styles.orderRow}>
              <View style={{ flex: 1 }}>
                <Text style={typography.h3}>{order.customer_name}</Text>
                <Text style={styles.subText}>
                  {order.total_clothes} Clothes • ₹{order.total_amount}
                </Text>
              </View>
              <Badge
                label={order.returned ? 'RETURNED' : 'PENDING'}
                type={order.returned ? 'success' : 'warning'}
              />
            </View>
          </Card>
        ))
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
    paddingBottom: 32,
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  weekLabel: {
    width: '14.28%',
    textAlign: 'center',
    ...typography.caption,
    fontWeight: '700',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  dayCellSelected: {
    backgroundColor: colors.primary,
  },
  dayText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  dayTextSelected: {
    color: '#FFFFFF',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 3,
    backgroundColor: 'transparent',
  },
  legend: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 20,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  agendaHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 10,
  },
  countText: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '700',
  },
  orderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  subText: {
    ...typography.body,
    color: colors.textSecondary,
    marginTop: 4,
  },
  emptyText: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
