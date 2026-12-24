import { AllWaitEstimates, CartItem, KitchenWaitEstimate, KitchenWaitOptions, MenuItem, Order, StationWaitEstimate, SushiWaitEstimate, SushiWaitOptions } from '../../types';
import { isOrderFromToday } from './helpers';
import { getMenuItems } from './menuRepo';
import { getOrders } from './orderRepo';
import {
  getKitchenWaitOffset,
  getSushiWaitOffset,
} from './settingsRepo';

// ==========================================
// SUSHI QUEUE WAIT-TIME ESTIMATOR
// ==========================================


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



