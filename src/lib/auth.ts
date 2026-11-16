import type { User } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

import type { AvatarCrop, UserProfile } from '@/types';

import { getSupabaseClient } from './supabase';

/**
 * Supabase Auth helpers for RADIUS.
 *
 * The app uses one email/password identity per person. `auth.users` owns the
 * credentials; the matching `public.profiles` row is created lazily on the
 * first authenticated load (the database has no signup trigger). Profiles are
 * private: every query here is scoped to the signed-in user's id, and RLS
 * enforces the same rule server-side.
 */

/** The `public.profiles` columns this app reads or writes. */
export interface ProfileRow {
  id: string;
  username: string | null;
  display_name: string;
  bio: string | null;
  avatar_path: string | null;
  avatar_crop: unknown;
  phone: string | null;
  city: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthResult {
  ok: boolean;
  /** A message safe to show to the user. */
  message?: string;
  /** The account exists but Supabase still needs the email confirmed. */
  requiresEmailConfirmation?: boolean;
}

export interface SignInInput {
  email: string;
  password: string;
}

export interface SignUpInput {
  email: string;
  password: string;
  name: string;
  phone?: string;
}

export interface AuthIdentity {
  id: string;
  email: string | null;
  displayName: string;
  phone: string | null;
}

interface ErrorLike {
  code?: string | null;
  message?: string | null;
  status?: number | null;
  name?: string | null;
}

/** A human-readable message for Supabase Auth and PostgREST errors. */
export function getAuthErrorMessage(error: unknown): string {
  const candidate = (error ?? {}) as ErrorLike;
  const code = candidate.code ?? '';
  const raw = candidate.message ?? '';
  const text = raw.toLowerCase();

  switch (code) {
    case 'invalid_credentials':
      return 'That email and password do not match. Check them and try again.';
    case 'email_not_confirmed':
      return 'Confirm your email address first. Check your inbox for the confirmation link.';
    case 'user_already_exists':
    case 'email_exists':
      return 'An account with this email already exists. Sign in instead.';
    case 'weak_password':
      return 'Choose a stronger password. It must be at least 6 characters.';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'signup_disabled':
      return 'New accounts are not available right now.';
    case 'email_address_invalid':
      return 'Enter a valid email address.';
    case 'same_password':
      return 'Choose a password you have not used for this account before.';
    case 'session_not_found':
    case 'refresh_token_not_found':
      return 'Your session has expired. Sign in again.';
    case '23505':
      return 'That profile detail is already in use.';
    case '23514':
      return 'Some of those details are not valid. Check the phone number and try again.';
    case '42501':
      return 'You do not have permission to change this profile.';
    default:
      break;
  }

  if (text.includes('invalid login credentials')) {
    return 'That email and password do not match. Check them and try again.';
  }
  if (text.includes('email not confirmed')) {
    return 'Confirm your email address first. Check your inbox for the confirmation link.';
  }
  if (text.includes('password should be at least')) {
    return 'Choose a stronger password. It must be at least 6 characters.';
  }
  if (text.includes('user already registered') || text.includes('already been registered')) {
    return 'An account with this email already exists. Sign in instead.';
  }
  if (
    text.includes('failed to fetch') ||
    text.includes('network request failed') ||
    text.includes('networkerror') ||
    text.includes('fetch failed')
  ) {
    return 'Could not reach Supabase. Check your internet connection and try again.';
  }
  if (text.includes('supabase') && text.includes('not configured')) {
    return raw;
  }

  return raw.trim() || 'Something went wrong. Please try again.';
}

/** The display name to use for a brand-new profile row. */
export function displayNameFor(user: Pick<User, 'email' | 'user_metadata'>): string {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const candidates = [metadata.display_name, metadata.full_name, metadata.name];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim().slice(0, 80);
    }
  }

  const localPart = user.email?.split('@')[0]?.trim();
  return localPart ? localPart.slice(0, 80) : 'RADIUS member';
}

/** Picks a phone number out of signup metadata only when the profile constraint allows it. */
export function metadataPhoneFor(user: Pick<User, 'user_metadata'>): string | null {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const phone = metadata.phone;
  if (typeof phone !== 'string') return null;

  const trimmed = phone.trim();
  if (trimmed.length < 5 || trimmed.length > 20) return null;
  return trimmed;
}

/**
 * Loads the signed-in user's private profile, creating it on first use.
 * The insert is retried as a select if another request won the race.
 */
export async function loadProfileRow(identity: AuthIdentity): Promise<ProfileRow> {
  const client = getSupabaseClient();

  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', identity.id)
    .maybeSingle();

  if (error) throw error;
  if (data) return data as ProfileRow;

  const { data: created, error: insertError } = await client
    .from('profiles')
    .insert({
      id: identity.id,
      display_name: identity.displayName.slice(0, 80) || 'RADIUS member',
      phone: identity.phone,
    })
    .select('*')
    .single();

  if (!insertError && created) return created as ProfileRow;

  // A duplicate key means the row appeared between the select and the insert.
  if (insertError && insertError.code !== '23505') throw insertError;

  const { data: retried, error: retryError } = await client
    .from('profiles')
    .select('*')
    .eq('id', identity.id)
    .single();

  if (retryError) throw retryError;
  return retried as ProfileRow;
}

/** Writes the editable profile columns. Only the signed-in user's row is touched. */
export async function updateProfileRow(
  userId: string,
  patch: Partial<Pick<UserProfile, 'name' | 'phone' | 'city'>>,
): Promise<ProfileRow | null> {
  const updates: Record<string, unknown> = {};

  if (patch.name !== undefined) updates.display_name = patch.name.trim().slice(0, 80);
  if (patch.phone !== undefined) updates.phone = patch.phone.trim() || null;
  if (patch.city !== undefined) updates.city = patch.city.trim() || null;

  if (Object.keys(updates).length === 0) return null;

  const client = getSupabaseClient();
  const { data, error } = await client
    .from('profiles')
    .update(updates)
    .eq('id', userId)
    .select('*')
    .maybeSingle();

  if (error) throw error;
  return (data as ProfileRow | null) ?? null;
}

/** Changes the email on the auth identity. May require confirmation by email. */
export async function requestEmailChange(email: string): Promise<AuthResult> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.updateUser(
    { email },
    { emailRedirectTo: emailRedirectUrl() },
  );

  if (error) return { ok: false, message: getAuthErrorMessage(error) };

  if (data.user?.email?.toLowerCase() === email.toLowerCase()) {
    return { ok: true };
  }

  return {
    ok: true,
    requiresEmailConfirmation: true,
    message: 'Check your inbox to confirm your new email address before it takes effect.',
  };
}

/** Sends a Supabase password-reset email to the given address. */
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  try {
    const client = getSupabaseClient();
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: emailRedirectUrl(),
    });
    if (error) return { ok: false, message: getAuthErrorMessage(error) };
    return {
      ok: true,
      message: 'If that email has an account, a password reset link is on its way.',
    };
  } catch (error) {
    return { ok: false, message: getAuthErrorMessage(error) };
  }
}

/** The app route that consumes Supabase email confirmation and recovery links. */
const EMAIL_LINK_PATH = '/auth/confirm';

const EMAIL_LINK_VERIFIED = 'Email verified. You are signed in.';
const EMAIL_LINK_OPEN = 'Open the confirmation link from your email to continue.';

/**
 * The deep link Supabase should send email links back to.
 *
 * Must also be allow-listed under Auth → URL Configuration in the Supabase
 * dashboard. When `redirect_to` is missing or not allow-listed, GoTrue ignores
 * it and falls back to the project Site URL, which is why the links used to
 * land on localhost.
 */
export function emailRedirectUrl(): string {
  if (Platform.OS === 'web') {
    return Linking.createURL(EMAIL_LINK_PATH);
  }

  // Build the native URL explicitly so it always matches the custom scheme in
  // the Android manifest and the Supabase allow-list, independent of any
  // development host that `createURL()` may include.
  const scheme = Constants.expoConfig?.scheme;
  return `${typeof scheme === 'string' && scheme ? scheme : 'radius'}://auth/confirm`;
}

/** Reads auth parameters from both the query string and the URL fragment. */
function readAuthParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const hashIndex = url.indexOf('#');
  const queryIndex = url.indexOf('?');
  const sections: string[] = [];

  if (queryIndex !== -1) {
    sections.push(url.slice(queryIndex + 1, hashIndex === -1 ? undefined : hashIndex));
  }
  if (hashIndex !== -1) {
    sections.push(url.slice(hashIndex + 1));
  }

  for (const section of sections) {
    for (const pair of section.split('&')) {
      if (!pair) continue;
      const equalsIndex = pair.indexOf('=');
      const rawKey = equalsIndex === -1 ? pair : pair.slice(0, equalsIndex);
      const rawValue = equalsIndex === -1 ? '' : pair.slice(equalsIndex + 1);
      try {
        params[decodeURIComponent(rawKey)] = decodeURIComponent(rawValue.replace(/\+/g, ' '));
      } catch {
        params[rawKey] = rawValue;
      }
    }
  }

  return params;
}

/** Turns the `error` / `error_description` Supabase appends to a bad link into UI text. */
function emailLinkErrorMessage(description: string, code?: string): string {
  const text = `${code ?? ''} ${description}`.toLowerCase();

  if (text.includes('expired')) {
    return 'That email link has expired. Request a new one and try again.';
  }
  if (text.includes('access_denied') || text.includes('invalid')) {
    return 'That email link is invalid or has already been used. Request a new one and try again.';
  }
  return description.trim() || 'That email link could not be completed. Request a new one and try again.';
}

/** A friendly message for a failed token exchange, without leaking client internals. */
function emailLinkExchangeMessage(error: unknown): string {
  const candidate = (error ?? {}) as ErrorLike;
  const text = `${candidate.code ?? ''} ${candidate.message ?? ''}`.toLowerCase();

  if (text.includes('expired')) {
    return 'That email link has expired. Request a new one and try again.';
  }
  return 'That email link is invalid or has already been used. Request a new one and try again.';
}

export interface EmailLinkResult {
  ok: boolean;
  /** True when the link established a session, so the app is signed in. */
  signedIn: boolean;
  /** A message safe to show to the user. */
  message: string;
}

/**
 * Completes a Supabase email link opened through the app's deep link.
 *
 * GoTrue redirects native clients with the session in the URL fragment
 * (`#access_token=…&refresh_token=…`); projects configured for the PKCE flow
 * return `?code=…` instead. Both shapes are consumed here, and failures are
 * reported without leaking server details.
 */
export async function completeEmailLink(url: string): Promise<EmailLinkResult> {
  const params = readAuthParams(url);

  if (params.error_description || params.error) {
    return {
      ok: false,
      signedIn: false,
      message: emailLinkErrorMessage(params.error_description ?? params.error, params.error_code),
    };
  }

  try {
    const client = getSupabaseClient();

    if (params.code) {
      const { data, error } = await client.auth.exchangeCodeForSession(params.code);
      if (error) return { ok: false, signedIn: false, message: emailLinkExchangeMessage(error) };
      const signedIn = Boolean(data.session);
      return { ok: true, signedIn, message: signedIn ? EMAIL_LINK_VERIFIED : EMAIL_LINK_OPEN };
    }

    if (params.access_token && params.refresh_token) {
      const { data, error } = await client.auth.setSession({
        access_token: params.access_token,
        refresh_token: params.refresh_token,
      });
      if (error) return { ok: false, signedIn: false, message: emailLinkExchangeMessage(error) };
      const signedIn = Boolean(data.session);
      return { ok: true, signedIn, message: signedIn ? EMAIL_LINK_VERIFIED : EMAIL_LINK_OPEN };
    }

    // Secure email changes confirm the first address with a plain message and
    // only establish the session once the second link is opened.
    if (params.message) {
      return { ok: true, signedIn: false, message: params.message };
    }

    return { ok: false, signedIn: false, message: EMAIL_LINK_OPEN };
  } catch (error) {
    return { ok: false, signedIn: false, message: getAuthErrorMessage(error) };
  }
}

/** Validates an optional phone number against the `profiles` check constraint. */
export function isValidProfilePhone(phone: string): boolean {
  const trimmed = phone.trim();
  return trimmed.length >= 5 && trimmed.length <= 20 && /^[0-9+()\-\s]+$/.test(trimmed);
}

/** Narrows the jsonb `avatar_crop` column to the shape the UI understands. */
export function parseAvatarCrop(value: unknown): AvatarCrop | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;

  const crop = value as Record<string, unknown>;
  const scale = typeof crop.scale === 'number' ? crop.scale : 1;
  const translateX = typeof crop.translateX === 'number' ? crop.translateX : 0;
  const translateY = typeof crop.translateY === 'number' ? crop.translateY : 0;

  if (!Number.isFinite(scale) || !Number.isFinite(translateX) || !Number.isFinite(translateY)) {
    return undefined;
  }

  return { scale, translateX, translateY };
}
