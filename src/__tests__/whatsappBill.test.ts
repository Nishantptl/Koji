const mockOpenURL = jest.fn(async (_url: string) => true);
const mockAlert = jest.fn();

jest.mock('react-native', () => ({
  Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
  Linking: { openURL: (...args: unknown[]) => mockOpenURL(args[0] as string) },
  Platform: { OS: 'android' },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

jest.mock('expo-intent-launcher', () => ({
  startActivityAsync: jest.fn(async () => undefined),
}));

jest.mock('../services/supabaseSyncService', () => ({
  syncSettingsToSupabase: jest.fn(async () => undefined),
}));

import {
  KOJI_GOOGLE_REVIEW_URL,
  sendWhatsAppBill,
} from '../services/whatsappService';
import { Order } from '../types';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-bill-1',
    token: '#07',
    timestamp: '2026-12-23T13:15:00.000Z',
    createdAt: '2026-12-23T13:15:00.000Z',
    status: 'completed',
    paymentStatus: 'Paid',
    isPaid: true,
    customerName: 'Aarav',
    customerPhone: '9876543210',
    items: [
      {
        id: 'sushi-1',
        name: 'California Avocado',
        price: 300,
        quantity: 2,
        category: 'Sushi',
        isVeg: true,
        status: 'completed',
      },
      {
        id: 'mocktail-1',
        name: 'Green Apple Yuzu',
        price: 150,
        quantity: 1,
        category: 'Mocktail',
        isVeg: true,
        status: 'completed',
      },
    ],
    subtotal: 750,
    discount: 0,
    totalAmount: 750,
    grandTotal: 750,
    ...overrides,
  };
}

function getDecodedWhatsAppMessage(): string {
  expect(mockOpenURL).toHaveBeenCalledTimes(1);
  const calledUrl = mockOpenURL.mock.calls[0][0];
  expect(calledUrl).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
  const encodedText = calledUrl.split('?text=')[1];
  return decodeURIComponent(encodedText);
}

describe('whatsappBill (sendWhatsAppBill)', () => {
  beforeEach(() => {
    mockOpenURL.mockClear();
    mockAlert.mockClear();
  });

  it('uses /- pricing format with no ₹ or Rs., omits zero discount/refund, and appends review URL', async () => {
    const ok = await sendWhatsAppBill(makeOrder());
    expect(ok).toBe(true);

    const msg = getDecodedWhatsAppMessage();
    expect(msg).not.toContain('₹');
    expect(msg).not.toContain('Rs.');
    expect(msg).toContain('Hi Aarav, thanks for ordering from *Kōji*! 🍣');
    expect(msg).toContain('• 2 × California Avocado — 600/-');
    expect(msg).toContain('• 1 × Green Apple Yuzu — 150/-');
    expect(msg).toContain('Subtotal: 750/-');
    expect(msg).not.toContain('Discount:');
    expect(msg).not.toContain('Refund / Cancelled:');
    expect(msg).toContain('*Total Paid: 750/-*');
    expect(msg).toContain(KOJI_GOOGLE_REVIEW_URL);
  });

  it('shows Refund / Cancelled when > 0 and Discount when > 0', async () => {
    const ok = await sendWhatsAppBill(
      makeOrder({
        items: [
          {
            id: 'sushi-1',
            name: 'California Avocado',
            price: 300,
            quantity: 2,
            category: 'Sushi',
            isVeg: true,
            status: 'completed',
          },
          {
            id: 'sushi-4',
            name: 'Crispy Chicken',
            price: 350,
            quantity: 1,
            category: 'Sushi',
            isVeg: false,
            status: 'cancelled',
          },
        ],
        subtotal: 950,
        discount: 50,
        totalAmount: 550,
        grandTotal: 550,
        refundedUpi: 350,
      })
    );
    expect(ok).toBe(true);

    const msg = getDecodedWhatsAppMessage();
    expect(msg).toContain('Subtotal: 950/-');
    expect(msg).toContain('Refund / Cancelled: -350/-');
    expect(msg).toContain('Discount: -50/-');
    expect(msg).toContain('*Total Paid: 550/-*');
    expect(msg).not.toContain('₹');
    expect(msg).not.toContain('Rs.');
  });

  it('falls back to "Hi there," when customerName is missing and uses Total Payable for unpaid orders', async () => {
    const ok = await sendWhatsAppBill(
      makeOrder({
        customerName: '   ',
        status: 'preparing',
        paymentStatus: 'Unpaid',
        isPaid: false,
      })
    );
    expect(ok).toBe(true);

    const msg = getDecodedWhatsAppMessage();
    expect(msg).toContain('Hi there, thanks for ordering from *Kōji*! 🍣');
    expect(msg).toContain('*Total Payable: 750/-*');
  });

  it('alerts and does not open WhatsApp when customerPhone is missing or invalid', async () => {
    const ok = await sendWhatsAppBill(makeOrder({ customerPhone: '12345' }));
    expect(ok).toBe(false);
    expect(mockAlert).toHaveBeenCalledWith(
      'Missing Phone Number',
      'No valid phone number is saved for this order.'
    );
    expect(mockOpenURL).not.toHaveBeenCalled();
  });
});
