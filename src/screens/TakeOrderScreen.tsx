import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  Platform,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  AppState,
} from 'react-native';
import {
  ShoppingBag,
  RotateCcw,
  ArrowRight,
  Search,
  X,
  Sparkles,
  Zap,
  CupSoda,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import {
  MenuItem,
  Order,
  OrderInput,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  AllWaitEstimates,
} from '../types';
import defaultMenuSeed from '../data/menu.json';
import { BrandHeader } from '../components/BrandHeader';
import { VegBadge } from '../components/VegBadge';
import { MenuItemCard } from '../components/MenuItemCard';
import {
  getGroupAvailabilityBucket,
  groupMenuItemsForDisplay,
  MenuCardGroup,
} from '../utils/groupMenuItems';
import { CheckoutModal } from '../components/CheckoutModal';
import { QuickDrinksModal } from '../components/QuickDrinksModal';
import { TokenBadge } from '../components/TokenBadge';
import { KojiConfirmModal, KojiConfirmModalProps } from '../components/KojiConfirmModal';
import { TabletOrderPane } from '../components/TabletOrderPane';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { useCart } from '../context/CartContext';
import {
  saveOrder,
  markKotBatchAsPrinted,
  getNextToken,
  getMenuItems,
  getMenuItemAvailabilityStatus,
  calculateAllWaitEstimates,
  isVegSushiItem,
  isNonVegSushiItem,
  isKitchenItem,
  formatWaitWindow,
  getTodayShiftDrinkCounts,
  resetStaleSoldOutItems,
} from '../services/storage';
import { printStationKots } from '../services/printService';
import {
  subscribeToOrdersSync,
  subscribeToSettingsSync,
} from '../services/supabaseSyncService';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

interface TakeOrderScreenProps {
  onOrderSaved?: () => void;
  menuRefreshTrigger?: number;
  ordersRefreshTrigger?: number;
  isActive?: boolean;
}

export const TakeOrderScreen: React.FC<TakeOrderScreenProps> = ({
  onOrderSaved,
  menuRefreshTrigger,
  ordersRefreshTrigger,
  isActive = true,
}) => {
  // Operational safeguard: Prevent screen dimming/sleeping during active counter shift
  useKeepAwake();

  const { isTablet } = useResponsiveLayout();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [menuItems, setMenuItems] = useState<MenuItem[]>(defaultMenuSeed as MenuItem[]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [nextToken, setNextToken] = useState<string>('#01');
  const [isCheckoutOpen, setIsCheckoutOpen] = useState<boolean>(false);
  const [isQuickDrinksOpen, setIsQuickDrinksOpen] = useState<boolean>(false);
  const [shiftDrinksCount, setShiftDrinksCount] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [confirmModal, setConfirmModal] = useState<KojiConfirmModalProps | null>(null);
  const [offMenuToast, setOffMenuToast] = useState<string | null>(null);
  const offMenuToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (offMenuToastTimerRef.current) {
        clearTimeout(offMenuToastTimerRef.current);
      }
    };
  }, []);

  const handleOffMenuPress = useCallback((_item: MenuItem) => {
    if (offMenuToastTimerRef.current) {
      clearTimeout(offMenuToastTimerRef.current);
    }
    setOffMenuToast('Currently off menu — enable in Menu Management');
    offMenuToastTimerRef.current = setTimeout(() => {
      setOffMenuToast(null);
      offMenuToastTimerRef.current = null;
    }, 2400);
  }, []);

  const [waitEstimates, setWaitEstimates] = useState<AllWaitEstimates>({
    vegSushi: {
      pendingCount: 0,
      rawMinutes: 0,
      totalMinutes: 0,
      minMinutes: 0,
      maxMinutes: 0,
      formattedRange: '0m',
      compactRange: '0m',
      urgencyLevel: 'low',
    },
    nonVegSushi: {
      pendingCount: 0,
      rawMinutes: 0,
      totalMinutes: 0,
      minMinutes: 0,
      maxMinutes: 0,
      formattedRange: '0m',
      compactRange: '0m',
      urgencyLevel: 'low',
    },
    kitchen: {
      pendingCount: 0,
      rawMinutes: 0,
      totalMinutes: 0,
      minMinutes: 0,
      maxMinutes: 0,
      formattedRange: '0m',
      compactRange: '0m',
      urgencyLevel: 'low',
    },
  });

  // Global draft cart context (persisted across tabs & app reloads)
  const {
    cart,
    cartItemsList,
    totalQuantity,
    totalAmount,
    handleIncrement,
    handleDecrement,
    clearCart,
  } = useCart();

  // Count of unserved items in customer's current draft cart
  const currentCartVegSushiCount = useMemo(() => {
    return cartItemsList.reduce((sum, item) => {
      if (isVegSushiItem(item, menuItems)) {
        return sum + (item.quantity || 0);
      }
      return sum;
    }, 0);
  }, [cartItemsList, menuItems]);

  const currentCartNonVegSushiCount = useMemo(() => {
    return cartItemsList.reduce((sum, item) => {
      if (isNonVegSushiItem(item, menuItems)) {
        return sum + (item.quantity || 0);
      }
      return sum;
    }, 0);
  }, [cartItemsList, menuItems]);

  const currentCartKitchenCount = useMemo(() => {
    return cartItemsList.reduce((sum, item) => {
      if (isKitchenItem(item, menuItems)) {
        return sum + (item.quantity || 0);
      }
      return sum;
    }, 0);
  }, [cartItemsList, menuItems]);

  // Refresh wait estimates from active queue
  const refreshWaitEstimates = useCallback(async () => {
    try {
      const ests = await calculateAllWaitEstimates({
        menuItemsOverride: menuItems,
      });
      setWaitEstimates(ests);
    } catch {
      // Fallback
    }
  }, [menuItems]);

  // Combined live preview wait estimates including customer's current cart
  const vegSushiCartEstimate = useMemo(() => {
    if (currentCartVegSushiCount === 0) return null;
    const totalCount = waitEstimates.vegSushi.pendingCount + currentCartVegSushiCount;
    const rawMins = totalCount * 3.5;
    return formatWaitWindow(rawMins);
  }, [waitEstimates.vegSushi.pendingCount, currentCartVegSushiCount]);

  const vegSushiEffectiveUrgency = vegSushiCartEstimate
    ? vegSushiCartEstimate.urgencyLevel
    : waitEstimates.vegSushi.urgencyLevel;

  const vegSushiTimeText = useMemo(() => {
    if (vegSushiCartEstimate) {
      return vegSushiCartEstimate.compactRange || '0m';
    }
    return waitEstimates.vegSushi.compactRange || '0m';
  }, [vegSushiCartEstimate, waitEstimates.vegSushi]);

  const nonVegSushiCartEstimate = useMemo(() => {
    if (currentCartNonVegSushiCount === 0) return null;
    const totalCount = waitEstimates.nonVegSushi.pendingCount + currentCartNonVegSushiCount;
    const rawMins = totalCount * 3.5;
    return formatWaitWindow(rawMins);
  }, [waitEstimates.nonVegSushi.pendingCount, currentCartNonVegSushiCount]);

  const nonVegSushiEffectiveUrgency = nonVegSushiCartEstimate
    ? nonVegSushiCartEstimate.urgencyLevel
    : waitEstimates.nonVegSushi.urgencyLevel;

  const nonVegSushiTimeText = useMemo(() => {
    if (nonVegSushiCartEstimate) {
      return nonVegSushiCartEstimate.compactRange || '0m';
    }
    return waitEstimates.nonVegSushi.compactRange || '0m';
  }, [nonVegSushiCartEstimate, waitEstimates.nonVegSushi]);

  const kitchenCartEstimate = useMemo(() => {
    if (currentCartKitchenCount === 0) return null;
    const totalCount = waitEstimates.kitchen.pendingCount + currentCartKitchenCount;
    const rawMins = totalCount * 3.5;
    return formatWaitWindow(rawMins);
  }, [waitEstimates.kitchen.pendingCount, currentCartKitchenCount]);

  const kitchenEffectiveUrgency = kitchenCartEstimate
    ? kitchenCartEstimate.urgencyLevel
    : waitEstimates.kitchen.urgencyLevel;

  const kitchenTimeText = useMemo(() => {
    if (kitchenCartEstimate) {
      return kitchenCartEstimate.compactRange || '0m';
    }
    return waitEstimates.kitchen.compactRange || '0m';
  }, [kitchenCartEstimate, waitEstimates.kitchen]);

  // Refresh wait estimate whenever menu, orders, or tab active status changes
  useEffect(() => {
    if (!isActive) return;
    let isMounted = true;
    calculateAllWaitEstimates({ menuItemsOverride: menuItems })
      .then((ests) => {
        if (isMounted && ests) {
          setWaitEstimates(ests);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [menuItems, menuRefreshTrigger, ordersRefreshTrigger, isActive]);

  // Periodic safeguard tick every 15s while Take Order screen is active
  useEffect(() => {
    if (!isActive) return;
    const timer = setInterval(() => {
      refreshWaitEstimates();
    }, 15000);
    return () => clearInterval(timer);
  }, [refreshWaitEstimates, isActive]);

  // Load next sequential token
  const refreshNextToken = useCallback(async () => {
    try {
      const token = await getNextToken();
      setNextToken(token);
    } catch {
      // Fallback
    }
  }, []);

  // Shift quick drinks count for live badge
  const refreshShiftDrinks = useCallback(async () => {
    try {
      const counts = await getTodayShiftDrinkCounts();
      setShiftDrinksCount(counts.totalDrinkCount);
    } catch {
      // Fallback
    }
  }, []);

  const handleQuickDrinkSaleCompleted = useCallback(
    async (_order: Order) => {
      await refreshShiftDrinks();
      await refreshWaitEstimates();
      onOrderSaved?.();
    },
    [refreshShiftDrinks, refreshWaitEstimates, onOrderSaved]
  );

  // Midnight rollover / AppState listener: Refresh nextToken, wait estimate, and drink counts when returning to foreground
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshNextToken();
        refreshWaitEstimates();
        refreshShiftDrinks();
        void resetStaleSoldOutItems()
          .then((restoredCount) => {
            if (restoredCount > 0) {
              return getMenuItems().then((items) => setMenuItems(items));
            }
            return undefined;
          })
          .catch(() => {});
      }
    });
    return () => {
      subscription.remove();
    };
  }, [refreshNextToken, refreshWaitEstimates, refreshShiftDrinks]);

  // Live Realtime recalculation when another device updates orders or wait settings
  useEffect(() => {
    const unsubOrders = subscribeToOrdersSync(() => {
      refreshNextToken();
      refreshWaitEstimates();
      refreshShiftDrinks();
    });
    const unsubSettings = subscribeToSettingsSync(() => {
      refreshWaitEstimates();
    });

    return () => {
      unsubOrders();
      unsubSettings();
    };
  }, [refreshNextToken, refreshWaitEstimates, refreshShiftDrinks]);

  useEffect(() => {
    let isMounted = true;
    const loadMenuAndCounts = async () => {
      try {
        if (isActive) {
          await getMenuItems();
          await resetStaleSoldOutItems();
        }
        const [token, items, counts] = await Promise.all([
          getNextToken(),
          getMenuItems(),
          getTodayShiftDrinkCounts(),
        ]);
        if (isMounted) {
          setNextToken(token);
          setMenuItems(items);
          setShiftDrinksCount(counts.totalDrinkCount);
        }
      } catch {
        // Ignore
      }
    };
    void loadMenuAndCounts();

    return () => {
      isMounted = false;
    };
  }, [menuRefreshTrigger, ordersRefreshTrigger, isActive]);

  // Filtered menu items based on search query:
  // 1. Available items at the top in exact category/Veg/pair order
  // 2. Sold Out items below available items
  // 3. Off Menu items at the very bottom
  const filteredItems = useMemo(() => {
    let items = menuItems;

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.description?.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
      );
    }

    if (items.some((item) => typeof item.sortOrder === 'number')) {
      items = [...items].sort(
        (a, b) =>
          (a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
          (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
      );
    }

    const availableItems: MenuItem[] = [];
    const soldOutItems: MenuItem[] = [];
    const offMenuItems: MenuItem[] = [];

    for (const item of items) {
      const status = getMenuItemAvailabilityStatus(item);
      if (status === 'available') {
        availableItems.push(item);
      } else if (status === 'sold_out') {
        soldOutItems.push(item);
      } else {
        offMenuItems.push(item);
      }
    }

    return [...availableItems, ...soldOutItems, ...offMenuItems];
  }, [menuItems, searchQuery]);

  // Group multi-protein dishes (Wok & Crisp, Rice & Noodles) into single cards
  // while preserving exact sortOrder and keeping all 42 item IDs separate in cart/orders.
  const groupedMenuItems = useMemo(() => {
    let baseItems = menuItems;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      baseItems = baseItems.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.description?.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
      );
    }

    const groups = groupMenuItemsForDisplay(baseItems);
    const availableGroups: MenuCardGroup[] = [];
    const soldOutGroups: MenuCardGroup[] = [];
    const offMenuGroups: MenuCardGroup[] = [];

    for (const group of groups) {
      const bucket = getGroupAvailabilityBucket(group);
      if (bucket === 'available') availableGroups.push(group);
      else if (bucket === 'sold_out') soldOutGroups.push(group);
      else offMenuGroups.push(group);
    }

    return [...availableGroups, ...soldOutGroups, ...offMenuGroups];
  }, [menuItems, searchQuery]);

  const cartQuantitiesById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [id, entry] of Object.entries(cart)) {
      if (entry && entry.quantity > 0) {
        map[id] = entry.quantity;
      }
    }
    return map;
  }, [cart]);

  const handleClearCart = () => {
    if (totalQuantity === 0) return;

    setConfirmModal({
      visible: true,
      variant: 'danger',
      badgeLabel: 'Reset Cart',
      title: 'Reset Current Cart?',
      message: 'All selected dishes in this order will be removed. Are you sure you want to clear the cart?',
      highlightText: `${totalQuantity} dishes in cart (₹${totalAmount})`,
      primaryLabel: 'Yes, Reset Cart',
      cancelLabel: 'Keep Cart',
      onPrimaryPress: () => {
        setConfirmModal(null);
        clearCart();
      },
      onClose: () => setConfirmModal(null),
    });
  };

  const handleClearSearch = () => {
    setSearchQuery('');
  };

  const handleOpenReview = () => {
    if (totalQuantity === 0) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Missing Details',
        title: 'Cart is Empty',
        message: 'Please add at least one dish to the cart before reviewing.',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {
      // Ignore
    }
    setIsCheckoutOpen(true);
  };

  const handleConfirmOrder = async (details: {
    customerName?: string;
    customerPhone?: string;
    notes?: string;
    autoPrint?: boolean;
    discount?: number;
    discountPercent?: number;
    subtotal?: number;
    orderType?: OrderType;
    paymentMethod?: PaymentMethod;
    paymentStatus?: PaymentStatus;
    upiPaid?: number;
    cashPaid?: number;
  }) => {
    if (cartItemsList.length === 0) return;

    setIsSubmitting(true);
    try {
      const rawDiscount = details.discount || 0;
      const subtotal = details.subtotal || totalAmount;
      const discount = Math.min(subtotal, Math.max(0, rawDiscount));
      const finalTotal = Math.max(0, subtotal - discount);

      const isPaid = details.paymentStatus === 'Paid';
      const upiPaid = typeof details.upiPaid === 'number'
        ? details.upiPaid
        : (isPaid && details.paymentMethod === 'UPI' ? finalTotal : 0);
      const cashPaid = typeof details.cashPaid === 'number'
        ? details.cashPaid
        : (isPaid && details.paymentMethod === 'Cash' ? finalTotal : 0);
      const amountPaid = isPaid ? (upiPaid + cashPaid > 0 ? upiPaid + cashPaid : finalTotal) : 0;
      const balanceDue = Math.max(0, finalTotal - amountPaid);

      const orderPayload: OrderInput = {
        customerName: details.customerName,
        customerPhone: details.customerPhone,
        notes: details.notes,
        orderType: details.orderType || 'Dine-in',
        items: cartItemsList.map((i) => ({ ...i, status: 'pending', servedQuantity: 0 })),
        subtotal,
        discount,
        discountPercent: details.discountPercent,
        totalAmount: finalTotal,
        grandTotal: finalTotal,
        status: 'preparing',
        paymentMethod: details.paymentMethod || undefined,
        paymentStatus: details.paymentStatus || 'Unpaid',
        upiPaid,
        cashPaid,
        amountPaid,
        paidAmount: amountPaid,
        balanceDue,
        isPaid: isPaid && balanceDue === 0,
      };

      const saved = await saveOrder(orderPayload);

      // Trigger automatic station KOT print if enabled
      if (details.autoPrint) {
        printStationKots(saved)
          .then((printed) => {
            if (printed) {
              return markKotBatchAsPrinted(saved.id, 0);
            }
            return undefined;
          })
          .catch(() => {});
      }

      // Reset cart and modal
      clearCart();
      setIsCheckoutOpen(false);

      // Notify parent to refresh timeline
      onOrderSaved?.();

      // Refresh next token for subsequent order
      await refreshNextToken();
      await refreshWaitEstimates();

      setConfirmModal({
        visible: true,
        variant: 'forest',
        badgeLabel: 'Order Placed',
        title: 'Order Sent to Kitchen',
        message: `Token ${saved.token} has been logged in kitchen (Total: ₹${saved.totalAmount} • Unpaid).`,
        highlightText: `Token ${saved.token} • ${saved.items.length} dishes`,
        primaryLabel: 'Done',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Save Failed',
        title: 'Unable to Save Order',
        message: err?.message || 'Unable to save order. Please retry.',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Shared UI blocks for Phone & Tablet workstations
  const topGridElement = (
    <View style={styles.topGridContainer}>
      {/* Row 1: Veg Sushi & Non-Veg Sushi */}
      <View style={styles.topGridRow}>
        {/* Card 1: Veg Sushi */}
        <View
          style={[
            styles.waitCard,
            vegSushiEffectiveUrgency === 'low' && styles.waitCardLow,
            vegSushiEffectiveUrgency === 'medium' && styles.waitCardMedium,
            vegSushiEffectiveUrgency === 'high' && styles.waitCardHigh,
          ]}
        >
          <View style={styles.waitCardHeaderRow}>
            <View style={styles.waitCardTitleGroup}>
              <VegBadge isVeg={true} size={11} />
              <Text
                style={[
                  styles.waitCardTitleText,
                  vegSushiEffectiveUrgency === 'low' && styles.waitCardTitleLow,
                  vegSushiEffectiveUrgency === 'medium' && styles.waitCardTitleMedium,
                  vegSushiEffectiveUrgency === 'high' && styles.waitCardTitleHigh,
                ]}
                numberOfLines={1}
              >
                Veg
              </Text>
            </View>
            <Text
              style={[
                styles.waitCardTimeText,
                vegSushiEffectiveUrgency === 'low' && styles.waitCardTimeLow,
                vegSushiEffectiveUrgency === 'medium' && styles.waitCardTimeMedium,
                vegSushiEffectiveUrgency === 'high' && styles.waitCardTimeHigh,
              ]}
              numberOfLines={1}
            >
              {vegSushiTimeText}
            </Text>
          </View>
          <Text
            style={[
              styles.waitCardSubtitleText,
              vegSushiEffectiveUrgency === 'low' && styles.waitCardSubLow,
              vegSushiEffectiveUrgency === 'medium' && styles.waitCardSubMedium,
              vegSushiEffectiveUrgency === 'high' && styles.waitCardSubHigh,
            ]}
            numberOfLines={1}
          >
            {`${waitEstimates.vegSushi.pendingCount} in queue`}
            {currentCartVegSushiCount > 0 && vegSushiCartEstimate && (
              <Text style={styles.waitCardCartAddonText}>
                {` • +${currentCartVegSushiCount} cart`}
              </Text>
            )}
          </Text>
        </View>

        {/* Card 2: Non-Veg Sushi */}
        <View
          style={[
            styles.waitCard,
            nonVegSushiEffectiveUrgency === 'low' && styles.waitCardLow,
            nonVegSushiEffectiveUrgency === 'medium' && styles.waitCardMedium,
            nonVegSushiEffectiveUrgency === 'high' && styles.waitCardHigh,
          ]}
        >
          <View style={styles.waitCardHeaderRow}>
            <View style={styles.waitCardTitleGroup}>
              <VegBadge isVeg={false} size={11} />
              <Text
                style={[
                  styles.waitCardTitleText,
                  nonVegSushiEffectiveUrgency === 'low' && styles.waitCardTitleLow,
                  nonVegSushiEffectiveUrgency === 'medium' && styles.waitCardTitleMedium,
                  nonVegSushiEffectiveUrgency === 'high' && styles.waitCardTitleHigh,
                ]}
                numberOfLines={1}
              >
                Non-Veg
              </Text>
            </View>
            <Text
              style={[
                styles.waitCardTimeText,
                nonVegSushiEffectiveUrgency === 'low' && styles.waitCardTimeLow,
                nonVegSushiEffectiveUrgency === 'medium' && styles.waitCardTimeMedium,
                nonVegSushiEffectiveUrgency === 'high' && styles.waitCardTimeHigh,
              ]}
              numberOfLines={1}
            >
              {nonVegSushiTimeText}
            </Text>
          </View>
          <Text
            style={[
              styles.waitCardSubtitleText,
              nonVegSushiEffectiveUrgency === 'low' && styles.waitCardSubLow,
              nonVegSushiEffectiveUrgency === 'medium' && styles.waitCardSubMedium,
              nonVegSushiEffectiveUrgency === 'high' && styles.waitCardSubHigh,
            ]}
            numberOfLines={1}
          >
            {`${waitEstimates.nonVegSushi.pendingCount} in queue`}
            {currentCartNonVegSushiCount > 0 && nonVegSushiCartEstimate && (
              <Text style={styles.waitCardCartAddonText}>
                {` • +${currentCartNonVegSushiCount} cart`}
              </Text>
            )}
          </Text>
        </View>
      </View>

      {/* Row 2: Kitchen & Quick Drinks */}
      <View style={styles.topGridRow}>
        {/* Card 3: Kitchen Wait */}
        <View
          style={[
            styles.waitCard,
            kitchenEffectiveUrgency === 'low' && styles.waitCardLow,
            kitchenEffectiveUrgency === 'medium' && styles.waitCardMedium,
            kitchenEffectiveUrgency === 'high' && styles.waitCardHigh,
          ]}
        >
          <View style={styles.waitCardHeaderRow}>
            <View style={styles.waitCardTitleGroup}>
              <Zap
                size={12}
                color={
                  kitchenEffectiveUrgency === 'high'
                    ? colors.danger
                    : kitchenEffectiveUrgency === 'medium'
                    ? colors.warningText
                    : colors.success
                }
                strokeWidth={2.4}
              />
              <Text
                style={[
                  styles.waitCardTitleText,
                  kitchenEffectiveUrgency === 'low' && styles.waitCardTitleLow,
                  kitchenEffectiveUrgency === 'medium' && styles.waitCardTitleMedium,
                  kitchenEffectiveUrgency === 'high' && styles.waitCardTitleHigh,
                ]}
                numberOfLines={1}
              >
                Kitchen
              </Text>
            </View>
            <Text
              style={[
                styles.waitCardTimeText,
                kitchenEffectiveUrgency === 'low' && styles.waitCardTimeLow,
                kitchenEffectiveUrgency === 'medium' && styles.waitCardTimeMedium,
                kitchenEffectiveUrgency === 'high' && styles.waitCardTimeHigh,
              ]}
              numberOfLines={1}
            >
              {kitchenTimeText}
            </Text>
          </View>
          <Text
            style={[
              styles.waitCardSubtitleText,
              kitchenEffectiveUrgency === 'low' && styles.waitCardSubLow,
              kitchenEffectiveUrgency === 'medium' && styles.waitCardSubMedium,
              kitchenEffectiveUrgency === 'high' && styles.waitCardSubHigh,
            ]}
            numberOfLines={1}
          >
            {`${waitEstimates.kitchen.pendingCount} in queue`}
            {currentCartKitchenCount > 0 && kitchenCartEstimate && (
              <Text style={styles.waitCardCartAddonText}>
                {` • +${currentCartKitchenCount} cart`}
              </Text>
            )}
          </Text>
        </View>

        {/* Card 4: Quick Drinks Action Button */}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setIsQuickDrinksOpen(true)}
          style={styles.quickDrinksGridCard}
          accessibilityLabel="Quick Drinks Express Sale"
        >
          <View style={styles.quickDrinksCardHeaderRow}>
            <View style={styles.quickDrinksCardTitleGroup}>
              <CupSoda size={13} color={colors.primaryAccentText} strokeWidth={2.4} />
              <Text style={styles.quickDrinksCardTitleText}>Quick Drinks</Text>
            </View>
            {shiftDrinksCount > 0 && (
              <View style={styles.quickDrinksSoldBadge}>
                <Text style={styles.quickDrinksSoldBadgeText}>
                  {shiftDrinksCount}
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.quickDrinksCardSubtext} numberOfLines={1}>
            {shiftDrinksCount > 0 ? `${shiftDrinksCount} drinks sold today` : 'Water & Diet Coke Express'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const searchBarElement = (
    <View style={styles.searchRowContainer}>
      <View style={styles.searchBar}>
        <Search size={16} color={colors.textSecondary} style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search dishes (e.g. Wok, Dumpling)..."
          placeholderTextColor={colors.textSecondary}
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCorrect={false}
          returnKeyType="search"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity
            onPress={handleClearSearch}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.clearSearchBtn}
          >
            <X size={14} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  const emptyListElement = (
    <View style={styles.emptyContainer}>
      <Sparkles size={32} color={colors.textSecondary} />
      <Text style={styles.emptyTitle}>No dishes match your filter</Text>
      <Text style={styles.emptySubtitle}>
        Try searching with another keyword or select another category.
      </Text>
      {searchQuery.length > 0 && (
        <TouchableOpacity
          onPress={() => {
            setSearchQuery('');
          }}
          style={styles.resetFiltersBtn}
        >
          <Text style={styles.resetFiltersBtnText}>Clear Search</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  // =========================================================================
  // TABLET POS WORKSTATION (2-PANE SPLIT VIEW for width >= 768px)
  // =========================================================================
  const menuKeyExtractor = useCallback((group: MenuCardGroup) => group.key, []);

  const renderTabletMenuItem = useCallback(
    ({ item: group }: { item: MenuCardGroup }) => (
      <MenuItemCard
        item={group.primaryItem}
        baseName={group.isGrouped ? group.baseName : undefined}
        variants={group.isGrouped ? group.variants : undefined}
        cartQuantities={group.isGrouped ? cartQuantitiesById : undefined}
        quantity={cartQuantitiesById[group.primaryItem.id] || 0}
        onIncrement={handleIncrement}
        onDecrement={handleDecrement}
        onOffMenuPress={handleOffMenuPress}
        style={styles.tabletMenuItem}
      />
    ),
    [cartQuantitiesById, handleIncrement, handleDecrement, handleOffMenuPress, styles.tabletMenuItem]
  );

  const renderPhoneMenuItem = useCallback(
    ({ item: group }: { item: MenuCardGroup }) => (
      <MenuItemCard
        item={group.primaryItem}
        baseName={group.isGrouped ? group.baseName : undefined}
        variants={group.isGrouped ? group.variants : undefined}
        cartQuantities={group.isGrouped ? cartQuantitiesById : undefined}
        quantity={cartQuantitiesById[group.primaryItem.id] || 0}
        onIncrement={handleIncrement}
        onDecrement={handleDecrement}
        onOffMenuPress={handleOffMenuPress}
      />
    ),
    [cartQuantitiesById, handleIncrement, handleDecrement, handleOffMenuPress]
  );

  if (isTablet) {
    return (
      <View style={[styles.container, styles.tabletContainer]}>
        {/* Left Pane (flex: 0.62): Header, 2x2 Station Grid, Search & 2-Col Menu Grid */}
        <View style={styles.tabletLeftPane}>
          <BrandHeader
            subtitle="Asian Crafted Fusion"
            rightElement={
              <View style={styles.tokenContainer}>
                <Text style={styles.tokenLabel}>NEXT TOKEN</Text>
                <TokenBadge token={nextToken} variant="apricot" size="md" />
              </View>
            }
          />

          {topGridElement}
          {searchBarElement}

          <FlatList
            key="tablet-menu-grid"
            data={groupedMenuItems}
            keyExtractor={menuKeyExtractor}
            numColumns={2}
            columnWrapperStyle={styles.tabletGridRow}
            renderItem={renderTabletMenuItem}
            initialNumToRender={10}
            maxToRenderPerBatch={8}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            contentContainerStyle={[
              styles.listContent,
              groupedMenuItems.length === 0 && styles.listContentEmpty,
            ]}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={emptyListElement}
          />
        </View>

        {/* Right Pane (flex: 0.38): Permanent Elevated Current Order Workstation */}
        <View style={styles.tabletRightPane}>
          <TabletOrderPane
            nextToken={nextToken}
            items={cartItemsList}
            totalAmount={totalAmount}
            totalQuantity={totalQuantity}
            menuItems={menuItems}
            onIncrement={handleIncrement}
            onDecrement={handleDecrement}
            onClearCart={handleClearCart}
            onConfirmOrder={handleConfirmOrder}
            isSubmitting={isSubmitting}
          />
        </View>

        {/* Quick Drinks Express Sale Modal */}
        <QuickDrinksModal
          visible={isQuickDrinksOpen}
          onClose={() => setIsQuickDrinksOpen(false)}
          onSaleCompleted={handleQuickDrinkSaleCompleted}
        />

        {/* Universal Kōji Confirmation / Notice Modal */}
        {confirmModal && (
          <KojiConfirmModal
            {...confirmModal}
            onClose={() => {
              confirmModal.onClose?.();
              setConfirmModal(null);
            }}
          />
        )}

        {offMenuToast && (
          <View pointerEvents="none" style={styles.offMenuToastWrap}>
            <View style={styles.offMenuToastPill}>
              <Text style={styles.offMenuToastText}>{offMenuToast}</Text>
            </View>
          </View>
        )}
      </View>
    );
  }

  // =========================================================================
  // PHONE POS WORKSTATION (< 768px - Single-Column Layout 100% UNTOUCHED)
  // =========================================================================
  return (
    <View style={styles.container}>
      {/* Brand Header with Logo Asset & Next Token Badge */}
      <BrandHeader
        subtitle="Asian Crafted Fusion"
        rightElement={
          <View style={styles.tokenContainer}>
            <Text style={styles.tokenLabel}>NEXT TOKEN</Text>
            <TokenBadge token={nextToken} variant="apricot" size="md" />
          </View>
        }
      />

      {/* 2x2 Top Grid: Veg Sushi, Non-Veg Sushi, Kitchen, Quick Drinks */}
      {topGridElement}

      {/* Full-Width Search Bar */}
      {searchBarElement}

      {/* Food Menu List */}
      <FlatList
        data={groupedMenuItems}
        keyExtractor={menuKeyExtractor}
        renderItem={renderPhoneMenuItem}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={5}
        removeClippedSubviews={Platform.OS === 'android'}
        contentContainerStyle={[
          styles.listContent,
          totalQuantity > 0 && styles.listContentWithBottomBar,
          groupedMenuItems.length === 0 && styles.listContentEmpty,
        ]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={emptyListElement}
      />

      {/* Persistent Bottom Action Bar */}
      {totalQuantity > 0 && (
        <View style={styles.bottomBarContainer}>
          <View style={styles.bottomBar}>
            <View style={styles.bottomBarInfo}>
              <View style={styles.itemCountBadge}>
                <ShoppingBag size={14} color={colors.primaryAccentText} />
                <Text style={styles.itemCountText}>
                  {totalQuantity} {totalQuantity === 1 ? 'item' : 'items'}
                </Text>
              </View>
              <Text style={styles.bottomBarTotal}>₹{totalAmount}</Text>
            </View>

            <View style={styles.bottomBarActions}>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleClearCart}
                style={styles.bottomResetButton}
                accessibilityLabel="Reset cart"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <RotateCcw size={20} color={colors.danger} strokeWidth={2.4} />
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={handleOpenReview}
                style={styles.reviewButton}
              >
                <Text style={styles.reviewButtonText}>Review & Save</Text>
                <ArrowRight size={18} color={colors.onPrimary} strokeWidth={2.4} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Checkout Bottom Sheet Modal */}
      <CheckoutModal
        visible={isCheckoutOpen}
        nextToken={nextToken}
        items={cartItemsList}
        totalAmount={totalAmount}
        onClose={() => setIsCheckoutOpen(false)}
        onConfirm={handleConfirmOrder}
        isSubmitting={isSubmitting}
      />

      {/* Quick Drinks Express Sale Modal */}
      <QuickDrinksModal
        visible={isQuickDrinksOpen}
        onClose={() => setIsQuickDrinksOpen(false)}
        onSaleCompleted={handleQuickDrinkSaleCompleted}
      />

      {/* Universal Kōji Confirmation / Notice Modal */}
      {confirmModal && (
        <KojiConfirmModal
          {...confirmModal}
          onClose={() => {
            confirmModal.onClose?.();
            setConfirmModal(null);
          }}
        />
      )}

      {offMenuToast && (
        <View
          pointerEvents="none"
          style={[
            styles.offMenuToastWrap,
            totalQuantity > 0 && styles.offMenuToastWrapAboveBar,
          ]}
        >
          <View style={styles.offMenuToastPill}>
            <Text style={styles.offMenuToastText}>{offMenuToast}</Text>
          </View>
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    tokenContainer: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    tokenLabel: {
      fontSize: 9,
      color: colors.textSecondary,
      ...FONTS.heavy,
      letterSpacing: 0.6,
      marginBottom: 2,
      textAlign: 'center',
    },
    resetButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: colors.chipBg,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    searchRowContainer: {
      paddingHorizontal: SPACING.lg,
      paddingVertical: 6,
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderRadius: 12,
      borderWidth: 1.2,
      borderColor: colors.border,
      height: 42,
      paddingHorizontal: 12,
      width: '100%',
    },
    searchIcon: {
      marginRight: 6,
    },
    searchInput: {
      flex: 1,
      fontSize: 13,
      color: colors.textPrimary,
      ...FONTS.regular,
      paddingVertical: 0,
    },
    clearSearchBtn: {
      padding: 4,
    },
    listContent: {
      paddingTop: 6,
      paddingBottom: SPACING.xxxl,
    },
    listContentWithBottomBar: {
      paddingBottom: 110,
    },
    listContentEmpty: {
      flexGrow: 1,
      justifyContent: 'center',
    },
    emptyContainer: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: SPACING.xl,
      paddingVertical: SPACING.xxxl,
    },
    emptyTitle: {
      fontSize: 16,
      color: colors.textPrimary,
      ...FONTS.bold,
      marginTop: SPACING.md,
      marginBottom: SPACING.xs,
      textAlign: 'center',
    },
    emptySubtitle: {
      fontSize: 13,
      color: colors.textSecondary,
      ...FONTS.regular,
      textAlign: 'center',
      lineHeight: 18,
      maxWidth: 260,
    },
    resetFiltersBtn: {
      marginTop: SPACING.lg,
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: 20,
      backgroundColor: colors.primary,
    },
    resetFiltersBtnText: {
      fontSize: 12,
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    bottomBarContainer: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      paddingHorizontal: SPACING.lg,
      paddingBottom: SPACING.md,
      backgroundColor: 'transparent',
    },
    bottomBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surfaceElevated,
      borderRadius: 20,
      paddingHorizontal: SPACING.lg,
      paddingVertical: SPACING.md,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.15,
      shadowRadius: 10,
      elevation: 8,
      borderWidth: 1.5,
      borderColor: colors.border,
    },
    bottomBarInfo: {
      flexDirection: 'column',
    },
    itemCountBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    itemCountText: {
      fontSize: 12,
      color: colors.textSecondary,
      ...FONTS.medium,
    },
    bottomBarTotal: {
      fontSize: 22,
      color: colors.textPrimary,
      ...FONTS.heavy,
      letterSpacing: 0.5,
    },
    bottomBarActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    bottomResetButton: {
      borderWidth: 0,
      backgroundColor: 'transparent',
      padding: 6,
      alignItems: 'center',
      justifyContent: 'center',
    },
    reviewButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      paddingHorizontal: 20,
      paddingVertical: 13,
      borderRadius: 14,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 4,
      elevation: 4,
    },
    reviewButtonText: {
      fontSize: 15,
      color: colors.onPrimary,
      ...FONTS.heavy,
      letterSpacing: 0.3,
    },
    // Top 2x2 Grid (Veg Sushi, Non-Veg Sushi, Kitchen, Quick Drinks)
    topGridContainer: {
      paddingHorizontal: SPACING.lg,
      paddingTop: 6,
      paddingBottom: 2,
      gap: 8,
    },
    topGridRow: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 8,
    },
    waitCard: {
      flex: 1,
      borderRadius: 12,
      borderWidth: 1.2,
      paddingVertical: 8,
      paddingHorizontal: 10,
      justifyContent: 'center',
    },
    waitCardLow: {
      backgroundColor: colors.successBg,
      borderColor: colors.success,
    },
    waitCardMedium: {
      backgroundColor: colors.warningBg,
      borderColor: colors.amberBorder,
    },
    waitCardHigh: {
      backgroundColor: colors.dangerBg,
      borderColor: colors.danger,
    },
    waitCardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      width: '100%',
      marginBottom: 2,
    },
    waitCardTitleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      flexShrink: 1,
    },
    waitCardTitleText: {
      fontSize: 12,
      ...FONTS.bold,
    },
    waitCardTitleLow: {
      color: colors.success,
    },
    waitCardTitleMedium: {
      color: colors.warningText,
    },
    waitCardTitleHigh: {
      color: colors.danger,
    },
    waitCardTimeText: {
      fontSize: 12.5,
      ...FONTS.heavy,
    },
    waitCardTimeLow: {
      color: colors.success,
    },
    waitCardTimeMedium: {
      color: colors.warningText,
    },
    waitCardTimeHigh: {
      color: colors.danger,
    },
    waitCardSubtitleText: {
      fontSize: 11,
      ...FONTS.medium,
    },
    waitCardSubLow: {
      color: colors.primaryAccentText,
    },
    waitCardSubMedium: {
      color: colors.warningText,
    },
    waitCardSubHigh: {
      color: colors.danger,
    },
    waitCardCartAddonText: {
      ...FONTS.bold,
      textDecorationLine: 'underline',
    },
    quickDrinksGridCard: {
      flex: 1,
      borderRadius: 12,
      borderWidth: 1.2,
      borderColor: colors.primary,
      backgroundColor: colors.surface,
      paddingVertical: 8,
      paddingHorizontal: 10,
      justifyContent: 'center',
    },
    quickDrinksCardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      width: '100%',
      marginBottom: 2,
    },
    quickDrinksCardTitleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    quickDrinksCardTitleText: {
      fontSize: 12,
      ...FONTS.heavy,
      color: colors.primaryAccentText,
    },
    quickDrinksSoldBadge: {
      backgroundColor: colors.primary,
      borderRadius: 8,
      paddingHorizontal: 5,
      paddingVertical: 1,
      minWidth: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickDrinksSoldBadgeText: {
      color: colors.onPrimary,
      fontSize: 9.5,
      ...FONTS.heavy,
    },
    quickDrinksCardSubtext: {
      fontSize: 11,
      color: colors.textSecondary,
      ...FONTS.medium,
    },
    tabletContainer: {
      flexDirection: 'row',
      gap: 12,
      paddingHorizontal: 12,
      paddingTop: 4,
    },
    tabletLeftPane: {
      flex: 0.62,
      height: '100%',
    },
    tabletRightPane: {
      flex: 0.38,
      height: '100%',
      paddingBottom: 8,
    },
    tabletGridRow: {
      gap: 10,
    },
    tabletMenuItem: {
      flex: 1,
      marginHorizontal: 0,
    },
    offMenuToastWrap: {
      position: 'absolute',
      left: SPACING.lg,
      right: SPACING.lg,
      bottom: 20,
      alignItems: 'center',
      zIndex: 50,
    },
    offMenuToastWrapAboveBar: {
      bottom: 92,
    },
    offMenuToastPill: {
      backgroundColor: colors.slateText,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.18,
      shadowRadius: 6,
      elevation: 5,
    },
    offMenuToastText: {
      color: colors.surface,
      fontSize: 12.5,
      ...FONTS.semibold,
      textAlign: 'center',
    },
  });
