import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useApp } from '@/lib/AppContext';
import { colors, fonts, gradients, shadows } from '@/theme';

type TabName = 'index' | 'feed' | 'map' | 'categories' | 'profile';

const TAB_CONFIG: Record<
  TabName,
  { label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }
> = {
  index: { label: 'Explore', icon: 'compass-outline', activeIcon: 'compass' },
  feed: { label: 'Feed', icon: 'play-circle-outline', activeIcon: 'play-circle' },
  map: { label: 'Map', icon: 'map', activeIcon: 'map' },
  categories: { label: 'Browse', icon: 'grid-outline', activeIcon: 'grid' },
  profile: { label: 'You', icon: 'person-outline', activeIcon: 'person' },
};

const ORDER: TabName[] = ['index', 'feed', 'map', 'categories', 'profile'];

function TabItem({
  routeName,
  label,
  icon,
  activeIcon,
  focused,
  onPress,
  onLongPress,
  center = false,
}: {
  routeName: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  focused: boolean;
  onPress: () => void;
  onLongPress: () => void;
  center?: boolean;
}) {
  const [active] = useState(() => new Animated.Value(focused ? 1 : 0));

  useEffect(() => {
    Animated.spring(active, {
      toValue: focused ? 1 : 0,
      damping: 16,
      stiffness: 190,
      mass: 0.6,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [active, focused]);

  if (center) {
    return (
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel="Map"
        onPress={onPress}
        onLongPress={onLongPress}
        style={styles.centerSlot}>
        <Animated.View
          style={[
            styles.centerHalo,
            {
              opacity: active.interpolate({ inputRange: [0, 1], outputRange: [0.34, 1] }),
              transform: [
                {
                  scale: active.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] }),
                },
              ],
            },
          ]}
        />
        <View style={[styles.centerRing, focused && styles.centerRingActive]}>
          <LinearGradient
            colors={gradients.primary}
            style={styles.centerGradient}
            start={{ x: 0.15, y: 0.1 }}
            end={{ x: 0.9, y: 0.85 }}>
            <Ionicons name="map" size={23} color={colors.white} />
          </LinearGradient>
        </View>
        <Text style={[styles.centerLabel, focused && styles.labelActive]}>Map</Text>
      </Pressable>
    );
  }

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
                { scale: active.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) },
              ],
            },
          ]}
        />
        <Ionicons
          name={focused ? activeIcon : icon}
          size={20}
          color={focused ? colors.accentHot : colors.textMuted}
        />
      </View>
      <Text style={[styles.label, focused && styles.labelActive]}>{label}</Text>
    </Pressable>
  );
}

export function FloatingTabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { haptic } = useApp();

  const orderedRoutes = ORDER.map((name) =>
    state.routes.find((route) => route.name === name),
  ).filter(Boolean);

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          bottom: Math.max(insets.bottom, 10) + 7,
        },
      ]}>
      <View style={styles.glow} />
      <View style={styles.shell}>
        <View style={styles.glass}>
          <BlurView
            intensity={72}
            tint="dark"
            blurMethod="dimezisBlurViewSdk31Plus"
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(255,255,255,0.09)', 'rgba(255,255,255,0.015)']}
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
            const isCenter = route.name === 'map';
            const onPress = () => {
              haptic();
              if (!isFocused) navigateToTab(route.key);
            };
            const onLongPress = () => {
              navigateToTab(route.key);
            };
            return (
              <TabItem
                key={route.key}
                routeName={route.name}
                label={config.label}
                icon={config.icon}
                activeIcon={config.activeIcon}
                focused={isFocused}
                center={isCenter}
                onPress={onPress}
                onLongPress={onLongPress}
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
    left: 16,
    right: 16,
    zIndex: 100,
    maxWidth: 508,
    alignSelf: 'center',
    marginHorizontal: 'auto',
  },
  glow: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: -12,
    height: 95,
    borderRadius: 50,
    backgroundColor: 'rgba(255, 75, 22, 0.05)',
  },
  shell: {
    height: 74,
    borderRadius: 37,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.13)',
    ...shadows.nav,
  },
  glass: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    borderRadius: 37,
    overflow: 'hidden',
    backgroundColor: 'rgba(16, 14, 14, 0.66)',
  },
  tint: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(8, 8, 8, 0.38)',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingTop: 3,
  },
  tab: {
    flex: 1,
    height: 66,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  iconArea: {
    width: 44,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeGlow: {
    position: 'absolute',
    width: 38,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 75, 22, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 75, 22, 0.18)',
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    letterSpacing: 0.1,
    color: colors.textMuted,
  },
  labelActive: {
    color: colors.accentHot,
    fontFamily: fonts.bold,
  },
  centerSlot: {
    flex: 1,
    height: 74,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 0,
  },
  centerHalo: {
    position: 'absolute',
    top: -20,
    width: 67,
    height: 67,
    borderRadius: 34,
    borderWidth: 1,
    borderColor: 'rgba(255, 75, 22, 0.34)',
    backgroundColor: 'rgba(255, 75, 22, 0.09)',
  },
  centerRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    padding: 2,
    marginTop: -18,
    backgroundColor: 'rgba(10, 8, 8, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    ...shadows.accent,
  },
  centerRingActive: {
    borderColor: 'rgba(255, 75, 22, 0.62)',
  },
  centerGradient: {
    flex: 1,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerLabel: {
    fontFamily: fonts.semibold,
    fontSize: 8.5,
    color: colors.textMuted,
    marginTop: 7,
  },
});
