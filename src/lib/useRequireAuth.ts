import { router, usePathname, type Href } from 'expo-router';
import { useEffect } from 'react';

import { useApp } from './AppContext';

/**
 * Guards a screen that requires a real Supabase session.
 *
 * Returns `ready: false` while the stored session is being restored (or while
 * the redirect is being applied), so the screen can hold its contents instead
 * of flashing private data. Signed-out visitors are sent to the auth modal
 * with a `redirect` back to the screen they tried to open.
 *
 * Pass `redirectTo` when the screen's identity lives in a query string that
 * `usePathname()` does not include (for example `/review/new?id=...`).
 */
export function useRequireAuth(redirectTo?: string) {
  const { authReady, isAuthenticated, profileReady } = useApp();
  const pathname = usePathname();
  const target = redirectTo ?? pathname;

  useEffect(() => {
    if (!authReady || isAuthenticated) return;

    router.replace({
      pathname: '/auth',
      params: { redirect: target },
    } as Href);
  }, [authReady, isAuthenticated, target]);

  return {
    authReady,
    isAuthenticated,
    profileReady,
    ready: authReady && isAuthenticated && profileReady,
  };
}
