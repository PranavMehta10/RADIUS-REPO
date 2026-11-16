import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import type { AvatarCrop } from '@/types';

/**
 * Profile picture storage.
 *
 * This is the local adapter for profile images. It keeps the same shape a
 * remote object store would need — a file that belongs to a user, a durable
 * location, and validated uploads — so it can be swapped for Supabase Storage
 * (`avatars/<user-id>/<file>`) without touching the screens.
 *
 * Storage is scoped by user id, so one account can never read or overwrite
 * another account's picture.
 */

const MAX_BYTES = 8 * 1024 * 1024;

const ALLOWED_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/jpg',
];

export interface StoredPicture {
  /** A durable location for the image on this device. */
  uri: string;
  mimeType?: string;
  bytes?: number;
  width?: number;
  height?: number;
  crop?: AvatarCrop;
  updatedAt: string;
}

export interface PictureAsset {
  uri: string;
  mimeType?: string | null;
  fileSize?: number | null;
  width?: number;
  height?: number;
  fileName?: string | null;
}

const storageKey = (userId: string) => `@radius/profile-picture/v1:${userId}`;

function folderFor(userId: string) {
  return new Directory(Paths.document, 'profile-pictures', safeSegment(userId));
}

function safeSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_');
}

/**
 * Validates an upload before anything is written. Returns an error message
 * for the user, or null when the file is acceptable.
 */
export function validatePicture(asset: PictureAsset): string | null {
  const mime = asset.mimeType?.toLowerCase();
  if (mime && !ALLOWED_MIME.includes(mime)) {
    return 'That file type is not supported. Choose a JPEG, PNG or WebP image.';
  }
  if (asset.fileSize != null && asset.fileSize > MAX_BYTES) {
    return 'That image is larger than 8 MB. Choose a smaller one.';
  }
  if (!asset.uri) {
    return 'No image was returned by the picker.';
  }
  return null;
}

export interface StoreResult {
  ok: boolean;
  picture?: StoredPicture;
  error?: string;
}

/**
 * Stores the picture for the given user and returns the stored record.
 * The previous picture for that user is removed.
 */
export async function storePicture(
  userId: string,
  asset: PictureAsset,
  crop?: AvatarCrop,
): Promise<StoreResult> {
  const invalid = validatePicture(asset);
  if (invalid) return { ok: false, error: invalid };

  try {
    if (Platform.OS === 'web') {
      // The web picker hands back a blob URL, which does not survive a reload.
      // The picture is re-encoded at a sensible avatar size so it can be kept.
      const durableUri = await downscaleOnWeb(asset.uri);
      await AsyncStorage.setItem(
        storageKey(userId),
        JSON.stringify({
          uri: durableUri,
          mimeType: asset.mimeType ?? undefined,
          bytes: asset.fileSize ?? undefined,
          width: asset.width,
          height: asset.height,
          crop,
          updatedAt: new Date().toISOString(),
        } satisfies StoredPicture),
      );
      return { ok: true, picture: (await loadPicture(userId)) ?? undefined };
    }

    const folder = folderFor(userId);
    if (!folder.exists) folder.create({ intermediates: true });

    const extension = extensionFor(asset);
    const fileName = `avatar-${Date.now()}.${extension}`;
    const destination = new File(folder, fileName);

    const source = new File(asset.uri);
    await source.copy(destination);

    const stored: StoredPicture = {
      uri: destination.uri,
      mimeType: asset.mimeType ?? undefined,
      bytes: asset.fileSize ?? undefined,
      width: asset.width,
      height: asset.height,
      crop,
      updatedAt: new Date().toISOString(),
    };

    await AsyncStorage.setItem(storageKey(userId), JSON.stringify(stored));
    await removePrevious(userId, stored.uri);
    return { ok: true, picture: stored };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : 'The upload could not be completed. Please try again.',
    };
  }
}

/** Reads the stored picture for a user, or null when there is none. */
export async function loadPicture(userId: string): Promise<StoredPicture | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPicture;
    if (!parsed?.uri) return null;
    if (Platform.OS !== 'web' && !new File(parsed.uri).exists) {
      await AsyncStorage.removeItem(storageKey(userId));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Removes the stored picture for a user and the file behind it. */
export async function removePicture(userId: string): Promise<void> {
  try {
    const existing = await loadPicture(userId);
    await AsyncStorage.removeItem(storageKey(userId));
    if (existing && Platform.OS !== 'web') {
      const file = new File(existing.uri);
      if (file.exists) file.delete();
    }
    if (Platform.OS !== 'web') {
      const folder = folderFor(userId);
      if (folder.exists) folder.delete();
    }
  } catch {
    // Removing a picture should never block the user; the record is cleared
    // above regardless.
  }
}

/** Updates only the crop and position of an already stored picture. */
export async function updateCrop(
  userId: string,
  crop: AvatarCrop | undefined,
): Promise<StoredPicture | null> {
  const existing = await loadPicture(userId);
  if (!existing) return null;
  const next: StoredPicture = { ...existing, crop, updatedAt: new Date().toISOString() };
  await AsyncStorage.setItem(storageKey(userId), JSON.stringify(next));
  return next;
}

async function removePrevious(userId: string, keepUri: string) {
  try {
    const folder = folderFor(userId);
    if (!folder.exists) return;
    for (const file of folder.list()) {
      if (file instanceof File && file.uri !== keepUri) {
        if (file.exists) file.delete();
      }
    }
  } catch {
    // Leaving an orphan file is harmless.
  }
}

function extensionFor(asset: PictureAsset) {
  const mime = asset.mimeType?.toLowerCase();
  if (mime?.includes('png')) return 'png';
  if (mime?.includes('webp')) return 'webp';
  if (mime?.includes('heic') || mime?.includes('heif')) return 'heic';
  const fromName = asset.fileName?.split('.').pop()?.toLowerCase();
  if (fromName && ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(fromName)) {
    return fromName === 'jpeg' ? 'jpg' : fromName;
  }
  return 'jpg';
}

interface WebCanvas {
  width: number;
  height: number;
  getContext(type: '2d'): { drawImage(source: unknown, x: number, y: number, w: number, h: number): void } | null;
  toDataURL(type: string, quality: number): string;
}

/**
 * Re-encodes a picked picture to a durable, avatar-sized data URI on web.
 * Blob URLs are discarded when the tab closes, so the bytes are copied out
 * before they are stored.
 */
async function downscaleOnWeb(uri: string, maxSize = 512): Promise<string> {
  const scope = globalThis as unknown as {
    document?: { createElement(tag: string): WebCanvas };
    Image?: new () => { onload: (() => void) | null; onerror: (() => void) | null; src: string; width: number; height: number };
  };

  if (!scope.document || !scope.Image) {
    throw new Error('Images cannot be processed on this platform');
  }

  return new Promise((resolve, reject) => {
    const image = new scope.Image!();
    image.onload = () => {
      try {
        const longest = Math.max(image.width, image.height) || 1;
        const scale = Math.min(1, maxSize / longest);
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));

        const canvas = scope.document!.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas is unavailable');
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch (error) {
        reject(error instanceof Error ? error : new Error('The image could not be processed'));
      }
    };
    image.onerror = () => reject(new Error('The image could not be read'));
    image.src = uri;
  });
}
