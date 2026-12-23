import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Phone, Sparkles, X } from 'lucide-react-native';
import { IndexedCustomer, formatTenDigitPhone } from '../utils/customerAutocomplete';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS } from '../constants/theme';

interface CustomerSuggestionsDropdownProps {
  suggestions: IndexedCustomer[];
  onSelect: (customer: IndexedCustomer) => void;
  onDismiss: () => void;
}

export const CustomerSuggestionsDropdown: React.FC<CustomerSuggestionsDropdownProps> = ({
  suggestions,
  onSelect,
  onDismiss,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (suggestions.length === 0) return null;

  return (
    <View style={styles.suggestionsBox}>
      <View style={styles.suggestionsHeader}>
        <View style={styles.suggestionsHeaderLeft}>
          <Sparkles size={12} color={colors.primaryAccentText} />
          <Text style={styles.suggestionsHeaderTitle}>RETURNING CUSTOMERS</Text>
        </View>
        <TouchableOpacity
          onPress={onDismiss}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <X size={13} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {suggestions.map((customer, idx) => {
        const isLast = idx === suggestions.length - 1;
        const formattedPhone = formatTenDigitPhone(customer.phone);
        const orderLabel =
          customer.orderCount === 1 ? '1 order' : `${customer.orderCount} orders`;

        return (
          <TouchableOpacity
            key={`${customer.phone || customer.name}_${idx}`}
            activeOpacity={0.7}
            onPress={() => onSelect(customer)}
            style={[styles.suggestionRow, isLast && styles.suggestionRowLast]}
          >
            <View style={styles.suggestionLeft}>
              <View style={styles.suggestionAvatar}>
                <Text style={styles.suggestionAvatarText}>
                  {customer.name.charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={styles.suggestionNameCol}>
                <Text style={styles.suggestionName} numberOfLines={1}>
                  {customer.name}
                </Text>
                {customer.orderCount > 0 && (
                  <View style={styles.orderCountBadge}>
                    <Text style={styles.orderCountText}>{orderLabel}</Text>
                  </View>
                )}
              </View>
            </View>

            {formattedPhone ? (
              <View style={styles.suggestionRight}>
                <Phone size={11} color={colors.primaryAccentText} />
                <Text style={styles.suggestionPhone}>{formattedPhone}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    suggestionsBox: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.primary,
      overflow: 'hidden',
      marginBottom: 10,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.08,
      shadowRadius: 6,
      elevation: 4,
    },
    suggestionsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingVertical: 7,
      backgroundColor: colors.primarySoft,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    suggestionsHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    suggestionsHeaderTitle: {
      fontSize: 10,
      color: colors.primaryAccentText,
      ...FONTS.heavy,
      letterSpacing: 0.6,
    },
    suggestionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: 8,
    },
    suggestionRowLast: {
      borderBottomWidth: 0,
    },
    suggestionLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    suggestionAvatar: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    suggestionAvatarText: {
      fontSize: 11,
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    suggestionNameCol: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    suggestionName: {
      fontSize: 13,
      color: colors.textPrimary,
      ...FONTS.bold,
      flexShrink: 1,
    },
    orderCountBadge: {
      backgroundColor: colors.primarySoft,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    orderCountText: {
      fontSize: 10,
      color: colors.primaryAccentText,
      ...FONTS.bold,
    },
    suggestionRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    suggestionPhone: {
      fontSize: 11.5,
      color: colors.textSecondary,
      ...FONTS.semibold,
    },
  });
