import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';

import type { ImageRef, Place, Post } from '@/types';

import {
  FEED_PAGE_SIZE,
  POST_MEDIA_BUCKET,
  SIGNED_URL_TTL_SECONDS,
  feedErrorMessage,
  feedReducer,
  fetchFeedPage,
  initialFeedState,
  type FeedItem,
  type FeedMode,
} from './feed';
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigError } from './supabase';

/**
 * Binds the read-only Feed query to the shared publishable-key Supabase
 * client. Media lives in a private bucket, so object paths are exchanged for
 * short-lived signed URLs here — never public bucket URLs.
 *
 * There is no demo fallback: if the query fails the Feed shows an error with
 * retry instead of pretending bundled fixtures are live content.
 */

export interface FeedEntryBusiness {
  id: string;
  name: string;
  neighborhood: string;
  cuisine: string;
  costForTwo: number | null;
  cover?: ImageRef;
}

export interface FeedEntry {
  post: Post;
  business: FeedEntryBusiness;
}

type Supabase = ReturnType<typeof getSupabaseClient>;

interface SignedUrlRow {
  path: string | null;
  signedUrl?: string | null;
  signedURL?: string | null;
  error?: string | null;
}

/** One batched signing call per page (video + cover paths). */
async function signMediaPaths(client: Supabase, items: FeedItem[]): Promise<Map<string, string>> {
  const paths = new Set<string>();
  for (const item of items) {
    if (item.videoPath) paths.add(item.videoPath);
    if (item.businessCoverPath) paths.add(item.businessCoverPath);
  }
  if (paths.size === 0) return new Map();

  const { data, error } = await client.storage
    .from(POST_MEDIA_BUCKET)
    .createSignedUrls([...paths], SIGNED_URL_TTL_SECONDS);

  if (error) throw error;

  const signed = new Map<string, string>();
  for (const row of (data ?? []) as SignedUrlRow[]) {
    const url = row.signedUrl ?? row.signedURL;
    if (row.path && url) signed.set(row.path, url);
  }
  return signed;
}

function entryFromItem(item: FeedItem, signed: Record<string, string>): FeedEntry | null {
  const video = signed[item.videoPath];
  if (!video) return null;
  const cover = item.businessCoverPath ? signed[item.businessCoverPath] : undefined;

  return {
    business: {
      id: item.businessId,
      name: item.businessName,
      neighborhood: item.businessNeighborhood,
      cuisine: item.businessCuisine,
      costForTwo: item.businessCostForTwo,
      cover,
    },
    post: {
      id: item.id,
      businessId: item.businessId,
      kind: 'video',
      authorType: item.authorType,
      authorName: item.authorName,
      authorAvatar: cover,
      caption: item.caption,
      media: cover,
      video,
      tag: item.tag ?? undefined,
      likes: item.likeCount,
      comments: item.commentCount,
      music: item.musicLabel ?? undefined,
      createdAt: item.createdAt,
    },
  };
}

export function useFeed(place: Place, mode: FeedMode) {
  const [state, dispatch] = useReducer(feedReducer, initialFeedState);
  const requestRef = useRef(0);

  const load = useCallback(
    async (targetPage: number, reset: boolean) => {
      const requestId = ++requestRef.current;
      dispatch(reset ? { type: 'reset' } : { type: 'loadMoreStart' });

      if (!isSupabaseConfigured) {
        dispatch({
          type: 'failed',
          message: supabaseConfigError ?? 'RADIUS is not connected to its database yet.',
          page: targetPage,
        });
        return;
      }

      try {
        const client = getSupabaseClient();
        const result = await fetchFeedPage(client, {
          place,
          mode,
          page: targetPage,
          pageSize: FEED_PAGE_SIZE,
        });
        const signed = await signMediaPaths(client, result.items);
        if (requestId !== requestRef.current) return;

        dispatch({
          type: 'pageLoaded',
          items: result.items,
          page: targetPage,
          hasMore: result.hasMore,
          mediaUrls: Object.fromEntries(signed),
        });
      } catch (error) {
        if (requestId !== requestRef.current) return;
        dispatch({ type: 'failed', message: feedErrorMessage(error), page: targetPage });
      }
    },
    [mode, place],
  );

  // Reload from the first page whenever the area or the Feed segment changes.
  // The cleanup invalidates any response still in flight for the old query.
  useEffect(() => {
    load(0, true);
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  const loadMore = useCallback(() => {
    if (state.status !== 'ready' || !state.hasMore || state.loadingMore || state.error) {
      return;
    }
    load(state.page + 1, false);
  }, [load, state]);

  const retry = useCallback(() => {
    if (state.failedPage && state.failedPage > 0) {
      load(state.failedPage, false);
      return;
    }
    load(0, true);
  }, [load, state.failedPage]);

  const entries = useMemo(
    () =>
      state.items
        .map((item) => entryFromItem(item, state.mediaUrls))
        .filter((entry): entry is FeedEntry => entry !== null),
    [state.mediaUrls, state.items],
  );

  return {
    status: state.status,
    entries,
    error: state.error,
    hasMore: state.hasMore,
    loadingMore: state.loadingMore,
    loadMore,
    retry,
  };
}
