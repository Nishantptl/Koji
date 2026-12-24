import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { MenuItem, Order } from '../../types';
import {
  getLocalDateKey,
  getMenuItemAvailabilityStatus,
  getOrderFreshnessMs,
  withSyncedAvailability,
} from '../orderMerge';
import { MENU_STORAGE_KEY, STORAGE_KEY } from './helpers';

export const SQLITE_DB_NAME = 'koji_pos.db';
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

let dbInstancePromise: Promise<SQLite.SQLiteDatabase> | null = null;
let migrationPromise: Promise<void> | null = null;

async function initSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      token_number TEXT,
      customer_name TEXT,
      customer_phone TEXT,
      status TEXT,
      payment_status TEXT,
      total REAL,
      local_date_key TEXT,
      created_at TEXT,
      updated_at TEXT,
      payload_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_local_date_key ON orders(local_date_key);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON orders(customer_phone);

    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      name TEXT,
      category TEXT,
      price REAL,
      is_veg INTEGER,
      availability_status TEXT,
      sort_order INTEGER,
      updated_at TEXT,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sold_out_dates (
      menu_item_id TEXT PRIMARY KEY,
      date_key TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_key TEXT,
      entity_type TEXT,
      action TEXT,
      payload_json TEXT,
      created_at TEXT
    );
  `);
}

function getOrderRowParams(order: Order): (string | number | null)[] {
  const createdAt = order.createdAt || order.timestamp || new Date().toISOString();
  const freshnessMs = getOrderFreshnessMs(order);
  const updatedAt =
    order.updatedAt || (freshnessMs > 0 ? new Date(freshnessMs).toISOString() : createdAt);
  const localDateKey = getLocalDateKey(createdAt);

  return [
    order.id,
    order.token ?? null,
    order.customerName ?? null,
    order.customerPhone ?? null,
    order.status ?? null,
    order.paymentStatus ?? null,
    typeof order.totalAmount === 'number' ? order.totalAmount : 0,
    localDateKey,
    createdAt,
    updatedAt,
    JSON.stringify(order),
  ];
}

function getMenuRowParams(item: MenuItem, sortOrder: number): (string | number | null)[] {
  const availabilityStatus = getMenuItemAvailabilityStatus(item);
  const synced = withSyncedAvailability(item, availabilityStatus);
  return [
    synced.id,
    synced.name ?? '',
    synced.category ?? 'Sushi',
    typeof synced.price === 'number' ? synced.price : Number(synced.price) || 0,
    synced.isVeg ? 1 : 0,
    availabilityStatus,
    sortOrder,
    synced.updatedAt ?? null,
    JSON.stringify(synced),
  ];
}

async function getRawDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbInstancePromise) {
    dbInstancePromise = (async () => {
      const db = await SQLite.openDatabaseAsync(SQLITE_DB_NAME);
      await initSchema(db);
      return db;
    })();
  }
  return dbInstancePromise;
}

/**
 * One-time lossless auto-migration from AsyncStorage to SQLite.
 * Runs automatically before the first read/write.
 * Leaves the old AsyncStorage keys intact as a safety fallback.
 */
export async function ensureSqliteMigrated(): Promise<void> {
  if (migrationPromise) {
    return migrationPromise;
  }

  migrationPromise = (async () => {
    const db = await getRawDb();
    const migrated = await AsyncStorage.getItem(SQLITE_MIGRATED_FLAG_KEY);
    if (migrated === 'true') {
      return;
    }

    const [rawOrders, rawMenu, rawSoldOutDates, rawQueue] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEY).catch(() => null),
      AsyncStorage.getItem(MENU_STORAGE_KEY).catch(() => null),
      AsyncStorage.getItem(LEGACY_SOLD_OUT_DATES_KEY).catch(() => null),
      AsyncStorage.getItem(LEGACY_PENDING_SYNC_QUEUE_KEY).catch(() => null),
    ]);

    const legacyOrders: Order[] = (() => {
      if (!rawOrders) return [];
      try {
        const parsed = JSON.parse(rawOrders);
        return Array.isArray(parsed) ? (parsed as Order[]) : [];
      } catch {
        return [];
      }
    })();

    const legacyMenu: MenuItem[] = (() => {
      if (!rawMenu) return [];
      try {
        const parsed = JSON.parse(rawMenu);
        return Array.isArray(parsed) ? (parsed as MenuItem[]) : [];
      } catch {
        return [];
      }
    })();

    const legacySoldOutDates: Record<string, string> = (() => {
      if (!rawSoldOutDates) return {};
      try {
        const parsed = JSON.parse(rawSoldOutDates);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        return parsed as Record<string, string>;
      } catch {
        return {};
      }
    })();

    const legacyQueue: StoredPendingSyncTask[] = (() => {
      if (!rawQueue) return [];
      try {
        const parsed = JSON.parse(rawQueue);
        return Array.isArray(parsed) ? (parsed as StoredPendingSyncTask[]) : [];
      } catch {
        return [];
      }
    })();

    await db.withTransactionAsync(async () => {
      for (const order of legacyOrders) {
        if (!order || typeof order.id !== 'string' || !order.id) continue;
        await db.runAsync(
          `INSERT OR REPLACE INTO orders (
            id, token_number, customer_name, customer_phone, status,
            payment_status, total, local_date_key, created_at, updated_at, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ...getOrderRowParams(order)
        );
      }

      for (let i = 0; i < legacyMenu.length; i++) {
        const item = legacyMenu[i];
        if (!item || typeof item.id !== 'string' || !item.id) continue;
        await db.runAsync(
          `INSERT OR REPLACE INTO menu_items (
            id, name, category, price, is_veg,
            availability_status, sort_order, updated_at, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ...getMenuRowParams(item, i)
        );
      }

      for (const [menuItemId, dateKey] of Object.entries(legacySoldOutDates)) {
        if (typeof menuItemId === 'string' && typeof dateKey === 'string' && dateKey.trim()) {
          await db.runAsync(
            `INSERT OR REPLACE INTO sold_out_dates (menu_item_id, date_key) VALUES (?, ?)`,
            menuItemId,
            dateKey.trim()
          );
        }
      }

      for (const task of legacyQueue) {
        if (!task || typeof task.id !== 'string') continue;
        await db.runAsync(
          `INSERT INTO pending_sync_queue (task_key, entity_type, action, payload_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          task.id,
          task.entity ?? '',
          task.action ?? '',
          JSON.stringify(task),
          task.queuedAt ?? new Date().toISOString()
        );
      }
    });

    // Only set migration flag AFTER transaction commits successfully
    await AsyncStorage.setItem(SQLITE_MIGRATED_FLAG_KEY, 'true');
  })().catch((err) => {
    migrationPromise = null;
    throw err;
  });

  return migrationPromise;
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  await ensureSqliteMigrated();
  return getRawDb();
}

// ==========================================
// ORDERS TABLE HELPERS
// ==========================================

export async function dbGetAllOrders(): Promise<Order[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ payload_json: string }>(
    `SELECT payload_json FROM orders ORDER BY created_at DESC`
  );
  const orders: Order[] = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.payload_json) as Order;
      if (parsed && typeof parsed.id === 'string') {
        orders.push(parsed);
      }
    } catch {
      // Skip malformed row
    }
  }
  return orders;
}

export async function dbReplaceAllOrders(orders: Order[]): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM orders`);
    for (const order of orders) {
      if (!order || typeof order.id !== 'string' || !order.id) continue;
      await db.runAsync(
        `INSERT OR REPLACE INTO orders (
          id, token_number, customer_name, customer_phone, status,
          payment_status, total, local_date_key, created_at, updated_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ...getOrderRowParams(order)
      );
    }
  });
}

export async function dbClearAllOrders(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(`DELETE FROM orders`);
}

// ==========================================
// MENU ITEMS TABLE HELPERS
// ==========================================

export async function dbGetAllMenuItems(): Promise<MenuItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ payload_json: string }>(
    `SELECT payload_json FROM menu_items ORDER BY sort_order ASC`
  );
  const items: MenuItem[] = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.payload_json) as MenuItem;
      if (parsed && typeof parsed.id === 'string') {
        items.push(withSyncedAvailability(parsed));
      }
    } catch {
      // Skip malformed row
    }
  }
  return items;
}

export async function dbReplaceAllMenuItems(items: MenuItem[]): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM menu_items`);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || typeof item.id !== 'string' || !item.id) continue;
      await db.runAsync(
        `INSERT OR REPLACE INTO menu_items (
          id, name, category, price, is_veg,
          availability_status, sort_order, updated_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ...getMenuRowParams(item, i)
      );
    }
  });
}

// ==========================================
// SOLD OUT DATES TABLE HELPERS
// ==========================================

export async function dbGetAllSoldOutDates(): Promise<Record<string, string>> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ menu_item_id: string; date_key: string }>(
    `SELECT menu_item_id, date_key FROM sold_out_dates`
  );
  const map: Record<string, string> = {};
  for (const row of rows) {
    if (row.menu_item_id && row.date_key) {
      map[row.menu_item_id] = row.date_key;
    }
  }
  return map;
}

export async function dbReplaceAllSoldOutDates(
  datesMap: Record<string, string>
): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM sold_out_dates`);
    for (const [menuItemId, dateKey] of Object.entries(datesMap)) {
      if (menuItemId && dateKey) {
        await db.runAsync(
          `INSERT OR REPLACE INTO sold_out_dates (menu_item_id, date_key) VALUES (?, ?)`,
          menuItemId,
          dateKey
        );
      }
    }
  });
}

// ==========================================
// PENDING SYNC QUEUE TABLE HELPERS
// ==========================================

export async function dbGetPendingSyncTasks<T extends StoredPendingSyncTask>(): Promise<T[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ payload_json: string }>(
    `SELECT payload_json FROM pending_sync_queue ORDER BY id ASC`
  );
  const tasks: T[] = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.payload_json) as T;
      if (parsed && typeof parsed.id === 'string') {
        tasks.push(parsed);
      }
    } catch {
      // Skip malformed row
    }
  }
  return tasks;
}

export async function dbReplacePendingSyncQueue<T extends StoredPendingSyncTask>(
  queue: T[]
): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM pending_sync_queue`);
    for (const task of queue) {
      if (!task || typeof task.id !== 'string') continue;
      await db.runAsync(
        `INSERT INTO pending_sync_queue (task_key, entity_type, action, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        task.id,
        task.entity ?? '',
        task.action ?? '',
        JSON.stringify(task),
        task.queuedAt ?? new Date().toISOString()
      );
    }
  });
}
