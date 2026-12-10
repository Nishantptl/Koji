import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  Cloud,
  CloudUpload,
  CloudDownload,
  Clock,
  LogIn,
  LogOut,
  AlertCircle,
  CheckCircle2,
  Info,
} from 'lucide-react-native';
import { GoogleBackupAccount, SupabaseSyncStatus } from '../types';
import { formatBackupTimestamp } from '../services/googleDriveBackupService';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { COLORS, FONTS, SPACING } from '../constants/theme';

export interface CloudSyncStatusBanner {
  type: 'info' | 'success' | 'error';
  text: string;
}

interface CloudSyncBackupScreenProps {
  supabaseStatus: SupabaseSyncStatus;
  isSyncingSupabase: boolean;
  supabaseSyncMessage: CloudSyncStatusBanner | null;
  onSyncAndMigrateSupabase: () => void;
  orderCount: number;
  menuItemCount: number;
  googleAccount: GoogleBackupAccount | null;
  lastCloudBackupAt: string | null;
  autoBackupEnabled: boolean;
  isConnectingGoogle: boolean;
  isBackingUpCloud: boolean;
  isCheckingRestore: boolean;
  backupStatusMessage: CloudSyncStatusBanner | null;
  onConnectGoogle: () => void;
  onDisconnectGoogle: () => void;
  onToggleAutoBackup: () => void;
  onBackupNow: () => void;
  onCheckAndRestore: () => void;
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

export const CloudSyncBackupScreen: React.FC<CloudSyncBackupScreenProps> = ({
  supabaseStatus,
  isSyncingSupabase,
  supabaseSyncMessage,
  onSyncAndMigrateSupabase,
  orderCount,
  menuItemCount,
  googleAccount,
  lastCloudBackupAt,
  autoBackupEnabled,
  isConnectingGoogle,
  isBackingUpCloud,
  isCheckingRestore,
  backupStatusMessage,
  onConnectGoogle,
  onDisconnectGoogle,
  onToggleAutoBackup,
  onBackupNow,
  onCheckAndRestore,
}) => {
  const { isTablet } = useResponsiveLayout();

  return (
    <View style={[styles.container, isTablet && styles.tabletConstrained]}>
      {/* ======================================================= */}
      {/* SECTION 1: LIVE CLOUD SYNC (SUPABASE)                   */}
      {/* ======================================================= */}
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
              {supabaseStatus.lastSyncedAt
                ? formatBackupTimestamp(supabaseStatus.lastSyncedAt)
                : 'Not synced yet'}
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

      {/* ======================================================= */}
      {/* SECTION 2: GOOGLE DRIVE SNAPSHOT BACKUP                 */}
      {/* ======================================================= */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.sectionTitleGroup}>
            {googleAccount?.photo ? (
              <Image
                source={{ uri: googleAccount.photo }}
                style={styles.googleAvatar}
              />
            ) : (
              <View style={styles.iconBadge}>
                {googleAccount ? (
                  <Text style={styles.avatarInitials}>
                    {(googleAccount.name || googleAccount.email).charAt(0).toUpperCase()}
                  </Text>
                ) : (
                  <Cloud size={20} color="#11381E" strokeWidth={2.2} />
                )}
              </View>
            )}

            <View style={styles.titleTextGroup}>
              <Text style={styles.sectionTitle}>Google Drive Snapshot Backup</Text>
              <Text style={styles.sectionSubtitle} numberOfLines={1}>
                {googleAccount ? googleAccount.email : 'Not connected'}
              </Text>
            </View>
          </View>

          {googleAccount && (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onDisconnectGoogle}
              style={styles.disconnectChip}
            >
              <LogOut size={13} color={COLORS.danger} strokeWidth={2.2} />
              <Text style={styles.disconnectChipText}>Disconnect</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.metaChip}>
          <Clock size={13} color={COLORS.forestGreen} strokeWidth={2.2} />
          <Text style={styles.metaLabel}>Last Drive Backup:</Text>
          <Text style={styles.metaValue}>
            {formatBackupTimestamp(lastCloudBackupAt)}
          </Text>
        </View>

        {!googleAccount && (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onConnectGoogle}
            disabled={isConnectingGoogle}
            style={[styles.primaryForestBtn, isConnectingGoogle && styles.btnDisabled]}
          >
            {isConnectingGoogle ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <LogIn size={16} color={COLORS.white} strokeWidth={2.4} />
            )}
            <Text style={styles.primaryForestBtnText}>
              {isConnectingGoogle ? 'Connecting...' : 'Connect Google Account'}
            </Text>
          </TouchableOpacity>
        )}

        <View style={styles.autoBackupRow}>
          <Text style={styles.autoBackupLabel}>Auto Daily Backup</Text>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onToggleAutoBackup}
            style={[
              styles.toggleTrack,
              autoBackupEnabled && styles.toggleTrackActive,
            ]}
          >
            <View
              style={[
                styles.toggleThumb,
                autoBackupEnabled && styles.toggleThumbActive,
              ]}
            />
          </TouchableOpacity>
        </View>

        <View style={styles.driveActionsRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onBackupNow}
            disabled={isBackingUpCloud || isCheckingRestore || !googleAccount}
            style={[
              styles.primaryForestBtn,
              styles.driveActionFlex,
              (isBackingUpCloud || isCheckingRestore || !googleAccount) &&
                styles.btnDisabled,
            ]}
          >
            {isBackingUpCloud ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <CloudUpload size={17} color={COLORS.white} strokeWidth={2.3} />
            )}
            <Text style={styles.primaryForestBtnText}>
              {isBackingUpCloud ? 'Backing Up...' : 'Back Up Now'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onCheckAndRestore}
            disabled={isCheckingRestore || isBackingUpCloud}
            style={[
              styles.secondaryOutlineBtn,
              styles.driveActionFlex,
              (isCheckingRestore || isBackingUpCloud) && styles.btnDisabled,
            ]}
          >
            {isCheckingRestore ? (
              <ActivityIndicator size="small" color={COLORS.forestGreen} />
            ) : (
              <CloudDownload size={17} color={COLORS.forestGreen} strokeWidth={2.3} />
            )}
            <Text style={styles.secondaryOutlineBtnText}>
              {isCheckingRestore ? 'Checking...' : 'Check & Restore'}
            </Text>
          </TouchableOpacity>
        </View>

        {backupStatusMessage && <StatusBanner banner={backupStatusMessage} />}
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
  googleAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  avatarInitials: {
    fontSize: 17,
    color: COLORS.forestGreen,
    ...FONTS.heavy,
  },
  titleTextGroup: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 15.5,
    color: COLORS.forestGreen,
    ...FONTS.heavy,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: COLORS.textMuted,
    ...FONTS.medium,
    marginTop: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusPillLive: {
    backgroundColor: COLORS.successTint,
    borderColor: '#A7F3D0',
  },
  statusPillOffline: {
    backgroundColor: COLORS.amberTint,
    borderColor: '#F3C88E',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusDotLive: {
    backgroundColor: '#16A34A',
  },
  statusDotOffline: {
    backgroundColor: '#D78B30',
  },
  statusPillText: {
    fontSize: 11.5,
    ...FONTS.bold,
  },
  statusPillTextLive: {
    color: COLORS.forestGreen,
  },
  statusPillTextOffline: {
    color: '#B45309',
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
    color: COLORS.textMuted,
    ...FONTS.semibold,
  },
  metaValue: {
    fontSize: 12.5,
    color: COLORS.forestGreen,
    ...FONTS.heavy,
  },
  countsPill: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  countsText: {
    fontSize: 11.5,
    color: COLORS.forestGreen,
    ...FONTS.bold,
  },
  primaryForestBtn: {
    backgroundColor: '#11381E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 44,
    borderRadius: 12,
  },
  primaryForestBtnText: {
    fontSize: 13.5,
    color: COLORS.white,
    ...FONTS.bold,
  },
  secondaryOutlineBtn: {
    backgroundColor: COLORS.white,
    borderWidth: 1.4,
    borderColor: COLORS.forestGreen,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    borderRadius: 12,
  },
  secondaryOutlineBtnText: {
    fontSize: 13.5,
    color: COLORS.forestGreen,
    ...FONTS.bold,
  },
  driveActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  driveActionFlex: {
    flex: 1,
  },
  disconnectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  disconnectChipText: {
    fontSize: 12,
    color: COLORS.danger,
    ...FONTS.bold,
  },
  autoBackupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  autoBackupLabel: {
    fontSize: 13.5,
    color: COLORS.forestGreen,
    ...FONTS.semibold,
  },
  toggleTrack: {
    width: 46,
    height: 26,
    borderRadius: 13,
    backgroundColor: COLORS.border,
    padding: 3,
    justifyContent: 'center',
  },
  toggleTrackActive: {
    backgroundColor: COLORS.forestGreen,
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.white,
  },
  toggleThumbActive: {
    alignSelf: 'flex-end',
  },
  btnDisabled: {
    opacity: 0.55,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
  },
  statusBannerError: {
    backgroundColor: COLORS.dangerTint,
    borderColor: '#FECACA',
  },
  statusBannerSuccess: {
    backgroundColor: COLORS.successTint,
    borderColor: '#A7F3D0',
  },
  statusBannerInfo: {
    backgroundColor: COLORS.white,
    borderColor: COLORS.border,
  },
  statusBannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    ...FONTS.medium,
  },
  statusTextError: {
    color: COLORS.danger,
  },
  statusTextSuccess: {
    color: '#065F46',
  },
  statusTextInfo: {
    color: COLORS.forestGreen,
  },
});
