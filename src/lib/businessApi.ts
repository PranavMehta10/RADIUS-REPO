import {
  guessImageExtension,
  toManagedBusiness,
  toPublicBusiness,
  type BusinessProfilePatch,
  type CategoryOption,
  type LocationOption,
  type MenuItemInput,
  type RawBusiness,
  type RegistrationInput,
  type ReelSummary,
} from './businessModel';
import { getSupabaseClient } from './supabase';
import type { Business, MenuSection } from '@/types';

export * from './businessModel';

/**
 * Restaurant onboarding and management data access.
 *
 * Every read and write goes through the publishable-key client, so RLS decides
 * what a caller may see or change: owners are identified by
 * `business_memberships`, and the public only ever sees `published` + `approved`
 * listings. Nothing here uses the service role.
 *
 * Platform review is intentionally absent: the customer app only submits a
 * listing. Administrators review it from the separate RADIUS Admin app, which
 * calls the same backend RPCs (`admin_review_listing`) with its own client.
 */

const BUSINESS_SELECT = `
  id, name, slug, tagline, description, cuisine, business_type, status,
  approval_status, review_note, approved_at, phone, instagram, website,
  address_line1, address_line2, city, sector, locality, location_id,
  avg_cost_for_two, price_level, cover_path, logo_path, hours,
  booking_available, rating_avg, review_count, created_at,
  location:locations ( id, name, kind, latitude, longitude ),
  business_categories ( is_primary, categories ( id, name, slug ) ),
  business_media ( media_type, storage_path, position )
`;

const PUBLIC_SELECT = `
  id, name, slug, tagline, description, cuisine, business_type, status,
  approval_status, phone, instagram, website, address_line1, address_line2,
  city, sector, locality, location_id, avg_cost_for_two, price_level,
  cover_path, logo_path, hours, booking_available, rating_avg, review_count,
  created_at,
  location:locations ( id, name, kind, latitude, longitude ),
  business_categories ( is_primary, categories ( id, name, slug ) ),
  business_media ( media_type, storage_path, position ),
  menu_sections ( id, title, description, position, is_active,
    menu_items ( id, section_id, name, description, price, currency, is_available,
      is_signature, dietary_tags, portion_quantity, portion_unit, portion_label,
      servings, image_path, position ) )
`;

const DISCOVERY_SELECT = `
  id, name, slug, tagline, description, cuisine, business_type, status,
  approval_status, phone, instagram, website, address_line1, address_line2,
  city, sector, locality, location_id, avg_cost_for_two, price_level,
  cover_path, logo_path, hours, booking_available, rating_avg, review_count,
  created_at,
  location:locations ( id, name, kind, latitude, longitude ),
  business_categories ( is_primary, categories ( id, name, slug ) ),
  business_media ( media_type, storage_path, position )
`;

interface RowRecord {
  [key: string]: unknown;
}

async function currentUserId(): Promise<string> {
  const { data, error } = await getSupabaseClient().auth.getUser();
  if (error || !data.user) throw new Error('Sign in to manage a business.');
  return data.user.id;
}

async function signPaths(paths: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  if (unique.length === 0) return {};
  const { data, error } = await getSupabaseClient()
    .storage.from('business-media')
    .createSignedUrls(unique, 60 * 60);
  if (error) return {};
  const map: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.signedUrl && item.path) map[item.path] = item.signedUrl;
  }
  return map;
}

export async function signBusinessPaths(paths: (string | null | undefined)[]) {
  return signPaths(paths);
}

export async function listMyBusinesses() {
  const userId = await currentUserId();
  const client = getSupabaseClient();
  const memberships = await client
    .from('business_memberships')
    .select('business_id, role')
    .eq('user_id', userId);
  if (memberships.error) throw new Error(memberships.error.message);
  const ids = (memberships.data ?? []).map((row) => row.business_id as string);
  if (ids.length === 0) return [];

  const { data, error } = await client
    .from('businesses')
    .select(BUSINESS_SELECT)
    .in('id', ids)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as RawBusiness[];
  const urls = await signPaths(rows.flatMap((row) => [row.cover_path, row.logo_path]));
  const roleById = new Map(
    (memberships.data ?? []).map((row) => [
      row.business_id as string,
      row.role as 'owner' | 'manager' | 'staff',
    ]),
  );
  return rows.map((row) => ({
    ...toManagedBusiness(row, urls),
    role: roleById.get(row.id) ?? ('owner' as const),
  }));
}

export async function createBusinessDraft(input: RegistrationInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_business_draft', {
    payload: {
      name: input.name.trim(),
      tagline: input.tagline?.trim() || null,
      description: input.description?.trim() || null,
      business_type: input.businessType,
      location_id: input.locationId,
      category_id: input.categoryId || null,
      cuisine: input.cuisine?.trim() || null,
      phone: input.phone?.trim() || null,
      address_line1: input.addressLine1?.trim() || null,
      address_line2: input.addressLine2?.trim() || null,
      avg_cost_for_two: input.avgCostForTwo ?? null,
      price_level: input.priceLevel ?? null,
      hours: input.hours ?? {},
    },
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function updateBusinessProfile(id: string, patch: BusinessProfilePatch): Promise<void> {
  const { data, error } = await getSupabaseClient()
    .from('businesses')
    .update(patch)
    .eq('id', id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('You do not have permission to edit this business.');
  }
}

export async function submitBusinessListing(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('submit_listing', {
    p_listing_type: 'business',
    p_listing_id: id,
  });
  if (error) throw new Error(error.message);
}

export async function loadLocationOptions(): Promise<LocationOption[]> {
  const { data, error } = await getSupabaseClient()
    .from('locations')
    .select('id, name, kind, parent_id')
    .eq('is_active', true)
    .in('kind', ['city', 'sector'])
    .order('kind', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as { id: string; name: string; kind: string; parent_id: string | null }[];
  const byId = new Map(rows.map((row) => [row.id, row]));

  return rows.map((row) => {
    const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      cityId: parent?.kind === 'city' ? parent.id : null,
      cityName: parent?.kind === 'city' ? parent.name : null,
    };
  });
}

export async function loadCategoryOptions(): Promise<CategoryOption[]> {
  const { data, error } = await getSupabaseClient()
    .from('categories')
    .select('id, name, slug')
    .eq('is_active', true)
    .order('position', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as CategoryOption[];
}

/**
 * Uploads one image into the venue's own folder. The storage policy allows this
 * only for active owners/managers of that business id, and the bucket is
 * private, so the returned path must be read through a signed URL.
 */
export async function uploadBusinessMedia(
  businessId: string,
  uri: string,
  slot: 'cover' | 'logo' | 'gallery' | 'menu',
): Promise<string> {
  const response = await fetch(uri);
  const mime = response.headers.get('content-type') ?? 'image/jpeg';
  const buffer = await response.arrayBuffer();
  const path = `${businessId}/${slot}-${Date.now()}.${guessImageExtension(mime)}`;
  const { error } = await getSupabaseClient()
    .storage.from('business-media')
    .upload(path, buffer, { contentType: mime, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Deletes a replaced object. Safe: only members of that business may delete. */
export async function deleteBusinessMedia(path: string | null | undefined): Promise<void> {
  if (!path) return;
  await getSupabaseClient().storage.from('business-media').remove([path]);
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

interface MenuItemRow {
  id: string;
  section_id: string;
  name: string;
  description: string | null;
  price: string | number;
  is_available: boolean;
  is_signature: boolean;
  portion_quantity: string | number | null;
  portion_unit: string | null;
  portion_label: string | null;
  servings: number | null;
  image_path: string | null;
  position: number;
}

interface MenuSectionRow {
  id: string;
  title: string;
  description: string | null;
  position: number;
  is_active: boolean;
  menu_items: MenuItemRow[];
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The database stores litres as "l"; the app's portion units use "L". */
function displayUnit(unit: string | null): MenuSection['items'][number]['unit'] {
  if (!unit) return undefined;
  return (unit === 'l' ? 'L' : unit) as MenuSection['items'][number]['unit'];
}

/** The app edits "L"; the menu_items check constraint accepts "l". */
function storedUnit(unit: string | null | undefined): string | null {
  if (!unit) return null;
  return unit === 'L' ? 'l' : unit;
}

function toMenuSection(row: MenuSectionRow, urls: Record<string, string>): MenuSection {
  return {
    id: row.id,
    name: row.title,
    items: [...(row.menu_items ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description ?? undefined,
        price: Number(item.price),
        signature: item.is_signature,
        image: item.image_path ? urls[item.image_path] : undefined,
        quantity: toNumberOrNull(item.portion_quantity) ?? undefined,
        unit: displayUnit(item.portion_unit),
        portion: item.portion_label ?? undefined,
        servings: item.servings ?? undefined,
      })),
  };
}

export type LoadedMenuSection = MenuSection & {
  itemFlags: Record<string, boolean>;
  itemImagePaths: Record<string, string | null>;
};

export async function loadMenu(businessId: string): Promise<LoadedMenuSection[]> {
  const { data, error } = await getSupabaseClient()
    .from('menu_sections')
    .select(
      'id, title, description, position, is_active, menu_items ( id, section_id, name, description, price, is_available, is_signature, portion_quantity, portion_unit, portion_label, servings, image_path, position )',
    )
    .eq('business_id', businessId)
    .order('position', { ascending: true });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as MenuSectionRow[];
  const urls = await signPaths(rows.flatMap((row) => row.menu_items.map((item) => item.image_path)));
  return rows.map((row) => {
    const section = toMenuSection(row, urls);
    const itemFlags: Record<string, boolean> = {};
    const itemImagePaths: Record<string, string | null> = {};
    for (const item of row.menu_items ?? []) {
      itemFlags[item.id] = item.is_available;
      itemImagePaths[item.id] = item.image_path;
    }
    return { ...section, itemFlags, itemImagePaths };
  });
}

export async function createMenuSection(
  businessId: string,
  title: string,
  position: number,
): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('menu_sections')
    .insert({ business_id: businessId, title: title.trim(), position })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function deleteMenuSection(sectionId: string): Promise<void> {
  const { error } = await getSupabaseClient().from('menu_sections').delete().eq('id', sectionId);
  if (error) throw new Error(error.message);
}

export async function createMenuItem(
  businessId: string,
  sectionId: string,
  input: MenuItemInput,
  position: number,
): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .from('menu_items')
    .insert({
      business_id: businessId,
      section_id: sectionId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      price: input.price,
      is_available: input.isAvailable,
      is_signature: input.isSignature ?? false,
      portion_quantity: input.portionQuantity ?? null,
      portion_unit: storedUnit(input.portionUnit),
      portion_label: input.portionLabel ?? null,
      servings: input.servings ?? null,
      image_path: input.imagePath ?? null,
      position,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function updateMenuItem(itemId: string, input: MenuItemInput): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('menu_items')
    .update({
      name: input.name.trim(),
      description: input.description?.trim() || null,
      price: input.price,
      is_available: input.isAvailable,
      is_signature: input.isSignature ?? false,
      portion_quantity: input.portionQuantity ?? null,
      portion_unit: storedUnit(input.portionUnit),
      portion_label: input.portionLabel ?? null,
      servings: input.servings ?? null,
      image_path: input.imagePath ?? null,
    })
    .eq('id', itemId);
  if (error) throw new Error(error.message);
}

export async function deleteMenuItem(itemId: string): Promise<void> {
  const { error } = await getSupabaseClient().from('menu_items').delete().eq('id', itemId);
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Public business detail
// ---------------------------------------------------------------------------

export interface PublicBusinessResult {
  business: Business | null;
  reels: ReelSummary[];
}

/**
 * Every venue the public may discover: `status = 'published'` and, through RLS,
 * only approved listings. Covers and signed gallery URLs are resolved here so
 * the list can reuse the same `Business` view model as the detail screen.
 */
export async function listPublishedBusinesses(): Promise<Business[]> {
  const { data, error } = await getSupabaseClient()
    .from('businesses')
    .select(DISCOVERY_SELECT)
    .eq('status', 'published')
    .order('rating_avg', { ascending: false })
    .limit(60);
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as RawBusiness[];
  const urls = await signPaths(
    rows.flatMap((row) => [
      row.cover_path,
      row.logo_path,
      ...(row.business_media ?? []).map((media) => media.storage_path),
    ]),
  );
  return rows.map((row) => toPublicBusiness(row, urls));
}

export async function fetchPublicBusiness(id: string): Promise<PublicBusinessResult> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('businesses')
    .select(PUBLIC_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return { business: null, reels: [] };

  const row = data as unknown as RawBusiness & { menu_sections?: MenuSectionRow[] };
  const sections = (row.menu_sections ?? []).filter((section) => section.is_active);
  const menuPaths = sections.flatMap((section) => (section.menu_items ?? []).map((item) => item.image_path));
  const urls = await signPaths([
    row.cover_path,
    row.logo_path,
    ...(row.business_media ?? []).map((media) => media.storage_path),
    ...menuPaths,
  ]);

  // The public menu only contains dishes the venue has marked available.
  const menu = sections
    .sort((a, b) => a.position - b.position)
    .map((section) =>
      toMenuSection(
        { ...section, menu_items: (section.menu_items ?? []).filter((item) => item.is_available) },
        urls,
      ),
    )
    .filter((section) => section.items.length > 0);

  const reels = await fetchBusinessReels(id);
  return { business: toPublicBusiness(row, urls, menu), reels };
}

export async function fetchBusinessReels(businessId: string): Promise<ReelSummary[]> {
  const { data, error } = await getSupabaseClient()
    .from('posts')
    .select('id, caption, like_count, published_at, created_at')
    .eq('business_id', businessId)
    .eq('status', 'approved')
    .eq('kind', 'video')
    .order('published_at', { ascending: false })
    .limit(8);
  if (error) return [];
  return (data ?? []).map((row: RowRecord) => ({
    id: String(row.id),
    caption: String(row.caption ?? ''),
    likes: Number(row.like_count ?? 0),
    createdAt: String(row.published_at ?? row.created_at ?? ''),
  }));
}

