export type ThemeMode = 'light' | 'dark';

export interface ThemeColors {
  // Core Base Tokens
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  primary: string;
  primaryAccentText: string;
  onPrimary: string;
  warning: string;

  // Contrast-Safe Helper Tokens
  inputBg: string;
  chipBg: string;
  primarySoft: string;
  overlay: string;
  success: string;
  successBg: string;
  danger: string;
  dangerBg: string;
  warningBg: string;
  warningText: string;
  amberBorder: string;
  mutedSurface: string;
  slateBg: string;
  slateText: string;
  slateBorder: string;
}

export const lightColors: ThemeColors = {
  background: '#F4F6F4',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  border: '#E1E7E2',
  textPrimary: '#111813',
  textSecondary: '#5A6B5E',
  primary: '#11381E',
  primaryAccentText: '#11381E',
  onPrimary: '#FFFFFF',
  warning: '#D97706',

  inputBg: '#FFFFFF',
  chipBg: '#EDF2EC',
  primarySoft: '#EEF3EE',
  overlay: 'rgba(13, 56, 30, 0.65)',
  success: '#16A34A',
  successBg: '#E8F8EE',
  danger: '#DC2626',
  dangerBg: '#FDECEC',
  warningBg: '#FDF6EC',
  warningText: '#B45309',
  amberBorder: '#F59E0B',
  mutedSurface: '#F3F5F1',
  slateBg: '#E2E8F0',
  slateText: '#475569',
  slateBorder: '#CBD5E1',
};

export const darkColors: ThemeColors = {
  background: '#1F2329',
  surface: '#272C35',
  surfaceElevated: '#303641',
  border: '#3B4250',
  textPrimary: '#DCE1E7',
  textSecondary: '#9BA4B2',
  primary: '#3B634C',
  primaryAccentText: '#8DBBA0',
  onPrimary: '#F4F7F5',
  warning: '#CFA16B',

  inputBg: '#23272F',
  chipBg: '#2D333D',
  primarySoft: 'rgba(141, 187, 160, 0.14)',
  overlay: 'rgba(15, 18, 22, 0.65)',
  success: '#89B591',
  successBg: 'rgba(137, 181, 145, 0.14)',
  danger: '#D89090',
  dangerBg: 'rgba(216, 144, 144, 0.14)',
  warningBg: 'rgba(207, 161, 107, 0.14)',
  warningText: '#CFA16B',
  amberBorder: '#9A7850',
  mutedSurface: '#232830',
  slateBg: '#2D333D',
  slateText: '#C5CCD6',
  slateBorder: '#434B5B',
};

// Legacy static palette alias kept for backward compatibility
export const COLORS = {
  forest: '#0D381E',
  canvas: '#F8F9F5',
  sage: '#EDF2EC',
  white: '#FFFFFF',
  slate: '#8C9E91',
  border: '#D5DFD8',
  amber: '#D78B30',
  amberTint: '#FDF6EC',
  success: '#16A34A',
  successTint: '#E8F8EE',
  danger: '#DC2626',
  dangerTint: '#FDECEC',
  overlay: 'rgba(13, 56, 30, 0.65)',
} as const;

export type ColorToken = keyof typeof COLORS;
export type ColorValue = typeof COLORS[ColorToken];
