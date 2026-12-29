import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  AppState,
  ActivityIndicator,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import {
  UtensilsCrossed,
  ClipboardList,
  Settings,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { requireOptionalNativeModule } from 'expo';
import { TakeOrderScreen } from './src/screens/TakeOrderScreen';
import { OrderListScreen } from './src/screens/OrderListScreen';
import { AdminScreen } from './src/screens/AdminScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { supabase } from './src/services/supabaseClient';
import { CartProvider } from './src/context/CartContext';
import {
  getDailyMetrics,
  checkAndHandleDailyRollover,
  getMenuItems,
  resetStaleSoldOutItems,
  runLegacyOrderPaymentBackfill,
  flushPendingOrdersPersist,
} from './src/services/storage';
import {
  startSupabaseRealtimeSync,
  subscribeToOrdersSync,
  subscribeToMenuSync,
} from './src/services/supabaseSyncService';
import { ThemeProvider, useTheme } from './src/theme/ThemeContext';
import { ThemeColors } from './src/theme/colors';
import { FONTS, SPACING } from './src/constants/theme';

type Tab = 'take_order' | 'orders_timeline' | 'admin';

function AppShell() {
  const { isDark, colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [activeTab, setActiveTab] = useState<Tab>('take_order');
  const [ordersRefreshTrigger, setOrdersRefreshTrigger] = useState<number>(0);
  const [menuRefreshTrigger, setMenuRefreshTrigger] = useState<number>(0);
  const [activeOrdersCount, setActiveOrdersCount] = useState<number>(0);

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

  // Automatic Daily Token Reset (Midnight Rollover Safeguard)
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
        }
      } catch {
        // Fallback
      }
    };

    // 1. Initial launch check
    handleCheckRollover();

    // 2. Foreground / background transition check
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'background' || nextAppState === 'inactive') {
        void flushPendingOrdersPersist();
      } else if (nextAppState === 'active') {
        handleCheckRollover();
        void resetStaleSoldOutItems()
          .then((restoredCount) => {
            if (restoredCount > 0) {
              setMenuRefreshTrigger((prev) => prev + 1);
            }
          })
          .catch(() => {});
        updateMetricsCount();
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

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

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
                activeTab === 'take_order' ? colors.onPrimary : colors.textSecondary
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
                    ? colors.onPrimary
                    : colors.textSecondary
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
                activeTab === 'admin' ? colors.onPrimary : colors.textSecondary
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
    </SafeAreaView>
  );
}

function AuthGate() {
  const { isDark, colors } = useTheme();
  const [session, setSession] = useState<Session | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(Boolean(supabase));

  useEffect(() => {
    const client = supabase;
    if (!client) {
      setIsCheckingAuth(false);
      return;
    }

    let isMounted = true;

    // Load persisted session from AsyncStorage so offline staff stay signed in
    client.auth
      .getSession()
      .then(({ data }) => {
        if (isMounted) {
          setSession(data.session ?? null);
          setIsCheckingAuth(false);
        }
      })
      .catch(() => {
        if (isMounted) {
          setIsCheckingAuth(false);
        }
      });

    const { data: authListener } = client.auth.onAuthStateChange(
      (_event, nextSession) => {
        if (isMounted) {
          setSession(nextSession ?? null);
          setIsCheckingAuth(false);
        }
      }
    );

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        client.auth.startAutoRefresh();
      } else {
        client.auth.stopAutoRefresh();
      }
    });

    return () => {
      isMounted = false;
      authListener.subscription.unsubscribe();
      appStateSub.remove();
    };
  }, []);

  if (isCheckingAuth) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: colors.background,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ActivityIndicator size="large" color={colors.primaryAccentText} />
      </SafeAreaView>
    );
  }

  if (supabase && !session) {
    return (
      <>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <LoginScreen />
      </>
    );
  }

  return (
    <CartProvider>
      <AppShell />
    </CartProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <SafeAreaProvider>
        <AuthGate />
      </SafeAreaProvider>
    </ThemeProvider>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    screenContainer: {
      flex: 1,
      backgroundColor: colors.background,
    },
    bottomNavWrapper: {
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    tabBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-around',
      paddingHorizontal: SPACING.md,
      paddingTop: SPACING.xs,
      paddingBottom: Platform.OS === 'android' ? SPACING.xs : 2,
      backgroundColor: colors.surface,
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
      backgroundColor: colors.primary,
      shadowColor: colors.primary,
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
      backgroundColor: colors.warning,
    },
    tabBadgeMuted: {
      backgroundColor: colors.textSecondary,
    },
    tabBadgeOnInactive: {
      backgroundColor: colors.warning,
    },
    tabBadgeText: {
      fontSize: 9,
      ...FONTS.heavy,
    },
    tabBadgeTextOnActive: {
      color: colors.onPrimary,
    },
    tabBadgeTextOnInactive: {
      color: colors.onPrimary,
    },
    tabText: {
      fontSize: 12,
    },
    tabTextActive: {
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    tabTextInactive: {
      color: colors.textSecondary,
      ...FONTS.medium,
    },
  });
