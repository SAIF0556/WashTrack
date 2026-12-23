import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ActivityIndicator,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { colors, typography } from '../theme';
import { useAuth } from '../context/AuthContext';
import {
  approveDropoffRequest,
  fetchPendingDropoffs,
  rejectDropoffRequest,
} from '../services/sync';
import Card from '../components/Card';
import Badge from '../components/Badge';
import Button from '../components/Button';

export default function DropoffApprovalsScreen() {
  const isFocused = useIsFocused();
  const { shop, isOnline, syncNow, refreshDropoffBadge, refreshLocalMeta } = useAuth();
  const [requests, setRequests] = useState([]);
  const [countsById, setCountsById] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const loadPending = useCallback(async () => {
    if (!shop?.id || shop.id === 'local-shop' || !isOnline) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchPendingDropoffs(shop.id);
      setRequests(data);
      const initialCounts = {};
      for (const req of data) {
        initialCounts[req.id] = {
          uppersCount: req.uppers_count,
          lowersCount: req.lowers_count,
          bedsheetsCount: req.bedsheets_count,
          jacketsCount: req.jackets_count,
        };
      }
      setCountsById(initialCounts);
      await refreshDropoffBadge(shop);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  }, [shop, isOnline, refreshDropoffBadge]);

  useEffect(() => {
    if (isFocused) loadPending();
  }, [isFocused, loadPending]);

  const adjustCount = (reqId, field, delta) => {
    setCountsById((prev) => {
      const current = prev[reqId] || {};
      const nextVal = Math.max(0, (current[field] || 0) + delta);
      return {
        ...prev,
        [reqId]: { ...current, [field]: nextVal },
      };
    });
  };

  const handleApprove = async (req) => {
    const overrides = countsById[req.id] || {};
    const totalClothes =
      (overrides.uppersCount ?? req.uppers_count) +
      (overrides.lowersCount ?? req.lowers_count) +
      (overrides.bedsheetsCount ?? req.bedsheets_count) +
      (overrides.jacketsCount ?? req.jackets_count);

    if (totalClothes <= 0) {
      Alert.alert('Invalid Count', 'Order must have at least 1 garment.');
      return;
    }

    setBusyId(req.id);
    try {
      await approveDropoffRequest(req, overrides);
      await refreshLocalMeta();
      await syncNow();
      await loadPending();
    } catch (error) {
      console.error(error);
      const conflict = error?.code === 'DROPOFF_CONFLICT';
      Alert.alert(
        conflict ? 'Already Handled' : 'Error',
        conflict ? error.message : 'Could not approve drop-off request.'
      );
      if (conflict) await loadPending();
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = (req) => {
    Alert.alert('Reject Drop-Off', `Dismiss ${req.token_number} from ${req.customer_name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reject',
        style: 'destructive',
        onPress: async () => {
          setBusyId(req.id);
          try {
            await rejectDropoffRequest(req.id);
            await loadPending();
          } catch (error) {
            console.error(error);
            const conflict = error?.code === 'DROPOFF_CONFLICT';
            Alert.alert(
              conflict ? 'Already Handled' : 'Error',
              conflict ? error.message : 'Could not reject request.'
            );
            if (conflict) await loadPending();
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const renderStepper = (reqId, label, field, val) => (
    <View style={styles.stepRow}>
      <Text style={typography.body}>{label}</Text>
      <View style={styles.stepControls}>
        <TouchableOpacity style={styles.stepBtn} onPress={() => adjustCount(reqId, field, -1)}>
          <Text style={styles.stepBtnText}>-</Text>
        </TouchableOpacity>
        <Text style={styles.stepVal}>{val}</Text>
        <TouchableOpacity style={styles.stepBtn} onPress={() => adjustCount(reqId, field, 1)}>
          <Text style={styles.stepBtnText}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderItem = ({ item }) => {
    const counts = countsById[item.id] || {
      uppersCount: item.uppers_count,
      lowersCount: item.lowers_count,
      bedsheetsCount: item.bedsheets_count,
      jacketsCount: item.jackets_count,
    };

    const liveTotal =
      counts.uppersCount * (Number(shop?.uppers_price) || 10) +
      counts.lowersCount * (Number(shop?.lowers_price) || 10) +
      counts.bedsheetsCount * (Number(shop?.bedsheets_price) || 20) +
      counts.jacketsCount * (Number(shop?.jackets_price) || 20);

    return (
      <Card>
        <View style={styles.headerRow}>
          <View>
            <Text style={typography.h3}>{item.customer_name}</Text>
            <Text style={typography.caption}>
              {Boolean(item.identification) ? `${item.identification} • ` : ''}
              {Boolean(item.customer_phone) ? item.customer_phone : 'No phone'}
            </Text>
          </View>
          <Badge label={`TOKEN ${item.token_number}`} type="primary" />
        </View>

        <View style={styles.stepList}>
          {renderStepper(item.id, 'Uppers', 'uppersCount', counts.uppersCount)}
          {renderStepper(item.id, 'Lowers', 'lowersCount', counts.lowersCount)}
          {renderStepper(item.id, 'Bedsheets', 'bedsheetsCount', counts.bedsheetsCount)}
          {renderStepper(item.id, 'Jackets', 'jacketsCount', counts.jacketsCount)}
        </View>

        {Boolean(item.notes) && (
          <Text style={[typography.caption, { marginBottom: 8 }]}>Note: {item.notes}</Text>
        )}

        <View style={styles.summaryRow}>
          <Text style={typography.caption}>
            Return: {new Date(item.return_date).toLocaleDateString()}
          </Text>
          <Text style={[typography.h3, { color: colors.primary }]}>₹{liveTotal}</Text>
        </View>

        <View style={styles.actionRow}>
          <Button
            title="Reject"
            type="danger"
            disabled={busyId === item.id}
            style={{ flex: 0.38 }}
            onPress={() => handleReject(item)}
          />
          <Button
            title="Approve Order"
            type="primary"
            loading={busyId === item.id}
            style={{ flex: 0.58 }}
            onPress={() => handleApprove(item)}
          />
        </View>
      </Card>
    );
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {!isOnline && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineText}>Connect to internet to fetch incoming QR drop-offs.</Text>
        </View>
      )}
      <FlatList
        data={requests}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text style={styles.emptyText}>No pending customer QR requests right now.</Text>
        }
      />
    </View>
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
  offlineBanner: {
    backgroundColor: colors.warningLight,
    padding: 10,
    alignItems: 'center',
  },
  offlineText: {
    ...typography.caption,
    color: colors.text,
    fontWeight: '600',
  },
  list: {
    padding: 16,
    paddingBottom: 32,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  stepList: {
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
  },
  stepRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stepControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepBtnText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.primaryDark,
  },
  stepVal: {
    width: 24,
    textAlign: 'center',
    fontWeight: '700',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  emptyText: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 40,
  },
});
