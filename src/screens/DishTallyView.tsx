import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import {
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  UtensilsCrossed,
  X,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { ItemSalesSummary, Order } from '../types';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import {
  formatDateClean,
  formatDateYYYYMMDD,
  getItemsSoldSummary,
} from '../services/storage';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

interface DishTallyViewProps {
  orders: Order[];
  selectedDateKey: string;
  onChangeSelectedDateKey: (nextDateKey: string) => void;
}

interface RecordedDateEntry {
  dateKey: string;
  orderCount: number;
}

export function getLocalDateKey(input: Date | string = new Date()): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (isNaN(d.getTime())) return '';
  return formatDateYYYYMMDD(d);
}

export function parseLocalDateKey(dateKey: string): Date {
  const parts = dateKey.split('-').map(Number);
  if (parts.length === 3 && !parts.some(isNaN)) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  return new Date();
}

export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const d = parseLocalDateKey(dateKey);
  d.setDate(d.getDate() + deltaDays);
  return getLocalDateKey(d);
}

export function formatDishTallyDateLabel(
  dateKey: string,
  todayKey: string,
  yesterdayKey: string
): string {
  const cleanDate = formatDateClean(parseLocalDateKey(dateKey));
  if (dateKey === todayKey) return `Today • ${cleanDate}`;
  if (dateKey === yesterdayKey) return `Yesterday • ${cleanDate}`;
  return cleanDate;
}

const isOrderCancelled = (order: Order): boolean =>
  (order.status as string) === 'cancelled' || order.status === 'Cancelled';

export const DishTallyView: React.FC<DishTallyViewProps> = ({
  orders,
  selectedDateKey,
  onChangeSelectedDateKey,
}) => {
  const { isTablet } = useResponsiveLayout();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);

  const todayKey = getLocalDateKey(new Date());
  const yesterdayKey = shiftLocalDateKey(todayKey, -1);
  const isTodaySelected = selectedDateKey >= todayKey;

  const selectedDateLabel = useMemo(
    () => formatDishTallyDateLabel(selectedDateKey, todayKey, yesterdayKey),
    [selectedDateKey, todayKey, yesterdayKey]
  );

  // Filter non-cancelled orders matching the selected local YYYY-MM-DD date
  const ordersForSelectedDate = useMemo(() => {
    return orders.filter((order) => {
      if (isOrderCancelled(order)) return false;
      const orderLocalKey = getLocalDateKey(order.createdAt || order.timestamp);
      return orderLocalKey === selectedDateKey;
    });
  }, [orders, selectedDateKey]);

  // Aggregate dish quantities & revenue sorted descending by quantitySold
  const dishesForSelectedDate: ItemSalesSummary[] = useMemo(() => {
    return getItemsSoldSummary(ordersForSelectedDate);
  }, [ordersForSelectedDate]);

  // Summary metrics for the selected date (Total Dishes Sold & Total Orders)
  const dateTotals = useMemo(() => {
    const totalDishesSold = dishesForSelectedDate.reduce(
      (sum, item) => sum + item.quantitySold,
      0
    );
    const totalOrders = ordersForSelectedDate.length;
    return { totalDishesSold, totalOrders };
  }, [dishesForSelectedDate, ordersForSelectedDate]);

  // All local dates that have recorded non-cancelled orders (newest first)
  const recordedDates: RecordedDateEntry[] = useMemo(() => {
    const byDate = new Map<string, RecordedDateEntry>();
    for (const order of orders) {
      if (isOrderCancelled(order)) continue;
      const key = getLocalDateKey(order.createdAt || order.timestamp);
      if (!key) continue;
      const existing = byDate.get(key);
      if (existing) {
        existing.orderCount += 1;
      } else {
        byDate.set(key, {
          dateKey: key,
          orderCount: 1,
        });
      }
    }
    return Array.from(byDate.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey)
    );
  }, [orders]);

  // Apply search filter within selected date's dish list
  const filteredDishes = useMemo(() => {
    if (!searchQuery.trim()) return dishesForSelectedDate;
    const q = searchQuery.trim().toLowerCase();
    return dishesForSelectedDate.filter((item) =>
      item.name.toLowerCase().includes(q)
    );
  }, [dishesForSelectedDate, searchQuery]);

  const handleStepDate = (deltaDays: number) => {
    if (deltaDays > 0 && isTodaySelected) return;
    const nextKey = shiftLocalDateKey(selectedDateKey, deltaDays);
    if (nextKey > todayKey) return;
    try {
      Haptics.selectionAsync();
    } catch {}
    onChangeSelectedDateKey(nextKey);
  };

  const handleSelectPickerDate = (dateKey: string) => {
    try {
      Haptics.selectionAsync();
    } catch {}
    onChangeSelectedDateKey(dateKey);
    setIsDatePickerOpen(false);
  };

  const handleJumpToToday = () => {
    try {
      Haptics.selectionAsync();
    } catch {}
    onChangeSelectedDateKey(todayKey);
    setIsDatePickerOpen(false);
  };

  return (
    <View style={[styles.container, isTablet && styles.tabletConstrained]}>
      {/* 1. Everyday White Date-Switcher Bar */}
      <View style={styles.dateSwitcherCard}>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => handleStepDate(-1)}
          style={styles.dateArrowBtn}
          accessibilityLabel="Previous day"
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <ChevronLeft size={20} color={colors.primaryAccentText} strokeWidth={2.5} />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            try {
              Haptics.selectionAsync();
            } catch {}
            setIsDatePickerOpen(true);
          }}
          style={styles.dateCenterTrigger}
          accessibilityLabel="Open recorded dates picker"
        >
          <CalendarIcon size={15} color={colors.primaryAccentText} strokeWidth={2.3} />
          <Text style={styles.dateCenterLabel} numberOfLines={1}>
            {selectedDateLabel}
          </Text>
          <ChevronDown size={14} color={colors.primaryAccentText} strokeWidth={2.4} />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={isTodaySelected ? 1 : 0.75}
          onPress={() => handleStepDate(1)}
          disabled={isTodaySelected}
          style={[
            styles.dateArrowBtn,
            isTodaySelected && styles.dateArrowBtnDisabled,
          ]}
          accessibilityLabel="Next day"
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <ChevronRight
            size={20}
            color={isTodaySelected ? colors.textSecondary : colors.primaryAccentText}
            strokeWidth={2.5}
          />
        </TouchableOpacity>
      </View>

      {/* 2. Compact Summary Header Card (Total Dishes Sold & Total Orders) */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryStatCol}>
          <Text style={styles.summaryStatLabel}>Total Dishes Sold</Text>
          <Text style={styles.summaryStatValue}>{dateTotals.totalDishesSold}</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryStatCol}>
          <Text style={styles.summaryStatLabel}>Total Orders</Text>
          <Text style={styles.summaryStatValue}>{dateTotals.totalOrders}</Text>
        </View>
      </View>

      {/* 3. Search Bar */}
      <View style={styles.searchBar}>
        <Search size={16} color={colors.textSecondary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search dishes..."
          placeholderTextColor={colors.textSecondary}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity
            onPress={() => setSearchQuery('')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <X size={14} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {/* 4. Simplified 2-Column Dish Tally Table (Dish & QTY Only) */}
      {dishesForSelectedDate.length === 0 ? (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIconCircle}>
            <UtensilsCrossed size={22} color={colors.primaryAccentText} strokeWidth={2.1} />
          </View>
          <Text style={styles.emptyTitle}>No dishes sold on this date</Text>
          <Text style={styles.emptySubtitle}>
            Use the date arrows above or tap the date label to inspect another shift day.
          </Text>
        </View>
      ) : filteredDishes.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            No dishes matching &quot;{searchQuery}&quot;
          </Text>
        </View>
      ) : (
        <View style={styles.tableCard}>
          <View style={styles.tableHeader}>
            <Text style={styles.colDishHeader}>Dish</Text>
            <Text style={styles.colQtyHeader}>QTY</Text>
          </View>

          {filteredDishes.map((dish, idx) => {
            const isLast = idx === filteredDishes.length - 1;
            return (
              <View
                key={dish.id || dish.name}
                style={[
                  styles.tableRow,
                  isLast && styles.tableRowLast,
                  idx % 2 === 1 && styles.tableRowAlt,
                ]}
              >
                <Text style={styles.colDishName} numberOfLines={2}>
                  {dish.name}
                </Text>
                <View style={styles.colQtyCell}>
                  <View style={styles.qtyBadge}>
                    <Text style={styles.qtyBadgeText}>{dish.quantitySold}</Text>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* 5. Compact Recorded-Dates Picker Modal */}
      <Modal
        visible={isDatePickerOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setIsDatePickerOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setIsDatePickerOpen(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View
                style={[
                  styles.modalCard,
                  isTablet ? styles.modalCardTablet : styles.modalCardPhone,
                ]}
              >
                <View style={styles.modalHeader}>
                  <View style={styles.modalTitleRow}>
                    <CalendarIcon size={18} color={colors.primaryAccentText} strokeWidth={2.3} />
                    <Text style={styles.modalTitle}>Shift Dates</Text>
                  </View>

                  <View style={styles.modalHeaderActions}>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={handleJumpToToday}
                      style={[
                        styles.jumpTodayPill,
                        isTodaySelected && styles.jumpTodayPillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.jumpTodayText,
                          isTodaySelected && styles.jumpTodayTextActive,
                        ]}
                      >
                        Jump to Today
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => setIsDatePickerOpen(false)}
                      style={styles.modalCloseBtn}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <X size={16} color={colors.textSecondary} strokeWidth={2.4} />
                    </TouchableOpacity>
                  </View>
                </View>

                <ScrollView
                  style={styles.datesScroll}
                  contentContainerStyle={styles.datesScrollContent}
                  showsVerticalScrollIndicator={false}
                >
                  {recordedDates.length === 0 ? (
                    <View style={styles.noDatesBox}>
                      <Text style={styles.noDatesText}>
                        No recorded orders found yet.
                      </Text>
                    </View>
                  ) : (
                    recordedDates.map((entry) => {
                      const isSelected = entry.dateKey === selectedDateKey;
                      const label = formatDishTallyDateLabel(
                        entry.dateKey,
                        todayKey,
                        yesterdayKey
                      );
                      return (
                        <TouchableOpacity
                          key={entry.dateKey}
                          activeOpacity={0.8}
                          onPress={() => handleSelectPickerDate(entry.dateKey)}
                          style={[
                            styles.dateOptionRow,
                            isSelected && styles.dateOptionRowSelected,
                          ]}
                        >
                          <View style={styles.dateOptionLeft}>
                            <Text
                              style={[
                                styles.dateOptionTitle,
                                isSelected && styles.dateOptionTitleSelected,
                              ]}
                            >
                              {label}
                            </Text>
                            <Text style={styles.dateOptionSub}>
                              {entry.orderCount}{' '}
                              {entry.orderCount === 1 ? 'Order' : 'Orders'}
                            </Text>
                          </View>

                          {isSelected && (
                            <View style={styles.selectedCheckCircle}>
                              <Check size={13} color={colors.onPrimary} strokeWidth={2.8} />
                            </View>
                          )}
                        </TouchableOpacity>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      paddingTop: SPACING.xs,
      gap: SPACING.md,
    },
    tabletConstrained: {
      maxWidth: 960,
      width: '100%',
      alignSelf: 'center',
    },
    dateSwitcherCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 8,
      paddingVertical: 8,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 5,
      elevation: 2,
    },
    dateArrowBtn: {
      width: 38,
      height: 38,
      borderRadius: 11,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dateArrowBtnDisabled: {
      opacity: 0.45,
    },
    dateCenterTrigger: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    dateCenterLabel: {
      fontSize: 14.5,
      color: colors.textPrimary,
      ...FONTS.heavy,
    },
    summaryCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 12,
      paddingHorizontal: 10,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.04,
      shadowRadius: 4,
      elevation: 1,
    },
    summaryStatCol: {
      flex: 1,
      alignItems: 'center',
      gap: 2,
    },
    summaryStatLabel: {
      fontSize: 11,
      color: colors.textSecondary,
      ...FONTS.semibold,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    summaryStatValue: {
      fontSize: 17,
      color: colors.textPrimary,
      ...FONTS.heavy,
    },
    summaryDivider: {
      width: 1,
      height: 30,
      backgroundColor: colors.border,
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderRadius: 14,
      paddingHorizontal: SPACING.md,
      height: 44,
      gap: SPACING.sm,
      borderWidth: 1,
      borderColor: colors.border,
    },
    searchInput: {
      flex: 1,
      fontSize: 14,
      color: colors.textPrimary,
      ...FONTS.medium,
      paddingVertical: 0,
    },
    tableCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.border,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 5,
      elevation: 2,
    },
    tableHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.primary,
      paddingVertical: 12,
      paddingHorizontal: SPACING.md,
    },
    colDishHeader: {
      flex: 1,
      fontSize: 11.5,
      color: colors.onPrimary,
      ...FONTS.bold,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    colQtyHeader: {
      width: 68,
      fontSize: 11.5,
      color: colors.onPrimary,
      ...FONTS.bold,
      textAlign: 'right',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    tableRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 11,
      paddingHorizontal: SPACING.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      backgroundColor: colors.surface,
      gap: 12,
    },
    tableRowAlt: {
      backgroundColor: colors.mutedSurface,
    },
    tableRowLast: {
      borderBottomWidth: 0,
    },
    colDishName: {
      flex: 1,
      fontSize: 14,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    colQtyCell: {
      width: 68,
      alignItems: 'flex-end',
      justifyContent: 'center',
    },
    qtyBadge: {
      backgroundColor: colors.primarySoft,
      borderRadius: 8,
      paddingHorizontal: 11,
      paddingVertical: 4,
      minWidth: 38,
      alignItems: 'center',
      justifyContent: 'center',
    },
    qtyBadgeText: {
      fontSize: 13.5,
      color: colors.primaryAccentText,
      ...FONTS.heavy,
    },
    emptyCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: SPACING.xxl,
      paddingHorizontal: SPACING.lg,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    emptyIconCircle: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    emptyTitle: {
      fontSize: 14.5,
      color: colors.textPrimary,
      ...FONTS.bold,
      textAlign: 'center',
    },
    emptySubtitle: {
      fontSize: 12,
      color: colors.textSecondary,
      ...FONTS.medium,
      textAlign: 'center',
      maxWidth: 320,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 16,
    },
    modalCard: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      maxHeight: '78%',
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.16,
      shadowRadius: 14,
      elevation: 10,
    },
    modalCardTablet: {
      width: '90%',
      maxWidth: 460,
    },
    modalCardPhone: {
      width: '94%',
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
      gap: 8,
    },
    modalTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    modalTitle: {
      fontSize: 16.5,
      color: colors.textPrimary,
      ...FONTS.heavy,
    },
    modalHeaderActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    jumpTodayPill: {
      backgroundColor: colors.primary,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
    },
    jumpTodayPillActive: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.border,
    },
    jumpTodayText: {
      fontSize: 11.5,
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    jumpTodayTextActive: {
      color: colors.primaryAccentText,
    },
    modalCloseBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    datesScroll: {
      maxHeight: 380,
    },
    datesScrollContent: {
      gap: 8,
      paddingBottom: 4,
    },
    noDatesBox: {
      paddingVertical: SPACING.xl,
      alignItems: 'center',
    },
    noDatesText: {
      fontSize: 13,
      color: colors.textSecondary,
      ...FONTS.medium,
    },
    dateOptionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    dateOptionRowSelected: {
      borderColor: colors.primary,
      borderWidth: 1.5,
      backgroundColor: colors.primarySoft,
    },
    dateOptionLeft: {
      gap: 2,
      flex: 1,
    },
    dateOptionTitle: {
      fontSize: 14,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    dateOptionTitleSelected: {
      ...FONTS.heavy,
    },
    dateOptionSub: {
      fontSize: 12,
      color: colors.textSecondary,
      ...FONTS.medium,
    },
    selectedCheckCircle: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
