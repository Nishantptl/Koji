import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
} from 'react-native';
import {
  X,
  Plus,
  Minus,
  Check,
  CheckCircle2,
  AlertCircle,
  Banknote,
  Layers,
  QrCode as QrIcon,
  CupSoda,
  Droplets,
} from 'lucide-react-native';
import QRCode from 'react-native-qrcode-svg';
import * as Haptics from 'expo-haptics';
import { MenuItem, Order, UpiConfig } from '../types';
import {
  getMenuItems,
  getMenuItemAvailabilityStatus,
  saveExpressDrinkSale,
  getUpiConfig,
  getTodayShiftDrinkItemCounts,
} from '../services/storage';
import { FONTS, SPACING } from '../constants/theme';
import { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';

interface QuickDrinksModalProps {
  visible: boolean;
  onClose: () => void;
  onSaleCompleted?: (order: Order) => void;
}

export const QuickDrinksModal: React.FC<QuickDrinksModalProps> = ({
  visible,
  onClose,
  onSaleCompleted,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { isTablet, modalMaxWidth } = useResponsiveLayout();
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [upiConfig, setUpiConfig] = useState<UpiConfig>({
    upiId: '',
    merchantName: 'Kōji',
  });
  const [shiftCounts, setShiftCounts] = useState<Record<string, number>>({});

  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'UPI' | 'Split'>('Cash');
  const [splitUpiInput, setSplitUpiInput] = useState<string>('');
  const [splitCashInput, setSplitCashInput] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Load menu items, UPI config, and live shift sold counts whenever modal opens
  useEffect(() => {
    let isMounted = true;
    if (visible) {
      Promise.all([
        getMenuItems(),
        getUpiConfig(),
        getTodayShiftDrinkItemCounts(),
      ])
        .then(([items, cfg, counts]) => {
          if (isMounted) {
            setMenuItems(items);
            setUpiConfig(cfg);
            setShiftCounts(counts);
          }
        })
        .catch(() => {});
    }
    return () => {
      isMounted = false;
    };
  }, [visible]);

  // Dynamic Item Discovery:
  // Discover available items that belong to 'Quick Drinks' or have keywords 'water' / 'coke',
  // always pinning standard 'Water Bottle' at #1 and 'Diet Coke' at #2.
  const discoveredDrinks: MenuItem[] = useMemo(() => {
    const availableItems = menuItems.filter(
      (m) => getMenuItemAvailabilityStatus(m) === 'available'
    );

    // 1. Water Bottle (find existing in menu or use fallback)
    let water = availableItems.find(
      (m) => m.name.trim().toLowerCase() === 'water bottle'
    );
    if (!water) {
      water = availableItems.find((m) => m.name.toLowerCase().includes('water'));
    }
    const waterItem: MenuItem = water || {
      id: 'mocktail-3',
      name: 'Water Bottle',
      price: 20,
      category: 'Quick Drinks',
      isVeg: true,
      isAvailable: true,
      availabilityStatus: 'available',
    };

    // 2. Diet Coke (find existing in menu or use fallback)
    let dietCoke = availableItems.find(
      (m) => m.name.trim().toLowerCase() === 'diet coke'
    );
    if (!dietCoke) {
      dietCoke = availableItems.find(
        (m) => m.name.toLowerCase().includes('coke') || m.name.toLowerCase().includes('diet')
      );
    }
    const dietCokeItem: MenuItem = dietCoke || {
      id: 'mocktail-2',
      name: 'Diet Coke',
      price: 40,
      category: 'Quick Drinks',
      isVeg: true,
      isAvailable: true,
      availabilityStatus: 'available',
    };

    const list: MenuItem[] = [waterItem, dietCokeItem];
    const seenIds = new Set<string>([waterItem.id, dietCokeItem.id]);
    const seenNames = new Set<string>([
      waterItem.name.trim().toLowerCase(),
      dietCokeItem.name.trim().toLowerCase(),
    ]);

    for (const m of availableItems) {
      const nameLower = m.name.trim().toLowerCase();
      const catLower = (m.category || '').trim().toLowerCase();
      const isQuickDrink =
        catLower === 'quick drinks' ||
        nameLower.includes('water') ||
        nameLower.includes('coke');

      if (isQuickDrink && !seenIds.has(m.id) && !seenNames.has(nameLower)) {
        seenIds.add(m.id);
        seenNames.add(nameLower);
        list.push(m);
      }
    }

    return list;
  }, [menuItems]);

  const totalQty = useMemo(() => {
    return discoveredDrinks.reduce((sum, d) => sum + (quantities[d.id] || 0), 0);
  }, [discoveredDrinks, quantities]);

  const totalAmount = useMemo(() => {
    return discoveredDrinks.reduce(
      (sum, d) => sum + (quantities[d.id] || 0) * d.price,
      0
    );
  }, [discoveredDrinks, quantities]);

  // Dynamic Stepper Adjuster
  const handleAdjustDrink = (drinkId: string, delta: number) => {
    try {
      Haptics.selectionAsync();
    } catch {}
    setQuantities((prev) => {
      const current = prev[drinkId] || 0;
      const next = Math.max(0, current + delta);
      const updated = { ...prev, [drinkId]: next };

      if (paymentMethod === 'Split') {
        const nextTotal = discoveredDrinks.reduce(
          (sum, d) => sum + (updated[d.id] || 0) * d.price,
          0
        );
        if (nextTotal > 0) {
          const half = Math.ceil(nextTotal / 2);
          setSplitUpiInput(String(half));
          setSplitCashInput(String(nextTotal - half));
        } else {
          setSplitUpiInput('');
          setSplitCashInput('');
        }
      }
      return updated;
    });
  };

  // Payment Selection
  const handleSelectPaymentMethod = (method: 'Cash' | 'UPI' | 'Split') => {
    try {
      Haptics.selectionAsync();
    } catch {}
    setPaymentMethod(method);
    if (method === 'Split') {
      const half = Math.ceil(totalAmount / 2);
      setSplitUpiInput(String(half));
      setSplitCashInput(String(totalAmount - half));
    } else {
      setSplitUpiInput('');
      setSplitCashInput('');
    }
  };

  const handleSplitUpiChange = (text: string) => {
    const clean = text.replace(/[^0-9]/g, '');
    setSplitUpiInput(clean);
    if (clean) {
      const num = parseInt(clean, 10);
      if (num <= totalAmount) {
        setSplitCashInput(String(totalAmount - num));
      } else {
        setSplitCashInput('');
      }
    } else {
      setSplitCashInput('');
    }
  };

  const handleSplitCashChange = (text: string) => {
    const clean = text.replace(/[^0-9]/g, '');
    setSplitCashInput(clean);
    if (clean) {
      const num = parseInt(clean, 10);
      if (num <= totalAmount) {
        setSplitUpiInput(String(totalAmount - num));
      } else {
        setSplitUpiInput('');
      }
    } else {
      setSplitUpiInput('');
    }
  };

  const splitUpiNum = parseInt(splitUpiInput, 10) || 0;
  const splitCashNum = parseInt(splitCashInput, 10) || 0;
  const splitTotal = splitUpiNum + splitCashNum;
  const isSplitInvalid =
    paymentMethod === 'Split' && (splitTotal !== totalAmount || splitTotal <= 0);

  const merchantName = upiConfig.merchantName.trim() || 'Kōji';
  const upiId = upiConfig.upiId.trim();

  // Dynamic NPCI UPI QR URIs
  const upiUri = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${totalAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Quick Drinks')}`
    : '';

  const splitUpiUri =
    upiId && splitUpiNum > 0
      ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${splitUpiNum.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Quick Drinks')}`
      : '';

  const handleModalClose = () => {
    setQuantities({});
    setPaymentMethod('Cash');
    setSplitUpiInput('');
    setSplitCashInput('');
    onClose();
  };

  const handleCompleteSale = async () => {
    if (totalQty === 0 || (paymentMethod === 'Split' && isSplitInvalid) || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    try {
      const selectedItems = discoveredDrinks
        .filter((d) => (quantities[d.id] || 0) > 0)
        .map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          qty: quantities[d.id] || 0,
          category: d.category,
          isVeg: d.isVeg,
        }));

      const waterItem = discoveredDrinks.find((d) => d.name.toLowerCase().includes('water'));
      const cokeItem = discoveredDrinks.find(
        (d) => d.name.toLowerCase().includes('coke') || d.name.toLowerCase().includes('diet')
      );
      const waterQty = waterItem ? quantities[waterItem.id] || 0 : 0;
      const dietCokeQty = cokeItem ? quantities[cokeItem.id] || 0 : 0;

      const savedOrder = await saveExpressDrinkSale({
        items: selectedItems,
        waterQty,
        dietCokeQty,
        waterPrice: waterItem?.price || 20,
        dietCokePrice: cokeItem?.price || 40,
        paymentMethod,
        upiAmount:
          paymentMethod === 'UPI'
            ? totalAmount
            : paymentMethod === 'Split'
            ? splitUpiNum
            : 0,
        cashAmount:
          paymentMethod === 'Cash'
            ? totalAmount
            : paymentMethod === 'Split'
            ? splitCashNum
            : 0,
      });

      // Reset local state
      setQuantities({});
      setPaymentMethod('Cash');
      setSplitUpiInput('');
      setSplitCashInput('');

      onSaleCompleted?.(savedOrder);
      onClose();
    } catch (err) {
      console.error('Failed to complete Quick Drinks sale:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={handleModalClose}
      statusBarTranslucent
    >
      <View style={[styles.backdrop, isTablet && styles.tabletBackdrop]}>
        <TouchableWithoutFeedback onPress={handleModalClose}>
          <View style={styles.backdropDismissArea} />
        </TouchableWithoutFeedback>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 20 : 0}
          style={[styles.keyboardAvoid, isTablet && styles.tabletKeyboardAvoid]}
        >
          <View
            style={[
              styles.sheetContainer,
              isTablet && {
                maxWidth: modalMaxWidth,
                width: '90%',
                alignSelf: 'center',
                borderRadius: 20,
              },
            ]}
          >
            {/* Sheet Drag Indicator */}
            <View style={styles.dragBarContainer}>
              <View style={styles.dragBar} />
            </View>

            {/* Header */}
            <View style={styles.header}>
              <View style={styles.headerTitleRow}>
                <View style={styles.headerIconCircle}>
                  <CupSoda size={18} color={colors.primaryAccentText} strokeWidth={2.4} />
                </View>
                <View style={styles.headerTitleStack}>
                  <Text style={styles.headerTitle}>Quick Drinks Express</Text>
                  <Text style={styles.headerSubtitle}>
                    Grab &amp; Go • Instant Beverage Checkout
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                onPress={handleModalClose}
                style={styles.closeButton}
                accessibilityLabel="Close quick drinks modal"
              >
                <X size={20} color={colors.primaryAccentText} />
              </TouchableOpacity>
            </View>

            {/* Scrollable Content */}
            <ScrollView
              style={styles.scrollContent}
              contentContainerStyle={styles.scrollContentContainer}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Dynamic Beverage Stepper Cards */}
              <View style={styles.stepperCardsContainer}>
                {discoveredDrinks.map((drink) => {
                  const qty = quantities[drink.id] || 0;
                  const nameLower = drink.name.toLowerCase();
                  const isWater = nameLower.includes('water');
                  const isCoke = nameLower.includes('coke') || nameLower.includes('diet');

                  const soldCount =
                    shiftCounts[drink.id] ||
                    shiftCounts[drink.name.trim().toLowerCase()] ||
                    0;

                  return (
                    <View
                      key={drink.id}
                      style={[
                        styles.drinkCard,
                        qty > 0 &&
                          (isWater
                            ? styles.drinkCardActiveWater
                            : isCoke
                            ? styles.drinkCardActiveCoke
                            : styles.drinkCardActiveNeutral),
                      ]}
                    >
                      <View style={styles.drinkCardLeft}>
                        <View
                          style={
                            isWater
                              ? styles.waterIconCircle
                              : isCoke
                              ? styles.cokeIconCircle
                              : styles.neutralIconCircle
                          }
                        >
                          {isWater ? (
                            <Droplets size={16} color="#0284C7" strokeWidth={2.4} />
                          ) : (
                            <CupSoda
                              size={16}
                              color={isCoke ? colors.danger : colors.primaryAccentText}
                              strokeWidth={2.4}
                            />
                          )}
                        </View>
                        <View style={styles.drinkInfoStack}>
                          <View style={styles.drinkNameRow}>
                            <Text style={styles.drinkName} numberOfLines={1}>
                              {drink.name}
                            </Text>
                            <View
                              style={[
                                styles.soldBadge,
                                soldCount > 0 && styles.soldBadgeActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.soldBadgeText,
                                  soldCount > 0 && styles.soldBadgeTextActive,
                                ]}
                              >
                                Sold: {soldCount}
                              </Text>
                            </View>
                          </View>
                          <Text style={styles.drinkPrice}>
                            ₹{drink.price} each
                            {qty > 0 ? ` • ₹${qty * drink.price}` : ''}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.stepperGroup}>
                        <TouchableOpacity
                          activeOpacity={0.7}
                          onPress={() => handleAdjustDrink(drink.id, -1)}
                          disabled={qty <= 0}
                          style={[
                            styles.stepperBtn,
                            qty <= 0 && styles.stepperBtnDisabled,
                          ]}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityLabel={`Decrease ${drink.name} quantity`}
                        >
                          <Minus
                            size={14}
                            color={qty <= 0 ? colors.textSecondary : colors.primaryAccentText}
                            strokeWidth={2.6}
                          />
                        </TouchableOpacity>

                        <Text style={styles.stepperCountText}>{qty}</Text>

                        <TouchableOpacity
                          activeOpacity={0.7}
                          onPress={() => handleAdjustDrink(drink.id, 1)}
                          style={[styles.stepperBtn, styles.stepperBtnPlus]}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          accessibilityLabel={`Increase ${drink.name} quantity`}
                        >
                          <Plus size={14} color={colors.primaryAccentText} strokeWidth={2.6} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>

              {/* Total Calculation Row */}
              <View style={styles.totalRow}>
                <View>
                  <Text style={styles.totalLabel}>TOTAL AMOUNT</Text>
                  <Text style={styles.totalSubtext}>
                    {totalQty === 0
                      ? 'No drinks selected'
                      : `${totalQty} drink${totalQty === 1 ? '' : 's'}`}
                  </Text>
                </View>
                <Text style={styles.totalAmountText}>₹{totalAmount}</Text>
              </View>

              {/* Payment Method Selector */}
              <View style={styles.paymentSectionBox}>
                <Text style={styles.paymentSectionLabel}>PAYMENT METHOD</Text>
                <View style={styles.paymentPillsRow}>
                  {(['Cash', 'UPI', 'Split'] as const).map((method) => {
                    const isSelected = paymentMethod === method;
                    return (
                      <TouchableOpacity
                        key={method}
                        activeOpacity={0.8}
                        onPress={() => handleSelectPaymentMethod(method)}
                        style={[
                          styles.paymentPill,
                          isSelected && styles.paymentPillActive,
                        ]}
                      >
                        {method === 'Cash' && (
                          <Banknote
                            size={14}
                            color={isSelected ? colors.onPrimary : colors.primaryAccentText}
                            strokeWidth={2.4}
                          />
                        )}
                        {method === 'UPI' && (
                          <QrIcon
                            size={14}
                            color={isSelected ? colors.onPrimary : colors.primaryAccentText}
                            strokeWidth={2.4}
                          />
                        )}
                        {method === 'Split' && (
                          <Layers
                            size={14}
                            color={isSelected ? colors.onPrimary : colors.primaryAccentText}
                            strokeWidth={2.4}
                          />
                        )}
                        <Text
                          style={[
                            styles.paymentPillText,
                            isSelected && styles.paymentPillTextActive,
                          ]}
                        >
                          {method}
                        </Text>
                        {isSelected && (
                          <Check size={13} color={colors.onPrimary} strokeWidth={2.8} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Cash Details */}
                {paymentMethod === 'Cash' && totalAmount > 0 && (
                  <View style={styles.cashNoticeBox}>
                    <Banknote size={17} color={colors.success} strokeWidth={2.2} />
                    <Text style={styles.cashNoticeText}>
                      Collect ₹{totalAmount} in cash from customer.
                    </Text>
                  </View>
                )}

                {/* UPI QR Code Preview */}
                {paymentMethod === 'UPI' && totalAmount > 0 && (
                  <View style={styles.upiQrBox}>
                    {upiConfig.upiId ? (
                      <View style={styles.upiQrContent}>
                        <View style={styles.qrCodeWrapper}>
                          <QRCode
                            value={upiUri}
                            size={130}
                            color="#11381E"
                            backgroundColor="#FFFFFF"
                          />
                        </View>
                        <Text style={styles.qrMerchantText}>
                          {merchantName} • ₹{totalAmount}
                        </Text>
                        <Text style={styles.qrSubText}>
                          Customer scans to pay ₹{totalAmount} via any UPI app
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.upiWarningBox}>
                        <AlertCircle size={15} color={colors.warningText} />
                        <Text style={styles.upiWarningText}>
                          UPI ID not configured in Admin Hub. Order will still record as Paid via UPI.
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                {/* Split Payment Inputs */}
                {paymentMethod === 'Split' && totalAmount > 0 && (
                  <View style={styles.splitSection}>
                    <View style={styles.splitInputsRow}>
                      <View style={styles.splitInputCol}>
                        <Text style={styles.splitInputLabel}>UPI ₹</Text>
                        <View
                          style={[
                            styles.splitInputBox,
                            splitUpiNum > totalAmount && styles.splitInputBoxError,
                          ]}
                        >
                          <Text style={styles.splitInputPrefix}>₹</Text>
                          <TextInput
                            style={styles.splitInputField}
                            placeholder="0"
                            placeholderTextColor={colors.textSecondary}
                            value={splitUpiInput}
                            onChangeText={handleSplitUpiChange}
                            keyboardType="numeric"
                            selectTextOnFocus
                          />
                        </View>
                      </View>

                      <View style={styles.splitInputCol}>
                        <Text style={styles.splitInputLabel}>Cash ₹</Text>
                        <View
                          style={[
                            styles.splitInputBox,
                            splitCashNum > totalAmount && styles.splitInputBoxError,
                          ]}
                        >
                          <Text style={styles.splitInputPrefix}>₹</Text>
                          <TextInput
                            style={styles.splitInputField}
                            placeholder="0"
                            placeholderTextColor={colors.textSecondary}
                            value={splitCashInput}
                            onChangeText={handleSplitCashChange}
                            keyboardType="numeric"
                            selectTextOnFocus
                          />
                        </View>
                      </View>
                    </View>

                    {isSplitInvalid && (
                      <View style={styles.splitErrorBanner}>
                        <AlertCircle size={13} color={colors.danger} />
                        <Text style={styles.splitErrorBannerText}>
                          {splitTotal > totalAmount
                            ? `Total split (₹${splitTotal}) exceeds bill (₹${totalAmount}) by ₹${splitTotal - totalAmount}`
                            : `Total split (₹${splitTotal}) is short of bill (₹${totalAmount}) by ₹${totalAmount - splitTotal}`}
                        </Text>
                      </View>
                    )}

                    {splitUpiNum > 0 && !isSplitInvalid && upiConfig.upiId && (
                      <View style={styles.upiQrBox}>
                        <View style={styles.qrCodeWrapper}>
                          <QRCode
                            value={splitUpiUri}
                            size={110}
                            color="#11381E"
                            backgroundColor="#FFFFFF"
                          />
                        </View>
                        <Text style={styles.qrMerchantText}>
                          Scan to pay ₹{splitUpiNum} via UPI
                        </Text>
                        <Text style={styles.qrSubText}>
                          Remaining ₹{splitCashNum} collected in Cash
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </View>
            </ScrollView>

            {/* Bottom Complete Sale Button */}
            <View style={styles.footer}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={handleCompleteSale}
                disabled={
                  totalQty === 0 ||
                  (paymentMethod === 'Split' && isSplitInvalid) ||
                  isSubmitting
                }
                style={[
                  styles.completeBtn,
                  (totalQty === 0 ||
                    (paymentMethod === 'Split' && isSplitInvalid) ||
                    isSubmitting) &&
                    styles.completeBtnDisabled,
                ]}
              >
                <CheckCircle2 size={19} color={colors.onPrimary} strokeWidth={2.4} />
                <Text style={styles.completeBtnText}>
                  {isSubmitting
                    ? 'Recording Sale...'
                    : totalQty === 0
                    ? 'Select Drinks'
                    : `Complete Sale • ₹${totalAmount} (${paymentMethod})`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  backdropDismissArea: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  keyboardAvoid: {
    justifyContent: 'flex-end',
    width: '100%',
    maxHeight: '92%',
  },
  tabletBackdrop: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabletKeyboardAvoid: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: '100%',
    flexShrink: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 10,
  },
  dragBarContainer: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 4,
  },
  dragBar: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingTop: 4,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  headerIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.success,
  },
  headerTitleStack: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 16,
    color: colors.textPrimary,
    ...FONTS.bold,
  },
  headerSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    ...FONTS.regular,
    marginTop: 1,
  },
  closeButton: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: colors.chipBg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scrollContent: {
    maxHeight: 520,
  },
  scrollContentContainer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 6,
    paddingBottom: 6,
  },
  stepperCardsContainer: {
    gap: 6,
    marginTop: 2,
  },
  drinkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 12,
    marginBottom: 6,
  },
  drinkCardActiveWater: {
    borderColor: '#38BDF8',
    backgroundColor: colors.primarySoft,
  },
  drinkCardActiveCoke: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  drinkCardActiveNeutral: {
    borderColor: colors.success,
    backgroundColor: colors.successBg,
  },
  drinkCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  waterIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cokeIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  neutralIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drinkInfoStack: {
    flex: 1,
  },
  drinkNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  drinkName: {
    fontSize: 14,
    ...FONTS.bold,
    color: colors.textPrimary,
    flexShrink: 1,
  },
  soldBadge: {
    backgroundColor: colors.chipBg,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    marginLeft: 6,
  },
  soldBadgeActive: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  soldBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  soldBadgeTextActive: {
    color: colors.primaryAccentText,
  },
  drinkPrice: {
    fontSize: 11.5,
    color: colors.textSecondary,
    ...FONTS.medium,
    marginTop: 1,
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.mutedSurface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 2,
    gap: 2,
    height: 32,
  },
  stepperBtn: {
    width: 26,
    height: 26,
    borderRadius: 7,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnPlus: {
    backgroundColor: colors.successBg,
    borderColor: colors.success,
  },
  stepperBtnDisabled: {
    opacity: 0.35,
    backgroundColor: colors.mutedSurface,
  },
  stepperCountText: {
    fontSize: 15,
    ...FONTS.heavy,
    color: colors.textPrimary,
    minWidth: 24,
    textAlign: 'center',
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 6,
    marginTop: 2,
  },
  totalLabel: {
    fontSize: 10,
    color: colors.textPrimary,
    ...FONTS.heavy,
    letterSpacing: 0.5,
  },
  totalSubtext: {
    fontSize: 10.5,
    color: colors.textSecondary,
    ...FONTS.regular,
  },
  totalAmountText: {
    fontSize: 19,
    ...FONTS.heavy,
    color: colors.primaryAccentText,
  },
  paymentSectionBox: {
    marginTop: 2,
    gap: 5,
  },
  paymentSectionLabel: {
    fontSize: 10,
    color: colors.textPrimary,
    ...FONTS.heavy,
    letterSpacing: 0.5,
    marginBottom: 1,
  },
  paymentPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  paymentPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 9,
    paddingVertical: 6,
  },
  paymentPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  paymentPillText: {
    fontSize: 12,
    color: colors.textSecondary,
    ...FONTS.bold,
  },
  paymentPillTextActive: {
    color: colors.onPrimary,
  },
  cashNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successBg,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.success,
    marginTop: 3,
  },
  cashNoticeText: {
    fontSize: 11.5,
    ...FONTS.bold,
    color: colors.primaryAccentText,
    flex: 1,
  },
  upiQrBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 11,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    marginTop: 3,
  },
  upiQrContent: {
    alignItems: 'center',
  },
  qrCodeWrapper: {
    padding: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrMerchantText: {
    fontSize: 12,
    ...FONTS.bold,
    color: colors.primaryAccentText,
    marginTop: 3,
  },
  qrSubText: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 1,
    textAlign: 'center',
  },
  upiWarningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.warningBg,
    padding: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.amberBorder,
  },
  upiWarningText: {
    fontSize: 11,
    color: colors.warningText,
    flex: 1,
  },
  splitSection: {
    gap: 5,
  },
  splitInputsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  splitInputCol: {
    flex: 1,
    gap: 2,
  },
  splitInputLabel: {
    fontSize: 10,
    ...FONTS.bold,
    color: colors.textSecondary,
  },
  splitInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 9,
    paddingHorizontal: 8,
    height: 36,
  },
  splitInputBoxError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  splitInputPrefix: {
    fontSize: 12,
    ...FONTS.bold,
    color: colors.textSecondary,
    marginRight: 3,
  },
  splitInputField: {
    flex: 1,
    fontSize: 13,
    ...FONTS.bold,
    color: colors.textPrimary,
    height: '100%',
    paddingVertical: 0,
  },
  splitErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerBg,
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  splitErrorBannerText: {
    fontSize: 10.5,
    color: colors.danger,
    ...FONTS.medium,
    flex: 1,
  },
  footer: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  completeBtn: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: 11,
    gap: 8,
  },
  completeBtnDisabled: {
    opacity: 0.45,
    backgroundColor: colors.textSecondary,
  },
  completeBtnText: {
    fontSize: 14.5,
    ...FONTS.bold,
    color: colors.onPrimary,
  },
});
