import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Image, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Plus, Minus, Utensils, Ban, PauseCircle } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { MenuItem } from '../types';
import { getMenuItemImage } from '../data/menuImages';
import { getMenuItemAvailabilityStatus } from '../services/orderMerge';
import { MenuItemVariant } from '../utils/groupMenuItems';
import { VegBadge } from './VegBadge';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

interface MenuItemCardProps {
  item: MenuItem;
  quantity: number;
  baseName?: string;
  variants?: MenuItemVariant[];
  cartQuantities?: Record<string, number>;
  onIncrement: (item: MenuItem) => void;
  onDecrement: (item: MenuItem) => void;
  onOffMenuPress?: (item: MenuItem) => void;
  style?: StyleProp<ViewStyle>;
}

export const MenuItemCard: React.FC<MenuItemCardProps> = React.memo(({
  item,
  quantity,
  baseName,
  variants,
  cartQuantities,
  onIncrement,
  onDecrement,
  onOffMenuPress,
  style,
}) => {
  const { isTablet } = useResponsiveLayout();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const hasVariants = Boolean(variants && variants.length >= 2);

  // Pick first available variant as initial default for grouped cards
  const defaultVariantId = useMemo(() => {
    if (!hasVariants || !variants) return item.id;
    const firstAvailable = variants.find(
      (v) => getMenuItemAvailabilityStatus(v.item) === 'available'
    );
    return (firstAvailable ?? variants[0]).item.id;
  }, [hasVariants, variants, item.id]);

  const [selectedVariantId, setSelectedVariantId] = useState<string>(defaultVariantId);

  const activeItem = useMemo(() => {
    if (!hasVariants || !variants) return item;
    const found = variants.find((v) => v.item.id === selectedVariantId);
    if (found && getMenuItemAvailabilityStatus(found.item) === 'available') {
      return found.item;
    }
    const firstAvailable = variants.find(
      (v) => getMenuItemAvailabilityStatus(v.item) === 'available'
    );
    return firstAvailable ? firstAvailable.item : (found ? found.item : variants[0].item);
  }, [hasVariants, variants, selectedVariantId, item]);

  const activeQty = hasVariants
    ? (cartQuantities?.[activeItem.id] ?? 0)
    : quantity;

  const anyVariantInCart = useMemo(() => {
    if (!hasVariants || !variants) return quantity > 0;
    return variants.some((v) => (cartQuantities?.[v.item.id] ?? 0) > 0);
  }, [hasVariants, variants, cartQuantities, quantity]);

  const availabilityStatus = getMenuItemAvailabilityStatus(activeItem);
  const isAvailable = availabilityStatus === 'available';
  const isSoldOut = availabilityStatus === 'sold_out';
  const isOffMenu = availabilityStatus === 'off_menu';
  const localImg = getMenuItemImage(activeItem.id);
  const displayTitle = hasVariants && baseName ? baseName : activeItem.name;

  const handleSelectVariant = (variantItem: MenuItem) => {
    try {
      Haptics.selectionAsync();
    } catch {
      // Ignore
    }
    setSelectedVariantId(variantItem.id);
  };

  const handleMinus = (e: any) => {
    e.stopPropagation?.();
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      // Ignore
    }
    onDecrement(activeItem);
  };

  const handlePlus = (e: any) => {
    e.stopPropagation?.();
    if (!isAvailable) {
      if (isOffMenu) {
        onOffMenuPress?.(activeItem);
      }
      return;
    }
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      // Ignore
    }
    onIncrement(activeItem);
  };

  const handleOffMenuTap = () => {
    if (!isOffMenu || hasVariants) return;
    try {
      Haptics.selectionAsync();
    } catch {
      // Ignore
    }
    onOffMenuPress?.(activeItem);
  };

  const cardContent = (
    <View style={styles.contentRow}>
      {/* Left Column: Dish photo thumbnail (square with rounded corners, 56x56) */}
      <View style={styles.thumbnailWrapper}>
        {localImg ? (
          <Image
            source={localImg}
            style={styles.thumbnail}
            resizeMode="cover"
            fadeDuration={0}
          />
        ) : (
          <View style={styles.thumbnailFallback}>
            <Utensils size={18} color={colors.textSecondary} />
          </View>
        )}
        {isSoldOut && (
          <View style={styles.soldOutOverlay}>
            <Text style={styles.soldOutOverlayText}>SOLD OUT</Text>
          </View>
        )}
        {isOffMenu && (
          <View style={styles.offMenuOverlay}>
            <Text style={styles.soldOutOverlayText}>OFF MENU</Text>
          </View>
        )}
      </View>

      {/* Right Column: flex: 1, compact title + optional variant chips + price/stepper row */}
      <View style={styles.rightCol}>
        {/* Top Line: Veg/Non-Veg Dot Indicator + Dish Name */}
        <View style={styles.titleRow}>
          <View style={styles.titleWithVeg}>
            <VegBadge isVeg={activeItem.isVeg} size={14} />
            <Text
              style={[
                styles.name,
                isTablet && styles.nameTablet,
                !isAvailable && styles.textDisabled,
              ]}
              numberOfLines={isTablet ? 2 : 1}
              ellipsizeMode="tail"
            >
              {displayTitle}
            </Text>
          </View>
          {isSoldOut && (
            <View style={styles.soldOutBadge}>
              <Text style={styles.soldOutBadgeText}>SOLD OUT</Text>
            </View>
          )}
          {isOffMenu && (
            <View style={styles.offMenuBadge}>
              <Text style={styles.offMenuBadgeText}>OFF MENU</Text>
            </View>
          )}
        </View>

        {/* Compact Horizontal Variant Chips (only for 2+ variant dishes) */}
        {hasVariants && variants && (
          <View style={styles.variantChipsRow}>
            {variants.map((variant) => {
              const vStatus = getMenuItemAvailabilityStatus(variant.item);
              const vDisabled = vStatus !== 'available';
              const isSelected = variant.item.id === activeItem.id;
              const vQty = cartQuantities?.[variant.item.id] ?? 0;

              return (
                <TouchableOpacity
                  key={variant.item.id}
                  activeOpacity={0.75}
                  disabled={vDisabled}
                  onPress={() => handleSelectVariant(variant.item)}
                  style={[
                    styles.variantChip,
                    isSelected && !vDisabled && styles.variantChipActive,
                    vDisabled && styles.variantChipDisabled,
                  ]}
                  hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                >
                  <View
                    style={[
                      styles.variantDot,
                      { backgroundColor: vDisabled ? colors.textSecondary : variant.dotColor },
                    ]}
                  />
                  <Text
                    style={[
                      styles.variantChipText,
                      isSelected && !vDisabled && styles.variantChipTextActive,
                      vDisabled && styles.variantChipTextDisabled,
                    ]}
                    numberOfLines={1}
                  >
                    {variant.label}
                  </Text>
                  {vQty > 0 && (
                    <View
                      style={[
                        styles.variantQtyBadge,
                        isSelected && styles.variantQtyBadgeOnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.variantQtyBadgeText,
                          isSelected && styles.variantQtyBadgeTextOnActive,
                        ]}
                      >
                        ×{vQty}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Bottom Line: Price on the left, + ADD or stepper on the right */}
        <View style={styles.bottomRow}>
          {/* Price on the left */}
          <View style={styles.priceContainer}>
            <Text style={[styles.priceText, !isAvailable && styles.textDisabled]}>
              ₹{activeItem.price}
            </Text>
          </View>

          {/* + ADD or [- / count / +] counter pill on the right */}
          <View style={styles.actionContainer}>
            {isSoldOut ? (
              <View style={styles.soldOutButton}>
                <Ban size={11} color={colors.warningText} />
                <Text style={styles.soldOutButtonText}>SOLD OUT</Text>
              </View>
            ) : isOffMenu ? (
              <View style={styles.offMenuButton}>
                <PauseCircle size={11} color={colors.slateText} />
                <Text style={styles.offMenuButtonText}>OFF MENU</Text>
              </View>
            ) : activeQty > 0 ? (
              <View style={styles.stepperPill}>
                <TouchableOpacity
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={styles.stepperButton}
                  onPress={handleMinus}
                  activeOpacity={0.7}
                >
                  <Minus size={13} color={colors.onPrimary} strokeWidth={2.6} />
                </TouchableOpacity>

                <Text style={styles.stepperQty}>{activeQty}</Text>

                <TouchableOpacity
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={styles.stepperButton}
                  onPress={handlePlus}
                  activeOpacity={0.7}
                >
                  <Plus size={13} color={colors.onPrimary} strokeWidth={2.6} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={handlePlus}
                style={styles.addButton}
              >
                <Plus size={13} color={colors.primaryAccentText} strokeWidth={2.6} />
                <Text style={styles.addButtonText}>ADD</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </View>
  );

  if (isOffMenu && !hasVariants) {
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={handleOffMenuTap}
        style={[
          styles.card,
          styles.cardOffMenu,
          isTablet && styles.cardTablet,
          style,
        ]}
      >
        {cardContent}
      </TouchableOpacity>
    );
  }

  return (
    // Card is a View container - tapping card body does NOT trigger item addition
    <View
      style={[
        styles.card,
        anyVariantInCart && styles.cardActive,
        !hasVariants && isSoldOut && styles.cardDisabled,
        !hasVariants && isOffMenu && styles.cardOffMenu,
        isTablet && styles.cardTablet,
        style,
      ]}
    >
      {cardContent}
    </View>
  );
});

MenuItemCard.displayName = 'MenuItemCard';

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      overflow: 'hidden',
      paddingVertical: 10,
      paddingHorizontal: 12,
      marginHorizontal: SPACING.lg,
      marginBottom: 8,
      borderWidth: 1.5,
      borderColor: colors.border,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 4,
      elevation: 2,
    },
    cardTablet: {
      paddingHorizontal: 10,
    },
    cardActive: {
      borderColor: colors.amberBorder,
      backgroundColor: colors.warningBg,
      shadowOpacity: 0,
      elevation: 0,
    },
    cardDisabled: {
      opacity: 0.65,
      backgroundColor: colors.warningBg,
      borderColor: colors.amberBorder,
      shadowOpacity: 0,
      elevation: 0,
    },
    cardOffMenu: {
      opacity: 0.58,
      backgroundColor: colors.mutedSurface,
      borderColor: colors.slateBorder,
      shadowOpacity: 0,
      elevation: 0,
    },
    contentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'transparent',
    },
    thumbnailWrapper: {
      width: 56,
      height: 56,
      borderRadius: 10,
      overflow: 'hidden',
      backgroundColor: colors.chipBg,
      marginRight: 12,
      borderWidth: 1,
      borderColor: colors.border,
      position: 'relative',
    },
    thumbnail: {
      width: 56,
      height: 56,
    },
    thumbnailFallback: {
      width: 56,
      height: 56,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.chipBg,
    },
    soldOutOverlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: 'rgba(180, 83, 9, 0.78)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    offMenuOverlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: 'rgba(71, 85, 105, 0.80)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    soldOutOverlayText: {
      color: colors.onPrimary,
      fontSize: 8,
      ...FONTS.heavy,
      letterSpacing: 0.5,
    },
    rightCol: {
      flex: 1,
      justifyContent: 'center',
      backgroundColor: 'transparent',
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    titleWithVeg: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flex: 1,
      paddingRight: 4,
    },
    name: {
      fontSize: 15,
      color: colors.textPrimary,
      ...FONTS.bold,
      lineHeight: 19,
      flex: 1,
    },
    nameTablet: {
      fontSize: 13.5,
      lineHeight: 17,
    },
    textDisabled: {
      color: colors.textSecondary,
    },
    variantChipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 5,
      marginTop: 6,
      backgroundColor: 'transparent',
    },
    variantChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.chipBg,
    },
    variantChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    variantChipDisabled: {
      opacity: 0.45,
      backgroundColor: colors.mutedSurface,
      borderColor: colors.border,
    },
    variantDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    variantChipText: {
      fontSize: 10.5,
      color: colors.textPrimary,
      ...FONTS.semibold,
    },
    variantChipTextActive: {
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    variantChipTextDisabled: {
      color: colors.textSecondary,
      textDecorationLine: 'line-through',
    },
    variantQtyBadge: {
      backgroundColor: colors.primarySoft,
      borderRadius: 6,
      paddingHorizontal: 4,
      paddingVertical: 0.5,
      marginLeft: 1,
    },
    variantQtyBadgeOnActive: {
      backgroundColor: 'rgba(255, 255, 255, 0.22)',
    },
    variantQtyBadgeText: {
      fontSize: 9.5,
      color: colors.primaryAccentText,
      ...FONTS.heavy,
    },
    variantQtyBadgeTextOnActive: {
      color: colors.onPrimary,
    },
    soldOutBadge: {
      backgroundColor: colors.warningBg,
      borderWidth: 1,
      borderColor: colors.amberBorder,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 5,
    },
    soldOutBadgeText: {
      fontSize: 9,
      color: colors.warningText,
      ...FONTS.heavy,
      letterSpacing: 0.4,
    },
    offMenuBadge: {
      backgroundColor: colors.slateBg,
      borderWidth: 1,
      borderColor: colors.slateBorder,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 5,
    },
    offMenuBadgeText: {
      fontSize: 9,
      color: colors.slateText,
      ...FONTS.heavy,
      letterSpacing: 0.4,
    },
    bottomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 6,
    },
    priceContainer: {
      justifyContent: 'center',
    },
    priceText: {
      fontSize: 15,
      color: colors.textPrimary,
      ...FONTS.heavy,
    },
    actionContainer: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 12,
      paddingVertical: 4.5,
      borderRadius: 16,
      borderWidth: 1.4,
      borderColor: colors.primary,
      backgroundColor: colors.surface,
    },
    addButtonText: {
      fontSize: 11.5,
      color: colors.primaryAccentText,
      ...FONTS.heavy,
      letterSpacing: 0.5,
    },
    soldOutButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.amberBorder,
      backgroundColor: colors.warningBg,
    },
    soldOutButtonText: {
      fontSize: 9.5,
      color: colors.warningText,
      ...FONTS.heavy,
      letterSpacing: 0.3,
    },
    offMenuButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.slateBorder,
      backgroundColor: colors.slateBg,
    },
    offMenuButtonText: {
      fontSize: 9.5,
      color: colors.slateText,
      ...FONTS.heavy,
      letterSpacing: 0.3,
    },
    stepperPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.primary,
      borderRadius: 16,
      paddingHorizontal: 6,
      paddingVertical: 3.5,
      gap: 6,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.2,
      shadowRadius: 3,
      elevation: 3,
    },
    stepperButton: {
      padding: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperQty: {
      fontSize: 12.5,
      color: colors.onPrimary,
      ...FONTS.heavy,
      minWidth: 14,
      textAlign: 'center',
    },
  });
