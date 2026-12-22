import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  Clock,
  AlertCircle,
  CheckCircle2,
  Info,
} from 'lucide-react-native';
import { SupabaseSyncStatus } from '../types';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { COLORS, FONTS, SPACING } from '../constants/theme';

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

const StatusBanner: React.FC<{ banner: CloudSyncStatusBanner }> = ({ banner }) => (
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
      <AlertCircle size={15} color={COLORS.danger} strokeWidth={2.2} />
    ) : banner.type === 'success' ? (
      <CheckCircle2 size={15} color={COLORS.forestGreen} strokeWidth={2.2} />
    ) : (
      <Info size={15} color={COLORS.forestGreen} strokeWidth={2.2} />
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

  return (
    <View style={[styles.container, isTablet && styles.tabletConstrained]}>
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.sectionTitleGroup}>
            <View style={styles.iconBadge}>
              {supabaseStatus.isConnected ? (
                <Wifi size={20} color="#11381E" strokeWidth={2.2} />
              ) : (
                <WifiOff size={20} color="#11381E" strokeWidth={2.2} />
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
            <Clock size={13} color={COLORS.forestGreen} strokeWidth={2.2} />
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
            <ActivityIndicator size="small" color={COLORS.white} />
          ) : (
            <RefreshCw size={17} color={COLORS.white} strokeWidth={2.3} />
          )}
          <Text style={styles.primaryForestBtnText}>
            {isSyncingSupabase
              ? 'Syncing & Migrating...'
              : 'Sync & Migrate Existing Data'}
          </Text>
        </TouchableOpacity>

        {supabaseSyncMessage && <StatusBanner banner={supabaseSyncMessage} />}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: SPACING.md,
  },
  tabletConstrained: {
    maxWidth: 960,
    width: '100%',
    alignSelf: 'center',
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(140, 158, 145, 0.3)',
    padding: 16,
    gap: 12,
    shadowColor: COLORS.forestGreen,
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
    backgroundColor: '#EEF3EE',
    borderWidth: 1,
    borderColor: 'rgba(140, 158, 145, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleTextGroup: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 16,
    color: COLORS.forestGreen,
    ...FONTS.bold,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: COLORS.slate,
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
    backgroundColor: COLORS.successTint,
    borderColor: COLORS.success,
  },
  statusPillOffline: {
    backgroundColor: COLORS.amberTint,
    borderColor: COLORS.amber,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusDotLive: {
    backgroundColor: COLORS.success,
  },
  statusDotOffline: {
    backgroundColor: COLORS.amber,
  },
  statusPillText: {
    fontSize: 11.5,
    ...FONTS.bold,
  },
  statusPillTextLive: {
    color: COLORS.forestGreen,
  },
  statusPillTextOffline: {
    color: '#9A5B13',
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
    color: COLORS.slate,
    ...FONTS.semibold,
  },
  metaValue: {
    fontSize: 12.5,
    color: COLORS.forestGreen,
    ...FONTS.bold,
  },
  countsPill: {
    backgroundColor: COLORS.sage,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  countsText: {
    fontSize: 11.5,
    color: COLORS.forestGreen,
    ...FONTS.bold,
  },
  primaryForestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#11381E',
    borderRadius: 12,
    height: 46,
    paddingHorizontal: 14,
  },
  primaryForestBtnText: {
    fontSize: 13.5,
    color: COLORS.white,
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
    backgroundColor: COLORS.sage,
    borderColor: COLORS.border,
  },
  statusBannerSuccess: {
    backgroundColor: COLORS.successTint,
    borderColor: COLORS.success,
  },
  statusBannerError: {
    backgroundColor: COLORS.dangerTint,
    borderColor: COLORS.danger,
  },
  statusBannerText: {
    flex: 1,
    fontSize: 12,
    ...FONTS.semibold,
    lineHeight: 17,
  },
  statusTextInfo: {
    color: COLORS.forestGreen,
  },
  statusTextSuccess: {
    color: COLORS.forestGreen,
  },
  statusTextError: {
    color: COLORS.danger,
  },
});
