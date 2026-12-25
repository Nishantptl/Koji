import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { AvailabilityStatus, MenuItem } from '../../types';
import defaultMenuSeed from '../../data/menu.json';
import {
  getLocalDateKey,
  getMenuItemAvailabilityStatus,
  insertMenuItemInCategoryOrder,
  normalizeMenuCategory,
  withSyncedAvailability,
} from '../orderMerge';
import {
  clearSoldOutDates,
  recordSoldOutDate,
  syncMenuItemDeleteToSupabase,
  syncMenuItemsToSupabase,
} from '../supabaseSyncService';
import { MENU_ORDER_NORMALIZED_KEY } from './helpers';
import { dbGetAllMenuItems, dbReplaceAllMenuItems } from './database';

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
  // Preserve exact menu.json / sortOrder sequence (variants grouped together).
  // Do NOT forcibly re-sort Veg items before Non-Veg items.
  return { items, changed: false };
};

/**
 * Reads all menu items from AsyncStorage, seeding from menu.json on first launch.
 */
export const getMenuItems = async (): Promise<MenuItem[]> => {
  try {
    const existingRows = await dbGetAllMenuItems();
    if (existingRows.length === 0) {
      // Seed default menu items
      const initial: MenuItem[] = (defaultMenuSeed as MenuItem[]).map((m) =>
        withSyncedAvailability(m)
      );
      await dbReplaceAllMenuItems(initial);
      await AsyncStorage.setItem(MENU_ORDER_NORMALIZED_KEY, 'true');
      return initial;
    }
    if (existingRows.length > 0) {
      let existingItems: MenuItem[] = existingRows.map((item: MenuItem) =>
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
        await dbReplaceAllMenuItems(existingItems);
      }

      const seedOrderById = new Map<string, number>();
      (defaultMenuSeed as MenuItem[]).forEach((seed, idx) => {
        seedOrderById.set(
          seed.id,
          typeof seed.sortOrder === 'number' ? seed.sortOrder : idx + 1
        );
      });

      const hasExplicitSortOrder = existingItems.some(
        (item) => typeof item.sortOrder === 'number'
      );
      if (hasExplicitSortOrder) {
        existingItems = [...existingItems].sort((a, b) => {
          const orderA = a.sortOrder ?? seedOrderById.get(a.id) ?? Number.MAX_SAFE_INTEGER;
          const orderB = b.sortOrder ?? seedOrderById.get(b.id) ?? Number.MAX_SAFE_INTEGER;
          return orderA - orderB;
        });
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
  await dbReplaceAllMenuItems(seed);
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

  await dbReplaceAllMenuItems(updated);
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

  await dbReplaceAllMenuItems(updated);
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
  await dbReplaceAllMenuItems(updated);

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
  await dbReplaceAllMenuItems(updated);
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
  await dbReplaceAllMenuItems(updated);
  await clearSoldOutDates([id]);
  void syncMenuItemDeleteToSupabase(id).then(() => syncMenuItemsToSupabase(updated));
  return updated;
};

