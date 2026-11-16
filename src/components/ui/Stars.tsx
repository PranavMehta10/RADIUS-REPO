import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';
import { ScalePressable } from './ScalePressable';

interface StarsProps {
  value: number;
  onChange?: (value: number) => void;
  size?: number;
  gap?: number;
  color?: string;
}

export function Stars({ value, onChange, size = 28, gap = 6, color = colors.accent }: StarsProps) {
  return (
    <View style={[styles.row, { gap }]}>
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= Math.round(value);
        const icon = filled ? 'star' : 'star-outline';
        if (!onChange) {
          return <Ionicons key={star} name={icon} size={size} color={filled ? color : colors.textMuted} />;
        }
        return (
          <ScalePressable
            key={star}
            accessibilityRole="button"
            accessibilityLabel={`${star} star${star === 1 ? '' : 's'}`}
            onPress={() => onChange(star)}
            scaleTo={0.88}
            hitSlop={6}>
            <Ionicons name={icon} size={size} color={filled ? color : colors.textMuted} />
          </ScalePressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
