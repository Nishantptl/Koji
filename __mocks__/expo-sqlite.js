// Lightweight in-memory mock for expo-sqlite used in Jest Node tests
function createMockDatabase() {
  const orders = new Map();
  const menuItems = new Map();
  const soldOutDates = new Map();
  let syncQueue = [];
  let nextQueueId = 1;

  return {
    execAsync: async () => undefined,
    withTransactionAsync: async (fn) => {
      await fn();
    },
    runAsync: async (sql, ...params) => {
      const s = sql.trim();
      if (s.startsWith('DELETE FROM orders')) {
        orders.clear();
      } else if (s.startsWith('INSERT OR REPLACE INTO orders')) {
        orders.set(params[0], { id: params[0], created_at: params[8], payload_json: params[10] });
      } else if (s.startsWith('DELETE FROM menu_items')) {
        menuItems.clear();
      } else if (s.startsWith('INSERT OR REPLACE INTO menu_items')) {
        menuItems.set(params[0], { id: params[0], sort_order: params[6], payload_json: params[8] });
      } else if (s.startsWith('DELETE FROM sold_out_dates')) {
        soldOutDates.clear();
      } else if (s.startsWith('INSERT OR REPLACE INTO sold_out_dates')) {
        soldOutDates.set(params[0], { menu_item_id: params[0], date_key: params[1] });
      } else if (s.startsWith('DELETE FROM pending_sync_queue')) {
        syncQueue = [];
      } else if (s.startsWith('INSERT INTO pending_sync_queue')) {
        syncQueue.push({
          id: nextQueueId++,
          task_key: params[0],
          entity_type: params[1],
          action: params[2],
          payload_json: params[3],
          created_at: params[4],
        });
      }
      return { changes: 1, lastInsertRowId: nextQueueId - 1 };
    },
    getAllAsync: async (sql) => {
      const s = sql.trim();
      if (s.includes('FROM orders')) {
        return Array.from(orders.values()).sort((a, b) =>
          String(b.created_at || '').localeCompare(String(a.created_at || ''))
        );
      }
      if (s.includes('FROM menu_items')) {
        return Array.from(menuItems.values()).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      }
      if (s.includes('FROM sold_out_dates')) {
        return Array.from(soldOutDates.values());
      }
      if (s.includes('FROM pending_sync_queue')) {
        return [...syncQueue].sort((a, b) => a.id - b.id);
      }
      return [];
    },
    getFirstAsync: async () => null,
  };
}

module.exports = {
  openDatabaseAsync: jest.fn(async () => createMockDatabase()),
};
