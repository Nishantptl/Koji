import React, { useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  TouchableWithoutFeedback,
} from 'react-native';
import { X, Receipt, MessageCircle } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { Order } from '../types';
import { TokenBadge } from './TokenBadge';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

interface WhatsAppActionModalProps {
  visible: boolean;
  order: Order | null;
  onClose: () => void;
  onSendBill: (order: Order) => void;
  onSendPickupMessage: (order: Order) => void;
}

export const WhatsAppActionModal: React.FC<WhatsAppActionModalProps> = ({
  visible,
  order,
  onClose,
  onSendBill,
  onSendPickupMessage,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!order || !visible) return null;

  const customerName = order.customerName?.trim();
  const customerPhone = order.customerPhone?.trim();
  const subtitleParts = [customerName, customerPhone].filter(Boolean);
  const subtitle =
    subtitleParts.length > 0 ? subtitleParts.join(' • ') : 'Customer WhatsApp';

  const handleSendBillPress = () => {
    try {
      Haptics.selectionAsync();
    } catch {}
    onClose();
    onSendBill(order);
  };

  const handlePickupMessagePress = () => {
    try {
      Haptics.selectionAsync();
    } catch {}
    onClose();
    onSendPickupMessage(order);
  };

  return (
    <Modal
      visible={true}
      animationType="fade"
      transparent={true}
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
            <View style={styles.card}>
              {/* Header */}
              <View style={styles.header}>
                <View style={styles.headerLeft}>
                  <TokenBadge token={order.token} variant="apricot" size="md" />
                  <View style={styles.headerTextWrap}>
                    <Text style={styles.headerTitle}>WhatsApp Customer</Text>
                    <Text style={styles.headerSubtitle} numberOfLines={1}>
                      {subtitle}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={onClose}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={styles.closeBtn}
                >
                  <X size={18} color={colors.primaryAccentText} />
                </TouchableOpacity>
              </View>

              {/* Option 1: Send Bill */}
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={handleSendBillPress}
                style={styles.optionCard}
              >
                <View style={styles.optionIconContainer}>
                  <Receipt size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                </View>
                <View style={styles.optionTextGroup}>
                  <Text style={styles.optionTitle}>Send Bill</Text>
                  <Text style={styles.optionSubtitle}>
                    Itemized bill • ₹{order.totalAmount} • {order.paymentStatus || 'Pending'}
                  </Text>
                </View>
              </TouchableOpacity>

              {/* Option 2: Order Pickup Message */}
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={handlePickupMessagePress}
                style={styles.optionCard}
              >
                <View style={styles.optionIconContainer}>
                  <MessageCircle size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                </View>
                <View style={styles.optionTextGroup}>
                  <Text style={styles.optionTitle}>Order Pickup Message</Text>
                  <Text style={styles.optionSubtitle}>
                    {order.notified
                      ? 'Already notified — tap to resend pickup alert'
                      : 'Send ready-for-pickup alert to customer'}
                  </Text>
                </View>
              </TouchableOpacity>

              {/* Cancel Button */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onClose}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: SPACING.lg,
    },
    card: {
      width: '100%',
      maxWidth: 410,
      backgroundColor: colors.surfaceElevated,
      borderRadius: 22,
      borderWidth: 1.5,
      borderColor: colors.border,
      padding: SPACING.lg,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.2,
      shadowRadius: 14,
      elevation: 8,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: SPACING.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      marginBottom: SPACING.md,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    headerTextWrap: {
      flex: 1,
    },
    headerTitle: {
      fontSize: 15,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    headerSubtitle: {
      fontSize: 11.5,
      color: colors.textSecondary,
      ...FONTS.medium,
    },
    closeBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.chipBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionCard: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 14,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      marginBottom: 10,
      gap: 12,
    },
    optionIconContainer: {
      width: 44,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    optionTextGroup: {
      flex: 1,
    },
    optionTitle: {
      fontSize: 14.5,
      color: colors.textPrimary,
      ...FONTS.bold,
      marginBottom: 2,
    },
    optionSubtitle: {
      fontSize: 11,
      color: colors.textSecondary,
      ...FONTS.regular,
    },
    cancelBtn: {
      marginTop: 2,
      paddingVertical: 11,
      borderRadius: 12,
      backgroundColor: colors.chipBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cancelBtnText: {
      fontSize: 13,
      color: colors.primaryAccentText,
      ...FONTS.bold,
    },
  });
