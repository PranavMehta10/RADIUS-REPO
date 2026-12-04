import { useCallback, useEffect, useReducer } from 'react';

import { listMyBusinesses, type ManagedBusiness } from './businessApi';

type State =
  | { status: 'loading'; businesses: ManagedBusiness[]; error: null }
  | { status: 'ready'; businesses: ManagedBusiness[]; error: null }
  | { status: 'error'; businesses: ManagedBusiness[]; error: string };

type Action =
  | { type: 'loaded'; businesses: ManagedBusiness[] }
  | { type: 'failed'; message: string }
  | { type: 'loading' };

function reducer(state: State, action: Action): State {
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
 * Loads the signed-in user's venues. Only businesses where the caller has an
 * active membership are returned; RLS enforces that server-side.
 */
export function useMyBusinesses() {
  const [state, dispatch] = useReducer(reducer, {
    status: 'loading',
    businesses: [],
    error: null,
  });

  const reload = useCallback(async () => {
    dispatch({ type: 'loading' });
    try {
      const businesses = await listMyBusinesses();
      dispatch({ type: 'loaded', businesses });
      return businesses;
    } catch (error) {
      dispatch({
        type: 'failed',
        message: error instanceof Error ? error.message : 'Could not load your business.',
      });
      return [];
    }
  }, []);

  useEffect(() => {
    let alive = true;
    listMyBusinesses()
      .then((businesses) => {
        if (alive) dispatch({ type: 'loaded', businesses });
      })
      .catch((error: unknown) => {
        if (alive) {
          dispatch({
            type: 'failed',
            message: error instanceof Error ? error.message : 'Could not load your business.',
          });
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  return {
    ...state,
    reload,
    primary: state.businesses[0] ?? null,
  };
}

export type { ManagedBusiness };
