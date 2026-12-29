import { AppState, AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import defaultMenuSeed from '../data/menu.json';
import {
  MenuItem,
  Order,
  SupabaseSyncResult,
  SupabaseSyncStatus,
  UpiConfig,
} from '../types';
import {
  getLocalDateKey,
  getLocalOrderRetentionCutoffIso,
  getMenuItemAvailabilityStatus,
  getOrderFreshnessMs,
  insertMenuItemInCategoryOrder,
  isAvailabilityStatus,
  isOrderSettledPaid,
  LOCAL_ORDER_RETENTION_DAYS,
  mergeOrderArrays,
  shouldKeepOrderLocally,
  toEpochMs,
  withSyncedAvailability,
} from './orderMerge';
import {
  dbGetAllMenuItems,
  dbGetAllOrders,
  dbGetAllSoldOutDates,
  dbGetPendingSyncTasks,
  dbReplaceAllMenuItems,
  dbReplaceAllOrders,
  dbReplaceAllSoldOutDates,
  dbReplacePendingSyncQueue,
} from './storage/database';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

export { mergeOrderArrays };

export const ORDERS_CACHE_KEY = 'koji_orders_cache';
export const MENU_CACHE_KEY = 'koji_menu_cache';
export const SOLD_OUT_DATES_KEY = 'koji_sold_out_dates';
export const PENDING_SYNC_QUEUE_KEY = 'koji_pending_sync_queue';
export const LAST_SUPABASE_SYNC_AT_KEY = '@koji_last_supabase_sync_at';
export const SETTINGS_UPDATED_AT_KEY = '@koji_settings_updated_at';

const SETTINGS_KEYS = {
  upiConfig: '@koji_upi_config',
  paymentQrUri: '@koji_payment_qr',
  paperWidth: '@koji_paper_width',
  autoPrintKot: '@koji_autoprint_kot',
  notifyChannel: '@koji_notify_channel',
  sushiWaitOffset: '@koji_sushi_wait_offset',
  kitchenWaitOffset: '@koji_kitchen_wait_offset',
  lastActiveDate: '@koji_last_active_date',
  contactSyncAccount: '@koji_contact_sync_account',
} as const;

const KOJI_ORDERS_TABLE = 'koji_orders';
const KOJI_MENU_ITEMS_TABLE = 'koji_menu_items';
const KOJI_SETTINGS_TABLE = 'koji_settings';
const DEFAULT_SETTINGS_ID = 'default';
const UPSERT_BATCH_SIZE = 100;
const FETCH_PAGE_SIZE = 1000;
const QUEUE_RETRY_INTERVAL_MS = 20000;

export type PendingSyncTask =
  | {
      id: string;
      entity: 'order';
      action: 'upsert';
      recordId: string;
      payload: Order;
      queuedAt: string;
    }
  | {
      id: string;
      entity: 'order';
      action: 'delete';
      recordId: string;
      queuedAt: string;
    }
  | {
      id: string;
      entity: 'menu';
      action: 'upsert_all';
      queuedAt: string;
    }
  | {
      id: string;
      entity: 'menu';
      action: 'delete';
      recordId: string;
      queuedAt: string;
    }
  | {
      id: string;
      entity: 'settings';
      action: 'upsert';
      queuedAt: string;
    };

interface CloudSettingsSnapshot {
  upiConfig?: UpiConfig | null;
  paymentQrUri?: string | null;
  paperWidth?: string | null;
  autoPrintKot?: string | null;
  notifyChannel?: string | null;
  sushiWaitOffset?: string | null;
  kitchenWaitOffset?: string | null;
  lastActiveDate?: string | null;
  contactSyncAccount?: string | null;
  updatedAt: string;
}

type VoidListener = () => void;
type StatusListener = (status: SupabaseSyncStatus) => void;

const ordersListeners = new Set<VoidListener>();
const menuListeners = new Set<VoidListener>();
const settingsListeners = new Set<VoidListener>();
const statusListeners = new Set<StatusListener>();

let storageLockChain: Promise<void> = Promise.resolve();
let queueLockChain: Promise<void> = Promise.resolve();
let inFlightFlush: Promise<void> | null = null;
let inFlightPull: Promise<SupabaseSyncResult | null> | null = null;

let activeChannel: RealtimeChannel | null = null;
let realtimeRefCount = 0;
let appStateSubscription: { remove: () => void } | null = null;
let retryIntervalId: ReturnType<typeof setInterval> | null = null;

let currentStatus: SupabaseSyncStatus = {
  isConfigured: isSupabaseConfigured(),
  isConnected: false,
  connectionState: isSupabaseConfigured() ? 'connecting' : 'unconfigured',
  lastSyncedAt: null,
  pendingQueueCount: 0,
  lastError: null,
};

function withStorageLock<T>(task: () => Promise<T>): Promise<T> {
  const run = storageLockChain.then(task, task);
  storageLockChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function withQueueLock<T>(task: () => Promise<T>): Promise<T> {
  const run = queueLockChain.then(task, task);
  queueLockChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function notifyOrdersChanged(): void {
  ordersListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

function notifyMenuChanged(): void {
  menuListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

function notifySettingsChanged(): void {
  settingsListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

function emitSyncStatus(patch: Partial<SupabaseSyncStatus>): void {
  currentStatus = {
    ...currentStatus,
    ...patch,
    isConfigured: isSupabaseConfigured(),
  };
  const snapshot = { ...currentStatus };
  statusListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Ignore listener errors
    }
  });
}

export function subscribeToOrdersSync(cb: VoidListener): () => void {
  ordersListeners.add(cb);
  return () => {
    ordersListeners.delete(cb);
  };
}

export function subscribeToMenuSync(cb: VoidListener): () => void {
  menuListeners.add(cb);
  return () => {
    menuListeners.delete(cb);
  };
}

export function subscribeToSettingsSync(cb: VoidListener): () => void {
  settingsListeners.add(cb);
  return () => {
    settingsListeners.delete(cb);
  };
}

export function subscribeToSyncStatus(cb: StatusListener): () => void {
  statusListeners.add(cb);
  cb({ ...currentStatus });
  return () => {
    statusListeners.delete(cb);
  };
}

export async function getSupabaseSyncStatus(): Promise<SupabaseSyncStatus> {
  const [lastSyncedAt, queue] = await Promise.all([
    AsyncStorage.getItem(LAST_SUPABASE_SYNC_AT_KEY).catch(() => null),
    readPendingQueueUnsafe().catch(() => []),
  ]);

  currentStatus = {
    ...currentStatus,
    isConfigured: isSupabaseConfigured(),
    lastSyncedAt: lastSyncedAt || currentStatus.lastSyncedAt,
    pendingQueueCount: queue.length,
  };
  return { ...currentStatus };
}

function normalizeSyncedOrderStatus(
  rawStatus: unknown,
  completedAt?: string | null
): Order['status'] {
  const s = String(rawStatus || 'preparing').trim().toLowerCase();
  if (s === 'cancelled') return 'Cancelled';
  if (
    s === 'completed' ||
    s === 'delivered' ||
    s === 'served' ||
    s === 'ready' ||
    Boolean(completedAt)
  ) {
    return 'completed';
  }
  return 'preparing';
}

export function orderToSupabaseRow(order: Order): Record<string, unknown> {
  const createdAt = order.createdAt || order.timestamp || new Date().toISOString();
  const freshnessMs = getOrderFreshnessMs(order);
  const updatedAt =
    order.updatedAt ||
    (freshnessMs > 0 ? new Date(freshnessMs).toISOString() : createdAt);

  const normalizedStatus = normalizeSyncedOrderStatus(
    order.status,
    order.completedAt
  );
  const settled = isOrderSettledPaid({
    ...order,
    status: normalizedStatus,
  });
  const total = typeof order.totalAmount === 'number' ? order.totalAmount : 0;
  const amountPaid = settled
    ? Math.max(total, order.amountPaid || order.paidAmount || 0)
    : order.amountPaid ?? order.paidAmount ?? 0;

  const payloadOrder: Order = {
    ...order,
    status: normalizedStatus,
    paymentStatus: settled ? 'Paid' : order.paymentStatus || 'Unpaid',
    isPaid: settled ? true : Boolean(order.isPaid),
    amountPaid,
    paidAmount: amountPaid,
    balanceDue: settled ? 0 : Math.max(0, total - amountPaid),
    createdAt,
    updatedAt,
  };

  return {
    id: order.id,
    token_number: order.token || '#01',
    customer_name: order.customerName ?? null,
    customer_phone: order.customerPhone ?? null,
    items: Array.isArray(order.items) ? order.items : [],
    total,
    payment_mode: order.paymentMethod ?? null,
    status: normalizedStatus,
    created_at: createdAt,
    updated_at: updatedAt,
    payload: payloadOrder,
  };
}

export function supabaseRowToOrder(row: Record<string, unknown>): Order | null {
  if (!row || typeof row.id !== 'string' || !row.id) {
    return null;
  }

  const rawPayload =
    row.payload && typeof row.payload === 'object'
      ? (row.payload as Partial<Order>)
      : null;

  const rowCreatedAt =
    typeof row.created_at === 'string' && row.created_at
      ? row.created_at
      : rawPayload?.createdAt || rawPayload?.timestamp || new Date().toISOString();

  const rowUpdatedAt =
    typeof row.updated_at === 'string' && row.updated_at
      ? row.updated_at
      : rawPayload?.updatedAt;

  const rowItems = Array.isArray(row.items)
    ? row.items
    : Array.isArray(rawPayload?.items)
      ? rawPayload.items
      : [];

  const totalAmount =
    typeof rawPayload?.totalAmount === 'number'
      ? rawPayload.totalAmount
      : typeof row.total === 'number'
        ? row.total
        : Number(row.total) || 0;

  const paymentMethod =
    rawPayload?.paymentMethod ??
    (typeof row.payment_mode === 'string' && row.payment_mode.trim()
      ? (row.payment_mode as Order['paymentMethod'])
      : undefined);

  const normalizedStatus = normalizeSyncedOrderStatus(
    typeof row.status === 'string' && row.status.trim()
      ? row.status
      : rawPayload?.status,
    rawPayload?.completedAt
  );

  // Never let Realtime echo revert a completed/paid order back to pending/unpaid
  const settled = isOrderSettledPaid({
    ...(rawPayload || {}),
    status: normalizedStatus,
    paymentMethod,
  });

  const rawPaid =
    typeof rawPayload?.paidAmount === 'number'
      ? rawPayload.paidAmount
      : typeof rawPayload?.amountPaid === 'number'
        ? rawPayload.amountPaid
        : settled
          ? totalAmount
          : 0;

  const amountPaid = settled ? Math.max(totalAmount, rawPaid) : rawPaid;
  const balanceDue = settled
    ? 0
    : typeof rawPayload?.balanceDue === 'number'
      ? Math.max(0, rawPayload.balanceDue)
      : Math.max(0, totalAmount - amountPaid);

  const baseOrder: Order = {
    ...(rawPayload || {}),
    id: row.id,
    token:
      rawPayload?.token ||
      (typeof row.token_number === 'string' ? row.token_number : '#01'),
    timestamp: rawPayload?.timestamp || rowCreatedAt,
    createdAt: rawPayload?.createdAt || rowCreatedAt,
    updatedAt: rowUpdatedAt || rawPayload?.updatedAt,
    status: normalizedStatus,
    customerName:
      rawPayload?.customerName ??
      (typeof row.customer_name === 'string' ? row.customer_name : undefined),
    customerPhone:
      rawPayload?.customerPhone ??
      (typeof row.customer_phone === 'string' ? row.customer_phone : undefined),
    items: rowItems,
    totalAmount,
    paymentMethod,
    paymentStatus: settled
      ? 'Paid'
      : rawPayload?.paymentStatus || (balanceDue === 0 && amountPaid > 0 ? 'Paid' : 'Unpaid'),
    isPaid: settled ? true : Boolean(rawPayload?.isPaid),
    amountPaid,
    paidAmount: amountPaid,
    balanceDue,
  };

  return baseOrder;
}

export function menuItemToSupabaseRow(
  item: MenuItem,
  sortOrder: number,
  fallbackUpdatedAt?: string
): Record<string, unknown> {
  const availabilityStatus = getMenuItemAvailabilityStatus(item);
  const resolvedSortOrder =
    typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder)
      ? item.sortOrder
      : sortOrder;
  return {
    id: item.id,
    name: item.name,
    price: Number(item.price) || 0,
    category: item.category,
    is_veg: Boolean(item.isVeg),
    description: item.description ?? null,
    image_url: item.imageUrl ?? null,
    is_available: availabilityStatus === 'available',
    availability_status: availabilityStatus,
    sort_order: resolvedSortOrder,
    updated_at: item.updatedAt || fallbackUpdatedAt || new Date().toISOString(),
  };
}

export function supabaseRowToMenuItem(
  row: Record<string, unknown>
): (MenuItem & { sortOrder?: number }) | null {
  if (!row || typeof row.id !== 'string' || !row.id) {
    return null;
  }

  const rawStatus = row.availability_status ?? row.availabilityStatus;
  const legacyAvailable =
    typeof row.is_available === 'boolean'
      ? row.is_available
      : typeof row.isAvailable === 'boolean'
        ? row.isAvailable
        : true;
  const availabilityStatus = isAvailabilityStatus(rawStatus)
    ? rawStatus
    : legacyAvailable
      ? 'available'
      : 'sold_out';

  return {
    id: row.id,
    name: typeof row.name === 'string' ? row.name : '',
    price: Number(row.price) || 0,
    category: typeof row.category === 'string' ? row.category : 'Sushi',
    isVeg:
      typeof row.is_veg === 'boolean'
        ? row.is_veg
        : typeof row.isVeg === 'boolean'
          ? row.isVeg
          : true,
    description:
      typeof row.description === 'string' ? row.description : undefined,
    imageUrl:
      typeof row.image_url === 'string'
        ? row.image_url
        : typeof row.imageUrl === 'string'
          ? row.imageUrl
          : undefined,
    isAvailable: availabilityStatus === 'available',
    availabilityStatus,
    updatedAt:
      typeof row.updated_at === 'string'
        ? row.updated_at
        : typeof row.updatedAt === 'string'
          ? row.updatedAt
          : undefined,
    sortOrder: typeof row.sort_order === 'number' ? row.sort_order : undefined,
  };
}

async function readPendingQueueUnsafe(): Promise<PendingSyncTask[]> {
  try {
    return await dbGetPendingSyncTasks<PendingSyncTask>();
  } catch {
    return [];
  }
}

async function writePendingQueueUnsafe(queue: PendingSyncTask[]): Promise<void> {
  await dbReplacePendingSyncQueue(queue);
  emitSyncStatus({ pendingQueueCount: queue.length });
}

async function enqueuePendingTask(task: PendingSyncTask): Promise<void> {
  await withQueueLock(async () => {
    const queue = await readPendingQueueUnsafe();
    const filtered = queue.filter((existing) => {
      if (task.entity === 'order' && existing.entity === 'order') {
        return existing.recordId !== task.recordId;
      }
      if (task.entity === 'menu' && existing.entity === 'menu') {
        if (task.action === 'delete' && existing.action === 'delete') {
          return existing.recordId !== task.recordId;
        }
        if (task.action === 'upsert_all' && existing.action === 'upsert_all') {
          return false;
        }
      }
      if (task.entity === 'settings' && existing.entity === 'settings') {
        return false;
      }
      return existing.id !== task.id;
    });

    filtered.push(task);
    await writePendingQueueUnsafe(filtered);
  });
}

async function removePendingTaskById(taskId: string, queuedAt: string): Promise<void> {
  await withQueueLock(async () => {
    const queue = await readPendingQueueUnsafe();
    const remaining = queue.filter(
      (item) => !(item.id === taskId && item.queuedAt === queuedAt)
    );
    if (remaining.length !== queue.length) {
      await writePendingQueueUnsafe(remaining);
    }
  });
}

function parseMenuArrayJson(raw?: string | null): MenuItem[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item: MenuItem) => withSyncedAvailability(item));
  } catch {
    return [];
  }
}

async function readSoldOutDatesUnsafe(): Promise<Record<string, string>> {
  try {
    return await dbGetAllSoldOutDates();
  } catch {
    return {};
  }
}

async function writeSoldOutDatesUnsafe(
  datesMap: Record<string, string>
): Promise<void> {
  await dbReplaceAllSoldOutDates(datesMap);
}

function reconcileSoldOutDatesWithMenu(
  currentMap: Record<string, string>,
  items: MenuItem[],
  todayKey: string
): { nextMap: Record<string, string>; changed: boolean } {
  const nextMap: Record<string, string> = { ...currentMap };
  let changed = false;

  for (const item of items) {
    if (getMenuItemAvailabilityStatus(item) === 'sold_out') {
      if (!nextMap[item.id]) {
        nextMap[item.id] = todayKey;
        changed = true;
      }
    } else if (nextMap[item.id]) {
      delete nextMap[item.id];
      changed = true;
    }
  }

  return { nextMap, changed };
}

export async function recordSoldOutDate(
  itemId: string,
  dateKey: string = getLocalDateKey()
): Promise<void> {
  if (!itemId) return;
  await withStorageLock(async () => {
    const map = await readSoldOutDatesUnsafe();
    if (map[itemId] !== dateKey) {
      map[itemId] = dateKey;
      await writeSoldOutDatesUnsafe(map);
    }
  });
}

export async function clearSoldOutDates(itemIds?: string[]): Promise<void> {
  await withStorageLock(async () => {
    if (!itemIds) {
      await dbReplaceAllSoldOutDates({});
      return;
    }
    if (itemIds.length === 0) return;
    const map = await readSoldOutDatesUnsafe();
    let changed = false;
    for (const id of itemIds) {
      if (map[id]) {
        delete map[id];
        changed = true;
      }
    }
    if (changed) {
      await writeSoldOutDatesUnsafe(map);
    }
  });
}

/**
 * Checks all menu items marked Sold Out (`availabilityStatus === 'sold_out'`).
 * Never auto-resets `off_menu` items — they remain paused across days until re-enabled.
 * If no sold-out date is recorded (legacy items) or `soldOutDate < today` (local timezone YYYY-MM-DD),
 * automatically resets `availabilityStatus = 'available'` (`isAvailable = true`), removes the entry
 * from `koji_sold_out_dates`, and upserts the restored items to Supabase `koji_menu_items` so all
 * devices update via Realtime.
 */
export async function resetStaleSoldOutItems(): Promise<number> {
  const todayKey = getLocalDateKey(new Date());
  const nowIso = new Date().toISOString();
  const restoredWithSortOrder: { item: MenuItem; sortOrder: number }[] = [];

  await withStorageLock(async () => {
    const [localMenu, soldOutDates] = await Promise.all([
      dbGetAllMenuItems(),
      readSoldOutDatesUnsafe(),
    ]);

    if (localMenu.length === 0) return;

    let datesDirty = false;
    const nextDates: Record<string, string> = { ...soldOutDates };

    const updatedMenu = localMenu.map((item, idx) => {
      const status = getMenuItemAvailabilityStatus(item);
      if (status === 'sold_out') {
        const recordedDate = nextDates[item.id];
        if (!recordedDate || recordedDate < todayKey) {
          const restoredItem = withSyncedAvailability(
            {
              ...item,
              updatedAt: nowIso,
            },
            'available'
          );
          delete nextDates[item.id];
          datesDirty = true;
          restoredWithSortOrder.push({ item: restoredItem, sortOrder: idx });
          return restoredItem;
        }
      } else if (nextDates[item.id]) {
        delete nextDates[item.id];
        datesDirty = true;
      }
      return item;
    });

    if (restoredWithSortOrder.length > 0) {
      await dbReplaceAllMenuItems(updatedMenu);
    }
    if (datesDirty) {
      await writeSoldOutDatesUnsafe(nextDates);
    }
  });

  if (restoredWithSortOrder.length === 0) {
    return 0;
  }

  notifyMenuChanged();

  const client = getSupabaseClient();
  if (client) {
    try {
      const rows = restoredWithSortOrder.map(({ item, sortOrder }) =>
        menuItemToSupabaseRow(item, sortOrder, nowIso)
      );
      await upsertMenuRowsWithFallback(client, rows);
    } catch {
      await enqueuePendingTask({
        id: 'menu:upsert_all',
        entity: 'menu',
        action: 'upsert_all',
        queuedAt: nowIso,
      });
    }
  }

  return restoredWithSortOrder.length;
}

async function readLocalSettingsSnapshot(): Promise<CloudSettingsSnapshot> {
  const keys = [
    SETTINGS_KEYS.upiConfig,
    SETTINGS_KEYS.paymentQrUri,
    SETTINGS_KEYS.paperWidth,
    SETTINGS_KEYS.autoPrintKot,
    SETTINGS_KEYS.notifyChannel,
    SETTINGS_KEYS.sushiWaitOffset,
    SETTINGS_KEYS.kitchenWaitOffset,
    SETTINGS_KEYS.lastActiveDate,
    SETTINGS_KEYS.contactSyncAccount,
    SETTINGS_UPDATED_AT_KEY,
  ];
  const pairs = await AsyncStorage.multiGet(keys);
  const map = new Map<string, string | null>(pairs);

  let upiConfig: UpiConfig | null = null;
  const rawUpi = map.get(SETTINGS_KEYS.upiConfig);
  if (rawUpi) {
    try {
      upiConfig = JSON.parse(rawUpi) as UpiConfig;
    } catch {
      upiConfig = null;
    }
  }

  return {
    upiConfig,
    paymentQrUri: map.get(SETTINGS_KEYS.paymentQrUri) ?? null,
    paperWidth: map.get(SETTINGS_KEYS.paperWidth) ?? null,
    autoPrintKot: map.get(SETTINGS_KEYS.autoPrintKot) ?? null,
    notifyChannel: map.get(SETTINGS_KEYS.notifyChannel) ?? null,
    sushiWaitOffset: map.get(SETTINGS_KEYS.sushiWaitOffset) ?? null,
    kitchenWaitOffset: map.get(SETTINGS_KEYS.kitchenWaitOffset) ?? null,
    lastActiveDate: map.get(SETTINGS_KEYS.lastActiveDate) ?? null,
    contactSyncAccount: map.get(SETTINGS_KEYS.contactSyncAccount) ?? null,
    updatedAt: map.get(SETTINGS_UPDATED_AT_KEY) || new Date().toISOString(),
  };
}

function extractCloudSettingsFromRow(
  row: Record<string, unknown> | null | undefined
): CloudSettingsSnapshot | null {
  if (!row || typeof row !== 'object') return null;

  const nested =
    (row.payload && typeof row.payload === 'object'
      ? (row.payload as Record<string, unknown>)
      : null) ||
    (row.data && typeof row.data === 'object'
      ? (row.data as Record<string, unknown>)
      : null) ||
    (row.settings && typeof row.settings === 'object'
      ? (row.settings as Record<string, unknown>)
      : null);

  const src = nested || row;
  const updatedAt =
    (typeof row.updated_at === 'string' && row.updated_at) ||
    (typeof src.updatedAt === 'string' && src.updatedAt) ||
    new Date().toISOString();

  let upiConfig: UpiConfig | null | undefined = undefined;
  if (src.upiConfig && typeof src.upiConfig === 'object') {
    upiConfig = src.upiConfig as UpiConfig;
  } else if (src.upi_config && typeof src.upi_config === 'object') {
    upiConfig = src.upi_config as UpiConfig;
  } else if (typeof src.upi_id === 'string' || typeof src.merchant_name === 'string') {
    upiConfig = {
      upiId: typeof src.upi_id === 'string' ? src.upi_id : '',
      merchantName: typeof src.merchant_name === 'string' ? src.merchant_name : 'Kōji',
    };
  }

  return {
    upiConfig: upiConfig ?? null,
    paymentQrUri:
      typeof src.paymentQrUri === 'string'
        ? src.paymentQrUri
        : typeof src.payment_qr_uri === 'string'
          ? src.payment_qr_uri
          : null,
    paperWidth:
      src.paperWidth !== undefined && src.paperWidth !== null
        ? String(src.paperWidth)
        : src.paper_width !== undefined && src.paper_width !== null
          ? String(src.paper_width)
          : null,
    autoPrintKot:
      src.autoPrintKot !== undefined && src.autoPrintKot !== null
        ? String(src.autoPrintKot)
        : src.autoprint_kot !== undefined && src.autoprint_kot !== null
          ? String(src.autoprint_kot)
          : null,
    notifyChannel:
      typeof src.notifyChannel === 'string'
        ? src.notifyChannel
        : typeof src.notify_channel === 'string'
          ? src.notify_channel
          : null,
    sushiWaitOffset:
      src.sushiWaitOffset !== undefined && src.sushiWaitOffset !== null
        ? String(src.sushiWaitOffset)
        : src.sushi_wait_offset !== undefined && src.sushi_wait_offset !== null
          ? String(src.sushi_wait_offset)
          : null,
    kitchenWaitOffset:
      src.kitchenWaitOffset !== undefined && src.kitchenWaitOffset !== null
        ? String(src.kitchenWaitOffset)
        : src.kitchen_wait_offset !== undefined && src.kitchen_wait_offset !== null
          ? String(src.kitchen_wait_offset)
          : null,
    lastActiveDate:
      typeof src.lastActiveDate === 'string'
        ? src.lastActiveDate
        : typeof src.last_active_date === 'string'
          ? src.last_active_date
          : null,
    contactSyncAccount:
      typeof src.contactSyncAccount === 'string'
        ? src.contactSyncAccount
        : typeof src.contact_sync_account === 'string'
          ? src.contact_sync_account
          : null,
    updatedAt,
  };
}

async function applyCloudSettingsIfNewer(
  cloudSettings: CloudSettingsSnapshot | null
): Promise<boolean> {
  if (!cloudSettings) return false;

  const localUpdatedAt = await AsyncStorage.getItem(SETTINGS_UPDATED_AT_KEY);
  const localMs = toEpochMs(localUpdatedAt);
  const cloudMs = toEpochMs(cloudSettings.updatedAt);

  if (localMs > 0 && cloudMs > 0 && cloudMs <= localMs) {
    return false;
  }

  const entries: [string, string][] = [
    [SETTINGS_UPDATED_AT_KEY, cloudSettings.updatedAt || new Date().toISOString()],
  ];

  if (cloudSettings.upiConfig) {
    entries.push([SETTINGS_KEYS.upiConfig, JSON.stringify(cloudSettings.upiConfig)]);
  }
  if (
    cloudSettings.paymentQrUri &&
    !cloudSettings.paymentQrUri.startsWith('file://')
  ) {
    entries.push([SETTINGS_KEYS.paymentQrUri, cloudSettings.paymentQrUri]);
  }
  if (cloudSettings.paperWidth) {
    entries.push([SETTINGS_KEYS.paperWidth, cloudSettings.paperWidth]);
  }
  if (cloudSettings.autoPrintKot) {
    entries.push([SETTINGS_KEYS.autoPrintKot, cloudSettings.autoPrintKot]);
  }
  if (cloudSettings.notifyChannel) {
    entries.push([SETTINGS_KEYS.notifyChannel, cloudSettings.notifyChannel]);
  }
  if (cloudSettings.sushiWaitOffset !== null && cloudSettings.sushiWaitOffset !== undefined) {
    entries.push([SETTINGS_KEYS.sushiWaitOffset, cloudSettings.sushiWaitOffset]);
  }
  if (cloudSettings.kitchenWaitOffset !== null && cloudSettings.kitchenWaitOffset !== undefined) {
    entries.push([SETTINGS_KEYS.kitchenWaitOffset, cloudSettings.kitchenWaitOffset]);
  }
  if (cloudSettings.contactSyncAccount) {
    entries.push([SETTINGS_KEYS.contactSyncAccount, cloudSettings.contactSyncAccount]);
  }

  if (entries.length <= 1) {
    return false;
  }

  await AsyncStorage.multiSet(entries);
  return true;
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST204' ||
    error.code === '42703' ||
    Boolean(error.message && /Could not find the .* column/i.test(error.message))
  );
}

async function upsertSettingsToSupabase(
  client: SupabaseClient,
  snapshot: CloudSettingsSnapshot
): Promise<void> {
  const nowIso = snapshot.updatedAt || new Date().toISOString();

  const payloadAttempt = await client
    .from(KOJI_SETTINGS_TABLE)
    .upsert(
      {
        id: DEFAULT_SETTINGS_ID,
        payload: snapshot,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );

  if (!payloadAttempt.error) {
    return;
  }

  if (isMissingColumnError(payloadAttempt.error)) {
    const dataAttempt = await client
      .from(KOJI_SETTINGS_TABLE)
      .upsert(
        {
          id: DEFAULT_SETTINGS_ID,
          data: snapshot,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );

    if (!dataAttempt.error) {
      return;
    }

    if (isMissingColumnError(dataAttempt.error)) {
      const flatAttempt = await client
        .from(KOJI_SETTINGS_TABLE)
        .upsert(
          {
            id: DEFAULT_SETTINGS_ID,
            upi_id: snapshot.upiConfig?.upiId ?? null,
            merchant_name: snapshot.upiConfig?.merchantName ?? null,
            paper_width: snapshot.paperWidth ? Number(snapshot.paperWidth) : 48,
            autoprint_kot: snapshot.autoPrintKot !== 'false',
            notify_channel: snapshot.notifyChannel ?? 'whatsapp_business',
            sushi_wait_offset: snapshot.sushiWaitOffset
              ? Number(snapshot.sushiWaitOffset)
              : 0,
            kitchen_wait_offset: snapshot.kitchenWaitOffset
              ? Number(snapshot.kitchenWaitOffset)
              : 0,
            updated_at: nowIso,
          },
          { onConflict: 'id' }
        );

      if (flatAttempt.error) {
        throw new Error(flatAttempt.error.message);
      }
      return;
    }

    throw new Error(dataAttempt.error.message);
  }

  throw new Error(payloadAttempt.error.message);
}

async function upsertMenuRowsWithFallback(
  client: SupabaseClient,
  rows: Record<string, unknown>[]
): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await client
    .from(KOJI_MENU_ITEMS_TABLE)
    .upsert(rows, { onConflict: 'id' });

  if (!error) return;

  const isMissingAvailabilityColumn =
    error.code === 'PGRST204' ||
    String(error.message || '').toLowerCase().includes('availability_status');

  if (isMissingAvailabilityColumn) {
    const legacyRows = rows.map(({ availability_status: _ignored, ...rest }) => rest);
    const retry = await client
      .from(KOJI_MENU_ITEMS_TABLE)
      .upsert(legacyRows, { onConflict: 'id' });
    if (!retry.error) return;
    throw new Error(retry.error.message);
  }

  throw new Error(error.message);
}

async function upsertMenuItemsInBatches(
  client: SupabaseClient,
  items: MenuItem[]
): Promise<void> {
  if (items.length === 0) return;
  const nowIso = new Date().toISOString();

  for (let i = 0; i < items.length; i += UPSERT_BATCH_SIZE) {
    const slice = items.slice(i, i + UPSERT_BATCH_SIZE);
    const rows = slice.map((item, idx) =>
      menuItemToSupabaseRow(item, i + idx, nowIso)
    );
    await upsertMenuRowsWithFallback(client, rows);
  }
}

async function upsertOrdersInBatches(
  client: SupabaseClient,
  orders: Order[]
): Promise<void> {
  if (orders.length === 0) return;

  for (let i = 0; i < orders.length; i += UPSERT_BATCH_SIZE) {
    const slice = orders.slice(i, i + UPSERT_BATCH_SIZE);
    const rows = slice.map((order) => orderToSupabaseRow(order));
    const { error } = await client
      .from(KOJI_ORDERS_TABLE)
      .upsert(rows, { onConflict: 'id' });
    if (error) {
      throw new Error(error.message);
    }
  }
}

function mergeMenuArrays(
  localItems: MenuItem[],
  cloudRows: (MenuItem & { sortOrder?: number })[],
  deletedIds: Set<string>
): { items: MenuItem[]; changed: boolean } {
  if (cloudRows.length === 0) {
    return { items: localItems, changed: false };
  }

  const sortedCloud = [...cloudRows]
    .filter((row) => !deletedIds.has(row.id))
    .sort((a, b) => (a.sortOrder ?? 99999) - (b.sortOrder ?? 99999));

  const localById = new Map<string, MenuItem>();
  for (const item of localItems) {
    localById.set(item.id, item);
  }

  const cloudIdSet = new Set<string>();
  let merged: MenuItem[] = [];

  for (const cloudEntry of sortedCloud) {
    const cloudItem: MenuItem = { ...cloudEntry };
    cloudIdSet.add(cloudItem.id);
    const localMatch = localById.get(cloudItem.id);

    if (!localMatch) {
      merged.push(cloudItem);
      continue;
    }

    const localMs = toEpochMs(localMatch.updatedAt);
    const cloudMs = toEpochMs(cloudItem.updatedAt);
    if (localMs > cloudMs) {
      merged.push({
        ...localMatch,
        sortOrder: localMatch.sortOrder ?? cloudItem.sortOrder,
      });
    } else {
      merged.push(cloudItem);
    }
  }

  // Zero-loss safeguard: keep any local-only menu items not yet in Supabase
  for (const localItem of localItems) {
    if (!cloudIdSet.has(localItem.id) && !deletedIds.has(localItem.id)) {
      merged = insertMenuItemInCategoryOrder(merged, localItem);
    }
  }

  const changed =
    merged.length !== localItems.length ||
    merged.some((item, idx) => {
      const prev = localItems[idx];
      if (!prev) return true;
      return (
        item.id !== prev.id ||
        item.name !== prev.name ||
        item.price !== prev.price ||
        item.category !== prev.category ||
        item.isVeg !== prev.isVeg ||
        item.isAvailable !== prev.isAvailable ||
        getMenuItemAvailabilityStatus(item) !== getMenuItemAvailabilityStatus(prev) ||
        item.sortOrder !== prev.sortOrder ||
        item.description !== prev.description ||
        item.imageUrl !== prev.imageUrl ||
        item.updatedAt !== prev.updatedAt
      );
    });

  return { items: merged, changed };
}

/**
 * Flushes queued offline writes (`koji_pending_sync_queue`) sequentially.
 * Safe to invoke repeatedly; uses a single-flight lock and keeps failed items queued.
 */
export async function flushPendingSyncQueue(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  if (inFlightFlush) {
    return inFlightFlush;
  }

  const client = getSupabaseClient();
  if (!client) return;

  inFlightFlush = (async () => {
    try {
      const queue = await readPendingQueueUnsafe();
      if (queue.length === 0) {
        emitSyncStatus({ pendingQueueCount: 0 });
        return;
      }

      for (const task of queue) {
        try {
          if (task.entity === 'order' && task.action === 'upsert') {
            const { error } = await client
              .from(KOJI_ORDERS_TABLE)
              .upsert(orderToSupabaseRow(task.payload), { onConflict: 'id' });
            if (error) throw new Error(error.message);
          } else if (task.entity === 'order' && task.action === 'delete') {
            const { error } = await client
              .from(KOJI_ORDERS_TABLE)
              .delete()
              .eq('id', task.recordId);
            if (error) throw new Error(error.message);
          } else if (task.entity === 'menu' && task.action === 'upsert_all') {
            const menuItems = await dbGetAllMenuItems();
            await upsertMenuItemsInBatches(client, menuItems);
          } else if (task.entity === 'menu' && task.action === 'delete') {
            const { error } = await client
              .from(KOJI_MENU_ITEMS_TABLE)
              .delete()
              .eq('id', task.recordId);
            if (error) throw new Error(error.message);
          } else if (task.entity === 'settings' && task.action === 'upsert') {
            const settings = await readLocalSettingsSnapshot();
            await upsertSettingsToSupabase(client, settings);
          }

          await removePendingTaskById(task.id, task.queuedAt);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Sync queue retry pending';
          emitSyncStatus({ lastError: msg });
        }
      }
    } finally {
      inFlightFlush = null;
    }
  })();

  return inFlightFlush;
}

/**
 * Write-through sync helpers called asynchronously after immediate AsyncStorage writes.
 */
export async function syncOrderToSupabase(order: Order): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await enqueuePendingTask({
    id: `order:upsert:${order.id}`,
    entity: 'order',
    action: 'upsert',
    recordId: order.id,
    payload: order,
    queuedAt: new Date().toISOString(),
  });
  void flushPendingSyncQueue();
}

export async function syncOrderDeletesToSupabase(orderIds: string[]): Promise<void> {
  if (!isSupabaseConfigured() || orderIds.length === 0) return;
  const nowIso = new Date().toISOString();
  for (const id of orderIds) {
    if (!id) continue;
    await enqueuePendingTask({
      id: `order:delete:${id}`,
      entity: 'order',
      action: 'delete',
      recordId: id,
      queuedAt: nowIso,
    });
  }
  void flushPendingSyncQueue();
}

export async function syncMenuItemsToSupabase(_items?: MenuItem[]): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await enqueuePendingTask({
    id: 'menu:upsert_all',
    entity: 'menu',
    action: 'upsert_all',
    queuedAt: new Date().toISOString(),
  });
  void flushPendingSyncQueue();
}

export async function syncMenuItemDeleteToSupabase(itemId: string): Promise<void> {
  if (!isSupabaseConfigured() || !itemId) return;
  await enqueuePendingTask({
    id: `menu:delete:${itemId}`,
    entity: 'menu',
    action: 'delete',
    recordId: itemId,
    queuedAt: new Date().toISOString(),
  });
  void flushPendingSyncQueue();
}

export async function syncSettingsToSupabase(): Promise<void> {
  const nowIso = new Date().toISOString();
  await AsyncStorage.setItem(SETTINGS_UPDATED_AT_KEY, nowIso);
  if (!isSupabaseConfigured()) return;

  await enqueuePendingTask({
    id: 'settings:upsert',
    entity: 'settings',
    action: 'upsert',
    queuedAt: nowIso,
  });
  void flushPendingSyncQueue();
}

/**
 * Zero-loss one-click migration:
 * Upserts all local menuItems (preserving sort_order), all local orders (with full payload),
 * and local settings (id: 'default') into Supabase using onConflict: 'id'.
 */
export async function migrateLocalDataToSupabase(): Promise<SupabaseSyncResult> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase URL or Anon Key is not configured in environment variables.');
  }

  // Push any pending offline deletes before running full upsert migration
  await flushPendingSyncQueue();

  const [rawLocalOrders, storedMenu, settingsSnapshot] = await Promise.all([
    dbGetAllOrders(),
    dbGetAllMenuItems(),
    readLocalSettingsSnapshot(),
  ]);

  // Normalize any historical completed orders with stale pending/missing paymentStatus
  // without altering totals or timestamps before upserting to Supabase.
  let didNormalizeLocal = false;
  const localOrders = rawLocalOrders.map((order) => {
    const normalizedStatus = normalizeSyncedOrderStatus(
      order.status,
      order.completedAt
    );
    const settled = isOrderSettledPaid({
      ...order,
      status: normalizedStatus,
    });
    if (
      normalizedStatus !== order.status ||
      (settled && (order.paymentStatus !== 'Paid' || order.isPaid !== true))
    ) {
      didNormalizeLocal = true;
      const total = typeof order.totalAmount === 'number' ? order.totalAmount : 0;
      const paid = Math.max(total, order.amountPaid || order.paidAmount || 0);
      return {
        ...order,
        status: normalizedStatus,
        paymentStatus: settled ? ('Paid' as const) : order.paymentStatus,
        isPaid: settled ? true : order.isPaid,
        amountPaid: settled ? paid : order.amountPaid,
        paidAmount: settled ? paid : order.paidAmount,
        balanceDue: settled ? 0 : order.balanceDue,
      };
    }
    return order;
  });

  if (didNormalizeLocal) {
    await dbReplaceAllOrders(localOrders);
  }
  let localMenu = storedMenu;
  if (localMenu.length === 0) {
    localMenu = (defaultMenuSeed as MenuItem[]).map((m) =>
      withSyncedAvailability(m)
    );
  }

  await upsertMenuItemsInBatches(client, localMenu);
  await upsertOrdersInBatches(client, localOrders);
  await upsertSettingsToSupabase(client, settingsSnapshot);

  const syncedAt = new Date().toISOString();
  await AsyncStorage.setItem(LAST_SUPABASE_SYNC_AT_KEY, syncedAt);
  emitSyncStatus({
    isConnected: true,
    connectionState: 'connected',
    lastSyncedAt: syncedAt,
    lastError: null,
  });

  return {
    ordersSynced: localOrders.length,
    menuItemsSynced: localMenu.length,
    settingsSynced: true,
    syncedAt,
  };
}

/**
 * Fetches orders created within the last `LOCAL_ORDER_RETENTION_DAYS` days plus any
 * still-active (`preparing`) orders from Supabase so local AsyncStorage stays safely bounded.
 * Never deletes or modifies older rows in Supabase.
 */
async function fetchAllCloudOrders(client: SupabaseClient): Promise<Order[]> {
  const cutoffIso = getLocalOrderRetentionCutoffIso(LOCAL_ORDER_RETENTION_DAYS);
  const byId = new Map<string, Order>();

  const [recentRes, activeRes] = await Promise.all([
    client
      .from(KOJI_ORDERS_TABLE)
      .select('*')
      .gte('created_at', cutoffIso)
      .order('created_at', { ascending: false })
      .range(0, FETCH_PAGE_SIZE - 1),
    client
      .from(KOJI_ORDERS_TABLE)
      .select('*')
      .eq('status', 'preparing')
      .order('created_at', { ascending: false })
      .range(0, FETCH_PAGE_SIZE - 1),
  ]);

  if (recentRes.error) {
    throw new Error(recentRes.error.message);
  }
  if (activeRes.error) {
    throw new Error(activeRes.error.message);
  }

  for (const row of [...(recentRes.data || []), ...(activeRes.data || [])]) {
    const converted = supabaseRowToOrder(row as Record<string, unknown>);
    if (converted) {
      byId.set(converted.id, converted);
    }
  }

  return Array.from(byId.values());
}

/**
 * Fetches orders for an arbitrary local `YYYY-MM-DD` date range directly from Supabase
 * for on-demand Order History inspection WITHOUT writing old rows back into `koji_orders_cache`.
 */
export async function fetchCloudOrdersForDateRange(
  startDateKey: string,
  endDateKey: string
): Promise<Order[]> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase is not configured. Connect to the internet to view older dates.');
  }

  const startParts = startDateKey.split('-').map(Number);
  const endParts = endDateKey.split('-').map(Number);
  const startDate = new Date(startParts[0], startParts[1] - 1, startParts[2], 0, 0, 0, 0);
  const endDate = new Date(endParts[0], endParts[1] - 1, endParts[2], 23, 59, 59, 999);

  const allOrders: Order[] = [];
  let from = 0;

  while (true) {
    const to = from + FETCH_PAGE_SIZE - 1;
    const { data, error } = await client
      .from(KOJI_ORDERS_TABLE)
      .select('*')
      .gte('created_at', startDate.toISOString())
      .lte('created_at', endDate.toISOString())
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw new Error(error.message);
    }

    const rows = Array.isArray(data) ? data : [];
    for (const row of rows) {
      const converted = supabaseRowToOrder(row as Record<string, unknown>);
      if (converted) {
        allOrders.push(converted);
      }
    }

    if (rows.length < FETCH_PAGE_SIZE) {
      break;
    }
    from += FETCH_PAGE_SIZE;
  }

  return allOrders;
}

/**
 * Fetches all rows from `koji_orders`, `koji_menu_items`, and `koji_settings`,
 * merges them safely with AsyncStorage by ID (keeping newer updated_at),
 * and notifies active screens to refresh without ever wiping local data.
 */
export async function pullAndMergeFromSupabase(): Promise<SupabaseSyncResult | null> {
  const client = getSupabaseClient();
  if (!client) {
    emitSyncStatus({
      isConfigured: false,
      isConnected: false,
      connectionState: 'unconfigured',
    });
    return null;
  }

  if (inFlightPull) {
    return inFlightPull;
  }

  inFlightPull = (async () => {
    try {
      const [cloudOrders, menuRes, settingsRes] = await Promise.all([
        fetchAllCloudOrders(client),
        client
          .from(KOJI_MENU_ITEMS_TABLE)
          .select('*')
          .order('sort_order', { ascending: true }),
        client
          .from(KOJI_SETTINGS_TABLE)
          .select('*')
          .eq('id', DEFAULT_SETTINGS_ID)
          .maybeSingle(),
      ]);

      if (menuRes.error) {
        throw new Error(menuRes.error.message);
      }
      if (settingsRes.error && settingsRes.error.code !== 'PGRST116') {
        throw new Error(settingsRes.error.message);
      }

      const cloudMenuRows = (Array.isArray(menuRes.data) ? menuRes.data : [])
        .map((r) => supabaseRowToMenuItem(r as Record<string, unknown>))
        .filter((item): item is MenuItem & { sortOrder?: number } => item !== null);

      const cloudSettings = extractCloudSettingsFromRow(
        settingsRes.data as Record<string, unknown> | null
      );

      let ordersChanged = false;
      let menuChanged = false;
      let settingsChanged = false;
      let mergedOrderCount = 0;
      let mergedMenuCount = 0;

      await withStorageLock(async () => {
        const [localOrders, localMenu, queue] = await Promise.all([
          dbGetAllOrders(),
          dbGetAllMenuItems(),
          readPendingQueueUnsafe(),
        ]);

        const pendingOrderDeleteIds = new Set(
          queue
            .filter((t) => t.entity === 'order' && t.action === 'delete')
            .map((t) => t.recordId)
        );
        const pendingMenuDeleteIds = new Set(
          queue
            .filter((t) => t.entity === 'menu' && t.action === 'delete')
            .map((t) => t.recordId)
        );

        const cutoffIso = getLocalOrderRetentionCutoffIso(LOCAL_ORDER_RETENTION_DAYS);
        const pendingOrderIds = new Set(
          queue
            .filter((t) => t.entity === 'order' && t.action === 'upsert')
            .map((t) => t.recordId)
        );
        const rawLocalOrders = JSON.stringify(localOrders);
        const filteredCloudOrders = cloudOrders.filter(
          (o) => !pendingOrderDeleteIds.has(o.id)
        );
        const mergedOrders = mergeOrderArrays(localOrders, filteredCloudOrders).filter(
          (o) => shouldKeepOrderLocally(o, cutoffIso, pendingOrderIds)
        );
        mergedOrderCount = mergedOrders.length;

        const serializedMergedOrders = JSON.stringify(mergedOrders);
        if (mergedOrders.length > 0 && serializedMergedOrders !== rawLocalOrders) {
          await dbReplaceAllOrders(mergedOrders);
          ordersChanged = true;
        }

        const mergedMenuResult = mergeMenuArrays(
          localMenu,
          cloudMenuRows,
          pendingMenuDeleteIds
        );
        mergedMenuCount = mergedMenuResult.items.length;

        if (mergedMenuResult.changed) {
          await dbReplaceAllMenuItems(mergedMenuResult.items);
          menuChanged = true;
        }

        const currentSoldOutDates = await readSoldOutDatesUnsafe();
        const reconciled = reconcileSoldOutDatesWithMenu(
          currentSoldOutDates,
          mergedMenuResult.items,
          getLocalDateKey(new Date())
        );
        if (reconciled.changed) {
          await writeSoldOutDatesUnsafe(reconciled.nextMap);
        }

        settingsChanged = await applyCloudSettingsIfNewer(cloudSettings);
      });

      if (ordersChanged) notifyOrdersChanged();
      if (menuChanged) notifyMenuChanged();
      if (settingsChanged) notifySettingsChanged();

      const syncedAt = new Date().toISOString();
      await AsyncStorage.setItem(LAST_SUPABASE_SYNC_AT_KEY, syncedAt);
      emitSyncStatus({
        isConnected: true,
        connectionState: 'connected',
        lastSyncedAt: syncedAt,
        lastError: null,
      });

      return {
        ordersSynced: mergedOrderCount,
        menuItemsSynced: mergedMenuCount,
        settingsSynced: settingsChanged,
        syncedAt,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to sync with Supabase';
      emitSyncStatus({
        isConnected: false,
        connectionState: 'offline',
        lastError: msg,
      });
      throw err;
    } finally {
      inFlightPull = null;
    }
  })();

  return inFlightPull;
}

async function handleRealtimeOrderEvent(
  eventType: string,
  newRow: Record<string, unknown> | null,
  oldRow: Record<string, unknown> | null
): Promise<void> {
  let didChange = false;

  await withStorageLock(async () => {
    const localOrders = await dbGetAllOrders();
    const rawLocalOrders = JSON.stringify(localOrders);

    if (eventType === 'DELETE') {
      const deletedId = typeof oldRow?.id === 'string' ? oldRow.id : null;
      if (!deletedId) return;
      const filtered = localOrders.filter((o) => o.id !== deletedId);
      if (filtered.length !== localOrders.length) {
        await dbReplaceAllOrders(filtered);
        didChange = true;
      }
      return;
    }

    if (!newRow) return;
    const incomingOrder = supabaseRowToOrder(newRow);
    if (!incomingOrder) return;

    const merged = mergeOrderArrays(localOrders, [incomingOrder]);
    const serialized = JSON.stringify(merged);
    if (serialized !== rawLocalOrders) {
      await dbReplaceAllOrders(merged);
      didChange = true;
    }
  });

  if (didChange) {
    const nowIso = new Date().toISOString();
    await AsyncStorage.setItem(LAST_SUPABASE_SYNC_AT_KEY, nowIso).catch(() => {});
    emitSyncStatus({ lastSyncedAt: nowIso });
    notifyOrdersChanged();
  }
}

async function handleRealtimeMenuEvent(
  eventType: string,
  newRow: Record<string, unknown> | null,
  oldRow: Record<string, unknown> | null
): Promise<void> {
  let didChange = false;

  await withStorageLock(async () => {
    const localMenu = await dbGetAllMenuItems();
    const rawLocalMenu = JSON.stringify(localMenu);

    if (eventType === 'DELETE') {
      const deletedId = typeof oldRow?.id === 'string' ? oldRow.id : null;
      if (!deletedId) return;
      const filtered = localMenu.filter((item) => item.id !== deletedId);
      if (filtered.length !== localMenu.length) {
        await dbReplaceAllMenuItems(filtered);
        didChange = true;
      }
      const datesMap = await readSoldOutDatesUnsafe();
      if (datesMap[deletedId]) {
        delete datesMap[deletedId];
        await writeSoldOutDatesUnsafe(datesMap);
      }
      return;
    }

    if (!newRow) return;
    const incoming = supabaseRowToMenuItem(newRow);
    if (!incoming) return;

    const menuItem: MenuItem = { ...incoming };
    const existingIdx = localMenu.findIndex((i) => i.id === menuItem.id);
    let updated: MenuItem[];

    if (existingIdx !== -1) {
      const existing = localMenu[existingIdx];
      if (toEpochMs(existing.updatedAt) > toEpochMs(menuItem.updatedAt)) {
        return;
      }
      updated = [...localMenu];
      updated[existingIdx] = menuItem;
    } else {
      updated = [...localMenu, menuItem];
    }

    if (updated.some((item) => typeof item.sortOrder === 'number')) {
      updated.sort(
        (a, b) =>
          (a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
          (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
      );
    }

    const serialized = JSON.stringify(updated);
    if (serialized !== rawLocalMenu) {
      await dbReplaceAllMenuItems(updated);
      didChange = true;
    }

    const datesMap = await readSoldOutDatesUnsafe();
    if (getMenuItemAvailabilityStatus(menuItem) === 'sold_out') {
      if (!datesMap[menuItem.id]) {
        datesMap[menuItem.id] = getLocalDateKey(new Date());
        await writeSoldOutDatesUnsafe(datesMap);
      }
    } else if (datesMap[menuItem.id]) {
      delete datesMap[menuItem.id];
      await writeSoldOutDatesUnsafe(datesMap);
    }
  });

  if (didChange) {
    const nowIso = new Date().toISOString();
    await AsyncStorage.setItem(LAST_SUPABASE_SYNC_AT_KEY, nowIso).catch(() => {});
    emitSyncStatus({ lastSyncedAt: nowIso });
    notifyMenuChanged();
  }
}

async function handleRealtimeSettingsEvent(
  eventType: string,
  newRow: Record<string, unknown> | null
): Promise<void> {
  if (eventType === 'DELETE' || !newRow) return;
  const cloudSettings = extractCloudSettingsFromRow(newRow);
  let didChange = false;

  await withStorageLock(async () => {
    didChange = await applyCloudSettingsIfNewer(cloudSettings);
  });

  if (didChange) {
    const nowIso = new Date().toISOString();
    await AsyncStorage.setItem(LAST_SUPABASE_SYNC_AT_KEY, nowIso).catch(() => {});
    emitSyncStatus({ lastSyncedAt: nowIso });
    notifySettingsChanged();
  }
}

/**
 * Starts reference-counted Supabase Realtime subscriptions, initial two-way merge,
 * and automatic pending-queue retry on reconnect / app foreground.
 */
export function startSupabaseRealtimeSync(): () => void {
  realtimeRefCount += 1;
  const client = getSupabaseClient();

  if (!client) {
    emitSyncStatus({
      isConfigured: false,
      isConnected: false,
      connectionState: 'unconfigured',
    });
    return () => {
      realtimeRefCount = Math.max(0, realtimeRefCount - 1);
    };
  }

  if (!activeChannel) {
    emitSyncStatus({ connectionState: 'connecting' });

    const channel = client
      .channel('koji-live-pos-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: KOJI_ORDERS_TABLE },
        (payload) => {
          void handleRealtimeOrderEvent(
            payload.eventType,
            (payload.new as Record<string, unknown>) || null,
            (payload.old as Record<string, unknown>) || null
          );
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: KOJI_MENU_ITEMS_TABLE },
        (payload) => {
          void handleRealtimeMenuEvent(
            payload.eventType,
            (payload.new as Record<string, unknown>) || null,
            (payload.old as Record<string, unknown>) || null
          );
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: KOJI_SETTINGS_TABLE },
        (payload) => {
          void handleRealtimeSettingsEvent(
            payload.eventType,
            (payload.new as Record<string, unknown>) || null
          );
        }
      )
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') {
          emitSyncStatus({
            isConnected: true,
            connectionState: 'connected',
            lastError: null,
          });
          // Reset stale overnight sold-out dishes, flush offline writes, then pull updates
          void resetStaleSoldOutItems()
            .then(() => flushPendingSyncQueue())
            .then(() => pullAndMergeFromSupabase())
            .catch(() => {});
        } else if (
          status === 'CHANNEL_ERROR' ||
          status === 'TIMED_OUT' ||
          status === 'CLOSED'
        ) {
          emitSyncStatus({
            isConnected: false,
            connectionState: 'offline',
            lastError: err?.message || null,
          });
        }
      });

    activeChannel = channel;

    // Initial startup sync (non-blocking)
    void getSupabaseSyncStatus().then(() =>
      resetStaleSoldOutItems()
        .then(() => flushPendingSyncQueue())
        .then(() => pullAndMergeFromSupabase())
        .catch(() => {})
    );

    const handleAppState = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        void resetStaleSoldOutItems()
          .then(() => flushPendingSyncQueue())
          .then(() => pullAndMergeFromSupabase())
          .catch(() => {});
      }
    };
    appStateSubscription = AppState.addEventListener('change', handleAppState);

    retryIntervalId = setInterval(() => {
      if (currentStatus.pendingQueueCount > 0) {
        void flushPendingSyncQueue()
          .then(() => {
            if (currentStatus.pendingQueueCount === 0) {
              return pullAndMergeFromSupabase();
            }
            return null;
          })
          .catch(() => {});
      }
    }, QUEUE_RETRY_INTERVAL_MS);
  }

  return () => {
    realtimeRefCount = Math.max(0, realtimeRefCount - 1);
    if (realtimeRefCount === 0) {
      if (activeChannel) {
        void client.removeChannel(activeChannel);
        activeChannel = null;
      }
      if (appStateSubscription) {
        appStateSubscription.remove();
        appStateSubscription = null;
      }
      if (retryIntervalId) {
        clearInterval(retryIntervalId);
        retryIntervalId = null;
      }
      emitSyncStatus({
        isConnected: false,
        connectionState: isSupabaseConfigured() ? 'offline' : 'unconfigured',
      });
    }
  };
}
