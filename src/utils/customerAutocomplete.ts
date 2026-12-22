import { CustomerProfile, Order } from '../types';

export interface IndexedCustomer {
  name: string;
  phone: string;
  orderCount: number;
  lastOrderTimestamp: string;
}

/**
 * Strips non-digit characters and returns the trailing 10 digits.
 */
export function normalizePhone(raw?: string): string {
  return (raw || '').replace(/\D/g, '').slice(-10);
}

/**
 * Formats a 10-digit Indian mobile number as `XXXXX XXXXX` for scannability.
 */
export function formatTenDigitPhone(raw?: string): string {
  const digits = normalizePhone(raw);
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return digits;
}

function isProperlyCapitalized(name: string): boolean {
  const trimmed = name.trim();
  return trimmed.length > 0 && /[A-Z]/.test(trimmed) && trimmed !== trimmed.toLowerCase();
}

function pickPreferredName(
  existingName: string,
  candidateName: string,
  candidateIsNewer: boolean
): string {
  const existing = existingName.trim();
  const candidate = candidateName.trim();
  if (!existing) return candidate;
  if (!candidate) return existing;

  const existingCap = isProperlyCapitalized(existing);
  const candidateCap = isProperlyCapitalized(candidate);

  if (candidateCap && !existingCap) return candidate;
  if (existingCap && !candidateCap) return existing;

  return candidateIsNewer ? candidate : existing;
}

function toMs(iso?: string): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Builds a deduplicated customer index grouped by normalized 10-digit phone
 * (or normalized lowercase name when phone is absent), preferring properly
 * capitalized names over all-lowercase duplicates.
 */
export function buildCustomerIndex(
  orders: Order[],
  directoryContacts: CustomerProfile[] = []
): IndexedCustomer[] {
  const map = new Map<string, IndexedCustomer>();

  for (const order of orders) {
    if (order.isExpressDrink) continue;

    const rawName = (order.customerName || '').trim();
    const phone = normalizePhone(order.customerPhone);
    const nameLower = rawName.toLowerCase();

    if ((!rawName || nameLower === 'quick drink' || nameLower === 'walk-in') && !phone) {
      continue;
    }

    const key = phone || `name:${nameLower}`;
    if (!key || key === 'name:') continue;

    const ts = order.createdAt || order.timestamp || '';
    const existing = map.get(key);

    if (existing) {
      existing.orderCount += 1;
      const isNewer = toMs(ts) >= toMs(existing.lastOrderTimestamp);
      if (isNewer && ts) {
        existing.lastOrderTimestamp = ts;
      }
      if (rawName && nameLower !== 'quick drink' && nameLower !== 'walk-in') {
        existing.name = pickPreferredName(existing.name, rawName, isNewer);
      }
      if (!existing.phone && phone) {
        existing.phone = phone;
      }
    } else {
      map.set(key, {
        name:
          rawName && nameLower !== 'quick drink' && nameLower !== 'walk-in'
            ? rawName
            : 'Guest',
        phone,
        orderCount: 1,
        lastOrderTimestamp: ts,
      });
    }
  }

  for (const contact of directoryContacts) {
    const rawName = (contact.name || '').trim();
    const phone = normalizePhone(contact.phone);
    if (!rawName && !phone) continue;

    const key = phone || `name:${rawName.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      if (rawName) {
        existing.name = pickPreferredName(existing.name, rawName, false);
      }
    } else {
      map.set(key, {
        name: rawName || 'Guest',
        phone,
        orderCount: typeof contact.orderCount === 'number' ? contact.orderCount : 0,
        lastOrderTimestamp: contact.lastOrderTimestamp || '',
      });
    }
  }

  return Array.from(map.values());
}

/**
 * Returns up to 5 matching returning customers using strict word/full-name
 * prefix matching for names (so "Om" never matches "Komal") and digit prefix/contains
 * matching for phone numbers.
 */
export function getCustomerSuggestions(
  customers: IndexedCustomer[],
  query: string,
  isPhoneInput: boolean
): IndexedCustomer[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const digits = trimmed.replace(/\D/g, '');
  const treatAsPhone = isPhoneInput || digits.length > 0;

  if (treatAsPhone) {
    if (digits.length < 3) return [];

    const matched = customers.filter((customer) => {
      if (!customer.phone) return false;
      if (customer.phone.startsWith(digits)) return true;
      return digits.length >= 4 && customer.phone.includes(digits);
    });

    return matched
      .sort((a, b) => {
        const aExact = a.phone === digits ? 1 : 0;
        const bExact = b.phone === digits ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;

        const aPrefix = a.phone.startsWith(digits) ? 1 : 0;
        const bPrefix = b.phone.startsWith(digits) ? 1 : 0;
        if (aPrefix !== bPrefix) return bPrefix - aPrefix;

        if (a.orderCount !== b.orderCount) return b.orderCount - a.orderCount;
        return toMs(b.lastOrderTimestamp) - toMs(a.lastOrderTimestamp);
      })
      .slice(0, 5);
  }

  if (trimmed.length < 2) return [];
  const q = trimmed.toLowerCase();

  const matched = customers.filter((customer) => {
    const nameLower = customer.name.trim().toLowerCase();
    if (!nameLower) return false;
    if (nameLower.startsWith(q)) return true;
    const words = nameLower.split(/\s+/);
    return words.some((part) => part.startsWith(q));
  });

  return matched
    .sort((a, b) => {
      const aName = a.name.trim().toLowerCase();
      const bName = b.name.trim().toLowerCase();

      const aExact = aName === q ? 1 : 0;
      const bExact = bName === q ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;

      const aFullPrefix = aName.startsWith(q) ? 1 : 0;
      const bFullPrefix = bName.startsWith(q) ? 1 : 0;
      if (aFullPrefix !== bFullPrefix) return bFullPrefix - aFullPrefix;

      if (a.orderCount !== b.orderCount) return b.orderCount - a.orderCount;
      return toMs(b.lastOrderTimestamp) - toMs(a.lastOrderTimestamp);
    })
    .slice(0, 6);
}

/**
 * Jointly evaluates `customerName` and `customerPhone`:
 * - When `nameQuery.length >= 2`, filters by strict full-name / word prefix (`startsWith`)
 *   and allows narrowing by even 1 phone digit (`phoneDigits.length >= 1`).
 * - When `nameQuery.length < 2`, requires `phoneDigits.length >= 3`.
 * - Sorts exact match -> prefix match -> highest `orderCount` -> recency, capped at 6 rows.
 */
export function getJointCustomerSuggestions(
  customers: IndexedCustomer[],
  customerName: string,
  customerPhone: string
): IndexedCustomer[] {
  const nameQuery = customerName.trim().toLowerCase();
  const phoneDigits = customerPhone.replace(/\D/g, '');
  const hasNameQuery = nameQuery.length >= 2;

  if (!hasNameQuery && phoneDigits.length < 3) {
    return [];
  }

  let candidates = customers;

  // Step A: Strict word/full-name prefix filter
  if (hasNameQuery) {
    candidates = candidates.filter((customer) => {
      const nameLower = customer.name.trim().toLowerCase();
      if (!nameLower) return false;
      if (nameLower.startsWith(nameQuery)) return true;
      const words = nameLower.split(/\s+/);
      return words.some((w) => w.startsWith(nameQuery));
    });
  }

  // Step B: Phone filter (1-digit narrowing when nameQuery >= 2; 3+ digits when phone-only)
  if (phoneDigits.length > 0) {
    if (hasNameQuery) {
      const prefixMatches = candidates.filter(
        (c) => c.phone && c.phone.startsWith(phoneDigits)
      );
      candidates =
        prefixMatches.length > 0
          ? prefixMatches
          : candidates.filter((c) => c.phone && c.phone.includes(phoneDigits));
    } else {
      candidates = candidates.filter((c) => {
        if (!c.phone) return false;
        if (c.phone.startsWith(phoneDigits)) return true;
        return phoneDigits.length >= 4 && c.phone.includes(phoneDigits);
      });
    }
  }

  return candidates
    .sort((a, b) => {
      const aName = a.name.trim().toLowerCase();
      const bName = b.name.trim().toLowerCase();

      const aExact =
        (phoneDigits.length > 0 && a.phone === phoneDigits) ||
        (hasNameQuery && aName === nameQuery)
          ? 1
          : 0;
      const bExact =
        (phoneDigits.length > 0 && b.phone === phoneDigits) ||
        (hasNameQuery && bName === nameQuery)
          ? 1
          : 0;
      if (aExact !== bExact) return bExact - aExact;

      const aPrefix =
        (phoneDigits.length > 0 && a.phone.startsWith(phoneDigits)) ||
        (hasNameQuery && aName.startsWith(nameQuery))
          ? 1
          : 0;
      const bPrefix =
        (phoneDigits.length > 0 && b.phone.startsWith(phoneDigits)) ||
        (hasNameQuery && bName.startsWith(nameQuery))
          ? 1
          : 0;
      if (aPrefix !== bPrefix) return bPrefix - aPrefix;

      if (a.orderCount !== b.orderCount) return b.orderCount - a.orderCount;
      return toMs(b.lastOrderTimestamp) - toMs(a.lastOrderTimestamp);
    })
    .slice(0, 6);
}
