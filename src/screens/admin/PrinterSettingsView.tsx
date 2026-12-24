import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { AlertCircle, Check, Printer } from 'lucide-react-native';
import { ThemeColors } from '../../theme/colors';
import { AdminStyles } from './adminStyles';

interface PrinterSettingsViewProps {
  colors: ThemeColors;
  styles: AdminStyles;
  paperWidth: number;
  onSelectPaperWidth: (width: 48 | 32) => void;
  autoPrintKot: boolean;
  onToggleAutoPrint: () => void;
}

export const PrinterSettingsView: React.FC<PrinterSettingsViewProps> = ({
  colors,
  styles,
  paperWidth,
  onSelectPaperWidth,
  autoPrintKot,
  onToggleAutoPrint,
}) => {
  return (
    <View style={styles.subviewCardContainer}>
      <View style={styles.upiConfigCard}>
        <View style={styles.upiCardHeader}>
          <View style={styles.cardIconBadge}>
            <Printer size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
          </View>
          <View style={styles.upiCardHeaderTextGroup}>
            <Text style={styles.cardMainTitle}>Thermal Printer Settings</Text>
            <Text style={styles.cardSubtitle}>
              Configure receipt & station KOT paper formatting
            </Text>
          </View>
        </View>

        <View style={styles.printerSettingsBody}>
          {/* Section 1: Paper Width Selector */}
          <View style={styles.printerSettingSection}>
            <Text style={styles.printerSectionLabel}>THERMAL PAPER WIDTH</Text>
            <Text style={styles.printerSectionSub}>
              Select your Bluetooth/USB POS printer paper size:
            </Text>

            <View style={styles.paperWidthOptionsRow}>
              {/* 80mm Option */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => onSelectPaperWidth(48)}
                style={[
                  styles.paperWidthOptionCard,
                  paperWidth === 48 && styles.paperWidthOptionCardActive,
                ]}
              >
                <View style={styles.paperWidthCardTop}>
                  <Text
                    style={[
                      styles.paperWidthOptionTitle,
                      paperWidth === 48 && styles.paperWidthOptionTitleActive,
                    ]}
                  >
                    80 mm
                  </Text>
                  <View style={styles.paperWidthDefaultBadge}>
                    <Text style={styles.paperWidthDefaultBadgeText}>Recommended</Text>
                  </View>
                </View>
                <Text
                  style={[
                    styles.paperWidthOptionDesc,
                    paperWidth === 48 && styles.paperWidthOptionDescActive,
                  ]}
                >
                  48 columns width • Full dish names & clean tabular spacing
                </Text>
                {paperWidth === 48 && (
                  <View style={styles.paperWidthCheckCircle}>
                    <Check size={14} color={colors.onPrimary} strokeWidth={2.6} />
                  </View>
                )}
              </TouchableOpacity>

              {/* 58mm Option */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => onSelectPaperWidth(32)}
                style={[
                  styles.paperWidthOptionCard,
                  paperWidth === 32 && styles.paperWidthOptionCardActive,
                ]}
              >
                <View style={styles.paperWidthCardTop}>
                  <Text
                    style={[
                      styles.paperWidthOptionTitle,
                      paperWidth === 32 && styles.paperWidthOptionTitleActive,
                    ]}
                  >
                    58 mm
                  </Text>
                </View>
                <Text
                  style={[
                    styles.paperWidthOptionDesc,
                    paperWidth === 32 && styles.paperWidthOptionDescActive,
                  ]}
                >
                  32 columns width • Compact pocket printers
                </Text>
                {paperWidth === 32 && (
                  <View style={styles.paperWidthCheckCircle}>
                    <Check size={14} color={colors.onPrimary} strokeWidth={2.6} />
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Section 2: RawBT App Configuration Helper */}
          <View style={styles.rawbtHelperBox}>
            <View style={styles.rawbtHelperHeader}>
              <AlertCircle size={16} color={colors.primaryAccentText} />
              <Text style={styles.rawbtHelperTitle}>RawBT Configuration Tip</Text>
            </View>
            <Text style={styles.rawbtHelperText}>
              {paperWidth === 48
                ? 'Ensure RawBT App -> Settings -> Paper Width is set to 80mm (576px).'
                : 'Ensure RawBT App -> Settings -> Paper Width is set to 58mm (384px).'}
            </Text>
            <Text style={styles.rawbtHelperSubText}>
              This guarantees zero mid-line word wraps and crisp edge-to-edge printing.
            </Text>
          </View>

          {/* Section 3: Auto-Print Station KOTs Toggle */}
          <View style={styles.autoPrintRow}>
            <View style={styles.autoPrintTextGroup}>
              <Text style={styles.autoPrintTitle}>Auto-Print Station KOTs</Text>
              <Text style={styles.autoPrintSubtitle}>
                Dispatch station slips via RawBT automatically when placing an order
              </Text>
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={onToggleAutoPrint}
              style={[
                styles.autoPrintToggleTrack,
                autoPrintKot && styles.autoPrintToggleTrackActive,
              ]}
            >
              <View
                style={[
                  styles.autoPrintToggleThumb,
                  autoPrintKot && styles.autoPrintToggleThumbActive,
                ]}
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
};
