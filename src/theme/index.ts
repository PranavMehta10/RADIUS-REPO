import { Platform, TextStyle, ViewStyle } from 'react-native';

/**
 * RADIUS design tokens.
 *
 * The palette is derived from the official RADIUS wordmark: deep ruby, crimson
 * and molten orange over near-black surfaces, with amber reserved for the
 * moments that deserve a highlight (success, tickets, ratings).
 */
export const colors = {
  // Surfaces
  background: '#080808',
  backgroundDeep: '#050404',
  surface: '#101010',
  surfaceRaised: '#171313',
  surfaceSoft: '#0C090A',

  // Brand
  accent: '#D00032',
  accentDeep: '#A50024',
  accentHot: '#FF4B16',
  accentAmber: '#FFB84A',
  accentSoft: 'rgba(208, 0, 50, 0.16)',
  accentFaint: 'rgba(208, 0, 50, 0.08)',
  accentBorder: 'rgba(208, 0, 50, 0.30)',
  accentBorderSoft: 'rgba(208, 0, 50, 0.18)',
  accentWarm: 'rgba(255, 75, 22, 0.16)',
  accentWarmFaint: 'rgba(255, 75, 22, 0.08)',

  // Text
  white: '#FFFFFF',
  text: '#FFFFFF',
  textSecondary: '#A6A0A0',
  textMuted: '#6E6666',

  // Lines
  border: 'rgba(255, 255, 255, 0.07)',
  borderStrong: 'rgba(255, 255, 255, 0.13)',
  borderRuby: '#302020',

  // Misc
  black: '#000000',
  ink: '#140608',
  overlay: 'rgba(4, 2, 3, 0.58)',
  overlayStrong: 'rgba(4, 2, 3, 0.84)',
  danger: '#FF6B6B',
  dangerSoft: 'rgba(255, 107, 107, 0.12)',
  amber: '#FFB84A',
  amberSoft: 'rgba(255, 184, 74, 0.14)',
  blue: '#8AB4FF',
} as const;

/**
 * Gradients live here so screens never hand-roll their own colour stops.
 */
export const gradients = {
  /** Primary action: deep ruby through crimson into molten orange. */
  primary: ['#A50024', '#D00032', '#FF4B16'],
  /** Selected chips, active navigation and other compact highlights. */
  accent: ['#D00032', '#FF4B16'],
  /** Warm ambient sheen for premium dark surfaces. */
  warm: ['rgba(255, 75, 22, 0.16)', 'rgba(165, 0, 36, 0.03)'],
  /** Highlight treatment for success, tickets and amber moments. */
  amber: ['#FFB84A', '#FF4B16'],
  /** Photo scrims that keep type legible over imagery. */
  scrim: ['rgba(8, 8, 8, 0)', 'rgba(6, 4, 5, 0.94)'],
} as const;

export const fonts = {
  // Body and interface: Manrope keeps metadata, buttons and navigation legible.
  regular: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  extrabold: 'Manrope_800ExtraBold',
  // Display: Oswald is a tall, condensed grotesque that carries the editorial
  // date headings, poster titles and big numerals of the cinematic layout.
  condensedMedium: 'Oswald_500Medium',
  condensed: 'Oswald_600SemiBold',
  condensedBold: 'Oswald_700Bold',
  display: 'Oswald_600SemiBold',
  displayBold: 'Oswald_700Bold',
  displayItalic: 'Oswald_500Medium',
} as const;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 44,
  huge: 60,
} as const;

export const radii = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 22,
  xl: 28,
  poster: 26,
  pill: 999,
} as const;

/**
 * Poster geometry. One source of truth so every poster in the app has the same
 * portrait proportion and the horizontal rails share a snapping interval.
 */
export const posters = {
  /** Main Explore poster: tall, cinematic, almost edge to edge. */
  heroAspect: 0.66,
  railAspect: 0.68,
  compactAspect: 0.72,
  railGap: 12,
  heroPeek: 26,
} as const;

export const layout = {
  screenPadding: 20,
  maxWidth: 540,
  tabBarContentInset: 112,
} as const;

export const shadows = {
  card: Platform.select<ViewStyle>({
    web: { boxShadow: '0 20px 50px rgba(0, 0, 0, 0.45)' } as ViewStyle,
    default: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 18 },
      shadowOpacity: 0.36,
      shadowRadius: 30,
      elevation: 12,
    },
  }),
  nav: Platform.select<ViewStyle>({
    web: { boxShadow: '0 18px 50px rgba(0, 0, 0, 0.6)' } as ViewStyle,
    default: {
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 16 },
      shadowOpacity: 0.58,
      shadowRadius: 26,
      elevation: 18,
    },
  }),
  accent: Platform.select<ViewStyle>({
    web: { boxShadow: '0 10px 30px rgba(208, 0, 50, 0.28)' } as ViewStyle,
    default: {
      shadowColor: colors.accent,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.34,
      shadowRadius: 18,
      elevation: 10,
    },
  }),
  amber: Platform.select<ViewStyle>({
    web: { boxShadow: '0 10px 30px rgba(255, 184, 74, 0.22)' } as ViewStyle,
    default: {
      shadowColor: colors.amber,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.26,
      shadowRadius: 18,
      elevation: 10,
    },
  }),
} as const;

export const type = {
  /** The oversized editorial date ("26 NOV"). */
  date: {
    fontFamily: fonts.displayBold,
    fontSize: 76,
    lineHeight: 78,
    color: colors.text,
    letterSpacing: -1.2,
    textTransform: 'uppercase',
  } as TextStyle,
  /** Poster and screen titles set in the condensed display face. */
  display: {
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 46,
    color: colors.text,
    letterSpacing: -0.4,
    textTransform: 'uppercase',
  } as TextStyle,
  displaySmall: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 33,
    color: colors.text,
    letterSpacing: -0.2,
    textTransform: 'uppercase',
  } as TextStyle,
  h1: {
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 35,
    color: colors.text,
    letterSpacing: -0.3,
  } as TextStyle,
  h2: {
    fontFamily: fonts.display,
    fontSize: 25,
    lineHeight: 29,
    color: colors.text,
    letterSpacing: -0.2,
  } as TextStyle,
  h3: {
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: colors.text,
    letterSpacing: 0,
  } as TextStyle,
  /** Screen headers and list titles: condensed, like the poster language. */
  title: {
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 21,
    color: colors.text,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  } as TextStyle,
  body: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    color: colors.textSecondary,
  } as TextStyle,
  bodyMedium: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 21,
    color: colors.text,
  } as TextStyle,
  small: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  } as TextStyle,
  caption: {
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 15,
    color: colors.textMuted,
  } as TextStyle,
  label: {
    fontFamily: fonts.bold,
    fontSize: 10,
    lineHeight: 14,
    color: colors.textSecondary,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  } as TextStyle,
  button: {
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.white,
    letterSpacing: 0.1,
  } as TextStyle,
} as const;
