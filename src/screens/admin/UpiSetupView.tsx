import React from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { CheckCircle2, QrCode, Smartphone } from 'lucide-react-native';
import QRCode from 'react-native-qrcode-svg';
import { ThemeColors } from '../../theme/colors';
import { AdminStyles } from './adminStyles';

interface UpiSetupViewProps {
  colors: ThemeColors;
  styles: AdminStyles;
  merchantName: string;
  onChangeMerchantName: (val: string) => void;
  upiId: string;
  onChangeUpiId: (val: string) => void;
  isUpiSaved: boolean;
  onSaveUpiConfig: () => void;
}

export const UpiSetupView: React.FC<UpiSetupViewProps> = ({
  colors,
  styles,
  merchantName,
  onChangeMerchantName,
  upiId,
  onChangeUpiId,
  isUpiSaved,
  onSaveUpiConfig,
}) => {
  return (
    <View style={styles.subviewCardContainer}>
      <View style={styles.upiConfigCard}>
        <View style={styles.upiCardHeader}>
          <View style={styles.cardIconBadge}>
            <Smartphone size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
          </View>
          <View style={styles.upiCardHeaderTextGroup}>
            <Text style={styles.cardMainTitle}>UPI & QR Payment Setup</Text>
            <Text style={styles.cardSubtitle}>
              Configure VPA for dynamic checkout QR codes
            </Text>
          </View>
        </View>

        <View style={styles.upiFormContent}>
          {/* Merchant Name Input */}
          <View style={styles.upiInputGroup}>
            <Text style={styles.upiInputLabel}>MERCHANT DISPLAY NAME</Text>
            <TextInput
              style={styles.upiInput}
              placeholder="Kōji"
              placeholderTextColor={colors.textSecondary}
              value={merchantName}
              onChangeText={onChangeMerchantName}
            />
          </View>

          {/* UPI ID (VPA) Input */}
          <View style={styles.upiInputGroup}>
            <Text style={styles.upiInputLabel}>UPI ID (VPA)</Text>
            <TextInput
              style={styles.upiInput}
              placeholder="e.g. koji@okicici or 9876543210@paytm"
              placeholderTextColor={colors.textSecondary}
              value={upiId}
              onChangeText={onChangeUpiId}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />
          </View>

          {/* Live Miniature Test QR Preview */}
          <View style={styles.upiPreviewContainer}>
            <View style={styles.upiPreviewLeft}>
              {upiId.trim() ? (
                <View style={styles.miniQrBox}>
                  <QRCode
                    value={`upi://pay?pa=${encodeURIComponent(upiId.trim())}&pn=${encodeURIComponent(merchantName.trim() || 'Kōji')}&cu=INR`}
                    size={76}
                    color="#11381E"
                    backgroundColor="#FFFFFF"
                  />
                </View>
              ) : (
                <View style={styles.miniQrPlaceholder}>
                  <QrCode size={26} color={colors.textSecondary} />
                  <Text style={styles.miniQrPlaceholderText}>Enter VPA</Text>
                </View>
              )}
            </View>

            <View style={styles.upiPreviewRight}>
              <Text style={styles.upiPreviewTitle}>Live Test QR Preview</Text>
              <Text style={styles.upiPreviewSubtitle}>
                {upiId.trim()
                  ? `Scannable VPA: ${upiId.trim()}\nName: ${merchantName.trim() || 'Kōji'}`
                  : 'Enter your UPI ID above to verify and test dynamic QR generation.'}
              </Text>
              {upiId.trim() ? (
                <View style={styles.upiVerifiedBadge}>
                  <CheckCircle2 size={11} color={colors.success} />
                  <Text style={styles.upiVerifiedBadgeText}>QR Ready</Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* Save Button */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onSaveUpiConfig}
            style={[
              styles.upiSaveBtn,
              isUpiSaved && styles.upiSaveBtnSuccess,
            ]}
          >
            <CheckCircle2 size={16} color={colors.onPrimary} strokeWidth={2.4} />
            <Text style={styles.upiSaveBtnText}>
              {isUpiSaved ? 'UPI Settings Saved! ✓' : 'Save UPI Settings'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};
