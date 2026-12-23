import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  RotateCcw,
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
  Plus,
  Minus,
  ShoppingBag,
  X,
} from 'lucide-react-native';
import QRCode from 'react-native-qrcode-svg';
import * as Haptics from 'expo-haptics';
import {
  CartItem,
  MenuItem,
  Order,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  UpiConfig,
} from '../types';
import { VegBadge } from './VegBadge';
import { TokenBadge } from './TokenBadge';
import { KojiConfirmModal, KojiConfirmModalProps } from './KojiConfirmModal';
import { CustomerSuggestionsDropdown } from './CustomerSuggestionsDropdown';
import {
  IndexedCustomer,
  buildCustomerIndex,
  getJointCustomerSuggestions,
  normalizePhone,
} from '../utils/customerAutocomplete';
import { getOrders, getUpiConfig } from '../services/storage';
import { subscribeToOrdersSync } from '../services/supabaseSyncService';
import {
  getAutoPrintPreference,
  setAutoPrintPreference,
} from '../services/printService';
import { FONTS } from '../constants/theme';
import { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';

interface TabletOrderPaneProps {
  nextToken: string;
  items: CartItem[];
  totalAmount: number;
  totalQuantity: number;
  menuItems: MenuItem[];
  onIncrement: (item: MenuItem) => void;
  onDecrement: (item: MenuItem) => void;
  onClearCart: () => void;
  onConfirmOrder: (details: {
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

export const TabletOrderPane: React.FC<TabletOrderPaneProps> = ({
  nextToken,
  items,
  totalAmount,
  totalQuantity,
  menuItems,
  onIncrement,
  onDecrement,
  onClearCart,
  onConfirmOrder,
  isSubmitting = false,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [discountPercentInput, setDiscountPercentInput] = useState<string>('');
  const [orderType, setOrderType] = useState<OrderType>('Dine-in');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeSuggestionField, setActiveSuggestionField] = useState<'name' | 'phone' | null>(null);
  const [autoPrint, setAutoPrint] = useState<boolean>(true);
  const [confirmModal, setConfirmModal] = useState<KojiConfirmModalProps | null>(null);

  // Payment selection: UPI, Cash, Split
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<'UPI' | 'Cash' | 'Split' | null>(null);
  const [splitUpiInput, setSplitUpiInput] = useState<string>('');
  const [splitCashInput, setSplitCashInput] = useState<string>('');
  const [upiConfig, setUpiConfig] = useState<UpiConfig>({ upiId: '', merchantName: 'Kōji' });

  const scrollViewRef = useRef<React.ElementRef<typeof ScrollView>>(null);

  const subtotal = useMemo(() => {
    return items.reduce((s, i) => s + i.price * i.quantity, 0);
  }, [items]);

  const rawPercent = parseInt(discountPercentInput, 10) || 0;
  const discountPercent = Math.min(100, Math.max(0, rawPercent));
  const discountAmount = Math.round((subtotal * discountPercent) / 100);
  const finalTotal = Math.max(0, subtotal - discountAmount);

  // Load orders for returning customer autocomplete, autoPrint preference, and upiConfig
  useEffect(() => {
    let isMounted = true;
    const loadOrders = () => {
      getOrders()
        .then((data) => {
          if (isMounted) setOrders(data);
        })
        .catch(() => {});
    };
    loadOrders();
    const unsubOrders = subscribeToOrdersSync(loadOrders);

    return () => {
      isMounted = false;
      unsubOrders();
    };
  }, [nextToken]);

  useEffect(() => {
    let isMounted = true;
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

    return () => {
      isMounted = false;
    };
  }, []);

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

  const upiUri = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${finalTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Token ${nextTokenClean}`)}`
    : '';

  const splitUpiUri =
    upiId && splitUpiNum > 0
      ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(merchantName)}&am=${splitUpiNum.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Token ${nextTokenClean}`)}`
      : '';

  const customerIndex = useMemo(() => buildCustomerIndex(orders), [orders]);

  const filteredSuggestions = useMemo(() => {
    if (!activeSuggestionField) return [];
    return getJointCustomerSuggestions(customerIndex, customerName, customerPhone);
  }, [activeSuggestionField, customerIndex, customerName, customerPhone]);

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
    } catch {}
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
    } catch {}

    onConfirmOrder({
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

    // Reset local inputs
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

  const findMenuItem = (id: string): MenuItem | undefined => {
    return menuItems.find((m) => m.id === id);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      {/* Elevated Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.headerTitle}>Current Order</Text>
          <TokenBadge token={nextToken} variant="apricot" size="md" />
        </View>

        {totalQuantity > 0 && (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onClearCart}
            style={styles.resetButton}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Reset cart"
          >
            <RotateCcw size={16} color={colors.danger} strokeWidth={2.4} />
          </TouchableOpacity>
        )}
      </View>

      {/* Main Body */}
      {items.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconCircle}>
            <ShoppingBag size={32} color={colors.textSecondary} />
          </View>
          <Text style={styles.emptyTitle}>No dishes in cart</Text>
          <Text style={styles.emptySubtitle}>
            Tap dishes from the menu on the left to start building the order.
          </Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollViewRef}
          style={styles.scrollArea}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Cart Items List */}
          <View style={styles.itemsSection}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionLabel}>DISHES ({totalQuantity})</Text>
              <Text style={styles.sectionSubtotal}>₹{subtotal}</Text>
            </View>

            {items.map((cartItem) => {
              const fullItem = findMenuItem(cartItem.id) || {
                id: cartItem.id,
                name: cartItem.name,
                price: cartItem.price,
                isVeg: cartItem.isVeg,
                category: cartItem.category,
                isAvailable: true,
              };

              return (
                <View key={cartItem.id} style={styles.cartItemRow}>
                  <View style={styles.cartItemInfo}>
                    <VegBadge isVeg={cartItem.isVeg} size={11} />
                    <View style={styles.cartItemNameCol}>
                      <Text style={styles.cartItemName} numberOfLines={1}>
                        {cartItem.name}
                      </Text>
                      <Text style={styles.cartItemUnitPrice}>
                        ₹{cartItem.price} each
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cartItemActions}>
                    <View style={styles.stepperPill}>
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => onDecrement(fullItem)}
                        style={styles.stepperBtn}
                      >
                        <Minus size={13} color={colors.primaryAccentText} strokeWidth={2.5} />
                      </TouchableOpacity>

                      <Text style={styles.stepperQty}>{cartItem.quantity}</Text>

                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => onIncrement(fullItem)}
                        style={styles.stepperBtn}
                      >
                        <Plus size={13} color={colors.primaryAccentText} strokeWidth={2.5} />
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.cartItemTotalPrice}>
                      ₹{cartItem.price * cartItem.quantity}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>

          {/* Pricing & Discount Inset */}
          <View style={styles.billSummaryBox}>
            <View style={styles.summaryLineRow}>
              <Text style={styles.summaryLineLabel}>Subtotal</Text>
              <Text style={styles.summaryLineValue}>₹{subtotal}</Text>
            </View>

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

            {discountPercent > 0 && (
              <View style={styles.discountAppliedRow}>
                <Text style={styles.discountAppliedLabel}>
                  Discount ({discountPercent}%)
                </Text>
                <Text style={styles.discountAppliedValue}>-₹{discountAmount}</Text>
              </View>
            )}

            <View style={styles.totalDivider} />

            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total Payable</Text>
              <Text style={styles.totalAmount}>₹{finalTotal}</Text>
            </View>
          </View>

          {/* Customer Details (Mandatory) */}
          <View style={styles.formSection}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionLabel}>CUSTOMER DETAILS</Text>
              <Text style={styles.requiredBadge}>* Required</Text>
            </View>

            {validationError && (
              <View style={styles.errorBanner}>
                <AlertCircle size={13} color={colors.danger} />
                <Text style={styles.errorBannerText}>{validationError}</Text>
              </View>
            )}

            {/* Name input */}
            <View style={styles.inputWrapper}>
              <View style={styles.inputIcon}>
                <User size={15} color={colors.textSecondary} />
              </View>
              <TextInput
                style={styles.input}
                placeholder="Customer Name *"
                placeholderTextColor={colors.textSecondary}
                value={customerName}
                onFocus={() => setActiveSuggestionField('name')}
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
                  <X size={13} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            {/* Suggestions dropdown (Name Search) */}
            {activeSuggestionField === 'name' && filteredSuggestions.length > 0 && (
              <CustomerSuggestionsDropdown
                suggestions={filteredSuggestions}
                onSelect={handleSelectProfile}
                onDismiss={() => setActiveSuggestionField(null)}
              />
            )}

            {/* Phone input */}
            <View style={styles.inputWrapper}>
              <View style={styles.inputIcon}>
                <Phone size={15} color={colors.textSecondary} />
              </View>
              <TextInput
                style={styles.input}
                placeholder="10-Digit Mobile Number *"
                placeholderTextColor={colors.textSecondary}
                value={customerPhone}
                onFocus={() => setActiveSuggestionField('phone')}
                onChangeText={(text) => {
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

            {/* Suggestions dropdown (Phone Search) */}
            {activeSuggestionField === 'phone' && filteredSuggestions.length > 0 && (
              <CustomerSuggestionsDropdown
                suggestions={filteredSuggestions}
                onSelect={handleSelectProfile}
                onDismiss={() => setActiveSuggestionField(null)}
              />
            )}

            {/* Special Instructions multiline */}
            <View style={styles.inputWrapperMultiline}>
              <View style={[styles.inputIcon, { marginTop: 8 }]}>
                <FileText size={15} color={colors.textSecondary} />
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

            {/* Quick note chips */}
            <View style={styles.quickChipsWrapper}>
              {QUICK_NOTES.map((chip) => {
                const isSelected = notes.includes(chip);
                return (
                  <TouchableOpacity
                    key={chip}
                    activeOpacity={0.7}
                    onPress={() => handleQuickNoteTap(chip)}
                    style={[styles.chip, isSelected && styles.chipSelected]}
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
          </View>

          {/* Order Type Chips */}
          <View style={styles.orderTypeSection}>
            <Text style={styles.sectionLabel}>ORDER TYPE</Text>
            <View style={styles.pillsRow}>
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
                      styles.selectorPill,
                      isSelected && styles.selectorPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.selectorPillText,
                        isSelected && styles.selectorPillTextActive,
                      ]}
                    >
                      {type}
                    </Text>
                    {isSelected && (
                      <Check size={12} color={colors.onPrimary} strokeWidth={2.8} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Payment Method Selector */}
          <View style={styles.paymentSection}>
            <Text style={styles.sectionLabel}>PAYMENT</Text>
            <View style={styles.pillsRow}>
              {(['UPI', 'Cash', 'Split'] as const).map((method) => {
                const isSelected = selectedPaymentMethod === method;
                return (
                  <TouchableOpacity
                    key={method}
                    activeOpacity={0.8}
                    onPress={() => handleTogglePaymentMethod(method)}
                    style={[
                      styles.selectorPill,
                      isSelected && styles.selectorPillActive,
                    ]}
                  >
                    {method === 'UPI' && (
                      <QrIcon
                        size={13}
                        color={isSelected ? colors.onPrimary : colors.primaryAccentText}
                        strokeWidth={2.4}
                      />
                    )}
                    {method === 'Cash' && (
                      <Banknote
                        size={13}
                        color={isSelected ? colors.onPrimary : colors.primaryAccentText}
                        strokeWidth={2.4}
                      />
                    )}
                    {method === 'Split' && (
                      <Layers
                        size={13}
                        color={isSelected ? colors.onPrimary : colors.primaryAccentText}
                        strokeWidth={2.4}
                      />
                    )}
                    <Text
                      style={[
                        styles.selectorPillText,
                        isSelected && styles.selectorPillTextActive,
                      ]}
                    >
                      {method}
                    </Text>
                    {isSelected && (
                      <Check size={12} color={colors.onPrimary} strokeWidth={2.8} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* UPI QR Display */}
            {selectedPaymentMethod === 'UPI' && (
              <View style={styles.paymentDetailsContainer}>
                {upiConfig.upiId ? (
                  <View style={styles.upiQrPreviewBox}>
                    <View style={styles.qrCodeWrapper}>
                      <QRCode
                        value={upiUri}
                        size={130}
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
                    <AlertCircle size={14} color={colors.warningText} />
                    <Text style={styles.upiConfigWarningText}>
                      UPI ID not configured in Admin Hub. Order will still be logged as Paid via UPI.
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* Cash Notice */}
            {selectedPaymentMethod === 'Cash' && (
              <View style={styles.paymentDetailsContainer}>
                <View style={styles.cashNoticeBox}>
                  <Banknote size={16} color={colors.success} strokeWidth={2.2} />
                  <Text style={styles.cashNoticeText}>
                    Collect ₹{finalTotal} in cash from customer.
                  </Text>
                </View>
              </View>
            )}

            {/* Split Mode Inputs & QR */}
            {selectedPaymentMethod === 'Split' && (
              <View style={styles.paymentDetailsContainer}>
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

                {isSplitInvalid && (
                  <View style={styles.splitErrorBanner}>
                    <AlertCircle size={12} color={colors.danger} />
                    <Text style={styles.splitErrorBannerText}>
                      {splitTotal > finalTotal
                        ? `Split (₹${splitTotal}) exceeds total by ₹${splitTotal - finalTotal}`
                        : `Split (₹${splitTotal}) is short by ₹${finalTotal - splitTotal}`}
                    </Text>
                  </View>
                )}

                {splitUpiNum > 0 && !isSplitInvalid && (
                  <View style={styles.splitQrPreviewBox}>
                    {upiConfig.upiId ? (
                      <View style={styles.splitQrContent}>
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
                          Remaining ₹{splitCashNum} collected as Cash
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.upiConfigWarning}>
                        <AlertCircle size={13} color={colors.warningText} />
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

          {/* Auto-Print Toggle */}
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
              {autoPrint && <Check size={12} color={colors.onPrimary} strokeWidth={3} />}
            </View>
            <View style={styles.autoPrintTextContainer}>
              <View style={styles.autoPrintTitleRow}>
                <Printer size={13} color={colors.primaryAccentText} />
                <Text style={styles.autoPrintTitle}>Auto-Print Station KOTs</Text>
              </View>
              <Text style={styles.autoPrintSubtitle}>
                Sends split slips to RawBT automatically on order save
              </Text>
            </View>
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* Pinned Confirm Footer */}
      <View style={styles.footer}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={handleConfirmPress}
          disabled={
            isSubmitting ||
            items.length === 0 ||
            (selectedPaymentMethod === 'Split' && isSplitInvalid)
          }
          style={[
            styles.confirmButton,
            (isSubmitting ||
              items.length === 0 ||
              (selectedPaymentMethod === 'Split' && isSplitInvalid)) &&
              styles.confirmButtonDisabled,
          ]}
        >
          <CheckCircle2 size={18} color={colors.onPrimary} strokeWidth={2.4} />
          <Text style={styles.confirmButtonText}>
            {isSubmitting
              ? 'Saving Order...'
              : items.length === 0
              ? `Confirm & Save ${nextTokenClean}`
              : selectedPaymentMethod === 'UPI'
              ? `Confirm & Pay UPI ${nextTokenClean} • ₹${finalTotal}`
              : selectedPaymentMethod === 'Cash'
              ? `Confirm & Pay Cash ${nextTokenClean} • ₹${finalTotal}`
              : selectedPaymentMethod === 'Split'
              ? `Confirm & Pay Split ${nextTokenClean} • ₹${finalTotal}`
              : `Confirm & Save ${nextTokenClean} • ₹${finalTotal}`}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Local Confirmation Modal */}
      {confirmModal && (
        <KojiConfirmModal
          {...confirmModal}
          onClose={() => {
            confirmModal.onClose?.();
            setConfirmModal(null);
          }}
        />
      )}
    </KeyboardAvoidingView>
  );
};

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1.2,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 16,
    color: colors.textPrimary,
    ...FONTS.heavy,
  },
  resetButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.mutedSurface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.mutedSurface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 15,
    color: colors.textPrimary,
    ...FONTS.bold,
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 17,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 12,
    paddingBottom: 20,
  },
  itemsSection: {
    marginBottom: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    ...FONTS.heavy,
    letterSpacing: 0.5,
  },
  sectionSubtotal: {
    fontSize: 12,
    color: colors.primaryAccentText,
    ...FONTS.heavy,
  },
  requiredBadge: {
    fontSize: 10,
    color: colors.danger,
    ...FONTS.bold,
  },
  cartItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.mutedSurface,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cartItemInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginRight: 8,
  },
  cartItemNameCol: {
    flex: 1,
  },
  cartItemName: {
    fontSize: 12.5,
    color: colors.textPrimary,
    ...FONTS.bold,
  },
  cartItemUnitPrice: {
    fontSize: 10,
    color: colors.textSecondary,
    ...FONTS.regular,
  },
  cartItemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepperPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    height: 28,
  },
  stepperBtn: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperQty: {
    fontSize: 12,
    color: colors.textPrimary,
    ...FONTS.heavy,
    paddingHorizontal: 4,
    minWidth: 16,
    textAlign: 'center',
  },
  cartItemTotalPrice: {
    fontSize: 12.5,
    color: colors.primaryAccentText,
    ...FONTS.heavy,
    minWidth: 44,
    textAlign: 'right',
  },
  billSummaryBox: {
    backgroundColor: colors.mutedSurface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    marginBottom: 12,
  },
  summaryLineRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  summaryLineLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    ...FONTS.medium,
  },
  summaryLineValue: {
    fontSize: 12,
    color: colors.textPrimary,
    ...FONTS.semibold,
  },
  discountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  discountRowLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    ...FONTS.medium,
  },
  discountInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: 6,
    height: 26,
  },
  discountInputField: {
    fontSize: 12,
    color: colors.textPrimary,
    ...FONTS.bold,
    minWidth: 26,
    textAlign: 'right',
    padding: 0,
  },
  discountSuffix: {
    fontSize: 11,
    color: colors.textSecondary,
    ...FONTS.bold,
    marginLeft: 2,
  },
  discountAppliedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  discountAppliedLabel: {
    fontSize: 11,
    color: colors.primaryAccentText,
    ...FONTS.medium,
  },
  discountAppliedValue: {
    fontSize: 11,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  totalDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 6,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 13,
    color: colors.textPrimary,
    ...FONTS.heavy,
  },
  totalAmount: {
    fontSize: 17,
    color: colors.primaryAccentText,
    ...FONTS.heavy,
  },
  formSection: {
    marginBottom: 12,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.dangerBg,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 8,
  },
  errorBannerText: {
    fontSize: 11,
    color: colors.danger,
    ...FONTS.semibold,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 38,
    marginBottom: 8,
  },
  inputWrapperMultiline: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    minHeight: 52,
    marginBottom: 8,
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 12.5,
    color: colors.textPrimary,
    ...FONTS.regular,
    padding: 0,
  },
  inputMultiline: {
    paddingTop: 8,
    paddingBottom: 8,
  },
  clearInputBtn: {
    padding: 4,
  },
  phoneCounter: {
    fontSize: 10,
    ...FONTS.bold,
  },
  phoneCounterValid: {
    color: colors.success,
  },
  phoneCounterInvalid: {
    color: colors.textSecondary,
  },
  suggestionsBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 8,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 3,
  },
  suggestionsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginBottom: 4,
  },
  suggestionsHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  suggestionsHeaderTitle: {
    fontSize: 10,
    color: colors.textSecondary,
    ...FONTS.heavy,
  },
  suggestionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  suggestionRowLast: {
    borderBottomWidth: 0,
  },
  suggestionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  suggestionAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionAvatarText: {
    fontSize: 10,
    color: colors.onPrimary,
    ...FONTS.bold,
  },
  suggestionName: {
    fontSize: 12,
    color: colors.textPrimary,
    ...FONTS.semibold,
  },
  suggestionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  suggestionPhone: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  quickChipsWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: colors.chipBg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 10.5,
    color: colors.textPrimary,
    ...FONTS.medium,
  },
  chipTextSelected: {
    color: colors.onPrimary,
    ...FONTS.bold,
  },
  orderTypeSection: {
    marginBottom: 12,
  },
  paymentSection: {
    marginBottom: 12,
  },
  pillsRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
  },
  selectorPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.mutedSurface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selectorPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  selectorPillText: {
    fontSize: 11.5,
    color: colors.primaryAccentText,
    ...FONTS.bold,
  },
  selectorPillTextActive: {
    color: colors.onPrimary,
  },
  paymentDetailsContainer: {
    marginTop: 8,
  },
  upiQrPreviewBox: {
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
  },
  qrCodeWrapper: {
    backgroundColor: '#FFFFFF',
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  qrMerchantText: {
    fontSize: 12,
    color: colors.primaryAccentText,
    ...FONTS.heavy,
    marginTop: 6,
  },
  qrSubText: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  upiConfigWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.warningBg,
    borderRadius: 8,
    padding: 8,
  },
  upiConfigWarningText: {
    flex: 1,
    fontSize: 10.5,
    color: colors.warningText,
  },
  cashNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.successBg,
    borderRadius: 8,
    padding: 8,
  },
  cashNoticeText: {
    flex: 1,
    fontSize: 11,
    color: colors.primaryAccentText,
    ...FONTS.semibold,
  },
  splitInputsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  splitInputCol: {
    flex: 1,
  },
  splitInputLabel: {
    fontSize: 10,
    color: colors.textSecondary,
    ...FONTS.heavy,
    marginBottom: 3,
  },
  splitInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    height: 32,
  },
  splitInputBoxError: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
  },
  splitInputPrefix: {
    fontSize: 11,
    color: colors.textSecondary,
    ...FONTS.bold,
    marginRight: 4,
  },
  splitInputField: {
    flex: 1,
    fontSize: 12,
    color: colors.textPrimary,
    ...FONTS.bold,
    padding: 0,
  },
  splitErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.dangerBg,
    borderRadius: 6,
    padding: 6,
    marginTop: 6,
  },
  splitErrorBannerText: {
    fontSize: 10,
    color: colors.danger,
    ...FONTS.semibold,
  },
  splitQrPreviewBox: {
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: 10,
    padding: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  splitQrContent: {
    alignItems: 'center',
  },
  autoPrintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 8,
    marginBottom: 10,
  },
  autoPrintCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inputBg,
  },
  autoPrintCheckboxActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  autoPrintTextContainer: {
    flex: 1,
  },
  autoPrintTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  autoPrintTitle: {
    fontSize: 11.5,
    color: colors.textPrimary,
    ...FONTS.bold,
  },
  autoPrintSubtitle: {
    fontSize: 9.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
  footer: {
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  confirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    height: 44,
    borderRadius: 10,
  },
  confirmButtonDisabled: {
    backgroundColor: colors.textSecondary,
    opacity: 0.6,
  },
  confirmButtonText: {
    fontSize: 13.5,
    color: colors.onPrimary,
    ...FONTS.bold,
  },
});
