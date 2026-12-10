import { MenuItem, Order } from '../types';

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

export function parseOrdersJson(raw?: string | null): Order[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Order[]) : [];
  } catch {
    return [];
  }
}

export function normalizeMenuCategory(category?: string): string {
  return (category || '').trim().toLowerCase();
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
