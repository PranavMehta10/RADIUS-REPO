import { StyleProp, ViewStyle } from 'react-native';

import { useApp } from '@/lib/AppContext';
import { Avatar } from './Avatar';

interface ProfileAvatarProps {
  size?: number;
  ring?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The signed-in customer's picture, including the crop and position they
 * chose. Reading it from context keeps every avatar in the app in step after
 * an upload.
 */
export function ProfileAvatar({ size = 40, ring = false, style }: ProfileAvatarProps) {
  const { profile } = useApp();

  return (
    <Avatar
      source={profile.avatar}
      name={profile.name}
      size={size}
      ring={ring}
      crop={profile.avatarCrop}
      style={style}
    />
  );
}
