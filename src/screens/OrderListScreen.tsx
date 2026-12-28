import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  TextInput,
  AppState,
  Platform,
  LayoutAnimation,
} from 'react-native';
import {
  Trash2,
  Receipt,
  Search,
  Sparkles,
  ChevronDown,
  ChevronUp,
  ArrowUp,
  ArrowDown,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { Order, CartItem, DailyMetrics, ItemStatus, PaymentMethod, OrderDiscountInput } from '../types';
import { BrandHeader } from '../components/BrandHeader';
import { OrderTicketCard } from '../components/OrderTicketCard';
import { EditOrderModal } from '../components/EditOrderModal';
import { PaymentModal } from '../components/PaymentModal';
import { PrintOrderModal } from '../components/PrintOrderModal';
import { WhatsAppActionModal } from '../components/WhatsAppActionModal';
import { RefundModal } from '../components/RefundModal';
import { KojiConfirmModal, KojiConfirmModalProps } from '../components/KojiConfirmModal';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import {
  printAddonStationKots,
  printStationKots,
} from '../services/printService';
import {
  sendDishReadyNotification,
  sendOrderReadyNotification,
  sendAddonReadyNotification,
  sendWhatsAppBill,
} from '../services/whatsappService';
import {
  getOrders,
  getDailyMetrics,
  updateOrderStatus,
  incrementItemServedQuantity,
  updateOrderPayment,
  updateOrderItems,
  cancelOrderItemWithRefund,
  cancelFullOrder,
  updateOrderItemsWithRefund,
  getOrderUpiPaid,
  getOrderCashPaid,
  SplitPaymentInput,
  markOrderItemNotified,
  markOrderNotified,
  markSpecificItemsNotified,
  clearTodayOrders,
  formatDateClean,
  isOrderFromToday,
  isOrderUnpaid,
  isOrderSettledPaid,
  getOrderAmountPaid,
  recalculateOrderTotal,
} from '../services/storage';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

type TimelineFilter = 'active' | 'all' | 'unpaid';

interface OrderListScreenProps {
  refreshTrigger?: number;
  onNavigateToPOS?: () => void;
  onOrdersChanged?: () => void;
}

export const OrderListScreen: React.FC<OrderListScreenProps> = ({
  refreshTrigger,
  onNavigateToPOS,
  onOrdersChanged,
}) => {
  // Operational safeguard: Prevent screen dimming/sleeping during active kitchen timeline shift
  useKeepAwake();

  const { isTablet } = useResponsiveLayout();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [orders, setOrders] = useState<Order[]>([]);
  const [whatsAppOrder, setWhatsAppOrder] = useState<Order | null>(null);
  const [metrics, setMetrics] = useState<DailyMetrics>({
    totalOrders: 0,
    totalRevenue: 0,
    activeOrders: 0,
    completedOrders: 0,
  });
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isShiftStatsExpanded, setIsShiftStatsExpanded] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('asc');
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>('active');
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const payingOrder = useMemo(
    () => (payingOrderId ? orders.find((o) => o.id === payingOrderId) || null : null),
    [orders, payingOrderId]
  );
  const [markDoneAfterPaymentId, setMarkDoneAfterPaymentId] = useState<string | null>(null);
  const [printingOrder, setPrintingOrder] = useState<Order | null>(null);
  const [pendingCompletionOrder, setPendingCompletionOrder] = useState<Order | null>(null);
  const [pendingDishIncrement, setPendingDishIncrement] = useState<{ orderId: string; itemIndex: number } | null>(null);
  const [pendingDishIncrementAfterPayment, setPendingDishIncrementAfterPayment] = useState<{ orderId: string; itemIndex: number } | null>(null);
  const [confirmModal, setConfirmModal] = useState<KojiConfirmModalProps | null>(null);
  const [refundModal, setRefundModal] = useState<{
    visible: boolean;
    order: Order;
    refundAmount: number;
    reason?: string;
    isFullOrderCancellation?: boolean;
    itemIndex?: number;
    decrementOnly?: boolean;
    cancelQuantity?: number;
    cancelledItem?: CartItem;
    cancelledQty?: number;
    updatedItems?: CartItem[];
    orderNotes?: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [fetchedOrders, dailyMetrics] = await Promise.all([
        getOrders(),
        getDailyMetrics(),
      ]);
      setOrders(fetchedOrders);
      setMetrics(dailyMetrics);
    } catch (err) {
      console.warn('Failed to load orders:', err);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    Promise.all([getOrders(), getDailyMetrics()])
      .then(([fetchedOrders, dailyMetrics]) => {
        if (isMounted) {
          setOrders(fetchedOrders);
          setMetrics(dailyMetrics);
        }
      })
      .catch((err) => {
        console.warn('Failed to load orders:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [refreshTrigger]);

  // Midnight rollover / AppState listener: Refresh shift timeline & metrics when returning to foreground
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        loadData();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [loadData]);

  const toggleShiftStats = () => {
    try {
      Haptics.selectionAsync();
    } catch {}
    if (Platform.OS === 'ios' || Platform.OS === 'android') {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    setIsShiftStatsExpanded((prev) => !prev);
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      // Ignore
    }
    await loadData();
    setIsRefreshing(false);
  };

  // Helper to commit marking an order completed
  const markOrderDoneAction = async (orderId: string) => {
    try {
      const updated = await updateOrderStatus(orderId, 'completed');
      setOrders(updated);
      const newMetrics = await getDailyMetrics();
      setMetrics(newMetrics);
      onOrdersChanged?.();
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Update Failed',
        title: 'Update Failed',
        message: err?.message || 'Could not update order status.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    }
  };

  // Mark full order done with unpaid rush safeguard
  const handleMarkOrderDone = async (order: Order) => {
    const paidAmount = getOrderAmountPaid(order);
    const dueAmount = Math.max(0, order.totalAmount - paidAmount);
    const isPaid = isOrderSettledPaid(order) && dueAmount === 0;

    // If unpaid or due amount > 0, do not mark done; open KojiConfirmModal safeguard
    if (!isPaid || dueAmount > 0) {
      setPendingCompletionOrder(order);
      return;
    }

    // Only mark done immediately if order is fully paid with zero due balance
    await markOrderDoneAction(order.id);
  };

  // Full-order cancellation prompt
  const handlePromptCancelFullOrder = (order: Order) => {
    const cleanToken = order.token.replace(/^#+/, '');
    const currentUpi = getOrderUpiPaid(order);
    const currentCash = getOrderCashPaid(order);
    const alreadyPaid = currentUpi + currentCash;

    setConfirmModal({
      visible: true,
      variant: 'danger',
      badgeLabel: 'Cancel Order',
      title: 'Cancel Entire Order?',
      message: `Are you sure you want to cancel Token #${cleanToken}? This will stop all kitchen preparation and update shift metrics.`,
      heroLabel: alreadyPaid > 0 ? 'PAID AMOUNT' : undefined,
      heroAmount: alreadyPaid > 0 ? `₹${alreadyPaid.toLocaleString('en-IN')}` : undefined,
      primaryLabel: alreadyPaid > 0 ? 'Proceed to Refund' : 'Yes, Cancel Order',
      cancelLabel: 'Keep Order',
      onPrimaryPress: async () => {
        setConfirmModal(null);
        if (alreadyPaid > 0) {
          setTimeout(() => {
            setRefundModal({
              visible: true,
              order,
              refundAmount: alreadyPaid,
              reason: 'Entire Order Cancelled',
              isFullOrderCancellation: true,
            });
          }, 150);
        } else {
          try {
            const updated = await cancelFullOrder(order.id, 'Cash', 'Cancelled by cashier');
            setOrders(updated);
            const newMetrics = await getDailyMetrics();
            setMetrics(newMetrics);
            onOrdersChanged?.();
          } catch (err: any) {
            setConfirmModal({
              visible: true,
              variant: 'amber',
              badgeLabel: 'Action Failed',
              title: 'Cancel Failed',
              message: err?.message || 'Could not cancel order.',
              primaryLabel: 'OK',
              cancelLabel: '',
              onPrimaryPress: () => setConfirmModal(null),
              onClose: () => setConfirmModal(null),
            });
          }
        }
      },
      onClose: () => setConfirmModal(null),
    });
  };

  // Single-dish cancellation prompt (capped to unserved quantity: orderedQty - doneQty)
  const handlePromptCancelItem = (order: Order, itemIndex: number) => {
    const item = order.items[itemIndex];
    if (!item || item.status === 'cancelled') return;
    const cleanToken = order.token.replace(/^#+/, '');
    const cancellableQty = Math.max(0, item.quantity - (item.servedQuantity || 0));
    if (cancellableQty <= 0) return;

    if (cancellableQty === 1) {
      const dishSummary = `Token #${cleanToken} • 1x ${item.name} (₹${item.price})`;
      setConfirmModal({
        visible: true,
        variant: 'danger',
        badgeLabel: 'Cancel Dish',
        title: `Cancel ${item.name}?`,
        message: `Are you sure you want to cancel 1x ${item.name}? It will be removed from the kitchen prep queue.`,
        highlightText: dishSummary,
        primaryLabel: 'Cancel 1 Dish',
        cancelLabel: 'Keep Dish',
        onPrimaryPress: async () => {
          setConfirmModal(null);
          await executeItemCancellation(order, itemIndex, 1);
        },
        onClose: () => setConfirmModal(null),
      });
    } else {
      const dishSummary = `Token #${cleanToken} • ${cancellableQty} unserved of ${item.quantity}x ${item.name}`;
      setConfirmModal({
        visible: true,
        variant: 'danger',
        badgeLabel: 'Cancel Dish',
        title: `Cancel ${item.name}?`,
        message: `This dish has ${cancellableQty} unserved units. Would you like to cancel 1 unit or cancel all ${cancellableQty} unserved units?`,
        highlightText: dishSummary,
        primaryLabel: 'Cancel 1 Unit',
        secondaryLabel: `Cancel All (${cancellableQty}x)`,
        cancelLabel: 'Keep Dish',
        onPrimaryPress: async () => {
          setConfirmModal(null);
          await executeItemCancellation(order, itemIndex, 1);
        },
        onSecondaryPress: async () => {
          setConfirmModal(null);
          await executeItemCancellation(order, itemIndex, cancellableQty);
        },
        onClose: () => setConfirmModal(null),
      });
    }
  };

  // Executes single-dish cancellation, calculating refund requirements
  const executeItemCancellation = async (
    order: Order,
    itemIndex: number,
    cancelQty: number
  ) => {
    try {
      const item = order.items[itemIndex];
      if (!item) return;

      const cancellableQty = Math.max(0, item.quantity - (item.servedQuantity || 0));
      const qtyToCancel = Math.min(cancelQty, cancellableQty);
      if (qtyToCancel <= 0) return;

      const currentUpi = getOrderUpiPaid(order);
      const currentCash = getOrderCashPaid(order);
      const alreadyPaid = currentUpi + currentCash;

      // Simulate new grandTotal after reduction
      const testItems = order.items.map((it, idx) => {
        if (idx === itemIndex) {
          const nextQty = it.quantity - qtyToCancel;
          if (nextQty <= 0) {
            return { ...it, quantity: 0, status: 'cancelled' as ItemStatus };
          }
          return { ...it, quantity: nextQty };
        }
        return it;
      });
      const rawSubtotal = recalculateOrderTotal(testItems);
      const discount = Math.min(rawSubtotal, Math.max(0, order.discount || 0));
      const newGrandTotal = Math.max(0, rawSubtotal - discount);

      if (alreadyPaid > newGrandTotal) {
        const refundDue = alreadyPaid - newGrandTotal;
        setTimeout(() => {
          setRefundModal({
            visible: true,
            order,
            refundAmount: refundDue,
            reason: `${item.name} (${qtyToCancel}x) Cancelled`,
            isFullOrderCancellation: false,
            itemIndex,
            cancelQuantity: qtyToCancel,
            cancelledItem: item,
            cancelledQty: qtyToCancel,
          });
        }, 150);
        return;
      }

      // No refund required (unpaid or partially paid where balance due remains >= 0)
      const updated = await cancelOrderItemWithRefund({
        orderId: order.id,
        itemIndex,
        cancelQuantity: qtyToCancel,
        refundMethod: 'Cash',
      });
      setOrders(updated);
      const newMetrics = await getDailyMetrics();
      setMetrics(newMetrics);
      onOrdersChanged?.();
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Action Failed',
        title: 'Cancel Failed',
        message: err?.message || 'Could not cancel item.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    }
  };

  // Called when EditOrderModal reduces items below alreadyPaid
  const handleEditOrderRequiresRefund = (
    order: Order,
    updatedItems: CartItem[],
    refundDue: number,
    orderNotes?: string,
    shouldPrintKot?: boolean
  ) => {
    setRefundModal({
      visible: true,
      order,
      refundAmount: refundDue,
      reason: 'Items reduced on paid ticket',
      isFullOrderCancellation: false,
      updatedItems,
      orderNotes,
    });
  };

  // Confirms and settles refund via Cash from RefundModal
  const handleConfirmRefund = async (
    refundMethod: 'Cash' = 'Cash'
  ) => {
    if (!refundModal) return;
    try {
      const {
        order,
        isFullOrderCancellation,
        itemIndex,
        cancelQuantity,
        cancelledQty,
        updatedItems,
        orderNotes,
      } = refundModal;

      if (isFullOrderCancellation) {
        const updated = await cancelFullOrder(order.id, 'Cash', 'Cancelled by cashier');
        setOrders(updated);
      } else if (updatedItems) {
        const updated = await updateOrderItemsWithRefund(
          order.id,
          updatedItems,
          orderNotes,
          'Cash'
        );
        setOrders(updated);
        await printStationKots({
          ...order,
          items: updatedItems,
          notes: orderNotes || order.notes,
        }).catch(() => {});
      } else if (typeof itemIndex === 'number') {
        const qty = cancelledQty || cancelQuantity || 1;
        const updated = await cancelOrderItemWithRefund({
          orderId: order.id,
          itemIndex,
          cancelQuantity: qty,
          refundMethod: 'Cash',
        });
        setOrders(updated);
      }

      const newMetrics = await getDailyMetrics();
      setMetrics(newMetrics);
      onOrdersChanged?.();
      setRefundModal(null);
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Refund Failed',
        title: 'Refund Settlement Failed',
        message: err?.message || 'Could not record refund.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    }
  };

  // Item-level progressive serving counter (0/3 -> 1/3 -> 2/3 -> 3/3 Done)
  const handleIncrementServed = async (order: Order, itemIndex: number) => {
    try {
      const targetItem = order.items[itemIndex];
      if (!targetItem || targetItem.status === 'cancelled') {
        return;
      }

      const totalQty = targetItem.quantity || 1;
      const currentServed = typeof targetItem.servedQuantity === 'number'
        ? targetItem.servedQuantity
        : (targetItem.status === 'completed' ? totalQty : 0);

      // If already fully served, nothing to increment
      if (currentServed >= totalQty) {
        return;
      }

      const nextServed = currentServed + 1;
      const willThisItemBeDone = nextServed >= totalQty;

      // Check whether incrementing this dish will make ALL active (non-cancelled) items 100% done
      const willAllActiveBeDone =
        willThisItemBeDone &&
        order.items.every((item, idx) => {
          if (item.status === 'cancelled') return true;
          if (idx === itemIndex) return true;
          return (
            item.status === 'completed' ||
            (typeof item.servedQuantity === 'number' && item.servedQuantity >= (item.quantity || 1))
          );
        });

      const paidAmount = getOrderAmountPaid(order);
      const dueAmount = Math.max(0, order.totalAmount - paidAmount);
      const isPaid = isOrderSettledPaid(order) && dueAmount === 0;

      // Edge case 1: If this tap finishes the final remaining dish AND (!isPaid || dueAmount > 0)
      if (willAllActiveBeDone && (!isPaid || dueAmount > 0)) {
        setPendingDishIncrement({ orderId: order.id, itemIndex });
        setPendingCompletionOrder(order);
        return;
      }

      // Normal path: either not the final dish, or order is already fully paid
      const updated = await incrementItemServedQuantity(order.id, itemIndex);
      setOrders(updated);
      const newMetrics = await getDailyMetrics();
      setMetrics(newMetrics);
      onOrdersChanged?.();
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Action Failed',
        title: 'Action Failed',
        message: err?.message || 'Could not update served count.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    }
  };

  // Payment status update (Cash, UPI, or Split payment)
  const handlePaymentCompleted = async (
    orderId: string,
    method: PaymentMethod,
    amount?: number,
    splitDetails?: SplitPaymentInput,
    discountDetails?: OrderDiscountInput
  ) => {
    try {
      let finalOrders = await updateOrderPayment(
        orderId,
        method,
        amount,
        splitDetails,
        discountDetails
      );
      setPayingOrderId(null);

      // If completing final dish triggered this payment, increment that dish now
      if (pendingDishIncrementAfterPayment?.orderId === orderId) {
        finalOrders = await incrementItemServedQuantity(
          orderId,
          pendingDishIncrementAfterPayment.itemIndex
        );
        setPendingDishIncrementAfterPayment(null);
      }

      // Automatically mark order Done upon payment confirmation if triggered from Mark Done alert
      if (markDoneAfterPaymentId === orderId) {
        setMarkDoneAfterPaymentId(null);
        finalOrders = await updateOrderStatus(orderId, 'completed');
      }

      setOrders(finalOrders);
      const newMetrics = await getDailyMetrics();
      setMetrics(newMetrics);
      onOrdersChanged?.();
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Payment Failed',
        title: 'Payment Update Failed',
        message: err?.message || 'Could not update payment status.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    }
  };

  // WhatsApp Pickup Notification: Option A (Single dish ready alert)
  const handleNotifyDishReady = async (
    order: Order,
    cartItem: CartItem,
    itemIdx: number
  ) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch { }

    const sent = await sendDishReadyNotification(order, cartItem);
    if (sent) {
      try {
        const updatedOrders = await markOrderItemNotified(
          order.id,
          cartItem.id,
          itemIdx
        );
        setOrders(updatedOrders);
        onOrdersChanged?.();
      } catch { }
    }
  };

  // WhatsApp Pickup Notification: Option B & C (Smart Order Ready & Add-on Ready Alert)
  const handleNotifyOrderReady = async (order: Order) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch { }

    const activeItems = order.items.filter(
      (i) => i.status !== 'cancelled' && i.quantity > 0
    );
    const unnotifiedItems = activeItems.filter((i) => !i.notified);

    // If zero unnotified items remain, prompt to resend full notification
    if (unnotifiedItems.length === 0) {
      setConfirmModal({
        visible: true,
        variant: 'forest',
        badgeLabel: 'Order Ready',
        title: 'Order Already Notified',
        message: `A pickup alert was already sent for Token ${order.token}. Would you like to send it again?`,
        primaryLabel: 'Send Again',
        cancelLabel: 'Cancel',
        onPrimaryPress: async () => {
          setConfirmModal(null);
          const sent = await sendOrderReadyNotification(order);
          if (sent) {
            const updatedOrders = await markOrderNotified(order.id);
            setOrders(updatedOrders);
            onOrdersChanged?.();
          }
        },
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    // First time notifying whole order -> Send standard full order message
    if (unnotifiedItems.length === activeItems.length) {
      const sent = await sendOrderReadyNotification(order);
      if (sent) {
        try {
          const updatedOrders = await markOrderNotified(order.id);
          setOrders(updatedOrders);
          onOrdersChanged?.();
        } catch { }
      }
      return;
    }

    // Some items were previously notified and new add-ons were added!
    // Send specific add-on pickup message listing ONLY the newly unnotified items
    const sent = await sendAddonReadyNotification(order, unnotifiedItems);
    if (sent) {
      try {
        const unnotifiedIds = unnotifiedItems.map((i) => i.id);
        const updatedOrders = await markSpecificItemsNotified(order.id, unnotifiedIds);
        setOrders(updatedOrders);
        onOrdersChanged?.();
      } catch { }
    }
  };

  // Save live editing of ticket items & trigger incremental KOT add-on printing
  const handleSaveOrderItems = async (
    orderId: string,
    updatedItems: CartItem[],
    orderNotes?: string,
    shouldPrintKot?: boolean
  ) => {
    try {
      const targetOrder = orders.find((o) => o.id === orderId);

      // Find newly added unprinted add-ons (isAddon === true && !isPrinted)
      const unprintedAddons = updatedItems.filter(
        (i) => i.isAddon && !i.isPrinted && i.status !== 'cancelled' && i.quantity > 0
      );

      let itemsToPersist = updatedItems;

      if (shouldPrintKot && targetOrder) {
        // Dispatched via "Save & Print Update KOT" button
        if (unprintedAddons.length > 0) {
          const nextBatchIndex =
            targetOrder.kotBatches && targetOrder.kotBatches.length > 0
              ? targetOrder.kotBatches.length
              : 1;
          const printed = await printAddonStationKots(
            { ...targetOrder, notes: orderNotes || targetOrder.notes },
            unprintedAddons,
            undefined,
            `Add-on ${nextBatchIndex}`
          );
          if (printed) {
            const nowIso = new Date().toISOString();
            itemsToPersist = updatedItems.map((item) =>
              unprintedAddons.some((addon) => addon.id === item.id)
                ? { ...item, isPrinted: true, printedAt: item.printedAt || nowIso }
                : item
            );
          }
        } else {
          // Print full station KOTs for the updated ticket
          await printStationKots({
            ...targetOrder,
            items: updatedItems,
            notes: orderNotes || targetOrder.notes,
          });
        }
      } else if (unprintedAddons.length > 0 && targetOrder) {
        // Auto-dispatch KOT print for newly added add-on dishes
        const nextBatchIndex =
          targetOrder.kotBatches && targetOrder.kotBatches.length > 0
            ? targetOrder.kotBatches.length
            : 1;
        const printed = await printAddonStationKots(
          { ...targetOrder, notes: orderNotes || targetOrder.notes },
          unprintedAddons,
          undefined,
          `Add-on ${nextBatchIndex}`
        );
        if (printed) {
          const nowIso = new Date().toISOString();
          // Mark newly printed items as isPrinted: true upon dispatching the intent
          itemsToPersist = updatedItems.map((item) =>
            unprintedAddons.some((addon) => addon.id === item.id)
              ? { ...item, isPrinted: true, printedAt: item.printedAt || nowIso }
              : item
          );
        }
      }

      const updated = await updateOrderItems(orderId, itemsToPersist, orderNotes);
      setOrders(updated);
      const newMetrics = await getDailyMetrics();
      setMetrics(newMetrics);
      onOrdersChanged?.();
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Edit Failed',
        title: 'Edit Failed',
        message: err?.message || 'Could not save order changes.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    }
  };

  // Strictly filter to the current calendar day for the shift Timeline
  const todayOrders = useMemo(() => {
    return orders.filter((o) => isOrderFromToday(o.timestamp));
  }, [orders]);

  const activeOrdersCount = useMemo(() => {
    return todayOrders.filter((o) => o.status === 'preparing').length;
  }, [todayOrders]);

  const allTodayOrdersCount = useMemo(() => {
    return todayOrders.length;
  }, [todayOrders]);

  const unpaidOrdersCount = useMemo(() => {
    return todayOrders.filter(isOrderUnpaid).length;
  }, [todayOrders]);

  // Filtered orders by tab ('active' vs 'all' vs 'unpaid') and search query, strictly within today's shift
  // Sorted in FIFO queue order (ascending chronological / token order: #01 first, then #02, #03...)
  const filteredOrders = useMemo(() => {
    let list = todayOrders;

    if (timelineFilter === 'active') {
      list = list.filter((order) => order.status === 'preparing');
    } else if (timelineFilter === 'unpaid') {
      list = list.filter(isOrderUnpaid);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((order) => {
        const tokenMatch = order.token.toLowerCase().includes(q);
        const nameMatch = order.customerName?.toLowerCase().includes(q) || false;
        const phoneMatch = order.customerPhone?.toLowerCase().includes(q) || false;
        const itemMatch = order.items.some((i) =>
          i.name.toLowerCase().includes(q)
        );
        return tokenMatch || nameMatch || phoneMatch || itemMatch;
      });
    }

    // Sort by token / chronological timestamp respecting user's sortOrder ('asc' = oldest first FIFO, 'desc' = newest first)
    const direction = sortOrder === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const timeA = new Date(a.createdAt || a.timestamp).getTime() || 0;
      const timeB = new Date(b.createdAt || b.timestamp).getTime() || 0;
      if (timeA !== timeB) {
        return (timeA - timeB) * direction;
      }
      const tokenA = parseInt(String(a.token || '').replace(/[^0-9]/g, ''), 10);
      const tokenB = parseInt(String(b.token || '').replace(/[^0-9]/g, ''), 10);
      if (!isNaN(tokenA) && !isNaN(tokenB) && tokenA !== tokenB) {
        return (tokenA - tokenB) * direction;
      }
      return a.id.localeCompare(b.id) * direction;
    });
  }, [todayOrders, timelineFilter, searchQuery, sortOrder]);

  const handleClearTodayOrders = () => {
    if (todayOrders.length === 0) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'No Orders',
        title: 'No Shift Orders',
        message: "There are no orders recorded in today's shift.",
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    setConfirmModal({
      visible: true,
      variant: 'danger',
      badgeLabel: 'Clear Shift',
      title: "Reset Today's Shift?",
      message:
        "Delete all of today's shift orders? Past days' order history in Admin will not be affected.",
      primaryLabel: "Yes, Clear Shift",
      cancelLabel: "Keep Orders",
      onPrimaryPress: async () => {
        setConfirmModal(null);
        await clearTodayOrders();
        await loadData();
        onOrdersChanged?.();
      },
      onClose: () => setConfirmModal(null),
    });
  };

  // Order item card renderer
  const renderOrderCard = ({ item }: { item: Order }) => {
    return (
      <OrderTicketCard
        order={item}
        style={isTablet ? styles.tabletOrderCard : undefined}
        onPrint={(ord) => setPrintingOrder(ord)}
        onEdit={(ord) => setEditingOrder(ord)}
        onPayment={(ord) => {
          if (isOrderUnpaid(ord)) {
            setPayingOrderId(ord.id);
          }
        }}
        onMarkDone={() => handleMarkOrderDone(item)}
        onNotifyOrderReady={(ord) => setWhatsAppOrder(ord)}
        onNotifyDishReady={(ord, cartItem, idx) =>
          handleNotifyDishReady(ord, cartItem, idx)
        }
        onIncrementServed={(_, idx) => handleIncrementServed(item, idx)}
        onCancelItem={(_, idx) => handlePromptCancelItem(item, idx)}
      />
    );
  };

  return (
    <View style={styles.container}>
      {/* Brand Header with Logo Asset */}
      <BrandHeader
        subtitle="Shift Order Timeline"
        rightElement={
          todayOrders.length > 0 ? (
            <TouchableOpacity
              onPress={handleClearTodayOrders}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.clearHistoryButton}
              accessibilityLabel="Reset shift orders"
            >
              <Trash2 size={16} color={colors.danger} />
            </TouchableOpacity>
          ) : undefined
        }
      />

      {/* Daily Metrics Summary Card (Collapsible Dropdown - Hidden by default) */}
      <View style={[styles.metricsCard, isTablet && styles.tabletConstrainedContainer]}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={toggleShiftStats}
          style={[
            styles.metricsHeaderRow,
            !isShiftStatsExpanded && styles.metricsHeaderRowCollapsed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Toggle Today's Shift stats"
        >
          <View style={styles.metricsHeaderLeft}>
            <Text style={styles.metricsShiftTitle}>Today&apos;s Shift</Text>
            <Text style={styles.metricsDateText}> • {formatDateClean()}</Text>
          </View>

          <View style={styles.metricsChevronBtn}>
            {isShiftStatsExpanded ? (
              <ChevronUp size={18} color={colors.textSecondary} strokeWidth={2.4} />
            ) : (
              <ChevronDown size={18} color={colors.textSecondary} strokeWidth={2.4} />
            )}
          </View>
        </TouchableOpacity>

        {isShiftStatsExpanded && (
          <View>
            <View style={styles.metricsValuesRow}>
              <View style={styles.metricItem}>
                <Text style={styles.metricLabel}>Total Orders</Text>
                <Text style={styles.metricNumber}>{metrics.totalOrders}</Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricItem}>
                <Text style={styles.metricLabel}>In Kitchen</Text>
                <Text style={[styles.metricNumber, { color: colors.warningText }]}>
                  {metrics.activeOrders}
                </Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricItem}>
                <Text style={styles.metricLabel}>Shift Revenue</Text>
                <Text style={styles.metricNumberHighlight}>
                  ₹{(metrics.totalRevenue || 0).toLocaleString('en-IN')}
                </Text>
              </View>
            </View>

            <View style={styles.metricsHorizontalDivider} />

            <View style={styles.metricsCollectedRow}>
              <View style={styles.metricsCollectedPill}>
                <Text style={styles.metricsCollectedLabel} numberOfLines={1}>
                  UPI
                </Text>
                <Text
                  style={styles.metricsCollectedValue}
                  numberOfLines={1}
                  adjustsFontSizeToFit={true}
                  minimumFontScale={0.8}
                >
                  ₹{(metrics.totalUpiRevenue || 0).toLocaleString('en-IN')}
                </Text>
              </View>

              <View style={styles.metricsCollectedPill}>
                <Text style={styles.metricsCollectedLabel} numberOfLines={1}>
                  Cash
                </Text>
                <Text
                  style={styles.metricsCollectedValue}
                  numberOfLines={1}
                  adjustsFontSizeToFit={true}
                  minimumFontScale={0.8}
                >
                  ₹{(metrics.totalCashRevenue || 0).toLocaleString('en-IN')}
                </Text>
              </View>

              <View style={styles.metricsCollectedPill}>
                <Text style={styles.metricsCollectedLabel} numberOfLines={1}>
                  Refund
                </Text>
                <Text
                  style={styles.metricsCollectedValue}
                  numberOfLines={1}
                  adjustsFontSizeToFit={true}
                  minimumFontScale={0.8}
                >
                  ₹{(metrics.totalRefundRevenue || 0).toLocaleString('en-IN')}
                </Text>
              </View>
            </View>
          </View>
        )}
      </View>

      {/* Top Filter Tabs: "Active Orders" vs "All Orders" vs "Unpaid" (Strictly Current Day) */}
      <View style={[styles.timelineTabsWrapper, isTablet && styles.tabletConstrainedContainer]}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            try {
              Haptics.selectionAsync();
            } catch {
              // Ignore
            }
            setTimelineFilter('active');
          }}
          style={[
            styles.timelineTab,
            timelineFilter === 'active' && styles.timelineTabActive,
          ]}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            style={[
              styles.timelineTabText,
              timelineFilter === 'active' && styles.timelineTabTextActive,
            ]}
          >
            Active ({activeOrdersCount})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            try {
              Haptics.selectionAsync();
            } catch {
              // Ignore
            }
            setTimelineFilter('all');
          }}
          style={[
            styles.timelineTab,
            timelineFilter === 'all' && styles.timelineTabActive,
          ]}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            style={[
              styles.timelineTabText,
              timelineFilter === 'all' && styles.timelineTabTextActive,
            ]}
          >
            All ({allTodayOrdersCount})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            try {
              Haptics.selectionAsync();
            } catch {
              // Ignore
            }
            setTimelineFilter('unpaid');
          }}
          style={[
            styles.timelineTab,
            unpaidOrdersCount > 0 && styles.timelineTabUnpaidHighlight,
            timelineFilter === 'unpaid' &&
            (unpaidOrdersCount > 0
              ? styles.timelineTabUnpaidActive
              : styles.timelineTabActive),
          ]}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            style={[
              styles.timelineTabText,
              unpaidOrdersCount > 0 && styles.timelineTabTextUnpaidHighlight,
              timelineFilter === 'unpaid' &&
              (unpaidOrdersCount > 0
                ? styles.timelineTabTextUnpaidActive
                : styles.timelineTabTextActive),
            ]}
          >
            Unpaid ({unpaidOrdersCount})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Search Bar & Sort Toggle (if today orders exist) */}
      {todayOrders.length > 0 && (
        <View style={[styles.searchContainer, isTablet && styles.tabletConstrainedContainer]}>
          <View style={styles.searchRow}>
            <View style={styles.searchBar}>
              <Search size={16} color={colors.textSecondary} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search by token (#01), name, or dish..."
                placeholderTextColor={colors.textSecondary}
                value={searchQuery}
                onChangeText={setSearchQuery}
                clearButtonMode="while-editing"
              />
            </View>
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => {
                try {
                  Haptics.selectionAsync();
                } catch {
                  // Ignore
                }
                setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
              }}
              style={styles.sortToggleBtn}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={
                sortOrder === 'desc'
                  ? 'Sort orders: newest first'
                  : 'Sort orders: oldest first'
              }
            >
              {sortOrder === 'desc' ? (
                <ArrowDown size={17} color={colors.primaryAccentText} strokeWidth={2.4} />
              ) : (
                <ArrowUp size={17} color={colors.primaryAccentText} strokeWidth={2.4} />
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Orders Timeline */}
      <FlatList
        key={isTablet ? 'tablet-orders' : 'phone-orders'}
        data={filteredOrders}
        keyExtractor={(item) => item.id}
        renderItem={renderOrderCard}
        numColumns={isTablet ? 2 : 1}
        columnWrapperStyle={isTablet ? styles.tabletOrderGridRow : undefined}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primaryAccentText}
            colors={[colors.primary, colors.warning]}
          />
        }
        contentContainerStyle={[
          styles.listContainer,
          isTablet && styles.tabletConstrainedContainer,
          filteredOrders.length === 0 && styles.listContainerEmpty,
        ]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <View style={styles.emptyIconCircle}>
              <Receipt size={36} color={colors.textSecondary} />
            </View>
            <Text style={styles.emptyTitle}>
              {searchQuery
                ? 'No matching orders found'
                : timelineFilter === 'active'
                  ? 'No active orders in kitchen! 🎉'
                  : timelineFilter === 'unpaid'
                    ? 'All shift orders are fully paid! 💳'
                    : 'No orders recorded yet'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {searchQuery
                ? 'Try a different search term or clear the filter.'
                : timelineFilter === 'active'
                  ? 'All taken orders are completed. Tap "All Orders" to view full shift history.'
                  : timelineFilter === 'unpaid'
                    ? 'There are no pending balances or unpaid tickets in today\'s shift.'
                    : 'Orders taken at the POS station will appear here in chronological order.'}
            </Text>

            {!searchQuery &&
              (timelineFilter === 'active' || timelineFilter === 'unpaid') &&
              todayOrders.length > 0 && (
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setTimelineFilter('all')}
                  style={styles.emptyActionButton}
                >
                  <Text style={styles.emptyActionButtonText}>View All Shift Orders</Text>
                </TouchableOpacity>
              )}

            {!searchQuery && todayOrders.length === 0 && onNavigateToPOS && (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={onNavigateToPOS}
                style={styles.emptyActionButton}
              >
                <Sparkles size={16} color={colors.onPrimary} />
                <Text style={styles.emptyActionButtonText}>Take First Order</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />

      {/* Live Order Editing Modal */}
      <EditOrderModal
        visible={!!editingOrder}
        order={editingOrder}
        onClose={() => setEditingOrder(null)}
        onSave={handleSaveOrderItems}
        onCancelOrder={handlePromptCancelFullOrder}
        onRequestRefund={handleEditOrderRequiresRefund}
      />

      {/* Customer Refund Settlement Modal */}
      {!!refundModal && (
        <RefundModal
          visible={refundModal.visible}
          order={refundModal.order}
          refundAmount={refundModal.refundAmount}
          reason={refundModal.reason}
          isFullOrderCancellation={refundModal.isFullOrderCancellation}
          onConfirm={handleConfirmRefund}
          onClose={() => setRefundModal(null)}
        />
      )}

      {/* Payment Processing Modal (UPI / Cash) */}
      <PaymentModal
        key={payingOrder ? `${payingOrder.id}_${payingOrder.balanceDue}_${payingOrder.totalAmount}_${payingOrder.grandTotal}_${payingOrder.upiPaid}_${payingOrder.cashPaid}` : 'closed'}
        visible={!!payingOrder}
        order={payingOrder}
        onClose={() => {
          setMarkDoneAfterPaymentId(null);
          setPendingDishIncrementAfterPayment(null);
          setPayingOrderId(null);
        }}
        onPaymentCompleted={handlePaymentCompleted}
      />

      {/* Print KOTs / Customer Receipt Modal */}
      <PrintOrderModal
        visible={!!printingOrder}
        order={printingOrder}
        onClose={() => setPrintingOrder(null)}
        onOrderUpdated={(updatedOrders) => {
          setOrders(updatedOrders);
          onOrdersChanged?.();
        }}
      />

      {/* WhatsApp Action Modal (Send Bill vs. Order Pickup Message) */}
      <WhatsAppActionModal
        visible={!!whatsAppOrder}
        order={whatsAppOrder}
        onClose={() => setWhatsAppOrder(null)}
        onSendBill={(ord) => {
          void sendWhatsAppBill(ord);
        }}
        onSendPickupMessage={(ord) => {
          void handleNotifyOrderReady(ord);
        }}
      />

      {/* Payment Pending Modal (Rush Safeguard via KojiConfirmModal) */}
      {!!pendingCompletionOrder && (() => {
        const ord = pendingCompletionOrder;
        const cleanToken = ord.token.replace(/^#+/, '');
        const paidAmount = ord.paidAmount || ord.amountPaid || 0;
        const dueAmount = Math.max(0, ord.totalAmount - paidAmount);
        const displayDue = dueAmount > 0 ? dueAmount : ord.totalAmount;

        return (
          <KojiConfirmModal
            visible={true}
            variant="amber"
            badgeLabel="Payment Pending"
            title="Payment Pending"
            message={`Token #${cleanToken} • ${ord.customerName?.trim() || 'Walk-in'} (${ord.orderType || 'Dine-in'}) still has an unpaid balance. Collect payment now or mark done anyway?`}
            heroLabel="DUE BALANCE"
            heroAmount={`₹${displayDue}`}
            primaryLabel="Collect Payment & Complete"
            onPrimaryPress={() => {
              const dishInc = pendingDishIncrement;
              setPendingCompletionOrder(null);
              setPendingDishIncrement(null);
              if (dishInc) {
                setPendingDishIncrementAfterPayment(dishInc);
              }
              setMarkDoneAfterPaymentId(ord.id);
              setPayingOrderId(ord.id);
            }}
            secondaryLabel="✓ Mark Done (Keep Unpaid)"
            onSecondaryPress={async () => {
              const dishInc = pendingDishIncrement;
              setPendingCompletionOrder(null);
              setPendingDishIncrement(null);
              if (dishInc) {
                await incrementItemServedQuantity(dishInc.orderId, dishInc.itemIndex);
              }
              await markOrderDoneAction(ord.id);
            }}
            cancelLabel="Cancel"
            onClose={() => {
              setPendingCompletionOrder(null);
              setPendingDishIncrement(null);
            }}
          />
        );
      })()}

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
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    metricsCard: {
      backgroundColor: colors.surface,
      marginHorizontal: SPACING.lg,
      marginTop: SPACING.xs,
      marginBottom: SPACING.sm,
      borderRadius: 16,
      padding: SPACING.md,
      borderWidth: 1.5,
      borderColor: colors.border,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.08,
      shadowRadius: 5,
      elevation: 3,
    },
    metricsHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: SPACING.sm,
      paddingHorizontal: 2,
    },
    metricsHeaderRowCollapsed: {
      marginBottom: 0,
    },
    metricsHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    metricsChevronBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.chipBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    metricsShiftTitle: {
      fontSize: 15,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    metricsDateText: {
      fontSize: 12,
      color: colors.textSecondary,
      ...FONTS.medium,
    },
    clearHistoryButton: {
      width: 34,
      height: 34,
      borderRadius: 8,
      backgroundColor: colors.dangerBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    metricsValuesRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.chipBg,
      borderRadius: 12,
      paddingVertical: SPACING.sm,
      paddingHorizontal: SPACING.md,
    },
    metricItem: {
      flex: 1,
      alignItems: 'center',
    },
    metricDivider: {
      width: 1,
      height: 32,
      backgroundColor: colors.border,
    },
    metricLabel: {
      fontSize: 11,
      color: colors.textSecondary,
      ...FONTS.medium,
      marginBottom: 2,
    },
    metricNumber: {
      fontSize: 18,
      color: colors.textPrimary,
      ...FONTS.heavy,
    },
    metricNumberHighlight: {
      fontSize: 18,
      color: colors.textPrimary,
      ...FONTS.heavy,
    },
    metricsHorizontalDivider: {
      height: 1,
      backgroundColor: colors.border,
      marginVertical: SPACING.sm,
    },
    metricsCollectedRow: {
      flexDirection: 'row',
      gap: 8,
    },
    metricsCollectedPill: {
      flex: 1,
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.chipBg,
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 6,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 3,
    },
    metricsCollectedLabel: {
      fontSize: 11,
      color: colors.textSecondary,
      ...FONTS.semibold,
      letterSpacing: 0.3,
    },
    metricsCollectedValue: {
      fontSize: 13.5,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    timelineTabsWrapper: {
      flexDirection: 'row',
      paddingHorizontal: SPACING.lg,
      paddingVertical: 6,
      gap: 6,
    },
    timelineTab: {
      flex: 1,
      paddingVertical: 9,
      paddingHorizontal: 4,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
    },
    timelineTabActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.15,
      shadowRadius: 3,
      elevation: 2,
    },
    timelineTabUnpaidHighlight: {
      backgroundColor: colors.warningBg,
      borderColor: colors.warning,
    },
    timelineTabUnpaidActive: {
      backgroundColor: colors.warning,
      borderColor: colors.warning,
      shadowColor: colors.warning,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.2,
      shadowRadius: 3,
      elevation: 2,
    },
    timelineTabText: {
      fontSize: 11.5,
      color: colors.primaryAccentText,
      ...FONTS.semibold,
    },
    timelineTabTextActive: {
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    timelineTabTextUnpaidHighlight: {
      color: colors.warningText,
      ...FONTS.bold,
    },
    timelineTabTextUnpaidActive: {
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    searchContainer: {
      paddingHorizontal: SPACING.lg,
      marginBottom: SPACING.sm,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    searchBar: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.inputBg,
      borderRadius: 12,
      borderWidth: 1.2,
      borderColor: colors.border,
      paddingHorizontal: SPACING.md,
      height: 40,
    },
    sortToggleBtn: {
      width: 40,
      height: 40,
      borderRadius: 12,
      borderWidth: 1.2,
      borderColor: colors.border,
      backgroundColor: colors.inputBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    searchInput: {
      flex: 1,
      fontSize: 13,
      color: colors.textPrimary,
      marginLeft: SPACING.sm,
      ...FONTS.regular,
    },
    listContainer: {
      paddingHorizontal: SPACING.lg,
      paddingBottom: SPACING.xxxl,
    },
    listContainerEmpty: {
      flexGrow: 1,
      justifyContent: 'center',
    },
  orderCard: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: SPACING.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  orderCardActive: {
    borderColor: colors.amberBorder,
    backgroundColor: colors.surfaceElevated,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timeWrapper: {
    justifyContent: 'center',
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timeText: {
    fontSize: 13,
    color: colors.textSecondary,
    ...FONTS.semibold,
  },
  dateText: {
    fontSize: 11,
    color: colors.textSecondary,
    ...FONTS.regular,
  },
  cardHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  printCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.chipBg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 8,
  },
  printCardBtnText: {
    fontSize: 11.5,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  amountCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  amountSubDueText: {
    fontSize: 10,
    color: colors.warningText,
    ...FONTS.bold,
    marginTop: -2,
  },
  amountText: {
    fontSize: 18,
    color: colors.primaryAccentText,
    ...FONTS.heavy,
  },
  statusBarRow: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  actionBarGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: '100%',
  },
  actionBtnEdit: {
    height: 36,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: colors.chipBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
  },
  actionBtnEditText: {
    fontSize: 12,
    color: colors.textPrimary,
    ...FONTS.semibold,
  },
  actionBtnPayment: {
    height: 36,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    borderWidth: 1.2,
    borderRadius: 8,
  },
  actionBtnPaymentText: {
    fontSize: 12,
    ...FONTS.bold,
  },
  paymentPillCompleted: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  paymentPillPending: {
    backgroundColor: colors.warningBg,
    borderColor: colors.amberBorder,
  },
  paymentPillPartial: {
    backgroundColor: colors.warningBg,
    borderColor: colors.amberBorder,
  },
  paymentPillTextCompleted: {
    color: colors.primaryAccentText,
  },
  paymentPillTextPending: {
    color: colors.warningText,
  },
  paymentPillTextPartial: {
    color: colors.warningText,
  },
  actionBtnDone: {
    height: 36,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: colors.primary,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  actionBtnDoneText: {
    fontSize: 12,
    color: colors.onPrimary,
    ...FONTS.bold,
  },
  actionBtnCompletedBadge: {
    height: 36,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: colors.successBg,
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 8,
  },
  actionBtnCompletedText: {
    fontSize: 12,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  customerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  customerInfoGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    flex: 1,
  },
  notifyOrderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.success,
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 12,
  },
  notifyOrderPillNotified: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  notifyOrderPillText: {
    fontSize: 10.5,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  notifyOrderPillTextNotified: {
    fontSize: 10.5,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  customerDetail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  customerDetailText: {
    fontSize: 12,
    color: colors.textPrimary,
    ...FONTS.medium,
  },
  itemsContainer: {
    paddingTop: SPACING.sm,
    paddingBottom: 2,
  },
  addonDividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 8,
    paddingHorizontal: 2,
  },
  addonDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  addonPill: {
    backgroundColor: colors.warningBg,
    borderColor: colors.amberBorder,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginHorizontal: 8,
  },
  addonPillText: {
    fontSize: 10,
    color: colors.warningText,
    ...FONTS.bold,
    letterSpacing: 0.3,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  itemRowCancelled: {
    opacity: 0.45,
  },
  itemLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginRight: 8,
  },
  multiplierText: {
    width: 22,
    fontSize: 12.5,
    color: colors.warningText,
    ...FONTS.heavy,
  },
  itemNameText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.textPrimary,
    ...FONTS.medium,
  },
  textLineThrough: {
    textDecorationLine: 'line-through',
    color: colors.textSecondary,
  },
  itemRightActions: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  itemStatusButtonGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  itemWhatsappBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  itemWhatsappBtnNotified: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  itemProgressBtn: {
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  itemProgressText: {
    fontSize: 10.5,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  itemCancelActionBtn: {
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
    borderWidth: 1,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
  },
  itemCancelActionText: {
    fontSize: 10,
    color: colors.danger,
    ...FONTS.bold,
  },
  itemDoneBadge: {
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: colors.successBg,
    borderColor: colors.success,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  itemDoneBadgeText: {
    fontSize: 10.5,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  itemCancelledBadge: {
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  itemCancelledBadgeText: {
    fontSize: 10,
    color: colors.danger,
    ...FONTS.bold,
  },
  notesCallout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.warningBg,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: SPACING.sm,
    borderWidth: 1,
    borderColor: colors.amberBorder,
  },
  noteIcon: {
    marginRight: 6,
    marginTop: 2,
  },
  notesText: {
    fontSize: 12,
    color: colors.warningText,
    ...FONTS.regular,
    flex: 1,
    fontStyle: 'italic',
  },
    emptyState: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: SPACING.xxxl,
      paddingHorizontal: SPACING.xl,
    },
    emptyIconCircle: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: colors.chipBg,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: SPACING.md,
    },
    emptyTitle: {
      fontSize: 16,
      color: colors.textPrimary,
      ...FONTS.bold,
      marginBottom: SPACING.xs,
      textAlign: 'center',
    },
    emptySubtitle: {
      fontSize: 13,
      color: colors.textSecondary,
      ...FONTS.regular,
      textAlign: 'center',
      lineHeight: 18,
      maxWidth: 280,
    },
    emptyActionButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primary,
      paddingHorizontal: 18,
      paddingVertical: 10,
      borderRadius: 12,
      marginTop: SPACING.lg,
    },
    emptyActionButtonText: {
      fontSize: 13,
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    tabletOrderGridRow: {
      gap: 12,
      alignItems: 'flex-start',
    },
    tabletOrderCard: {
      flex: 1,
      maxWidth: '49%',
      marginBottom: 12,
    },
    tabletConstrainedContainer: {
      maxWidth: 960,
      width: '100%',
      alignSelf: 'center',
    },
  });
