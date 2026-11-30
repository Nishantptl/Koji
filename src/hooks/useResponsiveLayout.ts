import { useWindowDimensions } from 'react-native';

export interface ResponsiveLayout {
  width: number;
  height: number;
  isTablet: boolean;
  isLargeTablet: boolean;
  isLandscape: boolean;
  modalMaxWidth: number | `${number}%`;
  confirmModalMaxWidth: number | `${number}%`;
}

export const useResponsiveLayout = (): ResponsiveLayout => {
  const { width, height } = useWindowDimensions();

  const isTablet = width >= 768;
  const isLargeTablet = width >= 1024;
  const isLandscape = width > height;
  const modalMaxWidth = isTablet ? 560 : '100%';
  const confirmModalMaxWidth = isTablet ? 420 : '90%';

  return {
    width,
    height,
    isTablet,
    isLargeTablet,
    isLandscape,
    modalMaxWidth,
    confirmModalMaxWidth,
  };
};

export default useResponsiveLayout;
