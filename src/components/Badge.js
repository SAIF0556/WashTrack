import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, typography } from '../theme';

export default function Badge({ label, type = 'success', style }) {
  const getBackgroundColor = () => {
    switch(type) {
      case 'success': return colors.successLight;
      case 'warning': return colors.warning + '20'; // 20% opacity
      case 'danger': return colors.dangerLight;
      case 'primary': return colors.primaryLight;
      default: return colors.border;
    }
  };

  const getTextColor = () => {
    switch(type) {
      case 'success': return colors.success;
      case 'warning': return colors.warning;
      case 'danger': return colors.danger;
      case 'primary': return colors.primaryDark;
      default: return colors.textSecondary;
    }
  };

  return (
    <View style={[styles.badge, { backgroundColor: getBackgroundColor() }, style]}>
      <Text style={[styles.text, { color: getTextColor() }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  text: {
    ...typography.caption,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
});
