import { AvailabilityStatus, KotBatch, MenuItem, Order } from '../types';

/**
 * Formats a Date or ISO timestamp into local device `YYYY-MM-DD` (never UTC),
 * ensuring late-night / IST evening shifts never roll over prematurely.
 */
export function getLocalDateKey(input: Date | string = new Date()): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function toEpochMs(iso?: string | null): number {
  if (!iso || typeof iso !== 'string') return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getOrderCreatedMs(order: Order): number {
  return toEpochMs(order.createdAt) || toEpochMs(order.timestamp);
}

export function getOrderFreshnessMs(order: Order): number {
  let latest = Math.max(
    toEpochMs(order.updatedAt),
    toEpochMs(order.completedAt),
    toEpochMs(order.notifiedAt),
    toEpochMs(order.createdAt),
    toEpochMs(order.timestamp)
  );

  if (Array.isArray(order.payments)) {
    for (const payment of order.payments) {
      latest = Math.max(latest, toEpochMs(payment?.paidAt));
    }
  }

  if (Array.isArray(order.items)) {
    for (const item of order.items) {
      latest = Math.max(
        latest,
        toEpochMs(item?.addedAt),
        toEpochMs(item?.printedAt),
        toEpochMs(item?.notifiedAt)
      );
    }
  }

  return latest;
}

export function getOrderProgressionScore(order: Order): number {
  let statusWeight = 0;
  if (order.status === 'cancelled' || order.status === 'Cancelled') statusWeight = 3;
  else if (order.status === 'completed') statusWeight = 2;
  else if (order.status === 'preparing') statusWeight = 1;

  const paid = typeof order.amountPaid === 'number' ? order.amountPaid : 0;
  const itemCount = Array.isArray(order.items) ? order.items.length : 0;
  return statusWeight * 100000 + paid + itemCount * 0.01;
}

/**
 * Safely merges local and cloud orders by `order.id`.
 * Keeps the version with the newer freshness timestamp (`updatedAt`/`completedAt`/`createdAt`)
 * and returns the combined history sorted newest-first by `createdAt` (or `timestamp`).
 */
export function mergeOrderArrays(
  localOrders: Order[],
  cloudOrders: Order[]
): Order[] {
  const byId = new Map<string, Order>();

  const upsert = (candidate: Order) => {
    if (!candidate || typeof candidate.id !== 'string' || !candidate.id) {
      return;
    }

    const existing = byId.get(candidate.id);
    if (!existing) {
      byId.set(candidate.id, candidate);
      return;
    }

    const existingFreshness = getOrderFreshnessMs(existing);
    const candidateFreshness = getOrderFreshnessMs(candidate);

    if (candidateFreshness > existingFreshness) {
      byId.set(candidate.id, candidate);
    } else if (
      candidateFreshness === existingFreshness &&
      getOrderProgressionScore(candidate) >= getOrderProgressionScore(existing)
    ) {
      byId.set(candidate.id, candidate);
    }
  };

  for (const order of localOrders) {
    upsert(order);
  }
  for (const order of cloudOrders) {
    upsert(order);
  }

  return Array.from(byId.values()).sort(
    (a, b) => getOrderCreatedMs(b) - getOrderCreatedMs(a)
  );
}

export const LOCAL_ORDER_RETENTION_DAYS = 14;

/**
 * Returns the ISO timestamp corresponding to local midnight `days` ago.
 */
export function getLocalOrderRetentionCutoffIso(
  days: number = LOCAL_ORDER_RETENTION_DAYS,
  now: Date = new Date()
): string {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  cutoff.setDate(cutoff.getDate() - days);
  cutoff.setHours(0, 0, 0, 0);
  return cutoff.toISOString();
}

/**
 * Determines whether an order should stay in local `koji_orders_cache` (AsyncStorage).
 * Keeps any order that is:
 * - Created on or after `cutoffIso` (last 14 local calendar days)
 * - Still in progress (`preparing`) or unpaid (non-cancelled)
 * - Currently referenced by a pending item in `koji_pending_sync_queue`
 */
export function shouldKeepOrderLocally(
  order: Order,
  cutoffIso: string,
  pendingOrderIds?: Set<string>
): boolean {
  if (!order || typeof order.id !== 'string' || !order.id) {
    return false;
  }
  if (pendingOrderIds?.has(order.id)) {
    return true;
  }

  const cutoffMs = toEpochMs(cutoffIso);
  const createdMs = getOrderCreatedMs(order);
  if (cutoffMs > 0 && createdMs >= cutoffMs) {
    return true;
  }

  const statusLower = String(order.status || '').trim().toLowerCase();
  if (statusLower === 'cancelled') {
    return false;
  }
  if (statusLower === 'preparing' || statusLower === 'pending') {
    return true;
  }
  if (!isOrderSettledPaid(order)) {
    return true;
  }

  return false;
}

export function parseOrdersJson(raw?: string | null): Order[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Order[]) : [];
  } catch {
    return [];
  }
}

/**
 * Single source of truth for whether an order's bill is settled / paid.
 * Recognizes `'Paid'`, `'paid'`, `'Completed'`, `isPaid === true`,
 * completed orders without an explicit unpaid/partial/refunded status,
 * or completed orders with a recorded payment method.
 */
export function isOrderSettledPaid(order: Partial<Order>): boolean {
  const ps = String(order.paymentStatus || '').trim().toLowerCase();
  if (ps === 'refunded' || ps === 'unpaid' || ps === 'partial') {
    return false;
  }
  if (order.isPaid === true || ps === 'paid' || ps === 'completed') {
    return true;
  }

  const orderStatus = String(order.status || '').trim().toLowerCase();
  const hasCompletedStatus =
    orderStatus === 'completed' || orderStatus === 'delivered';
  if (!hasCompletedStatus) {
    return false;
  }

  // If explicitly flagged unpaid (e.g. "Mark Done Keep Unpaid" or toggled to Pending)
  // without a payment method, keep it pending.
  if (order.isPaid === false && !order.paymentMethod) {
    return false;
  }

  return true;
}

export function normalizeMenuCategory(category?: string): string {
  return (category || '').trim().toLowerCase();
}

export function isAvailabilityStatus(val: unknown): val is AvailabilityStatus {
  return val === 'available' || val === 'sold_out' || val === 'off_menu';
}

/**
 * Resolves the 3-state availability status (`available` | `sold_out` | `off_menu`),
 * falling back cleanly to `isAvailable === false ? 'sold_out' : 'available'` for legacy items.
 */
export function getMenuItemAvailabilityStatus(
  item?: Pick<MenuItem, 'availabilityStatus' | 'isAvailable'> | null
): AvailabilityStatus {
  if (!item) return 'available';
  if (isAvailabilityStatus(item.availabilityStatus)) {
    return item.availabilityStatus;
  }
  return item.isAvailable === false ? 'sold_out' : 'available';
}

/**
 * Returns a copy of `item` with `availabilityStatus` and legacy `isAvailable` synchronized.
 */
export function withSyncedAvailability<T extends MenuItem>(
  item: T,
  explicitStatus?: AvailabilityStatus
): T {
  const status = explicitStatus ?? getMenuItemAvailabilityStatus(item);
  return {
    ...item,
    availabilityStatus: status,
    isAvailable: status === 'available',
  };
}

/**
 * Inserts a menu item into its category block:
 * - Veg (`isVeg === true`): immediately after the last Veg item in that category
 *   (or at the start of that category's block if the category has no Veg items yet).
 * - Non-Veg (`isVeg === false`): immediately after the last item in that category.
 * - New/unseen category: appended at the end of the menu list.
 */
export function insertMenuItemInCategoryOrder(
  items: MenuItem[],
  newItem: MenuItem
): MenuItem[] {
  const targetCategory = normalizeMenuCategory(newItem.category);
  let firstCategoryIndex = -1;
  let lastCategoryIndex = -1;
  let lastVegInCategoryIndex = -1;

  for (let i = 0; i < items.length; i++) {
    if (normalizeMenuCategory(items[i].category) === targetCategory) {
      if (firstCategoryIndex === -1) {
        firstCategoryIndex = i;
      }
      lastCategoryIndex = i;
      if (items[i].isVeg === true) {
        lastVegInCategoryIndex = i;
      }
    }
  }

  if (firstCategoryIndex === -1) {
    return [...items, newItem];
  }

  const insertIndex =
    newItem.isVeg === true
      ? lastVegInCategoryIndex !== -1
        ? lastVegInCategoryIndex + 1
        : firstCategoryIndex
      : lastCategoryIndex + 1;

  return [
    ...items.slice(0, insertIndex),
    newItem,
    ...items.slice(insertIndex),
  ];
}

/**
 * Returns `order.kotBatches` when present and non-empty; otherwise synthesizes
 * a single `Initial` batch from `order.items` (`isPrinted: true`) for legacy orders.
 */
export function getOrderKotBatches(order: Order): KotBatch[] {
  if (Array.isArray(order.kotBatches) && order.kotBatches.length > 0) {
    return order.kotBatches;
  }
  const activeItems = Array.isArray(order.items) ? order.items : [];
  return [
    {
      batchIndex: 0,
      label: 'Initial',
      items: activeItems,
      createdAt: order.createdAt || order.timestamp || new Date().toISOString(),
      isPrinted: true,
    },
  ];
}
