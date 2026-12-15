import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { colors, typography } from '../theme';
import { getAnalyticsSummary } from '../database/queries';
import Card from '../components/Card';

const PERIODS = [
  { key: 'week', label: 'Last 7 Days' },
  { key: 'month', label: 'This Month' },
  { key: 'all', label: 'All Time' },
];

export default function AnalyticsScreen() {
  const isFocused = useIsFocused();
  const [period, setPeriod] = useState('month');
  const [summary, setSummary] = useState(null);

  const loadAnalytics = useCallback(async () => {
    try {
      const data = await getAnalyticsSummary(period);
      setSummary(data);
    } catch (error) {
      console.error(error);
    }
  }, [period]);

  useEffect(() => {
    if (isFocused) loadAnalytics();
  }, [isFocused, loadAnalytics]);

  const garmentsTotal = Math.max(1, summary?.totalClothes || 0);
  const collectionPct = summary?.revenue
    ? Math.round((summary.collected / summary.revenue) * 100)
    : 0;

  const garmentRows = [
    { label: 'Uppers', count: summary?.garments?.uppers || 0, color: colors.primary },
    { label: 'Lowers', count: summary?.garments?.lowers || 0, color: colors.success },
    { label: 'Bedsheets', count: summary?.garments?.bedsheets || 0, color: colors.warning },
    { label: 'Jackets', count: summary?.garments?.jackets || 0, color: '#8B5CF6' },
  ];

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Period Switcher */}
      <View style={styles.periodBar}>
        {PERIODS.map((p) => {
          const active = period === p.key;
          return (
            <TouchableOpacity
              key={p.key}
              style={[styles.periodBtn, active && styles.periodBtnActive]}
              onPress={() => setPeriod(p.key)}
            >
              <Text style={[styles.periodText, active && styles.periodTextActive]}>
                {p.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* KPI 2x2 Grid */}
      <View style={styles.kpiGrid}>
        <Card style={styles.kpiCard}>
          <Text style={typography.caption}>Revenue</Text>
          <Text style={[styles.kpiValue, { color: colors.primary }]}>
            ₹{summary?.revenue || 0}
          </Text>
        </Card>
        <Card style={styles.kpiCard}>
          <Text style={typography.caption}>Expenses</Text>
          <Text style={[styles.kpiValue, { color: colors.danger }]}>
            ₹{summary?.expenses || 0}
          </Text>
        </Card>
        <Card style={styles.kpiCard}>
          <Text style={typography.caption}>Net Profit</Text>
          <Text
            style={[
              styles.kpiValue,
              { color: (summary?.netProfit || 0) >= 0 ? colors.success : colors.danger },
            ]}
          >
            ₹{summary?.netProfit || 0}
          </Text>
        </Card>
        <Card style={styles.kpiCard}>
          <Text style={typography.caption}>Orders ({summary?.returnedOrders || 0} returned)</Text>
          <Text style={styles.kpiValue}>{summary?.totalOrders || 0}</Text>
        </Card>
      </View>

      {/* Collection Status */}
      <Card>
        <View style={styles.rowBetween}>
          <Text style={typography.subtitle}>Hisab Collection Rate</Text>
          <Text style={[styles.pctText, { color: colors.success }]}>{collectionPct}%</Text>
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${collectionPct}%`, backgroundColor: colors.success }]} />
        </View>
        <View style={[styles.rowBetween, { marginTop: 8 }]}>
          <Text style={typography.caption}>Collected: ₹{summary?.collected || 0}</Text>
          <Text style={[typography.caption, { color: colors.danger }]}>
            Due: ₹{summary?.pendingDue || 0}
          </Text>
        </View>
      </Card>

      {/* Garment Mix */}
      <Card>
        <Text style={[typography.subtitle, { marginBottom: 12 }]}>
          Garment Volume ({summary?.totalClothes || 0} clothes)
        </Text>
        {garmentRows.map((g) => {
          const pct = summary?.totalClothes ? Math.round((g.count / garmentsTotal) * 100) : 0;
          return (
            <View key={g.label} style={styles.barGroup}>
              <View style={styles.rowBetween}>
                <Text style={typography.body}>{g.label}</Text>
                <Text style={typography.caption}>
                  {g.count} ({pct}%)
                </Text>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${pct}%`, backgroundColor: g.color }]} />
              </View>
            </View>
          );
        })}
      </Card>

      {/* Expense Categories */}
      <Card>
        <Text style={[typography.subtitle, { marginBottom: 10 }]}>Expenses by Category</Text>
        {(summary?.expensesByCategory || []).length === 0 ? (
          <Text style={typography.caption}>No expenses recorded in this period.</Text>
        ) : (
          summary.expensesByCategory.map((row) => (
            <View key={row.category} style={styles.catRow}>
              <Text style={typography.body}>{row.category}</Text>
              <Text style={[typography.body, { fontWeight: '700', color: colors.danger }]}>
                ₹{row.total}
              </Text>
            </View>
          ))
        )}
      </Card>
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
  periodBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  periodBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 9,
  },
  periodBtnActive: {
    backgroundColor: colors.primary,
  },
  periodText: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  periodTextActive: {
    color: '#FFFFFF',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  kpiCard: {
    width: '48.5%',
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.text,
    marginTop: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pctText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
    marginTop: 6,
  },
  fill: {
    height: '100%',
    borderRadius: 4,
  },
  barGroup: {
    marginBottom: 12,
  },
  catRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
});
