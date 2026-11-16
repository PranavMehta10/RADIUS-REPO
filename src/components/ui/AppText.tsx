import { PropsWithChildren } from 'react';
import { StyleProp, Text, TextProps, TextStyle } from 'react-native';

import { colors, fonts, type } from '@/theme';

type Variant = keyof typeof type;

interface AppTextProps extends TextProps {
  variant?: Variant;
  color?: string;
  align?: TextStyle['textAlign'];
  style?: StyleProp<TextStyle>;
}

export function AppText({
  variant = 'body',
  color,
  align,
  style,
  children,
  ...rest
}: PropsWithChildren<AppTextProps>) {
  return (
    <Text
      {...rest}
      style={[
        type[variant],
        color ? { color } : null,
        align ? { textAlign: align } : null,
        style,
      ]}>
      {children}
    </Text>
  );
}

interface SerifTextProps extends TextProps {
  size?: number;
  italic?: boolean;
  color?: string;
  lineHeight?: number;
  align?: TextStyle['textAlign'];
  style?: StyleProp<TextStyle>;
}

export function SerifText({
  size = 42,
  italic = false,
  color = colors.text,
  lineHeight,
  align,
  style,
  children,
  ...rest
}: PropsWithChildren<SerifTextProps>) {
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: italic ? fonts.displayItalic : fonts.display,
          fontSize: size,
          lineHeight: lineHeight ?? Math.round(size * 1.04),
          color,
          letterSpacing: -0.5,
        },
        align ? { textAlign: align } : null,
        style,
      ]}>
      {children}
    </Text>
  );
}
