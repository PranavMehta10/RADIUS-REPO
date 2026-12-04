import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import * as Haptics from 'expo-haptics';
import {
  createContext,
  PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';

import { BUSINESS_ACCOUNT, USER_PROFILE } from '@/data/account';
import { CURRENT_LOCATION, PLACES } from '@/data/places';
import { REVIEWS } from '@/data/reviews';
import type {
  AppPreferences,
  Booking,
  BusinessAccount,
  Place,
  Review,
  UserProfile,
} from '@/types';

import {
  displayNameFor,
  emailRedirectUrl,
  getAuthErrorMessage,
  isValidProfilePhone,
  loadProfileRow,
  metadataPhoneFor,
  parseAvatarCrop,
  requestEmailChange,
  updateProfileRow,
  type AuthResult,
  type SignInInput,
  type SignUpInput,
} from './auth';
import {
  SHARED_STORAGE_KEY,
  privateStorageKey,
  readPrivateState,
  readSharedState,
  serializePrivateState,
  serializeSharedState,
  type PrivateState,
} from './appState';
import { loadPicture } from './profileImage';
import {
  addPostLike,
  addPostSave,
  fetchMyInteractions,
  removePostLike,
  removePostSave,
} from './reelsApi';
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigError } from './supabase';

interface PersistedState {
  locationId: string;
  savedBusinessIds: string[];
  recentlyViewedIds: string[];
  likedPostIds: string[];
  savedPostIds: string[];
  likedReviewIds: string[];
  commentedPostIds: string[];
  reviews: Review[];
  bookings: Booking[];
  profile: UserProfile;
  preferences: AppPreferences;
  businessAccount: BusinessAccount;
}

interface AppContextValue extends PersistedState {
  location: Place;
  hydrated: boolean;
  /** True once the stored session has been checked. */
  authReady: boolean;
  /** Derived from the live Supabase session, never from AsyncStorage. */
  isAuthenticated: boolean;
  /** True once the signed-in user's private profile row has been loaded. */
  profileReady: boolean;
  authUserId: string | null;
  setLocation: (place: Place) => void;
  toggleSavedBusiness: (businessId: string) => void;
  isBusinessSaved: (businessId: string) => boolean;
  trackBusinessView: (businessId: string) => void;
  togglePostLike: (postId: string) => void;
  togglePostSave: (postId: string) => void;
  togglePostComment: (postId: string) => void;
  isPostLiked: (postId: string) => boolean;
  isPostSaved: (postId: string) => boolean;
  isPostCommented: (postId: string) => boolean;
  toggleReviewLike: (reviewId: string) => void;
  isReviewLiked: (reviewId: string) => boolean;
  addReview: (review: Review) => void;
  addBooking: (booking: Booking) => void;
  updateBooking: (bookingId: string, patch: Partial<Booking>) => void;
  cancelBooking: (bookingId: string) => void;
  updateProfile: (profile: Partial<UserProfile>) => Promise<AuthResult>;
  signIn: (input: SignInInput) => Promise<AuthResult>;
  signUp: (input: SignUpInput) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
  updatePreference: <K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) => void;
  updateBusinessAccount: (account: Partial<BusinessAccount>) => void;
  haptic: (style?: 'light' | 'medium' | 'success') => void;
}

const defaultPreferences: AppPreferences = {
  notifications: true,
  bookingReminders: true,
  haptics: true,
  nearbySuggestions: true,
};

/**
 * Signed-out demo state. The real per-account copy of these rows lives in the
 * private cache; `resetProfile` restores exactly this baseline so switching
 * accounts never leaves one account's rows on screen.
 */
const DEFAULT_PRIVATE_STATE: PrivateState = {
  bookings: [],
  savedBusinessIds: [],
  recentlyViewedIds: [],
  likedPostIds: [],
  savedPostIds: [],
  likedReviewIds: [],
  commentedPostIds: [],
  reviews: REVIEWS,
  businessAccount: BUSINESS_ACCOUNT,
  loyalty: {
    tier: USER_PROFILE.tier,
    points: USER_PROFILE.points,
    nextTierPoints: USER_PROFILE.nextTierPoints,
  },
};

const { loyalty: DEFAULT_LOYALTY, ...DEFAULT_PRIVATE_ROWS } = DEFAULT_PRIVATE_STATE;

/**
 * The local demo profile used while signed out. Points and tier are part of the
 * per-account private cache because they are not device settings.
 */
const GUEST_PROFILE: UserProfile = {
  name: 'Guest',
  email: '',
  phone: '',
  memberSince: USER_PROFILE.memberSince,
  tier: DEFAULT_LOYALTY.tier,
  points: DEFAULT_LOYALTY.points,
  nextTierPoints: DEFAULT_LOYALTY.nextTierPoints,
  city: USER_PROFILE.city,
};

const defaultState: PersistedState = {
  locationId: CURRENT_LOCATION.id,
  ...DEFAULT_PRIVATE_ROWS,
  profile: GUEST_PROFILE,
  preferences: defaultPreferences,
};

const AppContext = createContext<AppContextValue | null>(null);

function configResult(): AuthResult {
  return {
    ok: false,
    message: supabaseConfigError ?? 'Supabase is not configured for this build.',
  };
}

export function AppProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<PersistedState>(defaultState);
  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(() => !isSupabaseConfigured);
  const [profileForUserId, setProfileForUserId] = useState<string | null>(null);
  const loadedUserIdRef = useRef<string | null>(null);
  const sessionUserIdRef = useRef<string | null>(null);
  const privateOwnerRef = useRef<string | null>(null);

  const resetProfile = useCallback(() => {
    loadedUserIdRef.current = null;
    privateOwnerRef.current = null;
    setProfileForUserId(null);
    setState((current) => ({
      ...current,
      // The previous account's private rows are dropped in the same update as
      // its identity, so they can never be rendered for the next account.
      ...DEFAULT_PRIVATE_ROWS,
      profile: {
        ...current.profile,
        ...DEFAULT_LOYALTY,
        name: GUEST_PROFILE.name,
        email: '',
        phone: '',
        memberSince: GUEST_PROFILE.memberSince,
        city: GUEST_PROFILE.city,
        avatar: undefined,
        avatarCrop: undefined,
      },
    }));
  }, []);

  /**
   * The single entry point for session updates. The ref is updated before the
   * state so a repeated event for the same user never resets a profile that is
   * already loading, while a genuine account change clears the old rows first.
   */
  const applySession = useCallback(
    (next: Session | null) => {
      const nextUserId = next?.user.id ?? null;
      if (sessionUserIdRef.current !== nextUserId) {
        sessionUserIdRef.current = nextUserId;
        resetProfile();
      }
      setSession(next);
    },
    [resetProfile],
  );

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(SHARED_STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        // Only the browsing location and UI preferences are device-level.
        // Anything account-specific in an older blob is ignored on purpose.
        const shared = readSharedState(raw, {
          locationId: CURRENT_LOCATION.id,
          preferences: defaultPreferences,
        });

        setState((current) => ({
          ...current,
          locationId: shared.locationId,
          preferences: shared.preferences,
        }));
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    // The shared blob holds device-level state only. Account identity and every
    // private row are excluded so nothing personal survives a sign-out here.
    const shared = {
      locationId: state.locationId,
      preferences: state.preferences,
    };
    AsyncStorage.setItem(SHARED_STORAGE_KEY, serializeSharedState(shared)).catch(() => undefined);
  }, [hydrated, state.locationId, state.preferences]);

  // Restore the persisted Supabase session once, then follow auth changes.
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    let client: ReturnType<typeof getSupabaseClient>;

    try {
      client = getSupabaseClient();
    } catch {
      // A missing or invalid .env should not crash the app; every auth action
      // returns the configuration hint instead. `authReady` already starts
      // true when the configuration is absent, but a client can still fail to
      // construct for another reason, so release the gate here too.
      Promise.resolve().then(() => {
        if (active) setAuthReady(true);
      });
      return;
    }

    client.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        applySession(data.session ?? null);
        setAuthReady(true);
      })
      .catch(() => {
        if (active) setAuthReady(true);
      });

    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      // Covers sign-out, a revoked refresh token and an account switch: the
      // previous account's identity and private rows are dropped in the same
      // update that installs the new session.
      applySession(nextSession);
      setAuthReady(true);
    });

    unsubscribe = () => data.subscription.unsubscribe();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [applySession]);

  const authUser = session?.user ?? null;
  const authUserId = authUser?.id ?? null;
  const authEmail = authUser?.email ?? null;
  const authDisplayName = authUser ? displayNameFor(authUser) : null;
  const authPhone = authUser ? metadataPhoneFor(authUser) : null;
  const sessionExpiresAt = session?.expires_at ? session.expires_at * 1000 : null;

  // A session whose access token has expired without a successful refresh no
  // longer unlocks private screens, even while the cached token is present.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!sessionExpiresAt) return;
    const remaining = sessionExpiresAt - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), remaining + 1000);
    return () => clearTimeout(timer);
  }, [sessionExpiresAt]);
  const sessionExpired = sessionExpiresAt !== null && sessionExpiresAt <= now;

  // Load the account's private rows whenever the session's user changes.
  // `resetProfile` has already emptied them for a sign-out or account switch,
  // so this only ever fills the cache of the account that is now signed in.
  useEffect(() => {
    if (!hydrated) return;

    privateOwnerRef.current = null;

    if (!authUserId) return;

    let active = true;
    AsyncStorage.getItem(privateStorageKey(authUserId))
      .then((raw) => {
        if (!active) return;
        const privateState = readPrivateState(raw, DEFAULT_PRIVATE_STATE);
        const { loyalty, ...rows } = privateState;
        setState((current) => ({
          ...current,
          ...rows,
          // Loyalty is private to the account, so it is restored with the rest
          // of that account's cache rather than from the shared device blob.
          profile: { ...current.profile, ...loyalty },
        }));
        privateOwnerRef.current = authUserId;
      })
      .catch(() => {
        if (!active) return;
        privateOwnerRef.current = authUserId;
      });

    return () => {
      active = false;
    };
  }, [authUserId, hydrated]);

  // Likes and saves are owned by the database. Merge the server's rows over
  // the local cache so they survive a relaunch or a different device, and a
  // reel already liked elsewhere never shows as unliked here.
  useEffect(() => {
    if (!isSupabaseConfigured || !authUserId) return;

    let active = true;
    fetchMyInteractions()
      .then(({ likedPostIds, savedPostIds }) => {
        if (!active) return;
        setState((current) => ({
          ...current,
          likedPostIds: [...new Set([...current.likedPostIds, ...likedPostIds])],
          savedPostIds: [...new Set([...current.savedPostIds, ...savedPostIds])],
        }));
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [authUserId]);

  // Persist the private rows under the account that owns them. Writes are
  // skipped until the current user's cache has actually been loaded, so one
  // account can never overwrite another's storage.
  useEffect(() => {
    if (!hydrated || !authUserId || privateOwnerRef.current !== authUserId) return;
    const privateState: PrivateState = {
      bookings: state.bookings,
      savedBusinessIds: state.savedBusinessIds,
      recentlyViewedIds: state.recentlyViewedIds,
      likedPostIds: state.likedPostIds,
      savedPostIds: state.savedPostIds,
      likedReviewIds: state.likedReviewIds,
      commentedPostIds: state.commentedPostIds,
      reviews: state.reviews,
      businessAccount: state.businessAccount,
      loyalty: {
        tier: state.profile.tier,
        points: state.profile.points,
        nextTierPoints: state.profile.nextTierPoints,
      },
    };
    AsyncStorage.setItem(
      privateStorageKey(authUserId),
      serializePrivateState(privateState),
    ).catch(() => undefined);
  }, [
    hydrated,
    authUserId,
    state.bookings,
    state.savedBusinessIds,
    state.recentlyViewedIds,
    state.likedPostIds,
    state.savedPostIds,
    state.likedReviewIds,
    state.commentedPostIds,
    state.reviews,
    state.businessAccount,
    state.profile.tier,
    state.profile.points,
    state.profile.nextTierPoints,
  ]);

  // Load the private profile row for the signed-in user. Each query is scoped
  // to that user's id, and profiles RLS enforces the same rule server-side.
  useEffect(() => {
    if (!authUserId) return;

    const isNewUser = loadedUserIdRef.current !== authUserId;
    loadedUserIdRef.current = authUserId;
    let active = true;

    loadProfileRow({
      id: authUserId,
      email: authEmail,
      displayName: authDisplayName ?? 'RADIUS member',
      phone: authPhone,
    })
      .then(async (row) => {
        // Pictures are keyed by the stable auth user id, not the email.
        const picture = await loadPicture(authUserId);
        if (!active) return;

        setState((current) => ({
          ...current,
          profile: {
            ...current.profile,
            name: row.display_name,
            email: authEmail ?? current.profile.email,
            phone: row.phone ?? '',
            city: row.city ?? current.profile.city,
            memberSince: row.created_at
              ? String(new Date(row.created_at).getFullYear())
              : current.profile.memberSince,
            avatar: picture?.uri ?? (isNewUser ? undefined : current.profile.avatar),
            avatarCrop:
              picture?.crop ??
              parseAvatarCrop(row.avatar_crop) ??
              (isNewUser ? undefined : current.profile.avatarCrop),
          },
        }));
        setProfileForUserId(authUserId);
      })
      .catch(() => {
        // Fall back to the metadata-based identity already shown by
        // `effectiveProfile`, and retry on the next auth event or launch.
        if (active) setProfileForUserId(authUserId);
      });

    return () => {
      active = false;
    };
  }, [authUserId, authEmail, authDisplayName, authPhone]);

  // While the profile row is loading (or when signed out) the session and its
  // metadata are the source of truth. This avoids a synchronous setState in
  // an effect and avoids flashing the previous account's picture.
  const effectiveProfile = useMemo<UserProfile>(() => {
    if (!authUserId) {
      return {
        ...state.profile,
        name: GUEST_PROFILE.name,
        email: '',
        phone: '',
        avatar: undefined,
        avatarCrop: undefined,
      };
    }

    if (profileForUserId !== authUserId) {
      return {
        ...state.profile,
        name: authDisplayName ?? state.profile.name,
        email: authEmail ?? state.profile.email,
        phone: '',
        city: GUEST_PROFILE.city,
        avatar: undefined,
        avatarCrop: undefined,
      };
    }

    return state.profile;
  }, [
    authDisplayName,
    authEmail,
    authUserId,
    profileForUserId,
    state.profile,
  ]);

  const profileReady = authUserId === null || profileForUserId === authUserId;

  const location = useMemo(
    () => PLACES.find((place) => place.id === state.locationId) ?? CURRENT_LOCATION,
    [state.locationId],
  );

  const setLocation = useCallback((place: Place) => {
    setState((current) => ({ ...current, locationId: place.id }));
  }, []);

  const toggleSavedBusiness = useCallback((businessId: string) => {
    setState((current) => ({
      ...current,
      savedBusinessIds: current.savedBusinessIds.includes(businessId)
        ? current.savedBusinessIds.filter((id) => id !== businessId)
        : [...current.savedBusinessIds, businessId],
    }));
  }, []);

  const trackBusinessView = useCallback((businessId: string) => {
    setState((current) => ({
      ...current,
      recentlyViewedIds: [
        businessId,
        ...current.recentlyViewedIds.filter((id) => id !== businessId),
      ].slice(0, 10),
    }));
  }, []);

  const togglePostLike = useCallback(async (postId: string) => {
    // The row is the source of truth: decide from what the server says we had.
    let willLike = true;
    setState((current) => {
      willLike = !current.likedPostIds.includes(postId);
      return {
        ...current,
        likedPostIds: willLike
          ? [...current.likedPostIds, postId]
          : current.likedPostIds.filter((id) => id !== postId),
      };
    });

    if (!isSupabaseConfigured || !authUserId) return;

    try {
      if (willLike) await addPostLike(postId);
      else await removePostLike(postId);
    } catch (error) {
      // Roll the optimistic update back so the count never drifts from the DB.
      setState((current) => ({
        ...current,
        likedPostIds: willLike
          ? current.likedPostIds.filter((id) => id !== postId)
          : [...current.likedPostIds, postId],
      }));
      throw error;
    }
  }, [authUserId, isSupabaseConfigured]);

  const togglePostSave = useCallback(async (postId: string) => {
    let willSave = true;
    setState((current) => {
      willSave = !current.savedPostIds.includes(postId);
      return {
        ...current,
        savedPostIds: willSave
          ? [...current.savedPostIds, postId]
          : current.savedPostIds.filter((id) => id !== postId),
      };
    });

    if (!isSupabaseConfigured || !authUserId) return;

    try {
      if (willSave) await addPostSave(postId);
      else await removePostSave(postId);
    } catch (error) {
      setState((current) => ({
        ...current,
        savedPostIds: willSave
          ? current.savedPostIds.filter((id) => id !== postId)
          : [...current.savedPostIds, postId],
      }));
      throw error;
    }
  }, [authUserId, isSupabaseConfigured]);

  const togglePostComment = useCallback((postId: string) => {
    setState((current) => ({
      ...current,
      commentedPostIds: current.commentedPostIds.includes(postId)
        ? current.commentedPostIds.filter((id) => id !== postId)
        : [...current.commentedPostIds, postId],
    }));
  }, []);

  const toggleReviewLike = useCallback((reviewId: string) => {
    setState((current) => ({
      ...current,
      likedReviewIds: current.likedReviewIds.includes(reviewId)
        ? current.likedReviewIds.filter((id) => id !== reviewId)
        : [...current.likedReviewIds, reviewId],
    }));
  }, []);

  const addReview = useCallback((review: Review) => {
    setState((current) => ({
      ...current,
      reviews: [review, ...current.reviews],
    }));
  }, []);

  const addBooking = useCallback((booking: Booking) => {
    setState((current) => ({
      ...current,
      bookings: [booking, ...current.bookings],
    }));
  }, []);

  const updateBooking = useCallback((bookingId: string, patch: Partial<Booking>) => {
    setState((current) => ({
      ...current,
      bookings: current.bookings.map((booking) =>
        booking.id === bookingId ? { ...booking, ...patch } : booking,
      ),
    }));
  }, []);

  const cancelBooking = useCallback((bookingId: string) => {
    setState((current) => ({
      ...current,
      bookings: current.bookings.map((booking) =>
        booking.id === bookingId
          ? {
              ...booking,
              status: 'cancelled',
              // A cancelled table releases the demonstration deposit.
              payment: booking.payment
                ? { ...booking.payment, status: 'refunded' }
                : undefined,
            }
          : booking,
      ),
    }));
  }, []);

  const signIn = useCallback(async (input: SignInInput): Promise<AuthResult> => {
    if (!isSupabaseConfigured) return configResult();

    try {
      const client = getSupabaseClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: input.email.trim(),
        password: input.password,
      });
      if (error) return { ok: false, message: getAuthErrorMessage(error) };
      if (data.session) applySession(data.session);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: getAuthErrorMessage(error) };
    }
  }, [applySession]);

  const signUp = useCallback(async (input: SignUpInput): Promise<AuthResult> => {
    if (!isSupabaseConfigured) return configResult();

    try {
      const client = getSupabaseClient();
      const { data, error } = await client.auth.signUp({
        email: input.email.trim(),
        password: input.password,
        options: {
          // Send the confirmation link back into the app instead of the
          // project Site URL (which used to be a localhost address).
          emailRedirectTo: emailRedirectUrl(),
          data: {
            display_name: input.name.trim().slice(0, 80),
            ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
          },
        },
      });

      if (error) return { ok: false, message: getAuthErrorMessage(error) };

      if (!data.session) {
        // The project requires email confirmation. The private profile row is
        // created on the first successful sign-in, because profiles RLS only
        // allows an authenticated user to insert their own row.
        return {
          ok: true,
          requiresEmailConfirmation: true,
          message: 'Account created. Check your email to confirm it, then sign in.',
        };
      }

      applySession(data.session);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: getAuthErrorMessage(error) };
    }
  }, [applySession]);

  const signOut = useCallback(async (): Promise<AuthResult> => {
    if (!isSupabaseConfigured) {
      applySession(null);
      return { ok: true };
    }

    try {
      const client = getSupabaseClient();
      const { error } = await client.auth.signOut();
      // supabase-js clears the local session even when the revoke request
      // fails, so reflect the signed-out state either way. `applySession(null)`
      // also drops the account's private rows in the same update.
      applySession(null);
      if (error) return { ok: false, message: getAuthErrorMessage(error) };
      return { ok: true };
    } catch (error) {
      applySession(null);
      return { ok: false, message: getAuthErrorMessage(error) };
    }
  }, [applySession]);

  const updateProfile = useCallback(
    async (patch: Partial<UserProfile>): Promise<AuthResult> => {
      const nextName = patch.name?.trim();
      const nextPhone = patch.phone?.trim();

      if (patch.name !== undefined && (!nextName || nextName.length > 80)) {
        return { ok: false, message: 'Your name must be between 1 and 80 characters.' };
      }
      if (patch.phone !== undefined && nextPhone && !isValidProfilePhone(nextPhone)) {
        return {
          ok: false,
          message: 'Enter a valid phone number (5–20 characters, digits and + ( ) - only).',
        };
      }

      const { email: nextEmail, ...localPatch } = patch;
      const localUpdate: Partial<UserProfile> = { ...localPatch };
      if (patch.name !== undefined) localUpdate.name = nextName;
      if (patch.phone !== undefined) localUpdate.phone = nextPhone ?? '';
      const previousProfile = state.profile;

      setState((current) => ({
        ...current,
        profile: { ...current.profile, ...localUpdate },
      }));

      if (!authUserId) return { ok: true };

      try {
        const row = await updateProfileRow(authUserId, {
          ...(patch.name !== undefined ? { name: nextName! } : {}),
          ...(patch.phone !== undefined ? { phone: nextPhone ?? '' } : {}),
          ...(patch.city !== undefined ? { city: patch.city } : {}),
        });

        if (row) {
          setState((current) => ({
            ...current,
            profile: {
              ...current.profile,
              name: row.display_name,
              phone: row.phone ?? '',
            },
          }));
        }

        if (nextEmail !== undefined && nextEmail && nextEmail !== authEmail) {
          const result = await requestEmailChange(nextEmail);
          if (!result.ok) return result;
          if (result.requiresEmailConfirmation) return result;

          setState((current) => ({
            ...current,
            profile: { ...current.profile, email: nextEmail },
          }));
        }

        return { ok: true };
      } catch (error) {
        // The optimistic update must not survive a failed database write.
        setState((current) => ({
          ...current,
          profile: {
            ...current.profile,
            ...(patch.name !== undefined ? { name: previousProfile.name } : {}),
            ...(patch.phone !== undefined ? { phone: previousProfile.phone } : {}),
            ...(patch.city !== undefined ? { city: previousProfile.city } : {}),
            ...(patch.avatar !== undefined || 'avatar' in patch
              ? { avatar: previousProfile.avatar }
              : {}),
            ...(patch.avatarCrop !== undefined || 'avatarCrop' in patch
              ? { avatarCrop: previousProfile.avatarCrop }
              : {}),
          },
        }));
        return { ok: false, message: getAuthErrorMessage(error) };
      }
    },
    [authEmail, authUserId, state.profile],
  );

  const updatePreference = useCallback(
    <K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) => {
      setState((current) => ({
        ...current,
        preferences: { ...current.preferences, [key]: value },
      }));
    },
    [],
  );

  const updateBusinessAccount = useCallback((account: Partial<BusinessAccount>) => {
    setState((current) => ({
      ...current,
      businessAccount: { ...current.businessAccount, ...account },
    }));
  }, []);

  const haptic = useCallback(
    (style: 'light' | 'medium' | 'success' = 'light') => {
      if (Platform.OS === 'web' || !state.preferences.haptics) return;
      const promise =
        style === 'success'
          ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
          : Haptics.impactAsync(
              style === 'medium'
                ? Haptics.ImpactFeedbackStyle.Medium
                : Haptics.ImpactFeedbackStyle.Light,
            );
      promise.catch(() => undefined);
    },
    [state.preferences.haptics],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ...state,
      profile: effectiveProfile,
      location,
      hydrated,
      authReady,
      isAuthenticated: authUserId !== null && !sessionExpired,
      profileReady,
      authUserId,
      setLocation,
      toggleSavedBusiness,
      isBusinessSaved: (businessId: string) => state.savedBusinessIds.includes(businessId),
      trackBusinessView,
      togglePostLike,
      togglePostSave,
      togglePostComment,
      isPostLiked: (postId: string) => state.likedPostIds.includes(postId),
      isPostSaved: (postId: string) => state.savedPostIds.includes(postId),
      isPostCommented: (postId: string) => state.commentedPostIds?.includes(postId),
      toggleReviewLike,
      isReviewLiked: (reviewId: string) => state.likedReviewIds.includes(reviewId),
      addReview,
      addBooking,
      updateBooking,
      cancelBooking,
      updateProfile,
      signIn,
      signUp,
      signOut,
      updatePreference,
      updateBusinessAccount,
      haptic,
    }),
    [
      state,
      effectiveProfile,
      location,
      hydrated,
      authReady,
      authUserId,
      sessionExpired,
      profileReady,
      setLocation,
      toggleSavedBusiness,
      trackBusinessView,
      togglePostLike,
      togglePostSave,
      togglePostComment,
      toggleReviewLike,
      addReview,
      addBooking,
      updateBooking,
      cancelBooking,
      updateProfile,
      signIn,
      signUp,
      signOut,
      updatePreference,
      updateBusinessAccount,
      haptic,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within AppProvider');
  }
  return context;
}
