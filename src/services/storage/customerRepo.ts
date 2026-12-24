import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Haptics from 'expo-haptics';
import * as Contacts from 'expo-contacts/legacy';
import { CustomerProfile, Order } from '../../types';
import { buildCustomerIndex } from '../../utils/customerAutocomplete';
import { syncSettingsToSupabase } from '../supabaseSyncService';
import { CONTACT_SYNC_ACCOUNT_KEY, HOLIDAY_SENT_STORAGE_PREFIX } from './helpers';
import { getOrders } from './orderRepo';

/**
 * Returns a list of unique returning customer profiles sorted by most recent order.
 */
export const getCustomerProfiles = async (): Promise<CustomerProfile[]> => {
  const orders = await getOrders();
  return buildCustomerIndex(orders).filter((c) => c.phone.length === 10);
};


/**
 * Deduplicated Customer Directory & vCard 3.0 (.vcf) Export
 */
export interface CustomerRecord {
  phone: string;       // Clean 10-digit mobile number
  name: string;        // Latest non-empty customer name
  visitCount: number;  // Total orders placed
  lastVisit: string;   // Most recent order ISO timestamp
}

export const HOLIDAY_ANNOUNCEMENT_MSG =
  "Hey there! 🍣 Kōji is taking a short break and will be closed Today.\nWe’ll be back rolling fresh sushi and serving your favorites from tomorrow at our usual evening hours. See you soon!";

export const extractUniqueCustomers = (ordersList: Order[]): CustomerRecord[] => {
  interface InternalCustomer extends CustomerRecord {
    lastVisitMs: number;
  }

  const customerMap = new Map<string, InternalCustomer>();

  // Single-pass O(N) aggregation tracking newest order timestamp per phone
  for (let i = 0; i < ordersList.length; i++) {
    const ord = ordersList[i];
    if (!ord.customerPhone) continue;
    const cleanPhone = ord.customerPhone.replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length < 10) continue;

    const ordMs = Date.parse(ord.timestamp) || 0;
    const trimmedName = ord.customerName ? ord.customerName.trim() : '';
    const existing = customerMap.get(cleanPhone);

    if (existing) {
      existing.visitCount += 1;
      if (ordMs >= existing.lastVisitMs) {
        existing.lastVisitMs = ordMs;
        existing.lastVisit = ord.timestamp;
        if (trimmedName) {
          existing.name = trimmedName;
        }
      } else if (existing.name === 'Guest' && trimmedName) {
        existing.name = trimmedName;
      }
    } else {
      customerMap.set(cleanPhone, {
        phone: cleanPhone,
        name: trimmedName || 'Guest',
        visitCount: 1,
        lastVisit: ord.timestamp,
        lastVisitMs: ordMs,
      });
    }
  }

  // Sort deduplicated customers once by visitCount descending, then recency
  return Array.from(customerMap.values())
    .sort((a, b) => b.visitCount - a.visitCount || b.lastVisitMs - a.lastVisitMs)
    .map(({ lastVisitMs: _ms, ...record }) => record);
};

export interface ContactSyncAccount {
  containerId: string;
  accountName: string;
  accountType?: string;
}

export const getContactSyncAccount = async (): Promise<ContactSyncAccount | null> => {
  try {
    const raw = await AsyncStorage.getItem(CONTACT_SYNC_ACCOUNT_KEY);
    if (raw) return JSON.parse(raw);
  } catch { }
  return null;
};

export const setContactSyncAccount = async (
  account: ContactSyncAccount | null
): Promise<void> => {
  try {
    if (!account) {
      await AsyncStorage.removeItem(CONTACT_SYNC_ACCOUNT_KEY);
    } else {
      await AsyncStorage.setItem(CONTACT_SYNC_ACCOUNT_KEY, JSON.stringify(account));
    }
    void syncSettingsToSupabase();
  } catch { }
};

export const getAvailableContactContainers = async (requestIfMissing = true): Promise<Contacts.Container[]> => {
  const perm = await Contacts.getPermissionsAsync();
  if (perm.status !== 'granted') {
    if (!requestIfMissing) return [];
    const { status } = await Contacts.requestPermissionsAsync();
    if (status !== 'granted') {
      throw new Error('Contacts permission denied. Please grant Contacts permission in device settings.');
    }
  }
  try {
    const containers = await Contacts.getContainersAsync({});
    return containers || [];
  } catch {
    return [];
  }
};

/**
 * Generates a vCard 3.0 (.vcf) file and opens it via native system sharing
 * allowing the user to select their desired Google Account to import contacts directly.
 */
export const importCustomersViaVcf = async (
  customers: CustomerRecord[]
): Promise<void> => {
  if (customers.length === 0) {
    throw new Error('No customers found in order history to import.');
  }

  const vcardEntries = customers.map((c) => {
    const cleanPhone = c.phone.replace(/\D/g, '').slice(-10);
    const formattedPhone = `+91${cleanPhone}`;
    const displayName =
      c.name && c.name !== 'Guest'
        ? `Koji - ${c.name.trim()}`
        : `Koji - Customer ${cleanPhone.slice(-4)}`;
    return [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${displayName}`,
      `TEL;TYPE=CELL:${formattedPhone}`,
      'NOTE:Koji POS Customer',
      'END:VCARD',
    ].join('\n');
  });

  const vcfContent = vcardEntries.join('\n\n') + '\n';
  const cacheDir = FileSystem.cacheDirectory || '';
  const fileUri = `${cacheDir}koji-customers.vcf`;

  await FileSystem.writeAsStringAsync(fileUri, vcfContent, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const isAvailable = await Sharing.isAvailableAsync();
  if (!isAvailable) {
    throw new Error('Sharing is not available on this device');
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: 'text/x-vcard',
    dialogTitle: 'Import Kōji Customers to Google Account',
    UTI: 'public.vcard',
  });
};

export const exportCustomerContactsVcf = importCustomersViaVcf;

export interface ContactSyncResult {
  addedCount: number;
  skippedCount: number;
  totalUnique: number;
  accountName?: string;
}

export const syncCustomerContactsToPhone = async (
  customers: CustomerRecord[],
  targetContainerId?: string,
  targetAccountName?: string
): Promise<ContactSyncResult> => {
  if (customers.length === 0) {
    return { addedCount: 0, skippedCount: 0, totalUnique: 0, accountName: targetAccountName };
  }

  const { status } = await Contacts.requestPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Contacts permission denied. Please grant Contacts permission in device settings.');
  }

  // Fetch existing contacts from target container (or all contacts if container query not supported)
  let existingContacts: Contacts.Contact[] = [];
  try {
    const query: Contacts.ContactQuery = {
      fields: [Contacts.Fields.PhoneNumbers],
    };
    if (targetContainerId) {
      query.containerId = targetContainerId;
    }
    const resp = await Contacts.getContactsAsync(query);
    existingContacts = resp.data || [];
  } catch {
    const resp = await Contacts.getContactsAsync({
      fields: [Contacts.Fields.PhoneNumbers],
    });
    existingContacts = resp.data || [];
  }

  const existingNumbersSet = new Set<string>();
  if (existingContacts && existingContacts.length > 0) {
    for (const c of existingContacts) {
      if (c.phoneNumbers) {
        for (const p of c.phoneNumbers) {
          if (p.number) {
            const clean = p.number.replace(/\D/g, '').slice(-10);
            if (clean.length === 10) {
              existingNumbersSet.add(clean);
            }
          }
        }
      }
    }
  }

  let addedCount = 0;
  let skippedCount = 0;

  for (const cust of customers) {
    const cleanPhone = cust.phone.replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) continue;

    if (existingNumbersSet.has(cleanPhone)) {
      skippedCount++;
    } else {
      const displayName =
        cust.name && cust.name !== 'Guest'
          ? cust.name.trim()
          : `Customer ${cleanPhone.slice(-4)}`;

      const contactPayload: Contacts.Contact = {
        contactType: Contacts.ContactTypes.Person,
        firstName: `Koji - ${displayName}`,
        name: `Koji - ${displayName}`,
        note: 'Koji POS Customer',
        phoneNumbers: [
          {
            label: 'mobile',
            number: `+91${cleanPhone}`,
          },
        ],
      };

      if (targetContainerId) {
        await Contacts.addContactAsync(contactPayload, targetContainerId);
      } else {
        await Contacts.addContactAsync(contactPayload);
      }
      existingNumbersSet.add(cleanPhone);
      addedCount++;
    }
  }

  try {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch { }

  return {
    addedCount,
    skippedCount,
    totalUnique: customers.length,
    accountName: targetAccountName,
  };
};

export const getHolidaySentPhones = async (dateKey: string): Promise<string[]> => {
  try {
    const raw = await AsyncStorage.getItem(`${HOLIDAY_SENT_STORAGE_PREFIX}${dateKey}`);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch { }
  return [];
};

export const markHolidaySentPhone = async (
  dateKey: string,
  phone: string
): Promise<string[]> => {
  try {
    const current = await getHolidaySentPhones(dateKey);
    const updated = Array.from(new Set([...current, phone]));
    await AsyncStorage.setItem(
      `${HOLIDAY_SENT_STORAGE_PREFIX}${dateKey}`,
      JSON.stringify(updated)
    );
    return updated;
  } catch {
    return [];
  }
};

