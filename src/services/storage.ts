import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import * as Haptics from 'expo-haptics';
import * as Contacts from 'expo-contacts/legacy';
import {
  Order,
  OrderInput,
  OrderStatus,
  OrderType,
  ItemStatus,
  MenuItem,
  AvailabilityStatus,
  CartItem,
  KotBatch,
  DailyMetrics,
  DateRangeOption,
  CustomerProfile,
  PaymentMethod,
  PaymentStatus,
  UpiConfig,
  PaymentRecord,
  ItemSalesSummary,
  SushiWaitEstimate,
  SushiWaitOptions,
  KitchenWaitEstimate,
  KitchenWaitOptions,
  StationWaitEstimate,
  AllWaitEstimates,
  ExpressDrinkCounts,
  SaveExpressDrinkSaleOptions,
  OrderDiscountInput,
} from '../types';
import defaultMenuSeed from '../data/menu.json';
import { buildCustomerIndex } from '../utils/customerAutocomplete';
import {
  getLocalDateKey,
  getMenuItemAvailabilityStatus,
  getOrderKotBatches,
  insertMenuItemInCategoryOrder,
  isOrderSettledPaid,
  normalizeMenuCategory,
  withSyncedAvailability,
} from './orderMerge';
import {
  clearSoldOutDates,
  recordSoldOutDate,
  resetStaleSoldOutItems,
  syncMenuItemDeleteToSupabase,
  syncMenuItemsToSupabase,
  syncOrderDeletesToSupabase,
  syncOrderToSupabase,
  syncSettingsToSupabase,
} from './supabaseSyncService';

export {
  getMenuItemAvailabilityStatus,
  getOrderKotBatches,
  insertMenuItemInCategoryOrder,
  isOrderSettledPaid,
  resetStaleSoldOutItems,
  withSyncedAvailability,
};

const STORAGE_KEY = 'koji_orders_cache';
const MENU_STORAGE_KEY = 'koji_menu_cache';
export const MENU_ORDER_NORMALIZED_KEY = '@koji_menu_order_normalized_v1';
const PAYMENT_QR_STORAGE_KEY = '@koji_payment_qr';
export const UPI_CONFIG_STORAGE_KEY = '@koji_upi_config';
export const LAST_ACTIVE_DATE_KEY = '@koji_last_active_date';

export const getUpiConfig = async (): Promise<UpiConfig> => {
  try {
    const json = await AsyncStorage.getItem(UPI_CONFIG_STORAGE_KEY);
    if (json) {
      const parsed = JSON.parse(json);
      return {
        upiId: parsed.upiId || '',
        merchantName: parsed.merchantName || 'Kōji',
      };
    }
    return { upiId: '', merchantName: 'Kōji' };
  } catch {
    return { upiId: '', merchantName: 'Kōji' };
  }
};

export const saveUpiConfig = async (config: UpiConfig): Promise<void> => {
  await AsyncStorage.setItem(UPI_CONFIG_STORAGE_KEY, JSON.stringify(config));
  void syncSettingsToSupabase();
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch { }
};

export const getPaymentQrUri = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(PAYMENT_QR_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const savePaymentQrUri = async (uri: string): Promise<void> => {
  await AsyncStorage.setItem(PAYMENT_QR_STORAGE_KEY, uri);
  void syncSettingsToSupabase();
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch { }
};

export const resetPaymentQrUri = async (): Promise<void> => {
  await AsyncStorage.removeItem(PAYMENT_QR_STORAGE_KEY);
  void syncSettingsToSupabase();
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  } catch { }
};

// ==========================================
// DAILY ACTIVE DATE & ROLLOVER SAFEGUARD
// ==========================================

export const getLastActiveDate = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(LAST_ACTIVE_DATE_KEY);
  } catch {
    return null;
  }
};

export const setLastActiveDate = async (dateStr: string): Promise<void> => {
  try {
    await AsyncStorage.setItem(LAST_ACTIVE_DATE_KEY, dateStr);
  } catch { }
};

/**
 * Midnight rollover check:
 * Compares current local date ('YYYY-MM-DD') with stored lastActiveDate.
 * If todayDate !== lastActiveDate:
 *   - Automatically updates lastActiveDate in AsyncStorage.
 *   - Ensures token generation starts from #01 and today's shift KPIs start fresh at ₹0.
 *   - Historical orders remain completely intact for Order History and Export Reports.
 */
export const checkAndHandleDailyRollover = async (): Promise<{
  isRollover: boolean;
  todayDate: string;
  previousDate: string | null;
}> => {
  const todayDate = formatDateYYYYMMDD(new Date());
  let lastActiveDate: string | null = null;
  try {
    lastActiveDate = await AsyncStorage.getItem(LAST_ACTIVE_DATE_KEY);
  } catch { }

  if (!lastActiveDate || lastActiveDate !== todayDate) {
    try {
      await AsyncStorage.setItem(LAST_ACTIVE_DATE_KEY, todayDate);
    } catch { }
    return {
      isRollover: true,
      todayDate,
      previousDate: lastActiveDate,
    };
  }

  return {
    isRollover: false,
    todayDate,
    previousDate: lastActiveDate,
  };
};

// ==========================================
// DATE & TIME HELPERS
// ==========================================

export const isOrderFromToday = (timestamp: string): boolean => {
  try {
    const orderDate = new Date(timestamp);
    if (isNaN(orderDate.getTime())) return false;
    const now = new Date();
    return (
      orderDate.getFullYear() === now.getFullYear() &&
      orderDate.getMonth() === now.getMonth() &&
      orderDate.getDate() === now.getDate()
    );
  } catch {
    return false;
  }
};

export const formatTime = (isoString: string): string => {
  try {
    const d = new Date(isoString);
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const minStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
    return `${hours}:${minStr} ${ampm}`;
  } catch {
    return 'Just now';
  }
};

export const formatDate = (isoString: string): string => {
  try {
    const d = new Date(isoString);
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  } catch {
    return '';
  }
};

export const formatDateYYYYMMDD = (date: Date = new Date()): string => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

export const formatDateClean = (dateInput: Date | string = new Date()): string => {
  try {
    const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const dd = String(d.getDate()).padStart(2, '0');
    const mmm = months[d.getMonth()];
    const yyyy = d.getFullYear();
    return `${dd} ${mmm} ${yyyy}`;
  } catch {
    return '';
  }
};

/**
 * Formats date and time strictly as "DD-MM-YYYY hh:mm A" for clean Excel & PDF tables
 */
export const formatDateTimeDDMMYYYY = (isoString: string | Date): string => {
  try {
    const d = typeof isoString === 'string' ? new Date(isoString) : isoString;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    let hours = d.getHours();
    const minutes = d.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const hh = String(hours).padStart(2, '0');
    const minStr = String(minutes).padStart(2, '0');
    return `${dd}-${mm}-${yyyy} ${hh}:${minStr} ${ampm}`;
  } catch {
    return '';
  }
};

// ==========================================
// TOKEN & CALCULATION HELPERS
// ==========================================

export const calculateTodayToken = (orders: Order[]): string => {
  const todayOrders = orders.filter((o) => isOrderFromToday(o.timestamp) && !o.isExpressDrink);
  let maxNum = 0;
  for (const o of todayOrders) {
    const match = o.token?.match(/\d+/);
    if (match) {
      const num = parseInt(match[0], 10);
      if (num > maxNum) maxNum = num;
    }
  }
  const nextIndex = Math.max(todayOrders.length + 1, maxNum + 1);
  return `#${String(nextIndex).padStart(2, '0')}`;
};

/**
 * Recalculates total bill amount by summing active, non-cancelled items.
 */
export const recalculateOrderTotal = (items: CartItem[]): number => {
  return items
    .filter((item) => item.status !== 'cancelled')
    .reduce((sum, item) => sum + item.price * item.quantity, 0);
};

/**
 * Calculates the current outstanding balance due for an order.
 */
export const getOrderBalanceDue = (order: Order): number => {
  if (typeof order.balanceDue === 'number') {
    return Math.max(0, order.balanceDue);
  }
  const paid = typeof order.paidAmount === 'number'
    ? order.paidAmount
    : (typeof order.amountPaid === 'number'
      ? order.amountPaid
      : (isOrderSettledPaid(order) ? order.totalAmount : 0));
  return Math.max(0, order.totalAmount - paid);
};

/**
 * Calculates UPI amount paid so far with safe legacy fallbacks.
 */
export const getOrderUpiPaid = (order: Order): number => {
  if (typeof order.upiPaid === 'number' && !isNaN(order.upiPaid)) {
    return Math.max(0, order.upiPaid);
  }
  if (Array.isArray(order.payments) && order.payments.length > 0) {
    return order.payments
      .filter((p) => p.method === 'UPI')
      .reduce((sum, p) => sum + (p.amount || 0), 0);
  }
  if (isOrderSettledPaid(order) && order.paymentMethod === 'UPI') {
    return typeof order.totalAmount === 'number' ? order.totalAmount : 0;
  }
  return 0;
};

/**
 * Calculates Cash amount paid so far with safe legacy fallbacks.
 */
export const getOrderCashPaid = (order: Order): number => {
  if (typeof order.cashPaid === 'number' && !isNaN(order.cashPaid)) {
    return Math.max(0, order.cashPaid);
  }
  if (Array.isArray(order.payments) && order.payments.length > 0) {
    return order.payments
      .filter((p) => p.method === 'Cash')
      .reduce((sum, p) => sum + (p.amount || 0), 0);
  }
  if (isOrderSettledPaid(order) && order.paymentMethod === 'Cash') {
    return typeof order.totalAmount === 'number' ? order.totalAmount : 0;
  }
  return 0;
};

/**
 * Calculates the amount paid so far for an order with split payment support.
 */
export const getOrderAmountPaid = (order: Order): number => {
  if (typeof order.paidAmount === 'number' && !isNaN(order.paidAmount)) {
    return Math.max(0, order.paidAmount);
  }
  if (typeof order.amountPaid === 'number' && !isNaN(order.amountPaid)) {
    return Math.max(0, order.amountPaid);
  }
  const splitSum = (typeof order.upiPaid === 'number' ? order.upiPaid : 0) +
    (typeof order.cashPaid === 'number' ? order.cashPaid : 0);
  if (splitSum > 0) return splitSum;

  if (Array.isArray(order.payments) && order.payments.length > 0) {
    return order.payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  }
  return isOrderSettledPaid(order) ? (order.totalAmount || 0) : 0;
};

/**
 * Returns true if an order is fully settled/paid (no outstanding balance).
 */
export const isOrderFullyPaid = (order: Order): boolean => {
  const total = typeof order.grandTotal === 'number' && order.grandTotal > 0 ? order.grandTotal : (order.totalAmount || 0);
  const paid = getOrderAmountPaid(order);
  const due = Math.max(0, total - paid);
  const settled = isOrderSettledPaid(order);
  return (settled || paid >= total) && due === 0;
};

/**
 * Returns true if an order is unpaid or has a pending due balance.
 */
export const isOrderUnpaid = (order: Order): boolean => {
  if (
    order.status === 'Cancelled' ||
    (order.status as any) === 'cancelled' ||
    order.paymentStatus === 'Refunded'
  ) {
    return false;
  }
  return !isOrderFullyPaid(order);
};

/**
 * Returns the effective due amount for collection display.
 */
export const getOrderDueAmount = (order: Order): number => {
  const balanceDue = getOrderBalanceDue(order);
  return balanceDue > 0 ? balanceDue : order.totalAmount;
};

/**
 * Formats an INR amount with commas (e.g. ₹1,299).
 */
export const formatCurrency = (amount: number): string => {
  return `₹${(amount || 0).toLocaleString('en-IN')}`;
};

// ==========================================
// MENU PERSISTENCE (ADMIN & POS)
// ==========================================

/**
 * Re-orders previously saved custom Veg items (e.g. "Veg Tempura" appended after Non-Veg Sushi)
 * without globally re-sorting alternating Veg/Chicken pairs in categories like Wok & Crisp
 * or Rice & Noodles.
 */
export const normalizeSavedMenuOrder = (
  items: MenuItem[]
): { items: MenuItem[]; changed: boolean } => {
  let working = [...items];

  // 1. Ensure all Veg Sushi items sit before Non-Veg Sushi items (preserving relative order in each group)
  const sushiIndices: number[] = [];
  const sushiItems: MenuItem[] = [];
  for (let i = 0; i < working.length; i++) {
    if (normalizeMenuCategory(working[i].category) === 'sushi') {
      sushiIndices.push(i);
      sushiItems.push(working[i]);
    }
  }

  if (sushiItems.length > 0) {
    const orderedSushi = [
      ...sushiItems.filter((item) => item.isVeg === true),
      ...sushiItems.filter((item) => item.isVeg !== true),
    ];
    sushiIndices.forEach((slotIdx, idx) => {
      working[slotIdx] = orderedSushi[idx];
    });
  }

  // 2. For other categories, relocate previously appended custom Veg dishes (`dish_*`)
  // immediately after the last Veg item in their category while leaving seed pairs untouched.
  const customVegDishesToRelocate: MenuItem[] = [];
  working = working.filter((item) => {
    const isCustomVegOutsideSushi =
      item.id.startsWith('dish_') &&
      item.isVeg === true &&
      normalizeMenuCategory(item.category) !== 'sushi';
    if (isCustomVegOutsideSushi) {
      customVegDishesToRelocate.push(item);
      return false;
    }
    return true;
  });

  for (const dish of customVegDishesToRelocate) {
    working = insertMenuItemInCategoryOrder(working, dish);
  }

  const changed =
    working.length !== items.length ||
    working.some((item, idx) => item.id !== items[idx]?.id);

  return { items: working, changed };
};

/**
 * Reads all menu items from AsyncStorage, seeding from menu.json on first launch.
 */
export const getMenuItems = async (): Promise<MenuItem[]> => {
  try {
    const json = await AsyncStorage.getItem(MENU_STORAGE_KEY);
    if (!json) {
      // Seed default menu items
      const initial: MenuItem[] = (defaultMenuSeed as MenuItem[]).map((m) =>
        withSyncedAvailability(m)
      );
      await AsyncStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(initial));
      await AsyncStorage.setItem(MENU_ORDER_NORMALIZED_KEY, 'true');
      return initial;
    }
    const parsed = JSON.parse(json);
    if (Array.isArray(parsed) && parsed.length > 0) {
      let existingItems: MenuItem[] = parsed.map((item: MenuItem) =>
        withSyncedAvailability(item)
      );
      let shouldPersist = false;

      // Automatically merge missing default seed items (e.g. Diet Coke, Water Bottle)
      // without overwriting existing customized dishes, prices, or availability
      const existingIds = new Set(existingItems.map((i) => i.id));
      const existingNames = new Set(existingItems.map((i) => i.name.toLowerCase().trim()));

      const missingSeedItems = (defaultMenuSeed as MenuItem[])
        .filter((seed) => !existingIds.has(seed.id) && !existingNames.has(seed.name.toLowerCase().trim()))
        .map((m) => withSyncedAvailability(m));

      if (missingSeedItems.length > 0) {
        for (const seedItem of missingSeedItems) {
          existingItems = insertMenuItemInCategoryOrder(existingItems, seedItem);
        }
        shouldPersist = true;
      }

      const isNormalizedFlag = await AsyncStorage.getItem(MENU_ORDER_NORMALIZED_KEY);
      if (isNormalizedFlag !== 'true') {
        const normalized = normalizeSavedMenuOrder(existingItems);
        if (normalized.changed) {
          existingItems = normalized.items;
          shouldPersist = true;
        }
        await AsyncStorage.setItem(MENU_ORDER_NORMALIZED_KEY, 'true');
      }

      if (shouldPersist) {
        await AsyncStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(existingItems));
      }

      return existingItems;
    }
    return defaultMenuSeed as MenuItem[];
  } catch (error) {
    console.warn('[Kōji Menu Storage] Failed to read menu:', error);
    return defaultMenuSeed as MenuItem[];
  }
};

/**
 * Adds a new dish to the local menu.
 */
export const resetMenuToDefault = async (): Promise<MenuItem[]> => {
  const nowIso = new Date().toISOString();
  const seed: MenuItem[] = (defaultMenuSeed as MenuItem[]).map((m) =>
    withSyncedAvailability({
      ...m,
      updatedAt: nowIso,
    })
  );
  await AsyncStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(seed));
  await AsyncStorage.setItem(MENU_ORDER_NORMALIZED_KEY, 'true');
  await clearSoldOutDates();
  void syncMenuItemsToSupabase(seed);
  return seed;
};

export const addMenuItem = async (
  dish: Omit<MenuItem, 'id'>
): Promise<MenuItem> => {
  const items = await getMenuItems();
  const nowIso = new Date().toISOString();
  const newItem: MenuItem = withSyncedAvailability({
    ...dish,
    id: `dish_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    updatedAt: nowIso,
  });

  const updated = insertMenuItemInCategoryOrder(items, newItem);

  await AsyncStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(updated));
  if (getMenuItemAvailabilityStatus(newItem) === 'sold_out') {
    await recordSoldOutDate(newItem.id, getLocalDateKey());
  }
  void syncMenuItemsToSupabase(updated);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Ignore
  }

  return newItem;
};

/**
 * Updates an existing dish (e.g. price, name, veg status, availability status).
 */
export const updateMenuItem = async (
  item: MenuItem
): Promise<MenuItem[]> => {
  const items = await getMenuItems();
  const existing = items.find((i) => i.id === item.id);
  const itemWithTimestamp: MenuItem = withSyncedAvailability({
    ...item,
    updatedAt: new Date().toISOString(),
  });
  const needsReposition =
    existing &&
    (normalizeMenuCategory(existing.category) !== normalizeMenuCategory(itemWithTimestamp.category) ||
      existing.isVeg !== itemWithTimestamp.isVeg);

  const updated = needsReposition
    ? insertMenuItemInCategoryOrder(
        items.filter((i) => i.id !== itemWithTimestamp.id),
        itemWithTimestamp
      )
    : items.map((i) => (i.id === itemWithTimestamp.id ? itemWithTimestamp : i));

  await AsyncStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(updated));
  if (getMenuItemAvailabilityStatus(itemWithTimestamp) === 'sold_out') {
    await recordSoldOutDate(itemWithTimestamp.id, getLocalDateKey());
  } else {
    await clearSoldOutDates([itemWithTimestamp.id]);
  }
  void syncMenuItemsToSupabase(updated);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Ignore
  }

  return updated;
};

/**
 * Sets a dish's 3-state availability (`available` | `sold_out` | `off_menu`),
 * synchronizing `isAvailable`, updating `koji_sold_out_dates` (recorded for `sold_out`,
 * cleared for `available` and `off_menu`), and syncing to Supabase.
 */
export const setItemAvailabilityStatus = async (
  id: string,
  status: AvailabilityStatus
): Promise<MenuItem[]> => {
  const items = await getMenuItems();
  const nowIso = new Date().toISOString();
  const updated = items.map((i) => {
    if (i.id !== id) return i;
    return withSyncedAvailability(
      { ...i, updatedAt: nowIso },
      status
    );
  });
  await AsyncStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(updated));

  if (status === 'sold_out') {
    await recordSoldOutDate(id, getLocalDateKey());
  } else {
    await clearSoldOutDates([id]);
  }

  void syncMenuItemsToSupabase(updated);

  try {
    await Haptics.selectionAsync();
  } catch {
    // Ignore
  }

  return updated;
};

/**
 * Toggles dish availability (Available vs Sold Out) and records/clears local `koji_sold_out_dates`.
 */
export const toggleItemAvailability = async (
  id: string
): Promise<MenuItem[]> => {
  const items = await getMenuItems();
  const target = items.find((i) => i.id === id);
  const currentStatus = getMenuItemAvailabilityStatus(target);
  const nextStatus: AvailabilityStatus =
    currentStatus === 'available' ? 'sold_out' : 'available';
  return setItemAvailabilityStatus(id, nextStatus);
};

/**
 * Manually restores all currently Sold Out items (`availabilityStatus === 'sold_out'`)
 * back to Available (`availabilityStatus = 'available'`, `isAvailable = true`) without
 * altering `off_menu` dishes, and syncs to Supabase.
 */
export const resetAllSoldOutItems = async (): Promise<MenuItem[]> => {
  const items = await getMenuItems();
  const nowIso = new Date().toISOString();
  const soldOutIds = items
    .filter((i) => getMenuItemAvailabilityStatus(i) === 'sold_out')
    .map((i) => i.id);

  if (soldOutIds.length === 0) {
    return items;
  }

  const soldOutIdSet = new Set(soldOutIds);
  const updated = items.map((i) =>
    soldOutIdSet.has(i.id)
      ? withSyncedAvailability({ ...i, updatedAt: nowIso }, 'available')
      : i
  );
  await AsyncStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(updated));
  await clearSoldOutDates(soldOutIds);
  void syncMenuItemsToSupabase(updated);

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    // Ignore
  }

  return updated;
};

/**
 * Deletes a dish from the menu.
 */
export const deleteMenuItem = async (id: string): Promise<MenuItem[]> => {
  const items = await getMenuItems();
  const updated = items.filter((i) => i.id !== id);
  await AsyncStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(updated));
  await clearSoldOutDates([id]);
  void syncMenuItemDeleteToSupabase(id).then(() => syncMenuItemsToSupabase(updated));
  return updated;
};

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

/**
 * One-time / startup backfill: normalizes any historical completed orders whose stored
 * `status` or `paymentStatus` stayed `'pending'` / `'Pending'` without modifying totals or timestamps.
 */
export const runLegacyOrderPaymentBackfill = async (): Promise<number> => {
  try {
    const rawJson = await AsyncStorage.getItem(STORAGE_KEY);
    if (!rawJson) return 0;
    const rawList = JSON.parse(rawJson);
    if (!Array.isArray(rawList) || rawList.length === 0) return 0;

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
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalizedList));
      for (const updatedOrder of changedOrders) {
        void syncOrderToSupabase(updatedOrder);
      }
    }

    return changedOrders.length;
  } catch (err) {
    console.warn('[Kōji Storage] Legacy order backfill failed:', err);
    return 0;
  }
};

export const getOrders = async (): Promise<Order[]> => {
  try {
    const json = await AsyncStorage.getItem(STORAGE_KEY);
    if (!json) {
      return [];
    }
    const parsed = JSON.parse(json);
    if (Array.isArray(parsed)) {
      return parsed.map(normalizeOrder);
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

  const updatedOrders = [newOrder, ...existingOrders];
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updatedOrders));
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

  const updatedOrders = [newOrder, ...existingOrders];
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updatedOrders));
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
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updatedOrders));
  const changed = updatedOrders.find((o) => o.id === changedOrderId);
  if (changed) {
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
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(pastOrders));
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
  await AsyncStorage.removeItem(STORAGE_KEY);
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

/**
 * Returns a list of unique returning customer profiles sorted by most recent order.
 */
export const getCustomerProfiles = async (): Promise<CustomerProfile[]> => {
  const orders = await getOrders();
  return buildCustomerIndex(orders).filter((c) => c.phone.length === 10);
};

// ==========================================
// CSV & PDF REPORT EXPORT ENGINES (DATE RANGE FILTER & LANDSCAPE A4)
// ==========================================

const escapeCsvField = (val: string | number | undefined | null): string => {
  if (val === undefined || val === null) {
    return '';
  }
  const str = String(val);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const escapeHtml = (str: string): string => {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

/**
 * Filter orders strictly by DateRangeOption ('today', '7days', 'custom', 'all', '30days')
 */
export const filterOrdersForExport = (
  allOrders: Order[],
  rangeOption: DateRangeOption,
  customStart?: Date,
  customEnd?: Date
): {
  startDate: Date;
  endDate: Date;
  filtered: Order[];
  startFormatted: string;
  endFormatted: string;
} => {
  const now = new Date();
  let startDate = new Date();
  let endDate = new Date();

  if (rangeOption === 'today') {
    startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  } else if (rangeOption === '7days') {
    startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    startDate.setHours(0, 0, 0, 0);
    endDate = new Date(now.getTime());
  } else if (rangeOption === '30days') {
    startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    startDate.setHours(0, 0, 0, 0);
    endDate = new Date(now.getTime());
  } else if (rangeOption === 'all') {
    startDate = new Date(0); // Epoch
    endDate = new Date(now.getTime());
  } else if (rangeOption === 'custom') {
    startDate = customStart ? new Date(customStart) : new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    startDate.setHours(0, 0, 0, 0);
    endDate = customEnd ? new Date(customEnd) : new Date(now);
    endDate.setHours(23, 59, 59, 999);
  }

  const filtered = allOrders.filter((o) => {
    const t = new Date(o.timestamp).getTime();
    return t >= startDate.getTime() && t <= endDate.getTime();
  });

  const startFormatted = rangeOption === 'all'
    ? (filtered.length > 0 ? formatDateYYYYMMDD(new Date(filtered[filtered.length - 1].timestamp)) : formatDateYYYYMMDD(now))
    : formatDateYYYYMMDD(startDate);
  const endFormatted = formatDateYYYYMMDD(endDate);

  return { startDate, endDate, filtered, startFormatted, endFormatted };
};

// ==========================================
// ITEM-WISE SALES SUMMARY (ADMIN & EXPORT)
// ==========================================

/**
 * Aggregates all non-cancelled orders from a given set of orders (e.g. today's shift),
 * groups items by dish ID/name, and sums quantitySold and itemRevenue, sorted descending
 * by highest quantity sold.
 */
export const getItemsSoldSummary = (orders: Order[]): ItemSalesSummary[] => {
  const itemMap = new Map<string, ItemSalesSummary>();

  for (const order of orders) {
    if ((order as any).status === 'cancelled' || order.status === 'Cancelled') continue;
    if (!Array.isArray(order.items)) continue;

    for (const item of order.items) {
      if (item.status === 'cancelled') continue;
      const qty = typeof item.quantity === 'number' ? item.quantity : 1;
      if (qty <= 0) continue;
      const normName = item.name ? item.name.trim().toLowerCase() : '';
      if (!normName) continue;
      const key = normName;
      const existing = itemMap.get(key);
      const price = typeof item.price === 'number' ? item.price : 0;
      const rev = price * qty;

      if (existing) {
        existing.quantitySold += qty;
        existing.itemRevenue += rev;
      } else {
        const displayName = item.name ? item.name.trim() : 'Dish';
        itemMap.set(key, {
          id: key,
          name: displayName,
          category: item.category || 'Other',
          isVeg: Boolean(item.isVeg),
          price,
          quantitySold: qty,
          itemRevenue: rev,
        });
      }
    }
  }

  return Array.from(itemMap.values()).sort((a, b) => {
    if (b.quantitySold !== a.quantitySold) {
      return b.quantitySold - a.quantitySold;
    }
    return b.itemRevenue - a.itemRevenue;
  });
};

/**
 * Returns the items sold summary for today's shift.
 */
export const getItemsSoldToday = async (): Promise<ItemSalesSummary[]> => {
  const orders = await getOrders();
  const todayOrders = orders.filter((o) => isOrderFromToday(o.timestamp));
  return getItemsSoldSummary(todayOrders);
};

export const generateCsvFromOrders = (orders: Order[]): string => {
  // Column Header Sequence: Layout Pattern A with Split Payment Breakdown
  const headers = [
    'Token',
    'Date & Time',
    'Order Type',
    'Customer Name',
    'Contact Number',
    'Dishes Ordered',
    'Payment Mode',
    'Payment Status',
    'UPI Amount',
    'Cash Amount',
    'Total Bill (INR)',
  ];

  const rows = orders.map((order) => {
    // 1. Token: Clean value (e.g., "#01", "#02")
    let tokenStr = order.token ? order.token.trim() : '';
    if (tokenStr && !tokenStr.startsWith('#')) {
      tokenStr = `#${tokenStr}`;
    }

    // 2. Date & Time: Clean formatted timestamp DD-MM-YYYY hh:mm A
    const dateTimeStr = formatDateTimeDDMMYYYY(order.timestamp);

    // 3. Order Type: Normalized 'Parcel' | 'Dine-in' | 'Car'
    const orderTypeDisplay =
      order.orderType === 'Take Away' || order.orderType === 'Parcel'
        ? 'Parcel'
        : order.orderType || 'Dine-in';

    // 4. Customer Name: Individual separated column
    const customerName = order.customerName ? order.customerName.trim() : '';

    // 5. Contact Number: ="9876543210" formula so Excel never formats as scientific notation (e.g. 9.93E+09)
    const cleanPhone = order.customerPhone ? order.customerPhone.replace(/\D/g, '') : '';
    const phoneStr = cleanPhone ? `="${cleanPhone}"` : '';

    // 6. Dishes Ordered: Single line joined with " | " so Excel row heights stay uniform
    const dishesFormatted = order.items
      .map((item) => {
        const linePrice = item.price * item.quantity;
        let line = `${item.quantity}x ${item.name} (₹${linePrice})`;
        if (item.status === 'cancelled') {
          line += ' [Cancelled]';
        }
        return line;
      })
      .join(' | ');
    const dishesCell = escapeCsvField(dishesFormatted);

    // 7. Split Payment Breakdown (UPI vs Cash)
    let upiAmount = 0;
    let cashAmount = 0;
    if (Array.isArray(order.payments) && order.payments.length > 0) {
      upiAmount = order.payments
        .filter((p) => p.method === 'UPI')
        .reduce((s, p) => s + p.amount, 0);
      cashAmount = order.payments
        .filter((p) => p.method === 'Cash')
        .reduce((s, p) => s + p.amount, 0);
    } else if (isOrderSettledPaid(order)) {
      const total = typeof order.totalAmount === 'number' ? order.totalAmount : 0;
      if (order.paymentMethod === 'UPI') {
        upiAmount = total;
      } else if (order.paymentMethod === 'Cash') {
        cashAmount = total;
      } else if (order.paymentMethod === 'UPI + Cash' || order.paymentMethod === 'Split') {
        upiAmount = typeof order.upiPaid === 'number' ? order.upiPaid : (typeof order.amountPaid === 'number' ? order.amountPaid : total);
        cashAmount = typeof order.cashPaid === 'number' ? order.cashPaid : 0;
      }
    }

    let paymentMode = order.paymentMethod || (isOrderSettledPaid(order) ? 'Cash' : 'N/A');
    if (upiAmount > 0 && cashAmount > 0) {
      paymentMode = 'UPI + Cash';
    } else if (upiAmount > 0) {
      paymentMode = 'UPI';
    } else if (cashAmount > 0) {
      paymentMode = 'Cash';
    }

    // 8. Payment Status
    const paymentStatus = order.paymentStatus || 'Pending';

    // 9. Total Bill (INR): Raw numeric value so Excel auto-aligns right & enables SUM()
    const totalBill = typeof order.totalAmount === 'number' ? order.totalAmount : 0;

    return [
      escapeCsvField(tokenStr),
      escapeCsvField(dateTimeStr),
      escapeCsvField(orderTypeDisplay),
      escapeCsvField(customerName),
      phoneStr,
      dishesCell,
      escapeCsvField(paymentMode),
      escapeCsvField(paymentStatus),
      upiAmount,
      cashAmount,
      totalBill,
    ].join(',');
  });

  return '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
};

/**
 * Generates formatted HTML for a Landscape A4 PDF Report
 */
export const generatePdfHtmlFromOrders = (orders: Order[], periodLabel: string): string => {
  let totalUpi = 0;
  let totalCash = 0;
  let totalRevenue = 0;

  const rowsHtml = orders.map((order) => {
    let tokenStr = order.token ? order.token.trim() : '';
    if (tokenStr && !tokenStr.startsWith('#')) {
      tokenStr = `#${tokenStr}`;
    }
    const dateTimeStr = formatDateTimeDDMMYYYY(order.timestamp);
    const orderTypeDisplay =
      order.orderType === 'Take Away' || order.orderType === 'Parcel'
        ? 'Parcel'
        : order.orderType || 'Dine-in';
    const customerName = order.customerName?.trim() || 'Walk-in';
    const cleanPhone = order.customerPhone ? order.customerPhone.replace(/\D/g, '') : '';
    const phoneDisplay = cleanPhone || '-';

    const dishesHtml = order.items
      .map((item) => {
        const linePrice = item.price * item.quantity;
        let line = `${item.quantity}x ${item.name} (₹${linePrice})`;
        if (item.status === 'cancelled') {
          line += ' [Cancelled]';
        }
        return escapeHtml(line);
      })
      .join('<br/>');

    let upiAmount = 0;
    let cashAmount = 0;
    if (Array.isArray(order.payments) && order.payments.length > 0) {
      upiAmount = order.payments
        .filter((p) => p.method === 'UPI')
        .reduce((s, p) => s + p.amount, 0);
      cashAmount = order.payments
        .filter((p) => p.method === 'Cash')
        .reduce((s, p) => s + p.amount, 0);
    } else if (isOrderSettledPaid(order)) {
      const total = typeof order.totalAmount === 'number' ? order.totalAmount : 0;
      if (order.paymentMethod === 'UPI') {
        upiAmount = total;
      } else if (order.paymentMethod === 'Cash') {
        cashAmount = total;
      } else if (order.paymentMethod === 'UPI + Cash' || order.paymentMethod === 'Split') {
        upiAmount = typeof order.upiPaid === 'number' ? order.upiPaid : (typeof order.amountPaid === 'number' ? order.amountPaid : total);
        cashAmount = typeof order.cashPaid === 'number' ? order.cashPaid : 0;
      }
    }

    let paymentMode = order.paymentMethod || (isOrderSettledPaid(order) ? 'Cash' : 'Pending');
    if (upiAmount > 0 && cashAmount > 0) {
      paymentMode = 'UPI + Cash';
    } else if (upiAmount > 0) {
      paymentMode = 'UPI';
    } else if (cashAmount > 0) {
      paymentMode = 'Cash';
    }

    const totalBill = typeof order.totalAmount === 'number' ? order.totalAmount : 0;

    totalUpi += upiAmount;
    totalCash += cashAmount;
    totalRevenue += totalBill;

    let badgeClass = 'payment-pending';
    if (paymentMode === 'UPI') badgeClass = 'payment-upi';
    else if (paymentMode === 'Cash') badgeClass = 'payment-cash';
    else if (paymentMode === 'UPI + Cash') badgeClass = 'payment-split';

    return `
      <tr>
        <td class="center"><span class="token-badge">${tokenStr}</span></td>
        <td class="nowrap">
          <div>${dateTimeStr}</div>
          <span style="display: inline-block; margin-top: 3px; padding: 1px 6px; font-size: 8px; font-weight: 700; border-radius: 3px; background: #EDF2EC; color: #0D381E; border: 1px solid #C8D9CB;">${escapeHtml(orderTypeDisplay)}</span>
        </td>
        <td><strong>${escapeHtml(customerName)}</strong></td>
        <td class="center nowrap">${phoneDisplay}</td>
        <td class="dish-col">${dishesHtml}</td>
        <td class="center"><span class="badge ${badgeClass}">${paymentMode}</span></td>
        <td class="right">${upiAmount > 0 ? '₹' + upiAmount.toLocaleString('en-IN') : '₹0'}</td>
        <td class="right">${cashAmount > 0 ? '₹' + cashAmount.toLocaleString('en-IN') : '₹0'}</td>
        <td class="right"><strong>₹${totalBill.toLocaleString('en-IN')}</strong></td>
      </tr>
    `;
  }).join('');

  const nowFormatted = formatDateTimeDDMMYYYY(new Date());

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Kōji Sales Report - ${escapeHtml(periodLabel)}</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 0;
      color: #1A201C;
      background: #FFFFFF;
      font-size: 10px;
    }
    .header-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 2.5px solid #0D381E;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .brand-group h1 {
      font-size: 26px;
      font-weight: 900;
      letter-spacing: 4px;
      color: #0D381E;
      margin: 0;
      line-height: 1;
    }
    .brand-group p {
      font-size: 11px;
      color: #5C7063;
      margin: 4px 0 0 0;
      text-transform: uppercase;
      letter-spacing: 1.5px;
      font-weight: 600;
    }
    .report-meta {
      text-align: right;
    }
    .report-meta .period-tag {
      font-size: 13px;
      font-weight: 700;
      color: #0D381E;
      margin: 0 0 3px 0;
    }
    .report-meta .gen-time {
      font-size: 10px;
      color: #8C9E91;
      margin: 0;
    }
    .summary-boxes {
      display: flex;
      gap: 12px;
      margin-bottom: 14px;
    }
    .summary-card {
      flex: 1;
      background: #F8F9F5;
      border: 1.2px solid #C8D9CB;
      border-radius: 8px;
      padding: 8px 12px;
      text-align: center;
    }
    .summary-card.highlight {
      background: #EDF2EC;
      border-color: #0D381E;
    }
    .summary-title {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: #5C7063;
      margin-bottom: 2px;
    }
    .summary-value {
      font-size: 17px;
      font-weight: 800;
      color: #0D381E;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5px;
    }
    th {
      background-color: #0D381E;
      color: #FFFFFF;
      font-weight: 700;
      text-align: left;
      padding: 6px 8px;
      border: 1px solid #0D381E;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      font-size: 9px;
    }
    th.right, td.right { text-align: right; }
    th.center, td.center { text-align: center; }
    td {
      padding: 6px 8px;
      border: 1px solid #DDE6DF;
      color: #1A201C;
      vertical-align: top;
    }
    tr:nth-child(even) td {
      background-color: #F8F9F5;
    }
    tr.totals-row td {
      background-color: #EDF2EC;
      font-weight: 800;
      color: #0D381E;
      border-top: 2px solid #0D381E;
      font-size: 10.5px;
    }
    .token-badge {
      display: inline-block;
      background: #FBF4EB;
      border: 1px solid #E5C39E;
      color: #D78B30;
      font-weight: 800;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 9.5px;
    }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 8.5px;
      font-weight: 700;
    }
    .payment-upi { background: #E8F5E9; color: #1B5E20; }
    .payment-cash { background: #E3F2FD; color: #0D47A1; }
    .payment-split { background: #FFF3E0; color: #E65100; }
    .payment-pending { background: #FFEBEE; color: #B71C1C; }
    .dish-col {
      max-width: 320px;
      line-height: 1.5;
      padding: 8px 10px;
      vertical-align: top;
      color: #2D3748;
    }
    .nowrap {
      white-space: nowrap;
    }
  </style>
</head>
<body>
  <div class="header-bar">
    <div class="brand-group">
      <h1>K Ō J I</h1>
      <p>Asian Crafted Fusion — Sales & Orders Report</p>
    </div>
    <div class="report-meta">
      <div class="period-tag">Period: ${escapeHtml(periodLabel)}</div>
      <div class="gen-time">Generated on: ${nowFormatted}</div>
    </div>
  </div>

  <div class="summary-boxes">
    <div class="summary-card">
      <div class="summary-title">Total Orders</div>
      <div class="summary-value">${orders.length}</div>
    </div>
    <div class="summary-card">
      <div class="summary-title">UPI Revenue</div>
      <div class="summary-value">₹${totalUpi.toLocaleString('en-IN')}</div>
    </div>
    <div class="summary-card">
      <div class="summary-title">Cash Revenue</div>
      <div class="summary-value">₹${totalCash.toLocaleString('en-IN')}</div>
    </div>
    <div class="summary-card highlight">
      <div class="summary-title">Total Revenue</div>
      <div class="summary-value">₹${totalRevenue.toLocaleString('en-IN')}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="center" style="width: 55px;">Token</th>
        <th style="width: 130px;">Date & Time</th>
        <th style="width: 110px;">Customer</th>
        <th class="center" style="width: 90px;">Phone</th>
        <th>Dishes Ordered</th>
        <th class="center" style="width: 85px;">Payment Mode</th>
        <th class="right" style="width: 75px;">UPI (₹)</th>
        <th class="right" style="width: 75px;">Cash (₹)</th>
        <th class="right" style="width: 85px;">Total (₹)</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr class="totals-row">
        <td colspan="6" style="text-align: right; padding-right: 14px;">GRAND TOTALS (${orders.length} Orders)</td>
        <td class="right">₹${totalUpi.toLocaleString('en-IN')}</td>
        <td class="right">₹${totalCash.toLocaleString('en-IN')}</td>
        <td class="right">₹${totalRevenue.toLocaleString('en-IN')}</td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
};

/**
 * Filtered Landscape A4 PDF Report Export supporting Today, Last 7 Days, Custom Range, and All Time.
 * Uses expo-print to generate a formatted PDF and expo-sharing to share.
 */
export const exportOrdersReportPdf = async (
  rangeOption: DateRangeOption,
  customStart?: Date,
  customEnd?: Date
): Promise<void> => {
  const allOrders = await getOrders();
  if (allOrders.length === 0) {
    throw new Error('No orders found for the selected period.');
  }

  const { filtered, startFormatted, endFormatted } = filterOrdersForExport(
    allOrders,
    rangeOption,
    customStart,
    customEnd
  );

  if (filtered.length === 0) {
    throw new Error('No orders found for the selected period.');
  }

  const periodLabel = rangeOption === 'all'
    ? 'All Time'
    : `${startFormatted} to ${endFormatted}`;

  const html = generatePdfHtmlFromOrders(filtered, periodLabel);

  const { base64 } = await Print.printToFileAsync({
    html,
    width: 842,
    height: 595,
    base64: true,
  });

  if (!base64) {
    throw new Error('Failed to generate PDF data');
  }

  const dateLabel = rangeOption === 'all'
    ? 'all-time'
    : `${startFormatted}-to-${endFormatted}`;

  const docDir = FileSystem.documentDirectory || FileSystem.cacheDirectory || '';
  const fileUri = `${docDir}koji-sales-report-${dateLabel}.pdf`;

  await FileSystem.writeAsStringAsync(fileUri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const isAvailable = await Sharing.isAvailableAsync();
  if (!isAvailable) {
    throw new Error('Sharing is not available on this device');
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Export Kōji Sales Report',
    UTI: 'com.adobe.pdf',
  });
};

/**
 * Filtered CSV Report Export supporting Today, Last 7 Days, Custom Range, and All Time.
 * Generates an RFC 4180 compliant CSV file with UTF-8 BOM encoding and Excel formula-safe phone numbers.
 * Saves file named `koji-report-[startDate]-to-[endDate].csv`.
 */
export const exportOrdersReport = async (
  rangeOption: DateRangeOption,
  customStart?: Date,
  customEnd?: Date
): Promise<void> => {
  const allOrders = await getOrders();
  if (allOrders.length === 0) {
    throw new Error('No orders found for the selected period.');
  }

  const { filtered, startFormatted, endFormatted } = filterOrdersForExport(
    allOrders,
    rangeOption,
    customStart,
    customEnd
  );

  if (filtered.length === 0) {
    throw new Error('No orders found for the selected period.');
  }

  const fileName = `koji-report-${startFormatted}-to-${endFormatted}.csv`;
  const fileContent = generateCsvFromOrders(filtered);

  const cacheDir = FileSystem.cacheDirectory || '';
  const fileUri = `${cacheDir}${fileName}`;

  await FileSystem.writeAsStringAsync(fileUri, fileContent, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const isAvailable = await Sharing.isAvailableAsync();
  if (!isAvailable) {
    throw new Error('Sharing is not available on this device');
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: 'text/csv',
    dialogTitle: `Export Kōji Report (${startFormatted} to ${endFormatted})`,
    UTI: 'public.comma-separated-values-text',
  });
};

/**
 * Backward compatibility alias for exportOrdersReport
 */
export const exportOrdersReportCsv = exportOrdersReport;

/**
 * Deduplicated Customer Directory & vCard 3.0 (.vcf) Export
 */
export interface CustomerRecord {
  phone: string;       // Clean 10-digit mobile number
  name: string;        // Latest non-empty customer name
  visitCount: number;  // Total orders placed
  lastVisit: string;   // Most recent order ISO timestamp
}

export const HOLIDAY_ANNOUNCEMENT_MSG =
  "Hey there! 🍣 Kōji is taking a short break and will be closed Today.\nWe’ll be back rolling fresh sushi and serving your favorites from tomorrow at our usual evening hours. See you soon!";

export const extractUniqueCustomers = (ordersList: Order[]): CustomerRecord[] => {
  interface InternalCustomer extends CustomerRecord {
    lastVisitMs: number;
  }

  const customerMap = new Map<string, InternalCustomer>();

  // Single-pass O(N) aggregation tracking newest order timestamp per phone
  for (let i = 0; i < ordersList.length; i++) {
    const ord = ordersList[i];
    if (!ord.customerPhone) continue;
    const cleanPhone = ord.customerPhone.replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length < 10) continue;

    const ordMs = Date.parse(ord.timestamp) || 0;
    const trimmedName = ord.customerName ? ord.customerName.trim() : '';
    const existing = customerMap.get(cleanPhone);

    if (existing) {
      existing.visitCount += 1;
      if (ordMs >= existing.lastVisitMs) {
        existing.lastVisitMs = ordMs;
        existing.lastVisit = ord.timestamp;
        if (trimmedName) {
          existing.name = trimmedName;
        }
      } else if (existing.name === 'Guest' && trimmedName) {
        existing.name = trimmedName;
      }
    } else {
      customerMap.set(cleanPhone, {
        phone: cleanPhone,
        name: trimmedName || 'Guest',
        visitCount: 1,
        lastVisit: ord.timestamp,
        lastVisitMs: ordMs,
      });
    }
  }

  // Sort deduplicated customers once by visitCount descending, then recency
  return Array.from(customerMap.values())
    .sort((a, b) => b.visitCount - a.visitCount || b.lastVisitMs - a.lastVisitMs)
    .map(({ lastVisitMs: _ms, ...record }) => record);
};

export const CONTACT_SYNC_ACCOUNT_KEY = '@koji_contact_sync_account';

export interface ContactSyncAccount {
  containerId: string;
  accountName: string;
  accountType?: string;
}

export const getContactSyncAccount = async (): Promise<ContactSyncAccount | null> => {
  try {
    const raw = await AsyncStorage.getItem(CONTACT_SYNC_ACCOUNT_KEY);
    if (raw) return JSON.parse(raw);
  } catch { }
  return null;
};

export const setContactSyncAccount = async (
  account: ContactSyncAccount | null
): Promise<void> => {
  try {
    if (!account) {
      await AsyncStorage.removeItem(CONTACT_SYNC_ACCOUNT_KEY);
    } else {
      await AsyncStorage.setItem(CONTACT_SYNC_ACCOUNT_KEY, JSON.stringify(account));
    }
    void syncSettingsToSupabase();
  } catch { }
};

export const getAvailableContactContainers = async (requestIfMissing = true): Promise<Contacts.Container[]> => {
  const perm = await Contacts.getPermissionsAsync();
  if (perm.status !== 'granted') {
    if (!requestIfMissing) return [];
    const { status } = await Contacts.requestPermissionsAsync();
    if (status !== 'granted') {
      throw new Error('Contacts permission denied. Please grant Contacts permission in device settings.');
    }
  }
  try {
    const containers = await Contacts.getContainersAsync({});
    return containers || [];
  } catch {
    return [];
  }
};

/**
 * Generates a vCard 3.0 (.vcf) file and opens it via native system sharing
 * allowing the user to select their desired Google Account to import contacts directly.
 */
export const importCustomersViaVcf = async (
  customers: CustomerRecord[]
): Promise<void> => {
  if (customers.length === 0) {
    throw new Error('No customers found in order history to import.');
  }

  const vcardEntries = customers.map((c) => {
    const cleanPhone = c.phone.replace(/\D/g, '').slice(-10);
    const formattedPhone = `+91${cleanPhone}`;
    const displayName =
      c.name && c.name !== 'Guest'
        ? `Koji - ${c.name.trim()}`
        : `Koji - Customer ${cleanPhone.slice(-4)}`;
    return [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${displayName}`,
      `TEL;TYPE=CELL:${formattedPhone}`,
      'NOTE:Koji POS Customer',
      'END:VCARD',
    ].join('\n');
  });

  const vcfContent = vcardEntries.join('\n\n') + '\n';
  const cacheDir = FileSystem.cacheDirectory || '';
  const fileUri = `${cacheDir}koji-customers.vcf`;

  await FileSystem.writeAsStringAsync(fileUri, vcfContent, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const isAvailable = await Sharing.isAvailableAsync();
  if (!isAvailable) {
    throw new Error('Sharing is not available on this device');
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: 'text/x-vcard',
    dialogTitle: 'Import Kōji Customers to Google Account',
    UTI: 'public.vcard',
  });
};

export const exportCustomerContactsVcf = importCustomersViaVcf;

export interface ContactSyncResult {
  addedCount: number;
  skippedCount: number;
  totalUnique: number;
  accountName?: string;
}

export const syncCustomerContactsToPhone = async (
  customers: CustomerRecord[],
  targetContainerId?: string,
  targetAccountName?: string
): Promise<ContactSyncResult> => {
  if (customers.length === 0) {
    return { addedCount: 0, skippedCount: 0, totalUnique: 0, accountName: targetAccountName };
  }

  const { status } = await Contacts.requestPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Contacts permission denied. Please grant Contacts permission in device settings.');
  }

  // Fetch existing contacts from target container (or all contacts if container query not supported)
  let existingContacts: Contacts.Contact[] = [];
  try {
    const query: Contacts.ContactQuery = {
      fields: [Contacts.Fields.PhoneNumbers],
    };
    if (targetContainerId) {
      query.containerId = targetContainerId;
    }
    const resp = await Contacts.getContactsAsync(query);
    existingContacts = resp.data || [];
  } catch {
    const resp = await Contacts.getContactsAsync({
      fields: [Contacts.Fields.PhoneNumbers],
    });
    existingContacts = resp.data || [];
  }

  const existingNumbersSet = new Set<string>();
  if (existingContacts && existingContacts.length > 0) {
    for (const c of existingContacts) {
      if (c.phoneNumbers) {
        for (const p of c.phoneNumbers) {
          if (p.number) {
            const clean = p.number.replace(/\D/g, '').slice(-10);
            if (clean.length === 10) {
              existingNumbersSet.add(clean);
            }
          }
        }
      }
    }
  }

  let addedCount = 0;
  let skippedCount = 0;

  for (const cust of customers) {
    const cleanPhone = cust.phone.replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) continue;

    if (existingNumbersSet.has(cleanPhone)) {
      skippedCount++;
    } else {
      const displayName =
        cust.name && cust.name !== 'Guest'
          ? cust.name.trim()
          : `Customer ${cleanPhone.slice(-4)}`;

      const contactPayload: Contacts.Contact = {
        contactType: Contacts.ContactTypes.Person,
        firstName: `Koji - ${displayName}`,
        name: `Koji - ${displayName}`,
        note: 'Koji POS Customer',
        phoneNumbers: [
          {
            label: 'mobile',
            number: `+91${cleanPhone}`,
          },
        ],
      };

      if (targetContainerId) {
        await Contacts.addContactAsync(contactPayload, targetContainerId);
      } else {
        await Contacts.addContactAsync(contactPayload);
      }
      existingNumbersSet.add(cleanPhone);
      addedCount++;
    }
  }

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch { }

  return {
    addedCount,
    skippedCount,
    totalUnique: customers.length,
    accountName: targetAccountName,
  };
};

export const HOLIDAY_SENT_STORAGE_PREFIX = '@koji_holiday_sent_';

export const getHolidaySentPhones = async (dateKey: string): Promise<string[]> => {
  try {
    const raw = await AsyncStorage.getItem(`${HOLIDAY_SENT_STORAGE_PREFIX}${dateKey}`);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch { }
  return [];
};

export const markHolidaySentPhone = async (
  dateKey: string,
  phone: string
): Promise<string[]> => {
  try {
    const current = await getHolidaySentPhones(dateKey);
    const updated = Array.from(new Set([...current, phone]));
    await AsyncStorage.setItem(
      `${HOLIDAY_SENT_STORAGE_PREFIX}${dateKey}`,
      JSON.stringify(updated)
    );
    return updated;
  } catch {
    return [];
  }
};

// ==========================================
// SUSHI QUEUE WAIT-TIME ESTIMATOR
// ==========================================

export const SUSHI_WAIT_OFFSET_KEY = '@koji_sushi_wait_offset';

/**
 * Accurately determines if an item belongs to the "Sushi" category.
 * Explicitly excludes "Wok & Crisp", "Rice & Noodles", "Mocktail", beverages, and packaged goods.
 */
export const isSushiItem = (
  item: { category?: string; id?: string; name?: string },
  menuItems?: MenuItem[]
): boolean => {
  if (item.category) {
    const cat = item.category.trim().toLowerCase();
    if (cat === 'sushi') return true;
    if (
      cat === 'wok & crisp' ||
      cat === 'rice & noodles' ||
      cat === 'mocktail' ||
      cat === 'beverage' ||
      cat === 'beverages' ||
      cat.includes('wok') ||
      cat.includes('noodle') ||
      cat.includes('rice') ||
      cat.includes('mocktail') ||
      cat.includes('drink')
    ) {
      return false;
    }
  }

  // Fallback: match by ID or Name against complete menu list if available
  if (menuItems && menuItems.length > 0) {
    const found = menuItems.find(
      (m) =>
        (item.id && m.id === item.id) ||
        (item.name && m.name.trim().toLowerCase() === item.name.trim().toLowerCase())
    );
    if (found && found.category) {
      const fCat = found.category.trim().toLowerCase();
      if (fCat === 'sushi') return true;
      if (
        fCat === 'wok & crisp' ||
        fCat === 'rice & noodles' ||
        fCat === 'mocktail' ||
        fCat.includes('wok') ||
        fCat.includes('noodle') ||
        fCat.includes('rice') ||
        fCat.includes('mocktail')
      ) {
        return false;
      }
    }
  }

  // Fallback name/ID pattern checks
  if (item.id && item.id.toLowerCase().startsWith('sushi')) return true;
  if (
    item.name &&
    (item.name.toLowerCase().includes('sushi') ||
      item.name.toLowerCase().includes('roll') ||
      item.name.toLowerCase().includes('nigiri') ||
      item.name.toLowerCase().includes('maki'))
  ) {
    return true;
  }

  return false;
};

export const isVegItem = (
  item: { isVeg?: boolean; id?: string; name?: string },
  menuItems?: MenuItem[]
): boolean => {
  if (typeof item.isVeg === 'boolean') {
    return item.isVeg;
  }
  if (menuItems && menuItems.length > 0) {
    const found = menuItems.find(
      (m) =>
        (item.id && m.id === item.id) ||
        (item.name && m.name.trim().toLowerCase() === item.name.trim().toLowerCase())
    );
    if (found && typeof found.isVeg === 'boolean') {
      return found.isVeg;
    }
  }
  return true;
};

export const isVegSushiItem = (
  item: { category?: string; id?: string; name?: string; isVeg?: boolean },
  menuItems?: MenuItem[]
): boolean => {
  return isSushiItem(item, menuItems) && isVegItem(item, menuItems);
};

export const isNonVegSushiItem = (
  item: { category?: string; id?: string; name?: string; isVeg?: boolean },
  menuItems?: MenuItem[]
): boolean => {
  return isSushiItem(item, menuItems) && !isVegItem(item, menuItems);
};

export const calculateStationWaitEstimate = (count: number): StationWaitEstimate => {
  const rawMinutes = count * 3.5;
  const windowData = formatWaitWindow(rawMinutes);
  return {
    pendingCount: count,
    rawMinutes,
    totalMinutes: rawMinutes,
    minMinutes: windowData.min,
    maxMinutes: windowData.max,
    formattedRange: windowData.formattedRange,
    compactRange: windowData.compactRange,
    urgencyLevel: windowData.urgencyLevel,
  };
};

const COMPLETED_OR_CLOSED_STATUSES = new Set([
  'completed',
  'cancelled',
  'delivered',
  'served',
  'ready',
]);

const ACTIVE_KITCHEN_STATUSES = new Set(['pending', 'preparing']);

/**
 * Returns true strictly for today's active kitchen orders (excludes completed,
 * delivered, served, ready, cancelled, express drink sales, and previous days' orders).
 */
export const isActiveKitchenOrderToday = (order: Order): boolean => {
  if (!order || !isOrderFromToday(order.timestamp)) {
    return false;
  }
  if (order.isExpressDrink || order.token === 'QD') {
    return false;
  }
  const normalizedStatus = String(order.status || 'preparing').trim().toLowerCase();
  if (COMPLETED_OR_CLOSED_STATUSES.has(normalizedStatus)) {
    return false;
  }
  return ACTIVE_KITCHEN_STATUSES.has(normalizedStatus);
};

/**
 * Returns remaining unserved quantity for an active kitchen item (0 if completed/served/cancelled).
 */
export const getPendingItemQuantity = (item: CartItem): number => {
  if (!item) return 0;
  const itemStatus = String(item.status || 'pending').trim().toLowerCase();
  if (COMPLETED_OR_CLOSED_STATUSES.has(itemStatus)) {
    return 0;
  }
  const qty = typeof item.quantity === 'number' ? item.quantity : 0;
  const served =
    typeof item.servedQuantity === 'number'
      ? item.servedQuantity
      : ((item as any).servedCount || 0);
  return Math.max(0, qty - Math.max(0, served));
};

export const calculateAllWaitEstimates = async (options?: {
  ordersOverride?: Order[];
  menuItemsOverride?: MenuItem[];
}): Promise<AllWaitEstimates> => {
  const orders = options?.ordersOverride || (await getOrders());
  const menuItems = options?.menuItemsOverride || (await getMenuItems());

  const activeOrders = orders.filter(isActiveKitchenOrderToday);

  let pendingVegSushi = 0;
  let pendingNonVegSushi = 0;
  let pendingKitchen = 0;

  for (const order of activeOrders) {
    if (!Array.isArray(order.items)) continue;
    for (const item of order.items) {
      const pending = getPendingItemQuantity(item);
      if (pending <= 0) continue;

      if (isSushiItem(item, menuItems)) {
        if (isVegItem(item, menuItems)) {
          pendingVegSushi += pending;
        } else {
          pendingNonVegSushi += pending;
        }
      } else if (isKitchenItem(item, menuItems)) {
        pendingKitchen += pending;
      }
    }
  }

  return {
    vegSushi: calculateStationWaitEstimate(pendingVegSushi),
    nonVegSushi: calculateStationWaitEstimate(pendingNonVegSushi),
    kitchen: calculateStationWaitEstimate(pendingKitchen),
  };
};

/**
 * Rounds raw minutes into customer-friendly 5-minute windows and urgency levels.
 * e.g. 0m -> "No wait • Immediate", 3.5m -> "~5–10 mins", 17.5m -> "~20–25 mins".
 */
export const formatWaitWindow = (
  minutes: number
): {
  formattedRange: string;
  compactRange: string;
  min: number;
  max: number;
  urgencyLevel: 'low' | 'medium' | 'high';
} => {
  if (minutes <= 0) {
    return {
      formattedRange: '0m',
      compactRange: '0m',
      min: 0,
      max: 0,
      urgencyLevel: 'low',
    };
  }

  const ceil5 = Math.ceil(minutes / 5) * 5;
  const formattedRange = `${ceil5}m`;
  const compactRange = `${ceil5}m`;

  let urgencyLevel: 'low' | 'medium' | 'high' = 'low';
  if (ceil5 <= 10) {
    urgencyLevel = 'low';
  } else if (ceil5 <= 25) {
    urgencyLevel = 'medium';
  } else {
    urgencyLevel = 'high';
  }

  return { formattedRange, compactRange, min: ceil5, max: ceil5, urgencyLevel };
};

export const getSushiWaitOffset = async (): Promise<number> => {
  try {
    const val = await AsyncStorage.getItem(SUSHI_WAIT_OFFSET_KEY);
    if (val !== null) {
      const parsed = parseInt(val, 10);
      return isNaN(parsed) ? 0 : parsed;
    }
  } catch { }
  return 0;
};

export const setSushiWaitOffset = async (offset: number): Promise<void> => {
  try {
    await AsyncStorage.setItem(SUSHI_WAIT_OFFSET_KEY, offset.toString());
    void syncSettingsToSupabase();
  } catch { }
};

/**
 * Calculates live estimated wait time based strictly on unserved sushi items across active orders.
 * Each unserved sushi roll accounts for 3.5 minutes of preparation time.
 * "Wok & Crisp", "Rice & Noodles", and "Mocktail" dishes contribute 0 minutes.
 */
export const calculateSushiWaitEstimate = async (
  options: SushiWaitOptions = {}
): Promise<SushiWaitEstimate> => {
  const {
    manualOffsetMins = 0,
    additionalSushiQty = 0,
    ordersOverride,
    menuItemsOverride,
  } = options;

  const orders = ordersOverride || (await getOrders());
  const menuItems = menuItemsOverride || (await getMenuItems());

  const activeOrders = orders.filter(isActiveKitchenOrderToday);

  let pendingSushiCount = 0;
  for (const order of activeOrders) {
    if (!Array.isArray(order.items)) continue;
    for (const item of order.items) {
      if (!isSushiItem(item, menuItems)) continue;
      pendingSushiCount += getPendingItemQuantity(item);
    }
  }

  const effectiveCount = pendingSushiCount + Math.max(0, additionalSushiQty);
  const rawMinutes = effectiveCount * 3.5;
  const totalMinutes = Math.max(0, rawMinutes + manualOffsetMins);

  const windowData = formatWaitWindow(totalMinutes);

  return {
    pendingSushiCount,
    rawMinutes,
    manualOffsetMins,
    totalMinutes,
    minMinutes: windowData.min,
    maxMinutes: windowData.max,
    formattedRange: windowData.formattedRange,
    compactRange: windowData.compactRange,
    urgencyLevel: windowData.urgencyLevel,
  };
};

export const KITCHEN_WAIT_OFFSET_KEY = '@koji_kitchen_wait_offset';

/**
 * Accurately determines if an item belongs to the "Kitchen" categories ("Wok & Crisp" or "Rice & Noodles").
 * Explicitly excludes "Sushi", "Mocktail", beverages, and packaged goods.
 */
export const isKitchenItem = (
  item: { category?: string; id?: string; name?: string },
  menuItems?: MenuItem[]
): boolean => {
  if (item.category) {
    const cat = item.category.trim().toLowerCase();
    if (cat === 'wok & crisp' || cat === 'rice & noodles') return true;
    if (
      cat === 'sushi' ||
      cat === 'mocktail' ||
      cat === 'beverage' ||
      cat === 'beverages' ||
      cat.includes('sushi') ||
      cat.includes('roll') ||
      cat.includes('mocktail') ||
      cat.includes('drink')
    ) {
      return false;
    }
  }

  // Fallback: match by ID or Name against complete menu list if available
  if (menuItems && menuItems.length > 0) {
    const found = menuItems.find(
      (m) =>
        (item.id && m.id === item.id) ||
        (item.name && m.name.trim().toLowerCase() === item.name.trim().toLowerCase())
    );
    if (found && found.category) {
      const fCat = found.category.trim().toLowerCase();
      if (fCat === 'wok & crisp' || fCat === 'rice & noodles') return true;
      if (
        fCat === 'sushi' ||
        fCat === 'mocktail' ||
        fCat.includes('sushi') ||
        fCat.includes('roll') ||
        fCat.includes('mocktail')
      ) {
        return false;
      }
    }
  }

  // Fallback name/ID pattern checks
  if (
    item.id &&
    (item.id.toLowerCase().startsWith('wok') ||
      item.id.toLowerCase().startsWith('rice') ||
      item.id.toLowerCase().startsWith('noodle'))
  ) {
    return true;
  }
  if (
    item.name &&
    (item.name.toLowerCase().includes('wok') ||
      item.name.toLowerCase().includes('noodle') ||
      item.name.toLowerCase().includes('rice') ||
      item.name.toLowerCase().includes('pad thai') ||
      item.name.toLowerCase().includes('ramen') ||
      item.name.toLowerCase().includes('crispy corn') ||
      item.name.toLowerCase().includes('fried chicken') ||
      item.name.toLowerCase().includes('lotus stem'))
  ) {
    return true;
  }

  return false;
};

export const getKitchenWaitOffset = async (): Promise<number> => {
  try {
    const val = await AsyncStorage.getItem(KITCHEN_WAIT_OFFSET_KEY);
    if (val !== null) {
      const parsed = parseInt(val, 10);
      return isNaN(parsed) ? 0 : parsed;
    }
  } catch { }
  return 0;
};

export const setKitchenWaitOffset = async (offset: number): Promise<void> => {
  try {
    await AsyncStorage.setItem(KITCHEN_WAIT_OFFSET_KEY, offset.toString());
    void syncSettingsToSupabase();
  } catch { }
};

/**
 * Calculates live estimated wait time based strictly on unserved kitchen items ("Wok & Crisp" and "Rice & Noodles") across active orders.
 * Each unserved kitchen dish accounts for 3.5 minutes of preparation time.
 * "Sushi", "Mocktail", beverages, and packaged goods contribute 0 minutes.
 */
export const calculateKitchenWaitEstimate = async (
  options: KitchenWaitOptions = {}
): Promise<KitchenWaitEstimate> => {
  const {
    manualOffsetMins = 0,
    additionalKitchenQty = 0,
    ordersOverride,
    menuItemsOverride,
  } = options;

  const orders = ordersOverride || (await getOrders());
  const menuItems = menuItemsOverride || (await getMenuItems());

  const activeOrders = orders.filter(isActiveKitchenOrderToday);

  let pendingKitchenCount = 0;
  for (const order of activeOrders) {
    if (!Array.isArray(order.items)) continue;
    for (const item of order.items) {
      if (!isKitchenItem(item, menuItems)) continue;
      pendingKitchenCount += getPendingItemQuantity(item);
    }
  }

  const effectiveCount = pendingKitchenCount + Math.max(0, additionalKitchenQty);
  const rawMinutes = effectiveCount * 3.5;
  const totalMinutes = Math.max(0, rawMinutes + manualOffsetMins);

  const windowData = formatWaitWindow(totalMinutes);

  return {
    pendingKitchenCount,
    rawMinutes,
    manualOffsetMins,
    totalMinutes,
    minMinutes: windowData.min,
    maxMinutes: windowData.max,
    formattedRange: windowData.formattedRange,
    compactRange: windowData.compactRange,
    urgencyLevel: windowData.urgencyLevel,
  };
};


