import { getSupabaseClient } from '@/lib/supabase';
import type { Business, Facility, VibeTag, Place, SearchFilters } from '@/types';
import { defaultFilters, filterBusinesses, sameCity } from '@/lib/utils';

/** Fetches businesses from Supabase, returning only published ones. */
export async function fetchPublishedBusinesses(
  filters?: SearchFilters,
  location?: Place
): Promise<Business[]> {
  const supabase = getSupabaseClient();

  // Query businesses that are published and have a positive booking_available default
  let query = supabase
    .from('businesses')
    .select(`
      *,
      profiles (
        avatar_path
      )
    `)
    .eq('status', 'published');

  // Apply user-provided filters if any
  if (filters) {
    // Category filter
    if (filters.category && filters.category !== 'all') {
      query = query.eq('business_type', filters.category);
    }

    // Open now filter - handled post-fetch by checking openNow field

    // Reservations filter - handled post-fetch

    // Budget filter - applied post-fetch

    // Cuisines filter - applied post-fetch

    // Facilities filters - applied post-fetch

    // Vibes filters - applied post-fetch
    if (filters.vegetarian) {
      // Applied post-fetch
    }
    if (filters.petFriendly) {
      // Applied post-fetch
    }
    if (filters.dateNight) {
      // Applied post-fetch
    }
    if (filters.familyFriendly) {
      // Applied post-fetch
    }
    if (filters.workFriendly) {
      // Applied post-fetch
    }
  }

  const { data, error } = await query;

  if (error) {
    console.error('Error fetching businesses from Supabase:', error);
    return [];
  }

  // Transform Supabase rows to our Business type
  const businesses: Business[] = (data || []).map((row: any) => {
    // Map the cover/image from avatar_path or a default
    const cover = row.avatar_path || '/assets/placeholder.jpg';

    // Build facilities array from known facilities
    const facilities: Facility[] = [];
    if (row.facilities) {
      // Supabase stores facilities as a JSONB array
      if (Array.isArray(row.facilities)) {
        facilities.push(...row.facilities as Facility[]);
      }
    }

    // Build vibes array from known vibes
    const vibes: VibeTag[] = [];
    if (row.vibes) {
      if (Array.isArray(row.vibes)) {
        vibes.push(...row.vibes as VibeTag[]);
      }
    }

    // Map menu from Supabase - we'll use a basic structure
    // In a full implementation, there would be a separate menus table
    const menu: any[] = row.menu_items || [];

    // Build the business object
    const business: Business = {
      id: row.id,
      name: row.name,
      categoryId: row.business_type || 'restaurants',
      categoryLabel: row.business_type ? row.business_type.replace(/_/g, ' ') : 'Restaurant',
      cuisine: row.cuisine || '',
      tagline: row.tagline || '',
      description: row.description || '',
      neighborhood: row.locality || '',
      city: row.city || '',
      address: row.address || `${row.neighborhood || ''} ${row.city || ''}`.trim() || 'Panchkula',
      lat: row.latitude || 0,
      lng: row.longitude || 0,
      rating: row.rating_avg || 0,
      reviewCount: row.review_count || 0,
      costForTwo: row.avg_cost_for_two || 0,
      priceLevel: row.price_level || 1,
      cover: cover,
      gallery: row.gallery_images ? JSON.parse(row.gallery_images) : [],
      offers: row.offers ? JSON.parse(row.offers) : [],
      facilities,
      vibes,
      openNow: row.status === 'published', // Published = open for now
      hours: {
        label: 'Today',
        open: '12:00 PM',
        close: '11:00 PM',
      },
      bookingAvailable: row.booking_available !== false, // default true per migration
      bookingLabel: row.booking_available === true ? 'Book a table' : undefined,
      featured: row.featured || false,
      trending: row.trending || false,
      hiddenGem: false,
      newcomer: false,
      menu,
      phone: row.phone || '',
      instagram: row.instagram || '',
      eventLabel: row.event_label || undefined,
    };

    return business;
  });

  // Apply client-side filtering (same logic as the demo filterBusinesses)
  const effectiveLocation: Place = location || { kind: 'all', city: 'All areas', id: '', label: '', area: '', lat: 0, lng: 0 };
  const filtered = filterBusinesses(businesses, effectiveLocation, filters || defaultFilters(), '');

  return filtered;
}

/** Fetches a single business by ID from Supabase. */
export async function fetchBusinessById(businessId: string): Promise<Business | null> {
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from('businesses')
    .select(`
      *,
      profiles (
        avatar_path
      )
    `)
    .eq('id', businessId)
    .single();

  if (error) {
    console.error('Error fetching business by ID:', error);
    return null;
  }

  if (!data) return null;

  // Same transformation as above
  const cover = data.avatar_path || '/assets/placeholder.jpg';

  const facilities: Facility[] = [];
  if (data.facilities && Array.isArray(data.facilities)) {
    facilities.push(...data.facilities as Facility[]);
  }

  const vibes: VibeTag[] = [];
  if (data.vibes && Array.isArray(data.vibes)) {
    vibes.push(...data.vibes as VibeTag[]);
  }

  // Build the business object
  const business: Business = {
    id: data.id,
    name: data.name,
    categoryId: data.business_type || 'restaurants',
    categoryLabel: data.business_type ? data.business_type.replace(/_/g, ' ') : 'Restaurant',
    cuisine: data.cuisine || '',
    tagline: data.tagline || '',
    description: data.description || '',
    neighborhood: data.locality || '',
    city: data.city || '',
    address: data.address || `${data.neighborhood || ''} ${data.city || ''}`.trim() || 'Panchkula',
    lat: data.latitude || 0,
    lng: data.longitude || 0,
    rating: data.rating_avg || 0,
    reviewCount: data.review_count || 0,
    costForTwo: data.avg_cost_for_two || 0,
    priceLevel: data.price_level || 1,
    cover: cover,
    gallery: data.gallery_images ? JSON.parse(data.gallery_images) : [],
    offers: data.offers ? JSON.parse(data.offers) : [],
    facilities,
    vibes,
    openNow: data.status === 'published',
    hours: {
      label: 'Today',
      open: '12:00 PM',
      close: '11:00 PM',
    },
    bookingAvailable: data.booking_available !== false,
    bookingLabel: data.booking_available === true ? 'Book a table' : undefined,
    featured: data.featured || false,
    trending: data.trending || false,
    hiddenGem: false,
    newcomer: false,
    menu: data.menu_items || [],
    phone: data.phone || '',
    instagram: data.instagram || '',
    eventLabel: data.event_label || undefined,
  };

  return business;
}

/** Fetches businesses for a specific category from Supabase. */
export async function fetchBusinessesByCategory(
  categoryId: string,
  location: Place,
  filters: SearchFilters = defaultFilters()
): Promise<Business[]> {
  const supabase = getSupabaseClient();

  let query = supabase
    .from('businesses')
    .select(`
      *,
      profiles (
        avatar_path
      )
    `)
    .eq('status', 'published')
    .eq('business_type', categoryId);

  const { data, error } = await query;

  if (error) {
    console.error('Error fetching businesses by category:', error);
    return [];
  }

  const businesses: Business[] = (data || []).map((row: any) => {
    const cover = row.avatar_path || '/assets/placeholder.jpg';

    const facilities: Facility[] = [];
    if (row.facilities && Array.isArray(row.facilities)) {
      facilities.push(...row.facilities as Facility[]);
    }

    const vibes: VibeTag[] = [];
    if (row.vibes && Array.isArray(row.vibes)) {
      vibes.push(...row.vibes as VibeTag[]);
    }

    const business: Business = {
      id: row.id,
      name: row.name,
      categoryId: row.business_type || categoryId,
      categoryLabel: row.business_type ? row.business_type.replace(/_/g, ' ') : 'Restaurant',
      cuisine: row.cuisine || '',
      tagline: row.tagline || '',
      description: row.description || '',
      neighborhood: row.locality || '',
      city: row.city || '',
      address: row.address || `${row.neighborhood || ''} ${row.city || ''}`.trim() || 'Panchkula',
      lat: row.latitude || 0,
      lng: row.longitude || 0,
      rating: row.rating_avg || 0,
      reviewCount: row.review_count || 0,
      costForTwo: row.avg_cost_for_two || 0,
      priceLevel: row.price_level || 1,
      cover: cover,
      gallery: row.gallery_images ? JSON.parse(row.gallery_images) : [],
      offers: row.offers ? JSON.parse(row.offers) : [],
      facilities,
      vibes,
      openNow: row.status === 'published',
      hours: {
        label: 'Today',
        open: '12:00 PM',
        close: '11:00 PM',
      },
      bookingAvailable: row.booking_available !== false,
      bookingLabel: row.booking_available === true ? 'Book a table' : undefined,
      featured: row.featured || false,
      trending: row.trending || false,
      hiddenGem: false,
      newcomer: false,
      menu: row.menu_items || [],
      phone: row.phone || '',
      instagram: row.instagram || '',
    };

    return business;
  });

  // Apply client-side filtering
  const filtered = filterBusinesses(businesses, location, filters, '');

  return filtered;
}