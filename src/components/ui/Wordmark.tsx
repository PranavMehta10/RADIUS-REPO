import { ImageStyle, StyleProp } from 'react-native';

import { Logo } from '@/components/brand/Logo';

/**
 * The RADIUS brand lockup.
 *
 * This renders the official wordmark artwork rather than re-typed text, so the
 * logo is always pixel-accurate. Sizes map to the width of the artwork.
 */
interface WordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  style?: StyleProp<ImageStyle>;
}

const WIDTHS: Record<'sm' | 'md' | 'lg', number> = {
  sm: 78,
  md: 102,
  lg: 148,
};

export function Wordmark({ size = 'md', style }: WordmarkProps) {
  return <Logo width={WIDTHS[size]} style={style} />;
}
