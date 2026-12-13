import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  AppState,
  Modal,
  ActivityIndicator,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  UtensilsCrossed,
  ClipboardList,
  Settings,
  Cloud,
  CloudDownload,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { requireOptionalNativeModule } from 'expo';
import { TakeOrderScreen } from './src/screens/TakeOrderScreen';
import { OrderListScreen } from './src/screens/OrderListScreen';
import { AdminScreen } from './src/screens/AdminScreen';
import { CartProvider } from './src/context/CartContext';
import { useResponsiveLayout } from './src/hooks/useResponsiveLayout';
import { GoogleBackupAccount, GoogleDriveBackupMetadata } from './src/types';
import {
  getDailyMetrics,
  checkAndHandleDailyRollover,
  getMenuItems,
  getOrders,
  resetStaleSoldOutItems,
  runLegacyOrderPaymentBackfill,
} from './src/services/storage';
import {
  getRestorePromptDismissed,
  setRestorePromptDismissed,
  signInWithGoogleForBackup,
  signOutGoogleBackup,
  checkGoogleDriveBackupMetadata,
  restoreFromGoogleDrive,
  triggerAutoBackupIfDue,
  formatBackupTimestamp,
} from './src/services/googleDriveBackupService';
import {
  startSupabaseRealtimeSync,
  subscribeToOrdersSync,
  subscribeToMenuSync,
} from './src/services/supabaseSyncService';
import { COLORS, FONTS, SPACING } from './src/constants/theme';

type Tab = 'take_order' | 'orders_timeline' | 'admin';

export default function App() {
  const { isTablet } = useResponsiveLayout();
  const [activeTab, setActiveTab] = useState<Tab>('take_order');
  const [ordersRefreshTrigger, setOrdersRefreshTrigger] = useState<number>(0);
  const [menuRefreshTrigger, setMenuRefreshTrigger] = useState<number>(0);
  const [activeOrdersCount, setActiveOrdersCount] = useState<number>(0);

  // Fresh-Install / Device-Switch Auto-Restore Prompt State
  const [isAutoRestoreVisible, setIsAutoRestoreVisible] = useState<boolean>(false);
  const [isAutoRestoreBusy, setIsAutoRestoreBusy] = useState<boolean>(false);
  const [autoRestoreError, setAutoRestoreError] = useState<string | null>(null);
  const [restoreAccount, setRestoreAccount] = useState<GoogleBackupAccount | null>(null);
  const [foundBackupMeta, setFoundBackupMeta] = useState<GoogleDriveBackupMetadata | null>(null);

  // Disable stray floating developer gear button on Android dev builds
  useEffect(() => {
    try {
      const DevMenuPreferences = requireOptionalNativeModule('DevMenuPreferences');
      if (DevMenuPreferences?.setPreferencesAsync) {
        DevMenuPreferences.setPreferencesAsync({
          showFloatingActionButton: false,
        });
      }
    } catch {
      // DevMenuPreferences not available in production or bare Expo Go
    }
  }, []);

  // Sync active order count for the tab badge
  const updateMetricsCount = useCallback(async () => {
    try {
      const metrics = await getDailyMetrics();
      setActiveOrdersCount(metrics.activeOrders);
    } catch {
      // Ignore
    }
  }, []);

  // Start Supabase Realtime, backfill legacy orders, reset stale sold-out items, and trigger two-way sync on launch
  useEffect(() => {
    void runLegacyOrderPaymentBackfill().then((fixedCount) => {
      if (fixedCount > 0) {
        setOrdersRefreshTrigger((prev) => prev + 1);
        updateMetricsCount();
      }
    });

    void getMenuItems()
      .then(() => resetStaleSoldOutItems())
      .then((restoredCount) => {
        if (restoredCount > 0) {
          setMenuRefreshTrigger((prev) => prev + 1);
        }
      })
      .catch(() => {});

    const stopRealtime = startSupabaseRealtimeSync();
    const unsubOrders = subscribeToOrdersSync(() => {
      setOrdersRefreshTrigger((prev) => prev + 1);
      updateMetricsCount();
    });
    const unsubMenu = subscribeToMenuSync(() => {
      setMenuRefreshTrigger((prev) => prev + 1);
    });

    return () => {
      unsubOrders();
      unsubMenu();
      stopRealtime();
    };
  }, [updateMetricsCount]);

  // Check on cold launch whether local device is fresh (0 orders) & restore prompt is not dismissed
  useEffect(() => {
    let isMounted = true;
    Promise.all([getOrders(), getRestorePromptDismissed()])
      .then(([localOrders, dismissed]) => {
        if (isMounted && localOrders.length === 0 && !dismissed) {
          setIsAutoRestoreVisible(true);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, []);

  // Automatic Daily Token Reset (Midnight Rollover Safeguard) & Auto-Backup Triggers
  // Check on launch, AppState foreground transitions, and periodic interval
  useEffect(() => {
    const handleCheckRollover = async () => {
      try {
        const { isRollover } = await checkAndHandleDailyRollover();
        if (isRollover) {
          void resetStaleSoldOutItems();
          setOrdersRefreshTrigger((prev) => prev + 1);
          setMenuRefreshTrigger((prev) => prev + 1);
          updateMetricsCount();
          triggerAutoBackupIfDue();
        }
      } catch {
        // Fallback
      }
    };

    // 1. Initial launch check
    handleCheckRollover();

    // 2. Foreground transition check
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        handleCheckRollover();
        void resetStaleSoldOutItems()
          .then((restoredCount) => {
            if (restoredCount > 0) {
              setMenuRefreshTrigger((prev) => prev + 1);
            }
          })
          .catch(() => {});
        updateMetricsCount();
        triggerAutoBackupIfDue();
      }
    });

    // 3. Periodic safeguard check (every 30s) in case terminal remains awake continuously past midnight
    const interval = setInterval(handleCheckRollover, 30000);

    return () => {
      subscription.remove();
      clearInterval(interval);
    };
  }, [updateMetricsCount]);

  useEffect(() => {
    let isMounted = true;
    getDailyMetrics()
      .then((metrics) => {
        if (isMounted) {
          setActiveOrdersCount(metrics.activeOrders);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [ordersRefreshTrigger]);

  const handleTabSwitch = (tab: Tab) => {
    if (tab !== activeTab) {
      try {
        Haptics.selectionAsync();
      } catch {
        // Ignore
      }
      setActiveTab(tab);
      if (tab === 'orders_timeline') {
        setOrdersRefreshTrigger((prev) => prev + 1);
      }
      if (tab === 'take_order') {
        setMenuRefreshTrigger((prev) => prev + 1);
      }
    }
  };

  const handleOrderSaved = () => {
    setOrdersRefreshTrigger((prev) => prev + 1);
    updateMetricsCount();
  };

  const handleOrdersChanged = useCallback(() => {
    setOrdersRefreshTrigger((prev) => prev + 1);
    updateMetricsCount();
  }, [updateMetricsCount]);

  const handleMenuChanged = useCallback(() => {
    setMenuRefreshTrigger((prev) => prev + 1);
  }, []);

  // Fresh-Install Auto-Restore Modal Handlers
  const handleSignInAndCheckBackup = async (switchAccount = false) => {
    if (isAutoRestoreBusy) return;
    setAutoRestoreError(null);
    setIsAutoRestoreBusy(true);

    try {
      if (switchAccount) {
        await signOutGoogleBackup();
        setRestoreAccount(null);
        setFoundBackupMeta(null);
      }

      const account = await signInWithGoogleForBackup();
      setRestoreAccount(account);

      // Allow Android Activity focus to return after closing Google account picker
      await new Promise<void>((resolve) => setTimeout(resolve, 300));

      const metadata = await checkGoogleDriveBackupMetadata();
      if (!metadata) {
        setFoundBackupMeta(null);
        setAutoRestoreError(
          `No Kōji POS backup was found on ${account.email}. Try another Gmail account or start fresh on this device.`
        );
        return;
      }

      setFoundBackupMeta(metadata);
    } catch (err: any) {
      setAutoRestoreError(err?.message || 'Could not check Google Drive backup.');
    } finally {
      setIsAutoRestoreBusy(false);
    }
  };

  const handleConfirmAutoRestore = async () => {
    if (isAutoRestoreBusy) return;
    setAutoRestoreError(null);
    setIsAutoRestoreBusy(true);

    try {
      await restoreFromGoogleDrive();
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch {}
      setIsAutoRestoreVisible(false);
      setOrdersRefreshTrigger((prev) => prev + 1);
      setMenuRefreshTrigger((prev) => prev + 1);
      updateMetricsCount();
    } catch (err: any) {
      setAutoRestoreError(err?.message || 'Could not restore backup from Google Drive.');
    } finally {
      setIsAutoRestoreBusy(false);
    }
  };

  const handleStartFreshOnDevice = async () => {
    try {
      Haptics.selectionAsync();
    } catch {}
    await setRestorePromptDismissed(true);
    setIsAutoRestoreVisible(false);
  };

  return (
    <SafeAreaProvider>
      <CartProvider>
        <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
          <StatusBar style="dark" />

          {/* Screen View */}
          <View style={styles.screenContainer}>
            {activeTab === 'take_order' ? (
              <TakeOrderScreen
                onOrderSaved={handleOrderSaved}
                menuRefreshTrigger={menuRefreshTrigger}
                ordersRefreshTrigger={ordersRefreshTrigger}
                isActive={activeTab === 'take_order'}
              />
            ) : activeTab === 'orders_timeline' ? (
              <OrderListScreen
                refreshTrigger={ordersRefreshTrigger}
                onNavigateToPOS={() => handleTabSwitch('take_order')}
                onOrdersChanged={handleOrdersChanged}
              />
            ) : (
              <AdminScreen
                isActive={activeTab === 'admin'}
                onMenuChanged={handleMenuChanged}
                onOrdersRestored={handleOrdersChanged}
              />
            )}
          </View>

          {/* Sleek Bottom Navigation Dock (3 Tabs) */}
          <SafeAreaView edges={['bottom']} style={styles.bottomNavWrapper}>
            <View style={styles.tabBar}>
              {/* Tab 1: Take Order */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => handleTabSwitch('take_order')}
                style={[
                  styles.tabItem,
                  activeTab === 'take_order' && styles.tabItemActive,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Take Order Station"
              >
                <UtensilsCrossed
                  size={18}
                  color={
                    activeTab === 'take_order' ? COLORS.ivory : COLORS.textMuted
                  }
                  strokeWidth={2.4}
                />
                <Text
                  style={[
                    styles.tabText,
                    activeTab === 'take_order'
                      ? styles.tabTextActive
                      : styles.tabTextInactive,
                  ]}
                >
                  Take Order
                </Text>
              </TouchableOpacity>

              {/* Tab 2: Orders Timeline */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => handleTabSwitch('orders_timeline')}
                style={[
                  styles.tabItem,
                  activeTab === 'orders_timeline' && styles.tabItemActive,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Orders Timeline"
              >
                <View style={styles.iconWithBadge}>
                  <ClipboardList
                    size={18}
                    color={
                      activeTab === 'orders_timeline'
                        ? COLORS.ivory
                        : COLORS.textMuted
                    }
                    strokeWidth={2.4}
                  />
                  {activeOrdersCount > 0 && (
                    <View style={[styles.tabBadge, styles.tabBadgeOnActive]}>
                      <Text
                        style={[
                          styles.tabBadgeText,
                          styles.tabBadgeTextOnActive,
                        ]}
                      >
                        {activeOrdersCount > 99 ? '99+' : activeOrdersCount}
                      </Text>
                    </View>
                  )}
                </View>
                <Text
                  style={[
                    styles.tabText,
                    activeTab === 'orders_timeline'
                      ? styles.tabTextActive
                      : styles.tabTextInactive,
                  ]}
                >
                  Timeline
                </Text>
              </TouchableOpacity>

              {/* Tab 3: Admin */}
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => handleTabSwitch('admin')}
                style={[
                  styles.tabItem,
                  activeTab === 'admin' && styles.tabItemActive,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Admin & Menu Management"
              >
                <Settings
                  size={18}
                  color={
                    activeTab === 'admin' ? COLORS.ivory : COLORS.textMuted
                  }
                  strokeWidth={2.4}
                />
                <Text
                  style={[
                    styles.tabText,
                    activeTab === 'admin'
                      ? styles.tabTextActive
                      : styles.tabTextInactive,
                  ]}
                >
                  Admin
                </Text>
              </TouchableOpacity>
            </View>
          </SafeAreaView>

          {/* Fresh-Install / Device-Switch Auto-Restore Prompt */}
          <Modal
            visible={isAutoRestoreVisible}
            transparent
            animationType="fade"
            statusBarTranslucent
            onRequestClose={handleStartFreshOnDevice}
          >
            <View style={styles.restoreBackdrop}>
              <View
                style={[
                  styles.restoreCard,
                  isTablet ? { maxWidth: 440, width: '90%' } : { width: '90%' },
                ]}
              >
                <View style={styles.restoreTopRow}>
                  <View style={styles.restoreBadge}>
                    <Cloud size={14} color={COLORS.forestGreen} strokeWidth={2.4} />
                    <Text style={styles.restoreBadgeText}>Cloud Sync</Text>
                  </View>

                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={handleStartFreshOnDevice}
                    disabled={isAutoRestoreBusy}
                    style={styles.restoreCloseBtn}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <X size={16} color={COLORS.slate} strokeWidth={2.2} />
                  </TouchableOpacity>
                </View>

                <Text style={styles.restoreTitle}>
                  {foundBackupMeta
                    ? 'Backup Found in Google Drive'
                    : 'Restore Kōji Data from Google?'}
                </Text>
                <Text style={styles.restoreSubtitle}>
                  {foundBackupMeta
                    ? `Signed in as ${restoreAccount?.email || 'Google Account'}. Restore this snapshot to recover your orders, menu items, and settings.`
                    : 'Switching tablets or reinstalling? Sign in with the Kōji Gmail account to restore all your past orders, menu items, and settings.'}
                </Text>

                {foundBackupMeta && (
                  <View style={styles.restoreSnapshotBox}>
                    <View style={styles.restoreSnapshotHeader}>
                      <CheckCircle2 size={15} color={COLORS.forestGreen} strokeWidth={2.4} />
                      <Text style={styles.restoreSnapshotTitle}>Snapshot Ready</Text>
                    </View>
                    <Text style={styles.restoreSnapshotStats}>
                      {foundBackupMeta.stats.orderCount} Orders • {foundBackupMeta.stats.menuCount} Dishes
                    </Text>
                    <Text style={styles.restoreSnapshotDate}>
                      Backed up: {formatBackupTimestamp(foundBackupMeta.exportedAt)}
                    </Text>
                  </View>
                )}

                {!!autoRestoreError && (
                  <View style={styles.restoreErrorBox}>
                    <AlertCircle size={15} color={COLORS.danger} strokeWidth={2.2} />
                    <Text style={styles.restoreErrorText}>{autoRestoreError}</Text>
                  </View>
                )}

                <View style={styles.restoreActions}>
                  {foundBackupMeta ? (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={handleConfirmAutoRestore}
                      disabled={isAutoRestoreBusy}
                      style={[
                        styles.restorePrimaryBtn,
                        isAutoRestoreBusy && styles.restoreBtnDisabled,
                      ]}
                    >
                      {isAutoRestoreBusy ? (
                        <ActivityIndicator size="small" color={COLORS.ivory} />
                      ) : (
                        <CloudDownload size={18} color={COLORS.ivory} strokeWidth={2.4} />
                      )}
                      <Text style={styles.restorePrimaryBtnText}>
                        {isAutoRestoreBusy ? 'Restoring Data...' : 'Restore Backup Now'}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => handleSignInAndCheckBackup(Boolean(restoreAccount))}
                      disabled={isAutoRestoreBusy}
                      style={[
                        styles.restorePrimaryBtn,
                        isAutoRestoreBusy && styles.restoreBtnDisabled,
                      ]}
                    >
                      {isAutoRestoreBusy ? (
                        <ActivityIndicator size="small" color={COLORS.ivory} />
                      ) : (
                        <CloudDownload size={18} color={COLORS.ivory} strokeWidth={2.4} />
                      )}
                      <Text style={styles.restorePrimaryBtnText}>
                        {isAutoRestoreBusy
                          ? 'Checking Google Drive...'
                          : restoreAccount
                            ? 'Try Another Google Account'
                            : 'Sign In & Restore Backup'}
                      </Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={handleStartFreshOnDevice}
                    disabled={isAutoRestoreBusy}
                    style={styles.restoreSecondaryBtn}
                  >
                    <Text style={styles.restoreSecondaryBtnText}>
                      Start Fresh on This Device
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        </SafeAreaView>
      </CartProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.ivory,
  },
  screenContainer: {
    flex: 1,
  },
  bottomNavWrapper: {
    backgroundColor: COLORS.ivory,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.xs,
    paddingBottom: Platform.OS === 'android' ? SPACING.xs : 2,
    backgroundColor: COLORS.ivory,
  },
  tabItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 22,
  },
  tabItemActive: {
    backgroundColor: COLORS.organic,      // Organic #3F422E background
    shadowColor: COLORS.organic,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  iconWithBadge: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  tabBadgeOnActive: {
    backgroundColor: COLORS.apricot,
  },
  tabBadgeMuted: {
    backgroundColor: COLORS.textMuted,
  },
  tabBadgeOnInactive: {
    backgroundColor: COLORS.apricot,
  },
  tabBadgeText: {
    fontSize: 9,
    ...FONTS.heavy,
  },
  tabBadgeTextOnActive: {
    color: COLORS.ivory,
  },
  tabBadgeTextOnInactive: {
    color: COLORS.ivory,
  },
  tabText: {
    fontSize: 12,
  },
  tabTextActive: {
    color: COLORS.ivory,                  // Ivory #F5E6C5 text
    ...FONTS.bold,
  },
  tabTextInactive: {
    color: COLORS.organic,
    ...FONTS.medium,
  },
  // Fresh-Install / Device-Switch Auto-Restore Modal
  restoreBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 56, 30, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  restoreCard: {
    backgroundColor: COLORS.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    shadowColor: COLORS.forestGreen,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
    elevation: 10,
  },
  restoreTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  restoreBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.successTint,
    borderColor: COLORS.forestGreen,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  restoreBadgeText: {
    fontSize: 12,
    color: COLORS.forestGreen,
    ...FONTS.bold,
  },
  restoreCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.sage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restoreTitle: {
    fontSize: 19,
    color: COLORS.forestGreen,
    ...FONTS.heavy,
    marginBottom: 6,
  },
  restoreSubtitle: {
    fontSize: 13.5,
    color: COLORS.textMuted,
    lineHeight: 20,
    ...FONTS.regular,
    marginBottom: 16,
  },
  restoreSnapshotBox: {
    backgroundColor: COLORS.canvas,
    borderRadius: 14,
    borderWidth: 1.2,
    borderColor: '#A7F3D0',
    padding: 12,
    marginBottom: 16,
    gap: 4,
  },
  restoreSnapshotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  restoreSnapshotTitle: {
    fontSize: 12,
    color: COLORS.forestGreen,
    ...FONTS.bold,
  },
  restoreSnapshotStats: {
    fontSize: 15,
    color: COLORS.organic,
    ...FONTS.heavy,
    marginTop: 2,
  },
  restoreSnapshotDate: {
    fontSize: 12,
    color: COLORS.textMuted,
    ...FONTS.medium,
  },
  restoreErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: COLORS.dangerTint,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 10,
    marginBottom: 14,
  },
  restoreErrorText: {
    flex: 1,
    fontSize: 12.5,
    color: COLORS.danger,
    lineHeight: 17,
    ...FONTS.medium,
  },
  restoreActions: {
    gap: 10,
  },
  restorePrimaryBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.forestGreen,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  restoreBtnDisabled: {
    opacity: 0.6,
  },
  restorePrimaryBtnText: {
    fontSize: 14.5,
    color: COLORS.ivory,
    ...FONTS.bold,
  },
  restoreSecondaryBtn: {
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.sage,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restoreSecondaryBtnText: {
    fontSize: 13.5,
    color: COLORS.organic,
    ...FONTS.semibold,
  },
});
