import { useCallback, useEffect, useReducer, useState } from 'react';

import {
  fetchPublicBusiness,
  isBusinessId,
  listPublishedBusinesses,
  type ReelSummary,
} from './businessApi';
import type { Business } from '@/types';

interface State {
  business: Business | null;
  reels: ReelSummary[];
  loading: boolean;
  error: string | null;
}

/**
 * Loads a public venue by its Supabase id. Returns `loading: false` and no
 * business for anything that is not a real id — the caller decides how to
 * handle demo ids, so a real id never falls back to bundled fixtures.
 */
interface DiscoveryState {
  status: 'loading' | 'ready' | 'error';
  businesses: Business[];
  error: string | null;
}

type DiscoveryAction =
  | { type: 'loaded'; businesses: Business[] }
  | { type: 'failed'; message: string }
  | { type: 'loading' };

function discoveryReducer(state: DiscoveryState, action: DiscoveryAction): DiscoveryState {
  switch (action.type) {
    case 'loaded':
      return { status: 'ready', businesses: action.businesses, error: null };
    case 'failed':
      return { status: 'error', businesses: state.businesses, error: action.message };
    default:
      return { ...state, status: 'loading', error: null };
  }
}

/**
 * Live discovery list for Explore: published venues only, with a reload used
 * by pull-to-refresh and by retrying a failed query.
 */
export function usePublishedBusinesses() {
  const [state, dispatch] = useReducer(discoveryReducer, {
    status: 'loading',
    businesses: [],
    error: null,
  });

  const fetchNow = useCallback(async () => {
    try {
      const rows = await listPublishedBusinesses();
      dispatch({ type: 'loaded', businesses: rows });
      return rows;
    } catch (loadError) {
      dispatch({
        type: 'failed',
        message: loadError instanceof Error ? loadError.message : 'Could not load places.',
      });
      return [];
    }
  }, []);

  const reload = useCallback(async () => {
    dispatch({ type: 'loading' });
    return fetchNow();
  }, [fetchNow]);

  useEffect(() => {
    void fetchNow();
  }, [fetchNow]);

  return {
    businesses: state.businesses,
    loading: state.status === 'loading',
    error: state.error,
    reload,
  };
}

export function usePublicBusiness(id: string | undefined) {
  const real = isBusinessId(id);
  const [state, setState] = useState<State>(() =>
    real
      ? { business: null, reels: [], loading: true, error: null }
      : { business: null, reels: [], loading: false, error: null },
  );

  useEffect(() => {
    if (!real || !id) return;
    let alive = true;
    fetchPublicBusiness(id)
      .then((result) => {
        if (!alive) return;
        setState({
          business: result.business,
          reels: result.reels,
          loading: false,
          error: result.business ? null : 'This listing is not available.',
        });
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setState({
          business: null,
          reels: [],
          loading: false,
          error: error instanceof Error ? error.message : 'Could not load this listing.',
        });
      });
    return () => {
      alive = false;
    };
  }, [id, real]);

  return { real, ...state };
}
