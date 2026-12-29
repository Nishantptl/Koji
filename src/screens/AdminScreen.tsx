import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  FlatList,
  StyleSheet,
  Modal,
  Image,
  Platform,
  KeyboardAvoidingView,
  BackHandler,
  StyleProp,
  ViewStyle,
  ActivityIndicator,
} from 'react-native';
import {
  Plus,
  Edit2,
  Trash2,
  FileSpreadsheet,
  CheckCircle2,
  UtensilsCrossed,
  Check,
  X,
  ChevronRight,
  ChevronLeft,
  Search,
  Sparkles,
  Calendar as CalendarIcon,
  Clock,
  History,
  Printer,
  Receipt,
  RotateCw,
  AlertCircle,
  Smartphone,
  QrCode,
  FileText,
  MessageSquare,
  Users,
  Cloud,
  Sun,
  Moon,
} from 'lucide-react-native';
import QRCode from 'react-native-qrcode-svg';
import * as Haptics from 'expo-haptics';
import { requireOptionalNativeModule } from 'expo';
import {
  AvailabilityStatus,
  MenuItem,
  DateRangeOption,
  Order,
  SupabaseSyncStatus,
} from '../types';
import { BrandHeader } from '../components/BrandHeader';
import { VegBadge } from '../components/VegBadge';
import { TokenBadge } from '../components/TokenBadge';
import { DatePickerModal } from '../components/DatePickerModal';
import { PrintOrderModal } from '../components/PrintOrderModal';
import {
  printCustomerReceipt,
  printStationKots,
  getPaperWidthPreference,
  setPaperWidthPreference,
  getAutoPrintPreference,
  setAutoPrintPreference,
} from '../services/printService';
import {
  NotificationChannel,
  getNotificationChannelPreference,
  setNotificationChannelPreference,
  openCustomerNotification,
} from '../services/whatsappService';
import {
  getMenuItems,
  getMenuItemAvailabilityStatus,
  addMenuItem,
  updateMenuItem,
  setItemAvailabilityStatus,
  deleteMenuItem,
  resetMenuToDefault,
  resetAllSoldOutItems,
  resetStaleSoldOutItems,
  getOrders,
  exportOrdersReport,
  exportOrdersReportPdf,
  formatDateYYYYMMDD,
  formatDateClean,
  formatDate,
  formatTime,
  isOrderFromToday,
  isOrderSettledPaid,
  toggleOrderPaymentStatus,
  getUpiConfig,
  saveUpiConfig,
  CustomerRecord,
  extractUniqueCustomers,
  syncCustomerContactsToPhone,
  getHolidaySentPhones,
  markHolidaySentPhone,
} from '../services/storage';
import { KojiConfirmModal, KojiConfirmModalProps } from '../components/KojiConfirmModal';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import {
  fetchCloudOrdersForDateRange,
  getSupabaseSyncStatus,
  migrateLocalDataToSupabase,
  pullAndMergeFromSupabase,
  subscribeToMenuSync,
  subscribeToOrdersSync,
  subscribeToSettingsSync,
  subscribeToSyncStatus,
} from '../services/supabaseSyncService';
import {
  getLocalOrderRetentionCutoffIso,
  LOCAL_ORDER_RETENTION_DAYS,
  mergeOrderArrays,
} from '../services/orderMerge';
import { CloudSyncScreen } from './CloudSyncScreen';
import { DishTallyView, getLocalDateKey } from './DishTallyView';
import { FONTS, SPACING } from '../constants/theme';
import { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';

import { createAdminStyles } from './admin/adminStyles';
import { MenuManageView } from './admin/MenuManageView';
import { ExportReportView } from './admin/ExportReportView';
import { UpiSetupView } from './admin/UpiSetupView';
import { PrinterSettingsView } from './admin/PrinterSettingsView';
import { NotificationSettingsView } from './admin/NotificationSettingsView';
import { HistoryOrderCard, OrderHistoryView } from './admin/OrderHistoryView';
import { CustomerDirectoryCard, CustomerDirectoryView } from './admin/CustomerDirectoryView';
const STANDARD_CATEGORIES = [
  'Sushi',
  'Wok & Crisp',
  'Rice & Noodles',
  'Mocktail',
];

type AdminView =
  | 'hub'
  | 'dish_tally'
  | 'menu_manage'
  | 'customer_directory'
  | 'export'
  | 'all_orders'
  | 'upi_setup'
  | 'printer_settings'
  | 'notification_settings'
  | 'cloud_sync';

interface AdminScreenProps {
  isActive?: boolean;
  onMenuChanged?: () => void;
  onOrdersRestored?: () => void;
}


export const AdminScreen: React.FC<AdminScreenProps> = ({
  isActive = true,
  onMenuChanged,
  onOrdersRestored,
}) => {
  const { colors, isDark, toggleTheme } = useTheme();
  const styles = useMemo(() => createAdminStyles(colors), [colors]);
  const { isTablet } = useResponsiveLayout();
  const [currentView, setCurrentView] = useState<AdminView>('hub');
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isResettingSoldOut, setIsResettingSoldOut] = useState<boolean>(false);

  const soldOutCount = useMemo(
    () =>
      menuItems.filter(
        (item) => getMenuItemAvailabilityStatus(item) === 'sold_out'
      ).length,
    [menuItems]
  );

  // Menu Search & Category Filter (Menu Management)
  const [menuSearch, setMenuSearch] = useState('');
  const [menuManageCategory, setMenuManageCategory] = useState<string>('All');

  // Dynamically derived categories from live menuItems, preserving base standard categories first
  const dynamicCategories = useMemo(() => {
    const base = [...STANDARD_CATEGORIES];
    const custom: string[] = [];
    menuItems.forEach((item) => {
      const cat = (item.category || '').trim();
      if (
        cat &&
        !base.some((b) => b.toLowerCase() === cat.toLowerCase()) &&
        !custom.some((c) => c.toLowerCase() === cat.toLowerCase())
      ) {
        custom.push(cat);
      }
    });
    return [...base, ...custom];
  }, [menuItems]);

  // Unified Dish Modal State (For Both Add New Dish & Edit Dish)
  const [dishModalVisible, setDishModalVisible] = useState(false);
  const [editingDish, setEditingDish] = useState<MenuItem | null>(null);
  const [dishName, setDishName] = useState('');
  const [dishPrice, setDishPrice] = useState('');
  const [dishCategory, setDishCategory] = useState('Sushi');
  const [dishCustomCategory, setDishCustomCategory] = useState('');
  const [dishIsVeg, setDishIsVeg] = useState(true);
  const [dishDescription, setDishDescription] = useState('');
  const [dishImageUrl, setDishImageUrl] = useState('');
  const [dishAvailabilityStatus, setDishAvailabilityStatus] =
    useState<AvailabilityStatus>('available');
  const [isSubmittingDish, setIsSubmittingDish] = useState(false);

  // Customer Directory State
  const [customerSearch, setCustomerSearch] = useState('');
  const [isSavingPhoneContacts, setIsSavingPhoneContacts] = useState(false);
  const [directorySyncBanner, setDirectorySyncBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [sentHolidayPhones, setSentHolidayPhones] = useState<string[]>([]);

  // Dish Tally State (defaults to Today in local device calendar timezone)
  const [dishTallyDateKey, setDishTallyDateKey] = useState<string>(() =>
    getLocalDateKey(new Date())
  );

  // Deferred & cached Customer Directory aggregation keyed on orders.length + latest timestamp
  const [uniqueCustomers, setUniqueCustomers] = useState<CustomerRecord[]>([]);
  const [isLoadingCustomers, setIsLoadingCustomers] = useState<boolean>(false);
  const cachedCustomersRef = useRef<{
    key: string;
    list: CustomerRecord[];
  } | null>(null);

  const latestOrderTimestamp = useMemo(() => {
    let latest = '';
    for (let i = 0; i < orders.length; i++) {
      const stamp = orders[i].updatedAt || orders[i].timestamp || '';
      if (stamp > latest) {
        latest = stamp;
      }
    }
    return latest;
  }, [orders]);

  const customerCacheKey = useMemo(
    () => `${orders.length}|${latestOrderTimestamp}`,
    [orders.length, latestOrderTimestamp]
  );

  useEffect(() => {
    if (currentView !== 'customer_directory') return;

    if (cachedCustomersRef.current?.key === customerCacheKey) {
      setUniqueCustomers(cachedCustomersRef.current.list);
      setIsLoadingCustomers(false);
      return;
    }

    setIsLoadingCustomers(true);
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const rafId = requestAnimationFrame(() => {
      timerId = setTimeout(() => {
        if (cancelled) return;
        const aggregated = extractUniqueCustomers(orders);
        cachedCustomersRef.current = {
          key: customerCacheKey,
          list: aggregated,
        };
        setUniqueCustomers(aggregated);
        setIsLoadingCustomers(false);
      }, 0);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (timerId) {
        clearTimeout(timerId);
      }
    };
  }, [currentView, customerCacheKey, orders]);

  const filteredCustomers = useMemo(() => {
    if (!customerSearch.trim()) return uniqueCustomers;
    const q = customerSearch.trim().toLowerCase();
    return uniqueCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q)
    );
  }, [uniqueCustomers, customerSearch]);

  const sentHolidayPhoneSet = useMemo(
    () => new Set(sentHolidayPhones),
    [sentHolidayPhones]
  );

  // Export State
  const [rangeOption, setRangeOption] = useState<DateRangeOption>('today');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return formatDateYYYYMMDD(d);
  });
  const [customEnd, setCustomEnd] = useState(() => formatDateYYYYMMDD(new Date()));
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState<
    'start' | 'end' | 'history_from' | 'history_to'
  >('start');

  // All Orders History View State (defaults strictly to Today so thousands of orders never render at once)
  const [historyDateFilter, setHistoryDateFilter] = useState<
    'today' | 'yesterday' | 'custom'
  >('today');
  const [historyRangeFrom, setHistoryRangeFrom] = useState<string>(() =>
    formatDateYYYYMMDD(new Date())
  );
  const [historyRangeTo, setHistoryRangeTo] = useState<string>(() =>
    formatDateYYYYMMDD(new Date())
  );
  const [isHistoryCustomModalOpen, setIsHistoryCustomModalOpen] = useState(false);
  const [draftHistoryFrom, setDraftHistoryFrom] = useState<string>(() =>
    formatDateYYYYMMDD(new Date())
  );
  const [draftHistoryTo, setDraftHistoryTo] = useState<string>(() =>
    formatDateYYYYMMDD(new Date())
  );
  const [historySearch, setHistorySearch] = useState('');
  const [selectedOrderForPrint, setSelectedOrderForPrint] = useState<Order | null>(null);
  const [remoteHistoryOrders, setRemoteHistoryOrders] = useState<Order[]>([]);
  const [isLoadingRemoteHistory, setIsLoadingRemoteHistory] = useState(false);
  const [remoteHistoryError, setRemoteHistoryError] = useState<string | null>(null);

  const localRetentionCutoffKey = useMemo(
    () => formatDateYYYYMMDD(new Date(getLocalOrderRetentionCutoffIso(LOCAL_ORDER_RETENTION_DAYS))),
    []
  );

  // Fetch older Custom date ranges on demand from Supabase WITHOUT writing back to AsyncStorage
  useEffect(() => {
    if (currentView !== 'all_orders' || historyDateFilter !== 'custom') {
      setRemoteHistoryError(null);
      setIsLoadingRemoteHistory(false);
      return;
    }

    const startKey = historyRangeFrom <= historyRangeTo ? historyRangeFrom : historyRangeTo;
    const endKey = historyRangeFrom <= historyRangeTo ? historyRangeTo : historyRangeFrom;

    if (startKey >= localRetentionCutoffKey) {
      setRemoteHistoryOrders([]);
      setRemoteHistoryError(null);
      setIsLoadingRemoteHistory(false);
      return;
    }

    let isMounted = true;
    setIsLoadingRemoteHistory(true);
    setRemoteHistoryError(null);

    fetchCloudOrdersForDateRange(startKey, endKey)
      .then((cloudOrders) => {
        if (isMounted) {
          setRemoteHistoryOrders(cloudOrders);
        }
      })
      .catch(() => {
        if (isMounted) {
          setRemoteHistoryOrders([]);
          setRemoteHistoryError(
            `Dates older than ${LOCAL_ORDER_RETENTION_DAYS} days require an internet connection.`
          );
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsLoadingRemoteHistory(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [currentView, historyDateFilter, historyRangeFrom, historyRangeTo, localRetentionCutoffKey]);

  // UPI Configuration State
  const [upiId, setUpiId] = useState('');
  const [merchantName, setMerchantName] = useState('Kōji');
  const [isUpiSaved, setIsUpiSaved] = useState(false);

  // Printer Settings State
  const [paperWidth, setPaperWidth] = useState<number>(48);
  const [autoPrintKot, setAutoPrintKot] = useState<boolean>(true);

  // Notification Channel Settings State
  const [notifyChannel, setNotifyChannel] = useState<NotificationChannel>('whatsapp_business');

  // Supabase Live Cloud Sync State
  const [supabaseStatus, setSupabaseStatus] = useState<SupabaseSyncStatus>({
    isConfigured: false,
    isConnected: false,
    connectionState: 'offline',
    lastSyncedAt: null,
    pendingQueueCount: 0,
    lastError: null,
  });
  const [isSyncingSupabase, setIsSyncingSupabase] = useState<boolean>(false);
  const [supabaseSyncMessage, setSupabaseSyncMessage] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  const [confirmModal, setConfirmModal] = useState<KojiConfirmModalProps | null>(null);

  useEffect(() => {
    let isMounted = true;

    // Suppress developer menu floating gear button on Android dev builds
    try {
      const devMenu = requireOptionalNativeModule('DevMenuPreferences');
      devMenu?.setPreferencesAsync?.({ showFloatingActionButton: false });
    } catch {}

    const todayKey = formatDateYYYYMMDD(new Date());

    Promise.all([
      getMenuItems(),
      getOrders(),
      getUpiConfig(),
      getPaperWidthPreference(),
      getAutoPrintPreference(),
      getNotificationChannelPreference(),
      getHolidaySentPhones(todayKey),
      getSupabaseSyncStatus(),
    ])
      .then(
        ([
          items,
          allOrders,
          upiCfg,
          pWidth,
          autoPrint,
          nChannel,
          sentPhones,
          supaStatus,
        ]) => {
          if (isMounted) {
            setMenuItems(items);
            setOrders(allOrders);
            setUpiId(upiCfg.upiId || '');
            setMerchantName(upiCfg.merchantName || 'Kōji');
            setPaperWidth(pWidth);
            setAutoPrintKot(autoPrint);
            setNotifyChannel(nChannel);
            setSentHolidayPhones(sentPhones);
            setSupabaseStatus(supaStatus);
          }
        }
      )
      .catch(() => { });

    return () => {
      isMounted = false;
    };
  }, []);

  const refreshMenu = async () => {
    try {
      const items = await getMenuItems();
      setMenuItems(items);
    } catch { }
  };

  const refreshOrders = useCallback(async () => {
    try {
      const allOrders = await getOrders();
      setOrders(allOrders);
    } catch { }
  }, []);

  // Live Realtime updates from Supabase in Admin Hub & subviews
  useEffect(() => {
    const unsubOrders = subscribeToOrdersSync(() => {
      void refreshOrders();
    });
    const unsubMenu = subscribeToMenuSync(() => {
      getMenuItems()
        .then((items) => setMenuItems(items))
        .catch(() => {});
    });
    const unsubSettings = subscribeToSettingsSync(() => {
      Promise.all([
        getUpiConfig(),
        getPaperWidthPreference(),
        getAutoPrintPreference(),
        getNotificationChannelPreference(),
      ])
        .then(([upiCfg, pWidth, autoPrint, nChannel]) => {
          setUpiId(upiCfg.upiId || '');
          setMerchantName(upiCfg.merchantName || 'Kōji');
          setPaperWidth(pWidth);
          setAutoPrintKot(autoPrint);
          setNotifyChannel(nChannel);
        })
        .catch(() => {});
    });
    const unsubStatus = subscribeToSyncStatus((status) => {
      setSupabaseStatus(status);
    });

    return () => {
      unsubOrders();
      unsubMenu();
      unsubSettings();
      unsubStatus();
    };
  }, [refreshOrders]);

  // Stale overnight sold-out restoration runs once at app startup / foreground,
  // so opening Menu Management stays instant with zero blocking SQLite writes.

  const navigateTo = useCallback((view: AdminView) => {
    try {
      Haptics.selectionAsync();
    } catch { }
    if (view === 'all_orders') {
      refreshOrders();
    }
    if (view === 'dish_tally') {
      setDishTallyDateKey(getLocalDateKey(new Date()));
      refreshOrders();
    }
    if (view === 'customer_directory') {
      setDirectorySyncBanner(null);
      if (cachedCustomersRef.current?.key !== customerCacheKey) {
        setIsLoadingCustomers(true);
      }
    }
    setCurrentView(view);
  }, [customerCacheKey, refreshOrders]);

  // Hook into native Android system hardware/gesture back button:
  // When inside an Admin sub-view, return to main Hub; on Hub, let default back behavior proceed.
  useEffect(() => {
    const onHardwareBackPress = () => {
      if (currentView !== 'hub') {
        try {
          Haptics.selectionAsync();
        } catch { }
        setCurrentView('hub');
        return true;
      }
      return false;
    };

    const backSubscription = BackHandler.addEventListener(
      'hardwareBackPress',
      onHardwareBackPress
    );

    return () => {
      backSubscription.remove();
    };
  }, [currentView]);

  const handlePrintCustomerBill = useCallback(async (order: Order) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch { }
    await printCustomerReceipt(order, paperWidth);
  }, [paperWidth]);

  const handlePrintStationKots = useCallback(async (order: Order) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch { }
    await printStationKots(order, paperWidth);
  }, [paperWidth]);

  const handleToggleHistoryPayment = useCallback((order: Order) => {
    const cleanToken = order.token.replace(/^#+/, '');
    const currentlyPaid = isOrderSettledPaid(order);
    const dueAmount =
      typeof order.balanceDue === 'number' && order.balanceDue > 0
        ? order.balanceDue
        : order.totalAmount || 0;

    try {
      Haptics.selectionAsync();
    } catch {}

    if (!currentlyPaid) {
      setConfirmModal({
        visible: true,
        variant: 'forest',
        badgeLabel: 'Settle Bill',
        title: 'Mark Order Paid?',
        message: `Confirm payment for Token #${cleanToken} (${order.customerName?.trim() || 'Walk-in'}) to mark it Paid & Completed and sync to cloud.`,
        heroLabel: 'AMOUNT TO COLLECT',
        heroAmount: `₹${dueAmount.toLocaleString('en-IN')}`,
        primaryLabel: 'Paid via Cash',
        secondaryLabel: 'Paid via UPI',
        cancelLabel: 'Keep Pending',
        onPrimaryPress: async () => {
          setConfirmModal(null);
          const updated = await toggleOrderPaymentStatus(order.id, true, 'Cash');
          setOrders(updated);
          onOrdersRestored?.();
        },
        onSecondaryPress: async () => {
          setConfirmModal(null);
          const updated = await toggleOrderPaymentStatus(order.id, true, 'UPI');
          setOrders(updated);
          onOrdersRestored?.();
        },
        onClose: () => setConfirmModal(null),
      });
    } else {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Payment Status',
        title: 'Mark Payment Pending?',
        message: `Change Token #${cleanToken} (${order.customerName?.trim() || 'Walk-in'}) payment status back to Pending / Unpaid?`,
        highlightText: `₹${(order.totalAmount || 0).toLocaleString('en-IN')}`,
        primaryLabel: 'Yes, Mark Pending',
        cancelLabel: 'Keep Paid',
        onPrimaryPress: async () => {
          setConfirmModal(null);
          const updated = await toggleOrderPaymentStatus(order.id, false);
          setOrders(updated);
          onOrdersRestored?.();
        },
        onClose: () => setConfirmModal(null),
      });
    }
  }, [onOrdersRestored]);

  const handleSaveUpiConfig = async () => {
    try {
      await saveUpiConfig({
        upiId: upiId.trim(),
        merchantName: merchantName.trim() || 'Kōji',
      });
      setIsUpiSaved(true);
      setConfirmModal({
        visible: true,
        variant: 'forest',
        badgeLabel: 'UPI Settings',
        title: 'UPI Settings Saved! 🎉',
        message: upiId.trim()
          ? `Dynamic QR payments are now linked to "${upiId.trim()}" (${merchantName.trim() || 'Kōji'}).`
          : 'UPI ID cleared. Cash payments remain enabled.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      setTimeout(() => setIsUpiSaved(false), 3000);
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Save Failed',
        title: 'Save Failed',
        message: err?.message || 'Could not save UPI configuration.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    }
  };

  const handleSelectPaperWidth = async (width: 48 | 32) => {
    try {
      Haptics.selectionAsync();
    } catch { }
    setPaperWidth(width);
    await setPaperWidthPreference(width);
    setConfirmModal({
      visible: true,
      variant: 'amber',
      badgeLabel: 'Printer / Service Notice',
      title: 'Paper Width Updated',
      message: `Thermal print formatting set to ${width === 48 ? '80mm (48 columns)' : '58mm (32 columns)'}.`,
      primaryLabel: 'OK',
      cancelLabel: '',
      onPrimaryPress: () => setConfirmModal(null),
      onClose: () => setConfirmModal(null),
    });
  };

  const handleToggleAutoPrint = async () => {
    try {
      Haptics.selectionAsync();
    } catch { }
    const newVal = !autoPrintKot;
    setAutoPrintKot(newVal);
    await setAutoPrintPreference(newVal);
  };

  const handleSelectNotificationChannel = async (channel: NotificationChannel) => {
    try {
      Haptics.selectionAsync();
    } catch { }
    setNotifyChannel(channel);
    await setNotificationChannelPreference(channel);
    const labels: Record<NotificationChannel, string> = {
      whatsapp_business: 'WhatsApp Business',
      whatsapp: 'Standard WhatsApp',
      sms: 'SMS (Offline)',
    };
    setConfirmModal({
      visible: true,
      variant: 'amber',
      badgeLabel: 'Printer / Service Notice',
      title: 'Notification Channel Updated',
      message: `Customer pickup alerts will now be dispatched via ${labels[channel]}.`,
      primaryLabel: 'OK',
      cancelLabel: '',
      onPrimaryPress: () => setConfirmModal(null),
      onClose: () => setConfirmModal(null),
    });
  };

  // Reload local data after Supabase sync
  const reloadAllLocalAdminData = useCallback(async () => {
    try {
      const [
        items,
        allOrders,
        upiCfg,
        pWidth,
        autoPrint,
        nChannel,
      ] = await Promise.all([
        getMenuItems(),
        getOrders(),
        getUpiConfig(),
        getPaperWidthPreference(),
        getAutoPrintPreference(),
        getNotificationChannelPreference(),
      ]);
      setMenuItems(items);
      setOrders(allOrders);
      setUpiId(upiCfg.upiId || '');
      setMerchantName(upiCfg.merchantName || 'Kōji');
      setPaperWidth(pWidth);
      setAutoPrintKot(autoPrint);
      setNotifyChannel(nChannel);
    } catch { }
  }, []);

  const handleSyncAndMigrateSupabase = async () => {
    if (isSyncingSupabase) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}

    setIsSyncingSupabase(true);
    setSupabaseSyncMessage({
      type: 'info',
      text: 'Migrating local orders, menu items & settings and merging with Supabase...',
    });

    try {
      const migrated = await migrateLocalDataToSupabase();
      const merged = await pullAndMergeFromSupabase();

      await reloadAllLocalAdminData();
      onMenuChanged?.();
      onOrdersRestored?.();

      const totalOrders = merged?.ordersSynced ?? migrated.ordersSynced;
      const totalMenu = merged?.menuItemsSynced ?? migrated.menuItemsSynced;

      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch {}

      setSupabaseSyncMessage({
        type: 'success',
        text: `Synced ${totalOrders} orders & ${totalMenu} menu items with live cloud.`,
      });
    } catch (err: any) {
      setSupabaseSyncMessage({
        type: 'error',
        text: err?.message || 'Could not sync with Supabase. Local data remains safe.',
      });
    } finally {
      setIsSyncingSupabase(false);
    }
  };

  // Unified Dish Modal Openers & Handlers
  const handleOpenCreateDish = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch { }
    setEditingDish(null);
    setDishName('');
    setDishPrice('');
    setDishCategory('Sushi');
    setDishCustomCategory('');
    setDishIsVeg(true);
    setDishDescription('');
    setDishImageUrl('');
    setDishAvailabilityStatus('available');
    setDishModalVisible(true);
  };

  const handleOpenEdit = (dish: MenuItem) => {
    try {
      Haptics.selectionAsync();
    } catch { }
    setEditingDish(dish);
    setDishName(dish.name);
    setDishPrice(String(dish.price));
    const matchedCategory = dynamicCategories.find(
      (c) => c.toLowerCase() === (dish.category || '').trim().toLowerCase()
    );
    if (matchedCategory) {
      setDishCategory(matchedCategory);
      setDishCustomCategory('');
    } else {
      setDishCategory('Custom');
      setDishCustomCategory(dish.category || '');
    }
    setDishIsVeg(dish.isVeg);
    setDishDescription(dish.description || '');
    setDishImageUrl(dish.imageUrl || '');
    setDishAvailabilityStatus(getMenuItemAvailabilityStatus(dish));
    setDishModalVisible(true);
  };

  const handleSaveDish = async () => {
    if (!dishName.trim()) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Missing Details',
        title: 'Required Field',
        message: 'Please enter a dish name.',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }
    const numPrice = parseFloat(dishPrice.trim());
    if (isNaN(numPrice) || numPrice <= 0) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Missing Details',
        title: 'Required Field',
        message: 'Please enter a valid price in ₹.',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    const finalCategory = (dishCustomCategory.trim() || (dishCategory !== 'Custom' ? dishCategory.trim() : '')).trim();
    if (!finalCategory) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Missing Details',
        title: 'Required Field',
        message: 'Category is strictly mandatory. Please select or enter a category.',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    setIsSubmittingDish(true);
    try {
      if (editingDish) {
        const updatedDish: MenuItem = {
          ...editingDish,
          name: dishName.trim(),
          price: numPrice,
          category: finalCategory,
          isVeg: dishIsVeg,
          description: dishDescription.trim(),
          imageUrl: dishImageUrl.trim() || undefined,
          availabilityStatus: dishAvailabilityStatus,
          isAvailable: dishAvailabilityStatus === 'available',
        };
        await updateMenuItem(updatedDish);
        setDishModalVisible(false);
        setEditingDish(null);
        await refreshMenu();
        onMenuChanged?.();
        setConfirmModal({
          visible: true,
          variant: 'forest',
          badgeLabel: 'Dish Updated',
          title: 'Dish Updated! 🎉',
          message: `"${updatedDish.name}" updated successfully.`,
          primaryLabel: 'OK',
          cancelLabel: '',
          onPrimaryPress: () => setConfirmModal(null),
          onClose: () => setConfirmModal(null),
        });
      } else {
        await addMenuItem({
          name: dishName.trim(),
          price: numPrice,
          category: finalCategory,
          isVeg: dishIsVeg,
          imageUrl: dishImageUrl.trim() || undefined,
          description: dishDescription.trim(),
          availabilityStatus: dishAvailabilityStatus,
          isAvailable: dishAvailabilityStatus === 'available',
        });
        setDishModalVisible(false);
        await refreshMenu();
        onMenuChanged?.();
        setConfirmModal({
          visible: true,
          variant: 'forest',
          badgeLabel: 'Dish Published',
          title: 'Dish Published! 🎉',
          message: `"${dishName.trim()}" is now available in the cart POS menu under "${finalCategory}".`,
          primaryLabel: 'OK',
          cancelLabel: '',
          onPrimaryPress: () => setConfirmModal(null),
          onClose: () => setConfirmModal(null),
        });
      }
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: editingDish ? 'Update Failed' : 'Add Failed',
        title: editingDish ? 'Update Failed' : 'Add Failed',
        message: err?.message || 'Could not save dish.',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    } finally {
      setIsSubmittingDish(false);
    }
  };

  const handleSaveToPhoneContacts = useCallback(async () => {
    if (isSavingPhoneContacts) return;
    if (uniqueCustomers.length === 0) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Customer Directory',
        title: 'No Customers Found',
        message: 'There are no customer contacts with phone numbers in the order history yet.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    setDirectorySyncBanner(null);
    setIsSavingPhoneContacts(true);
    try {
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch { }

      const result = await syncCustomerContactsToPhone(uniqueCustomers);
      setDirectorySyncBanner({
        type: 'success',
        text: `Saved ${result.addedCount} new contact${result.addedCount === 1 ? '' : 's'} to Phone Contacts (${result.skippedCount} already saved)`,
      });
    } catch (err: any) {
      const msg = err?.message || 'Could not save contacts directly to phone storage.';
      setDirectorySyncBanner({
        type: 'error',
        text: msg,
      });
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Phone Contacts',
        title: 'Save Failed',
        message: msg,
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    } finally {
      setIsSavingPhoneContacts(false);
    }
  }, [isSavingPhoneContacts, uniqueCustomers]);

  const handleSendHolidayMessage = useCallback(async (cust: CustomerRecord) => {
    try {
      try {
        Haptics.selectionAsync();
      } catch { }
      const greetingName =
        cust.name && cust.name.trim() && cust.name.trim() !== 'Guest'
          ? cust.name.trim()
          : 'there';
      const personalizedMsg = `Hey ${greetingName}! 🍣 Kōji is taking a short break and will be closed Today.\nWe’ll be back rolling fresh sushi and serving your favorites from tomorrow at our usual evening hours. See you soon!`;

      await openCustomerNotification(cust.phone, personalizedMsg);

      const todayKey = formatDateYYYYMMDD(new Date());
      const updated = await markHolidaySentPhone(todayKey, cust.phone);
      setSentHolidayPhones(updated);
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Dispatch Notice',
        title: 'Could Not Open WhatsApp',
        message: err?.message || 'Failed to open messaging app for this customer.',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    }
  }, []);

  // Set 3-state Availability (Available / Sold Out / Off Menu)
  const handleSetAvailabilityStatus = async (
    id: string,
    status: AvailabilityStatus
  ) => {
    try {
      const updated = await setItemAvailabilityStatus(id, status);
      setMenuItems(updated);
      onMenuChanged?.();
    } catch { }
  };

  // One-tap Reset All Sold Out dishes back to Available
  const handleResetAllSoldOut = async () => {
    if (isResettingSoldOut || soldOutCount === 0) return;
    setIsResettingSoldOut(true);
    try {
      const updated = await resetAllSoldOutItems();
      setMenuItems(updated);
      onMenuChanged?.();
    } catch {
      // Fallback
    } finally {
      setIsResettingSoldOut(false);
    }
  };

  // Delete Dish
  const handleDeleteDish = (dish: MenuItem) => {
    setConfirmModal({
      visible: true,
      variant: 'danger',
      badgeLabel: 'Delete Dish',
      title: 'Delete Dish?',
      message: 'Are you sure you want to delete this dish from the menu? Existing shift orders will not be affected.',
      highlightText: `${dish.name} (₹${dish.price})`,
      primaryLabel: 'Yes, Delete Dish',
      cancelLabel: 'Keep Dish',
      onPrimaryPress: async () => {
        setConfirmModal(null);
        const updated = await deleteMenuItem(dish.id);
        setMenuItems(updated);
        onMenuChanged?.();
      },
      onClose: () => setConfirmModal(null),
    });
  };

  // Reset Menu to Default Kōji Seed Items
  const handleResetMenu = () => {
    setConfirmModal({
      visible: true,
      variant: 'danger',
      badgeLabel: 'Reset Menu',
      title: 'Reset Menu to Default?',
      message:
        'This will restore all default Kōji items and wipe any custom dishes. Are you sure you want to reset?',
      primaryLabel: 'Yes, Reset Menu',
      cancelLabel: 'Keep Current Menu',
      onPrimaryPress: async () => {
        setConfirmModal(null);
        const resetItems = await resetMenuToDefault();
        setMenuItems(resetItems);
        setMenuManageCategory('All');
        onMenuChanged?.();
      },
      onClose: () => setConfirmModal(null),
    });
  };

  // Compute orders count for preview in Export Section
  const exportPreviewCount = useMemo(() => {
    const now = new Date();
    let start = new Date();
    let end = new Date();

    if (rangeOption === 'today') {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (rangeOption === '7days') {
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      start.setHours(0, 0, 0, 0);
    } else if (rangeOption === '30days') {
      start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      start.setHours(0, 0, 0, 0);
    } else if (rangeOption === 'all') {
      start = new Date(0);
      end = new Date(now.getTime());
    } else if (rangeOption === 'custom') {
      start = new Date(customStart);
      start.setHours(0, 0, 0, 0);
      end = new Date(customEnd);
      end.setHours(23, 59, 59, 999);
    }

    const filtered = orders.filter((o) => {
      const t = new Date(o.timestamp).getTime();
      return t >= start.getTime() && t <= end.getTime();
    });

    const total = filtered.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    return { count: filtered.length, total };
  }, [orders, rangeOption, customStart, customEnd]);

  // Export Filtered PDF (Landscape A4 Table)
  const handleExportPdf = useCallback(async () => {
    if (exportPreviewCount.count === 0) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'No Orders',
        title: 'No Orders Found',
        message: 'No orders found for the selected period.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    setIsExportingPdf(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch { }

    try {
      let startDate: Date | undefined;
      let endDate: Date | undefined;

      if (rangeOption === 'custom') {
        const partsStart = customStart.split('-').map(Number);
        const partsEnd = customEnd.split('-').map(Number);
        if (partsStart.length === 3) {
          startDate = new Date(partsStart[0], partsStart[1] - 1, partsStart[2]);
        }
        if (partsEnd.length === 3) {
          endDate = new Date(partsEnd[0], partsEnd[1] - 1, partsEnd[2]);
        }
      }

      await exportOrdersReportPdf(rangeOption, startDate, endDate);
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Export Failed',
        title: 'PDF Export Failed',
        message: err?.message || 'Could not export PDF report.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    } finally {
      setIsExportingPdf(false);
    }
  }, [exportPreviewCount.count, rangeOption, customStart, customEnd]);

  // Export Filtered CSV (Excel-Compatible)
  const handleExportCsv = useCallback(async () => {
    if (exportPreviewCount.count === 0) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'No Orders',
        title: 'No Orders Found',
        message: 'No orders found for the selected period.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    setIsExportingCsv(true);
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch { }

    try {
      let startDate: Date | undefined;
      let endDate: Date | undefined;

      if (rangeOption === 'custom') {
        const partsStart = customStart.split('-').map(Number);
        const partsEnd = customEnd.split('-').map(Number);
        if (partsStart.length === 3) {
          startDate = new Date(partsStart[0], partsStart[1] - 1, partsStart[2]);
        }
        if (partsEnd.length === 3) {
          endDate = new Date(partsEnd[0], partsEnd[1] - 1, partsEnd[2]);
        }
      }

      await exportOrdersReport(rangeOption, startDate, endDate);
    } catch (err: any) {
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Export Failed',
        title: 'CSV Export Failed',
        message: err?.message || 'Could not export CSV report.',
        primaryLabel: 'OK',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
    } finally {
      setIsExportingCsv(false);
    }
  }, [exportPreviewCount.count, rangeOption, customStart, customEnd]);

  // Filtered menu items for Menu Management (category pills + search)
  const filteredMenuItems = useMemo(() => {
    let list = menuItems;
    if (menuManageCategory !== 'All') {
      list = list.filter((m) => m.category.trim().toLowerCase() === menuManageCategory.trim().toLowerCase());
    }
    if (menuSearch.trim()) {
      const q = menuSearch.toLowerCase().trim();
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.description?.toLowerCase().includes(q)
      );
    }
    if (list.some((item) => typeof item.sortOrder === 'number')) {
      list = [...list].sort(
        (a, b) =>
          (a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
          (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
      );
    }
    return list;
  }, [menuItems, menuManageCategory, menuSearch]);

  // Filtered orders for All Orders History View
  const filteredHistoryOrders = useMemo(() => {
    const baseOrders =
      historyDateFilter === 'custom' && remoteHistoryOrders.length > 0
        ? mergeOrderArrays(orders, remoteHistoryOrders)
        : orders;
    let list = [...baseOrders];

    // 1. Date filter
    if (historyDateFilter === 'today') {
      list = list.filter((o) => isOrderFromToday(o.timestamp));
    } else if (historyDateFilter === 'yesterday') {
      list = list.filter((o) => {
        try {
          const d = new Date(o.timestamp);
          const yesterday = new Date();
          yesterday.setDate(yesterday.getDate() - 1);
          return (
            d.getFullYear() === yesterday.getFullYear() &&
            d.getMonth() === yesterday.getMonth() &&
            d.getDate() === yesterday.getDate()
          );
        } catch {
          return false;
        }
      });
    } else if (historyDateFilter === 'custom') {
      const startKey = historyRangeFrom <= historyRangeTo ? historyRangeFrom : historyRangeTo;
      const endKey = historyRangeFrom <= historyRangeTo ? historyRangeTo : historyRangeFrom;
      list = list.filter((o) => {
        try {
          const orderDateKey = formatDateYYYYMMDD(new Date(o.timestamp));
          return orderDateKey >= startKey && orderDateKey <= endKey;
        } catch {
          return false;
        }
      });
    }

    // 2. Search query filter (Token, Customer, Phone, Dish)
    if (historySearch.trim()) {
      const q = historySearch.toLowerCase().trim();
      list = list.filter((o) => {
        const matchToken = o.token?.toLowerCase().includes(q);
        const matchName = o.customerName?.toLowerCase().includes(q);
        const matchPhone = o.customerPhone?.toLowerCase().includes(q);
        const matchDish = o.items.some((item) =>
          item.name.toLowerCase().includes(q)
        );
        return matchToken || matchName || matchPhone || matchDish;
      });
    }

    // 3. Sort newest first
    list.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    return list;
  }, [orders, remoteHistoryOrders, historyDateFilter, historyRangeFrom, historyRangeTo, historySearch]);

  const { filteredOrdersCount, filteredRevenue } = useMemo(() => {
    const totalCount = filteredHistoryOrders.length;
    const totalRevenue = filteredHistoryOrders.reduce((sum, order) => {
      const activeItemsTotal = (order.items || [])
        .filter((i) => i.status !== 'cancelled')
        .reduce((itemSum, item) => itemSum + item.price * item.quantity, 0);
      return sum + (activeItemsTotal || order.totalAmount || 0);
    }, 0);
    return { filteredOrdersCount: totalCount, filteredRevenue: totalRevenue };
  }, [filteredHistoryOrders]);

  const renderHistoryItem = useCallback(
    ({ item }: { item: Order }) => (
      <HistoryOrderCard
        order={item}
        style={isTablet ? styles.tabletHistoryCard : undefined}
        onPrintCustomerBill={handlePrintCustomerBill}
        onPrintStationKots={handlePrintStationKots}
        onTogglePaymentStatus={handleToggleHistoryPayment}
      />
    ),
    [handlePrintCustomerBill, handlePrintStationKots, handleToggleHistoryPayment, isTablet, styles.tabletHistoryCard]
  );

  const customerKeyExtractor = useCallback(
    (item: CustomerRecord) => item.phone || (item as CustomerRecord & { id?: string }).id || '',
    []
  );

  const renderCustomerItem = useCallback(
    ({ item }: { item: CustomerRecord }) => (
      <CustomerDirectoryCard
        customer={item}
        isSent={sentHolidayPhoneSet.has(item.phone)}
        onSendHoliday={handleSendHolidayMessage}
        style={isTablet ? styles.tabletCustomerFlatListCard : styles.phoneCustomerFlatListCard}
      />
    ),
    [sentHolidayPhoneSet, handleSendHolidayMessage, isTablet, styles.tabletCustomerFlatListCard, styles.phoneCustomerFlatListCard]
  );

  const customerHeaderElement = useMemo(
    () => (
      <View style={styles.customerHeaderSection}>
        {/* Hero Summary & Action Buttons Card */}
        <View style={styles.customerHeroCard}>
          <View style={styles.customerHeroHeader}>
            <View style={styles.cardIconBadge}>
              <Users size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
            </View>
            <View style={styles.customerHeroTitleStack}>
              <Text style={styles.customerHeroTitle}>Deduplicated Directory</Text>
              <Text style={styles.customerHeroSubtitle}>
                Compiled from active shift & saved orders
              </Text>
            </View>
          </View>

          {/* Phone Contacts Sync */}
          <View style={styles.customerSyncActionsCol}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={handleSaveToPhoneContacts}
              disabled={isLoadingCustomers || isSavingPhoneContacts || uniqueCustomers.length === 0}
              style={[
                styles.customerHeroPrimaryBtnFull,
                (isLoadingCustomers || isSavingPhoneContacts || uniqueCustomers.length === 0) &&
                  styles.btnDisabled,
              ]}
            >
              {isSavingPhoneContacts ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Smartphone size={16} color={colors.onPrimary} strokeWidth={2.2} />
              )}
              <Text style={styles.customerHeroPrimaryBtnText} numberOfLines={1}>
                {isSavingPhoneContacts
                  ? 'Saving to Phone...'
                  : 'Save to Phone Contacts'}
              </Text>
            </TouchableOpacity>
          </View>

          {directorySyncBanner && (
            <View
              style={[
                styles.directoryStatusBanner,
                directorySyncBanner.type === 'error'
                  ? styles.directoryStatusBannerError
                  : styles.directoryStatusBannerSuccess,
              ]}
            >
              {directorySyncBanner.type === 'error' ? (
                <AlertCircle size={15} color={colors.danger} strokeWidth={2.2} />
              ) : (
                <CheckCircle2 size={15} color={colors.primaryAccentText} strokeWidth={2.2} />
              )}
              <Text
                style={[
                  styles.directoryStatusBannerText,
                  directorySyncBanner.type === 'error'
                    ? styles.directoryStatusTextError
                    : styles.directoryStatusTextSuccess,
                ]}
              >
                {directorySyncBanner.text}
              </Text>
            </View>
          )}
        </View>

        {/* Search Bar */}
        <View style={styles.customerSearchBar}>
          <Search size={16} color={colors.textSecondary} strokeWidth={2.2} />
          <TextInput
            style={styles.customerSearchInput}
            placeholder="Search by customer name or 10-digit phone..."
            placeholderTextColor={colors.textSecondary}
            value={customerSearch}
            onChangeText={setCustomerSearch}
            clearButtonMode="while-editing"
          />
          {customerSearch.length > 0 && (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setCustomerSearch('')}
              style={styles.customerSearchClearBtn}
            >
              <X size={14} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>

        {/* Section Header with Count Hint */}
        <View style={styles.customerListHeaderRow}>
          <Text style={styles.customerListSectionTitle}>
            CUSTOMER LIST ({isLoadingCustomers ? '...' : filteredCustomers.length})
          </Text>
          <Text style={styles.customerListCountHint}>
            Sorted by visit frequency
          </Text>
        </View>
      </View>
    ),
    [
      isLoadingCustomers,
      isSavingPhoneContacts,
      uniqueCustomers.length,
      directorySyncBanner,
      customerSearch,
      filteredCustomers.length,
      handleSaveToPhoneContacts,
      colors,
      styles,
    ]
  );

  const customerEmptyElement = useMemo(() => {
    if (isLoadingCustomers) {
      return (
        <View style={styles.customerLoadingCard}>
          <ActivityIndicator size="small" color={colors.primaryAccentText} />
          <Text style={styles.customerLoadingText}>
            Loading customer directory...
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.customerEmptyCard}>
        <Users size={32} color={colors.textSecondary} strokeWidth={1.8} />
        <Text style={styles.customerEmptyTitle}>No Customers Found</Text>
        <Text style={styles.customerEmptySubtitle}>
          {customerSearch
            ? `No match found for "${customerSearch}". Try a different name or phone number.`
            : 'No saved orders with customer phone numbers recorded yet.'}
        </Text>
      </View>
    );
  }, [isLoadingCustomers, customerSearch, colors, styles]);

  const historyKeyExtractor = useCallback((item: Order) => item.id, []);

  const historyHeader = useMemo(() => (
    <View style={styles.historyHeaderComponent}>
      {/* Search Bar */}
      <View style={styles.historySearchBar}>
        <Search size={16} color={colors.textSecondary} />
        <TextInput
          style={styles.historySearchInput}
          placeholder="Search by token, customer, phone, dish..."
          placeholderTextColor={colors.textSecondary}
          value={historySearch}
          onChangeText={setHistorySearch}
        />
        {historySearch.length > 0 && (
          <TouchableOpacity
            onPress={() => setHistorySearch('')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <X size={15} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Date Filter Pills Row: Today (default), Yesterday, Custom */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.historyDatePillsRow}
      >
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setHistoryDateFilter('today')}
          style={[
            styles.historyDatePill,
            historyDateFilter === 'today' && styles.historyDatePillActive,
          ]}
        >
          <Text
            style={[
              styles.historyDatePillText,
              historyDateFilter === 'today' && styles.historyDatePillTextActive,
            ]}
          >
            Today
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setHistoryDateFilter('yesterday')}
          style={[
            styles.historyDatePill,
            historyDateFilter === 'yesterday' && styles.historyDatePillActive,
          ]}
        >
          <Text
            style={[
              styles.historyDatePillText,
              historyDateFilter === 'yesterday' && styles.historyDatePillTextActive,
            ]}
          >
            Yesterday
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => {
            setDraftHistoryFrom(historyRangeFrom);
            setDraftHistoryTo(historyRangeTo);
            setIsHistoryCustomModalOpen(true);
          }}
          style={[
            styles.historyDatePill,
            historyDateFilter === 'custom' && styles.historyDatePillActive,
          ]}
        >
          <CalendarIcon
            size={12}
            color={
              historyDateFilter === 'custom' ? colors.onPrimary : colors.primaryAccentText
            }
          />
          <Text
            style={[
              styles.historyDatePillText,
              historyDateFilter === 'custom' && styles.historyDatePillTextActive,
            ]}
          >
            {historyDateFilter === 'custom'
              ? historyRangeFrom === historyRangeTo
                ? formatDateClean(historyRangeFrom)
                : `${formatDateClean(historyRangeFrom)} – ${formatDateClean(historyRangeTo)}`
              : 'Custom'}
          </Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Summary Stats Card (Two Distinct Lines) */}
      <View style={styles.historySummaryBanner}>
        <View style={styles.historySummaryTextContainer}>
          <Text style={styles.historySummaryLine}>
            <Text style={styles.historySummaryLabel}>Total Orders : </Text>
            <Text style={styles.historySummaryValue}>{filteredOrdersCount}</Text>
          </Text>
          <Text style={styles.historySummaryLine}>
            <Text style={styles.historySummaryLabel}>Total Revenue : </Text>
            <Text style={styles.historySummaryValue}>
              ₹{filteredRevenue.toLocaleString('en-IN')}
            </Text>
          </Text>
        </View>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={refreshOrders}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.historyRefreshBtn}
        >
          <RotateCw size={13} color={colors.primaryAccentText} />
          <Text style={styles.historyRefreshBtnText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {isLoadingRemoteHistory && (
        <View style={styles.exportEmptyBanner}>
          <ActivityIndicator size="small" color={colors.primaryAccentText} />
          <Text style={styles.exportEmptyBannerText}>
            Fetching older orders from cloud...
          </Text>
        </View>
      )}

      {!isLoadingRemoteHistory && remoteHistoryError && (
        <View style={styles.exportEmptyBanner}>
          <AlertCircle size={15} color={colors.warningText} strokeWidth={2.2} />
          <Text style={styles.exportEmptyBannerText}>
            {remoteHistoryError}
          </Text>
        </View>
      )}
    </View>
  ), [historySearch, historyDateFilter, historyRangeFrom, historyRangeTo, filteredOrdersCount, filteredRevenue, isLoadingRemoteHistory, remoteHistoryError, refreshOrders, colors, styles]);

  const historyEmpty = useMemo(() => (
    <View style={styles.historyEmptyCard}>
      <Clock size={36} color={colors.textSecondary} strokeWidth={1.5} />
      <Text style={styles.historyEmptyTitle}>No Orders Found</Text>
      <Text style={styles.historyEmptySubtitle}>
        {historySearch
          ? `No orders matching "${historySearch}"`
          : 'No orders recorded for this date filter.'}
      </Text>
    </View>
  ), [historySearch, colors, styles]);

  return (
    <View style={styles.container}>
      {/* Brand Header */}
      <BrandHeader
        subtitle="Cart Management Hub"
        rightElement={
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              try {
                Haptics.selectionAsync();
              } catch {}
              toggleTheme();
            }}
            hitSlop={8}
            style={styles.headerThemeToggleBtn}
            accessibilityLabel="Toggle theme"
          >
            {isDark ? (
              <Sun size={18} color={colors.warning} strokeWidth={2.2} />
            ) : (
              <Moon size={18} color={colors.textPrimary} strokeWidth={2.2} />
            )}
          </TouchableOpacity>
        }
      />

      {/* Sub-view Header if inside sub-screens */}
      {currentView !== 'hub' && (
        <View style={styles.subviewNavHeader}>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              try {
                Haptics.selectionAsync();
              } catch {}
              setCurrentView('hub');
            }}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={styles.subviewBackBtn}
          >
            <ChevronLeft size={20} color={colors.primaryAccentText} strokeWidth={2.4} />
          </TouchableOpacity>
          <Text style={styles.subviewNavTitle}>
            {currentView === 'dish_tally'
              ? 'Dish Tally'
              : currentView === 'menu_manage'
                ? 'Menu Management'
                : currentView === 'customer_directory'
                  ? 'Customer Directory'
                  : currentView === 'export'
                    ? 'Export Reports'
                    : currentView === 'all_orders'
                      ? 'Orders History'
                      : currentView === 'upi_setup'
                        ? 'UPI & QR Setup'
                        : currentView === 'printer_settings'
                          ? 'Printer Settings'
                          : currentView === 'cloud_sync'
                            ? 'Cloud Sync'
                            : 'Notification Settings'}
          </Text>
        </View>
      )}

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoider}
      >
        {currentView === 'all_orders' ? (
          <OrderHistoryView
            isTablet={isTablet}
            styles={styles}
            orders={filteredHistoryOrders}
            keyExtractor={historyKeyExtractor}
            renderItem={renderHistoryItem}
            header={historyHeader}
            empty={historyEmpty}
          />
        ) : currentView === 'customer_directory' ? (
          <CustomerDirectoryView
            isTablet={isTablet}
            styles={styles}
            customers={filteredCustomers}
            isLoading={isLoadingCustomers}
            keyExtractor={customerKeyExtractor}
            renderItem={renderCustomerItem}
            header={customerHeaderElement}
            empty={customerEmptyElement}
          />
        ) : currentView === 'menu_manage' ? (
          <MenuManageView
            isTablet={isTablet}
            colors={colors}
            styles={styles}
            menuSearch={menuSearch}
            onChangeMenuSearch={setMenuSearch}
            onResetMenu={handleResetMenu}
            onOpenCreateDish={handleOpenCreateDish}
            soldOutCount={soldOutCount}
            isResettingSoldOut={isResettingSoldOut}
            onResetAllSoldOut={handleResetAllSoldOut}
            dynamicCategories={dynamicCategories}
            menuManageCategory={menuManageCategory}
            onSelectCategory={setMenuManageCategory}
            filteredMenuItems={filteredMenuItems}
            onOpenEdit={handleOpenEdit}
            onDeleteDish={handleDeleteDish}
            onSetAvailabilityStatus={handleSetAvailabilityStatus}
          />
        ) : (
          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* ========================================================= */}
            {/* VIEW 1: ADMIN HUB (ELEVATED DARK CARD-BASED HUB)          */}
            {/* ========================================================= */}
            {currentView === 'hub' && (
              <View style={[styles.hubContainer, isTablet && styles.tabletConstrainedContainer]}>
                <View style={styles.hubWelcomeBanner}>
                  <View>
                    <Text style={styles.hubWelcomeTitle}>Restaurant Operations</Text>
                    <Text style={styles.hubWelcomeSubtitle}>
                      {menuItems.length} active menu dishes • {orders.length} total orders recorded
                    </Text>
                  </View>


                  <Sparkles size={24} color={colors.warningText} />
                </View>

                {/* Admin Feature Navigation Grid */}
                <View style={isTablet ? styles.tabletHubGrid : styles.phoneHubCardsWrapper}>
                  {/* Feature Tile 1: Cloud Sync */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('cloud_sync')}
                    style={[
                      styles.elevatedDarkCard,
                      isTablet && styles.tabletHubCard,
                    ]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cloudHubIconCircle}>
                        <Cloud size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>Cloud Sync</Text>
                        <Text style={styles.cardSubtitle}>
                          Live multi-device Supabase sync
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>

                  {/* Feature Tile 2: UPI & QR Code Setup */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('upi_setup')}
                    style={[styles.elevatedDarkCard, isTablet && styles.tabletHubCard]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cardIconBadge}>
                        <Smartphone size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>UPI & QR Code Setup</Text>
                        <Text style={styles.cardSubtitle}>
                          Manage UPI ID & dynamic QR
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>

                  {/* Feature Tile 2: Dish Tally */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('dish_tally')}
                    style={[styles.elevatedDarkCard, isTablet && styles.tabletHubCard]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cardIconBadge}>
                        <UtensilsCrossed size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>Dish Tally</Text>
                        <Text style={styles.cardSubtitle}>
                          Shift item counts & quantities sold
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>

                  {/* Feature Tile 4: Menu Management */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('menu_manage')}
                    style={[styles.elevatedDarkCard, isTablet && styles.tabletHubCard]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cardIconBadge}>
                        <UtensilsCrossed size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>Menu Management</Text>
                        <Text style={styles.cardSubtitle}>
                          View, edit prices, or toggle availability
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>

                  {/* Feature Tile 5: Order History */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('all_orders')}
                    style={[styles.elevatedDarkCard, isTablet && styles.tabletHubCard]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cardIconBadge}>
                        <History size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>Order History</Text>
                        <Text style={styles.cardSubtitle}>
                          Full shift history, dates & receipts
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>

                  {/* Feature Tile 6: Customer Directory */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('customer_directory')}
                    style={[styles.elevatedDarkCard, isTablet && styles.tabletHubCard]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cardIconBadge}>
                        <Users size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>Customer Directory</Text>
                        <Text style={styles.cardSubtitle}>
                          Sync contact data
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>

                  {/* Feature Tile 7: Export Report */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('export')}
                    style={[styles.elevatedDarkCard, isTablet && styles.tabletHubCard]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cardIconBadge}>
                        <FileSpreadsheet size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>Export Report</Text>
                        <Text style={styles.cardSubtitle}>
                          Download order history PDF & CSV
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>

                  {/* Feature Tile 8: Printer Settings */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('printer_settings')}
                    style={[styles.elevatedDarkCard, isTablet && styles.tabletHubCard]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cardIconBadge}>
                        <Printer size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>Printer Settings</Text>
                        <Text style={styles.cardSubtitle}>
                          Paper width & RawBT setup
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>

                  {/* Feature Tile 8: Notification Channel */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => navigateTo('notification_settings')}
                    style={[styles.elevatedDarkCard, isTablet && styles.tabletHubCard]}
                  >
                    <View style={styles.cardLeftContent}>
                      <View style={styles.cardIconBadge}>
                        <MessageSquare size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                      </View>

                      <View style={styles.cardTextGroup}>
                        <Text style={styles.cardMainTitle}>Notification Channel</Text>
                        <Text style={styles.cardSubtitle}>
                          {notifyChannel === 'whatsapp_business'
                            ? 'WhatsApp Business'
                            : notifyChannel === 'whatsapp'
                              ? 'Standard WhatsApp'
                              : 'SMS (Offline Text Messaging)'}
                        </Text>
                      </View>
                    </View>

                    <ChevronRight size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ========================================================= */}
            {/* VIEW: DISH TALLY SUB-SCREEN                                */}
            {/* ========================================================= */}
            {currentView === 'dish_tally' && (
              <DishTallyView
                orders={orders}
                selectedDateKey={dishTallyDateKey}
                onChangeSelectedDateKey={setDishTallyDateKey}
              />
            )}

            {/* ========================================================= */}
            {/* Menu Management renders as a top-level virtualized FlatList above */}

            {/* ========================================================= */}
            {/* VIEW 4: EXPORT REPORTS SUB-SCREEN                         */}
            {/* ========================================================= */}
            {currentView === 'export' && (
              <ExportReportView
                colors={colors}
                styles={styles}
                rangeOption={rangeOption}
                onSelectRange={setRangeOption}
                customStart={customStart}
                customEnd={customEnd}
                onOpenDatePicker={(target) => {
                  setDatePickerTarget(target);
                  setIsDatePickerOpen(true);
                }}
                exportPreviewCount={exportPreviewCount}
                isExportingPdf={isExportingPdf}
                isExportingCsv={isExportingCsv}
                onExportPdf={handleExportPdf}
                onExportCsv={handleExportCsv}
              />
            )}

            {/* ========================================================= */}
            {/* VIEW 5: UPI & QR PAYMENT SETUP SUB-SCREEN                 */}
            {/* ========================================================= */}
            {currentView === 'upi_setup' && (
              <UpiSetupView
                colors={colors}
                styles={styles}
                merchantName={merchantName}
                onChangeMerchantName={setMerchantName}
                upiId={upiId}
                onChangeUpiId={setUpiId}
                isUpiSaved={isUpiSaved}
                onSaveUpiConfig={handleSaveUpiConfig}
              />
            )}

            {/* ========================================================= */}
            {/* VIEW 6: PRINTER SETTINGS SUB-SCREEN                       */}
            {/* ========================================================= */}
            {currentView === 'printer_settings' && (
              <PrinterSettingsView
                colors={colors}
                styles={styles}
                paperWidth={paperWidth}
                onSelectPaperWidth={handleSelectPaperWidth}
                autoPrintKot={autoPrintKot}
                onToggleAutoPrint={handleToggleAutoPrint}
              />
            )}

            {/* ========================================================= */}
            {/* VIEW 7: NOTIFICATION SETTINGS SUB-SCREEN                  */}
            {/* ========================================================= */}
            {currentView === 'notification_settings' && (
              <NotificationSettingsView
                colors={colors}
                styles={styles}
                notifyChannel={notifyChannel}
                onSelectNotificationChannel={handleSelectNotificationChannel}
              />
            )}

            {/* ========================================================= */}
            {/* VIEW 8: CLOUD SYNC SUB-SCREEN (SUPABASE)                  */}
            {/* ========================================================= */}
            {currentView === 'cloud_sync' && (
              <CloudSyncScreen
                supabaseStatus={supabaseStatus}
                isSyncingSupabase={isSyncingSupabase}
                supabaseSyncMessage={supabaseSyncMessage}
                onSyncAndMigrateSupabase={handleSyncAndMigrateSupabase}
                orderCount={orders.length}
                menuItemCount={menuItems.length}
              />
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>

      {/* Unified Add / Edit Dish Modal */}
      <Modal
        visible={dishModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => {
          setDishModalVisible(false);
          setEditingDish(null);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardAvoider}
        >
          <View style={[styles.modalBackdrop, isTablet && styles.tabletModalBackdrop]}>
            <View style={[styles.modalCard, isTablet && styles.tabletDishModalCard]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {editingDish ? 'Edit Dish' : 'Add New Dish'}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setDishModalVisible(false);
                    setEditingDish(null);
                  }}
                >
                  <X size={20} color={colors.primaryAccentText} />
                </TouchableOpacity>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {/* Dish Name */}
                <Text style={styles.fieldLabel}>Dish Name *</Text>
                <TextInput
                  style={styles.textInputHeightMatched}
                  placeholder="e.g. Schezwan Crispy Tofu Wok"
                  placeholderTextColor={colors.textSecondary}
                  value={dishName}
                  onChangeText={setDishName}
                />

                {/* Price & Veg Toggle Row */}
                <View style={styles.rowTwoCols}>
                  <View style={styles.colFlex}>
                    <Text style={styles.fieldLabel}>Price (₹) *</Text>
                    <TextInput
                      style={styles.textInputHeightMatched}
                      placeholder="250"
                      placeholderTextColor={colors.textSecondary}
                      value={dishPrice}
                      onChangeText={setDishPrice}
                      keyboardType="numeric"
                    />
                  </View>

                  <View style={styles.colFlex}>
                    <Text style={styles.fieldLabel}>Food Classification *</Text>
                    <View style={styles.vegToggleRow}>
                      <TouchableOpacity
                        onPress={() => setDishIsVeg(true)}
                        style={[styles.vegOptionBtn, dishIsVeg && styles.vegOptionBtnActive]}
                      >
                        <VegBadge isVeg={true} size={12} />
                        <Text style={[styles.vegOptionText, dishIsVeg && styles.vegOptionTextActive]}>
                          Veg
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => setDishIsVeg(false)}
                        style={[styles.vegOptionBtn, !dishIsVeg && styles.nonVegOptionBtnActive]}
                      >
                        <VegBadge isVeg={false} size={12} />
                        <Text style={[styles.vegOptionText, !dishIsVeg && styles.nonVegOptionTextActive]}>
                          Non-Veg
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>

                {/* Category Selector Chips + Custom Category */}
                <Text style={styles.fieldLabel}>Category *</Text>
                <View style={styles.categoryPillsGroup}>
                  {dynamicCategories.map((cat) => {
                    const isSelected = dishCategory.toLowerCase() === cat.toLowerCase() && !dishCustomCategory;
                    return (
                      <TouchableOpacity
                        key={cat}
                        onPress={() => {
                          setDishCategory(cat);
                          setDishCustomCategory('');
                        }}
                        style={[styles.catChip, isSelected && styles.catChipSelected]}
                      >
                        <Text style={[styles.catChipText, isSelected && styles.catChipTextSelected]}>
                          {cat}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    onPress={() => {
                      setDishCategory('Custom');
                    }}
                    style={[
                      styles.catChip,
                      (dishCategory === 'Custom' || Boolean(dishCustomCategory.trim())) && styles.catChipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        (dishCategory === 'Custom' || Boolean(dishCustomCategory.trim())) && styles.catChipTextSelected,
                      ]}
                    >
                      + Custom
                    </Text>
                  </TouchableOpacity>
                </View>

                {(dishCategory === 'Custom' || Boolean(dishCustomCategory.trim())) && (
                  <TextInput
                    style={[styles.textInputHeightMatched, { marginTop: 6 }]}
                    placeholder="Type custom category (e.g. Dim Sum)..."
                    placeholderTextColor={colors.textSecondary}
                    value={dishCustomCategory}
                    onChangeText={setDishCustomCategory}
                    autoFocus={dishCategory === 'Custom' && !dishCustomCategory}
                  />
                )}

                {/* Description */}
                <Text style={styles.fieldLabel}>Description</Text>
                <TextInput
                  style={[styles.textInput, styles.multilineInput]}
                  placeholder="Key ingredients, flavor profile, and cooking style..."
                  placeholderTextColor={colors.textSecondary}
                  value={dishDescription}
                  onChangeText={setDishDescription}
                  multiline
                  numberOfLines={2}
                />

                {/* Thumbnail Image URL */}
                <Text style={styles.fieldLabel}>Image URL</Text>
                <TextInput
                  style={styles.textInputHeightMatched}
                  placeholder="https://images.unsplash.com/..."
                  placeholderTextColor={colors.textSecondary}
                  value={dishImageUrl}
                  onChangeText={setDishImageUrl}
                  autoCapitalize="none"
                />

                {/* Availability 3-Way Segmented Selector */}
                <Text style={styles.fieldLabel}>Availability</Text>
                <View style={styles.availabilitySegmentedBar}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setDishAvailabilityStatus('available')}
                    style={[
                      styles.availabilitySegmentBtn,
                      styles.modalAvailabilitySegmentBtn,
                      dishAvailabilityStatus === 'available' &&
                        styles.availabilitySegmentAvailableActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.availabilitySegmentText,
                        dishAvailabilityStatus === 'available' &&
                          styles.availabilitySegmentTextActive,
                      ]}
                    >
                      Available
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setDishAvailabilityStatus('sold_out')}
                    style={[
                      styles.availabilitySegmentBtn,
                      styles.modalAvailabilitySegmentBtn,
                      dishAvailabilityStatus === 'sold_out' &&
                        styles.availabilitySegmentSoldOutActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.availabilitySegmentText,
                        dishAvailabilityStatus === 'sold_out' &&
                          styles.availabilitySegmentTextActive,
                      ]}
                    >
                      Sold Out
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setDishAvailabilityStatus('off_menu')}
                    style={[
                      styles.availabilitySegmentBtn,
                      styles.modalAvailabilitySegmentBtn,
                      dishAvailabilityStatus === 'off_menu' &&
                        styles.availabilitySegmentOffMenuActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.availabilitySegmentText,
                        dishAvailabilityStatus === 'off_menu' &&
                          styles.availabilitySegmentTextActive,
                      ]}
                    >
                      Off Menu
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Submit Button */}
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={handleSaveDish}
                  disabled={isSubmittingDish}
                  style={[
                    styles.primaryActionBtn,
                    { marginTop: SPACING.lg },
                    isSubmittingDish && styles.btnDisabled,
                  ]}
                >
                  <CheckCircle2 size={18} color={colors.onPrimary} />
                  <Text style={styles.primaryActionBtnText}>
                    {isSubmittingDish
                      ? 'Saving...'
                      : editingDish
                        ? 'Save Dish Changes'
                        : 'Publish Dish to Menu'}
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      {/* Custom Date / Range Modal for Order History */}
      <Modal
        visible={isHistoryCustomModalOpen}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setIsHistoryCustomModalOpen(false)}
      >
        <View style={[styles.modalBackdrop, isTablet && styles.tabletModalBackdrop]}>
          <View style={[styles.modalCard, isTablet && styles.tabletDishModalCard]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Custom Date Range</Text>
              <TouchableOpacity onPress={() => setIsHistoryCustomModalOpen(false)}>
                <X size={20} color={colors.primaryAccentText} />
              </TouchableOpacity>
            </View>

            <Text style={styles.exportDesc}>
              Pick a single date (same From &amp; To) or an inclusive date range to view orders.
            </Text>

            <View style={styles.rowTwoCols}>
              <View style={styles.colFlex}>
                <Text style={styles.fieldLabel}>From Date</Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => {
                    setDatePickerTarget('history_from');
                    setIsDatePickerOpen(true);
                  }}
                  style={styles.datePickerTriggerBtn}
                >
                  <CalendarIcon size={15} color={colors.warningText} />
                  <Text style={styles.datePickerTriggerText}>
                    {formatDateClean(draftHistoryFrom)}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.colFlex}>
                <Text style={styles.fieldLabel}>To Date</Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => {
                    setDatePickerTarget('history_to');
                    setIsDatePickerOpen(true);
                  }}
                  style={styles.datePickerTriggerBtn}
                >
                  <CalendarIcon size={15} color={colors.warningText} />
                  <Text style={styles.datePickerTriggerText}>
                    {formatDateClean(draftHistoryTo)}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={[styles.exportActionButtonsRow, { marginTop: SPACING.lg }]}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  const today = formatDateYYYYMMDD(new Date());
                  setHistoryRangeFrom(today);
                  setHistoryRangeTo(today);
                  setDraftHistoryFrom(today);
                  setDraftHistoryTo(today);
                  setHistoryDateFilter('today');
                  setIsHistoryCustomModalOpen(false);
                }}
                style={styles.secondaryCsvExportBtn}
              >
                <Text style={styles.secondaryCsvExportBtnText}>Clear</Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  const startKey =
                    draftHistoryFrom <= draftHistoryTo ? draftHistoryFrom : draftHistoryTo;
                  const endKey =
                    draftHistoryFrom <= draftHistoryTo ? draftHistoryTo : draftHistoryFrom;
                  setHistoryRangeFrom(startKey);
                  setHistoryRangeTo(endKey);
                  setHistoryDateFilter('custom');
                  setIsHistoryCustomModalOpen(false);
                }}
                style={styles.primaryPdfExportBtn}
              >
                <Check size={16} color={colors.onPrimary} strokeWidth={2.4} />
                <Text style={styles.primaryPdfExportBtnText}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Date Picker Modal for Custom Range & Order History */}
      <DatePickerModal
        visible={isDatePickerOpen}
        title={
          datePickerTarget === 'start'
            ? 'Select Start Date'
            : datePickerTarget === 'end'
              ? 'Select End Date'
              : datePickerTarget === 'history_from'
                ? 'Select From Date'
                : 'Select To Date'
        }
        initialDate={
          datePickerTarget === 'start'
            ? customStart
            : datePickerTarget === 'end'
              ? customEnd
              : datePickerTarget === 'history_from'
                ? draftHistoryFrom
                : draftHistoryTo
        }
        onSelectDate={(selectedYYYYMMDD) => {
          if (datePickerTarget === 'start') {
            setCustomStart(selectedYYYYMMDD);
          } else if (datePickerTarget === 'end') {
            setCustomEnd(selectedYYYYMMDD);
          } else if (datePickerTarget === 'history_from') {
            setDraftHistoryFrom(selectedYYYYMMDD);
            if (selectedYYYYMMDD > draftHistoryTo) {
              setDraftHistoryTo(selectedYYYYMMDD);
            }
          } else {
            setDraftHistoryTo(selectedYYYYMMDD);
            if (selectedYYYYMMDD < draftHistoryFrom) {
              setDraftHistoryFrom(selectedYYYYMMDD);
            }
          }
        }}
        onClose={() => setIsDatePickerOpen(false)}
      />

      {/* Re-print Station KOT / Customer Receipt Modal */}
      <PrintOrderModal
        visible={!!selectedOrderForPrint}
        order={selectedOrderForPrint}
        onClose={() => setSelectedOrderForPrint(null)}
        onOrderUpdated={(updatedOrders) => {
          setOrders(updatedOrders);
        }}
      />

      {/* Universal Kōji Confirmation / Notice Modal */}
      {confirmModal && (
        <KojiConfirmModal
          {...confirmModal}
          onClose={() => {
            confirmModal.onClose?.();
            setConfirmModal(null);
          }}
        />
      )}
    </View>
  );
};
