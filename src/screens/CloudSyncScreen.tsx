import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  Clock,
  AlertCircle,
  CheckCircle2,
  Info,
  LogOut,
} from 'lucide-react-native';
import { supabase } from '../services/supabaseClient';
import { flushPendingOrdersPersist } from '../services/storage';
import { SupabaseSyncStatus } from '../types';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

export interface CloudSyncStatusBanner {
  type: 'info' | 'success' | 'error';
  text: string;
}

interface CloudSyncScreenProps {
  supabaseStatus: SupabaseSyncStatus;
  isSyncingSupabase: boolean;
  supabaseSyncMessage: CloudSyncStatusBanner | null;
  onSyncAndMigrateSupabase: () => void;
  orderCount: number;
  menuItemCount: number;
}

function formatSyncTimestamp(isoTimestamp: string | null): string {
  if (!isoTimestamp) return 'Not synced yet';
  try {
    const date = new Date(isoTimestamp);
    if (isNaN(date.getTime())) return 'Not synced yet';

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
    return 'Not synced yet';
  }
}

const StatusBanner: React.FC<{
  banner: CloudSyncStatusBanner;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}> = ({ banner, colors, styles }) => (
  <View
    style={[
      styles.statusBanner,
      banner.type === 'error'
        ? styles.statusBannerError
        : banner.type === 'success'
          ? styles.statusBannerSuccess
          : styles.statusBannerInfo,
    ]}
  >
    {banner.type === 'error' ? (
      <AlertCircle size={15} color={colors.danger} strokeWidth={2.2} />
    ) : banner.type === 'success' ? (
      <CheckCircle2 size={15} color={colors.primaryAccentText} strokeWidth={2.2} />
    ) : (
      <Info size={15} color={colors.primaryAccentText} strokeWidth={2.2} />
    )}
    <Text
      style={[
        styles.statusBannerText,
        banner.type === 'error'
          ? styles.statusTextError
          : banner.type === 'success'
            ? styles.statusTextSuccess
            : styles.statusTextInfo,
      ]}
    >
      {banner.text}
    </Text>
  </View>
);

export const CloudSyncScreen: React.FC<CloudSyncScreenProps> = ({
  supabaseStatus,
  isSyncingSupabase,
  supabaseSyncMessage,
  onSyncAndMigrateSupabase,
  orderCount,
  menuItemCount,
}) => {
  const { isTablet } = useResponsiveLayout();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [staffEmail, setStaffEmail] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let isMounted = true;
    client.auth
      .getSession()
      .then(({ data }) => {
        if (isMounted) {
          setStaffEmail(data.session?.user?.email ?? null);
        }
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, []);

  const handleConfirmSignOut = () => {
    if (!supabase || isSigningOut) return;
    Alert.alert(
      'Sign Out',
      'Sign out of Kōji POS on this device? Make sure recent orders are synced while online before signing out.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: () => {
            setIsSigningOut(true);
            void flushPendingOrdersPersist()
              .catch(() => {})
              .then(() => supabase?.auth.signOut())
              .catch(() => {})
              .finally(() => setIsSigningOut(false));
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, isTablet && styles.tabletConstrained]}>
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.sectionTitleGroup}>
            <View style={styles.iconBadge}>
              {supabaseStatus.isConnected ? (
                <Wifi size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
              ) : (
                <WifiOff size={20} color={colors.primaryAccentText} strokeWidth={2.2} />
              )}
            </View>

            <View style={styles.titleTextGroup}>
              <Text style={styles.sectionTitle}>Live Cloud Sync (Supabase)</Text>
              <Text style={styles.sectionSubtitle}>
                Multi-device real-time order &amp; menu sync
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.statusPill,
              supabaseStatus.isConnected
                ? styles.statusPillLive
                : styles.statusPillOffline,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                supabaseStatus.isConnected
                  ? styles.statusDotLive
                  : styles.statusDotOffline,
              ]}
            />
            <Text
              style={[
                styles.statusPillText,
                supabaseStatus.isConnected
                  ? styles.statusPillTextLive
                  : styles.statusPillTextOffline,
              ]}
            >
              {supabaseStatus.isConnected ? 'Live Connected' : 'Offline / Local Only'}
            </Text>
          </View>
        </View>

        <View style={styles.metricsRow}>
          <View style={styles.metaChip}>
            <Clock size={13} color={colors.primaryAccentText} strokeWidth={2.2} />
            <Text style={styles.metaLabel}>Last Synced:</Text>
            <Text style={styles.metaValue}>
              {formatSyncTimestamp(supabaseStatus.lastSyncedAt)}
            </Text>
          </View>

          <View style={styles.countsPill}>
            <Text style={styles.countsText}>
              {orderCount} Orders • {menuItemCount} Dishes
              {supabaseStatus.pendingQueueCount > 0
                ? ` • ${supabaseStatus.pendingQueueCount} pending`
                : ''}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onSyncAndMigrateSupabase}
          disabled={isSyncingSupabase}
          style={[styles.primaryForestBtn, isSyncingSupabase && styles.btnDisabled]}
        >
          {isSyncingSupabase ? (
            <ActivityIndicator size="small" color={colors.onPrimary} />
          ) : (
            <RefreshCw size={17} color={colors.onPrimary} strokeWidth={2.3} />
          )}
          <Text style={styles.primaryForestBtnText}>
            {isSyncingSupabase
              ? 'Syncing & Migrating...'
              : 'Sync & Migrate Existing Data'}
          </Text>
        </TouchableOpacity>

        {supabaseSyncMessage && (
          <StatusBanner
            banner={supabaseSyncMessage}
            colors={colors}
            styles={styles}
          />
        )}
      </View>

      {supabase && (
        <View style={styles.authCard}>
          <View style={styles.authTextGroup}>
            <Text style={styles.authLabel}>Signed in as</Text>
            <Text style={styles.authEmail} numberOfLines={1}>
              {staffEmail || 'Authenticated Staff'}
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleConfirmSignOut}
            disabled={isSigningOut}
            style={[styles.signOutBtn, isSigningOut && styles.btnDisabled]}
            accessibilityRole="button"
            accessibilityLabel="Sign Out"
          >
            {isSigningOut ? (
              <ActivityIndicator size="small" color={colors.danger} />
            ) : (
              <>
                <LogOut size={15} color={colors.danger} strokeWidth={2.2} />
                <Text style={styles.signOutBtnText}>Sign Out</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      gap: SPACING.md,
    },
    tabletConstrained: {
      maxWidth: 960,
      width: '100%',
      alignSelf: 'center',
    },
    sectionCard: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 12,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.06,
      shadowRadius: 6,
      elevation: 2,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 10,
    },
    sectionTitleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flex: 1,
      minWidth: 200,
    },
    iconBadge: {
      width: 44,
      height: 44,
      borderRadius: 999,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    titleTextGroup: {
      flex: 1,
    },
    sectionTitle: {
      fontSize: 16,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    sectionSubtitle: {
      fontSize: 12,
      color: colors.textSecondary,
      ...FONTS.regular,
      marginTop: 2,
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 20,
      borderWidth: 1,
    },
    statusPillLive: {
      backgroundColor: colors.successBg,
      borderColor: colors.success,
    },
    statusPillOffline: {
      backgroundColor: colors.warningBg,
      borderColor: colors.warning,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    statusDotLive: {
      backgroundColor: colors.success,
    },
    statusDotOffline: {
      backgroundColor: colors.warning,
    },
    statusPillText: {
      fontSize: 11.5,
      ...FONTS.bold,
    },
    statusPillTextLive: {
      color: colors.primaryAccentText,
    },
    statusPillTextOffline: {
      color: colors.warningText,
    },
    metricsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
    },
    metaChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    metaLabel: {
      fontSize: 12,
      color: colors.textSecondary,
      ...FONTS.semibold,
    },
    metaValue: {
      fontSize: 12.5,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    countsPill: {
      backgroundColor: colors.chipBg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    countsText: {
      fontSize: 11.5,
      color: colors.primaryAccentText,
      ...FONTS.bold,
    },
    primaryForestBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      borderRadius: 12,
      height: 46,
      paddingHorizontal: 14,
    },
    primaryForestBtnText: {
      fontSize: 13.5,
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    btnDisabled: {
      opacity: 0.5,
    },
    statusBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 10,
      borderRadius: 10,
      borderWidth: 1,
    },
    statusBannerInfo: {
      backgroundColor: colors.chipBg,
      borderColor: colors.border,
    },
    statusBannerSuccess: {
      backgroundColor: colors.successBg,
      borderColor: colors.success,
    },
    statusBannerError: {
      backgroundColor: colors.dangerBg,
      borderColor: colors.danger,
    },
    statusBannerText: {
      flex: 1,
      fontSize: 12,
      ...FONTS.semibold,
      lineHeight: 17,
    },
    statusTextInfo: {
      color: colors.textPrimary,
    },
    statusTextSuccess: {
      color: colors.primaryAccentText,
    },
    statusTextError: {
      color: colors.danger,
    },
    authCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    authTextGroup: {
      flex: 1,
      gap: 2,
    },
    authLabel: {
      fontSize: 11,
      color: colors.textSecondary,
      ...FONTS.semibold,
    },
    authEmail: {
      fontSize: 13,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    signOutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.dangerBg,
    },
    signOutBtnText: {
      fontSize: 12.5,
      color: colors.danger,
      ...FONTS.bold,
    },
  });
