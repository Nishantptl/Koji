import React, { useMemo } from 'react';
import {
  FlatList,
  Platform,
  StyleProp,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { CheckCircle2, Clock, Printer, Receipt } from 'lucide-react-native';
import { Order } from '../../types';
import { TokenBadge } from '../../components/TokenBadge';
import { VegBadge } from '../../components/VegBadge';
import { formatDate, formatTime, isOrderSettledPaid } from '../../services/storage';
import { useTheme } from '../../theme/ThemeContext';
import { AdminStyles, createAdminStyles } from './adminStyles';

interface HistoryOrderCardProps {
  order: Order;
  onPrintCustomerBill: (order: Order) => void;
  onPrintStationKots: (order: Order) => void;
  onTogglePaymentStatus: (order: Order) => void;
  style?: StyleProp<ViewStyle>;
}

export const HistoryOrderCard = React.memo<HistoryOrderCardProps>(
  ({ order, onPrintCustomerBill, onPrintStationKots, onTogglePaymentStatus, style }) => {
    const { colors } = useTheme();
    const styles = useMemo(() => createAdminStyles(colors), [colors]);
    const isCompleted = order.status === 'completed';
    const isPreparing = order.status === 'preparing';
    const isCancelled = order.status === 'Cancelled' || (order.status as string) === 'cancelled';
    const isRefunded = String(order.paymentStatus || '').toLowerCase() === 'refunded';
    const isPartial = String(order.paymentStatus || '').toLowerCase() === 'partial' && (order.balanceDue || 0) > 0;
    const isPaidOrder = !isRefunded && !isPartial && isOrderSettledPaid(order);

    const paymentBadgeLabel = isRefunded
      ? 'Refunded'
      : isPaidOrder
        ? `✓ ${order.paymentMethod ? `${order.paymentMethod} • Paid` : 'Paid'}`
        : isPartial
          ? `Due: ₹${order.balanceDue || 0}`
          : isCancelled
            ? 'Unpaid'
            : 'Pending';

    return (
      <View style={[styles.historyCard, style]}>
        {/* Top Row: Tall Token Badge spanning Time + Date stacked left; Total Amount + Done status pill stacked right */}
        <View style={styles.historyCardTopRow}>
          <View style={styles.historyCardTopLeft}>
            <TokenBadge
              token={order.token}
              variant="apricot"
              size="md"
              style={styles.historyTallTokenBadge}
              textStyle={styles.historyTallTokenText}
            />
            <View style={styles.historyCardDateTimeStack}>
              <Text style={styles.historyCardTimeText}>
                {formatTime(order.timestamp)}
              </Text>
              <Text style={styles.historyCardDateText}>
                {formatDate(order.timestamp)} •{' '}
                {order.orderType === 'Take Away' || order.orderType === 'Parcel'
                  ? 'Parcel'
                  : order.orderType || 'Dine-in'}
              </Text>
            </View>
          </View>

          <View style={styles.historyCardTopRight}>
            <Text style={styles.historyCardTotalAmountText}>
              ₹{order.totalAmount}
            </Text>
            <View
              style={[
                styles.historyStatusBadge,
                isCompleted
                  ? styles.historyStatusBadgeCompleted
                  : isPreparing
                    ? styles.historyStatusBadgePreparing
                    : styles.historyStatusBadgeCancelled,
              ]}
            >
              <Text
                style={[
                  styles.historyStatusBadgeText,
                  isCompleted
                    ? styles.historyStatusBadgeTextCompleted
                    : isPreparing
                      ? styles.historyStatusBadgeTextPreparing
                      : styles.historyStatusBadgeTextCancelled,
                ]}
              >
                {isCompleted ? 'Done' : isPreparing ? 'Preparing' : 'Cancelled'}
              </Text>
            </View>
          </View>
        </View>

        {/* Customer Row: Left [ 👤 Name 📞 Phone ], Right [ Payment Badge ] */}
        <View style={styles.historyCustomerRow}>
          <Text style={styles.historyCustomerText} numberOfLines={1}>
            👤 {order.customerName?.trim() || 'Walk-in'}
            {order.customerPhone?.trim() ? `  📞 ${order.customerPhone.trim()}` : ''}
          </Text>

          <TouchableOpacity
            activeOpacity={!isCancelled && !isRefunded ? 0.72 : 1}
            disabled={isCancelled || isRefunded}
            onPress={() => onTogglePaymentStatus(order)}
            accessibilityRole="button"
            accessibilityLabel={
              isPaidOrder
                ? 'Order is paid. Tap to change payment status.'
                : 'Order payment is pending. Tap to mark paid.'
            }
            style={[
              styles.historyPaymentBadge,
              isPaidOrder
                ? styles.historyPaymentBadgeCompleted
                : styles.historyPaymentBadgePending,
            ]}
          >
            <Text
              style={[
                styles.historyPaymentBadgeText,
                isPaidOrder
                  ? styles.historyPaymentBadgeTextCompleted
                  : styles.historyPaymentBadgeTextPending,
              ]}
            >
              {paymentBadgeLabel}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Itemized Dish Rows */}
        <View style={styles.historyCardDishesBox}>
          {order.items.map((dish, dIdx) => (
            <View key={dish.id || dIdx} style={styles.historyDishRow}>
              <View style={styles.historyDishLeft}>
                <VegBadge isVeg={dish.isVeg} size={11} />
                <Text style={styles.historyDishQtyText}>{dish.quantity}x</Text>
                <Text style={styles.historyDishNameText} numberOfLines={1}>
                  {dish.name}
                  {dish.isAddon && (
                    <Text style={styles.historyDishAddonTag}> (Add-on)</Text>
                  )}
                </Text>
              </View>
              <Text style={styles.historyDishPriceText}>
                ₹{dish.price * dish.quantity}
              </Text>
            </View>
          ))}

          {order.notes ? (
            <Text style={styles.historyCardNote}>
              Note: {order.notes}
            </Text>
          ) : null}
        </View>

        {/* Bottom Dual Action Buttons: [ 🧾 Print Customer Bill ] & [ 🖨️ Print Station KOTs ] */}
        <View style={styles.historyCardActionsRow}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => onPrintCustomerBill(order)}
            style={styles.historyBtnBill}
          >
            <Receipt size={14} color={colors.primaryAccentText} strokeWidth={2.2} />
            <Text style={styles.historyBtnBillText}>Print Customer Bill</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => onPrintStationKots(order)}
            style={styles.historyBtnKot}
          >
            <Printer size={14} color={colors.onPrimary} strokeWidth={2.2} />
            <Text style={styles.historyBtnKotText}>Print Station KOTs</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  },
  (prevProps, nextProps) => {
    return (
      prevProps.order.id === nextProps.order.id &&
      prevProps.order.status === nextProps.order.status &&
      prevProps.order.paymentStatus === nextProps.order.paymentStatus &&
      prevProps.order.isPaid === nextProps.order.isPaid &&
      prevProps.order.paymentMethod === nextProps.order.paymentMethod &&
      prevProps.order.totalAmount === nextProps.order.totalAmount &&
      prevProps.order.amountPaid === nextProps.order.amountPaid &&
      prevProps.order.balanceDue === nextProps.order.balanceDue &&
      prevProps.order.items.length === nextProps.order.items.length
    );
  }
);
HistoryOrderCard.displayName = 'HistoryOrderCard';


interface OrderHistoryViewProps {
  isTablet: boolean;
  styles: AdminStyles;
  orders: Order[];
  keyExtractor: (item: Order) => string;
  renderItem: ({ item, index }: { item: Order; index: number }) => React.ReactElement;
  header: React.ReactElement;
  empty: React.ReactElement;
}

export const OrderHistoryView: React.FC<OrderHistoryViewProps> = ({
  isTablet,
  styles,
  orders,
  keyExtractor,
  renderItem,
  header,
  empty,
}) => {
  return (
    <FlatList
      key={isTablet ? 'tablet-history' : 'phone-history'}
      data={orders}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      numColumns={isTablet ? 2 : 1}
      columnWrapperStyle={isTablet ? styles.tabletOrderGridRow : undefined}
      initialNumToRender={8}
      maxToRenderPerBatch={6}
      windowSize={5}
      removeClippedSubviews={Platform.OS === 'android'}
      updateCellsBatchingPeriod={50}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      style={[styles.historyFlatList, isTablet && styles.tabletConstrainedContainer]}
      contentContainerStyle={[
        styles.historyFlatListContent,
        isTablet && styles.tabletConstrainedContainer,
      ]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    />
  );
};
