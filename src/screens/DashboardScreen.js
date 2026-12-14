import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { colors, typography } from '../theme';
import { getActiveLaundryOrders } from '../database/queries';
import Card from '../components/Card';
import Badge from '../components/Badge';
import { Ionicons } from '@expo/vector-icons';

export default function DashboardScreen({ navigation }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const isFocused = useIsFocused();

  useEffect(() => {
    if (isFocused) {
      loadOrders();
    }
  }, [isFocused]);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const data = await getActiveLaundryOrders();
      setOrders(data || []);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const renderItem = ({ item }) => {
    const isPending = !item.returned;
    return (
      <Card onPress={() => navigation.navigate('OrderDetail', { orderId: item.id })}>
        <View style={styles.cardHeader}>
          <Text style={typography.h2}>{item.customer_name}</Text>
          <Text style={styles.price}>₹{item.total_amount}</Text>
        </View>
        <Text style={styles.detailsText}>
          {item.total_clothes} Clothes
        </Text>
        <View style={styles.cardFooter}>
          <Text style={styles.dateText}>
            Return: {new Date(item.return_date).toLocaleDateString()}
          </Text>
          <Badge 
            label={isPending ? 'PENDING' : 'RETURNED'} 
            type={isPending ? 'warning' : 'success'} 
          />
        </View>
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      {loading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 20 }} />
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <Text style={styles.emptyText}>No laundry orders found. Tap + to add one.</Text>
          }
        />
      )}

      <TouchableOpacity 
        style={styles.fab}
        activeOpacity={0.8}
        onPress={() => navigation.navigate('NewOrder')}
      >
        <Ionicons name="add" size={32} color="#FFF" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    padding: 16,
    paddingBottom: 80,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  price: {
    ...typography.h2,
    color: colors.primary,
  },
  detailsText: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: 12,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dateText: {
    ...typography.caption,
    fontWeight: '600',
  },
  emptyText: {
    ...typography.body,
    textAlign: 'center',
    marginTop: 40,
    color: colors.textMuted,
  },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
});
