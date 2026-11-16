import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

/**
 * Supabase client for RADIUS.
 *
 * Configuration comes from the two public environment variables in `.env`:
 *   EXPO_PUBLIC_SUPABASE_URL
 *   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
 *
 * `EXPO_PUBLIC_*` values are inlined into the client bundle, which is why only
 * the publishable key belongs here — never a service role key or other secret.
 *
 * Auth sessions are persisted with AsyncStorage (backed by localStorage on
 * web), so a signed-in session survives an app restart or page reload.
 *
 * `AppContext` imports this module to restore the session, keep the signed-in
 * user's private profile in sync, and expose sign-in, sign-up and sign-out.
 * Other screens still use the local demonstration data until their feature is
 * intentionally wired to Supabase.
 */

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const rawPublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

export const supabaseUrl = rawUrl.trim();
export const supabasePublishableKey = rawPublishableKey.trim();

export const SUPABASE_SETUP_HINT =
  'Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env (see .env.example), then restart the dev server with `npx expo start -c`.';

function isHttpsUrl(value: string): boolean {
  if (!value) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

const hasUrl = isHttpsUrl(supabaseUrl);
const hasKey = supabasePublishableKey.length > 0;
// A secret key would be embedded in the bundle and handed to every client.
// Refuse it even though it is technically a valid key.
const usesSecretKey = supabasePublishableKey.startsWith('sb_secret_');

/**
 * True when both variables are present and the URL looks like a Supabase
 * project URL. Check this before calling `getSupabaseClient()` so a missing
 * configuration shows an explanatory message instead of an unhandled crash.
 */
export const isSupabaseConfigured = hasUrl && hasKey && !usesSecretKey;

/** A message describing what is missing, or null when configuration is valid. */
export const supabaseConfigError: string | null = isSupabaseConfigured
  ? null
  : usesSecretKey
    ? 'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY contains a secret key (sb_secret_...). Use the publishable key instead — secret keys must never be shipped in an app bundle.'
    : hasUrl
      ? `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing. ${SUPABASE_SETUP_HINT}`
      : `EXPO_PUBLIC_SUPABASE_URL is missing or is not an https URL. ${SUPABASE_SETUP_HINT}`;

function createSupabaseClient(): SupabaseClient {
  const client = createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      storage: AsyncStorage,
      persistSession: true,
      autoRefreshToken: true,
      // On web, read tokens from the OAuth / magic-link redirect URL.
      // Native sign-in is handled through the app's own deep links.
      detectSessionInUrl: Platform.OS === 'web',
    },
  });

  // React Native pauses JS timers while the app is backgrounded, so token
  // refresh is resumed only while the app is in the foreground.
  if (Platform.OS !== 'web') {
    AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        client.auth.startAutoRefresh();
      } else {
        client.auth.stopAutoRefresh();
      }
    });
  }

  return client;
}

let client: SupabaseClient | null = null;

/**
 * Returns the shared client, creating it on first use.
 * Throws a descriptive error when the environment is not configured.
 */
export function getSupabaseClient(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error(supabaseConfigError ?? SUPABASE_SETUP_HINT);
  }
  if (!client) client = createSupabaseClient();
  return client;
}

// Do not create the client at module scope. Expo Router evaluates route modules
// in a Node environment while building the server manifest, and creating the
// Supabase client there touches `window` (through its browser storage default),
// which aborts release builds with "window is not defined".
// Always use `getSupabaseClient()` so creation happens at runtime on the device.
