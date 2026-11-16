import { StyleSheet, TextInput, TextInputProps, View } from 'react-native';

import { colors, fonts, radii, spacing } from '@/theme';
import { AppText } from './AppText';

interface FormFieldProps extends TextInputProps {
  label?: string;
  hint?: string;
  prefix?: string;
}

export function FormField({ label, hint, prefix, style, multiline, ...rest }: FormFieldProps) {
  return (
    <View style={styles.wrap}>
      {label ? <AppText style={styles.label}>{label}</AppText> : null}
      <View style={[styles.field, multiline && styles.multilineField]}>
        {prefix ? <AppText style={styles.prefix}>{prefix}</AppText> : null}
        <TextInput
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          multiline={multiline}
          style={[styles.input, multiline && styles.multiline, style]}
          {...rest}
        />
      </View>
      {hint ? <AppText style={styles.hint}>{hint}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 7,
  },
  label: {
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.textMuted,
  },
  field: {
    minHeight: 52,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    gap: 6,
  },
  multilineField: {
    alignItems: 'flex-start',
    paddingVertical: 12,
    minHeight: 110,
  },
  prefix: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.textMuted,
  },
  input: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.text,
    paddingVertical: 0,
    minHeight: 50,
  },
  multiline: {
    textAlignVertical: 'top',
    minHeight: 86,
    lineHeight: 20,
  },
  hint: {
    fontFamily: fonts.regular,
    fontSize: 10.5,
    lineHeight: 15,
    color: colors.textMuted,
  },
});
