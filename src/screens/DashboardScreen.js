import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  RefreshControl,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography } from '../theme';
import { getActiveLaundryOrders } from '../database/queries';
import { useAuth } from '../context/AuthContext';
import Card from '../components/Card';
import Badge from '../components/Badge';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'returned', label: 'Returned' },
];

export default function DashboardScreen({ navigation }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const isFocused = useIsFocused();
  const {
    isOnline,
    isSyncing,
    isCloudConnected,
    pendingOutboxCount,
    pendingDropoffCount,
    syncNow,
    shop,
  } = useAuth();

  const loadOrders = useCallback(async () => {
    try {
      const data = await getActiveLaundryOrders();
      setOrders(data || []);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isFocused) {
      loadOrders();
    }
  }, [isFocused, loadOrders]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (isCloudConnected && isOnline) {
        await syncNow();
      }
      await loadOrders();
    } finally {
      setRefreshing(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((item) => {
      if (filter === 'pending' && item.returned) return false;
      if (filter === 'returned' && !item.returned) return false;
      if (!q) return true;
      return (
        item.customer_name?.toLowerCase().includes(q) ||
        item.phone_number?.toLowerCase().includes(q) ||
        item.identification?.toLowerCase().includes(q)
      );
    });
  }, [orders, filter, searchQuery]);

  const syncLabel = !isCloudConnected
    ? 'Local Mode'
    : isSyncing
      ? 'Syncing...'
      : !isOnline
        ? `Offline (${pendingOutboxCount} queued)`
        : pendingOutboxCount > 0
          ? `${pendingOutboxCount} Pending Sync`
          : 'Cloud Synced';

  const syncBadgeType = !isCloudConnected
    ? 'default'
    : !isOnline || pendingOutboxCount > 0
      ? 'warning'
      : 'success';

  const renderItem = ({ item }) => {
    const isPending = !item.returned;
    const due = Math.max(0, item.total_amount - (item.paid_amount || 0));

    return (
      <Card onPress={() => navigation.navigate('OrderDetail', { orderId: item.id })}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={typography.h3} numberOfLines={1}>{item.customer_name}</Text>
            {Boolean(item.identification) && (
              <Text style={typography.caption}>{item.identification}</Text>
            )}
          </View>
          <Text style={styles.price}>₹{item.total_amount}</Text>
        </View>

        <View style={styles.metaRow}>
          <Text style={styles.detailsText}>
            {item.total_clothes} Clothes {item.source === 'qr' ? '• QR' : ''}
          </Text>
          {due > 0 ? (
            <Text style={styles.dueText}>₹{due} Due</Text>
          ) : (
            <Text style={styles.paidText}>Paid</Text>
          )}
        </View>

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
      {/* Top Status Strip */}
      <View style={styles.statusStrip}>
        <TouchableOpacity
          style={styles.syncPill}
          onPress={() => (isCloudConnected ? syncNow() : navigation.navigate('ShopSettings'))}
        >
          <Ionicons
            name={isOnline && isCloudConnected ? 'cloud-done-outline' : 'cloud-offline-outline'}
            size={14}
            color={syncBadgeType === 'success' ? colors.success : colors.textSecondary}
          />
          <Text style={styles.syncText}>{syncLabel}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.settingsBtn}
          onPress={() => navigation.navigate('ShopSettings')}
        >
          <Ionicons name="settings-outline" size={18} color={colors.primary} />
          <Text style={styles.settingsBtnText}>Shop & QR</Text>
        </TouchableOpacity>
      </View>

      {/* Optional Incoming QR Approvals Banner */}
      {Boolean(shop?.qr_enabled) && pendingDropoffCount > 0 && (
        <TouchableOpacity
          style={styles.approvalBanner}
          onPress={() => navigation.navigate('DropoffApprovals')}
        >
          <View style={styles.approvalLeft}>
            <Ionicons name="qr-code-outline" size={20} color="#FFFFFF" />
            <Text style={styles.approvalText}>
              {pendingDropoffCount} QR drop-off{pendingDropoffCount === 1 ? '' : 's'} waiting approval
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      )}

      {/* Search & Filters */}
      <View style={styles.controls}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search customer, room, phone..."
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
          {Boolean(searchQuery) && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>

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

      {loading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={filteredOrders}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              No laundry orders match. Tap + to add one.
            </Text>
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
  statusStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 6,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  syncText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  settingsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  settingsBtnText: {
    ...typography.caption,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  approvalBanner: {
    marginHorizontal: 16,
    marginTop: 6,
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  approvalLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  approvalText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  controls: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
    paddingVertical: 2,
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
    paddingBottom: 96,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  price: {
    ...typography.h2,
    color: colors.primary,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  detailsText: {
    ...typography.body,
    color: colors.textSecondary,
  },
  dueText: {
    ...typography.caption,
    color: colors.danger,
    fontWeight: '700',
  },
  paidText: {
    ...typography.caption,
    color: colors.success,
    fontWeight: '700',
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
    bottom: 20,
    right: 20,
    width: 60,
    height: 60,
    borderRadius: 30,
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
