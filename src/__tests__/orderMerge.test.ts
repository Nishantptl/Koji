import {
  getLocalDateKey,
  getOrderKotBatches,
  insertMenuItemInCategoryOrder,
  mergeOrderArrays,
} from '../services/orderMerge';
import { MenuItem, Order } from '../types';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-1',
    token: '#01',
    timestamp: '2026-12-23T10:00:00.000Z',
    createdAt: '2026-12-23T10:00:00.000Z',
    status: 'preparing',
    items: [
      {
        id: 'sushi-1',
        name: 'California Avocado',
        price: 300,
        quantity: 1,
        category: 'Sushi',
        isVeg: true,
        status: 'pending',
      },
    ],
    totalAmount: 300,
    ...overrides,
  };
}

describe('orderMerge', () => {
  describe('getLocalDateKey', () => {
    it('formats a Date using local calendar YYYY-MM-DD (not UTC)', () => {
      // Local time: 2026-12-23 00:30:00 local
      const localMidnightPlus = new Date(2026, 11, 23, 0, 30, 0);
      expect(getLocalDateKey(localMidnightPlus)).toBe('2026-12-23');
    });

    it('pads single-digit month and day with leading zeros', () => {
      const earlyDate = new Date(2026, 0, 5, 19, 15, 0);
      expect(getLocalDateKey(earlyDate)).toBe('2026-01-05');
    });

    it('returns an empty string for invalid date input', () => {
      expect(getLocalDateKey('not-a-date')).toBe('');
    });
  });

  describe('mergeOrderArrays', () => {
    it('keeps whichever order version has the newer updatedAt timestamp', () => {
      const localOlder = makeOrder({
        id: 'ord-1',
        updatedAt: '2026-12-23T10:05:00.000Z',
        totalAmount: 300,
      });
      const cloudNewer = makeOrder({
        id: 'ord-1',
        updatedAt: '2026-12-23T10:10:00.000Z',
        totalAmount: 600,
      });

      const merged = mergeOrderArrays([localOlder], [cloudNewer]);
      expect(merged).toHaveLength(1);
      expect(merged[0].totalAmount).toBe(600);

      const localNewer = makeOrder({
        id: 'ord-1',
        updatedAt: '2026-12-23T10:20:00.000Z',
        totalAmount: 900,
      });
      const merged2 = mergeOrderArrays([localNewer], [cloudNewer]);
      expect(merged2[0].totalAmount).toBe(900);
    });

    it('never reverts a settled paid/completed order when freshness timestamps tie', () => {
      const settledLocal = makeOrder({
        id: 'ord-1',
        updatedAt: '2026-12-23T10:15:00.000Z',
        status: 'completed',
        paymentStatus: 'Paid',
        isPaid: true,
        amountPaid: 300,
        paidAmount: 300,
        balanceDue: 0,
      });
      const stalePreparingCloud = makeOrder({
        id: 'ord-1',
        updatedAt: '2026-12-23T10:15:00.000Z',
        status: 'preparing',
        paymentStatus: 'Unpaid',
        isPaid: false,
        amountPaid: 0,
        paidAmount: 0,
        balanceDue: 300,
      });

      const merged = mergeOrderArrays([settledLocal], [stalePreparingCloud]);
      expect(merged).toHaveLength(1);
      expect(merged[0].status).toBe('completed');
      expect(merged[0].isPaid).toBe(true);
      expect(merged[0].paymentStatus).toBe('Paid');
      expect(merged[0].amountPaid).toBe(300);
    });

    it('preserves unique orders from both local and cloud sorted newest-first', () => {
      const older = makeOrder({
        id: 'ord-old',
        createdAt: '2026-12-23T08:00:00.000Z',
        timestamp: '2026-12-23T08:00:00.000Z',
      });
      const newer = makeOrder({
        id: 'ord-new',
        createdAt: '2026-12-23T12:00:00.000Z',
        timestamp: '2026-12-23T12:00:00.000Z',
      });

      const merged = mergeOrderArrays([older], [newer]);
      expect(merged.map((o) => o.id)).toEqual(['ord-new', 'ord-old']);
    });
  });

  describe('getOrderKotBatches', () => {
    it('returns existing kotBatches when present and non-empty', () => {
      const existingBatches = [
        {
          batchIndex: 0,
          label: 'Initial',
          items: [
            {
              id: 'sushi-1',
              name: 'California Avocado',
              price: 300,
              quantity: 1,
              category: 'Sushi',
              isVeg: true,
              status: 'pending' as const,
            },
          ],
          createdAt: '2026-12-23T10:00:00.000Z',
          isPrinted: true,
        },
        {
          batchIndex: 1,
          label: 'Add-on 1',
          items: [
            {
              id: 'mocktail-1',
              name: 'Green Apple Yuzu',
              price: 150,
              quantity: 1,
              category: 'Mocktail',
              isVeg: true,
              status: 'pending' as const,
            },
          ],
          createdAt: '2026-12-23T10:12:00.000Z',
          isPrinted: false,
        },
      ];

      const order = makeOrder({ kotBatches: existingBatches });
      expect(getOrderKotBatches(order)).toBe(existingBatches);
    });

    it('synthesizes a single printed Initial batch for legacy orders without kotBatches', () => {
      const order = makeOrder({ kotBatches: undefined });
      const batches = getOrderKotBatches(order);

      expect(batches).toHaveLength(1);
      expect(batches[0]).toMatchObject({
        batchIndex: 0,
        label: 'Initial',
        isPrinted: true,
        createdAt: order.createdAt,
      });
      expect(batches[0].items).toEqual(order.items);
    });
  });

  describe('insertMenuItemInCategoryOrder', () => {
    const baseMenu: MenuItem[] = [
      { id: 's1', name: 'California Avocado', price: 300, category: 'Sushi', isVeg: true },
      { id: 's2', name: 'Cheese Corn Cheddar Melt', price: 320, category: 'Sushi', isVeg: true },
      { id: 's3', name: 'Crispy Chicken', price: 350, category: 'Sushi', isVeg: false },
      { id: 'w1', name: 'Crispy Lotus Stem', price: 280, category: 'Wok & Crisp', isVeg: true },
      { id: 'w2', name: 'Chilli Chicken', price: 330, category: 'Wok & Crisp', isVeg: false },
    ];

    it('inserts a new Veg item right after the last Veg item in its category', () => {
      const vegTempura: MenuItem = {
        id: 's-new-veg',
        name: 'Veg Tempura',
        price: 310,
        category: 'Sushi',
        isVeg: true,
      };

      const result = insertMenuItemInCategoryOrder(baseMenu, vegTempura);
      expect(result.map((i) => i.id)).toEqual(['s1', 's2', 's-new-veg', 's3', 'w1', 'w2']);
    });

    it('inserts a new Non-Veg item at the end of its category block', () => {
      const spicyChicken: MenuItem = {
        id: 's-new-nonveg',
        name: 'Spicy Black Chicken',
        price: 360,
        category: 'Sushi',
        isVeg: false,
      };

      const result = insertMenuItemInCategoryOrder(baseMenu, spicyChicken);
      expect(result.map((i) => i.id)).toEqual(['s1', 's2', 's3', 's-new-nonveg', 'w1', 'w2']);
    });

    it('inserts a Veg item at the start of a category that has no Veg items yet', () => {
      const nonVegOnly: MenuItem[] = [
        { id: 's3', name: 'Crispy Chicken', price: 350, category: 'Sushi', isVeg: false },
        { id: 'w1', name: 'Lotus Stem', price: 280, category: 'Wok & Crisp', isVeg: true },
      ];
      const newVeg: MenuItem = {
        id: 's-first-veg',
        name: 'Avocado Maki',
        price: 290,
        category: 'Sushi',
        isVeg: true,
      };

      const result = insertMenuItemInCategoryOrder(nonVegOnly, newVeg);
      expect(result.map((i) => i.id)).toEqual(['s-first-veg', 's3', 'w1']);
    });

    it('appends items from a brand-new category at the end', () => {
      const newCat: MenuItem = {
        id: 'd1',
        name: 'Matcha Cheesecake',
        price: 250,
        category: 'Dessert',
        isVeg: true,
      };

      const result = insertMenuItemInCategoryOrder(baseMenu, newCat);
      expect(result[result.length - 1].id).toBe('d1');
    });
  });
});
