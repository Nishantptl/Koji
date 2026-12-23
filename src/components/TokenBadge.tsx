import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle, TextStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { FONTS } from '../constants/theme';

interface TokenBadgeProps {
  token: string;
  variant?: 'apricot' | 'organic' | 'subtle';
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export const TokenBadge: React.FC<TokenBadgeProps> = ({
  token,
  variant = 'apricot',
  size = 'md',
  style,
  textStyle,
}) => {
  const { colors: themeColors } = useTheme();

  const getColors = () => {
    switch (variant) {
      case 'organic':
        return {
          bg: themeColors.primary,
          text: themeColors.onPrimary,
          border: themeColors.primary,
        };
      case 'subtle':
        return {
          bg: themeColors.chipBg,
          text: themeColors.primaryAccentText,
          border: themeColors.border,
        };
      case 'apricot':
      default:
        return {
          bg: themeColors.warningBg,
          text: themeColors.warningText,
          border: themeColors.amberBorder,
        };
    }
  };

  const badgeColors = getColors();

  const getDimensions = () => {
    switch (size) {
      case 'sm':
        return {
          paddingHorizontal: 8,
          paddingVertical: 3,
          fontSize: 12,
          borderRadius: 6,
        };
      case 'lg':
        return {
          paddingHorizontal: 14,
          paddingVertical: 7,
          fontSize: 18,
          borderRadius: 10,
        };
      case 'md':
      default:
        return {
          paddingHorizontal: 10,
          paddingVertical: 5,
          fontSize: 14,
          borderRadius: 8,
        };
    }
  };

  const dim = getDimensions();

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: badgeColors.bg,
          borderColor: badgeColors.border,
          paddingHorizontal: dim.paddingHorizontal,
          paddingVertical: dim.paddingVertical,
          borderRadius: dim.borderRadius,
        },
        style,
      ]}
    >
      <Text
        style={[
          styles.text,
          {
            color: badgeColors.text,
            fontSize: dim.fontSize,
          },
          textStyle,
        ]}
      >
        {token}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    borderWidth: 1.2,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    ...FONTS.heavy,
    letterSpacing: 0.5,
  },
});

