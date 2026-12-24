import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  FileSpreadsheet,
  FileText,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { DateRangeOption } from '../../types';
import { formatDateClean } from '../../services/storage';
import { ThemeColors } from '../../theme/colors';
import { AdminStyles } from './adminStyles';

interface ExportReportViewProps {
  colors: ThemeColors;
  styles: AdminStyles;
  rangeOption: DateRangeOption;
  onSelectRange: (opt: DateRangeOption) => void;
  customStart: string;
  customEnd: string;
  onOpenDatePicker: (target: 'start' | 'end') => void;
  exportPreviewCount: { count: number; total: number };
  isExportingPdf: boolean;
  isExportingCsv: boolean;
  onExportPdf: () => void;
  onExportCsv: () => void;
}

export const ExportReportView: React.FC<ExportReportViewProps> = ({
  colors,
  styles,
  rangeOption,
  onSelectRange,
  customStart,
  customEnd,
  onOpenDatePicker,
  exportPreviewCount,
  isExportingPdf,
  isExportingCsv,
  onExportPdf,
  onExportCsv,
}) => {
  return (
    <View style={styles.cardSurface}>
      <View style={styles.cardSurfaceHeader}>
        <View style={styles.cardHeaderLeftGroup}>
          <FileSpreadsheet size={18} color={colors.warningText} />
          <Text style={styles.cardSurfaceTitle}>EXPORT SALES DATA</Text>
        </View>
      </View>

      <Text style={styles.exportDesc}>
        Generate a formatted Landscape A4 PDF table or an Excel-compatible CSV report of your sales orders.
      </Text>

      {/* Date Range Selector */}
      <Text style={styles.fieldLabel}>Select Report Date Range</Text>
      <View style={styles.rangeOptionsGrid}>
        {(['today', '7days', 'custom', 'all'] as DateRangeOption[]).map((opt) => {
          const isSelected = rangeOption === opt;
          const labels: Record<DateRangeOption, string> = {
            today: 'Today',
            '7days': 'Last 7 Days',
            custom: 'Custom Range',
            all: 'All Time',
            '30days': 'Last 30 Days',
          };

          return (
            <TouchableOpacity
              key={opt}
              onPress={() => {
                try {
                  Haptics.selectionAsync();
                } catch {}
                onSelectRange(opt);
              }}
              style={[
                styles.rangeChip,
                isSelected && styles.rangeChipSelected,
              ]}
            >
              <Text
                style={[
                  styles.rangeChipText,
                  isSelected && styles.rangeChipTextSelected,
                ]}
              >
                {labels[opt]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Custom Range Date Pickers */}
      {rangeOption === 'custom' && (
        <View style={styles.customDateWrapper}>
          <View style={styles.rowTwoCols}>
            <View style={styles.colFlex}>
              <Text style={styles.fieldLabel}>Start Date</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => onOpenDatePicker('start')}
                style={styles.datePickerTriggerBtn}
              >
                <CalendarIcon size={15} color={colors.warningText} />
                <Text style={styles.datePickerTriggerText}>
                  {formatDateClean(customStart)}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.colFlex}>
              <Text style={styles.fieldLabel}>End Date</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => onOpenDatePicker('end')}
                style={styles.datePickerTriggerBtn}
              >
                <CalendarIcon size={15} color={colors.warningText} />
                <Text style={styles.datePickerTriggerText}>
                  {formatDateClean(customEnd)}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Report Summary Preview */}
      <View style={styles.exportPreviewBox}>
        <View style={styles.previewMetricItem}>
          <Text style={styles.previewMetricLabel}>Matching Orders</Text>
          <Text style={styles.previewMetricValue}>{exportPreviewCount.count}</Text>
        </View>

        <View style={styles.previewDivider} />

        <View style={styles.previewMetricItem}>
          <Text style={styles.previewMetricLabel}>Total Revenue</Text>
          <Text style={styles.previewMetricValueHighlight}>
            ₹{exportPreviewCount.total}
          </Text>
        </View>
      </View>

      {/* Empty State Banner when 0 matching orders */}
      {exportPreviewCount.count === 0 && (
        <View style={styles.exportEmptyBanner}>
          <AlertCircle size={16} color={colors.textSecondary} strokeWidth={2} />
          <Text style={styles.exportEmptyBannerText}>
            No orders found for the selected period.
          </Text>
        </View>
      )}

      {/* Export Action Buttons: PDF (Primary) & CSV (Secondary Outlined) */}
      <View style={styles.exportActionButtonsRow}>
        {/* Primary Forest Green: Export PDF */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onExportPdf}
          disabled={isExportingPdf || exportPreviewCount.count === 0}
          style={[
            styles.primaryPdfExportBtn,
            (isExportingPdf || exportPreviewCount.count === 0) && styles.btnDisabled,
          ]}
        >
          <FileText size={18} color={colors.onPrimary} strokeWidth={2.4} />
          <Text style={styles.primaryPdfExportBtnText}>
            {isExportingPdf ? 'Generating PDF...' : 'Export PDF'}
          </Text>
        </TouchableOpacity>

        {/* Secondary Outlined: Export CSV */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onExportCsv}
          disabled={isExportingCsv || exportPreviewCount.count === 0}
          style={[
            styles.secondaryCsvExportBtn,
            (isExportingCsv || exportPreviewCount.count === 0) && styles.btnDisabled,
          ]}
        >
          <FileSpreadsheet size={18} color={colors.primaryAccentText} strokeWidth={2.2} />
          <Text style={styles.secondaryCsvExportBtnText}>
            {isExportingCsv ? 'Generating CSV...' : 'Export CSV'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};
