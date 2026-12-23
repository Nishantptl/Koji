import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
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
  User,
  Phone,
  FileText,
  CheckCircle2,
  AlertCircle,
  Printer,
  Check,
  Banknote,
  Layers,
  QrCode as QrIcon,
} from 'lucide-react-native';
import QRCode from 'react-native-qrcode-svg';
import * as Haptics from 'expo-haptics';
import { CartItem, Order, OrderType, PaymentMethod, PaymentStatus, UpiConfig } from '../types';
import { KojiConfirmModal, KojiConfirmModalProps } from './KojiConfirmModal';
import { VegBadge } from './VegBadge';
import { TokenBadge } from './TokenBadge';
import { CustomerSuggestionsDropdown } from './CustomerSuggestionsDropdown';
import {
  IndexedCustomer,
  buildCustomerIndex,
  getJointCustomerSuggestions,
  normalizePhone,
} from '../utils/customerAutocomplete';
import { getOrders, getUpiConfig } from '../services/storage';
import {
  getAutoPrintPreference,
  setAutoPrintPreference,
} from '../services/printService';
import { FONTS, SPACING } from '../constants/theme';
import { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';

interface CheckoutModalProps {
  visible: boolean;
  nextToken: string;
  items: CartItem[];
  totalAmount: number;
  onClose: () => void;
  onConfirm: (details: {
    customerName: string;
    customerPhone: string;
    notes?: string;
    autoPrint?: boolean;
    discount?: number;
    discountPercent?: number;
    subtotal?: number;
    orderType?: OrderType;
    paymentMethod?: PaymentMethod;
    paymentStatus?: PaymentStatus;
    upiPaid?: number;
    cashPaid?: number;
  }) => void;
  isSubmitting?: boolean;
}

const QUICK_NOTES = [
  'Extra Spicy',
  'Mild / Less Spicy',
  'No Cucumber',
  'No Onion/Garlic',
  'Less Ice',
  'Pack Separately',
  'Extra Sauce',
];

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  visible,
  nextToken,
  items,
  totalAmount,
  onClose,
  onConfirm,
  isSubmitting = false,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { isTablet, modalMaxWidth } = useResponsiveLayout();
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [discountPercentInput, setDiscountPercentInput] = useState<string>('');
  const [orderType, setOrderType] = useState<OrderType>('Dine-in');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeSuggestionField, setActiveSuggestionField] = useState<'name' | 'phone' | null>(null);
  const [autoPrint, setAutoPrint] = useState<boolean>(true);
  const [customerSectionY, setCustomerSectionY] = useState<number>(260);
  const [confirmModal, setConfirmModal] = useState<KojiConfirmModalProps | null>(null);

  // Optional Payment Method State (UPI, Cash, Split)
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<'UPI' | 'Cash' | 'Split' | null>(null);
  const [splitUpiInput, setSplitUpiInput] = useState<string>('');
  const [splitCashInput, setSplitCashInput] = useState<string>('');
  const [upiConfig, setUpiConfig] = useState<UpiConfig>({ upiId: '', merchantName: 'Kōji' });

  const scrollViewRef = useRef<React.ElementRef<typeof ScrollView>>(null);

  const scrollToCustomerName = useCallback(() => {
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({
        y: Math.max(0, customerSectionY - 15),
        animated: true,
      });
    }, 120);
  }, [customerSectionY]);

  const scrollToCustomerPhone = useCallback(() => {
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({
        y: Math.max(0, customerSectionY + 70),
        animated: true,
      });
    }, 120);
  }, [customerSectionY]);

  const subtotal = useMemo(() => {
    return items.reduce((s, i) => s + i.price * i.quantity, 0);
  }, [items]);

  const rawPercent = parseInt(discountPercentInput, 10) || 0;
  const discountPercent = Math.min(100, Math.max(0, rawPercent));
  const discountAmount = Math.round((subtotal * discountPercent) / 100);
  const finalTotal = Math.max(0, subtotal - discountAmount);

  // Load orders for returning customer autocomplete, auto-print preference, and UPI config
  useEffect(() => {
    let isMounted = true;
    if (visible) {
      getOrders()
        .then((data) => {
          if (isMounted) setOrders(data);
        })
        .catch(() => {});

      getAutoPrintPreference()
        .then((pref) => {
          if (isMounted) setAutoPrint(pref);
        })
        .catch(() => {});

      getUpiConfig()
        .then((cfg) => {
          if (isMounted && cfg) setUpiConfig(cfg);
        })
        .catch(() => {});
    }
    return () => {
      isMounted = false;
    };
  }, [visible]);

  const handleToggleAutoPrint = () => {
    try {
      Haptics.selectionAsync();
    } catch {}
    const newVal = !autoPrint;
    setAutoPrint(newVal);
    setAutoPrintPreference(newVal);
  };

  const handleTogglePaymentMethod = (method: 'UPI' | 'Cash' | 'Split') => {
    try {
      Haptics.selectionAsync();
    } catch {}

    if (selectedPaymentMethod === method) {
      // Deselect back to Unpaid
      setSelectedPaymentMethod(null);
      setSplitUpiInput('');
      setSplitCashInput('');
    } else {
      setSelectedPaymentMethod(method);
      if (method === 'Split') {
        const half = Math.ceil(finalTotal / 2);
        setSplitUpiInput(String(half));
        setSplitCashInput(String(finalTotal - half));
      } else {
        setSplitUpiInput('');
        setSplitCashInput('');
      }
    }
  };

  const handleSplitUpiChange = (text: string) => {
    const clean = text.replace(/[^0-9]/g, '');
    setSplitUpiInput(clean);
    if (clean) {
      const num = parseInt(clean, 10);
      if (num <= finalTotal) {
        setSplitCashInput(String(finalTotal - num));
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
      if (num <= finalTotal) {
        setSplitUpiInput(String(finalTotal - num));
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
  const isSplitUpiExceeded = splitUpiNum > finalTotal;
  const isSplitCashExceeded = splitCashNum > finalTotal;
  const isSplitTotalExceeded = splitTotal > finalTotal;
  const isSplitInvalid =
    selectedPaymentMethod === 'Split' &&
    (isSplitUpiExceeded ||
      isSplitCashExceeded ||
      isSplitTotalExceeded ||
      splitTotal !== finalTotal ||
      splitTotal <= 0);

  const merchantName = upiConfig.merchantName.trim() || 'Kōji';
  const upiId = upiConfig.upiId.trim();
  const nextTokenClean = nextToken.startsWith('#') ? nextToken : `#${nextToken}`;

  // Standard NPCI UPI URI for full UPI payment
  const upiUri = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${finalTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Token ${nextTokenClean}`)}`
    : '';

  // Dynamic NPCI UPI URI for Split Payment (when splitUpiNum > 0)
  const splitUpiUri = (upiId && splitUpiNum > 0)
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${splitUpiNum.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Token ${nextTokenClean}`)}`
    : '';

  // Deduplicated customer index keyed on orders
  const customerIndex = useMemo(() => buildCustomerIndex(orders), [orders]);

  // Filter returning customer suggestions (joint name prefix + 1-digit phone narrowing)
  const filteredSuggestions = useMemo(() => {
    if (!activeSuggestionField) return [];
    return getJointCustomerSuggestions(customerIndex, customerName, customerPhone);
  }, [activeSuggestionField, customerIndex, customerName, customerPhone]);

  // When matching returning customers appear, keep dropdown smoothly in full view
  useEffect(() => {
    if (activeSuggestionField && filteredSuggestions.length > 0) {
      setTimeout(() => {
        scrollViewRef.current?.scrollTo({
          y: Math.max(
            0,
            activeSuggestionField === 'phone' ? customerSectionY + 45 : customerSectionY - 15
          ),
          animated: true,
        });
      }, 100);
    }
  }, [activeSuggestionField, filteredSuggestions.length, customerSectionY]);

  const handleSelectProfile = (customer: IndexedCustomer) => {
    try {
      Haptics.selectionAsync();
    } catch {}
    setCustomerName(customer.name);
    setCustomerPhone(normalizePhone(customer.phone));
    setActiveSuggestionField(null);
    if (validationError) setValidationError(null);
  };

  const handleQuickNoteTap = (noteText: string) => {
    try {
      Haptics.selectionAsync();
    } catch {
      // Ignore
    }
    setNotes((prev) => {
      if (!prev.trim()) {
        return noteText;
      }
      if (prev.includes(noteText)) {
        return prev
          .replace(noteText, '')
          .replace(/,\s*,/g, ',')
          .replace(/^,\s*|,\s*$/g, '')
          .trim();
      }
      return `${prev.trim()}, ${noteText}`;
    });
  };

  const handleConfirmPress = () => {
    setValidationError(null);
    const trimmedName = customerName.trim();
    const cleanPhone = customerPhone.replace(/\D/g, '');

    // Validation 1: Customer Name is strictly mandatory
    if (!trimmedName) {
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } catch {}
      setValidationError('Please enter customer name');
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Missing Details',
        title: 'Customer Name Required',
        message: 'Customer name is strictly required to confirm this order.',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    // Validation 2: Contact Number is strictly mandatory and exactly 10 digits
    const isValidPhone = /^[0-9]{10}$/.test(cleanPhone);
    if (!isValidPhone) {
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } catch {}
      setValidationError('Please enter a valid 10-digit mobile number');
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Missing Details',
        title: '10-Digit Mobile Number Required',
        message: 'Please enter a valid 10-digit mobile number (Indian standard format e.g. 9876543210).',
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    if (selectedPaymentMethod === 'Split' && isSplitInvalid) {
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } catch {}
      setConfirmModal({
        visible: true,
        variant: 'amber',
        badgeLabel: 'Invalid Split Amount',
        title: 'Check Split Payment',
        message: `Total split amount (₹${splitTotal}) must equal the total bill amount (₹${finalTotal}).`,
        primaryLabel: 'Got It',
        cancelLabel: '',
        onPrimaryPress: () => setConfirmModal(null),
        onClose: () => setConfirmModal(null),
      });
      return;
    }

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {
      // Ignore
    }

    onConfirm({
      customerName: trimmedName,
      customerPhone: cleanPhone,
      notes: notes.trim() || undefined,
      autoPrint,
      discount: discountAmount > 0 ? discountAmount : undefined,
      discountPercent: discountPercent > 0 ? discountPercent : undefined,
      subtotal,
      orderType,
      paymentMethod: selectedPaymentMethod || undefined,
      paymentStatus: selectedPaymentMethod ? 'Paid' : 'Unpaid',
      upiPaid: selectedPaymentMethod === 'UPI' ? finalTotal : selectedPaymentMethod === 'Split' ? splitUpiNum : 0,
      cashPaid: selectedPaymentMethod === 'Cash' ? finalTotal : selectedPaymentMethod === 'Split' ? splitCashNum : 0,
    });

    // Reset form fields
    setCustomerName('');
    setCustomerPhone('');
    setNotes('');
    setDiscountPercentInput('');
    setOrderType('Dine-in');
    setSelectedPaymentMethod(null);
    setSplitUpiInput('');
    setSplitCashInput('');
    setActiveSuggestionField(null);
    setValidationError(null);
  };

  const handleClose = () => {
    setValidationError(null);
    setActiveSuggestionField(null);
    setDiscountPercentInput('');
    setOrderType('Dine-in');
    setSelectedPaymentMethod(null);
    setSplitUpiInput('');
    setSplitCashInput('');
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={handleClose}
      statusBarTranslucent
    >
      <View style={[styles.backdrop, isTablet && styles.tabletBackdrop]}>
        {/* Backdrop Tap Outside Dismissal */}
        <TouchableWithoutFeedback onPress={handleClose}>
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

            {/* Pinned Header */}
            <View style={styles.header}>
              <View style={styles.headerTitleRow}>
                <Text style={styles.headerTitle}>Review Order</Text>
                <TokenBadge token={nextToken} variant="apricot" size="md" />
              </View>
              <TouchableOpacity
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                onPress={handleClose}
                style={styles.closeButton}
                accessibilityLabel="Close review order modal"
              >
                <X size={20} color={colors.primaryAccentText} />
              </TouchableOpacity>
            </View>

            {/* Single Outer ScrollView between Pinned Header and Pinned Footer */}
            <ScrollView
              ref={scrollViewRef}
              style={styles.scrollContent}
              contentContainerStyle={styles.scrollContentContainer}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled={true}
              bounces={true}
              overScrollMode="always"
            >
                {/* Itemized Receipt Preview */}
                <View style={styles.receiptCard}>
                  <Text style={styles.sectionHeader}>ORDER SUMMARY</Text>

                  {items.map((cartItem) => (
                    <View key={cartItem.id} style={styles.receiptItemRow}>
                      <View style={styles.receiptItemLeft}>
                        <VegBadge isVeg={cartItem.isVeg} size={13} />
                        <Text style={styles.receiptItemQty}>
                          {cartItem.quantity}x
                        </Text>
                        <Text
                          style={styles.receiptItemName}
                          numberOfLines={1}
                          ellipsizeMode="tail"
                        >
                          {cartItem.name}
                        </Text>
                      </View>
                      <Text style={styles.receiptItemPrice}>
                        ₹{cartItem.price * cartItem.quantity}
                      </Text>
                    </View>
                  ))}

                  <View style={styles.receiptDivider} />

                  {/* Subtotal Row */}
                  <View style={styles.summaryLineRow}>
                    <Text style={styles.summaryLineLabel}>Subtotal</Text>
                    <Text style={styles.summaryLineValue}>₹{subtotal}</Text>
                  </View>

                  {/* Percentage-based Discount Input Row */}
                  <View style={styles.discountRow}>
                    <Text style={styles.discountRowLabel}>Discount (%)</Text>
                    <View style={styles.discountInputBox}>
                      <TextInput
                        style={styles.discountInputField}
                        placeholder="0"
                        placeholderTextColor={colors.textSecondary}
                        value={discountPercentInput}
                        onChangeText={(t) => {
                          const clean = t.replace(/[^0-9]/g, '');
                          if (!clean) {
                            setDiscountPercentInput('');
                            return;
                          }
                          const val = parseInt(clean, 10);
                          if (val > 100) {
                            setDiscountPercentInput('100');
                          } else {
                            setDiscountPercentInput(clean);
                          }
                        }}
                        keyboardType="numeric"
                        maxLength={3}
                        selectTextOnFocus
                      />
                      <Text style={styles.discountSuffix}>%</Text>
                    </View>
                  </View>

                  {/* Auto-calculated Discount Deduction */}
                  {discountPercent > 0 && (
                    <View style={styles.discountAppliedRow}>
                      <Text style={styles.discountAppliedLabel}>
                        Discount ({discountPercent}%)
                      </Text>
                      <Text style={styles.discountAppliedValue}>-₹{discountAmount}</Text>
                    </View>
                  )}

                  {/* Total Bill Amount (Net) */}
                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>Total Bill Amount</Text>
                    <Text style={styles.totalAmount}>₹{finalTotal}</Text>
                  </View>
                </View>

                {/* Mandatory Customer Details Form */}
                <View
                  style={styles.formSection}
                  onLayout={(event) => {
                    const y = event.nativeEvent.layout.y;
                    if (y > 0) setCustomerSectionY(y);
                  }}
                >
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.sectionHeader}>CUSTOMER DETAILS (MANDATORY)</Text>
                    <Text style={styles.requiredIndicator}>* Required</Text>
                  </View>

                  {/* Validation Error Banner if any */}
                    {validationError && (
                    <View style={styles.errorBanner}>
                      <AlertCircle size={14} color={colors.danger} />
                      <Text style={styles.errorBannerText}>{validationError}</Text>
                    </View>
                  )}

                  {/* Customer Name (Mandatory) */}
                  <View style={styles.inputWrapper}>
                    <View style={styles.inputIcon}>
                      <User size={16} color={colors.textSecondary} />
                    </View>
                    <TextInput
                      style={styles.input}
                      placeholder="Customer Name *"
                      placeholderTextColor={colors.textSecondary}
                      value={customerName}
                      onFocus={() => {
                        setActiveSuggestionField('name');
                        scrollToCustomerName();
                      }}
                      onChangeText={(text) => {
                        setCustomerName(text);
                        setActiveSuggestionField('name');
                        if (validationError) setValidationError(null);
                      }}
                      autoCapitalize="words"
                      returnKeyType="next"
                    />
                    {customerName.length > 0 && (
                      <TouchableOpacity
                        onPress={() => {
                          setCustomerName('');
                          setActiveSuggestionField(null);
                        }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        style={styles.clearInputBtn}
                      >
                        <X size={14} color={colors.textSecondary} />
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Returning Customer Auto-Suggestions Dropdown (Name Search) */}
                  {activeSuggestionField === 'name' && filteredSuggestions.length > 0 && (
                    <CustomerSuggestionsDropdown
                      suggestions={filteredSuggestions}
                      onSelect={handleSelectProfile}
                      onDismiss={() => setActiveSuggestionField(null)}
                    />
                  )}

                  {/* Contact Number (Mandatory 10 Digits) */}
                  <View style={styles.inputWrapper}>
                    <View style={styles.inputIcon}>
                      <Phone size={16} color={colors.textSecondary} />
                    </View>
                    <TextInput
                      style={styles.input}
                      placeholder="10-Digit Mobile Number *"
                      placeholderTextColor={colors.textSecondary}
                      value={customerPhone}
                      onFocus={() => {
                        setActiveSuggestionField('phone');
                        scrollToCustomerPhone();
                      }}
                      onChangeText={(text) => {
                        // Allow only numeric digits
                        const cleaned = text.replace(/[^0-9]/g, '').slice(0, 10);
                        setCustomerPhone(cleaned);
                        setActiveSuggestionField('phone');
                        if (validationError) setValidationError(null);
                      }}
                      keyboardType="numeric"
                      maxLength={10}
                      returnKeyType="next"
                    />
                    {customerPhone.length > 0 && (
                      <Text
                        style={[
                          styles.phoneCounter,
                          customerPhone.length === 10
                            ? styles.phoneCounterValid
                            : styles.phoneCounterInvalid,
                        ]}
                      >
                        {customerPhone.length}/10
                      </Text>
                    )}
                  </View>

                  {/* Returning Customer Auto-Suggestions Dropdown (Phone Search) */}
                  {activeSuggestionField === 'phone' && filteredSuggestions.length > 0 && (
                    <CustomerSuggestionsDropdown
                      suggestions={filteredSuggestions}
                      onSelect={handleSelectProfile}
                      onDismiss={() => setActiveSuggestionField(null)}
                    />
                  )}

                  {/* Cooking / Verbal Notes */}
                  <View style={styles.inputWrapperMultiline}>
                    <View style={[styles.inputIcon, { marginTop: 10 }]}>
                      <FileText size={16} color={colors.textSecondary} />
                    </View>
                    <TextInput
                      style={[styles.input, styles.inputMultiline]}
                      placeholder="Special Instructions (e.g. Extra spicy, no scallions)"
                      placeholderTextColor={colors.textSecondary}
                      value={notes}
                      onChangeText={setNotes}
                      multiline
                      numberOfLines={2}
                    />
                  </View>

                  {/* Quick Note Chips */}
                  <View style={styles.quickChipsWrapper}>
                    {QUICK_NOTES.map((chip) => {
                      const isSelected = notes.includes(chip);
                      return (
                        <TouchableOpacity
                          key={chip}
                          activeOpacity={0.7}
                          onPress={() => handleQuickNoteTap(chip)}
                          style={[
                            styles.chip,
                            isSelected && styles.chipSelected,
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              isSelected && styles.chipTextSelected,
                            ]}
                          >
                            {chip}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Interactive ORDER TYPE Selector */}
                  <View style={styles.orderTypeSectionBox}>
                    <Text style={styles.orderTypeSectionLabel}>ORDER TYPE</Text>
                    <View style={styles.orderTypePillsRow}>
                      {(['Dine-in', 'Parcel', 'Car'] as OrderType[]).map((type) => {
                        const isSelected = orderType === type;
                        return (
                          <TouchableOpacity
                            key={type}
                            activeOpacity={0.8}
                            onPress={() => {
                              try {
                                Haptics.selectionAsync();
                              } catch {}
                              setOrderType(type);
                            }}
                            style={[
                              styles.orderTypeSelectorPill,
                              isSelected && styles.orderTypeSelectorPillActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.orderTypeSelectorPillText,
                                isSelected && styles.orderTypeSelectorPillTextActive,
                              ]}
                            >
                              {type}
                            </Text>
                            {isSelected && (
                              <Check size={13} color={colors.onPrimary} strokeWidth={2.8} />
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* PAYMENT Selector (UPI, Cash, Split) */}
                  <View style={styles.paymentSectionBox}>
                    <Text style={styles.paymentSectionLabel}>PAYMENT</Text>

                    <View style={styles.paymentPillsRow}>
                      {(['UPI', 'Cash', 'Split'] as const).map((method) => {
                        const isSelected = selectedPaymentMethod === method;
                        return (
                          <TouchableOpacity
                            key={method}
                            activeOpacity={0.8}
                            onPress={() => handleTogglePaymentMethod(method)}
                            style={[
                              styles.paymentSelectorPill,
                              isSelected && styles.paymentSelectorPillActive,
                            ]}
                          >
                            {method === 'UPI' && (
                              <QrIcon size={14} color={isSelected ? colors.onPrimary : colors.primaryAccentText} strokeWidth={2.4} />
                            )}
                            {method === 'Cash' && (
                              <Banknote size={14} color={isSelected ? colors.onPrimary : colors.primaryAccentText} strokeWidth={2.4} />
                            )}
                            {method === 'Split' && (
                              <Layers size={14} color={isSelected ? colors.onPrimary : colors.primaryAccentText} strokeWidth={2.4} />
                            )}
                            <Text
                              style={[
                                styles.paymentSelectorPillText,
                                isSelected && styles.paymentSelectorPillTextActive,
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

                    {/* Behavior when selected */}
                    {selectedPaymentMethod === 'UPI' && (
                      <View style={styles.paymentDetailsContainer}>
                        {upiConfig.upiId ? (
                          <View style={styles.upiQrPreviewBox}>
                            <View style={styles.qrCodeWrapper}>
                              <QRCode
                                value={upiUri}
                                size={140}
                                color="#11381E"
                                backgroundColor="#FFFFFF"
                              />
                            </View>
                            <Text style={styles.qrMerchantText}>
                              {merchantName} • ₹{finalTotal}
                            </Text>
                            <Text style={styles.qrSubText}>
                              Customer scans to pay ₹{finalTotal} via UPI
                            </Text>
                          </View>
                        ) : (
                          <View style={styles.upiConfigWarning}>
                            <AlertCircle size={15} color={colors.warningText} />
                            <Text style={styles.upiConfigWarningText}>
                              UPI ID not configured in Admin Hub. Order will still be saved as Paid via UPI.
                            </Text>
                          </View>
                        )}
                      </View>
                    )}

                    {selectedPaymentMethod === 'Cash' && (
                      <View style={styles.paymentDetailsContainer}>
                        <View style={styles.cashNoticeBox}>
                          <Banknote size={18} color={colors.success} strokeWidth={2.2} />
                          <Text style={styles.cashNoticeText}>
                            Collect ₹{finalTotal} in cash from the customer.
                          </Text>
                        </View>
                      </View>
                    )}

                    {selectedPaymentMethod === 'Split' && (
                      <View style={styles.paymentDetailsContainer}>
                        {/* Split Inputs */}
                        <View style={styles.splitInputsRow}>
                          <View style={styles.splitInputCol}>
                            <Text style={styles.splitInputLabel}>UPI ₹</Text>
                            <View
                              style={[
                                styles.splitInputBox,
                                isSplitUpiExceeded && styles.splitInputBoxError,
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
                                isSplitCashExceeded && styles.splitInputBoxError,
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

                        {/* Validation message if split sum doesn't match total */}
                        {isSplitInvalid && (
                          <View style={styles.splitErrorBanner}>
                            <AlertCircle size={13} color={colors.danger} />
                            <Text style={styles.splitErrorBannerText}>
                              {splitTotal > finalTotal
                                ? `Total split (₹${splitTotal}) exceeds bill (₹${finalTotal}) by ₹${splitTotal - finalTotal}`
                                : `Total split (₹${splitTotal}) is short of bill (₹${finalTotal}) by ₹${finalTotal - splitTotal}`}
                            </Text>
                          </View>
                        )}

                        {/* Dynamic UPI QR for split portion */}
                        {splitUpiNum > 0 && !isSplitInvalid && (
                          <View style={styles.splitQrPreviewBox}>
                            {upiConfig.upiId ? (
                              <View style={styles.splitQrContent}>
                                <View style={styles.qrCodeWrapper}>
                                  <QRCode
                                    value={splitUpiUri}
                                    size={120}
                                    color="#11381E"
                                    backgroundColor="#FFFFFF"
                                  />
                                </View>
                                <Text style={styles.qrMerchantText}>
                                  Scan to pay ₹{splitUpiNum} via UPI
                                </Text>
                                <Text style={styles.qrSubText}>
                                  Remaining ₹{splitCashNum} collected as Cash
                                </Text>
                              </View>
                            ) : (
                              <View style={styles.upiConfigWarning}>
                                <AlertCircle size={14} color={colors.warningText} />
                                <Text style={styles.upiConfigWarningText}>
                                  UPI ID not configured in Admin Hub.
                                </Text>
                              </View>
                            )}
                          </View>
                        )}
                      </View>
                    )}
                  </View>

                  {/* Auto-Print Station KOTs Toggle */}
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={handleToggleAutoPrint}
                    style={styles.autoPrintRow}
                  >
                    <View
                      style={[
                        styles.autoPrintCheckbox,
                        autoPrint && styles.autoPrintCheckboxActive,
                      ]}
                    >
                      {autoPrint && (
                        <Check size={13} color={colors.onPrimary} strokeWidth={3} />
                      )}
                    </View>
                    <View style={styles.autoPrintTextContainer}>
                      <View style={styles.autoPrintTitleRow}>
                        <Printer size={14} color={colors.primaryAccentText} />
                        <Text style={styles.autoPrintTitle}>
                          Auto-Print Station KOTs
                        </Text>
                      </View>
                      <Text style={styles.autoPrintSubtitle}>
                        Directly dispatches split slips (Veg Sushi, Non-Veg Sushi, Wok) to RawBT
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </ScrollView>

              {/* Bottom Confirm Action */}
              <View style={styles.footer}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={handleConfirmPress}
                  disabled={isSubmitting || items.length === 0 || (selectedPaymentMethod === 'Split' && isSplitInvalid)}
                  style={[
                    styles.confirmButton,
                    (isSubmitting || items.length === 0 || (selectedPaymentMethod === 'Split' && isSplitInvalid)) &&
                      styles.confirmButtonDisabled,
                  ]}
                >
                  <CheckCircle2 size={20} color={colors.onPrimary} strokeWidth={2.4} />
                  <Text style={styles.confirmButtonText}>
                    {isSubmitting
                      ? 'Saving Order...'
                      : selectedPaymentMethod === 'UPI'
                      ? `Confirm & Pay UPI ${nextToken} • ₹${finalTotal}`
                      : selectedPaymentMethod === 'Cash'
                      ? `Confirm & Pay Cash ${nextToken} • ₹${finalTotal}`
                      : selectedPaymentMethod === 'Split'
                      ? `Confirm & Pay Split ${nextToken} • ₹${finalTotal}`
                      : `Confirm & Save ${nextToken} • ₹${finalTotal}`}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>

        {/* Universal Kōji Confirmation / Notice Modal */}
        {confirmModal && (
          <KojiConfirmModal
            {...confirmModal}
            onClose={() => {
              confirmModal.onClose?.();
              setConfirmModal(null);
            }}
          />
        )}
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
    paddingTop: 10,
    paddingBottom: 4,
  },
  dragBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontSize: 18,
    color: colors.textPrimary,
    ...FONTS.heavy,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.chipBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    flexShrink: 1,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
  },
  scrollContentContainer: {
    paddingBottom: 48,
  },
  receiptCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: SPACING.lg,
  },
  sectionHeader: {
    fontSize: 11,
    color: colors.textSecondary,
    ...FONTS.bold,
    letterSpacing: 0.8,
    marginBottom: SPACING.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  requiredIndicator: {
    fontSize: 10,
    color: colors.danger,
    ...FONTS.bold,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerBg,
    borderColor: colors.danger,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: SPACING.sm,
  },
  errorBannerText: {
    fontSize: 11,
    color: colors.danger,
    ...FONTS.semibold,
  },
  receiptItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  receiptItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    paddingRight: SPACING.md,
  },
  receiptItemQty: {
    fontSize: 13,
    color: colors.warningText,
    ...FONTS.bold,
    minWidth: 22,
  },
  receiptItemName: {
    fontSize: 14,
    color: colors.textPrimary,
    ...FONTS.medium,
    flex: 1,
  },
  receiptItemPrice: {
    fontSize: 14,
    color: colors.textPrimary,
    ...FONTS.bold,
  },
  receiptDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: SPACING.md,
    borderStyle: 'dashed',
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  totalLabel: {
    fontSize: 15,
    color: colors.textPrimary,
    ...FONTS.bold,
  },
  totalAmount: {
    fontSize: 20,
    color: colors.primaryAccentText,
    ...FONTS.heavy,
  },
  formSection: {
    marginBottom: SPACING.xl,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderRadius: 12,
    borderWidth: 1.2,
    borderColor: colors.border,
    marginBottom: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  clearInputBtn: {
    padding: 6,
  },
  suggestionsBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.amberBorder,
    marginTop: -4,
    marginBottom: SPACING.sm,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  suggestionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.warningBg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  suggestionsHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  suggestionsHeaderTitle: {
    fontSize: 10,
    color: colors.warningText,
    ...FONTS.heavy,
    letterSpacing: 0.6,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  suggestionRowLast: {
    borderBottomWidth: 0,
  },
  suggestionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  suggestionAvatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionAvatarText: {
    fontSize: 10,
    color: colors.warningText,
    ...FONTS.bold,
  },
  suggestionName: {
    fontSize: 13,
    color: colors.textPrimary,
    ...FONTS.bold,
  },
  suggestionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  suggestionPhone: {
    fontSize: 11,
    color: colors.textSecondary,
    ...FONTS.medium,
  },
  phoneCounter: {
    fontSize: 11,
    ...FONTS.bold,
    marginLeft: 6,
  },
  phoneCounterValid: {
    color: colors.success,
  },
  phoneCounterInvalid: {
    color: colors.textSecondary,
  },
  inputWrapperMultiline: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.inputBg,
    borderRadius: 12,
    borderWidth: 1.2,
    borderColor: colors.border,
    marginBottom: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  inputIcon: {
    marginRight: SPACING.sm,
  },
  input: {
    flex: 1,
    height: 44,
    fontSize: 14,
    color: colors.textPrimary,
    ...FONTS.regular,
  },
  inputMultiline: {
    height: 64,
    textAlignVertical: 'top',
    paddingTop: 10,
  },
  quickChipsWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.chipBg,
  },
  chipSelected: {
    borderColor: colors.amberBorder,
    backgroundColor: colors.warningBg,
  },
  chipText: {
    fontSize: 11,
    color: colors.textPrimary,
    ...FONTS.medium,
  },
  chipTextSelected: {
    color: colors.warningText,
    ...FONTS.bold,
  },
  autoPrintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    marginTop: SPACING.md,
    gap: 12,
  },
  autoPrintCheckbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.8,
    borderColor: colors.primary,
    backgroundColor: colors.inputBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoPrintCheckboxActive: {
    backgroundColor: colors.primary,
  },
  autoPrintTextContainer: {
    flex: 1,
  },
  autoPrintTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  autoPrintTitle: {
    fontSize: 13,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  autoPrintSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    ...FONTS.regular,
    lineHeight: 15,
  },
  footer: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.sm,
    paddingBottom: Platform.OS === 'ios' ? 24 : 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  confirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  confirmButtonDisabled: {
    opacity: 0.6,
  },
  confirmButtonText: {
    fontSize: 16,
    color: colors.onPrimary,
    ...FONTS.heavy,
    letterSpacing: 0.3,
  },
  summaryLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  summaryLineLabel: {
    fontSize: 13.5,
    color: colors.textSecondary,
    ...FONTS.medium,
  },
  summaryLineValue: {
    fontSize: 14,
    color: colors.textPrimary,
    ...FONTS.bold,
  },
  discountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    marginTop: 2,
  },
  discountRowLabel: {
    fontSize: 13.5,
    color: colors.textSecondary,
    ...FONTS.medium,
  },
  discountInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1.2,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 34,
    minWidth: 90,
  },
  discountPrefix: {
    fontSize: 13,
    color: colors.textSecondary,
    ...FONTS.bold,
    marginRight: 4,
  },
  discountSuffix: {
    fontSize: 13,
    color: colors.textSecondary,
    ...FONTS.bold,
    marginLeft: 4,
  },
  discountInputField: {
    fontSize: 13,
    color: colors.textPrimary,
    ...FONTS.bold,
    padding: 0,
    minWidth: 40,
    flex: 1,
  },
  discountAppliedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  discountAppliedLabel: {
    fontSize: 13,
    color: colors.danger,
    ...FONTS.medium,
  },
  discountAppliedValue: {
    fontSize: 13.5,
    color: colors.danger,
    ...FONTS.bold,
  },
  orderTypeSectionBox: {
    marginTop: SPACING.md,
    marginBottom: SPACING.xs,
  },
  orderTypeSectionLabel: {
    fontSize: 11,
    color: colors.textPrimary,
    ...FONTS.heavy,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  orderTypePillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orderTypeSelectorPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.mutedSurface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 10,
  },
  orderTypeSelectorPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  orderTypeSelectorPillText: {
    fontSize: 13,
    color: colors.textSecondary,
    ...FONTS.bold,
  },
  orderTypeSelectorPillTextActive: {
    color: colors.onPrimary,
  },
  paymentSectionBox: {
    marginTop: SPACING.md,
    marginBottom: SPACING.xs,
  },
  paymentSectionLabel: {
    fontSize: 11,
    color: colors.textPrimary,
    ...FONTS.heavy,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  paymentPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  paymentSelectorPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.mutedSurface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 10,
  },
  paymentSelectorPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  paymentSelectorPillText: {
    fontSize: 13,
    color: colors.textSecondary,
    ...FONTS.bold,
  },
  paymentSelectorPillTextActive: {
    color: colors.onPrimary,
  },
  paymentDetailsContainer: {
    marginTop: 10,
    gap: 8,
  },
  upiQrPreviewBox: {
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  qrCodeWrapper: {
    padding: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrMerchantText: {
    fontSize: 13,
    ...FONTS.bold,
    color: colors.primaryAccentText,
    marginTop: 6,
  },
  qrSubText: {
    fontSize: 11,
    ...FONTS.regular,
    color: colors.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  upiConfigWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.warningBg,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.amberBorder,
  },
  upiConfigWarningText: {
    fontSize: 11.5,
    color: colors.warningText,
    flex: 1,
    ...FONTS.medium,
  },
  cashNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successBg,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.success,
  },
  cashNoticeText: {
    fontSize: 12.5,
    ...FONTS.bold,
    color: colors.primaryAccentText,
    flex: 1,
  },
  splitInputsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  splitInputCol: {
    flex: 1,
    gap: 4,
  },
  splitInputLabel: {
    fontSize: 11,
    ...FONTS.bold,
    color: colors.textSecondary,
  },
  splitInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 42,
  },
  splitInputBoxError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  splitInputPrefix: {
    fontSize: 13,
    ...FONTS.bold,
    color: colors.textSecondary,
    marginRight: 4,
  },
  splitInputField: {
    flex: 1,
    fontSize: 14,
    ...FONTS.bold,
    color: colors.textPrimary,
    height: '100%',
  },
  splitErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerBg,
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  splitErrorBannerText: {
    fontSize: 11,
    ...FONTS.medium,
    color: colors.danger,
    flex: 1,
  },
  splitQrPreviewBox: {
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 4,
  },
  splitQrContent: {
    alignItems: 'center',
  },
});
