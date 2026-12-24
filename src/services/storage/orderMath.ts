import { CartItem, Order } from '../../types';
import { isOrderSettledPaid } from '../orderMerge';
import { isOrderFromToday } from './helpers';

// ==========================================
// TOKEN & CALCULATION HELPERS
// ==========================================

export const calculateTodayToken = (orders: Order[]): string => {
  const todayOrders = orders.filter((o) => isOrderFromToday(o.timestamp) && !o.isExpressDrink);
  let maxNum = 0;
  for (const o of todayOrders) {
    const match = o.token?.match(/\d+/);
    if (match) {
      const num = parseInt(match[0], 10);
      if (num > maxNum) maxNum = num;
    }
  }
  const nextIndex = Math.max(todayOrders.length + 1, maxNum + 1);
  return `#${String(nextIndex).padStart(2, '0')}`;
};

/**
 * Recalculates total bill amount by summing active, non-cancelled items.
 */
export const recalculateOrderTotal = (items: CartItem[]): number => {
  return items
    .filter((item) => item.status !== 'cancelled')
    .reduce((sum, item) => sum + item.price * item.quantity, 0);
};

/**
 * Calculates the current outstanding balance due for an order.
 */
export const getOrderBalanceDue = (order: Order): number => {
  if (typeof order.balanceDue === 'number') {
    return Math.max(0, order.balanceDue);
  }
  const paid = typeof order.paidAmount === 'number'
    ? order.paidAmount
    : (typeof order.amountPaid === 'number'
      ? order.amountPaid
      : (isOrderSettledPaid(order) ? order.totalAmount : 0));
  return Math.max(0, order.totalAmount - paid);
};

/**
 * Calculates UPI amount paid so far with safe legacy fallbacks.
 */
export const getOrderUpiPaid = (order: Order): number => {
  if (typeof order.upiPaid === 'number' && !isNaN(order.upiPaid)) {
    return Math.max(0, order.upiPaid);
  }
  if (Array.isArray(order.payments) && order.payments.length > 0) {
    return order.payments
      .filter((p) => p.method === 'UPI')
      .reduce((sum, p) => sum + (p.amount || 0), 0);
  }
  if (isOrderSettledPaid(order) && order.paymentMethod === 'UPI') {
    return typeof order.totalAmount === 'number' ? order.totalAmount : 0;
  }
  return 0;
};

/**
 * Calculates Cash amount paid so far with safe legacy fallbacks.
 */
export const getOrderCashPaid = (order: Order): number => {
  if (typeof order.cashPaid === 'number' && !isNaN(order.cashPaid)) {
    return Math.max(0, order.cashPaid);
  }
  if (Array.isArray(order.payments) && order.payments.length > 0) {
    return order.payments
      .filter((p) => p.method === 'Cash')
      .reduce((sum, p) => sum + (p.amount || 0), 0);
  }
  if (isOrderSettledPaid(order) && order.paymentMethod === 'Cash') {
    return typeof order.totalAmount === 'number' ? order.totalAmount : 0;
  }
  return 0;
};

/**
 * Calculates the amount paid so far for an order with split payment support.
 */
export const getOrderAmountPaid = (order: Order): number => {
  if (typeof order.paidAmount === 'number' && !isNaN(order.paidAmount)) {
    return Math.max(0, order.paidAmount);
  }
  if (typeof order.amountPaid === 'number' && !isNaN(order.amountPaid)) {
    return Math.max(0, order.amountPaid);
  }
  const splitSum = (typeof order.upiPaid === 'number' ? order.upiPaid : 0) +
    (typeof order.cashPaid === 'number' ? order.cashPaid : 0);
  if (splitSum > 0) return splitSum;

  if (Array.isArray(order.payments) && order.payments.length > 0) {
    return order.payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  }
  return isOrderSettledPaid(order) ? (order.totalAmount || 0) : 0;
};

/**
 * Returns true if an order is fully settled/paid (no outstanding balance).
 */
export const isOrderFullyPaid = (order: Order): boolean => {
  const total = typeof order.grandTotal === 'number' && order.grandTotal > 0 ? order.grandTotal : (order.totalAmount || 0);
  const paid = getOrderAmountPaid(order);
  const due = Math.max(0, total - paid);
  const settled = isOrderSettledPaid(order);
  return (settled || paid >= total) && due === 0;
};

/**
 * Returns true if an order is unpaid or has a pending due balance.
 */
export const isOrderUnpaid = (order: Order): boolean => {
  if (
    order.status === 'Cancelled' ||
    (order.status as any) === 'cancelled' ||
    order.paymentStatus === 'Refunded'
  ) {
    return false;
  }
  return !isOrderFullyPaid(order);
};

/**
 * Returns the effective due amount for collection display.
 */
export const getOrderDueAmount = (order: Order): number => {
  const balanceDue = getOrderBalanceDue(order);
  return balanceDue > 0 ? balanceDue : order.totalAmount;
};

