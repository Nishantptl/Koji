import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  GoogleSignin,
  isErrorWithCode,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import {
  GoogleBackupAccount,
  GoogleDriveBackupMetadata,
  KojiCloudBackupPayload,
  Order,
  RestoreBackupResult,
} from '../types';
import {
  mergeOrderArrays,
  parseOrdersJson,
  toEpochMs,
} from './orderMerge';

export { mergeOrderArrays };

export const GOOGLE_BACKUP_ACCOUNT_KEY = '@koji_google_backup_account';
export const LAST_CLOUD_BACKUP_AT_KEY = '@koji_last_cloud_backup_at';
export const AUTO_BACKUP_ENABLED_KEY = '@koji_auto_backup_enabled';
export const RESTORE_PROMPT_DISMISSED_KEY = '@koji_restore_prompt_dismissed';

const GOOGLE_WEB_CLIENT_ID =
  '927187244329-foo4oorreb665ejbmk9tl15l69o0e818.apps.googleusercontent.com';
const DRIVE_APP_DATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const CONTACTS_SCOPE = 'https://www.googleapis.com/auth/contacts';
const REQUIRED_GOOGLE_SCOPES = [DRIVE_APP_DATA_SCOPE, CONTACTS_SCOPE];
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const PEOPLE_CONNECTIONS_URL =
  'https://people.googleapis.com/v1/people/me/connections';
const PEOPLE_CREATE_CONTACT_URL =
  'https://people.googleapis.com/v1/people:createContact';
const BACKUP_FILENAME = 'koji_pos_backup_v1.json';
const AUTO_BACKUP_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12 hours

const ORDERS_CACHE_KEY = 'koji_orders_cache';
const MENU_CACHE_KEY = 'koji_menu_cache';

const FIXED_BACKUP_KEYS = [
  ORDERS_CACHE_KEY,
  MENU_CACHE_KEY,
  '@koji_payment_qr',
  '@koji_upi_config',
  '@koji_last_active_date',
  '@koji_paper_width',
  '@koji_autoprint_kot',
  '@koji_notify_channel',
  '@koji_contact_sync_account',
  '@koji_sushi_wait_offset',
  '@koji_kitchen_wait_offset',
];

const HOLIDAY_SENT_PREFIX = '@koji_holiday_sent_';
const TOKEN_TIMEOUT_MS = 15000;
const ANDROID_ACTIVITY_SETTLE_DELAY_MS = 300;

let isConfigured = false;
let isAutoBackupRunning = false;
let isInteractiveSignInRunning = false;
let inFlightTokenPromise: Promise<string> | null = null;

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function ensureGoogleSigninConfigured(): void {
  if (isConfigured) return;
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    scopes: REQUIRED_GOOGLE_SCOPES,
    offlineAccess: false,
  });
  isConfigured = true;
}

// Configure eagerly at module initialization
try {
  ensureGoogleSigninConfigured();
} catch {
  // Will retry lazily if native module initializes asynchronously
}

/**
 * Local Metadata Helpers
 */
export async function getGoogleBackupAccount(): Promise<GoogleBackupAccount | null> {
  try {
    const json = await AsyncStorage.getItem(GOOGLE_BACKUP_ACCOUNT_KEY);
    if (!json) return null;
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed.email === 'string' && parsed.email.trim()) {
      return {
        email: parsed.email.trim(),
        name: typeof parsed.name === 'string' ? parsed.name : undefined,
        photo: typeof parsed.photo === 'string' ? parsed.photo : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export const getConnectedGoogleAccount = getGoogleBackupAccount;

export async function getLastCloudBackupAt(): Promise<string | null> {
  try {
    const val = await AsyncStorage.getItem(LAST_CLOUD_BACKUP_AT_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export async function getAutoBackupEnabled(): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(AUTO_BACKUP_ENABLED_KEY);
    return val === null ? true : val !== 'false';
  } catch {
    return true;
  }
}

export async function setAutoBackupEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(AUTO_BACKUP_ENABLED_KEY, enabled ? 'true' : 'false');
}

export async function getRestorePromptDismissed(): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(RESTORE_PROMPT_DISMISSED_KEY);
    return val === 'true';
  } catch {
    return false;
  }
}

export async function setRestorePromptDismissed(dismissed: boolean): Promise<void> {
  await AsyncStorage.setItem(RESTORE_PROMPT_DISMISSED_KEY, dismissed ? 'true' : 'false');
}

export function formatBackupTimestamp(isoTimestamp: string | null): string {
  if (!isoTimestamp) return 'Never backed up';
  try {
    const date = new Date(isoTimestamp);
    if (isNaN(date.getTime())) return 'Never backed up';

    const now = new Date();
    const isSameDay = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);

    let hours = date.getHours();
    const minutes = date.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    const minStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
    const timeStr = `${hours < 10 ? `0${hours}` : hours}:${minStr} ${ampm}`;

    if (isSameDay(date, now)) {
      return `Today, ${timeStr}`;
    }
    if (isSameDay(date, yesterday)) {
      return `Yesterday, ${timeStr}`;
    }

    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const dd = String(date.getDate()).padStart(2, '0');
    return `${dd} ${months[date.getMonth()]} ${date.getFullYear()}, ${timeStr}`;
  } catch {
    return 'Never backed up';
  }
}

function mapGoogleSignInError(err: unknown): Error {
  if (isErrorWithCode(err)) {
    switch (err.code) {
      case statusCodes.SIGN_IN_CANCELLED:
        return new Error('Google Sign-In was cancelled.');
      case statusCodes.IN_PROGRESS:
        return new Error('Google Sign-In is already in progress.');
      case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
        return new Error('Google Play Services is unavailable or outdated on this device.');
      default:
        return new Error(err.message || `Google Sign-In failed (${err.code}).`);
    }
  }
  if (err instanceof Error) return err;
  return new Error('Google Sign-In failed. Please try again.');
}

/**
 * 1. Triggers Google Sign-In, ensures `drive.appdata` permission is granted,
 * saves `@koji_google_backup_account`, and returns the user profile.
 */
export async function signInWithGoogleForBackup(): Promise<GoogleBackupAccount> {
  ensureGoogleSigninConfigured();
  isInteractiveSignInRunning = true;

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();

    if ((response as any)?.type === 'cancelled') {
      throw new Error('Google sign-in was cancelled.');
    }

    let user = (response as any)?.data?.user ?? (response as any)?.user;
    if (!user?.email) {
      throw new Error('Could not read Google account details.');
    }

    const grantedScopes: unknown =
      (response as any)?.data?.scopes ?? (response as any)?.scopes;
    const missingScopes = REQUIRED_GOOGLE_SCOPES.filter(
      (scope) => !Array.isArray(grantedScopes) || !grantedScopes.includes(scope)
    );

    if (missingScopes.length > 0) {
      const scopeRes = await GoogleSignin.addScopes({
        scopes: missingScopes,
      });
      if ((scopeRes as any)?.type === 'cancelled') {
        throw new Error(
          'Google Drive App-Data and Contacts permissions are required for Kōji backup & sync.'
        );
      }
      const updatedUser =
        (scopeRes as any)?.data?.user ?? (scopeRes as any)?.user;
      if (updatedUser?.email) {
        user = updatedUser;
      }
    }

    if (!user?.email) {
      throw new Error('Could not read Google account details.');
    }

    const account: GoogleBackupAccount = {
      email: user.email,
      name: user.name || undefined,
      photo: user.photo || undefined,
    };

    await AsyncStorage.setItem(GOOGLE_BACKUP_ACCOUNT_KEY, JSON.stringify(account));
    return account;
  } catch (err) {
    throw mapGoogleSignInError(err);
  } finally {
    isInteractiveSignInRunning = false;
  }
}

/**
 * 2. Signs out from `GoogleSignin` and clears `@koji_google_backup_account`.
 */
export async function signOutGoogleBackup(): Promise<void> {
  ensureGoogleSigninConfigured();
  try {
    await GoogleSignin.signOut();
  } catch {
    // Ignore native sign-out failure if session was already cleared
  }
  await AsyncStorage.removeItem(GOOGLE_BACKUP_ACCOUNT_KEY);
}

/**
 * 3. Reads all Kōji `AsyncStorage` keys (including all `@koji_holiday_sent_*` keys)
 * and packages them into a structured `KojiCloudBackupPayload`.
 */
export async function exportFullBackupSnapshot(): Promise<KojiCloudBackupPayload> {
  const allStorageKeys = await AsyncStorage.getAllKeys();
  const holidayKeys = allStorageKeys.filter((key) =>
    key.startsWith(HOLIDAY_SENT_PREFIX)
  );
  const keysToRead = Array.from(new Set([...FIXED_BACKUP_KEYS, ...holidayKeys]));
  const pairs = await AsyncStorage.multiGet(keysToRead);

  const data: Record<string, string> = {};
  for (const [key, value] of pairs) {
    if (typeof value === 'string') {
      data[key] = value;
    }
  }

  let orderCount = 0;
  let menuCount = 0;
  try {
    if (data.koji_orders_cache) {
      const parsedOrders = JSON.parse(data.koji_orders_cache);
      if (Array.isArray(parsedOrders)) orderCount = parsedOrders.length;
    }
  } catch {
    orderCount = 0;
  }

  try {
    if (data.koji_menu_cache) {
      const parsedMenu = JSON.parse(data.koji_menu_cache);
      if (Array.isArray(parsedMenu)) menuCount = parsedMenu.length;
    }
  } catch {
    menuCount = 0;
  }

  const osName =
    Platform.OS === 'android'
      ? 'Android POS'
      : Platform.OS === 'ios'
      ? 'iOS POS'
      : 'POS Device';
  const deviceLabel = Platform.Version ? `${osName} (${Platform.Version})` : osName;

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    deviceLabel,
    stats: {
      orderCount,
      menuCount,
    },
    data,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMsg: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMsg)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== null) {
      clearTimeout(timer);
    }
  });
}

/**
 * Single-flight mutex around `GoogleSignin.getTokens()` with a 15s timeout
 * so concurrent callers never collide with `"previous promise did not settle and was overwritten"`.
 */
export async function getValidAccessToken(forceRefresh = false): Promise<string> {
  ensureGoogleSigninConfigured();

  if (inFlightTokenPromise) {
    return inFlightTokenPromise;
  }

  inFlightTokenPromise = (async () => {
    let currentUser = GoogleSignin.getCurrentUser();
    if (!currentUser) {
      try {
        const silentRes = await withTimeout(
          GoogleSignin.signInSilently(),
          TOKEN_TIMEOUT_MS,
          'Google session check timed out. Please try again.'
        );
        if ((silentRes as any)?.type === 'success') {
          currentUser = (silentRes as any).data ?? (silentRes as any).user ?? null;
        }
      } catch {
        // Proceed to getTokens check if native Play Services session exists
      }
    }

    const tokens = await withTimeout(
      GoogleSignin.getTokens(),
      TOKEN_TIMEOUT_MS,
      'Timed out waiting for Google Drive access token. Please try again.'
    );

    if (!tokens?.accessToken) {
      throw new Error('Could not obtain Google Drive access token.');
    }

    if (forceRefresh) {
      await GoogleSignin.clearCachedAccessToken(tokens.accessToken);
      const refreshed = await withTimeout(
        GoogleSignin.getTokens(),
        TOKEN_TIMEOUT_MS,
        'Timed out refreshing Google Drive access token. Please try again.'
      );
      if (!refreshed?.accessToken) {
        throw new Error('Could not refresh Google Drive access token.');
      }
      return refreshed.accessToken;
    }

    return tokens.accessToken;
  })();

  try {
    return await inFlightTokenPromise;
  } finally {
    inFlightTokenPromise = null;
  }
}

/**
 * Ensures a signed-in Google user exists for interactive Drive operations,
 * calling `signInWithGoogleForBackup()` and waiting 300ms for Android Activity focus if needed.
 */
async function ensureInteractiveDriveSession(): Promise<string> {
  ensureGoogleSigninConfigured();
  if (!GoogleSignin.getCurrentUser()) {
    await signInWithGoogleForBackup();
    await delay(ANDROID_ACTIVITY_SETTLE_DELAY_MS);
  }
  return getValidAccessToken();
}

/**
 * Executes an authenticated Drive fetch, clearing cached token and retrying once on HTTP 401.
 */
async function fetchDriveWithAuth(
  url: string,
  options: RequestInit = {},
  initialToken?: string
): Promise<Response> {
  let token = initialToken || (await getValidAccessToken());
  const buildHeaders = (accessToken: string) => ({
    ...(options.headers || {}),
    Authorization: `Bearer ${accessToken}`,
  });

  let response = await fetch(url, {
    ...options,
    headers: buildHeaders(token),
  });

  if (response.status === 401) {
    try {
      token = await getValidAccessToken(true);
      response = await fetch(url, {
        ...options,
        headers: buildHeaders(token),
      });
    } catch {
      // Return original 401 response if refresh fails
    }
  }

  return response;
}

interface DriveFileEntry {
  id: string;
  name?: string;
  modifiedTime?: string;
}

async function findBackupFileInAppData(
  accessToken?: string
): Promise<DriveFileEntry | null> {
  const query = encodeURIComponent(`name='${BACKUP_FILENAME}' and trashed=false`);
  const fields = encodeURIComponent('files(id,name,modifiedTime)');
  const url = `${DRIVE_FILES_URL}?spaces=appDataFolder&q=${query}&fields=${fields}&pageSize=1`;

  const res = await fetchDriveWithAuth(url, { method: 'GET' }, accessToken);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Failed to query Google Drive backups (${res.status})${errText ? `: ${errText}` : ''}`
    );
  }

  const json = await res.json();
  if (Array.isArray(json?.files) && json.files.length > 0 && json.files[0]?.id) {
    return json.files[0] as DriveFileEntry;
  }
  return null;
}

function buildMultipartBody(
  boundary: string,
  metadata: Record<string, unknown>,
  contentJson: string
): string {
  return (
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${contentJson}\r\n` +
    `--${boundary}--`
  );
}

async function downloadBackupPayload(
  fileId: string,
  accessToken?: string
): Promise<KojiCloudBackupPayload> {
  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`;
  const res = await fetchDriveWithAuth(url, { method: 'GET' }, accessToken);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Failed to download backup from Google Drive (${res.status})${errText ? `: ${errText}` : ''}`
    );
  }

  const parsed = await res.json();
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.data !== 'object' ||
    parsed.data === null ||
    Array.isArray(parsed.data)
  ) {
    throw new Error('Backup file in Google Drive is invalid or corrupted.');
  }

  return parsed as KojiCloudBackupPayload;
}

function extractOrdersFromPayload(payload: KojiCloudBackupPayload): Order[] {
  const legacyOrDirectOrders = (payload as unknown as { orders?: unknown }).orders;
  if (Array.isArray(legacyOrDirectOrders)) {
    return legacyOrDirectOrders as Order[];
  }
  return parseOrdersJson(payload.data?.[ORDERS_CACHE_KEY]);
}

function mergeStringArrayJson(
  localRaw?: string | null,
  cloudRaw?: string | null
): string | null {
  const merged = new Set<string>();
  for (const raw of [localRaw, cloudRaw]) {
    if (!raw || typeof raw !== 'string') continue;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (typeof entry === 'string') {
            merged.add(entry);
          }
        }
      }
    } catch {
      // Ignore malformed array
    }
  }
  if (merged.size === 0) return null;
  return JSON.stringify(Array.from(merged));
}

function extractStatsFromPayload(payload: KojiCloudBackupPayload): {
  orderCount: number;
  menuCount: number;
} {
  if (
    payload.stats &&
    typeof payload.stats.orderCount === 'number' &&
    typeof payload.stats.menuCount === 'number'
  ) {
    return {
      orderCount: payload.stats.orderCount,
      menuCount: payload.stats.menuCount,
    };
  }

  let orderCount = 0;
  let menuCount = 0;
  try {
    const orders = extractOrdersFromPayload(payload);
    orderCount = orders.length;
  } catch {}
  try {
    if (typeof payload.data[MENU_CACHE_KEY] === 'string') {
      const menu = JSON.parse(payload.data[MENU_CACHE_KEY]);
      if (Array.isArray(menu)) menuCount = menu.length;
    }
  } catch {}

  return { orderCount, menuCount };
}

/**
 * 4. Uploads or updates `koji_pos_backup_v1.json` in Google Drive `appDataFolder`.
 * Merges orders with any existing cloud backup before uploading so order history across devices is never lost.
 * When `silent === true`, catches network/auth errors gracefully without throwing.
 */
export async function backupToGoogleDrive(
  silent = false
): Promise<KojiCloudBackupPayload | null> {
  try {
    const accessToken = silent
      ? await getValidAccessToken()
      : await ensureInteractiveDriveSession();

    const snapshot = await exportFullBackupSnapshot();
    const existingFile = await findBackupFileInAppData(accessToken);

    if (existingFile) {
      try {
        const cloudPayload = await downloadBackupPayload(existingFile.id, accessToken);
        const localOrders = extractOrdersFromPayload(snapshot);
        const cloudOrders = extractOrdersFromPayload(cloudPayload);
        const mergedOrders = mergeOrderArrays(localOrders, cloudOrders);

        snapshot.data[ORDERS_CACHE_KEY] = JSON.stringify(mergedOrders);
        snapshot.stats.orderCount = mergedOrders.length;

        // If the cloud snapshot somehow has a strictly newer exportedAt timestamp,
        // prefer cloud menu & settings; otherwise preserve this device's newer menu & settings.
        const cloudExportedMs = toEpochMs(cloudPayload.exportedAt);
        const localExportedMs = toEpochMs(snapshot.exportedAt);
        const allowedNonOrderSet = new Set(
          FIXED_BACKUP_KEYS.filter((k) => k !== ORDERS_CACHE_KEY)
        );

        if (cloudExportedMs > localExportedMs && cloudPayload.data) {
          for (const [key, value] of Object.entries(cloudPayload.data)) {
            if (typeof value === 'string' && allowedNonOrderSet.has(key)) {
              snapshot.data[key] = value;
            }
          }
          try {
            if (typeof snapshot.data[MENU_CACHE_KEY] === 'string') {
              const menu = JSON.parse(snapshot.data[MENU_CACHE_KEY]);
              if (Array.isArray(menu)) snapshot.stats.menuCount = menu.length;
            }
          } catch {}
        }

        // Union-merge holiday broadcast logs from both cloud and local
        const holidayKeys = new Set([
          ...Object.keys(snapshot.data).filter((k) => k.startsWith(HOLIDAY_SENT_PREFIX)),
          ...Object.keys(cloudPayload.data || {}).filter((k) =>
            k.startsWith(HOLIDAY_SENT_PREFIX)
          ),
        ]);
        for (const holidayKey of holidayKeys) {
          const mergedHolidayJson = mergeStringArrayJson(
            snapshot.data[holidayKey],
            cloudPayload.data?.[holidayKey]
          );
          if (mergedHolidayJson) {
            snapshot.data[holidayKey] = mergedHolidayJson;
          }
        }
      } catch {
        // If cloud snapshot is unreadable/corrupted, safely fall back to local snapshot
      }
    }

    const boundary = `koji_backup_${Date.now()}`;
    const serializedSnapshot = JSON.stringify(snapshot);

    const metadata = existingFile
      ? {
          name: BACKUP_FILENAME,
          mimeType: 'application/json',
        }
      : {
          name: BACKUP_FILENAME,
          mimeType: 'application/json',
          parents: ['appDataFolder'],
        };

    const body = buildMultipartBody(boundary, metadata, serializedSnapshot);
    const targetUrl = existingFile
      ? `${DRIVE_UPLOAD_URL}/${encodeURIComponent(existingFile.id)}?uploadType=multipart`
      : `${DRIVE_UPLOAD_URL}?uploadType=multipart`;

    const res = await fetchDriveWithAuth(
      targetUrl,
      {
        method: existingFile ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
      accessToken
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Google Drive upload failed (${res.status})${errText ? `: ${errText}` : ''}`
      );
    }

    await AsyncStorage.setItem(LAST_CLOUD_BACKUP_AT_KEY, snapshot.exportedAt);
    return snapshot;
  } catch (err) {
    if (silent) {
      return null;
    }
    if (err instanceof Error) {
      throw err;
    }
    throw new Error('Could not complete Google Drive backup.');
  }
}

export const uploadBackupSnapshot = backupToGoogleDrive;

/**
 * 5. Queries `appDataFolder` for `koji_pos_backup_v1.json` and returns snapshot preview metadata.
 */
export async function checkGoogleDriveBackupMetadata(): Promise<GoogleDriveBackupMetadata | null> {
  const accessToken = await ensureInteractiveDriveSession();
  const file = await findBackupFileInAppData(accessToken);
  if (!file) {
    return null;
  }

  const payload = await downloadBackupPayload(file.id, accessToken);
  const stats = extractStatsFromPayload(payload);

  return {
    fileId: file.id,
    exportedAt: payload.exportedAt || file.modifiedTime || new Date().toISOString(),
    deviceLabel: payload.deviceLabel,
    stats,
  };
}

/**
 * 6. Downloads `koji_pos_backup_v1.json` from `appDataFolder`, validates structure,
 * safely merges orders by ID with existing local orders, restores all stored keys
 * to AsyncStorage via `multiSet`, and marks restore prompt dismissed.
 */
export async function restoreFromGoogleDrive(): Promise<RestoreBackupResult> {
  const accessToken = await ensureInteractiveDriveSession();
  const file = await findBackupFileInAppData(accessToken);
  if (!file) {
    throw new Error('No Kōji POS backup was found in this Google Drive account.');
  }

  const payload = await downloadBackupPayload(file.id, accessToken);
  if (typeof payload.version !== 'number' || !payload.data || typeof payload.data !== 'object') {
    throw new Error('Backup format is invalid and cannot be restored.');
  }

  const localOrdersRaw = await AsyncStorage.getItem(ORDERS_CACHE_KEY);
  const localOrders = parseOrdersJson(localOrdersRaw);
  const cloudOrders = extractOrdersFromPayload(payload);
  const mergedOrders = mergeOrderArrays(localOrders, cloudOrders);

  const localOrderIds = new Set(localOrders.map((o) => o.id));
  const cloudAddedIds = new Set<string>();
  for (const order of cloudOrders) {
    if (order && typeof order.id === 'string' && order.id && !localOrderIds.has(order.id)) {
      cloudAddedIds.add(order.id);
    }
  }
  const addedCount = cloudAddedIds.size;

  const allowedFixedSet = new Set(
    FIXED_BACKUP_KEYS.filter((key) => key !== ORDERS_CACHE_KEY)
  );
  const entries: [string, string][] = [
    [ORDERS_CACHE_KEY, JSON.stringify(mergedOrders)],
  ];

  const allLocalKeys = await AsyncStorage.getAllKeys();
  const localHolidayKeys = allLocalKeys.filter((k) => k.startsWith(HOLIDAY_SENT_PREFIX));
  const localHolidayPairs =
    localHolidayKeys.length > 0 ? await AsyncStorage.multiGet(localHolidayKeys) : [];
  const localHolidayMap = new Map<string, string>(
    localHolidayPairs
      .filter((pair): pair is [string, string] => typeof pair[1] === 'string')
      .map(([k, v]) => [k, v])
  );

  for (const [key, value] of Object.entries(payload.data)) {
    if (typeof key !== 'string' || typeof value !== 'string') {
      continue;
    }
    if (allowedFixedSet.has(key)) {
      entries.push([key, value]);
    } else if (key.startsWith(HOLIDAY_SENT_PREFIX)) {
      const mergedHoliday = mergeStringArrayJson(localHolidayMap.get(key), value);
      entries.push([key, mergedHoliday ?? value]);
    }
  }

  if (entries.length > 0) {
    await AsyncStorage.multiSet(entries);
  }

  // Re-run one-time menu order normalization on next getMenuItems() in case backup pre-dated it
  await AsyncStorage.removeItem('@koji_menu_order_normalized_v1');

  await setRestorePromptDismissed(true);
  if (payload.exportedAt) {
    await AsyncStorage.setItem(LAST_CLOUD_BACKUP_AT_KEY, payload.exportedAt);
  }

  const stats = extractStatsFromPayload(payload);
  return {
    orderCount: mergedOrders.length,
    addedCount,
    menuCount: stats.menuCount,
    exportedAt: payload.exportedAt || file.modifiedTime || new Date().toISOString(),
  };
}

/**
 * 7. Silently runs background backup if account is connected, auto-backup is enabled,
 * and > 12 hours have elapsed since the last cloud backup (or never backed up).
 */
export async function triggerAutoBackupIfDue(): Promise<void> {
  if (isAutoBackupRunning || isInteractiveSignInRunning) return;
  isAutoBackupRunning = true;

  try {
    const [account, autoEnabled, lastBackupAt] = await Promise.all([
      getGoogleBackupAccount(),
      getAutoBackupEnabled(),
      getLastCloudBackupAt(),
    ]);

    if (!account || !autoEnabled) {
      return;
    }

    let isDue = false;
    if (!lastBackupAt) {
      isDue = true;
    } else {
      const lastTime = new Date(lastBackupAt).getTime();
      if (isNaN(lastTime) || Date.now() - lastTime > AUTO_BACKUP_INTERVAL_MS) {
        isDue = true;
      }
    }

    if (isDue) {
      await backupToGoogleDrive(true);
    }
  } catch {
    // Background auto-backup must fail silently
  } finally {
    isAutoBackupRunning = false;
  }
}

export interface GoogleContactsSyncResult {
  addedCount: number;
  skippedCount: number;
}

function normalizePhoneForComparison(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

async function ensureInteractiveGoogleContactsAccess(): Promise<string> {
  ensureGoogleSigninConfigured();

  if (!GoogleSignin.getCurrentUser()) {
    await signInWithGoogleForBackup();
    await delay(ANDROID_ACTIVITY_SETTLE_DELAY_MS);
    return getValidAccessToken();
  }

  const currentUser = GoogleSignin.getCurrentUser();
  const grantedScopes: unknown = (currentUser as any)?.scopes;
  const hasContactsScope =
    Array.isArray(grantedScopes) && grantedScopes.includes(CONTACTS_SCOPE);

  if (!hasContactsScope) {
    isInteractiveSignInRunning = true;
    try {
      const scopeRes = await GoogleSignin.addScopes({
        scopes: [CONTACTS_SCOPE],
      });
      if ((scopeRes as any)?.type === 'cancelled') {
        throw new Error(
          'Google Contacts permission is required to sync customer contacts.'
        );
      }
      await delay(ANDROID_ACTIVITY_SETTLE_DELAY_MS);
      return await getValidAccessToken(true);
    } finally {
      isInteractiveSignInRunning = false;
    }
  }

  return getValidAccessToken();
}

async function fetchPeopleWithAuth(
  url: string,
  options: RequestInit = {},
  initialToken?: string
): Promise<Response> {
  let token = initialToken || (await getValidAccessToken());
  const buildHeaders = (accessToken: string) => ({
    ...(options.headers || {}),
    Authorization: `Bearer ${accessToken}`,
  });

  let response = await fetch(url, {
    ...options,
    headers: buildHeaders(token),
  });

  if (response.status === 401) {
    try {
      token = await getValidAccessToken(true);
      response = await fetch(url, {
        ...options,
        headers: buildHeaders(token),
      });
    } catch {
      // Return original 401 response if refresh fails
    }
  } else if (response.status === 403) {
    // Prompt for contacts scope once if existing session lacked it
    isInteractiveSignInRunning = true;
    try {
      const scopeRes = await GoogleSignin.addScopes({
        scopes: [CONTACTS_SCOPE],
      });
      if (scopeRes && (scopeRes as any).type !== 'cancelled') {
        await delay(ANDROID_ACTIVITY_SETTLE_DELAY_MS);
        token = await getValidAccessToken(true);
        response = await fetch(url, {
          ...options,
          headers: buildHeaders(token),
        });
      }
    } catch {
      // Return original 403 response if scope request fails
    } finally {
      isInteractiveSignInRunning = false;
    }
  }

  return response;
}

/**
 * 8. Direct Google People API Contact Sync:
 * Fetches existing contacts from the connected Gmail's Google Contacts, skips duplicates,
 * and creates missing customer contacts directly via `people:createContact`.
 */
export async function syncCustomersToGoogleContacts(
  customers: { name: string; phone: string }[]
): Promise<GoogleContactsSyncResult> {
  if (!customers || customers.length === 0) {
    return { addedCount: 0, skippedCount: 0 };
  }

  let accessToken = await ensureInteractiveGoogleContactsAccess();

  // 1. Fetch existing phone numbers from Google Contacts (handles pagination)
  const existingPhonesSet = new Set<string>();
  let nextPageToken: string | undefined;

  do {
    const pageQuery = nextPageToken
      ? `&pageToken=${encodeURIComponent(nextPageToken)}`
      : '';
    const listUrl = `${PEOPLE_CONNECTIONS_URL}?personFields=names,phoneNumbers&pageSize=1000${pageQuery}`;
    const listRes = await fetchPeopleWithAuth(listUrl, { method: 'GET' }, accessToken);

    if (!listRes.ok) {
      let apiMsg = '';
      try {
        const errJson = await listRes.json();
        apiMsg = errJson?.error?.message || '';
      } catch {
        apiMsg = await listRes.text().catch(() => '');
      }
      throw new Error(
        `Could not read Google Contacts (${listRes.status})${apiMsg ? `: ${apiMsg}` : ''}`
      );
    }

    const listData = await listRes.json();
    const connections = Array.isArray(listData?.connections)
      ? listData.connections
      : [];

    for (const person of connections) {
      if (Array.isArray(person?.phoneNumbers)) {
        for (const p of person.phoneNumbers) {
          const norm = normalizePhoneForComparison(p?.value || '');
          if (norm) {
            existingPhonesSet.add(norm);
          }
        }
      }
    }

    nextPageToken =
      typeof listData?.nextPageToken === 'string' && listData.nextPageToken
        ? listData.nextPageToken
        : undefined;
  } while (nextPageToken);

  // Refresh token reference if 403/401 retry occurred inside fetchPeopleWithAuth
  accessToken = await getValidAccessToken();

  // 2. Create missing customer contacts via People API
  let addedCount = 0;
  let skippedCount = 0;

  for (const customer of customers) {
    const normPhone = normalizePhoneForComparison(customer.phone);
    if (!normPhone) continue;

    if (existingPhonesSet.has(normPhone)) {
      skippedCount++;
      continue;
    }

    const createRes = await fetchPeopleWithAuth(
      PEOPLE_CREATE_CONTACT_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          names: [{ givenName: customer.name }],
          phoneNumbers: [{ value: customer.phone, type: 'mobile' }],
        }),
      },
      accessToken
    );

    if (!createRes.ok) {
      let apiMsg = '';
      try {
        const errJson = await createRes.json();
        apiMsg = errJson?.error?.message || '';
      } catch {
        apiMsg = await createRes.text().catch(() => '');
      }
      throw new Error(
        `Failed creating Google contact for ${customer.name} (${createRes.status})${apiMsg ? `: ${apiMsg}` : ''}`
      );
    }

    existingPhonesSet.add(normPhone);
    addedCount++;
  }

  return {
    addedCount,
    skippedCount,
  };
}
