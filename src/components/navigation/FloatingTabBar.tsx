import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/lib/AppContext';
import { colors, fonts, shadows } from '@/theme';

type TabName = 'index' | 'feed' | 'map' | 'categories' | 'profile';

const TAB_CONFIG: Record<
  TabName,
  { label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }
> = {
  index: { label: 'Explore', icon: 'compass-outline', activeIcon: 'compass' },
  feed: { label: 'Feed', icon: 'play-circle-outline', activeIcon: 'play-circle' },
  map: { label: 'Map', icon: 'map-outline', activeIcon: 'map' },
  categories: { label: 'Categories', icon: 'grid-outline', activeIcon: 'grid' },
  profile: { label: 'Profile', icon: 'person-outline', activeIcon: 'person' },
};

const ORDER: TabName[] = ['index', 'feed', 'map', 'categories', 'profile'];

function TabItem({
  label,
  icon,
  activeIcon,
  focused,
  onPress,
  onLongPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  focused: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const [active] = useState(() => new Animated.Value(focused ? 1 : 0));

  useEffect(() => {
    Animated.spring(active, {
      toValue: focused ? 1 : 0,
      damping: 18,
      stiffness: 200,
      mass: 0.6,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [active, focused]);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.tab}>
      <View style={styles.iconArea}>
        <Animated.View
          style={[
            styles.activeGlow,
            {
              opacity: active,
              transform: [
                { scale: active.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1] }) },
              ],
            },
          ]}
        />
        <Ionicons
          name={focused ? activeIcon : icon}
          size={18}
          color={focused ? colors.white : colors.textMuted}
        />
      </View>
      <Text style={[styles.label, focused && styles.labelActive]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Compact floating glass navigation.
 *
 * It sits inset from every edge, uses a single pill geometry and keeps the five
 * discovery destinations visible without a raised centre action — the calmer
 * treatment of the reference navigation.
 */
export function FloatingTabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { haptic } = useApp();

  const orderedRoutes = ORDER.map((name) => state.routes.find((route) => route.name === name)).filter(
    Boolean,
  );

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { bottom: Math.max(insets.bottom, 8) + 6 }]}>
      <View style={styles.shell}>
        <View style={styles.glass}>
          <BlurView
            intensity={80}
            tint="dark"
            blurMethod="dimezisBlurViewSdk31Plus"
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(255,255,255,0.075)', 'rgba(255,255,255,0.012)']}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.tint} />
        </View>
        <View style={styles.row}>
          {orderedRoutes.map((route) => {
            if (!route) return null;
            const config = TAB_CONFIG[route.name as TabName];
            if (!config) return null;
            const isFocused = state.routes[state.index]?.key === route.key;
            return (
              <TabItem
                key={route.key}
                label={config.label}
                icon={config.icon}
                activeIcon={config.activeIcon}
                focused={isFocused}
                onPress={() => {
                  haptic();
                  if (!isFocused) navigateToTab(route.key);
                }}
                onLongPress={() => navigateToTab(route.key)}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 100,
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  shell: {
    width: '100%',
    maxWidth: 480,
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    ...shadows.nav,
  },
  glass: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 31,
    overflow: 'hidden',
    backgroundColor: 'rgba(14, 12, 12, 0.7)',
  },
  tint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(8, 8, 8, 0.32)',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  tab: {
    flex: 1,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  iconArea: {
    width: 38,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeGlow: {
    position: 'absolute',
    width: 36,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(208, 0, 50, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255, 75, 22, 0.22)',
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 8.5,
    letterSpacing: 0.1,
    color: colors.textMuted,
  },
  labelActive: {
    color: colors.white,
    fontFamily: fonts.bold,
  },
});
