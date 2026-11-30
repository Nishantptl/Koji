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
  saveExpressDrinkSale,
  getUpiConfig,
} from '../services/storage';
import { COLORS, FONTS, SPACING } from '../constants/theme';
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
  const { isTablet, modalMaxWidth } = useResponsiveLayout();
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [upiConfig, setUpiConfig] = useState<UpiConfig>({
    upiId: '',
    merchantName: 'Kōji',
  });

  const [waterQty, setWaterQty] = useState<number>(0);
  const [dietCokeQty, setDietCokeQty] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'UPI' | 'Split'>('Cash');
  const [splitUpiInput, setSplitUpiInput] = useState<string>('');
  const [splitCashInput, setSplitCashInput] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Load menu items and UPI config whenever opened
  useEffect(() => {
    let isMounted = true;
    if (visible) {
      Promise.all([
        getMenuItems(),
        getUpiConfig(),
      ])
        .then(([items, cfg]) => {
          if (isMounted) {
            setMenuItems(items);
            setUpiConfig(cfg);
          }
        })
        .catch(() => {});
    }
    return () => {
      isMounted = false;
    };
  }, [visible]);

  // Dynamic price lookup from AsyncStorage with sensible defaults
  const waterMenuItem = useMemo(() => {
    return (
      menuItems.find((m) => m.name.trim().toLowerCase() === 'water bottle') ||
      menuItems.find((m) => m.name.toLowerCase().includes('water'))
    );
  }, [menuItems]);

  const dietCokeMenuItem = useMemo(() => {
    return (
      menuItems.find((m) => m.name.trim().toLowerCase() === 'diet coke') ||
      menuItems.find((m) => m.name.toLowerCase().includes('coke'))
    );
  }, [menuItems]);

  const waterPrice = waterMenuItem ? waterMenuItem.price : 20;
  const dietCokePrice = dietCokeMenuItem ? dietCokeMenuItem.price : 40;

  const totalQty = waterQty + dietCokeQty;
  const totalAmount = waterQty * waterPrice + dietCokeQty * dietCokePrice;

  // Steppers
  const handleAdjustWater = (delta: number) => {
    try {
      Haptics.selectionAsync();
    } catch {}
    setWaterQty((prev) => {
      const next = Math.max(0, prev + delta);
      const nextTotal = next * waterPrice + dietCokeQty * dietCokePrice;
      if (paymentMethod === 'Split' && nextTotal > 0) {
        const half = Math.ceil(nextTotal / 2);
        setSplitUpiInput(String(half));
        setSplitCashInput(String(nextTotal - half));
      }
      return next;
    });
  };

  const handleAdjustDietCoke = (delta: number) => {
    try {
      Haptics.selectionAsync();
    } catch {}
    setDietCokeQty((prev) => {
      const next = Math.max(0, prev + delta);
      const nextTotal = waterQty * waterPrice + next * dietCokePrice;
      if (paymentMethod === 'Split' && nextTotal > 0) {
        const half = Math.ceil(nextTotal / 2);
        setSplitUpiInput(String(half));
        setSplitCashInput(String(nextTotal - half));
      }
      return next;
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
    setWaterQty(0);
    setDietCokeQty(0);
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
      const savedOrder = await saveExpressDrinkSale({
        waterQty,
        dietCokeQty,
        waterPrice,
        dietCokePrice,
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
      setWaterQty(0);
      setDietCokeQty(0);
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
          <View style={[styles.sheetContainer, isTablet && { maxWidth: modalMaxWidth, width: '90%', alignSelf: 'center', borderRadius: 20 }]}>
            {/* Sheet Drag Indicator */}
            <View style={styles.dragBarContainer}>
              <View style={styles.dragBar} />
            </View>

            {/* Header */}
            <View style={styles.header}>
              <View style={styles.headerTitleRow}>
                <View style={styles.headerIconCircle}>
                  <CupSoda size={18} color={COLORS.forest} strokeWidth={2.4} />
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
                <X size={20} color={COLORS.forest} />
              </TouchableOpacity>
            </View>

            {/* Scrollable Content */}
            <ScrollView
              style={styles.scrollContent}
              contentContainerStyle={styles.scrollContentContainer}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Beverage Stepper Cards */}
              <View style={styles.stepperCardsContainer}>
                {/* 1. Water Bottle Card */}
                <View
                  style={[
                    styles.drinkCard,
                    waterQty > 0 && styles.drinkCardActiveWater,
                  ]}
                >
                  <View style={styles.drinkCardLeft}>
                    <View style={styles.waterIconCircle}>
                      <Droplets size={18} color="#0284C7" strokeWidth={2.4} />
                    </View>
                    <View style={styles.drinkInfoStack}>
                      <Text style={styles.drinkName}>Water Bottle</Text>
                      <Text style={styles.drinkPrice}>
                        ₹{waterPrice} each
                        {waterQty > 0 ? ` • ₹${waterQty * waterPrice}` : ''}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.stepperGroup}>
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => handleAdjustWater(-1)}
                      disabled={waterQty <= 0}
                      style={[
                        styles.stepperBtn,
                        waterQty <= 0 && styles.stepperBtnDisabled,
                      ]}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel="Decrease water quantity"
                    >
                      <Minus
                        size={14}
                        color={waterQty <= 0 ? COLORS.slate : COLORS.forest}
                        strokeWidth={2.6}
                      />
                    </TouchableOpacity>

                    <Text style={styles.stepperCountText}>{waterQty}</Text>

                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => handleAdjustWater(1)}
                      style={[styles.stepperBtn, styles.stepperBtnPlus]}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel="Increase water quantity"
                    >
                      <Plus size={14} color={COLORS.forest} strokeWidth={2.6} />
                    </TouchableOpacity>
                  </View>
                </View>

                {/* 2. Diet Coke Card */}
                <View
                  style={[
                    styles.drinkCard,
                    dietCokeQty > 0 && styles.drinkCardActiveCoke,
                  ]}
                >
                  <View style={styles.drinkCardLeft}>
                    <View style={styles.cokeIconCircle}>
                      <CupSoda size={18} color="#DC2626" strokeWidth={2.4} />
                    </View>
                    <View style={styles.drinkInfoStack}>
                      <Text style={styles.drinkName}>Diet Coke</Text>
                      <Text style={styles.drinkPrice}>
                        ₹{dietCokePrice} each
                        {dietCokeQty > 0 ? ` • ₹${dietCokeQty * dietCokePrice}` : ''}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.stepperGroup}>
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => handleAdjustDietCoke(-1)}
                      disabled={dietCokeQty <= 0}
                      style={[
                        styles.stepperBtn,
                        dietCokeQty <= 0 && styles.stepperBtnDisabled,
                      ]}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel="Decrease Diet Coke quantity"
                    >
                      <Minus
                        size={14}
                        color={dietCokeQty <= 0 ? COLORS.slate : COLORS.forest}
                        strokeWidth={2.6}
                      />
                    </TouchableOpacity>

                    <Text style={styles.stepperCountText}>{dietCokeQty}</Text>

                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() => handleAdjustDietCoke(1)}
                      style={[styles.stepperBtn, styles.stepperBtnPlus]}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel="Increase Diet Coke quantity"
                    >
                      <Plus size={14} color={COLORS.forest} strokeWidth={2.6} />
                    </TouchableOpacity>
                  </View>
                </View>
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
                            color={isSelected ? COLORS.white : COLORS.forest}
                            strokeWidth={2.4}
                          />
                        )}
                        {method === 'UPI' && (
                          <QrIcon
                            size={14}
                            color={isSelected ? COLORS.white : COLORS.forest}
                            strokeWidth={2.4}
                          />
                        )}
                        {method === 'Split' && (
                          <Layers
                            size={14}
                            color={isSelected ? COLORS.white : COLORS.forest}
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
                          <Check size={13} color={COLORS.white} strokeWidth={2.8} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Cash Details */}
                {paymentMethod === 'Cash' && totalAmount > 0 && (
                  <View style={styles.cashNoticeBox}>
                    <Banknote size={18} color="#15803D" strokeWidth={2.2} />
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
                            size={150}
                            color={COLORS.forest}
                            backgroundColor={COLORS.white}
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
                        <AlertCircle size={15} color={COLORS.amber} />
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
                            placeholderTextColor={COLORS.slate}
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
                            placeholderTextColor={COLORS.slate}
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
                        <AlertCircle size={13} color={COLORS.danger} />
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
                            size={115}
                            color={COLORS.forest}
                            backgroundColor={COLORS.white}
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
                <CheckCircle2 size={20} color={COLORS.white} strokeWidth={2.4} />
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

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: COLORS.overlay,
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
    backgroundColor: COLORS.ivory,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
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
    paddingTop: 10,
    paddingBottom: 4,
  },
  dragBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  headerIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  headerTitleStack: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 16,
    color: COLORS.forest,
    ...FONTS.bold,
  },
  headerSubtitle: {
    fontSize: 11.5,
    color: COLORS.slate,
    ...FONTS.regular,
    marginTop: 1,
  },
  closeButton: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  scrollContent: {
    maxHeight: 520,
  },
  scrollContentContainer: {
    paddingHorizontal: SPACING.xl,
    paddingTop: 8,
    paddingBottom: 8,
  },
  stepperCardsContainer: {
    gap: 8,
    marginTop: 4,
  },
  drinkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 8,
  },
  drinkCardActiveWater: {
    borderColor: '#38BDF8',
    backgroundColor: '#F0F9FF',
  },
  drinkCardActiveCoke: {
    borderColor: '#F87171',
    backgroundColor: '#FEF2F2',
  },
  drinkCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  waterIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cokeIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  drinkInfoStack: {
    flex: 1,
  },
  drinkName: {
    fontSize: 15,
    ...FONTS.bold,
    color: COLORS.forest,
  },
  drinkPrice: {
    fontSize: 12,
    color: COLORS.slate,
    ...FONTS.medium,
    marginTop: 1,
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.canvas,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: 2,
    gap: 3,
    height: 34,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnPlus: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  stepperBtnDisabled: {
    opacity: 0.35,
    backgroundColor: COLORS.canvas,
  },
  stepperCountText: {
    fontSize: 16,
    ...FONTS.heavy,
    color: COLORS.forest,
    minWidth: 26,
    textAlign: 'center',
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.white,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  totalLabel: {
    fontSize: 10.5,
    color: COLORS.organic,
    ...FONTS.heavy,
    letterSpacing: 0.6,
  },
  totalSubtext: {
    fontSize: 11,
    color: COLORS.slate,
    ...FONTS.regular,
  },
  totalAmountText: {
    fontSize: 20,
    ...FONTS.heavy,
    color: COLORS.forest,
  },
  paymentSectionBox: {
    marginTop: 2,
    gap: 6,
  },
  paymentSectionLabel: {
    fontSize: 10.5,
    color: COLORS.organic,
    ...FONTS.heavy,
    letterSpacing: 0.6,
    marginBottom: 2,
  },
  paymentPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  paymentPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 7,
  },
  paymentPillActive: {
    backgroundColor: COLORS.forest,
    borderColor: COLORS.forest,
  },
  paymentPillText: {
    fontSize: 12.5,
    color: COLORS.slate,
    ...FONTS.bold,
  },
  paymentPillTextActive: {
    color: COLORS.white,
  },
  cashNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F0FDF4',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#86EFAC',
    marginTop: 4,
  },
  cashNoticeText: {
    fontSize: 12,
    ...FONTS.bold,
    color: '#166534',
    flex: 1,
  },
  upiQrBox: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    marginTop: 4,
  },
  upiQrContent: {
    alignItems: 'center',
  },
  qrCodeWrapper: {
    padding: 6,
    backgroundColor: COLORS.white,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrMerchantText: {
    fontSize: 12.5,
    ...FONTS.bold,
    color: COLORS.forest,
    marginTop: 4,
  },
  qrSubText: {
    fontSize: 10.5,
    color: COLORS.slate,
    marginTop: 1,
    textAlign: 'center',
  },
  upiWarningBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFBEB',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  upiWarningText: {
    fontSize: 11.5,
    color: '#92400E',
    flex: 1,
  },
  splitSection: {
    gap: 6,
  },
  splitInputsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  splitInputCol: {
    flex: 1,
    gap: 3,
  },
  splitInputLabel: {
    fontSize: 10.5,
    ...FONTS.bold,
    color: COLORS.slate,
  },
  splitInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 8,
    height: 38,
  },
  splitInputBoxError: {
    borderColor: COLORS.danger,
    backgroundColor: '#FEF2F2',
  },
  splitInputPrefix: {
    fontSize: 12.5,
    ...FONTS.bold,
    color: COLORS.slate,
    marginRight: 3,
  },
  splitInputField: {
    flex: 1,
    fontSize: 13.5,
    ...FONTS.bold,
    color: COLORS.forest,
    height: '100%',
    paddingVertical: 0,
  },
  splitErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  splitErrorBannerText: {
    fontSize: 11,
    color: COLORS.danger,
    ...FONTS.medium,
    flex: 1,
  },
  footer: {
    paddingHorizontal: SPACING.xl,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    backgroundColor: COLORS.ivory,
  },
  completeBtn: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.forest,
    borderRadius: 12,
    gap: 8,
  },
  completeBtnDisabled: {
    opacity: 0.45,
    backgroundColor: COLORS.slate,
  },
  completeBtnText: {
    fontSize: 15,
    ...FONTS.bold,
    color: COLORS.white,
  },
});
