import React, { useMemo } from 'react';
import {
  FlatList,
  StyleProp,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Check, MessageSquare } from 'lucide-react-native';
import { CustomerRecord } from '../../services/storage';
import { useTheme } from '../../theme/ThemeContext';
import { AdminStyles, createAdminStyles } from './adminStyles';

interface CustomerDirectoryCardProps {
  customer: CustomerRecord;
  isSent: boolean;
  onSendHoliday: (customer: CustomerRecord) => void;
  style?: StyleProp<ViewStyle>;
}

export const CustomerDirectoryCard = React.memo<CustomerDirectoryCardProps>(
  ({ customer, isSent, onSendHoliday, style }) => {
    const { colors } = useTheme();
    const styles = useMemo(() => createAdminStyles(colors), [colors]);
    const initial =
      customer.name && customer.name !== 'Guest'
        ? customer.name.charAt(0).toUpperCase()
        : 'G';

    return (
      <View style={[styles.customerRowCard, style]}>
        {/* Left Section: Avatar + Name & Phone Stack */}
        <View style={styles.customerRowLeft}>
          <View style={styles.customerAvatar}>
            <Text style={styles.customerAvatarText}>{initial}</Text>
          </View>
          <View style={styles.customerInfoCol}>
            <Text style={styles.customerNameText} numberOfLines={1}>
              {customer.name}
            </Text>
            <Text
              style={styles.customerPhoneText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              +91 {customer.phone}
            </Text>
          </View>
        </View>

        {/* Right Section: Compact Order Count Pill & WhatsApp Send/Sent Button */}
        <View style={styles.customerRowRight}>
          <View style={styles.customerVisitBadge}>
            <Text style={styles.customerVisitBadgeText} numberOfLines={1}>
              {customer.visitCount} {customer.visitCount === 1 ? 'Order' : 'Orders'}
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => onSendHoliday(customer)}
            style={[
              styles.customerSendBtn,
              isSent && styles.customerSendBtnSent,
            ]}
          >
            {isSent ? (
              <>
                <Check size={12} color={colors.primaryAccentText} strokeWidth={2.4} />
                <Text style={styles.customerSendBtnTextSent} numberOfLines={1}>
                  Sent
                </Text>
              </>
            ) : (
              <>
                <MessageSquare size={12} color={colors.primaryAccentText} strokeWidth={2.2} />
                <Text style={styles.customerSendBtnText} numberOfLines={1}>
                  Send
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  },
  (prevProps, nextProps) =>
    prevProps.customer.phone === nextProps.customer.phone &&
    prevProps.customer.name === nextProps.customer.name &&
    prevProps.customer.visitCount === nextProps.customer.visitCount &&
    prevProps.isSent === nextProps.isSent &&
    prevProps.onSendHoliday === nextProps.onSendHoliday &&
    prevProps.style === nextProps.style
);
CustomerDirectoryCard.displayName = 'CustomerDirectoryCard';

interface CustomerDirectoryViewProps {
  isTablet: boolean;
  styles: AdminStyles;
  customers: CustomerRecord[];
  isLoading: boolean;
  keyExtractor: (item: CustomerRecord) => string;
  renderItem: ({ item, index }: { item: CustomerRecord; index: number }) => React.ReactElement;
  header: React.ReactElement;
  empty: React.ReactElement;
}

export const CustomerDirectoryView: React.FC<CustomerDirectoryViewProps> = ({
  isTablet,
  styles,
  customers,
  isLoading,
  keyExtractor,
  renderItem,
  header,
  empty,
}) => {
  return (
    <FlatList
      key={isTablet ? 'tablet-customers' : 'phone-customers'}
      data={isLoading ? [] : customers}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      numColumns={isTablet ? 2 : 1}
      columnWrapperStyle={isTablet ? styles.tabletOrderGridRow : undefined}
      initialNumToRender={12}
      maxToRenderPerBatch={10}
      windowSize={5}
      removeClippedSubviews={true}
      updateCellsBatchingPeriod={40}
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
