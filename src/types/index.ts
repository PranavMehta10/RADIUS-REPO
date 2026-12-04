import type { ImageSource } from 'expo-image';

export type ImageRef = number | string | ImageSource;

export type CategoryId =
  | 'restaurants'
  | 'cafes'
  | 'bakeries'
  | 'bars'
  | 'concerts'
  | 'comedy'
  | 'movies'
  | 'sports'
  | 'activities'
  | 'workshops'
  | 'entertainment'
  | 'shopping';

export type Facility =
  | 'Parking'
  | 'Wi-Fi'
  | 'Outdoor seating'
  | 'Pet-friendly'
  | 'Vegetarian'
  | 'Full bar'
  | 'Card payments'
  | 'Wheelchair access'
  | 'Valet'
  | 'Family rooms';

export type VibeTag =
  | 'Date night'
  | 'Family-friendly'
  | 'Work-friendly'
  | 'Rooftop'
  | 'Live music'
  | 'Hidden gem'
  | 'Late night'
  | 'Quiet corner';

export interface Offer {
  id: string;
  title: string;
  detail: string;
  badge?: string;
}

export type QuantityUnit =
  | 'g'
  | 'kg'
  | 'ml'
  | 'L'
  | 'piece'
  | 'slice'
  | 'plate'
  | 'bowl'
  | 'serving'
  | 'custom';

export interface MenuItem {
  id: string;
  name: string;
  description?: string;
  price: number;
  tags?: string[];
  signature?: boolean;
  /** Photograph of the dish. */
  image?: ImageRef;
  /** Portion size. Optional — only shown when the restaurant provides one. */
  quantity?: number;
  unit?: QuantityUnit;
  /** Free-form portion description, e.g. "8 inches" or "large bowl". */
  portion?: string;
  /** How many servings the portion yields. */
  servings?: number;
}

export interface MenuSection {
  id: string;
  name: string;
  items: MenuItem[];
}

export interface Review {
  id: string;
  businessId: string;
  authorName: string;
  authorAvatar: ImageRef;
  rating: number;
  dateLabel: string;
  text: string;
  media?: ImageRef;
  isVideo?: boolean;
  verified?: boolean;
  likes: number;
  favoriteDish?: string;
}

export interface BusinessHours {
  label: string;
  open: string;
  close: string;
}

export interface Business {
  id: string;
  name: string;
  categoryId: CategoryId;
  categoryLabel: string;
  cuisine: string;
  tagline: string;
  description: string;
  neighborhood: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  rating: number;
  reviewCount: number;
  costForTwo: number;
  /** False when the venue has not published an average cost for two. */
  costForTwoKnown?: boolean;
  priceLevel: 1 | 2 | 3 | 4;
  cover: ImageRef;
  gallery: ImageRef[];
  offers: Offer[];
  facilities: Facility[];
  vibes: VibeTag[];
  openNow: boolean;
  hours: BusinessHours;
  bookingAvailable: boolean;
  bookingLabel?: string;
  featured?: boolean;
  trending?: boolean;
  hiddenGem?: boolean;
  newcomer?: boolean;
  menu?: MenuSection[];
  phone: string;
  instagram?: string;
  eventLabel?: string;
}

export interface Place {
  id: string;
  label: string;
  area: string;
  city: string;
  lat: number;
  lng: number;
  kind: 'current' | 'locality' | 'landmark' | 'city';
  subtitle?: string;
}

export interface Post {
  id: string;
  businessId: string;
  kind: 'video' | 'photo';
  authorType: 'business' | 'customer';
  authorName: string;
  authorAvatar: ImageRef;
  caption: string;
  media: ImageRef;
  video?: number | string;
  tag?: string;
  likes: number;
  comments: number;
  verifiedVisit?: boolean;
  music?: string;
  createdAt: string;
}

export interface Comment {
  id: string;
  authorName: string;
  authorAvatar: ImageRef;
  text: string;
  dateLabel: string;
}

export interface AvatarCrop {
  /** Zoom applied to the source image. */
  scale: number;
  /** Offset of the image inside the circular frame, in points. */
  translateX: number;
  translateY: number;
}

export interface UserProfile {
  name: string;
  email: string;
  phone: string;
  /** Optional — a customer with no picture shows their initials. */
  avatar?: ImageRef;
  /** Crop and position applied to the uploaded picture. */
  avatarCrop?: AvatarCrop;
  memberSince: string;
  tier: string;
  points: number;
  nextTierPoints: number;
  city: string;
}

export type PaymentMethod = 'upi' | 'card' | 'netbanking' | 'wallet';

export interface BookingPayment {
  method: PaymentMethod;
  /** Amount captured in the demonstration checkout, in rupees. */
  amount: number;
  reference: string;
  status: 'paid' | 'refunded';
  paidAt: string;
}

export interface Booking {
  id: string;
  businessId: string;
  businessName: string;
  date: string;
  dateLabel: string;
  time: string;
  guests: number;
  guestName: string;
  phone: string;
  occasion?: string;
  notes?: string;
  status: 'confirmed' | 'cancelled' | 'completed';
  code: string;
  createdAt: string;
  payment?: BookingPayment;
  demo: true;
}

export interface AppPreferences {
  notifications: boolean;
  bookingReminders: boolean;
  haptics: boolean;
  nearbySuggestions: boolean;
}

export interface BusinessAccount {
  /** The public listing this account controls. */
  businessId?: string;
  name: string;
  tagline: string;
  description: string;
  category: string;
  cuisine: string;
  address: string;
  phone: string;
  costForTwo: number;
  cover: ImageRef;
  instagram: string;
  hours?: string;
  facilities?: Facility[];
  offers?: Offer[];
  /** The business's own menu, editable from the business account. */
  menu?: MenuSection[];
}

export interface EventItem {
  id: string;
  businessId: string;
  title: string;
  venue: string;
  day: string;
  month: string;
  time: string;
  image: ImageRef;
  category: string;
  priceFrom: number;
}

export interface Category {
  id: CategoryId;
  name: string;
  eyebrow: string;
  description: string;
  image: ImageRef;
  count: number;
}

export interface SearchFilters {
  category: CategoryId | 'all';
  budget: string | null;
  cuisines: string[];
  sort: 'recommended' | 'distance' | 'popularity' | 'rating';
  openNow: boolean;
  vegetarian: boolean;
  parking: boolean;
  wifi: boolean;
  outdoor: boolean;
  petFriendly: boolean;
  dateNight: boolean;
  familyFriendly: boolean;
  workFriendly: boolean;
  reservations: boolean;
}

export interface DemoOrder {
  id: string;
  businessId: string;
  businessName: string;
  items: string;
  dateLabel: string;
  total: number;
  status: 'Collected' | 'Delivered';
}
