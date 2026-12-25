import React, { useCallback, useMemo } from 'react';
import {
  FlatList,
  Image,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Edit2, Plus, RotateCw, Search, Trash2, UtensilsCrossed } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { AvailabilityStatus, MenuItem } from '../../types';
import { getMenuItemImage } from '../../data/menuImages';
import { VegBadge } from '../../components/VegBadge';
import { getMenuItemAvailabilityStatus } from '../../services/storage';
import { ThemeColors } from '../../theme/colors';
import { AdminStyles } from './adminStyles';

interface MenuManageCardProps {
  dish: MenuItem;
  isTablet: boolean;
  colors: ThemeColors;
  styles: AdminStyles;
  onOpenEdit: (dish: MenuItem) => void;
  onDeleteDish: (dish: MenuItem) => void;
  onSetAvailabilityStatus: (dishId: string, status: AvailabilityStatus) => Promise<void>;
}

const MenuManageCard = React.memo<MenuManageCardProps>(({
  dish,
  isTablet,
  colors,
  styles,
  onOpenEdit,
  onDeleteDish,
  onSetAvailabilityStatus,
}) => {
  const availabilityStatus = getMenuItemAvailabilityStatus(dish);
  const isAvailable = availabilityStatus === 'available';
  const isSoldOut = availabilityStatus === 'sold_out';
  const isOffMenu = availabilityStatus === 'off_menu';
  const localImg = getMenuItemImage(dish.id);

  return (
    <View
      style={[
        styles.manageDishCard,
        isTablet && styles.tabletManageDishCard,
        isOffMenu && styles.manageDishCardOffMenu,
      ]}
    >
      <View style={styles.manageDishTopRow}>
        <View style={styles.manageDishLeft}>
          <View
            style={[
              styles.manageDishThumbWrapper,
              { width: 44, height: 44, borderRadius: 8, overflow: 'hidden' },
            ]}
          >
            {localImg ? (
              <Image
                source={localImg}
                style={{ width: 44, height: 44 }}
                resizeMode="cover"
                fadeDuration={0}
              />
            ) : (
              <UtensilsCrossed size={20} color={colors.textSecondary} />
            )}
            {isSoldOut && (
              <View style={styles.soldOutOverlayBadge}>
                <Text style={styles.soldOutOverlayText}>OUT</Text>
              </View>
            )}
            {isOffMenu && (
              <View style={styles.offMenuOverlayBadge}>
                <Text style={styles.soldOutOverlayText}>OFF</Text>
              </View>
            )}
          </View>

          <View style={styles.manageDishInfo}>
            <View style={styles.manageDishBadgeRow}>
              <VegBadge isVeg={dish.isVeg} size={12} />
              <Text style={styles.manageDishCat}>{dish.category}</Text>
            </View>

            <Text
              style={[
                styles.manageDishName,
                !isAvailable && styles.textLineThrough,
              ]}
              numberOfLines={isTablet ? 2 : 1}
            >
              {dish.name}
            </Text>
            <Text style={styles.manageDishPrice}>₹{dish.price}</Text>
          </View>
        </View>

        <View style={styles.dishIconButtonsGroup}>
          <TouchableOpacity
            onPress={() => onOpenEdit(dish)}
            style={styles.actionIconPill}
          >
            <Edit2 size={14} color={colors.textPrimary} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => onDeleteDish(dish)}
            style={styles.actionIconPill}
          >
            <Trash2 size={14} color={colors.danger} />
          </TouchableOpacity>
        </View>
      </View>

      {/* 3-State Segmented Availability Selector */}
      <View style={styles.availabilitySegmentedBar}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            if (!isAvailable) {
              void onSetAvailabilityStatus(dish.id, 'available');
            }
          }}
          style={[
            styles.availabilitySegmentBtn,
            isAvailable && styles.availabilitySegmentAvailableActive,
          ]}
        >
          <Text
            style={[
              styles.availabilitySegmentText,
              isAvailable && styles.availabilitySegmentTextActive,
            ]}
            numberOfLines={1}
          >
            Available
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            if (!isSoldOut) {
              void onSetAvailabilityStatus(dish.id, 'sold_out');
            }
          }}
          style={[
            styles.availabilitySegmentBtn,
            isSoldOut && styles.availabilitySegmentSoldOutActive,
          ]}
        >
          <Text
            style={[
              styles.availabilitySegmentText,
              isSoldOut && styles.availabilitySegmentTextActive,
            ]}
            numberOfLines={1}
          >
            Sold Out
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            if (!isOffMenu) {
              void onSetAvailabilityStatus(dish.id, 'off_menu');
            }
          }}
          style={[
            styles.availabilitySegmentBtn,
            isOffMenu && styles.availabilitySegmentOffMenuActive,
          ]}
        >
          <Text
            style={[
              styles.availabilitySegmentText,
              isOffMenu && styles.availabilitySegmentTextActive,
            ]}
            numberOfLines={1}
          >
            Off Menu
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
});

MenuManageCard.displayName = 'MenuManageCard';

interface MenuManageViewProps {
  isTablet: boolean;
  colors: ThemeColors;
  styles: AdminStyles;
  menuSearch: string;
  onChangeMenuSearch: (text: string) => void;
  onResetMenu: () => void;
  onOpenCreateDish: () => void;
  soldOutCount: number;
  isResettingSoldOut: boolean;
  onResetAllSoldOut: () => void;
  dynamicCategories: string[];
  menuManageCategory: string;
  onSelectCategory: (cat: string) => void;
  filteredMenuItems: MenuItem[];
  onOpenEdit: (dish: MenuItem) => void;
  onDeleteDish: (dish: MenuItem) => void;
  onSetAvailabilityStatus: (dishId: string, status: AvailabilityStatus) => Promise<void>;
}

export const MenuManageView: React.FC<MenuManageViewProps> = ({
  isTablet,
  colors,
  styles,
  menuSearch,
  onChangeMenuSearch,
  onResetMenu,
  onOpenCreateDish,
  soldOutCount,
  isResettingSoldOut,
  onResetAllSoldOut,
  dynamicCategories,
  menuManageCategory,
  onSelectCategory,
  filteredMenuItems,
  onOpenEdit,
  onDeleteDish,
  onSetAvailabilityStatus,
}) => {
  const keyExtractor = useCallback((item: MenuItem) => item.id, []);

  const renderItem = useCallback(
    ({ item }: { item: MenuItem }) => (
      <MenuManageCard
        dish={item}
        isTablet={isTablet}
        colors={colors}
        styles={styles}
        onOpenEdit={onOpenEdit}
        onDeleteDish={onDeleteDish}
        onSetAvailabilityStatus={onSetAvailabilityStatus}
      />
    ),
    [isTablet, colors, styles, onOpenEdit, onDeleteDish, onSetAvailabilityStatus]
  );

  const listHeader = useMemo(
    () => (
      <View style={styles.menuManageContainer}>
        {/* Top Action & Search Bar */}
        <View style={styles.menuManageHeaderRow}>
          <View style={styles.menuSearchBar}>
            <Search size={16} color={colors.textSecondary} />
            <TextInput
              style={styles.menuSearchInput}
              placeholder="Search dishes by name or category..."
              placeholderTextColor={colors.textSecondary}
              value={menuSearch}
              onChangeText={onChangeMenuSearch}
            />
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onResetMenu}
            style={styles.resetMenuBtn}
          >
            <RotateCw size={14} color={colors.danger} strokeWidth={2.4} />
            <Text style={styles.resetMenuBtnText}>Reset</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onOpenCreateDish}
            style={styles.primaryNewDishBtn}
          >
            <Plus size={15} color={colors.onPrimary} strokeWidth={2.6} />
            <Text style={styles.primaryNewDishBtnText}>New</Text>
          </TouchableOpacity>
        </View>

        {soldOutCount > 0 && (
          <View style={styles.soldOutResetBar}>
            <Text style={styles.soldOutResetCountText}>
              {soldOutCount} {soldOutCount === 1 ? 'dish' : 'dishes'} currently Sold Out
            </Text>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onResetAllSoldOut}
              disabled={isResettingSoldOut}
              style={[
                styles.resetAllSoldOutBtn,
                isResettingSoldOut && styles.btnDisabled,
              ]}
            >
              <RotateCw size={13} color={colors.onPrimary} strokeWidth={2.4} />
              <Text style={styles.resetAllSoldOutBtnText}>
                {isResettingSoldOut ? 'Resetting...' : 'Reset All Sold Out'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Menu Category Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.manageCategoryPillsRow}
        >
          {['All', ...dynamicCategories].map((cat) => {
            const isSelected = menuManageCategory.toLowerCase() === cat.toLowerCase();
            return (
              <TouchableOpacity
                key={cat}
                activeOpacity={0.8}
                onPress={() => {
                  try {
                    Haptics.selectionAsync();
                  } catch {}
                  onSelectCategory(cat);
                }}
                style={[
                  styles.manageCategoryPill,
                  isSelected && styles.manageCategoryPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.manageCategoryPillText,
                    isSelected && styles.manageCategoryPillTextActive,
                  ]}
                >
                  {cat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    ),
    [
      styles,
      colors,
      menuSearch,
      onChangeMenuSearch,
      onResetMenu,
      onOpenCreateDish,
      soldOutCount,
      isResettingSoldOut,
      onResetAllSoldOut,
      dynamicCategories,
      menuManageCategory,
      onSelectCategory,
    ]
  );

  return (
    <FlatList
      key={isTablet ? 'tablet-menu-manage' : 'phone-menu-manage'}
      data={filteredMenuItems}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      numColumns={isTablet ? 2 : 1}
      columnWrapperStyle={isTablet ? styles.tabletOrderGridRow : undefined}
      initialNumToRender={10}
      maxToRenderPerBatch={8}
      windowSize={5}
      removeClippedSubviews={Platform.OS === 'android'}
      updateCellsBatchingPeriod={40}
      ListHeaderComponent={listHeader}
      style={[styles.historyFlatList, isTablet && styles.tabletConstrainedContainer]}
      contentContainerStyle={[
        styles.historyFlatListContent,
        isTablet && styles.tabletConstrainedContainer,
      ]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    />
  );
};
