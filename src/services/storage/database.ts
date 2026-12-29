import AsyncStorage from '@react-native-async-storage/async-storage';
import { MenuItem, Order } from '../../types';
import {
  getLocalOrderRetentionCutoffIso,
  getMenuItemAvailabilityStatus,
  shouldKeepOrderLocally,
  withSyncedAvailability,
} from '../orderMerge';
import { MENU_STORAGE_KEY, STORAGE_KEY } from './helpers';

export const SQLITE_DB_NAME = 'koji_pos.db'; // Kept for export compatibility
export const SQLITE_MIGRATED_FLAG_KEY = '@koji_sqlite_migrated_v1';
export const LEGACY_SOLD_OUT_DATES_KEY = 'koji_sold_out_dates';
export const LEGACY_PENDING_SYNC_QUEUE_KEY = 'koji_pending_sync_queue';

export interface StoredPendingSyncTask {
  id: string;
  entity: string;
  action: string;
  recordId?: string;
  payload?: unknown;
  queuedAt: string;
}

// ==========================================
// IN-MEMORY CACHE (INSTANT <1ms READS)
// ==========================================

let ordersCache: Order[] | null = null;
let menuCache: MenuItem[] | null = null;
let soldOutDatesCache: Record<string, string> | null = null;
let pendingQueueCache: StoredPendingSyncTask[] | null = null;

// Serialized write chain so concurrent AsyncStorage writes never overwrite out-of-order
let writeChain: Promise<void> = Promise.resolve();

// Debounce timer specifically for `koji_orders_cache` (400 ms) so rapid dish taps coalesce
const ORDERS_PERSIST_DEBOUNCE_MS = 400;
let ordersPersistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingOrdersPersistPayload: string | null = null;
let hasPendingOrdersPersist = false;

export function runSerialized<T>(task: () => Promise<T>): Promise<T> {
  const next = writeChain.then(task, task);
  writeChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function schedulePersist(key: string, value: string | null): void {
  void runSerialized(async () => {
    try {
      if (value === null) {
        await AsyncStorage.removeItem(key);
      } else {
        await AsyncStorage.setItem(key, value);
      }
    } catch {
      // Non-fatal: in-memory state remains authoritative until next write
    }
  });
}

/**
 * Immediately flushes any debounced `koji_orders_cache` write (used on AppState backgrounding & sign-out).
 */
export async function flushPendingOrdersPersist(): Promise<void> {
  if (ordersPersistTimer) {
    clearTimeout(ordersPersistTimer);
    ordersPersistTimer = null;
  }
  if (!hasPendingOrdersPersist) {
    await writeChain;
    return;
  }
  const valueToWrite = pendingOrdersPersistPayload;
  pendingOrdersPersistPayload = null;
  hasPendingOrdersPersist = false;

  await runSerialized(async () => {
    try {
      if (valueToWrite === null) {
        await AsyncStorage.removeItem(STORAGE_KEY);
      } else {
        await AsyncStorage.setItem(STORAGE_KEY, valueToWrite);
      }
    } catch {
      // Non-fatal
    }
  });
}

function getPendingOrderIdsFromCache(): Set<string> {
  const ids = new Set<string>();
  if (pendingQueueCache) {
    for (const task of pendingQueueCache) {
      if (task.entity === 'order' && task.recordId) {
        ids.add(task.recordId);
      }
    }
  }
  return ids;
}

function scheduleOrdersPersist(nextOrders: Order[] | null): void {
  if (nextOrders === null) {
    pendingOrdersPersistPayload = null;
  } else {
    const cutoffIso = getLocalOrderRetentionCutoffIso();
    const pendingIds = getPendingOrderIdsFromCache();
    const trimmed = nextOrders.filter((order) =>
      shouldKeepOrderLocally(order, cutoffIso, pendingIds)
    );
    ordersCache = trimmed;
    pendingOrdersPersistPayload = JSON.stringify(trimmed);
  }
  hasPendingOrdersPersist = true;

  if (ordersPersistTimer) {
    clearTimeout(ordersPersistTimer);
  }
  ordersPersistTimer = setTimeout(() => {
    ordersPersistTimer = null;
    void flushPendingOrdersPersist();
  }, ORDERS_PERSIST_DEBOUNCE_MS);
}

function safeParseArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function sortMenuBySortOrder(items: MenuItem[]): MenuItem[] {
  if (!items.some((item) => typeof item.sortOrder === 'number')) {
    return items;
  }
  return [...items].sort(
    (a, b) =>
      (a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
      (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
  );
}

/**
 * No-op compatibility shim — storage now uses AsyncStorage + in-memory cache directly.
 */
export async function ensureSqliteMigrated(): Promise<void> {
  return Promise.resolve();
}

export async function getDatabase(): Promise<null> {
  return null;
}

// ==========================================
// ORDERS CACHE + ASYNCSTORAGE HELPERS
// ==========================================

export async function dbGetAllOrders(): Promise<Order[]> {
  if (ordersCache !== null) {
    return [...ordersCache];
  }
  const raw = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
  const parsed = safeParseArray<Order>(raw).filter(
    (o) => o && typeof o.id === 'string' && o.id.length > 0
  );
  ordersCache = parsed;
  return [...ordersCache];
}

export async function dbUpsertOrder(order: Order): Promise<void> {
  if (!order || typeof order.id !== 'string' || !order.id) return;
  const current = await dbGetAllOrders();
  const idx = current.findIndex((o) => o.id === order.id);
  const next =
    idx >= 0
      ? current.map((o, i) => (i === idx ? order : o))
      : [order, ...current];
  ordersCache = next;
  scheduleOrdersPersist(next);
}

export async function dbDeleteOrders(orderIds: string[]): Promise<void> {
  const validSet = new Set(orderIds.filter((id) => typeof id === 'string' && id.length > 0));
  if (validSet.size === 0) return;
  const current = await dbGetAllOrders();
  const next = current.filter((o) => !validSet.has(o.id));
  ordersCache = next;
  scheduleOrdersPersist(next);
}

export async function dbReplaceAllOrders(orders: Order[]): Promise<void> {
  const next = orders.filter((o) => o && typeof o.id === 'string' && o.id.length > 0);
  ordersCache = next;
  scheduleOrdersPersist(next);
}

export async function dbClearAllOrders(): Promise<void> {
  ordersCache = [];
  scheduleOrdersPersist(null);
}

// ==========================================
// MENU ITEMS CACHE + ASYNCSTORAGE HELPERS
// ==========================================

export async function dbGetAllMenuItems(): Promise<MenuItem[]> {
  if (menuCache !== null) {
    return [...menuCache];
  }
  const raw = await AsyncStorage.getItem(MENU_STORAGE_KEY).catch(() => null);
  const parsed = safeParseArray<MenuItem>(raw)
    .filter((item) => item && typeof item.id === 'string' && item.id.length > 0)
    .map((item) => withSyncedAvailability(item));
  menuCache = sortMenuBySortOrder(parsed);
  return [...menuCache];
}

export async function dbReplaceAllMenuItems(items: MenuItem[]): Promise<void> {
  const next = sortMenuBySortOrder(
    items
      .filter((item) => item && typeof item.id === 'string' && item.id.length > 0)
      .map((item, idx) => {
        const status = getMenuItemAvailabilityStatus(item);
        const sortOrder =
          typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder)
            ? item.sortOrder
            : idx + 1;
        return withSyncedAvailability({ ...item, sortOrder }, status);
      })
  );
  menuCache = next;
  schedulePersist(MENU_STORAGE_KEY, JSON.stringify(next));
}

// ==========================================
// SOLD OUT DATES CACHE + ASYNCSTORAGE HELPERS
// ==========================================

export async function dbGetAllSoldOutDates(): Promise<Record<string, string>> {
  if (soldOutDatesCache !== null) {
    return { ...soldOutDatesCache };
  }
  const raw = await AsyncStorage.getItem(LEGACY_SOLD_OUT_DATES_KEY).catch(() => null);
  const map: Record<string, string> = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
            map[k] = v.trim();
          }
        }
      }
    } catch {
      // Ignore malformed JSON
    }
  }
  soldOutDatesCache = map;
  return { ...soldOutDatesCache };
}

export async function dbReplaceAllSoldOutDates(
  datesMap: Record<string, string>
): Promise<void> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(datesMap)) {
    if (k && v) next[k] = v;
  }
  soldOutDatesCache = next;
  schedulePersist(
    LEGACY_SOLD_OUT_DATES_KEY,
    Object.keys(next).length === 0 ? null : JSON.stringify(next)
  );
}

// ==========================================
// PENDING SYNC QUEUE CACHE + ASYNCSTORAGE HELPERS
// ==========================================

export async function dbGetPendingSyncTasks<T extends StoredPendingSyncTask>(): Promise<T[]> {
  if (pendingQueueCache !== null) {
    return [...(pendingQueueCache as T[])];
  }
  const raw = await AsyncStorage.getItem(LEGACY_PENDING_SYNC_QUEUE_KEY).catch(() => null);
  const parsed = safeParseArray<StoredPendingSyncTask>(raw).filter(
    (task) => task && typeof task.id === 'string'
  );
  pendingQueueCache = parsed;
  return [...(pendingQueueCache as T[])];
}

export async function dbReplacePendingSyncQueue<T extends StoredPendingSyncTask>(
  queue: T[]
): Promise<void> {
  const next = queue.filter((task) => task && typeof task.id === 'string');
  pendingQueueCache = next;
  schedulePersist(
    LEGACY_PENDING_SYNC_QUEUE_KEY,
    next.length === 0 ? null : JSON.stringify(next)
  );
}
