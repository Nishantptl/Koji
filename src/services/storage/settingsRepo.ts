import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { UpiConfig } from '../../types';
import { syncSettingsToSupabase } from '../supabaseSyncService';
import {
  formatDateYYYYMMDD,
  KITCHEN_WAIT_OFFSET_KEY,
  LAST_ACTIVE_DATE_KEY,
  PAYMENT_QR_STORAGE_KEY,
  SUSHI_WAIT_OFFSET_KEY,
  UPI_CONFIG_STORAGE_KEY,
} from './helpers';

export const getUpiConfig = async (): Promise<UpiConfig> => {
  try {
    const json = await AsyncStorage.getItem(UPI_CONFIG_STORAGE_KEY);
    if (json) {
      const parsed = JSON.parse(json);
      return {
        upiId: parsed.upiId || '',
        merchantName: parsed.merchantName || 'Kōji',
      };
    }
    return { upiId: '', merchantName: 'Kōji' };
  } catch {
    return { upiId: '', merchantName: 'Kōji' };
  }
};

export const saveUpiConfig = async (config: UpiConfig): Promise<void> => {
  await AsyncStorage.setItem(UPI_CONFIG_STORAGE_KEY, JSON.stringify(config));
  void syncSettingsToSupabase();
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch { }
};

export const getPaymentQrUri = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(PAYMENT_QR_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const savePaymentQrUri = async (uri: string): Promise<void> => {
  await AsyncStorage.setItem(PAYMENT_QR_STORAGE_KEY, uri);
  void syncSettingsToSupabase();
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch { }
};

export const resetPaymentQrUri = async (): Promise<void> => {
  await AsyncStorage.removeItem(PAYMENT_QR_STORAGE_KEY);
  void syncSettingsToSupabase();
  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  } catch { }
};

// ==========================================
// DAILY ACTIVE DATE & ROLLOVER SAFEGUARD
// ==========================================

export const getLastActiveDate = async (): Promise<string | null> => {
  try {
    return await AsyncStorage.getItem(LAST_ACTIVE_DATE_KEY);
  } catch {
    return null;
  }
};

export const setLastActiveDate = async (dateStr: string): Promise<void> => {
  try {
    await AsyncStorage.setItem(LAST_ACTIVE_DATE_KEY, dateStr);
  } catch { }
};

/**
 * Midnight rollover check:
 * Compares current local date ('YYYY-MM-DD') with stored lastActiveDate.
 * If todayDate !== lastActiveDate:
 *   - Automatically updates lastActiveDate in AsyncStorage.
 *   - Ensures token generation starts from #01 and today's shift KPIs start fresh at ₹0.
 *   - Historical orders remain completely intact for Order History and Export Reports.
 */
export const checkAndHandleDailyRollover = async (): Promise<{
  isRollover: boolean;
  todayDate: string;
  previousDate: string | null;
}> => {
  const todayDate = formatDateYYYYMMDD(new Date());
  let lastActiveDate: string | null = null;
  try {
    lastActiveDate = await AsyncStorage.getItem(LAST_ACTIVE_DATE_KEY);
  } catch { }

  if (!lastActiveDate || lastActiveDate !== todayDate) {
    try {
      await AsyncStorage.setItem(LAST_ACTIVE_DATE_KEY, todayDate);
    } catch { }
    return {
      isRollover: true,
      todayDate,
      previousDate: lastActiveDate,
    };
  }

  return {
    isRollover: false,
    todayDate,
    previousDate: lastActiveDate,
  };
};


export const getSushiWaitOffset = async (): Promise<number> => {
  try {
    const val = await AsyncStorage.getItem(SUSHI_WAIT_OFFSET_KEY);
    if (val !== null) {
      const parsed = parseInt(val, 10);
      return isNaN(parsed) ? 0 : parsed;
    }
  } catch { }
  return 0;
};

export const setSushiWaitOffset = async (offset: number): Promise<void> => {
  try {
    await AsyncStorage.setItem(SUSHI_WAIT_OFFSET_KEY, offset.toString());
    void syncSettingsToSupabase();
  } catch { }
};


export const getKitchenWaitOffset = async (): Promise<number> => {
  try {
    const val = await AsyncStorage.getItem(KITCHEN_WAIT_OFFSET_KEY);
    if (val !== null) {
      const parsed = parseInt(val, 10);
      return isNaN(parsed) ? 0 : parsed;
    }
  } catch { }
  return 0;
};

export const setKitchenWaitOffset = async (offset: number): Promise<void> => {
  try {
    await AsyncStorage.setItem(KITCHEN_WAIT_OFFSET_KEY, offset.toString());
    void syncSettingsToSupabase();
  } catch { }
};

