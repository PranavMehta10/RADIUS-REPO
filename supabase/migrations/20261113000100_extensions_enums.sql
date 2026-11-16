-- ============================================================================
-- RADIUS — 00001: enums, private schema and shared helper functions
-- ============================================================================
-- This file contains no user data. It defines the vocabulary used by every
-- later module (PostgreSQL enums) and the two functions every module reuses:
--   * private.set_updated_at()   — keeps updated_at honest
--   * private.is_trusted_write() — lets trusted server-side maintenance
--                                 (aggregates, counters) bypass user-facing
--                                 protection triggers, while service_role always
--                                 bypasses.
--
-- Enums are used instead of free text for values that drive product behaviour
-- (booking states, roles, payment states) so invalid states cannot be stored.
-- ============================================================================

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Accounts and permissions
-- ---------------------------------------------------------------------------
create type public.business_type as enum (
  'restaurant',
  'cafe',
  'bar',
  'venue',
  'experience'
);

create type public.business_status as enum (
  'draft',
  'pending_review',
  'published',
  'suspended',
  'archived'
);

create type public.membership_role as enum ('owner', 'manager', 'staff');

create type public.membership_status as enum (
  'invited',
  'active',
  'suspended',
  'revoked'
);

create type public.creator_status as enum ('pending', 'active', 'suspended');

-- ---------------------------------------------------------------------------
-- Discovery and media
-- ---------------------------------------------------------------------------
create type public.media_type as enum ('image', 'video');

-- ---------------------------------------------------------------------------
-- Moderation for user-generated public content (posts, reviews)
-- ---------------------------------------------------------------------------
create type public.content_status as enum (
  'draft',
  'pending',
  'approved',
  'rejected',
  'removed'
);

create type public.post_kind as enum ('photo', 'video', 'text', 'event');

-- ---------------------------------------------------------------------------
-- Offers
-- ---------------------------------------------------------------------------
create type public.offer_type as enum (
  'percentage',
  'fixed_amount',
  'complimentary',
  'bundle',
  'other'
);

create type public.offer_status as enum (
  'draft',
  'scheduled',
  'active',
  'paused',
  'expired',
  'archived'
);

create type public.redemption_status as enum (
  'reserved',
  'redeemed',
  'cancelled',
  'expired'
);

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------
create type public.booking_status as enum (
  'pending',
  'confirmed',
  'seated',
  'completed',
  'cancelled',
  'declined',
  'no_show'
);

create type public.payment_status as enum (
  'unpaid',
  'authorized',
  'deposit_paid',
  'paid',
  'refund_pending',
  'partially_refunded',
  'refunded',
  'failed'
);

create type public.payment_method as enum (
  'card',
  'upi',
  'netbanking',
  'wallet',
  'pay_at_venue',
  'other'
);

create type public.refund_status as enum (
  'none',
  'requested',
  'processing',
  'refunded',
  'failed'
);

-- ---------------------------------------------------------------------------
-- Events and tickets
-- ---------------------------------------------------------------------------
create type public.event_type as enum (
  'dining',
  'live_music',
  'workshop',
  'tasting',
  'party',
  'screening',
  'other'
);

create type public.event_status as enum (
  'draft',
  'published',
  'cancelled',
  'completed',
  'archived'
);

create type public.order_status as enum (
  'pending',
  'paid',
  'cancelled',
  'refunded',
  'failed'
);

create type public.ticket_status as enum ('valid', 'used', 'cancelled', 'refunded');

-- ---------------------------------------------------------------------------
-- RADIUS Creator campaigns
-- ---------------------------------------------------------------------------
create type public.campaign_status as enum (
  'draft',
  'open',
  'paused',
  'closed',
  'completed',
  'cancelled'
);

create type public.application_status as enum (
  'pending',
  'shortlisted',
  'accepted',
  'rejected',
  'withdrawn'
);

create type public.submission_status as enum (
  'draft',
  'submitted',
  'approved',
  'rejected'
);

create type public.reward_status as enum (
  'pending',
  'approved',
  'paid',
  'cancelled'
);

-- ---------------------------------------------------------------------------
-- Safety
-- ---------------------------------------------------------------------------
create type public.notification_type as enum (
  'booking',
  'offer',
  'review',
  'social',
  'ticket',
  'campaign',
  'system'
);

create type public.report_target_type as enum (
  'business',
  'post',
  'review',
  'user',
  'offer',
  'event'
);

create type public.report_status as enum (
  'open',
  'reviewing',
  'resolved',
  'dismissed'
);

-- ============================================================================
-- Shared functions
-- ============================================================================

-- Keeps updated_at current on every table that has the column.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function private.set_updated_at() is
  'BEFORE UPDATE trigger function that stamps updated_at.';

-- True when the current write comes from a platform maintenance trigger (the
-- radius.internal_write setting is transaction-local) or from service_role.
-- Protection triggers use this so aggregates/counters can be maintained by
-- SECURITY DEFINER functions without opening the same door to app clients.
create or replace function private.is_trusted_write()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('radius.internal_write', true), '') = 'on'
      or coalesce((select auth.role()), '') = 'service_role';
$$;

comment on function private.is_trusted_write() is
  'Detects trusted server-side writes (service_role or internal maintenance).';
