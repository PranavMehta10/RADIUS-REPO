import type { SupabaseClient } from '@supabase/supabase-js';

import { FEED_SELECT, POST_MEDIA_BUCKET, SIGNED_URL_TTL_SECONDS, type FeedPostRow } from './feed';
import { getSupabaseClient } from './supabase';

/**
 * Reel interactions: likes, saves and comments.
 *
 * Every write is scoped to the signed-in user and relies on the existing RLS
 * policies (see 20261113000800_social_feed.sql and
 * 20261126000400_post_comments_and_saves.sql):
 *   - post_likes / post_saves / post_comments each have a unique
 *     (user_id, post_id) style constraint, so a duplicate is rejected by the
 *     database rather than trusted to the client.
 *   - only the owner can delete their own row.
 *
 * Only the publishable-key client is used here; no service-role key is ever
 * bundled into the app.
 */

export interface PostComment {
  id: string;
  postId: string;
  userId: string;
  authorName: string;
  text: string;
  createdAt: string;
}

interface CommentRow {
  id: string;
  post_id: string;
  user_id: string;
  author_name: string;
  text: string;
  created_at: string;
}

function client(): SupabaseClient {
  return getSupabaseClient();
}

function messageOf(error: unknown, fallback: string): string {
  const raw = (error as { message?: unknown } | null)?.message;
  const text = typeof raw === 'string' ? raw.toLowerCase() : '';

  if (
    text.includes('failed to fetch') ||
    text.includes('network request failed') ||
    text.includes('networkerror') ||
    text.includes('fetch failed')
  ) {
    return 'Could not reach RADIUS. Check your internet connection and try again.';
  }
  return fallback;
}

function toComment(row: CommentRow): PostComment {
  return {
    id: row.id,
    postId: row.post_id,
    userId: row.user_id,
    authorName: row.author_name,
    text: row.text,
    createdAt: row.created_at,
  };
}

/** The signed-in user's own likes and saves, so state survives a relaunch. */
export async function fetchMyInteractions(): Promise<{
  likedPostIds: string[];
  savedPostIds: string[];
}> {
  const supabase = client();
  const [likes, saves] = await Promise.all([
    supabase.from('post_likes').select('post_id'),
    supabase.from('post_saves').select('post_id'),
  ]);

  if (likes.error) throw likes.error;
  if (saves.error) throw saves.error;

  return {
    likedPostIds: (likes.data ?? [])
      .map((row) => (row as { post_id?: string }).post_id)
      .filter((id): id is string => typeof id === 'string'),
    savedPostIds: (saves.data ?? [])
      .map((row) => (row as { post_id?: string }).post_id)
      .filter((id): id is string => typeof id === 'string'),
  };
}

/** Adds a like. A duplicate (user_id, post_id) is treated as already liked. */
export async function addPostLike(postId: string): Promise<void> {
  const { error } = await client()
    .from('post_likes')
    .insert({ post_id: postId });
  if (error && error.code !== '23505') {
    throw new Error(messageOf(error, 'Could not like this reel.'));
  }
}

/** Removes the signed-in user's like. RLS only permits deleting their own row. */
export async function removePostLike(postId: string): Promise<void> {
  const { error } = await client().from('post_likes').delete().eq('post_id', postId);
  if (error) throw new Error(messageOf(error, 'Could not unlike this reel.'));
}

/** Saves a reel for later. A duplicate is treated as already saved. */
export async function addPostSave(postId: string): Promise<void> {
  const { error } = await client()
    .from('post_saves')
    .insert({ post_id: postId });
  if (error && error.code !== '23505') {
    throw new Error(messageOf(error, 'Could not save this reel.'));
  }
}

/** Removes the signed-in user's save. */
export async function removePostSave(postId: string): Promise<void> {
  const { error } = await client().from('post_saves').delete().eq('post_id', postId);
  if (error) throw new Error(messageOf(error, 'Could not remove this save.'));
}

export async function fetchPostComments(postId: string): Promise<PostComment[]> {
  const { data, error } = await client()
    .from('post_comments')
    .select('id,post_id,user_id,author_name,text,created_at')
    .eq('post_id', postId)
    .order('created_at', { ascending: true })
    .limit(200);

  if (error) throw new Error(messageOf(error, 'Could not load comments.'));
  return ((data ?? []) as CommentRow[]).map(toComment);
}

export async function addPostComment(
  postId: string,
  text: string,
  authorName: string,
): Promise<PostComment> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('Write something first.');
  if (trimmed.length > 500) throw new Error('Comments are limited to 500 characters.');

  const { data, error } = await client()
    .from('post_comments')
    .insert({
      post_id: postId,
      // user_id is not sent: the column defaults to auth.uid() and the insert
      // policy re-asserts it, so a comment can only ever be attributed to the
      // caller.
      text: trimmed,
      author_name: authorName,
    })
    .select('id,post_id,user_id,author_name,text,created_at')
    .single();

  if (error) throw new Error(messageOf(error, 'Could not post your comment.'));
  return toComment(data as CommentRow);
}

export async function deletePostComment(commentId: string): Promise<void> {
  const { error } = await client().from('post_comments').delete().eq('id', commentId);
  if (error) throw new Error(messageOf(error, 'Could not delete that comment.'));
}

export interface SavedReel {
  id: string;
  businessId: string;
  businessName: string;
  caption: string;
  cover?: string;
}

/**
 * Resolves saved post ids into displayable reels for Profile → Saved.
 * Uses the same read path as the Feed so only posts the viewer may see return.
 */
export async function fetchSavedReels(postIds: string[]): Promise<SavedReel[]> {
  if (postIds.length === 0) return [];
  const supabase = client();

  const { data, error } = await supabase
    .from('posts')
    .select(FEED_SELECT)
    .in('id', postIds);

  if (error) throw new Error(messageOf(error, 'Could not load saved reels.'));

  const rows = (data ?? []) as unknown as FeedPostRow[];
  const coverPaths = new Set<string>();
  for (const row of rows) {
    const business = Array.isArray(row.business) ? row.business[0] : row.business;
    if (business?.cover_path) coverPaths.add(business.cover_path);
  }

  const signed = new Map<string, string>();
  if (coverPaths.size > 0) {
    const { data: urls } = await supabase.storage
      .from(POST_MEDIA_BUCKET)
      .createSignedUrls([...coverPaths], SIGNED_URL_TTL_SECONDS);
    for (const row of (urls ?? []) as { path: string | null; signedUrl?: string | null }[]) {
      if (row.path && row.signedUrl) signed.set(row.path, row.signedUrl);
    }
  }

  const byId = new Map<string, SavedReel>();
  for (const row of rows) {
    const business = Array.isArray(row.business) ? row.business[0] : row.business;
    byId.set(row.id, {
      id: row.id,
      businessId: row.business_id ?? business?.id ?? '',
      businessName: business?.name ?? 'RADIUS venue',
      caption: row.caption ?? '',
      cover: business?.cover_path ? signed.get(business.cover_path) : undefined,
    });
  }

  // Preserve the order the user saved things in.
  return postIds.map((id) => byId.get(id)).filter((reel): reel is SavedReel => Boolean(reel));
}
