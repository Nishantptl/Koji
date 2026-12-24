jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
  multiGet: jest.fn(async () => []),
  multiSet: jest.fn(async () => undefined),
}));

jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-sharing', () => ({}));
jest.mock('expo-print', () => ({}));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => undefined),
  selectionAsync: jest.fn(async () => undefined),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
}));
jest.mock('expo-contacts/legacy', () => ({}));
jest.mock('../services/supabaseSyncService', () => ({
  clearSoldOutDates: jest.fn(async () => undefined),
  recordSoldOutDate: jest.fn(async () => undefined),
  resetStaleSoldOutItems: jest.fn(async () => 0),
  syncMenuItemDeleteToSupabase: jest.fn(async () => undefined),
  syncMenuItemsToSupabase: jest.fn(async () => undefined),
  syncOrderDeletesToSupabase: jest.fn(async () => undefined),
  syncOrderToSupabase: jest.fn(async () => undefined),
  syncSettingsToSupabase: jest.fn(async () => undefined),
}));

import {
  calculateTodayToken,
  getOrderBalanceDue,
  getOrderCashPaid,
  getOrderUpiPaid,
  isOrderFullyPaid,
  recalculateOrderTotal,
} from '../services/storage';
import { CartItem, Order } from '../types';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-1',
    token: '#01',
    timestamp: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    status: 'preparing',
    items: [
      {
        id: 'sushi-1',
        name: 'California Avocado',
        price: 300,
        quantity: 2,
        category: 'Sushi',
        isVeg: true,
        status: 'pending',
      },
    ],
    totalAmount: 600,
    ...overrides,
  };
}

describe('orderMath', () => {
  describe('recalculateOrderTotal', () => {
    it('sums active items and excludes cancelled items', () => {
      const items: CartItem[] = [
        {
          id: 'i1',
          name: 'California Avocado',
          price: 300,
          quantity: 2,
          category: 'Sushi',
          isVeg: true,
          status: 'pending',
        },
        {
          id: 'i2',
          name: 'Spicy Chicken Roll',
          price: 350,
          quantity: 1,
          category: 'Sushi',
          isVeg: false,
          status: 'cancelled',
        },
        {
          id: 'i3',
          name: 'Green Apple Yuzu',
          price: 150,
          quantity: 1,
          category: 'Mocktail',
          isVeg: true,
          status: 'completed',
        },
      ];

      expect(recalculateOrderTotal(items)).toBe(750);
    });

    it('returns 0 when all items are cancelled', () => {
      const items: CartItem[] = [
        {
          id: 'i1',
          name: 'California Avocado',
          price: 300,
          quantity: 1,
          category: 'Sushi',
          isVeg: true,
          status: 'cancelled',
        },
      ];
      expect(recalculateOrderTotal(items)).toBe(0);
    });
  });

  describe('getOrderBalanceDue', () => {
    it('returns explicit balanceDue when present (clamped to >= 0)', () => {
      expect(getOrderBalanceDue(makeOrder({ totalAmount: 600, balanceDue: 250 }))).toBe(250);
      expect(getOrderBalanceDue(makeOrder({ totalAmount: 600, balanceDue: -50 }))).toBe(0);
    });

    it('computes partial payment due after discount from totalAmount - paidAmount', () => {
      const order = makeOrder({
        subtotal: 600,
        discount: 100,
        totalAmount: 500,
        paidAmount: 200,
      });
      expect(getOrderBalanceDue(order)).toBe(300);
    });

    it('returns 0 for settled paid orders', () => {
      const order = makeOrder({
        totalAmount: 500,
        status: 'completed',
        paymentStatus: 'Paid',
        isPaid: true,
      });
      expect(getOrderBalanceDue(order)).toBe(0);
    });
  });

  describe('getOrderUpiPaid & getOrderCashPaid', () => {
    it('reads explicit split UPI + Cash fields', () => {
      const order = makeOrder({
        totalAmount: 1000,
        upiPaid: 650,
        cashPaid: 350,
        paymentMethod: 'UPI + Cash',
        paymentStatus: 'Paid',
        isPaid: true,
      });
      expect(getOrderUpiPaid(order)).toBe(650);
      expect(getOrderCashPaid(order)).toBe(350);
    });

    it('falls back to payments[] ledger for split payments', () => {
      const order = makeOrder({
        totalAmount: 800,
        payments: [
          { method: 'UPI', amount: 500, paidAt: '2026-12-23T10:00:00.000Z' },
          { method: 'Cash', amount: 200, paidAt: '2026-12-23T10:05:00.000Z' },
        ],
        paymentStatus: 'Partial',
        isPaid: false,
      });
      expect(getOrderUpiPaid(order)).toBe(500);
      expect(getOrderCashPaid(order)).toBe(200);
    });

    it('falls back to legacy paymentMethod on settled orders', () => {
      const upiOrder = makeOrder({
        totalAmount: 450,
        status: 'completed',
        paymentMethod: 'UPI',
        paymentStatus: 'Paid',
        isPaid: true,
      });
      expect(getOrderUpiPaid(upiOrder)).toBe(450);
      expect(getOrderCashPaid(upiOrder)).toBe(0);

      const cashOrder = makeOrder({
        totalAmount: 450,
        status: 'completed',
        paymentMethod: 'Cash',
        paymentStatus: 'Paid',
        isPaid: true,
      });
      expect(getOrderCashPaid(cashOrder)).toBe(450);
      expect(getOrderUpiPaid(cashOrder)).toBe(0);
    });
  });

  describe('isOrderFullyPaid', () => {
    it('returns true for a discounted order settled via split UPI + Cash', () => {
      const order = makeOrder({
        subtotal: 1000,
        discount: 100,
        totalAmount: 900,
        grandTotal: 900,
        upiPaid: 500,
        cashPaid: 400,
        paidAmount: 900,
        balanceDue: 0,
        paymentMethod: 'UPI + Cash',
        paymentStatus: 'Paid',
        isPaid: true,
      });
      expect(isOrderFullyPaid(order)).toBe(true);
    });

    it('returns false for a partial payment with balance due', () => {
      const order = makeOrder({
        totalAmount: 600,
        grandTotal: 600,
        upiPaid: 300,
        cashPaid: 0,
        paidAmount: 300,
        balanceDue: 300,
        paymentStatus: 'Partial',
        isPaid: false,
      });
      expect(isOrderFullyPaid(order)).toBe(false);
    });

    it('returns false for an unpaid order', () => {
      const order = makeOrder({
        totalAmount: 600,
        paymentStatus: 'Unpaid',
        isPaid: false,
      });
      expect(isOrderFullyPaid(order)).toBe(false);
    });
  });

  describe('calculateTodayToken', () => {
    it('starts at #01 when there are no orders today', () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);

      const orders = [
        makeOrder({ id: 'old-1', token: '#12', timestamp: yesterday.toISOString() }),
      ];
      expect(calculateTodayToken(orders)).toBe('#01');
    });

    it('increments past the highest token today and ignores express drink orders', () => {
      const nowIso = new Date().toISOString();
      const orders = [
        makeOrder({ id: 't1', token: '#01', timestamp: nowIso }),
        makeOrder({ id: 't2', token: '#04', timestamp: nowIso }),
        makeOrder({
          id: 'drink-1',
          token: '#99',
          timestamp: nowIso,
          isExpressDrink: true,
        }),
      ];
      expect(calculateTodayToken(orders)).toBe('#05');
    });
  });
});
