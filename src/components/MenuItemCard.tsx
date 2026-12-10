import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Image, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Plus, Minus, Utensils, Ban } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { MenuItem } from '../types';
import { VegBadge } from './VegBadge';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { COLORS, FONTS, SPACING } from '../constants/theme';

interface MenuItemCardProps {
  item: MenuItem;
  quantity: number;
  onIncrement: (item: MenuItem) => void;
  onDecrement: (item: MenuItem) => void;
  style?: StyleProp<ViewStyle>;
}

export const MenuItemCard: React.FC<MenuItemCardProps> = ({
  item,
  quantity,
  onIncrement,
  onDecrement,
  style,
}) => {
  const { isTablet } = useResponsiveLayout();
  const isInCart = quantity > 0;
  const isAvailable = item.isAvailable ?? true;
  const [imageError, setImageError] = useState(false);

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
    if (!isAvailable) return;
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch {
      // Ignore
    }
    onIncrement(item);
  };

  return (
    // Card is a View container - tapping card body does NOT trigger item addition
    <View
      style={[
        styles.card,
        isInCart && styles.cardActive,
        !isAvailable && styles.cardDisabled,
        isTablet && styles.cardTablet,
        style,
      ]}
    >
      <View style={styles.contentRow}>
        {/* Left Column: Dish photo thumbnail (square with rounded corners, 56x56) */}
        <View style={styles.thumbnailWrapper}>
          {item.imageUrl && !imageError ? (
            <Image
              source={{ uri: item.imageUrl }}
              style={styles.thumbnail}
              resizeMode="cover"
              onError={() => setImageError(true)}
            />
          ) : (
            <View style={styles.thumbnailFallback}>
              <Utensils size={18} color={COLORS.natural} />
            </View>
          )}
          {!isAvailable && (
            <View style={styles.soldOutOverlay}>
              <Text style={styles.soldOutOverlayText}>SOLD OUT</Text>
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
            {!isAvailable && (
              <View style={styles.soldOutBadge}>
                <Text style={styles.soldOutBadgeText}>SOLD OUT</Text>
              </View>
            )}
          </View>

          {/* Bottom Line: Price on the left, + ADD or stepper on the right */}
          <View style={styles.bottomRow}>
            {/* Price on the left */}
            <View style={styles.priceContainer}>
              <Text style={styles.priceText}>₹{item.price}</Text>
            </View>

            {/* + ADD or [- / count / +] counter pill on the right */}
            <View style={styles.actionContainer}>
              {!isAvailable ? (
                <View style={styles.soldOutButton}>
                  <Ban size={11} color={COLORS.textMuted} />
                  <Text style={styles.soldOutButtonText}>UNAVAIL</Text>
                </View>
              ) : isInCart ? (
                <View style={styles.stepperPill}>
                  <TouchableOpacity
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={styles.stepperButton}
                    onPress={handleMinus}
                    activeOpacity={0.7}
                  >
                    <Minus size={13} color={COLORS.white} strokeWidth={2.6} />
                  </TouchableOpacity>

                  <Text style={styles.stepperQty}>{quantity}</Text>

                  <TouchableOpacity
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={styles.stepperButton}
                    onPress={handlePlus}
                    activeOpacity={0.7}
                  >
                    <Plus size={13} color={COLORS.white} strokeWidth={2.6} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handlePlus}
                  style={styles.addButton}
                >
                  <Plus size={13} color={COLORS.forest} strokeWidth={2.6} />
                  <Text style={styles.addButtonText}>ADD</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginHorizontal: SPACING.lg,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    shadowColor: COLORS.forest,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardTablet: {
    paddingHorizontal: 10,
  },
  cardActive: {
    borderColor: COLORS.amber,
    backgroundColor: COLORS.amberTint,
    shadowOpacity: 0.1,
    elevation: 3,
  },
  cardDisabled: {
    opacity: 0.6,
    backgroundColor: '#F3F5F1',
    borderColor: COLORS.border,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  thumbnailWrapper: {
    width: 56,
    height: 56,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: COLORS.sage,
    marginRight: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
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
    backgroundColor: COLORS.sage,
  },
  soldOutOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(13, 56, 30, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  soldOutOverlayText: {
    color: COLORS.white,
    fontSize: 8,
    ...FONTS.heavy,
    letterSpacing: 0.5,
  },
  rightCol: {
    flex: 1,
    justifyContent: 'center',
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
    color: COLORS.forest,
    ...FONTS.bold,
    lineHeight: 19,
    flex: 1,
  },
  nameTablet: {
    fontSize: 13.5,
    lineHeight: 17,
  },
  textDisabled: {
    color: COLORS.slate,
  },
  soldOutBadge: {
    backgroundColor: COLORS.dangerTint,
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  soldOutBadgeText: {
    fontSize: 9,
    color: COLORS.danger,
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
    color: COLORS.forest,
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
    borderColor: COLORS.forest,
    backgroundColor: COLORS.white,
  },
  addButtonText: {
    fontSize: 11.5,
    color: COLORS.forest,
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
    borderColor: COLORS.border,
    backgroundColor: COLORS.sage,
  },
  soldOutButtonText: {
    fontSize: 9.5,
    color: COLORS.slate,
    ...FONTS.heavy,
    letterSpacing: 0.3,
  },
  stepperPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.forest,
    borderRadius: 16,
    paddingHorizontal: 6,
    paddingVertical: 3.5,
    gap: 6,
    shadowColor: COLORS.forest,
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
    color: COLORS.white,
    ...FONTS.heavy,
    minWidth: 14,
    textAlign: 'center',
  },
});
