import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import {
  CartItem,
  DailyMetrics,
  ExpressDrinkCounts,
  ItemStatus,
  KotBatch,
  Order,
  OrderDiscountInput,
  OrderInput,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  SaveExpressDrinkSaleOptions,
} from '../../types';
import { getOrderKotBatches, isOrderSettledPaid } from '../orderMerge';
import { syncOrderDeletesToSupabase, syncOrderToSupabase } from '../supabaseSyncService';
import { isOrderFromToday } from './helpers';
import {
  dbClearAllOrders,
  dbDeleteOrders,
  dbGetAllOrders,
  dbReplaceAllOrders,
  dbUpsertOrder,
} from './database';
import {
  calculateTodayToken,
  getOrderAmountPaid,
  getOrderCashPaid,
  getOrderUpiPaid,
  isOrderFullyPaid,
  recalculateOrderTotal,
} from './orderMath';
import { checkAndHandleDailyRollover } from './settingsRepo';

// ==========================================
// ORDER PERSISTENCE & ACTIONS
// ==========================================

const normalizeOrder = (order: any): Order => {
  const normalizedItems: CartItem[] = Array.isArray(order.items)
    ? order.items.map((i: any) => {
      const qty = i.quantity || 1;
      const status = i.status || 'pending';
      let servedQty = 0;
      if (typeof i.servedQuantity === 'number') {
        servedQty = i.servedQuantity;
      } else if (status === 'completed') {
        servedQty = qty;
      }
      return {
        ...i,
        quantity: qty,
        servedQuantity: servedQty,
        status,
      };
    })
    : [];

  const normalizedStatus: OrderStatus = (() => {
    const s = String(order.status || 'preparing').trim().toLowerCase();
    if (s === 'cancelled') return 'Cancelled';
    if (
      s === 'completed' ||
      s === 'delivered' ||
      s === 'served' ||
      s === 'ready' ||
      Boolean(order.completedAt)
    ) {
      return 'completed';
    }
    return 'preparing';
  })();

  const settledByLegacy = isOrderSettledPaid({
    ...order,
    status: normalizedStatus,
  });

  let payments: PaymentRecord[] | undefined = Array.isArray(order.payments)
    ? order.payments
    : undefined;

  if (!payments && settledByLegacy && order.paymentMethod) {
    const m = order.paymentMethod.includes('Cash') && order.paymentMethod.includes('UPI')
      ? 'UPI'
      : order.paymentMethod === 'Cash'
        ? 'Cash'
        : 'UPI';
    payments = [
      {
        method: m,
        amount: order.amountPaid || order.totalAmount || recalculateOrderTotal(normalizedItems),
        paidAt: order.timestamp,
      },
    ];
  }

  const rawSubtotal = typeof order.subtotal === 'number'
    ? order.subtotal
    : recalculateOrderTotal(normalizedItems);
  const discount = Math.min(rawSubtotal, Math.max(0, order.discount || 0));
  const subtotal = rawSubtotal;
  const totalAmount = typeof order.totalAmount === 'number' && order.totalAmount > 0
    ? order.totalAmount
    : Math.max(0, subtotal - discount);

  const rawAmountPaid = typeof order.paidAmount === 'number' && order.paidAmount > 0
    ? order.paidAmount
    : (typeof order.amountPaid === 'number' && order.amountPaid > 0
      ? order.amountPaid
      : (settledByLegacy ? totalAmount : 0));

  const amountPaid = Math.max(0, rawAmountPaid);
  const balanceDue = settledByLegacy && amountPaid >= totalAmount
    ? 0
    : typeof order.balanceDue === 'number'
      ? Math.max(0, order.balanceDue)
      : Math.max(0, totalAmount - amountPaid);

  const isPaid = settledByLegacy && balanceDue === 0
    ? true
    : typeof order.isPaid === 'boolean'
      ? order.isPaid
      : false;

  const upiPaid = typeof order.upiPaid === 'number' && !isNaN(order.upiPaid)
    ? Math.max(0, order.upiPaid)
    : (Array.isArray(payments)
      ? payments.filter((p) => p.method === 'UPI').reduce((s, p) => s + (p.amount || 0), 0)
      : (order.paymentMethod === 'UPI' && settledByLegacy ? totalAmount : 0));

  const cashPaid = typeof order.cashPaid === 'number' && !isNaN(order.cashPaid)
    ? Math.max(0, order.cashPaid)
    : (Array.isArray(payments)
      ? payments.filter((p) => p.method === 'Cash').reduce((s, p) => s + (p.amount || 0), 0)
      : (order.paymentMethod === 'Cash' && settledByLegacy ? totalAmount : 0));

  const paymentStatus: PaymentStatus = settledByLegacy && balanceDue === 0
    ? 'Paid'
    : order.paymentStatus || (balanceDue === 0 && amountPaid > 0 ? 'Paid' : 'Unpaid');

  return {
    ...order,
    items: normalizedItems,
    payments,
    upiPaid,
    cashPaid,
    refundedUpi: typeof order.refundedUpi === 'number' ? Math.max(0, order.refundedUpi) : 0,
    refundedCash: typeof order.refundedCash === 'number' ? Math.max(0, order.refundedCash) : 0,
    cancelReason: order.cancelReason || undefined,
    orderType:
      order.orderType === 'Take Away' || order.orderType === 'Parcel'
        ? 'Parcel'
        : order.orderType || 'Dine-in',
    discountPercent: typeof order.discountPercent === 'number' ? order.discountPercent : undefined,
    status: normalizedStatus,
    paymentStatus,
    subtotal,
    discount,
    totalAmount,
    amountPaid,
    paidAmount: amountPaid,
    balanceDue,
    isPaid,
  };
};

const LEGACY_BACKFILL_FLAG_KEY = '@koji_legacy_payment_backfill_v1';
let legacyBackfillPromise: Promise<number> | null = null;

/**
 * One-time / startup backfill: normalizes any historical completed orders whose stored
 * `status` or `paymentStatus` stayed `'pending'` / `'Pending'` without modifying totals or timestamps.
 */
export const runLegacyOrderPaymentBackfill = async (): Promise<number> => {
  if (legacyBackfillPromise) {
    return legacyBackfillPromise;
  }

  legacyBackfillPromise = (async () => {
    try {
      const alreadyDone = await AsyncStorage.getItem(LEGACY_BACKFILL_FLAG_KEY);
      if (alreadyDone === 'true') {
        return 0;
      }

      const rawList = await dbGetAllOrders();
      if (!Array.isArray(rawList) || rawList.length === 0) {
        await AsyncStorage.setItem(LEGACY_BACKFILL_FLAG_KEY, 'true');
        return 0;
      }

      const changedOrders: Order[] = [];
      const normalizedList: Order[] = rawList.map((rawOrder: any) => {
        const normalized = normalizeOrder(rawOrder);
        const rawPs = String(rawOrder?.paymentStatus || '').trim().toLowerCase();
        const rawStatus = String(rawOrder?.status || '').trim().toLowerCase();

        const needsBackfill =
          normalized.status === 'completed' &&
          (rawStatus === 'pending' ||
            rawPs === 'pending' ||
            (!rawOrder?.paymentStatus && normalized.paymentStatus === 'Paid') ||
            (normalized.isPaid && rawOrder?.isPaid !== true));

        if (needsBackfill) {
          changedOrders.push(normalized);
        }
        return normalized;
      });

      if (changedOrders.length > 0) {
        await dbReplaceAllOrders(normalizedList);
        for (const updatedOrder of changedOrders) {
          void syncOrderToSupabase(updatedOrder);
        }
      }

      await AsyncStorage.setItem(LEGACY_BACKFILL_FLAG_KEY, 'true');
      return changedOrders.length;
    } catch (err) {
      console.warn('[Kōji Storage] Legacy order backfill failed:', err);
      return 0;
    } finally {
      legacyBackfillPromise = null;
    }
  })();

  return legacyBackfillPromise;
};

export const getOrders = async (): Promise<Order[]> => {
  try {
    const rows = await dbGetAllOrders();
    if (Array.isArray(rows)) {
      return rows.map(normalizeOrder);
    }
    return [];
  } catch (error) {
    console.warn('[Kōji Storage] Failed to read cached orders:', error);
    return [];
  }
};

export const saveOrder = async (orderData: OrderInput): Promise<Order> => {
  await checkAndHandleDailyRollover();
  const existingOrders = await getOrders();
  const token = calculateTodayToken(existingOrders);

  // Ensure each item has status: 'pending', servedQuantity: 0, and isPrinted tracking
  const itemsWithStatus: CartItem[] = orderData.items.map((i) => ({
    ...i,
    status: i.status || 'pending',
    servedQuantity: 0,
    isPrinted: Boolean(i.isPrinted),
    printedAt: i.printedAt,
  }));

  const rawSubtotal = recalculateOrderTotal(itemsWithStatus);
  const subtotal = typeof orderData.subtotal === 'number' ? orderData.subtotal : rawSubtotal;
  const discount = Math.min(subtotal, Math.max(0, orderData.discount || 0));
  const totalAmount = typeof orderData.totalAmount === 'number'
    ? orderData.totalAmount
    : Math.max(0, subtotal - discount);

  const isPaid =
    orderData.paymentStatus === 'Completed' ||
    orderData.paymentStatus === 'Paid' ||
    orderData.isPaid === true;
  const isSplit = orderData.paymentMethod === 'Split';
  let upiPaid = typeof orderData.upiPaid === 'number' ? orderData.upiPaid : 0;
  let cashPaid = typeof orderData.cashPaid === 'number' ? orderData.cashPaid : 0;

  if (isPaid) {
    if (orderData.paymentMethod === 'UPI') {
      upiPaid = totalAmount;
      cashPaid = 0;
    } else if (orderData.paymentMethod === 'Cash') {
      cashPaid = totalAmount;
      upiPaid = 0;
    } else if (isSplit) {
      upiPaid = Math.max(0, orderData.upiPaid || 0);
      cashPaid = Math.max(0, orderData.cashPaid || 0);
    }
  }

  const amountPaid = isPaid
    ? totalAmount
    : (upiPaid + cashPaid > 0 ? upiPaid + cashPaid : (orderData.amountPaid ?? orderData.paidAmount ?? 0));
  const balanceDue = Math.max(0, totalAmount - amountPaid);
  const paymentStatus: PaymentStatus =
    balanceDue <= 0 && isPaid
      ? (orderData.paymentStatus === 'Paid' ? 'Paid' : 'Completed')
      : amountPaid > 0
        ? 'Partial'
        : 'Unpaid';

  const payments: PaymentRecord[] = [];
  if (isPaid && orderData.paymentMethod) {
    if (orderData.paymentMethod === 'Split') {
      if (upiPaid > 0) {
        payments.push({
          method: 'UPI',
          amount: upiPaid,
          paidAt: new Date().toISOString(),
        });
      }
      if (cashPaid > 0) {
        payments.push({
          method: 'Cash',
          amount: cashPaid,
          paidAt: new Date().toISOString(),
        });
      }
    } else {
      const method = orderData.paymentMethod === 'Cash' ? 'Cash' : 'UPI';
      payments.push({
        method,
        amount: totalAmount,
        paidAt: new Date().toISOString(),
      });
    }
  }

  const rawOrderType = orderData.orderType;
  const orderType: OrderType =
    rawOrderType === 'Take Away' || rawOrderType === 'Parcel'
      ? 'Parcel'
      : rawOrderType === 'Car'
        ? 'Car'
        : 'Dine-in';

  const nowIso = new Date().toISOString();
  const initialBatch: KotBatch = {
    batchIndex: 0,
    label: 'Initial',
    items: itemsWithStatus.map((i) => ({ ...i })),
    createdAt: nowIso,
    isPrinted: false,
  };
  const newOrder: Order = {
    ...orderData,
    orderType,
    subtotal,
    discount,
    items: itemsWithStatus,
    kotBatches: orderData.kotBatches ?? [initialBatch],
    grandTotal: totalAmount,
    totalAmount,
    amountPaid,
    paidAmount: amountPaid,
    balanceDue,
    isPaid: (paymentStatus === 'Paid' || paymentStatus === 'Completed') && balanceDue === 0,
    upiPaid,
    cashPaid,
    id: `koji_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    token,
    timestamp: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    status: orderData.status || 'preparing',
    paymentStatus,
    paymentMethod: orderData.paymentMethod || undefined,
    payments: payments.length > 0 ? payments : undefined,
  };

  void existingOrders;
  await dbUpsertOrder(newOrder);
  void syncOrderToSupabase(newOrder);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Ignore
  }

  return newOrder;
};

/**
 * Saves a fast grab-and-go express drink sale (Water Bottle, Diet Coke, or any Quick Drinks item).
 * Completed immediately with 100% accurate shift revenue and dish tally accounting,
 * without consuming a sequential kitchen token or printing a KOT.
 */
export const saveExpressDrinkSale = async (
  options: SaveExpressDrinkSaleOptions
): Promise<Order> => {
  const {
    items: inputItems,
    waterQty = 0,
    dietCokeQty = 0,
    waterPrice = 20,
    dietCokePrice = 40,
    paymentMethod,
    upiAmount,
    cashAmount,
  } = options;

  const items: CartItem[] = [];

  if (inputItems && inputItems.length > 0) {
    for (const it of inputItems) {
      if (it.qty > 0) {
        items.push({
          id: it.id || `drink-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          name: it.name,
          price: it.price,
          quantity: it.qty,
          category: it.category || 'Quick Drinks',
          isVeg: it.isVeg !== undefined ? it.isVeg : true,
          status: 'completed',
          servedQuantity: it.qty,
          isPrinted: true,
        });
      }
    }
  } else {
    // Legacy fallback for waterQty / dietCokeQty
    if (waterQty > 0) {
      items.push({
        id: 'mocktail-3',
        name: 'Water Bottle',
        price: waterPrice,
        quantity: waterQty,
        category: 'Mocktail',
        isVeg: true,
        status: 'completed',
        servedQuantity: waterQty,
        isPrinted: true,
      });
    }
    if (dietCokeQty > 0) {
      items.push({
        id: 'mocktail-2',
        name: 'Diet Coke',
        price: dietCokePrice,
        quantity: dietCokeQty,
        category: 'Mocktail',
        isVeg: true,
        status: 'completed',
        servedQuantity: dietCokeQty,
        isPrinted: true,
      });
    }
  }

  if (items.length === 0) {
    throw new Error('Please select at least one drink to complete sale.');
  }

  await checkAndHandleDailyRollover();
  const existingOrders = await getOrders();

  const totalAmount = items.reduce((sum, item) => sum + item.price * item.quantity, 0);

  let upiPaid = 0;
  let cashPaid = 0;
  if (paymentMethod === 'Cash') {
    cashPaid = totalAmount;
  } else if (paymentMethod === 'UPI') {
    upiPaid = totalAmount;
  } else if (paymentMethod === 'Split') {
    upiPaid = Math.max(0, upiAmount || 0);
    cashPaid = Math.max(0, cashAmount || 0);
  }

  const payments: PaymentRecord[] = [];
  const nowIso = new Date().toISOString();
  if (upiPaid > 0) {
    payments.push({
      method: 'UPI',
      amount: upiPaid,
      paidAt: nowIso,
    });
  }
  if (cashPaid > 0) {
    payments.push({
      method: 'Cash',
      amount: cashPaid,
      paidAt: nowIso,
    });
  }

  const newOrder: Order = {
    id: `koji_drink_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    token: 'QD',
    timestamp: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    completedAt: nowIso,
    status: 'completed',
    customerName: 'Quick Drink',
    orderType: 'Take Away',
    items,
    subtotal: totalAmount,
    totalAmount,
    grandTotal: totalAmount,
    amountPaid: totalAmount,
    paidAmount: totalAmount,
    balanceDue: 0,
    isPaid: true,
    paymentMethod,
    paymentStatus: 'Paid',
    upiPaid,
    cashPaid,
    payments: payments.length > 0 ? payments : undefined,
    isExpressDrink: true,
  };

  void existingOrders;
  await dbUpsertOrder(newOrder);
  void syncOrderToSupabase(newOrder);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Ignore
  }

  return newOrder;
};

/**
 * Calculates how many Water Bottles, Diet Cokes, and Total Quick Drinks have been sold across today's shift.
 */
export const getTodayShiftDrinkCounts = async (): Promise<ExpressDrinkCounts> => {
  const orders = await getOrders();
  const todayOrders = orders.filter((o) => isOrderFromToday(o.timestamp));
  let waterCount = 0;
  let dietCokeCount = 0;
  let totalCount = 0;

  for (const order of todayOrders) {
    if ((order as any).status === 'cancelled' || order.status === 'Cancelled') continue;
    if (!Array.isArray(order.items)) continue;
    for (const item of order.items) {
      if (item.status === 'cancelled') continue;
      const name = item.name ? item.name.toLowerCase() : '';
      const cat = item.category ? item.category.trim().toLowerCase() : '';
      const qty = typeof item.quantity === 'number' ? item.quantity : 1;

      const isWater = name.includes('water');
      const isCoke = name.includes('coke') || name.includes('diet');
      const isQuickDrink = cat === 'quick drinks' || isWater || isCoke;

      if (isWater) {
        waterCount += qty;
      } else if (isCoke) {
        dietCokeCount += qty;
      }
      if (isQuickDrink || order.isExpressDrink) {
        totalCount += qty;
      }
    }
  }

  return {
    waterCount,
    dietCokeCount,
    totalDrinkCount: Math.max(totalCount, waterCount + dietCokeCount),
  };
};

/**
 * Calculates today's shift sold count for each drink item (keyed by itemId and lowercase item name).
 * Checks all active/completed non-cancelled orders from today (both Express QD orders and regular tickets).
 */
export const getTodayShiftDrinkItemCounts = async (): Promise<Record<string, number>> => {
  const orders = await getOrders();
  const todayOrders = orders.filter((o) => isOrderFromToday(o.timestamp));
  const counts: Record<string, number> = {};

  for (const order of todayOrders) {
    if ((order as any).status === 'cancelled' || order.status === 'Cancelled') continue;
    if (!Array.isArray(order.items)) continue;
    for (const item of order.items) {
      if (item.status === 'cancelled') continue;
      const qty = typeof item.quantity === 'number' ? item.quantity : 1;
      if (item.id) {
        counts[item.id] = (counts[item.id] || 0) + qty;
      }
      if (item.name) {
        const cleanName = item.name.trim().toLowerCase();
        counts[cleanName] = (counts[cleanName] || 0) + qty;
      }
    }
  }

  return counts;
};

const persistUpdatedOrderAndSync = async (
  updatedOrders: Order[],
  changedOrderId: string
): Promise<void> => {
  const changed = updatedOrders.find((o) => o.id === changedOrderId);
  if (changed) {
    await dbUpsertOrder(changed);
    void syncOrderToSupabase(changed);
  }
};

export const updateOrderStatus = async (
  orderId: string,
  status: OrderStatus
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const isCompleted = status === 'completed';
      const updatedItems = isCompleted
        ? order.items.map((i) =>
          i.status === 'cancelled'
            ? i
            : { ...i, status: 'completed' as ItemStatus, servedQuantity: i.quantity }
        )
        : order.items;

      const settled = isOrderSettledPaid({ ...order, status });
      const total = Math.max(0, order.grandTotal ?? order.totalAmount ?? 0);
      const currentPaid = getOrderAmountPaid(order);
      const nextPaid = settled ? Math.max(total, currentPaid) : currentPaid;

      return {
        ...order,
        items: updatedItems,
        status,
        completedAt: isCompleted ? order.completedAt || nowIso : undefined,
        paymentStatus: settled ? ('Paid' as PaymentStatus) : order.paymentStatus,
        isPaid: settled ? true : order.isPaid,
        amountPaid: settled ? nextPaid : order.amountPaid,
        paidAmount: settled ? nextPaid : order.paidAmount,
        balanceDue: settled ? 0 : order.balanceDue,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Fallback
  }

  return updatedOrders;
};

/**
 * Updates a specific item's status within an order (Done or Cancel)
 * and automatically recalculates the active bill total.
 */
export const updateOrderItemStatus = async (
  orderId: string,
  itemIndex: number,
  itemStatus: ItemStatus
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const newItems = [...order.items];
      if (newItems[itemIndex]) {
        const currentItem = newItems[itemIndex];
        newItems[itemIndex] = {
          ...currentItem,
          status: itemStatus,
          servedQuantity: itemStatus === 'completed' ? currentItem.quantity : currentItem.servedQuantity,
        };
      }
      const rawSubtotal = recalculateOrderTotal(newItems);
      const discount = Math.min(rawSubtotal, Math.max(0, order.discount || 0));
      const newTotal = Math.max(0, rawSubtotal - discount);
      const currentPaid = getOrderAmountPaid(order);
      const balanceDue = Math.max(0, newTotal - currentPaid);
      let newPaymentStatus: PaymentStatus = 'Unpaid';
      if (currentPaid === 0 && !isOrderSettledPaid(order)) {
        newPaymentStatus = 'Unpaid';
      } else if (currentPaid > 0 && balanceDue > 0) {
        newPaymentStatus = 'Partial';
      } else {
        newPaymentStatus = 'Paid';
      }

      const nonCancelled = newItems.filter((i) => i.status !== 'cancelled');
      const allCompleted =
        nonCancelled.length > 0 &&
        nonCancelled.every((i) => i.status === 'completed');
      const shouldAutoComplete = allCompleted && balanceDue <= 0;

      return {
        ...order,
        items: newItems,
        totalAmount: newTotal,
        amountPaid: currentPaid,
        paidAmount: currentPaid,
        balanceDue,
        isPaid: newPaymentStatus === 'Paid' && balanceDue === 0,
        paymentStatus: newPaymentStatus,
        status: shouldAutoComplete ? 'completed' : order.status,
        completedAt: shouldAutoComplete
          ? order.completedAt || nowIso
          : order.completedAt,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Fallback
  }

  return updatedOrders;
};

/**
 * Increments the served quantity of an item by 1 (e.g., 0/3 -> 1/3 -> 2/3 -> 3/3 Done).
 * When servedQuantity reaches quantity, marks item completed.
 * When all items in order are completed, marks order completed.
 */
export const incrementItemServedQuantity = async (
  orderId: string,
  itemIndex: number
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const newItems = [...order.items];
      const targetItem = newItems[itemIndex];
      if (!targetItem || targetItem.status === 'cancelled') {
        return order;
      }

      const totalQty = targetItem.quantity || 1;
      const currentServed = typeof targetItem.servedQuantity === 'number'
        ? targetItem.servedQuantity
        : (targetItem.status === 'completed' ? totalQty : 0);

      const nextServed = Math.min(totalQty, currentServed + 1);
      const isCompleted = nextServed >= totalQty;

      newItems[itemIndex] = {
        ...targetItem,
        servedQuantity: nextServed,
        status: isCompleted ? 'completed' : 'pending',
      };

      const rawSubtotal = recalculateOrderTotal(newItems);
      const discount = Math.min(rawSubtotal, Math.max(0, order.discount || 0));
      const newTotal = Math.max(0, rawSubtotal - discount);
      const currentPaid = getOrderAmountPaid(order);
      const balanceDue = Math.max(0, newTotal - currentPaid);
      let newPaymentStatus: PaymentStatus = 'Unpaid';
      if (currentPaid === 0 && !isOrderSettledPaid(order)) {
        newPaymentStatus = 'Unpaid';
      } else if (currentPaid > 0 && balanceDue > 0) {
        newPaymentStatus = 'Partial';
      } else {
        newPaymentStatus = 'Paid';
      }

      const nonCancelled = newItems.filter((i) => i.status !== 'cancelled');
      const allCompleted =
        nonCancelled.length > 0 &&
        nonCancelled.every((i) => i.status === 'completed');
      const shouldAutoComplete = allCompleted && balanceDue <= 0;

      return {
        ...order,
        items: newItems,
        totalAmount: newTotal,
        amountPaid: currentPaid,
        paidAmount: currentPaid,
        balanceDue,
        isPaid: newPaymentStatus === 'Paid' && balanceDue === 0,
        paymentStatus: newPaymentStatus,
        status: shouldAutoComplete ? 'completed' : order.status,
        completedAt: shouldAutoComplete
          ? order.completedAt || nowIso
          : order.completedAt,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    // Fallback
  }

  return updatedOrders;
};

/**
 * Allows staff in Order History to toggle an order between Paid and Pending/Unpaid
 * and immediately syncs the change to AsyncStorage + Supabase.
 */
export const toggleOrderPaymentStatus = async (
  orderId: string,
  markPaid: boolean,
  paymentMethod?: 'Cash' | 'UPI'
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();

  const updatedOrders = existingOrders.map((order) => {
    if (order.id !== orderId) return order;

    const total = Math.max(0, order.grandTotal ?? order.totalAmount ?? 0);

    if (markPaid) {
      const chosenMethod: 'Cash' | 'UPI' =
        paymentMethod || (order.paymentMethod === 'UPI' ? 'UPI' : 'Cash');
      const upiPaid = chosenMethod === 'UPI' ? total : 0;
      const cashPaid = chosenMethod === 'Cash' ? total : 0;
      const existingPayments = Array.isArray(order.payments) && order.payments.length > 0
        ? order.payments
        : [{ method: chosenMethod, amount: total, paidAt: nowIso }];

      return {
        ...order,
        status: 'completed' as OrderStatus,
        completedAt: order.completedAt || nowIso,
        paymentStatus: 'Paid' as PaymentStatus,
        isPaid: true,
        paymentMethod: order.paymentMethod || chosenMethod,
        upiPaid: (order.upiPaid || 0) + (order.cashPaid || 0) > 0 ? order.upiPaid : upiPaid,
        cashPaid: (order.upiPaid || 0) + (order.cashPaid || 0) > 0 ? order.cashPaid : cashPaid,
        amountPaid: total,
        paidAmount: total,
        balanceDue: 0,
        payments: existingPayments,
        updatedAt: nowIso,
      };
    }

    return {
      ...order,
      paymentStatus: 'Unpaid' as PaymentStatus,
      isPaid: false,
      paymentMethod: undefined,
      upiPaid: 0,
      cashPaid: 0,
      amountPaid: 0,
      paidAmount: 0,
      balanceDue: total,
      payments: undefined,
      updatedAt: nowIso,
    };
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Fallback
  }

  return updatedOrders;
};

export interface SplitPaymentInput {
  upiPaid: number;
  cashPaid: number;
}

/**
 * Updates the payment status and payment method of an order.
 * Supports split payment tracking (e.g. initial UPI + add-on Cash or arbitrary custom split).
 */
export const updateOrderPayment = async (
  orderId: string,
  paymentMethod: PaymentMethod,
  payAmount?: number,
  splitDetails?: SplitPaymentInput,
  discountDetails?: OrderDiscountInput
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      // 1. Calculate active (non-cancelled) items subtotal
      const activeItems = (order.items || []).filter((item) => item.status !== 'cancelled' && !(item as any).isCancelled);
      const calculatedSubtotal = activeItems.reduce(
        (sum, item) => sum + (item.price || 0) * (item.quantity || 0),
        0
      );
      const subtotal = discountDetails?.subtotal !== undefined
        ? discountDetails.subtotal
        : (calculatedSubtotal > 0 ? calculatedSubtotal : (order.subtotal || order.totalAmount || 0));

      const hasDiscountUpdate = discountDetails !== undefined;
      const discount = hasDiscountUpdate
        ? discountDetails.discount
        : (typeof order.discount === 'number' ? order.discount : 0);
      const discountPercent = hasDiscountUpdate
        ? discountDetails.discountPercent
        : order.discountPercent;

      const grandTotal = Math.max(0, subtotal - discount);

      const prevUpi = getOrderUpiPaid(order);
      const prevCash = getOrderCashPaid(order);
      const prevPaid = prevUpi + prevCash;
      const currentDue = Math.max(0, grandTotal - prevPaid);

      let newUpi = prevUpi;
      let newCash = prevCash;

      if (splitDetails) {
        // Accumulate new split payment amounts on top of existing payments (DO NOT overwrite)
        const enteredUpi = Math.max(0, splitDetails.upiPaid || 0);
        const enteredCash = Math.max(0, splitDetails.cashPaid || 0);
        newUpi = prevUpi + enteredUpi;
        newCash = prevCash + enteredCash;
      } else {
        const amountPaying =
          typeof payAmount === 'number' && payAmount >= 0
            ? Math.min(payAmount, currentDue > 0 ? currentDue : grandTotal)
            : currentDue > 0
              ? currentDue
              : grandTotal;

        if (paymentMethod === 'Cash') {
          newCash = prevCash + amountPaying;
        } else {
          newUpi = prevUpi + amountPaying;
        }
      }

      const totalPaid = newUpi + newCash;
      const balanceDue = Math.max(0, grandTotal - totalPaid);
      const isSettled = balanceDue <= 0 && totalPaid >= grandTotal;

      let effectiveMethod: PaymentMethod = paymentMethod;
      if (newUpi > 0 && newCash > 0) {
        effectiveMethod = 'Split';
      } else if (newUpi > 0) {
        effectiveMethod = 'UPI';
      } else if (newCash > 0) {
        effectiveMethod = 'Cash';
      }

      let paymentStatus: PaymentStatus = 'Unpaid';
      if (isSettled) {
        paymentStatus = 'Paid';
      } else if (totalPaid > 0) {
        paymentStatus = 'Partial';
      } else {
        paymentStatus = 'Unpaid';
      }

      const updatedPayments: PaymentRecord[] = Array.isArray(order.payments) ? [...order.payments] : [];
      if (splitDetails) {
        if (splitDetails.upiPaid > 0) {
          updatedPayments.push({
            method: 'UPI',
            amount: splitDetails.upiPaid,
            paidAt: nowIso,
          });
        }
        if (splitDetails.cashPaid > 0) {
          updatedPayments.push({
            method: 'Cash',
            amount: splitDetails.cashPaid,
            paidAt: nowIso,
          });
        }
      } else {
        const addedUpi = newUpi - prevUpi;
        const addedCash = newCash - prevCash;
        if (addedUpi > 0) {
          updatedPayments.push({
            method: 'UPI',
            amount: addedUpi,
            paidAt: nowIso,
          });
        }
        if (addedCash > 0) {
          updatedPayments.push({
            method: 'Cash',
            amount: addedCash,
            paidAt: nowIso,
          });
        }
      }

      const allActiveDone =
        activeItems.length > 0 &&
        activeItems.every(
          (i) =>
            i.status === 'completed' ||
            (typeof i.servedQuantity === 'number' && i.servedQuantity >= (i.quantity || 1))
        );
      const nextStatus: OrderStatus =
        isSettled && allActiveDone ? 'completed' : order.status;

      return {
        ...order,
        subtotal,
        discount,
        discountPercent,
        grandTotal,
        totalAmount: grandTotal,
        upiPaid: newUpi,
        cashPaid: newCash,
        amountPaid: totalPaid,
        paidAmount: totalPaid,
        balanceDue,
        isPaid: isSettled,
        paymentStatus,
        paymentMethod: effectiveMethod,
        payments: updatedPayments,
        status: nextStatus,
        completedAt:
          nextStatus === 'completed' ? order.completedAt || nowIso : order.completedAt,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Fallback
  }

  return updatedOrders;
};

/**
 * Builds the updated `kotBatches` array when editing an order's items:
 * - Backfills batch 0 ("Initial", isPrinted: true) for legacy orders without `kotBatches`.
 * - Syncs edited/printed item properties into existing batches.
 * - Appends a new `"Add-on N"` batch when newly added items are present.
 */
function buildUpdatedKotBatches(
  order: Order,
  sanitizedItems: CartItem[],
  nowIso: string
): KotBatch[] {
  const sanitizedById = new Map<string, CartItem>();
  for (const item of sanitizedItems) {
    sanitizedById.set(item.id, item);
  }

  const baseBatches: KotBatch[] =
    Array.isArray(order.kotBatches) && order.kotBatches.length > 0
      ? order.kotBatches.map((b) => ({
          ...b,
          items: b.items
            .map((bi) => sanitizedById.get(bi.id))
            .filter((bi): bi is CartItem => Boolean(bi)),
        }))
      : [
          {
            batchIndex: 0,
            label: 'Initial',
            items: order.items
              .map((orig) => sanitizedById.get(orig.id))
              .filter((orig): orig is CartItem => Boolean(orig)),
            createdAt: order.createdAt || order.timestamp || nowIso,
            isPrinted: true,
          },
        ];

  const existingOrderIds = new Set(order.items.map((orig) => orig.id));
  const newlyAddedItems = sanitizedItems.filter((item) => !existingOrderIds.has(item.id));

  if (newlyAddedItems.length > 0) {
    const nextIndex = baseBatches.length;
    const allNewPrinted = newlyAddedItems.every((i) => i.isPrinted === true);
    baseBatches.push({
      batchIndex: nextIndex,
      label: `Add-on ${nextIndex}`,
      items: newlyAddedItems.map((i) => ({ ...i })),
      createdAt: nowIso,
      isPrinted: allNewPrinted,
    });
  }

  return baseBatches;
}

/**
 * Updates the items list for an active ticket (live editing & adding new dishes).
 * Recomputes totalAmount, amountPaid, balanceDue, and paymentStatus.
 * If order has unserved items, sets status to 'preparing'.
 */
export const updateOrderItems = async (
  orderId: string,
  updatedItems: CartItem[],
  orderNotes?: string
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      // Group base items first and add-on items strictly below
      const baseItems = updatedItems.filter((i) => !i.isAddon && !i.addedAt);
      const addonItems = updatedItems.filter((i) => i.isAddon || i.addedAt);
      const orderedItems = [...baseItems, ...addonItems];

      const rawSubtotal = recalculateOrderTotal(orderedItems);
      const discount = Math.min(rawSubtotal, Math.max(0, order.discount || 0));
      const newTotal = Math.max(0, rawSubtotal - discount);

      // Determine money collected so far
      const currentUpi = getOrderUpiPaid(order);
      const currentCash = getOrderCashPaid(order);
      const currentPaid = (currentUpi + currentCash > 0)
        ? (currentUpi + currentCash)
        : getOrderAmountPaid(order);
      const balanceDue = Math.max(0, newTotal - currentPaid);

      let newPaymentStatus: PaymentStatus = 'Unpaid';
      if (currentPaid === 0) {
        newPaymentStatus = 'Unpaid';
      } else if (currentPaid > 0 && balanceDue > 0) {
        newPaymentStatus = 'Partial';
      } else {
        newPaymentStatus = 'Paid';
      }

      // Check if order has any unserved items
      const hasUnservedItems = orderedItems.some(
        (i) =>
          i.status !== 'cancelled' &&
          (i.status === 'pending' || (i.servedQuantity ?? 0) < i.quantity)
      );

      const hadNewItems = orderedItems.some(
        (item) => !order.items.some((orig) => orig.id === item.id)
      );

      // Ensure newly added items start with notified: false
      const sanitizedItems = orderedItems.map((item) => {
        const isExisting = order.items.some((orig) => orig.id === item.id);
        if (!isExisting) {
          return {
            ...item,
            notified: false,
            notifiedAt: undefined,
          };
        }
        return item;
      });

      const isPreparing = hasUnservedItems || hadNewItems || order.status === 'preparing';
      const nextBatches = buildUpdatedKotBatches(order, sanitizedItems, nowIso);

      return {
        ...order,
        items: sanitizedItems,
        kotBatches: nextBatches,
        notes: orderNotes !== undefined ? orderNotes : order.notes,
        grandTotal: newTotal,
        totalAmount: newTotal,
        upiPaid: currentUpi,
        cashPaid: currentCash,
        amountPaid: currentPaid,
        paidAmount: currentPaid,
        balanceDue,
        isPaid: newPaymentStatus === 'Paid' && balanceDue === 0,
        status: isPreparing ? 'preparing' : order.status,
        completedAt: isPreparing ? undefined : order.completedAt,
        paymentStatus: newPaymentStatus,
        notified: hadNewItems ? false : order.notified,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Fallback
  }

  return updatedOrders;
};

export interface CancelOrderItemOptions {
  orderId: string;
  itemIndex: number;
  decrementOnly?: boolean;
  cancelQuantity?: number;
  refundMethod?: 'Cash' | 'UPI';
  cancelReason?: string;
}

/**
 * Cancels a single dish item (or decrements quantity by 1) with automatic refund settlement.
 */
export const cancelOrderItemWithRefund = async (
  options: CancelOrderItemOptions
): Promise<Order[]> => {
  const { orderId, itemIndex, decrementOnly, cancelQuantity, refundMethod = 'Cash', cancelReason } = options;
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();

  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const itemsCopy = [...order.items];
      const targetItem = itemsCopy[itemIndex];
      if (!targetItem) return order;

      const cancellableQty = Math.max(0, targetItem.quantity - (targetItem.servedQuantity || 0));
      const qtyToCancel = Math.min(
        cancelQuantity !== undefined ? cancelQuantity : (decrementOnly ? 1 : cancellableQty),
        cancellableQty
      );
      if (qtyToCancel <= 0) return order;

      const nextQty = targetItem.quantity - qtyToCancel;
      if (nextQty <= 0) {
        itemsCopy[itemIndex] = {
          ...targetItem,
          status: 'cancelled' as ItemStatus,
          quantity: 0,
          servedQuantity: 0,
        };
      } else {
        itemsCopy[itemIndex] = {
          ...targetItem,
          quantity: nextQty,
          servedQuantity: Math.min(nextQty, targetItem.servedQuantity || 0),
        };
      }

      const rawSubtotal = recalculateOrderTotal(itemsCopy);
      const discount = Math.min(rawSubtotal, Math.max(0, order.discount || 0));
      const newGrandTotal = Math.max(0, rawSubtotal - discount);

      const currentUpi = getOrderUpiPaid(order);
      const currentCash = getOrderCashPaid(order);
      const alreadyPaid = currentUpi + currentCash;

      let newUpi = currentUpi;
      let newCash = currentCash;
      let refundedUpi = order.refundedUpi || 0;
      let refundedCash = order.refundedCash || 0;

      if (alreadyPaid > newGrandTotal) {
        const refundDue = alreadyPaid - newGrandTotal;
        if (refundMethod === 'Cash') {
          refundedCash += refundDue;
          if (newCash >= refundDue) {
            newCash -= refundDue;
          } else {
            const rem = refundDue - newCash;
            newCash = 0;
            newUpi = Math.max(0, newUpi - rem);
          }
        } else {
          refundedUpi += refundDue;
          if (newUpi >= refundDue) {
            newUpi -= refundDue;
          } else {
            const rem = refundDue - newUpi;
            newUpi = 0;
            newCash = Math.max(0, newCash - rem);
          }
        }
      }

      const totalPaid = newUpi + newCash;
      const balanceDue = Math.max(0, newGrandTotal - totalPaid);
      const nonCancelled = itemsCopy.filter((i) => i.status !== 'cancelled' && i.quantity > 0);

      let paymentStatus: PaymentStatus = 'Unpaid';
      if (nonCancelled.length === 0 && totalPaid === 0) {
        paymentStatus = alreadyPaid > 0 ? 'Refunded' : 'Unpaid';
      } else if (balanceDue <= 0 && totalPaid >= newGrandTotal && totalPaid > 0) {
        paymentStatus = 'Paid';
      } else if (totalPaid > 0) {
        paymentStatus = 'Partial';
      } else {
        paymentStatus = 'Unpaid';
      }

      const allItemsDone =
        nonCancelled.length > 0 &&
        nonCancelled.every(
          (i) => i.status === 'completed' || (i.servedQuantity ?? 0) >= i.quantity
        );

      const isOrderCancelled = nonCancelled.length === 0;

      return {
        ...order,
        items: itemsCopy,
        grandTotal: newGrandTotal,
        totalAmount: newGrandTotal,
        upiPaid: newUpi,
        cashPaid: newCash,
        refundedUpi,
        refundedCash,
        cancelReason: cancelReason || order.cancelReason,
        amountPaid: totalPaid,
        paidAmount: totalPaid,
        balanceDue,
        isPaid: paymentStatus === 'Paid',
        paymentStatus,
        status: isOrderCancelled
          ? ('Cancelled' as OrderStatus)
          : allItemsDone && balanceDue <= 0
            ? 'completed'
            : order.status,
        completedAt:
          allItemsDone && balanceDue <= 0
            ? order.completedAt || nowIso
            : order.completedAt,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch { }

  return updatedOrders;
};

/**
 * Cancels a full order with optional refund settlement (Cash or UPI).
 * Preserves the order in AsyncStorage for token sequence continuity and reporting.
 */
export const cancelFullOrder = async (
  orderId: string,
  refundMethod: 'Cash' | 'UPI' = 'Cash',
  cancelReason?: string
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const currentUpi = getOrderUpiPaid(order);
      const currentCash = getOrderCashPaid(order);
      const alreadyPaid = currentUpi + currentCash;

      let refundedUpi = order.refundedUpi || 0;
      let refundedCash = order.refundedCash || 0;

      if (alreadyPaid > 0) {
        if (refundMethod === 'UPI') {
          refundedUpi += alreadyPaid;
        } else {
          refundedCash += alreadyPaid;
        }
      }

      const cancelledItems = order.items.map((i) => ({
        ...i,
        status: 'cancelled' as ItemStatus,
      }));

      return {
        ...order,
        items: cancelledItems,
        status: 'Cancelled' as OrderStatus,
        paymentStatus: alreadyPaid > 0 ? ('Refunded' as PaymentStatus) : (order.paymentStatus || 'Unpaid'),
        upiPaid: 0,
        cashPaid: 0,
        amountPaid: 0,
        paidAmount: 0,
        balanceDue: 0,
        isPaid: false,
        refundedUpi,
        refundedCash,
        cancelReason: cancelReason || order.cancelReason || 'Cancelled by staff',
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  } catch { }

  return updatedOrders;
};

/**
 * Updates order items with refund handling when reducing items on a paid ticket.
 */
export const updateOrderItemsWithRefund = async (
  orderId: string,
  updatedItems: CartItem[],
  orderNotes?: string,
  refundMethod: 'Cash' | 'UPI' = 'Cash',
  cancelReason?: string
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();

  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const baseItems = updatedItems.filter((i) => !i.isAddon && !i.addedAt);
      const addonItems = updatedItems.filter((i) => i.isAddon || i.addedAt);
      const orderedItems = [...baseItems, ...addonItems];

      const rawSubtotal = recalculateOrderTotal(orderedItems);
      const discount = Math.min(rawSubtotal, Math.max(0, order.discount || 0));
      const newTotal = Math.max(0, rawSubtotal - discount);

      const currentUpi = getOrderUpiPaid(order);
      const currentCash = getOrderCashPaid(order);
      const alreadyPaid = currentUpi + currentCash;

      let newUpi = currentUpi;
      let newCash = currentCash;
      let refundedUpi = order.refundedUpi || 0;
      let refundedCash = order.refundedCash || 0;

      if (alreadyPaid > newTotal) {
        const refundDue = alreadyPaid - newTotal;
        if (refundMethod === 'Cash') {
          refundedCash += refundDue;
          if (newCash >= refundDue) {
            newCash -= refundDue;
          } else {
            const rem = refundDue - newCash;
            newCash = 0;
            newUpi = Math.max(0, newUpi - rem);
          }
        } else {
          refundedUpi += refundDue;
          if (newUpi >= refundDue) {
            newUpi -= refundDue;
          } else {
            const rem = refundDue - newUpi;
            newUpi = 0;
            newCash = Math.max(0, newCash - rem);
          }
        }
      }

      const totalPaid = newUpi + newCash;
      const balanceDue = Math.max(0, newTotal - totalPaid);

      let newPaymentStatus: PaymentStatus = 'Unpaid';
      if (totalPaid === 0) {
        newPaymentStatus = 'Unpaid';
      } else if (totalPaid > 0 && balanceDue > 0) {
        newPaymentStatus = 'Partial';
      } else {
        newPaymentStatus = 'Paid';
      }

      const hasUnservedItems = orderedItems.some(
        (i) =>
          i.status !== 'cancelled' &&
          (i.status === 'pending' || (i.servedQuantity ?? 0) < i.quantity)
      );

      const hadNewItems = orderedItems.some(
        (item) => !order.items.some((orig) => orig.id === item.id)
      );

      const sanitizedItems = orderedItems.map((item) => {
        const isExisting = order.items.some((orig) => orig.id === item.id);
        if (!isExisting) {
          return {
            ...item,
            notified: false,
            notifiedAt: undefined,
          };
        }
        return item;
      });

      const isPreparing = hasUnservedItems || hadNewItems || order.status === 'preparing';
      const nextBatches = buildUpdatedKotBatches(order, sanitizedItems, nowIso);

      return {
        ...order,
        items: sanitizedItems,
        kotBatches: nextBatches,
        notes: orderNotes !== undefined ? orderNotes : order.notes,
        grandTotal: newTotal,
        totalAmount: newTotal,
        upiPaid: newUpi,
        cashPaid: newCash,
        refundedUpi,
        refundedCash,
        cancelReason: cancelReason || order.cancelReason,
        amountPaid: totalPaid,
        paidAmount: totalPaid,
        balanceDue,
        isPaid: newPaymentStatus === 'Paid' && balanceDue === 0,
        status: isPreparing ? 'preparing' : order.status,
        completedAt: isPreparing ? undefined : order.completedAt,
        paymentStatus: newPaymentStatus,
        notified: hadNewItems ? false : order.notified,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch { }

  return updatedOrders;
};

/**
 * Marks specified items (or all active items if itemIds is omitted) in an order as printed.
 */
export const markOrderItemsAsPrinted = async (
  orderId: string,
  itemIds?: string[]
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const updatedItems = order.items.map((item) => {
        if (!itemIds || itemIds.includes(item.id)) {
          return {
            ...item,
            isPrinted: true,
            printedAt: item.printedAt || nowIso,
          };
        }
        return item;
      });
      const updatedBatches = Array.isArray(order.kotBatches)
        ? order.kotBatches.map((batch) => {
            if (!itemIds) {
              return {
                ...batch,
                isPrinted: true,
                items: batch.items.map((i) => ({
                  ...i,
                  isPrinted: true,
                  printedAt: i.printedAt || nowIso,
                })),
              };
            }
            const batchItemIds = new Set(batch.items.map((i) => i.id));
            const touchesBatch = itemIds.some((id) => batchItemIds.has(id));
            if (!touchesBatch) return batch;
            const nextBatchItems = batch.items.map((i) =>
              itemIds.includes(i.id)
                ? { ...i, isPrinted: true, printedAt: i.printedAt || nowIso }
                : i
            );
            return {
              ...batch,
              isPrinted: nextBatchItems.every((i) => i.isPrinted === true),
              items: nextBatchItems,
            };
          })
        : order.kotBatches;
      return {
        ...order,
        items: updatedItems,
        kotBatches: updatedBatches,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);
  return updatedOrders;
};

/**
 * Marks a specific KOT batch (`batchIndex`) as printed (`isPrinted = true`) and
 * syncs the updated order to AsyncStorage & Supabase.
 */
export const markKotBatchAsPrinted = async (
  orderId: string,
  batchIndex: number
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();

  const updatedOrders = existingOrders.map((order) => {
    if (order.id !== orderId) return order;

    const batches = getOrderKotBatches(order);
    const targetBatch = batches.find((b) => b.batchIndex === batchIndex);
    const batchItemIds = new Set((targetBatch?.items || []).map((i) => i.id));

    const updatedBatches = batches.map((b) =>
      b.batchIndex === batchIndex
        ? {
            ...b,
            isPrinted: true,
            items: b.items.map((i) => ({
              ...i,
              isPrinted: true,
              printedAt: i.printedAt || nowIso,
            })),
          }
        : b
    );

    const updatedItems = order.items.map((item) =>
      batchItemIds.has(item.id)
        ? { ...item, isPrinted: true, printedAt: item.printedAt || nowIso }
        : item
    );

    return {
      ...order,
      items: updatedItems,
      kotBatches: updatedBatches,
      updatedAt: nowIso,
    };
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);
  return updatedOrders;
};

/**
 * Marks a specific item in an order as notified via WhatsApp.
 * Bidirectional Sync: If all active items in the order become notified,
 * automatically updates parent order.notified to true.
 */
export const markOrderItemNotified = async (
  orderId: string,
  itemId: string,
  itemIdx?: number
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const updatedItems = order.items.map((item, idx) => {
        const matches = typeof itemIdx === 'number' ? idx === itemIdx : item.id === itemId;
        if (matches) {
          return {
            ...item,
            notified: true,
            notifiedAt: nowIso,
          };
        }
        return item;
      });

      // Item-to-Order Sync:
      // If all active (non-cancelled) items are notified, mark whole order as notified
      const activeItems = updatedItems.filter(
        (i) => i.status !== 'cancelled' && i.quantity > 0
      );
      const allActiveNotified =
        activeItems.length > 0 && activeItems.every((i) => i.notified === true);

      return {
        ...order,
        items: updatedItems,
        notified: allActiveNotified ? true : order.notified,
        notifiedAt: allActiveNotified ? (order.notifiedAt || nowIso) : order.notifiedAt,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);
  return updatedOrders;
};

/**
 * Marks a whole order as notified via WhatsApp.
 * Bidirectional Sync: Simultaneously marks all active (non-cancelled) items
 * in the order as notified (item.notified = true).
 */
export const markOrderNotified = async (orderId: string): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      // Order-to-Item Sync:
      // Set notified = true on all active items
      const updatedItems = order.items.map((item) => {
        if (item.status !== 'cancelled') {
          return {
            ...item,
            notified: true,
            notifiedAt: item.notifiedAt || nowIso,
          };
        }
        return item;
      });

      return {
        ...order,
        items: updatedItems,
        notified: true,
        notifiedAt: nowIso,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);
  return updatedOrders;
};

export const markSpecificItemsNotified = async (
  orderId: string,
  itemIds: string[]
): Promise<Order[]> => {
  const existingOrders = await getOrders();
  const nowIso = new Date().toISOString();
  const updatedOrders = existingOrders.map((order) => {
    if (order.id === orderId) {
      const updatedItems = order.items.map((item) => {
        if (itemIds.includes(item.id)) {
          return {
            ...item,
            notified: true,
            notifiedAt: item.notifiedAt || nowIso,
          };
        }
        return item;
      });

      return {
        ...order,
        items: updatedItems,
        notified: true,
        notifiedAt: order.notifiedAt || nowIso,
        updatedAt: nowIso,
      };
    }
    return order;
  });

  await persistUpdatedOrderAndSync(updatedOrders, orderId);
  return updatedOrders;
};

export const clearTodayOrders = async (): Promise<void> => {
  const existingOrders = await getOrders();
  const removedIds = existingOrders
    .filter((o) => isOrderFromToday(o.timestamp))
    .map((o) => o.id);
  const pastOrders = existingOrders.filter((o) => !isOrderFromToday(o.timestamp));
  void pastOrders;
  await dbDeleteOrders(removedIds);
  void syncOrderDeletesToSupabase(removedIds);
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  } catch {
    // Ignore
  }
};

export const clearAllOrders = async (): Promise<void> => {
  const existingOrders = await getOrders();
  const removedIds = existingOrders.map((o) => o.id);
  await dbClearAllOrders();
  void syncOrderDeletesToSupabase(removedIds);
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  } catch {
    // Ignore
  }
};

export const getDailyMetrics = async (): Promise<DailyMetrics> => {
  await checkAndHandleDailyRollover();
  const orders = await getOrders();
  const todayOrders = orders.filter((o) => isOrderFromToday(o.timestamp));
  const validTodayOrders = todayOrders.filter(
    (o) => o.status !== 'cancelled' && o.status !== 'Cancelled'
  );
  const totalUpiRevenue = validTodayOrders.reduce((sum, o) => sum + getOrderUpiPaid(o), 0);
  const totalCashRevenue = validTodayOrders.reduce((sum, o) => sum + getOrderCashPaid(o), 0);
  const totalRefundRevenue = todayOrders.reduce(
    (sum, o) => sum + (o.refundedCash || 0) + (o.refundedUpi || 0),
    0
  );
  const totalRevenue = totalUpiRevenue + totalCashRevenue;
  const activeOrders = validTodayOrders.filter((o) => o.status === 'preparing').length;
  const completedOrders = validTodayOrders.filter((o) => o.status === 'completed').length;

  return {
    totalOrders: validTodayOrders.length,
    totalRevenue,
    totalUpiRevenue,
    totalCashRevenue,
    totalRefundRevenue,
    activeOrders,
    completedOrders,
  };
};

export const getNextToken = async (): Promise<string> => {
  await checkAndHandleDailyRollover();
  const orders = await getOrders();
  return calculateTodayToken(orders);
};

