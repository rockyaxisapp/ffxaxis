import { DarkTheme, type Theme } from '@react-navigation/native';

import { colors } from '../theme/tokens';

/** React Navigation theme aligned with the FFx Axis design tokens. */
export const navigationTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.primary,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.surfaceBorder,
    notification: colors.primaryBright,
  },
};
