import React, { useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  TouchableWithoutFeedback,
} from 'react-native';
import {
  X,
  Printer,
  Receipt,
  Layers,
  ArrowLeft,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { KotBatch, Order } from '../types';
import { TokenBadge } from './TokenBadge';
import {
  getOrderStationKots,
  printKot,
  printCustomerReceipt,
} from '../services/printService';
import {
  getOrderKotBatches,
  markKotBatchAsPrinted,
} from '../services/storage';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

interface PrintOrderModalProps {
  visible: boolean;
  order: Order | null;
  onClose: () => void;
  onOrderUpdated?: (updatedOrders: Order[]) => void;
}

type PrintStep = 'type_select' | 'kot_batch_select';
type SelectedBatchKey = number | 'full';

function getActiveBatchQty(batch: KotBatch): number {
  return batch.items
    .filter((i) => i.status !== 'cancelled' && i.quantity > 0)
    .reduce((sum, i) => sum + i.quantity, 0);
}

function getDefaultBatchSelection(batches: KotBatch[]): SelectedBatchKey {
  const unprintedAddon = [...batches]
    .reverse()
    .find((b) => b.batchIndex > 0 && !b.isPrinted);
  if (unprintedAddon) return unprintedAddon.batchIndex;

  const latestAddon = [...batches]
    .reverse()
    .find((b) => b.batchIndex > 0);
  if (latestAddon) return latestAddon.batchIndex;

  return batches[batches.length - 1]?.batchIndex ?? 0;
}

export const PrintOrderModal: React.FC<PrintOrderModalProps> = ({
  visible,
  order,
  onClose,
  onOrderUpdated,
}) => {
  if (!order || !visible) return null;

  return (
    <PrintOrderModalContent
      key={order.id}
      order={order}
      onClose={onClose}
      onOrderUpdated={onOrderUpdated}
    />
  );
};

interface PrintOrderModalContentProps {
  order: Order;
  onClose: () => void;
  onOrderUpdated?: (updatedOrders: Order[]) => void;
}

const PrintOrderModalContent: React.FC<PrintOrderModalContentProps> = ({
  order,
  onClose,
  onOrderUpdated,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const batches = useMemo(() => getOrderKotBatches(order), [order]);

  const [step, setStep] = useState<PrintStep>('type_select');
  const [selectedBatchKey, setSelectedBatchKey] = useState<SelectedBatchKey>(() =>
    getDefaultBatchSelection(batches)
  );
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  const totalOrderQty = useMemo(() => {
    return order.items
      .filter((i) => i.status !== 'cancelled' && i.quantity > 0)
      .reduce((sum, i) => sum + i.quantity, 0);
  }, [order]);

  const selectedBatch = useMemo(() => {
    if (selectedBatchKey === 'full') return null;
    return batches.find((b) => b.batchIndex === selectedBatchKey) || null;
  }, [batches, selectedBatchKey]);

  const previewItems = useMemo(() => {
    if (selectedBatchKey === 'full') return order.items;
    return selectedBatch?.items || order.items;
  }, [order, selectedBatchKey, selectedBatch]);

  const stations = useMemo(() => {
    return getOrderStationKots(order, step === 'kot_batch_select' ? previewItems : undefined);
  }, [order, step, previewItems]);

  const handleTapKotOption = async () => {
    if (isPrinting) return;
    try {
      Haptics.selectionAsync();
    } catch {}

    // Single-batch order: print Initial KOT immediately in one tap
    if (batches.length <= 1) {
      const initialBatch = batches[0];
      setIsPrinting(true);
      try {
        const sent = await printKot(order, initialBatch?.items, 'Initial');
        if (sent) {
          const updated = await markKotBatchAsPrinted(
            order.id,
            initialBatch?.batchIndex ?? 0
          );
          onOrderUpdated?.(updated);
          onClose();
        }
      } finally {
        setIsPrinting(false);
      }
      return;
    }

    setSelectedBatchKey(getDefaultBatchSelection(batches));
    setStep('kot_batch_select');
  };

  const handlePrintSelectedKot = async () => {
    if (isPrinting) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}

    setIsPrinting(true);
    try {
      if (selectedBatchKey === 'full') {
        const sent = await printKot(order, order.items, 'Full Order');
        if (sent) {
          onClose();
        }
        return;
      }

      if (!selectedBatch) return;
      const sent = await printKot(order, selectedBatch.items, selectedBatch.label);
      if (sent) {
        const updated = await markKotBatchAsPrinted(
          order.id,
          selectedBatch.batchIndex
        );
        onOrderUpdated?.(updated);
        onClose();
      }
    } finally {
      setIsPrinting(false);
    }
  };

  const handlePrintReceipt = async () => {
    if (isPrinting) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}
    setIsPrinting(true);
    try {
      const sent = await printCustomerReceipt(order);
      if (sent) onClose();
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <Modal
      visible={true}
      animationType="fade"
      transparent={true}
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
            <View style={styles.card}>
              {/* Header */}
              <View style={styles.header}>
                <View style={styles.headerLeft}>
                  <TokenBadge token={order.token} variant="apricot" size="md" />
                  <View style={styles.headerTextWrap}>
                    <Text style={styles.headerTitle}>
                      {step === 'type_select' ? 'Print Ticket' : 'Select KOT Batch'}
                    </Text>
                    <Text style={styles.headerSubtitle}>
                      {step === 'type_select'
                        ? 'Choose KOT or Customer Bill'
                        : 'Pick a batch or reprint full order'}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={onClose}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={styles.closeBtn}
                >
                  <X size={18} color={colors.primaryAccentText} />
                </TouchableOpacity>
              </View>

              {step === 'type_select' ? (
                <>
                  {/* Option 1: KOT */}
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={handleTapKotOption}
                    disabled={stations.length === 0 || isPrinting}
                    style={[
                      styles.optionCard,
                      (stations.length === 0 || isPrinting) && styles.cardDisabled,
                    ]}
                  >
                    <View style={styles.optionIconContainer}>
                      <Printer size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                    </View>
                    <View style={styles.optionTextGroup}>
                      <View style={styles.optionTitleRow}>
                        <Text style={styles.optionTitle}>KOT</Text>
                        {batches.some((b) => !b.isPrinted) && (
                          <View style={styles.unprintedPill}>
                            <View style={styles.unprintedDot} />
                            <Text style={styles.unprintedPillText}>Unprinted</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.optionSubtitle}>
                        {batches.length > 1
                          ? `${batches.length} batches • Choose Initial, Add-on, or Full Order`
                          : `Kitchen Order Ticket • ${stations.length} station ${stations.length === 1 ? 'slip' : 'slips'}`}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  {/* Option 2: Customer Bill */}
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={handlePrintReceipt}
                    disabled={isPrinting}
                    style={[styles.optionCard, isPrinting && styles.cardDisabled]}
                  >
                    <View style={styles.optionIconContainer}>
                      <Receipt size={22} color={colors.primaryAccentText} strokeWidth={2.2} />
                    </View>
                    <View style={styles.optionTextGroup}>
                      <Text style={styles.optionTitle}>Customer Bill</Text>
                      <Text style={styles.optionSubtitle}>
                        Itemized bill • ₹{order.totalAmount} • {order.paymentStatus || 'Pending'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  {/* Subtle Back link */}
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => setStep('type_select')}
                    style={styles.backLinkRow}
                  >
                    <ArrowLeft size={14} color={colors.primaryAccentText} strokeWidth={2.4} />
                    <Text style={styles.backLinkText}>Back</Text>
                  </TouchableOpacity>

                  {/* Batch Chips */}
                  <View style={styles.chipsWrap}>
                    {batches.map((batch) => {
                      const qty = getActiveBatchQty(batch);
                      const isSelected = selectedBatchKey === batch.batchIndex;
                      const isUnprinted = !batch.isPrinted;
                      return (
                        <TouchableOpacity
                          key={`batch_${batch.batchIndex}`}
                          activeOpacity={0.8}
                          onPress={() => {
                            try {
                              Haptics.selectionAsync();
                            } catch {}
                            setSelectedBatchKey(batch.batchIndex);
                          }}
                          style={[
                            styles.batchChip,
                            isSelected && styles.batchChipSelected,
                          ]}
                        >
                          <View style={styles.batchChipMainRow}>
                            {isUnprinted && (
                              <View
                                style={[
                                  styles.unprintedDot,
                                  isSelected && styles.unprintedDotOnDark,
                                ]}
                              />
                            )}
                            <Text
                              style={[
                                styles.batchChipText,
                                isSelected && styles.batchChipTextSelected,
                              ]}
                            >
                              {batch.label} • {qty}
                            </Text>
                          </View>
                          {isUnprinted && (
                            <Text
                              style={[
                                styles.batchUnprintedSub,
                                isSelected && styles.batchUnprintedSubSelected,
                              ]}
                            >
                              Unprinted
                            </Text>
                          )}
                        </TouchableOpacity>
                      );
                    })}

                    {/* Full Order Fallback Chip */}
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => {
                        try {
                          Haptics.selectionAsync();
                        } catch {}
                        setSelectedBatchKey('full');
                      }}
                      style={[
                        styles.batchChip,
                        selectedBatchKey === 'full' && styles.batchChipSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.batchChipText,
                          selectedBatchKey === 'full' && styles.batchChipTextSelected,
                        ]}
                      >
                        Full Order • {totalOrderQty}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Selected Batch Station Preview */}
                  <View style={styles.stationsBanner}>
                    <View style={styles.stationsBannerHeader}>
                      <Layers size={13} color={colors.primaryAccentText} />
                      <Text style={styles.stationsBannerTitle}>
                        STATION SLIPS ({stations.length})
                      </Text>
                    </View>
                    <View style={styles.stationPillsRow}>
                      {stations.length === 0 ? (
                        <Text style={styles.noStationsText}>No active items in selection</Text>
                      ) : (
                        stations.map((st) => (
                          <View key={st.stationKey} style={styles.stationPill}>
                            <Text style={styles.stationPillText}>
                              {st.stationTitle.replace(' KOT', '')} (
                              {st.items.reduce((sum, i) => sum + i.quantity, 0)})
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  </View>

                  {/* Primary Action: Print Selected KOT */}
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={handlePrintSelectedKot}
                    disabled={stations.length === 0 || isPrinting}
                    style={[
                      styles.primaryPrintBtn,
                      (stations.length === 0 || isPrinting) && styles.cardDisabled,
                    ]}
                  >
                    <Printer size={17} color={colors.onPrimary} strokeWidth={2.4} />
                    <Text style={styles.primaryPrintBtnText}>
                      {isPrinting ? 'Printing...' : 'Print Selected KOT'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: SPACING.lg,
    },
    card: {
      width: '100%',
      maxWidth: 410,
      backgroundColor: colors.surfaceElevated,
      borderRadius: 22,
      borderWidth: 1.5,
      borderColor: colors.border,
      padding: SPACING.lg,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.2,
      shadowRadius: 14,
      elevation: 8,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: SPACING.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      marginBottom: SPACING.md,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    headerTextWrap: {
      flex: 1,
    },
    headerTitle: {
      fontSize: 15,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    headerSubtitle: {
      fontSize: 11,
      color: colors.textSecondary,
      ...FONTS.medium,
    },
    closeBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.chipBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    optionCard: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 14,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      marginBottom: 10,
      gap: 12,
    },
    cardDisabled: {
      opacity: 0.5,
    },
    optionIconContainer: {
      width: 44,
      height: 44,
      borderRadius: 12,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    optionTextGroup: {
      flex: 1,
    },
    optionTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 2,
    },
    optionTitle: {
      fontSize: 14.5,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    optionSubtitle: {
      fontSize: 11,
      color: colors.textSecondary,
      ...FONTS.regular,
    },
    unprintedPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.warningBg,
      borderWidth: 1,
      borderColor: colors.amberBorder,
      borderRadius: 6,
      paddingHorizontal: 6,
      paddingVertical: 1.5,
    },
    unprintedPillText: {
      fontSize: 9.5,
      color: colors.warningText,
      ...FONTS.bold,
    },
    unprintedDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: colors.warning,
    },
    unprintedDotOnDark: {
      backgroundColor: colors.warning,
    },
    backLinkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 4,
      marginBottom: 10,
      paddingVertical: 2,
    },
    backLinkText: {
      fontSize: 12,
      color: colors.primaryAccentText,
      ...FONTS.bold,
    },
    chipsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: SPACING.md,
    },
    batchChip: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
    },
    batchChipSelected: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    batchChipMainRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    batchChipText: {
      fontSize: 12,
      color: colors.primaryAccentText,
      ...FONTS.bold,
    },
    batchChipTextSelected: {
      color: colors.onPrimary,
    },
    batchUnprintedSub: {
      fontSize: 9.5,
      color: colors.warningText,
      ...FONTS.semibold,
      marginTop: 2,
    },
    batchUnprintedSubSelected: {
      color: colors.warningBg,
    },
    stationsBanner: {
      backgroundColor: colors.chipBg,
      borderRadius: 12,
      padding: 10,
      marginBottom: SPACING.md,
      borderWidth: 1,
      borderColor: colors.border,
    },
    stationsBannerHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginBottom: 6,
    },
    stationsBannerTitle: {
      fontSize: 10,
      color: colors.primaryAccentText,
      ...FONTS.heavy,
      letterSpacing: 0.5,
    },
    stationPillsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    stationPill: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.primary,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    stationPillText: {
      fontSize: 10.5,
      color: colors.primaryAccentText,
      ...FONTS.bold,
    },
    noStationsText: {
      fontSize: 11,
      color: colors.textSecondary,
      fontStyle: 'italic',
    },
    primaryPrintBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 13,
      paddingHorizontal: 16,
    },
    primaryPrintBtnText: {
      fontSize: 14,
      color: colors.onPrimary,
      ...FONTS.bold,
    },
  });
