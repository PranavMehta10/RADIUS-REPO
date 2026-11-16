# RADIUS database foundation

Production-oriented PostgreSQL schema for RADIUS, built for Supabase. It covers
accounts and business permissions, discovery, menus, offers, reservations,
reviews, the social feed, events and ticketing, personalisation, the future
RADIUS Creator campaign system, and safety/notifications.

> **The database in the cloud has not been created by these files.** Everything
> here is local SQL. You must apply the migrations to your Supabase project
> (SQL Editor or CLI) before any table exists remotely. See
> [Applying the migrations](#applying-the-migrations).

The React Native app uses this schema for authentication and the signed-in
user's private profile. Email/password sign-up, sign-in, sign-out, session
restoration and profile editing go through `src/lib/supabase.ts` and
`public.profiles`. Discovery, bookings, reviews and the social feed still use
the AsyncStorage demo data until those features are connected.

---

## Design principles

- **One identity per person.** Everything is anchored to `auth.users`. A
  creator is not a second login — it is an optional `creator_profiles` row on
  the same user. Business authority comes only from `business_memberships`.
- **UUID primary keys** (`gen_random_uuid()`), timestamptz timestamps, and
  `created_at` / `updated_at` maintenance through `private.set_updated_at()`.
- **Media by reference only.** Tables store Supabase Storage paths plus
  dimensions/duration/mime/size metadata. No binary media is stored in
  Postgres, and no card numbers, CVV, bank details or gateway secrets are
  stored anywhere — only opaque `payment_reference` strings.
- **Enums for behaviour, checks for labels.** Roles, booking/payment/ticket
  states, moderation states and campaign states are PostgreSQL enums so
  invalid states cannot be written. Flexible labels (facilities, portion units,
  vibes) are text with `CHECK` constraints.
- **Three separate money concepts.**
  1. `businesses.avg_cost_for_two` — indicative dining cost for two.
  2. `menu_items.price` — the price of one dish.
  3. `offers` discount fields — a promotion, never a menu price.
  Campaign budgets and ticket prices are separate columns on their own tables.
- **RLS everywhere.** Every table with user or business data has RLS enabled.
  `anon` reads only published/approved rows; `authenticated` writes only what
  a policy allows; `service_role` performs trusted server-side work.
- **No self-promotion.** Ownership is bootstrapped once from
  `businesses.created_by`; afterwards only an existing owner can grant owner.
  Members cannot change their own role, and a business cannot lose its last
  active owner.
- **Protected money and counters.** Clients cannot change booking payment
  state, ticket pricing/payment state, reward balances, review verification,
  business ratings, offer redemption counts, ticket inventory or like counts.
  Those columns are written by triggers or `service_role`.

### Helper functions

All helpers live in the non-exposed `private` schema, are `SECURITY DEFINER`
and use `set search_path = ''` with fully-qualified names:

| Function | Purpose |
| --- | --- |
| `private.set_updated_at()` | `updated_at` trigger. |
| `private.is_trusted_write()` | True for `service_role` or the transaction-local `radius.internal_write` flag used by maintenance triggers. |
| `private.is_business_member(uuid, membership_role[])` | Active membership check for RLS. |
| `private.business_has_members(uuid)` | One-time owner bootstrap guard. |
| `private.is_business_public(uuid)` | Business is `published`. |
| `private.is_menu_section_public(uuid)` | Section active and business published. |
| `private.is_event_public(uuid)` | Event and business both published. |
| `private.can_view_booking(uuid)` | Customer or business member. |
| `private.is_campaign_open(uuid)` | Campaign open, before deadline, business published. |
| `private.is_campaign_participant(uuid)` | User applied to or submitted for the campaign. |

The `private` schema is **not** an exposed API schema. Supabase exposes
`public` (and `graphql_public`) by default; leave `private` unexposed. The
helpers are `EXECUTE`-granted so RLS policies can call them.

---

## Migration order

Apply in filename order, exactly once:

| # | File | Contents |
| --- | --- | --- |
| 1 | `20261113000100_extensions_enums.sql` | `private` schema, all enums, shared functions. |
| 2 | `20261113000200_accounts_permissions.sql` | `profiles`, `businesses`, `business_memberships`, `creator_profiles`, permission helpers, `public_profiles` view. |
| 3 | `20261113000300_discovery.sql` | `categories`, `business_categories`, `business_media`, `business_facilities`. |
| 4 | `20261113000400_menus.sql` | `menu_sections`, `menu_items`. |
| 5 | `20261113000500_bookings.sql` | `bookings`, `booking_status_history`. |
| 6 | `20261113000600_offers.sql` | `offers`, `offer_redemptions`. |
| 7 | `20261113000700_reviews.sql` | `reviews`, `review_media`, `review_likes`. |
| 8 | `20261113000800_social_feed.sql` | `posts`, `post_media`, `post_likes`, `post_saves`. |
| 9 | `20261113000900_events_tickets.sql` | `events`, `ticket_types`, `ticket_orders`, `tickets`. |
| 10 | `20261113001000_personalisation.sql` | `saved_businesses`, `recently_viewed`. |
| 11 | `20261113001100_creator_campaigns.sql` | `creator_campaigns`, `campaign_applications`, `campaign_submissions`, `creator_rewards`. |
| 12 | `20261113001200_safety_notifications.sql` | `notifications`, `reports`, `user_blocks`. |
| 13 | `20261113001300_grants.sql` | Schema usage, table/function grants, default-grant reset. |
| — | `supabase/seed.sql` | 12 curated categories only. |

The migrations are one-time DDL. Do not re-run them on a database that already
has the objects; use a fresh project or `supabase db reset` locally.

---

## Tables

Legend: **anon** = unauthenticated API role, **auth** = signed-in user,
**service** = `service_role` (server only). "Own" means rows tied to
`auth.uid()`. All write access is additionally constrained by triggers and
constraints described in the table notes.

### A. Accounts and permissions

#### `profiles`
Private customer profile, one row per `auth.users` row (`id` is both PK and FK,
cascade delete).

| Column group | Notes |
| --- | --- |
| Public display | `username` (unique, case-insensitive), `display_name`, `bio`, `avatar_path`, `avatar_crop`, `city` |
| Private | `phone`, `date_of_birth`, `locale`, `preferences` (jsonb) |

- Relationships: 1:1 `auth.users`; referenced by `public_profiles`.
- anon: none (use the view). auth: select/insert/update own only. service: all.
- Users cannot read another user's profile row.
- There is no `auth.users` signup trigger. The app inserts the signed-in user's
  own row on the first authenticated load (`src/lib/auth.ts`); add a
  `handle_new_user` trigger if you would rather create rows at signup.

#### `public.public_profiles` (view)
Safe projection of `profiles`: `id`, `username`, `display_name`, `bio`,
`avatar_path`, `avatar_crop`, `city`, `created_at`. Use this for review/post
authors; never select `profiles` for other users. Granted to `anon` and
`authenticated` for select.

#### `businesses`
Restaurant, cafe, bar, venue or experience profile.

| Column group | Notes |
| --- | --- |
| Identity | `slug` (unique, case-insensitive), `name`, `business_type`, `status` |
| Content | `tagline`, `description`, `cuisine`, `price_level`, `vibes[]` |
| Money | `avg_cost_for_two` (separate from menu prices and offers), `currency` |
| Contact | `phone`, `email`, `website`, `instagram` |
| Location | `address_line1/2`, `locality`, `sector`, `city`, `state`, `postal_code`, `country`, `latitude`, `longitude`, `timezone` |
| Operations | `hours` (jsonb), `booking_available`, `is_verified` |
| Cache | `rating_avg`, `review_count` (trigger-maintained) |
| Media | `cover_path`, `logo_path` (Storage paths) |

- Relationships: `created_by` → `auth.users`; has many memberships,
  categories, media, facilities, menu sections/items, offers, bookings,
  reviews, posts, events, saved/recent rows.
- anon: select where `status = 'published'`. auth: published + own drafts +
  active memberships. Insert only with `created_by = auth.uid()`. Update/delete
  only owners/managers (delete owners only). Customers cannot change
  `is_verified`, `rating_avg`, `review_count`, or `created_by`.

#### `business_memberships`
Connects a user to a business with `owner`, `manager` or `staff` and status
`invited`, `active`, `suspended`, `revoked`. Unique `(business_id, user_id)`.

- Relationships: business + user + `invited_by` user.
- anon: none. auth: own seat, or all seats if owner/manager of that business.
- Owners may grant any role (including owner). Managers may add/update
  manager/staff but not owners. Members cannot change their own role or
  reactivate themselves after suspension; the only self-service change is
  accepting an invitation (`invited → active`).
- The first owner is bootstrapped once when
  `businesses.created_by = auth.uid()`, no memberships exist, and the inserted
  role is `owner`. After that, only an owner can grant ownership or change an
  owner's seat. The last active owner cannot be demoted or removed.

#### `creator_profiles`
Optional creator capability on an existing user. Unique `user_id`.

- Fields: `display_name`, `bio`, `avatar_path`, `niche[]`, `city`,
  portfolio/social handles, `follower_count`, `status`, `is_verified`.
- anon: select `status = 'active'`. auth: own row (any status), insert own,
  update own profile fields, delete own.
- Users cannot set `status` or `is_verified`; those are platform-managed
  (`pending`/`false` forced on insert).

### B. Discovery

#### `categories`
Platform-curated taxonomy (`slug`, `name`, `description`, `icon`,
`image_path`, `position`, `is_active`).

- anon/auth: select active rows only. No client writes. service: all.
- Seeded with 12 categories by `supabase/seed.sql`.

#### `business_categories`
Many-to-many business ↔ category, with at most one `is_primary = true` per
business. Unique `(business_id, category_id)`.

- anon/auth: select if business is published or user is a member. Owners and
  managers write.

#### `business_media`
Business gallery: `media_type`, `storage_path`, `alt_text`, `caption`,
`mime_type`, `width`, `height`, `duration_seconds`, `file_size_bytes`,
`position`, `is_cover` (at most one cover per business).

- anon/auth: select if business published or member. Owners/managers write.
- Stores Storage paths and metadata only.

#### `business_facilities`
Facility labels such as Parking, Wi-Fi, Outdoor seating, Wheelchair access.
Unique `(business_id, facility)`.

- anon/auth: select if business published or member. Owners/managers write.

### C. Menus

#### `menu_sections`
Named menu section per business (unique title per business), `position`,
`is_active`, `description`.

- anon/auth: select active sections of published businesses, or member. Owners
  and managers write.

#### `menu_items`
Dish with its own `price`, `currency`, `description`, dietary tags, spice level,
signature flag, image path, position, and optional portion metadata
(`portion_quantity`, `portion_unit`, `portion_label`, `servings`).

- Composite FK `(section_id, business_id)` → `menu_sections (id, business_id)`
  guarantees the item and section belong to the same business.
- anon/auth: select items in active sections of published businesses, or
  member. Owners and managers write.
- `portion_unit` is one of `g, kg, ml, l, piece, slice, plate, bowl, serving,
  custom`; `custom` is paired with `portion_label`.

### D. Offers

#### `offers`
Business promotion: `offer_type` (`percentage`, `fixed_amount`,
`complimentary`, `bundle`, `other`), discount fields, minimum order, window
(`starts_at`, `ends_at`), `code`, `max_redemptions`, `redemption_count`,
`per_user_limit`, `status`, terms.

- anon/auth: select only `status = 'active'`, inside the time window, on a
  published business; members see their own offers. Owners/managers write.
- Clients cannot set `redemption_count` or change `created_by`.
- Offer values are independent of menu item prices and `avg_cost_for_two`.

#### `offer_redemptions`
A customer reserving/redeeming an offer: `offer_id`, `user_id`, optional
`booking_id`, status (`reserved`, `redeemed`, `cancelled`, `expired`),
generated `redemption_code` (unique), `discount_applied`, timestamps.

- auth: customer sees/creates their own reservation; venue members see and
  update redemptions for their offers. Owners/managers write offers.
- Triggers enforce active offer, capacity (`max_redemptions`), per-user limit,
  legal transitions and counter maintenance. Customers cannot record their own
  discount; venue staff can.
- No client delete — cancel/expire preserves history.

### E. Social feed

#### `posts`
Feed post: optional `business_id` (the venue it is about), `author_id`,
`author_type` (`customer`/`business`), `kind` (`photo`, `video`, `text`,
`event`), caption, tag, music label, moderation `status`, `like_count`,
`comment_count`, `published_at`.

- `author_type` is derived by trigger: `business` only when the author has an
  active membership of the referenced business; otherwise `customer`.
- anon/auth: approved posts, where the referenced business (if any) is
  published; authors see their own; members see their venue's posts.
- auth: insert own pending post; authors can edit and re-submit for moderation;
  owners/managers of the referenced business can approve/reject but cannot
  rewrite the author's content. Delete: author or venue owner/manager.
- Counters and `published_at` are trigger-managed.

#### `post_media`
Images/videos for a post: `storage_path`, metadata, position.

- Visibility inherits the parent post's RLS. Only the post author writes.

#### `post_likes`
One like per user per post (`unique (post_id, user_id)`), trigger-maintained
`posts.like_count`. anon/auth read; auth insert/delete own; likes only on
approved posts.

#### `post_saves`
Private bookmarks (`unique (post_id, user_id)`). Only the owner can select,
insert or delete. Never public.

### F. Reviews

#### `reviews`
Rating (1–5), title, content, favourite dish, optional `booking_id`,
`visit_verified`, moderation `status`.

- One live review per author per business (`status <> 'removed'`) and at most
  one review per booking.
- A review may reference only the author's own booking at the same business
  with status `completed` or `seated`; the trigger then sets
  `visit_verified = true`. Unverified reviews are allowed, but clients can
  never set verification.
- anon/auth: approved reviews; authors see their own in any state; business
  members see reviews for their venue.
- auth: insert own pending review for a published business. Authors edit their
  own content; editing an approved review sends it back to `pending`. Owners
  and managers may only change publication state, never the customer's rating
  or words. Staff cannot edit reviews. Delete: author or owner/manager.
- `businesses.rating_avg` / `review_count` are recalculated from approved
  reviews by trigger.

#### `review_media`
Photos/videos attached to a review: Storage path + metadata + position.
Visibility inherits the review; only the review author writes.

#### `review_likes`
One like per user per review. anon/auth read; auth insert/delete own.

### G. Reservations

#### `bookings`
Table reservation: business, customer, party size, date/time/duration,
occasion, special requests, contact name/phone, table preference.

| Group | Behaviour |
| --- | --- |
| Money | `deposit_amount`, `total_amount`, `currency`, `payment_status`, `payment_method`, `payment_reference`, `paid_at`, refund fields |
| Lifecycle | `status` (`pending`, `confirmed`, `seated`, `completed`, `cancelled`, `declined`, `no_show`), `confirmed_at`, `cancelled_at` |

- anon: none. auth: customer sees own; business members see their venue's.
- Insert: customer only, forced to `pending`/`unpaid`, on a published business
  that has `booking_available = true`.
- Customers may only cancel a pending/confirmed booking. Owners/managers move
  bookings through legal transitions (`pending → confirmed/declined/cancelled`,
  `confirmed → seated/completed/cancelled/no_show`).
- Payment, refund, total and deposit fields are server-managed; clients cannot
  change them. No client delete.

#### `booking_status_history`
Append-only audit trail (`from_status`, `to_status`, `changed_by`, note),
written only by trigger on booking insert/status change. Customers and venue
members can read history for bookings they can see. No client writes.

### H. Events and tickets

#### `events`
Business event: slug (unique), title, description, `event_type`, `status`,
`starts_at`, `ends_at`, timezone, age limit, cover path.

- anon/auth: published events of published businesses; creator and members see
  all. Owners/managers create/update/delete.

#### `ticket_types`
Price tier with inventory: `price`, `currency`, `quantity_total`,
`quantity_sold`, `per_order_limit`, sales window, `is_active`, position.
Unique name per event; composite key `(id, event_id)` supports order FKs.

- anon/auth: active tiers of published events; members see all. Owners/managers
  write.
- `quantity_sold` is trigger-maintained. `quantity_total` cannot be reduced
  below sold.

#### `ticket_orders`
Customer order: `order_code` (unique), event, ticket type, customer, quantity,
`unit_price`, `subtotal`, `fees`, `total_amount`, currency, status, payment
and refund fields.

- anon: none. auth: customer sees own; venue members see their event's orders.
- Insert: customer only, on a published event. Trigger copies price/currency
  from the tier, computes subtotal/total, enforces the per-order limit and
  available inventory, and increments `quantity_sold`.
- Non-trusted updates cannot change price, totals, payment/refund fields or
  quantity. Pending orders may be cancelled by the customer or venue; that
  releases inventory. Refunds and paid cancellations are service-side.
- No client delete.

#### `tickets`
Individual admission ticket: order, event, ticket type, unique `ticket_code`,
attendee name, `status` (`valid`, `used`, `cancelled`, `refunded`), issued/used
timestamps.

- Written by `service_role` after payment. Customers and venue members can read
  tickets belonging to an order they can see. No client DML.

### I. Personalisation

#### `saved_businesses`
Private bookmark, unique `(user_id, business_id)`. Only the owner reads,
inserts (published businesses only) or deletes.

#### `recently_viewed`
Private history, unique `(user_id, business_id)`, `view_count`,
`last_viewed_at`. Owner-only select/insert/update/delete; identity columns are
immutable; published businesses only.

### J. RADIUS Creator campaigns

#### `creator_campaigns`
Business-funded campaign: slug (unique), title, brief, deliverables,
`budget_total`, `currency`, status (`draft`, `open`, `paused`, `closed`,
`completed`, `cancelled`), `max_creators`, `applications_close_at`, run window,
cover path.

- anon/auth: `open` campaigns of published businesses; members and participants
  see the rest. Owners/managers write.
- Budget cannot be lowered below committed rewards; currency cannot change once
  rewards exist. Campaigns with applications or rewards cannot be hard-deleted
  (close/archive instead), preserving creator and payout history.

#### `campaign_applications`
One application per creator per campaign (unique). `pitch`, portfolio URL,
status (`pending`, `shortlisted`, `accepted`, `rejected`, `withdrawn`).

- auth: creator sees own; campaign business members see all applications.
  Creators apply only to open campaigns and may only withdraw. Owners/managers
  shortlist/accept/reject. `max_creators` is enforced on accept.
- Application content cannot be edited after submission.

#### `campaign_submissions`
One submission per accepted application (unique `application_id`):
`campaign_id`, `creator_id`, title, caption, `content_url`/`storage_path`,
notes, status (`draft`, `submitted`, `approved`, `rejected`), review fields.

- auth: creator sees/edits own; campaign business members see all. Creators can
  draft/submit; owners/managers approve/reject. Only accepted applications may
  submit.

#### `creator_rewards`
Payout linked to a campaign and application: `amount`, `currency`, status
(`pending`, `approved`, `paid`, `cancelled`), note, approved/paid timestamps,
opaque `payment_reference`.

- auth: creator sees own rewards; campaign business members see the campaign's
  rewards. **No client insert/update/delete policy** — only `service_role`
  writes.
- Trigger enforces: positive amount, application belongs to the same campaign
  and creator, currency matches the campaign, and
  `sum(pending + approved + paid) ≤ budget_total`.

### K. Safety and notifications

#### `notifications`
Per-user inbox: `type`, title, body, `data` jsonb, `is_read`, `read_at`.
Inserted by `service_role` (no client insert policy). Users select/update/delete
their own; updates may only change read state, and `read_at` is synchronized.

#### `reports`
User report: `reporter_id`, `target_type` (business/post/review/user/offer/
event), `target_id`, reason, details, moderation status, resolution fields.

- auth: reporter sees and creates their own; one active report per
  reporter/target; open reports can be withdrawn (delete). No client update:
  moderation is service-side.
- Target is polymorphic (`target_type` + `target_id`) intentionally; it is not
  a foreign key.

#### `user_blocks`
Private block list: `blocker_id`, `blocked_id`, unique pair, no self-block.
Only the blocker can select/insert/delete. The blocked user is never told.

---

## Permission summary

| Table | anon read | authenticated | service |
| --- | --- | --- | --- |
| `profiles` | — | own select/insert/update | all |
| `public_profiles` view | yes | yes | all |
| `businesses` | published | published/drafts/member; write as member | all |
| `business_memberships` | — | team/own; owner-manager writes | all |
| `creator_profiles` | active | own write; public active read | all |
| `categories` | active | active | all |
| `business_categories` | published | member writes | all |
| `business_media` | published | member writes | all |
| `business_facilities` | published | member writes | all |
| `menu_sections` | active+published | member writes | all |
| `menu_items` | active+published | member writes | all |
| `offers` | active+in window | member writes | all |
| `offer_redemptions` | — | own/venue | all |
| `bookings` | — | own/venue, constrained transitions | all |
| `booking_status_history` | — | read via booking | all |
| `reviews` | approved | author/moderator writes | all |
| `review_media` | via review | author writes | all |
| `review_likes` | yes | own insert/delete | all |
| `posts` | approved | author/venue moderation | all |
| `post_media` | via post | author writes | all |
| `post_likes` | yes | own insert/delete | all |
| `post_saves` | — | own only | all |
| `events` | published | member writes | all |
| `ticket_types` | active+published | member writes | all |
| `ticket_orders` | — | own/venue, constrained | all |
| `tickets` | — | read via order | all (issue) |
| `saved_businesses` | — | own only | all |
| `recently_viewed` | — | own only | all |
| `creator_campaigns` | open | member/participant; member writes | all |
| `campaign_applications` | — | creator/venue | all |
| `campaign_submissions` | — | creator/venue | all |
| `creator_rewards` | — | read own/campaign | all (write) |
| `notifications` | — | own read/update/delete | all (insert) |
| `reports` | — | own insert/read/withdraw | all |
| `user_blocks` | — | own only | all |

`service_role` bypasses RLS by design; it is used by trusted server code for
payments, ticket issuance, payouts, moderation and notification delivery. It
must never be shipped in the mobile app.

---

## Applying the migrations

### Option 1 — Supabase SQL Editor

1. Open your project at <https://supabase.com/dashboard> → **SQL Editor**.
2. Create a new query, paste the **entire** contents of
   `supabase/migrations/20261113000100_extensions_enums.sql`, and run it.
3. Repeat in filename order through
   `20261113001300_grants.sql`. Run one file at a time — later files depend on
   earlier ones. Do not skip the enums file.
4. Paste and run `supabase/seed.sql` to insert the 12 categories.
5. Confirm in **Table Editor** that the 34 tables and the
   `public_profiles` view exist, and in **Authentication → Policies** that RLS
   policies are present. Then run the verification query below.

> The SQL Editor executes as the database owner. The migrations are one-time
> DDL, not idempotent. On an existing project with these objects, use a fresh
> project or reset first.

### Option 2 — Supabase CLI

```bash
npm install -g supabase          # or: bunx supabase
supabase login
supabase link --project-ref <your-project-ref>
supabase db push                 # applies supabase/migrations/* in order
```

`supabase db push` does not run `supabase/seed.sql` on a linked remote project.
Apply the seed with the SQL Editor, or with `psql` using the connection string
from **Project Settings → Database**:

```bash
psql "$SUPABASE_DB_URL" -f supabase/seed.sql
```

For a local stack:

```bash
supabase start
supabase db reset                # runs migrations and supabase/seed.sql
```

### Verify

```sql
-- 34 tables + 1 view
select count(*) as tables
from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE';

select count(*) as views
from information_schema.views
where table_schema = 'public';

-- RLS enabled everywhere
select c.relname
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relrowsecurity = false;

-- Seeded categories
select slug, name, position from public.categories order by position;
```

The RLS query must return **zero rows**. The category query must return 12 rows.

---

## Storage buckets (not created by these migrations)

The schema stores paths only. Create buckets in **Storage** and add bucket
policies separately. Suggested buckets:

| Bucket | Visibility | Path convention | Suggested write policy |
| --- | --- | --- | --- |
| `avatars` | public read | `{user_id}/avatar.jpg` | authenticated user folder only |
| `business-media` | public read | `{business_id}/...` | active owner/manager of that business |
| `event-covers` | public read | `{business_id}/{event_id}/...` | active owner/manager |
| `review-media` | public read | `{user_id}/{review_id}/...` | review author |
| `post-media` | public read | `{user_id}/{post_id}/...` | post author |
| `campaign-submissions` | private | `{creator_id}/{campaign_id}/...` | creator + campaign business via signed URLs |

Never allow browsers to write outside their own folder, and never store
payment documents or identity documents in public buckets.

---

## Security notes and known limits

- **No cloud deployment is implied.** These files must be applied by you.
- **No payment secrets.** Only opaque gateway/payout references are stored.
  Real payment state must be written by trusted server code (Edge Function or
  backend) using `service_role`; clients cannot mark bookings/orders paid.
- **Moderation is service-side** for reports, creator verification, business
  verification, review removal and post removal. Venue owners/managers get
  limited moderation of their own reviews/posts/submissions.
- **Polymorphic reports** intentionally do not have a foreign key on
  `target_id`; validate the target in server code.
- **`radius.internal_write`** is a transaction-local setting used only by
  maintenance triggers. It is not a grant and cannot be set by PostgREST
  clients.
- **Blocking** is private data; content filtering by block list belongs in the
  query layer. The schema stores the relationships and hides them from other
  users.
- **Deletes** are restricted where financial/audit history matters: bookings
  and ticket orders cannot be deleted by clients, tickets are restricted by
  their ticket type, and business deletion cascades content but is owner-only.
- **Rate limiting / spam** (posts, reviews, reports) is an application/Edge
  Function concern; uniqueness constraints cover the most important cases
  (one review per live author/business, one like/save per user, one active
  report per reporter/target).
- **Email/SMS** is handled by Supabase Auth, not these tables.

---

## Repository layout

```
supabase/
  migrations/
    20261113000100_extensions_enums.sql
    20261113000200_accounts_permissions.sql
    20261113000300_discovery.sql
    20261113000400_menus.sql
    20261113000500_bookings.sql
    20261113000600_offers.sql
    20261113000700_reviews.sql
    20261113000800_social_feed.sql
    20261113000900_events_tickets.sql
    20261113001000_personalisation.sql
    20261113001100_creator_campaigns.sql
    20261113001200_safety_notifications.sql
    20261113001300_grants.sql
  seed.sql
  README.md
```

The app is not connected to these tables. When integration begins, use the
publishable key client in `src/lib/supabase.ts` and add typed query modules
outside `src/app/`.
