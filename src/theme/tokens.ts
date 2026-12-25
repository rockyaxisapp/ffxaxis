/**
 * Design tokens for FFx Axis.
 *
 * One dark-first palette with high-contrast accents. Kept as plain objects so
 * they work in StyleSheet, Reanimated, and any component without a CSS build.
 */
export const colors = {
  // Surfaces — black & charcoal
  bg: '#05070D',
  surface: '#0D1119',
  surfaceRaised: '#141A25',
  surfaceBorder: '#1E2735',

  // Text
  text: '#F2F6FF',
  textMuted: '#8A97AD',
  textFaint: '#5A6680',

  // Brand — electric blue
  primary: '#1E90FF',
  primaryBright: '#38B6FF',
  primarySoft: 'rgba(30, 144, 255, 0.14)',
  accent: '#00D1FF',
  accentSoft: 'rgba(0, 209, 255, 0.13)',
  danger: '#FF4D6A',
  dangerSoft: 'rgba(255, 77, 106, 0.13)',
  warning: '#FFB648',
  success: '#2FE08C',

  // Auth screen palette (from the reference designs)
  authBg: '#05070F',
  authCard: 'rgba(12, 16, 28, 0.86)',
  authInputBg: 'rgba(18, 23, 38, 0.92)',
  authInputBorder: 'rgba(255, 255, 255, 0.12)',
  authPlaceholder: '#8A93A8',
  authLabel: '#C9D2E6',
  authMuted: '#98A2B8',
  authBlue: '#2F9BFF',
  authBlueDeep: '#1565D8',
  authPurple: '#A855F7',
  authPurpleDeep: '#6D28D9',
  authOrange: '#FF8A3D',

  white: '#FFFFFF',
  black: '#000000',
} as const;

export const font = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semibold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
  extrabold: 'Poppins_800ExtraBold',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 8,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '800' },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '500' },
  small: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  tiny: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
} as const;

/** Subtle elevation shadows that read well on dark surfaces. */
export const shadow = {
  card: {
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  glow: {
    shadowColor: colors.primary,
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
} as const;
