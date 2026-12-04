import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  GoogleSignin,
  isCancelledResponse,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import {
  GoogleBackupAccount,
  GoogleDriveBackupMetadata,
  KojiCloudBackupPayload,
  RestoreBackupResult,
} from '../types';

export const GOOGLE_BACKUP_ACCOUNT_KEY = '@koji_google_backup_account';
export const LAST_CLOUD_BACKUP_AT_KEY = '@koji_last_cloud_backup_at';
export const AUTO_BACKUP_ENABLED_KEY = '@koji_auto_backup_enabled';
export const RESTORE_PROMPT_DISMISSED_KEY = '@koji_restore_prompt_dismissed';

const GOOGLE_WEB_CLIENT_ID =
  '927187244329-foo4oorreb665ejbmk9tl15l69o0e818.apps.googleusercontent.com';
const DRIVE_APP_DATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const BACKUP_FILENAME = 'koji_pos_backup_v1.json';
const AUTO_BACKUP_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12 hours

const FIXED_BACKUP_KEYS = [
  'koji_orders_cache',
  'koji_menu_cache',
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

let isConfigured = false;
let isAutoBackupRunning = false;

function ensureGoogleSigninConfigured(): void {
  if (isConfigured) return;
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    scopes: [DRIVE_APP_DATA_SCOPE],
    offlineAccess: false,
  });
  isConfigured = true;
}

// Configure eagerly at module load when running in a native runtime
try {
  ensureGoogleSigninConfigured();
} catch {
  // Will configure lazily on explicit invocation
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

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();

    if (!isSuccessResponse(response)) {
      throw new Error('Google Sign-In was cancelled.');
    }

    let userData = response.data;
    const hasScope = Array.isArray(userData.scopes)
      ? userData.scopes.includes(DRIVE_APP_DATA_SCOPE)
      : false;

    if (!hasScope) {
      const scopeRes = await GoogleSignin.addScopes({
        scopes: [DRIVE_APP_DATA_SCOPE],
      });
      if (scopeRes && isCancelledResponse(scopeRes)) {
        throw new Error(
          'Google Drive App-Data permission is required to store Kōji backups.'
        );
      }
      if (scopeRes && isSuccessResponse(scopeRes)) {
        userData = scopeRes.data;
      }
    }

    const account: GoogleBackupAccount = {
      email: userData.user.email,
      name: userData.user.name || undefined,
      photo: userData.user.photo || undefined,
    };

    await AsyncStorage.setItem(GOOGLE_BACKUP_ACCOUNT_KEY, JSON.stringify(account));
    return account;
  } catch (err) {
    throw mapGoogleSignInError(err);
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

/**
 * Obtains a valid OAuth2 access token from GoogleSignin, refreshing silently if needed.
 */
async function getDriveAccessToken(): Promise<string> {
  ensureGoogleSigninConfigured();

  let currentUser = GoogleSignin.getCurrentUser();
  if (!currentUser) {
    const silentRes = await GoogleSignin.signInSilently();
    if (silentRes.type === 'success') {
      currentUser = silentRes.data;
    }
  }

  if (!currentUser) {
    throw new Error('Google account session expired. Please reconnect your Google account.');
  }

  const tokens = await GoogleSignin.getTokens();
  if (!tokens?.accessToken) {
    throw new Error('Could not obtain Google Drive access token.');
  }
  return tokens.accessToken;
}

/**
 * Executes an authenticated Drive fetch, clearing cached token and retrying once on HTTP 401.
 */
async function fetchDriveWithAuth(
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  let token = await getDriveAccessToken();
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
      await GoogleSignin.clearCachedAccessToken(token);
      const refreshed = await GoogleSignin.getTokens();
      if (refreshed?.accessToken) {
        token = refreshed.accessToken;
        response = await fetch(url, {
          ...options,
          headers: buildHeaders(token),
        });
      }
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

async function findBackupFileInAppData(): Promise<DriveFileEntry | null> {
  const query = encodeURIComponent(`name='${BACKUP_FILENAME}' and trashed=false`);
  const fields = encodeURIComponent('files(id,name,modifiedTime)');
  const url = `${DRIVE_FILES_URL}?spaces=appDataFolder&q=${query}&fields=${fields}&pageSize=1`;

  const res = await fetchDriveWithAuth(url, { method: 'GET' });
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

async function downloadBackupPayload(fileId: string): Promise<KojiCloudBackupPayload> {
  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`;
  const res = await fetchDriveWithAuth(url, { method: 'GET' });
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
    if (typeof payload.data.koji_orders_cache === 'string') {
      const orders = JSON.parse(payload.data.koji_orders_cache);
      if (Array.isArray(orders)) orderCount = orders.length;
    }
  } catch {}
  try {
    if (typeof payload.data.koji_menu_cache === 'string') {
      const menu = JSON.parse(payload.data.koji_menu_cache);
      if (Array.isArray(menu)) menuCount = menu.length;
    }
  } catch {}

  return { orderCount, menuCount };
}

/**
 * 4. Uploads or updates `koji_pos_backup_v1.json` in Google Drive `appDataFolder`.
 * When `silent === true`, catches network/auth errors gracefully without throwing.
 */
export async function backupToGoogleDrive(
  silent = false
): Promise<KojiCloudBackupPayload | null> {
  try {
    const snapshot = await exportFullBackupSnapshot();
    const existingFile = await findBackupFileInAppData();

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

    const res = await fetchDriveWithAuth(targetUrl, {
      method: existingFile ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });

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

/**
 * 5. Queries `appDataFolder` for `koji_pos_backup_v1.json` and returns snapshot preview metadata.
 */
export async function checkGoogleDriveBackupMetadata(): Promise<GoogleDriveBackupMetadata | null> {
  const file = await findBackupFileInAppData();
  if (!file) {
    return null;
  }

  const payload = await downloadBackupPayload(file.id);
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
 * restores all stored keys to AsyncStorage via `multiSet`, and marks restore prompt dismissed.
 */
export async function restoreFromGoogleDrive(): Promise<RestoreBackupResult> {
  const file = await findBackupFileInAppData();
  if (!file) {
    throw new Error('No Kōji POS backup was found in this Google Drive account.');
  }

  const payload = await downloadBackupPayload(file.id);
  if (typeof payload.version !== 'number' || !payload.data || typeof payload.data !== 'object') {
    throw new Error('Backup format is invalid and cannot be restored.');
  }

  const allowedFixedSet = new Set(FIXED_BACKUP_KEYS);
  const entries: [string, string][] = [];

  for (const [key, value] of Object.entries(payload.data)) {
    if (
      typeof key === 'string' &&
      typeof value === 'string' &&
      (allowedFixedSet.has(key) || key.startsWith(HOLIDAY_SENT_PREFIX))
    ) {
      entries.push([key, value]);
    }
  }

  if (entries.length > 0) {
    await AsyncStorage.multiSet(entries);
  }

  await setRestorePromptDismissed(true);
  if (payload.exportedAt) {
    await AsyncStorage.setItem(LAST_CLOUD_BACKUP_AT_KEY, payload.exportedAt);
  }

  const stats = extractStatsFromPayload(payload);
  return {
    orderCount: stats.orderCount,
    menuCount: stats.menuCount,
    exportedAt: payload.exportedAt || file.modifiedTime || new Date().toISOString(),
  };
}

/**
 * 7. Silently runs background backup if account is connected, auto-backup is enabled,
 * and > 12 hours have elapsed since the last cloud backup (or never backed up).
 */
export async function triggerAutoBackupIfDue(): Promise<void> {
  if (isAutoBackupRunning) return;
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
