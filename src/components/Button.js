import React from 'react';
import { TouchableOpacity, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { colors, typography } from '../theme';

export default function Button({ 
  title, 
  onPress, 
  type = 'primary', 
  loading = false, 
  disabled = false,
  style 
}) {
  const getBackgroundStyle = () => {
    if (disabled) return styles.disabled;
    if (type === 'secondary') return styles.secondary;
    if (type === 'danger') return styles.danger;
    return styles.primary;
  };

  const getTextStyle = () => {
    if (type === 'secondary') return styles.textSecondary;
    if (type === 'danger') return styles.textDanger;
    return styles.textPrimary;
  };

  return (
    <TouchableOpacity
      style={[styles.button, getBackgroundStyle(), style]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
    >
      {loading ? (
        <ActivityIndicator color={type === 'secondary' ? colors.primary : '#FFF'} />
      ) : (
        <Text style={[typography.button, getTextStyle()]}>{title}</Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  primary: {
    backgroundColor: colors.primary,
  },
  secondary: {
    backgroundColor: colors.primaryLight,
  },
  danger: {
    backgroundColor: colors.dangerLight,
  },
  disabled: {
    backgroundColor: colors.border,
  },
  textPrimary: {
    color: '#FFF',
  },
  textSecondary: {
    color: colors.primaryDark,
  },
  textDanger: {
    color: colors.danger,
  },
});
