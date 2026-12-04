import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { getSupabaseClient } from './supabase';

/**
 * Business content publishing.
 *
 * A venue post is stored as a `posts` row plus one `post_media` row pointing at
 * a private Storage object. The database derives `author_type = 'business'`
 * from membership and puts every client submission into moderation, so this
 * client can submit content but cannot approve it.
 *
 * The bytes never pass through the JS heap on a device. The client asks Storage
 * for a single-use signed upload URL (`createSignedUploadUrl`, which is itself
 * authorised by the author's own folder policy) and hands that URL to the
 * platform HTTP stack, which streams the file straight off disk. That keeps a
 * 30 MB reel from becoming hundreds of MB of resident memory and gives real
 * progress, cancellation and an error status back.
 */

export type BusinessPostKind = 'photo' | 'video';
export type BusinessPostStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'removed';

const POST_MEDIA_BUCKET = 'post-media';

export interface PublishProgress {
  /** 0 → 1. */
  fraction: number;
  bytesSent: number;
  bytesTotal: number;
}

export interface PublishOptions {
  onProgress?: (progress: PublishProgress) => void;
  /**
   * Called once with a function that abandons the upload in flight. The promise
   * then rejects with `Upload cancelled.` and no post or object is left behind.
   */
  registerCancel?: (cancel: () => void) => void;
}

export interface PublishBusinessPostInput {
  businessId: string;
  uri: string;
  kind: BusinessPostKind;
  caption: string;
  tag?: string | null;
  /** Video length in milliseconds, as reported by the picker. */
  durationMs?: number | null;
  /** MIME type reported by the picker (e.g. video/mp4). */
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  fileSizeBytes?: number | null;
}

export interface ManagedPost {
  id: string;
  kind: BusinessPostKind;
  caption: string;
  status: BusinessPostStatus;
  createdAt: string;
  publishedAt: string | null;
}

type Client = ReturnType<typeof getSupabaseClient>;

function extensionFor(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('quicktime')) return 'mov';
  if (mime.includes('mp4')) return 'mp4';
  return mime.startsWith('video/') ? 'mp4' : 'jpg';
}

async function sizeOf(uri: string): Promise<number | null> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) return null;
    const size = (info as { size?: number }).size;
    return typeof size === 'number' && size > 0 ? size : null;
  } catch {
    return null;
  }
}

/** Streams one object into the private bucket, without loading it in JS. */
async function uploadObject(
  client: Client,
  path: string,
  uri: string,
  contentType: string,
  options: PublishOptions,
): Promise<void> {
  // React Native has no file part for storage-js' FormData path and reading the
  // whole file into an ArrayBuffer is exactly what made a 31.7 MB reel cost
  // ~5 minutes and ~520 MB of RAM. On a device the upload is delegated to the
  // native HTTP stack instead.
  if (Platform.OS === 'web') {
    const buffer = await (await fetch(uri)).arrayBuffer();
    options.onProgress?.({ fraction: 0, bytesSent: 0, bytesTotal: buffer.byteLength });
    const { error } = await client.storage
      .from(POST_MEDIA_BUCKET)
      .upload(path, buffer, { contentType, upsert: false });
    if (error) throw new Error(error.message);
    options.onProgress?.({
      fraction: 1,
      bytesSent: buffer.byteLength,
      bytesTotal: buffer.byteLength,
    });
    return;
  }

  const signed = await client.storage.from(POST_MEDIA_BUCKET).createSignedUploadUrl(path);
  if (signed.error) throw new Error(`Could not start the upload: ${signed.error.message}`);

  let cancelled = false;
  const task = FileSystem.createUploadTask(
    signed.data.signedUrl,
    uri,
    {
      httpMethod: 'PUT',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: { 'content-type': contentType },
    },
    (event) => {
      const total = event.totalBytesExpectedToSend || 0;
      options.onProgress?.({
        fraction: total > 0 ? Math.min(1, event.totalBytesSent / total) : 0,
        bytesSent: event.totalBytesSent,
        bytesTotal: total,
      });
    },
  );

  options.registerCancel?.(() => {
    cancelled = true;
    void task.cancelAsync();
  });

  let result: FileSystem.FileSystemUploadResult | null | undefined;
  try {
    result = await task.uploadAsync();
  } catch (uploadError) {
    if (cancelled) throw new Error('Upload cancelled.');
    throw uploadError instanceof Error ? uploadError : new Error('Upload failed.');
  }
  if (cancelled) throw new Error('Upload cancelled.');
  if (!result) throw new Error('Upload failed. Please try again.');
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Upload failed (HTTP ${result.status}). Please try again.`);
  }
}

export async function publishBusinessPost(
  input: PublishBusinessPostInput,
  options: PublishOptions = {},
): Promise<{ postId: string; status: BusinessPostStatus }> {
  const client = getSupabaseClient();
  const { data: authData } = await client.auth.getUser();
  let user = authData.user;
  if (!user) {
    // `getUser()` confirms the session with the server, so it also fails when
    // the device is offline. Only a genuinely absent session is a sign-in
    // problem; a cached one means the request never left the phone.
    const { data: sessionData } = await client.auth.getSession();
    user = sessionData.session?.user ?? null;
    if (!user) throw new Error('Sign in to publish content.');
    throw new Error('Could not reach RADIUS. Check your connection and try again.');
  }
  const userId = user.id;

  const fallbackMime = input.kind === 'video' ? 'video/mp4' : 'image/jpeg';
  const reported = input.mimeType ?? '';
  const contentType =
    reported.startsWith('video/') || reported.startsWith('image/') ? reported : fallbackMime;

  const fileName = `${Date.now()}.${extensionFor(contentType)}`;
  // The storage policy allows writes only inside the author's own uid folder.
  const path = `${userId}/${input.businessId}/${fileName}`;
  const fileSizeBytes = input.fileSizeBytes ?? (await sizeOf(input.uri));

  await uploadObject(client, path, input.uri, contentType, options);

  const { data: post, error: postError } = await client
    .from('posts')
    .insert({
      business_id: input.businessId,
      author_id: userId,
      kind: input.kind,
      caption: input.caption.trim(),
      tag: input.tag?.trim() || null,
      status: 'pending',
    })
    .select('id, status')
    .single();

  if (postError) {
    // Never leave an orphan object if the post row is refused by RLS.
    await client.storage.from(POST_MEDIA_BUCKET).remove([path]);
    throw new Error(postError.message);
  }

  const { error: mediaError } = await client.from('post_media').insert({
    post_id: post.id,
    media_type: input.kind === 'video' ? 'video' : 'image',
    storage_path: path,
    duration_seconds:
      input.kind === 'video' ? Math.max(1, Math.round((input.durationMs ?? 1000) / 1000)) : null,
    width: input.width ?? null,
    height: input.height ?? null,
    file_size_bytes: fileSizeBytes ?? null,
    mime_type: contentType,
    position: 0,
  });

  if (mediaError) {
    await client.from('posts').delete().eq('id', post.id);
    await client.storage.from(POST_MEDIA_BUCKET).remove([path]);
    throw new Error(mediaError.message);
  }

  return { postId: String(post.id), status: (post.status as BusinessPostStatus) ?? 'pending' };
}

/** The venue's own submissions, including ones still awaiting review. */
export async function fetchManagedPosts(businessId: string): Promise<ManagedPost[]> {
  const { data, error } = await getSupabaseClient()
    .from('posts')
    .select('id, kind, caption, status, created_at, published_at')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const record = row as Record<string, unknown>;
    return {
      id: String(record.id),
      kind: (record.kind as BusinessPostKind) ?? 'photo',
      caption: String(record.caption ?? ''),
      status: (record.status as BusinessPostStatus) ?? 'pending',
      createdAt: String(record.created_at ?? ''),
      publishedAt: (record.published_at as string | null) ?? null,
    };
  });
}
