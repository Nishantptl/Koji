import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { AlertCircle, Check, MessageSquare } from 'lucide-react-native';
import { NotificationChannel } from '../../services/whatsappService';
import { ThemeColors } from '../../theme/colors';
import { AdminStyles } from './adminStyles';

interface NotificationSettingsViewProps {
  colors: ThemeColors;
  styles: AdminStyles;
  notifyChannel: NotificationChannel;
  onSelectNotificationChannel: (channel: NotificationChannel) => void;
}

export const NotificationSettingsView: React.FC<NotificationSettingsViewProps> = ({
  colors,
  styles,
  notifyChannel,
  onSelectNotificationChannel,
}) => {
  return (
    <View style={styles.subviewCardContainer}>
      <View style={styles.upiConfigCard}>
        <View style={styles.upiCardHeader}>
          <View style={styles.cardIconBadge}>
            <MessageSquare size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
          </View>
          <View style={styles.upiCardHeaderTextGroup}>
            <Text style={styles.cardMainTitle}>Customer Notifications</Text>
            <Text style={styles.cardSubtitle}>
              Configure how order ready & pickup alerts are dispatched
            </Text>
          </View>
        </View>

        <View style={styles.printerSettingsBody}>
          {/* Section 1: Default Notification Channel Selector */}
          <View style={styles.printerSettingSection}>
            <Text style={styles.printerSectionLabel}>DEFAULT DISPATCH CHANNEL</Text>
            <Text style={styles.printerSectionSub}>
              Select your preferred app for sending customer order alerts:
            </Text>

            <View style={styles.paperWidthOptionsRow}>
              {/* Option 1: WhatsApp Business */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => onSelectNotificationChannel('whatsapp_business')}
                style={[
                  styles.paperWidthOptionCard,
                  notifyChannel === 'whatsapp_business' && styles.paperWidthOptionCardActive,
                ]}
              >
                <View style={styles.paperWidthCardTop}>
                  <Text
                    style={[
                      styles.paperWidthOptionTitle,
                      notifyChannel === 'whatsapp_business' && styles.paperWidthOptionTitleActive,
                    ]}
                  >
                    WhatsApp Business
                  </Text>
                  <View style={styles.paperWidthDefaultBadge}>
                    <Text style={styles.paperWidthDefaultBadgeText}>Recommended</Text>
                  </View>
                </View>
                <Text
                  style={[
                    styles.paperWidthOptionDesc,
                    notifyChannel === 'whatsapp_business' && styles.paperWidthOptionDescActive,
                  ]}
                >
                  Direct Android Intent launch via com.whatsapp.w4b • Bypasses system app chooser for fast single-tap customer messaging on the cart device.
                </Text>
                {notifyChannel === 'whatsapp_business' && (
                  <View style={styles.paperWidthCheckCircle}>
                    <Check size={14} color={colors.onPrimary} strokeWidth={2.6} />
                  </View>
                )}
              </TouchableOpacity>

              {/* Option 2: Standard WhatsApp */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => onSelectNotificationChannel('whatsapp')}
                style={[
                  styles.paperWidthOptionCard,
                  notifyChannel === 'whatsapp' && styles.paperWidthOptionCardActive,
                ]}
              >
                <View style={styles.paperWidthCardTop}>
                  <Text
                    style={[
                      styles.paperWidthOptionTitle,
                      notifyChannel === 'whatsapp' && styles.paperWidthOptionTitleActive,
                    ]}
                  >
                    Standard WhatsApp
                  </Text>
                </View>
                <Text
                  style={[
                    styles.paperWidthOptionDesc,
                    notifyChannel === 'whatsapp' && styles.paperWidthOptionDescActive,
                  ]}
                >
                  Direct Android Intent launch via com.whatsapp • For operators using regular personal WhatsApp on the tablet or phone.
                </Text>
                {notifyChannel === 'whatsapp' && (
                  <View style={styles.paperWidthCheckCircle}>
                    <Check size={14} color={colors.onPrimary} strokeWidth={2.6} />
                  </View>
                )}
              </TouchableOpacity>

              {/* Option 3: SMS (Offline) */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => onSelectNotificationChannel('sms')}
                style={[
                  styles.paperWidthOptionCard,
                  notifyChannel === 'sms' && styles.paperWidthOptionCardActive,
                ]}
              >
                <View style={styles.paperWidthCardTop}>
                  <Text
                    style={[
                      styles.paperWidthOptionTitle,
                      notifyChannel === 'sms' && styles.paperWidthOptionTitleActive,
                    ]}
                  >
                    SMS (Offline Text)
                  </Text>
                  <View style={[styles.paperWidthDefaultBadge, { backgroundColor: colors.chipBg }]}>
                    <Text style={[styles.paperWidthDefaultBadgeText, { color: colors.textSecondary }]}>
                      No Internet
                    </Text>
                  </View>
                </View>
                <Text
                  style={[
                    styles.paperWidthOptionDesc,
                    notifyChannel === 'sms' && styles.paperWidthOptionDescActive,
                  ]}
                >
                  Opens device SMS messenger with pre-composed order pickup text • Works offline without data connectivity.
                </Text>
                {notifyChannel === 'sms' && (
                  <View style={styles.paperWidthCheckCircle}>
                    <Check size={14} color={colors.onPrimary} strokeWidth={2.6} />
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Section 2: Fallback Assurance Helper Box */}
          <View style={styles.rawbtHelperBox}>
            <View style={styles.rawbtHelperHeader}>
              <AlertCircle size={16} color={colors.primaryAccentText} />
              <Text style={styles.rawbtHelperTitle}>Automatic Fallback Protection</Text>
            </View>
            <Text style={styles.rawbtHelperText}>
              If WhatsApp Business is not installed or unreachable, Kōji automatically falls back to Standard WhatsApp, and offers an instant one-tap SMS alert so no customer is ever missed.
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
};
