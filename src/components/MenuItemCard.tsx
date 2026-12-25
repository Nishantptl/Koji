import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Image, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Plus, Minus, Utensils, Ban, PauseCircle } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { MenuItem } from '../types';
import { getMenuItemAvailabilityStatus } from '../services/orderMerge';
import { VegBadge } from './VegBadge';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

interface MenuItemCardProps {
  item: MenuItem;
  quantity: number;
  onIncrement: (item: MenuItem) => void;
  onDecrement: (item: MenuItem) => void;
  onOffMenuPress?: (item: MenuItem) => void;
  style?: StyleProp<ViewStyle>;
}

export const MenuItemCard: React.FC<MenuItemCardProps> = React.memo(({
  item,
  quantity,
  onIncrement,
  onDecrement,
  onOffMenuPress,
  style,
}) => {
  const { isTablet } = useResponsiveLayout();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isInCart = quantity > 0;
  const availabilityStatus = getMenuItemAvailabilityStatus(item);
  const isAvailable = availabilityStatus === 'available';
  const isSoldOut = availabilityStatus === 'sold_out';
  const isOffMenu = availabilityStatus === 'off_menu';
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmedUrl = item.imageUrl?.trim() || '';
  const validImageUrl = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : null;
  const shouldShowImage = Boolean(validImageUrl && failedUrl !== validImageUrl);

  const handleMinus = (e: any) => {
    e.stopPropagation?.();
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      // Ignore
    }
    onDecrement(item);
  };

  const handlePlus = (e: any) => {
    e.stopPropagation?.();
    if (!isAvailable) {
      if (isOffMenu) {
        onOffMenuPress?.(item);
      }
      return;
    }
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      // Ignore
    }
    onIncrement(item);
  };

  const handleOffMenuTap = () => {
    if (!isOffMenu) return;
    try {
      Haptics.selectionAsync();
    } catch {
      // Ignore
    }
    onOffMenuPress?.(item);
  };

  const cardContent = (
    <View style={styles.contentRow}>
      {/* Left Column: Dish photo thumbnail (square with rounded corners, 56x56) */}
      <View style={styles.thumbnailWrapper}>
        {shouldShowImage && validImageUrl ? (
          <Image
            source={{ uri: validImageUrl }}
            style={styles.thumbnail}
            resizeMode="cover"
            onError={() => setFailedUrl(validImageUrl)}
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

      {/* Right Column: flex: 1, 2-line layout */}
      <View style={styles.rightCol}>
        {/* Top Line: Veg/Non-Veg Dot Indicator + Dish Name */}
        <View style={styles.titleRow}>
          <View style={styles.titleWithVeg}>
            <VegBadge isVeg={item.isVeg} size={14} />
            <Text
              style={[
                styles.name,
                isTablet && styles.nameTablet,
                !isAvailable && styles.textDisabled,
              ]}
              numberOfLines={isTablet ? 2 : 1}
              ellipsizeMode="tail"
            >
              {item.name}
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

        {/* Bottom Line: Price on the left, + ADD or stepper on the right */}
        <View style={styles.bottomRow}>
          {/* Price on the left */}
          <View style={styles.priceContainer}>
            <Text style={[styles.priceText, !isAvailable && styles.textDisabled]}>
              ₹{item.price}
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
            ) : isInCart ? (
              <View style={styles.stepperPill}>
                <TouchableOpacity
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  style={styles.stepperButton}
                  onPress={handleMinus}
                  activeOpacity={0.7}
                >
                  <Minus size={13} color={colors.onPrimary} strokeWidth={2.6} />
                </TouchableOpacity>

                <Text style={styles.stepperQty}>{quantity}</Text>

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

  if (isOffMenu) {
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
        isInCart && styles.cardActive,
        isSoldOut && styles.cardDisabled,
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
