# Razorpay payments — staging runbook

Staging only. Project ref: `vjllbcvcrcakvsjfzzaz` (`radius-staging`, confirmed by
`supabase/.temp/linked-project.json`). Nothing in this document targets
production.

## What already exists (do not rebuild)

| Piece | Where |
| --- | --- |
| Payment schema, RPCs, webhook verifier | `supabase/migrations/20261122000400_order_payments.sql` (+ `…0500`, `…0600`) |
| Webhook bridge (raw body → `public.razorpay_webhook`) | `supabase/functions/razorpay-webhook/` |
| Rejected-signature audit | `supabase/migrations/20261122000700_webhook_signature_audit.sql` (follow-up, step 8) |
| HTTPS callback bridge (Razorpay → `radius://payment/callback`) | `supabase/functions/payment-callback/` |
| Gateway configuration, server-only | `private.payment_gateway` + Supabase Vault |
| Client model / data access | `src/lib/paymentModel.ts`, `src/lib/paymentApi.ts` |

The two Edge Functions hold **no secrets**. The HMAC is verified in Postgres, and
only `public.razorpay_webhook` / `private.apply_payment_capture` can mark an
order paid.

## Remaining work, in order

1. Deploy both functions to staging.
2. Put the three Razorpay **test-mode** secrets in Vault (never in chat, never in
   `.env`, never in a deployment log).
3. Point `private.payment_gateway.callback_url` at the callback bridge.
4. Create the Razorpay test-mode webhook with the event list below and the same
   secret that is in Vault.
5. Flip `enabled = true` and run one ₹1 test payment end to end.

Steps 2–5 need Razorpay dashboard access and database access; they are yours to
run, not the agent's. Step 8 is an independent follow-up migration that can be
applied at any time — it needs database access and no Razorpay account.

---

## 1. Deploy (staging only)

`supabase/config.toml` already sets `verify_jwt = false` for both functions — a
Razorpay delivery has no `Authorization` header and would otherwise get 401.

```bash
npx supabase@latest login
npx supabase@latest link --project-ref vjllbcvcrcakvsjfzzaz
npx supabase@latest functions deploy razorpay-webhook --project-ref vjllbcvcrcakvsjfzzaz
npx supabase@latest functions deploy payment-callback --project-ref vjllbcvcrcakvsjfzzaz
```

Before deploying, confirm the linked ref is staging:

```bash
cat supabase/.temp/project-ref        # must print vjllbcvcrcakvsjfzzaz
```

If you deploy from outside this repository root and the CLI ignores
`config.toml`, append `--no-verify-jwt` to the `razorpay-webhook` deploy.

### Safe post-deploy probes (no secrets, no payments)

```bash
# Callback bridge: expect 200 and a page linking to radius://payment/callback
curl -sS -i "https://vjllbcvcrcakvsjfzzaz.supabase.co/functions/v1/payment-callback" | head -5

# Webhook bridge: expect 405 (POST only)
curl -sS -o /dev/null -w '%{http_code}\n' \
  "https://vjllbcvcrcakvsjfzzaz.supabase.co/functions/v1/razorpay-webhook"

# Webhook bridge: expect 400 {"error":"Missing signature"}
curl -sS -i -X POST -H 'content-type: application/json' -d '{}' \
  "https://vjllbcvcrcakvsjfzzaz.supabase.co/functions/v1/razorpay-webhook" | head -8
```

A 500 with `Webhook receiver is not configured` means the platform's
`SUPABASE_URL` / publishable key were not injected. The function reads
`SUPABASE_PUBLISHABLE_KEYS` (current), then `SUPABASE_PUBLISHABLE_KEY`, then the
legacy `SUPABASE_ANON_KEY`.

---

## 2. Razorpay test credentials → Supabase Vault

Use **test-mode** keys only (`rzp_test_…`). Do not paste values into chat, a
committed file, an issue, or a shell command that is echoed.

### Recommended: psql, values from your local secret store

```bash
# STAGING connection string: Dashboard → Project Settings → Database.
psql "$STAGING_DB_URL" \
  --set=key_id="$RAZORPAY_TEST_KEY_ID" \
  --set=key_secret="$RAZORPAY_TEST_KEY_SECRET" \
  --set=webhook_secret="$RAZORPAY_TEST_WEBHOOK_SECRET" <<'SQL'
select vault.create_secret(:'key_id',         'razorpay_key_id',       'Razorpay test key id');
select vault.create_secret(:'key_secret',     'razorpay_key_secret',   'Razorpay test key secret');
select vault.create_secret(:'webhook_secret', 'razorpay_webhook_secret', 'Razorpay test webhook secret');
SQL
```

`psql`'s `:'var'` form quotes and escapes the value, so quotes in a secret are
safe. Keep the values in environment variables rather than in shell history.

### Alternative: staging SQL editor

Run the same three `vault.create_secret(...)` statements with the literal values.
The SQL editor keeps recent queries in your browser session, so avoid it for
long-lived live keys. Either way, rotate immediately if a value is ever exposed.

### Verify without revealing values

```sql
-- Names only; nothing decrypted is printed.
select name, description from vault.secrets where name like 'razorpay\_%';
```

`vault.decrypted_secrets` is readable only by `postgres` / `service_role`; the
API roles (`anon`, `authenticated`) have no access and must never get any. The
`private.payment_gateway_secret(text)` helper is `SECURITY DEFINER`, revoked from
every API role, and is called only by the payment RPCs.

### Rotation

```sql
select id, name from vault.secrets where name like 'razorpay\_%';
select vault.update_secret('<secret uuid>', '<new value>');
```

Rotating `razorpay_webhook_secret` also requires editing the webhook in the
Razorpay dashboard to the same value (Razorpay signs retries with the secret in
use when the event was created).

---

## 3. Callback URL (HTTPS bridge)

`private.payment_gateway.callback_url` defaults to `radius://payment/callback`;
the value stored on staging is whatever this step last set. **Razorpay rejects
the default**: their Payment Links API requires a fully-qualified `http(s)://`
URL and answers 400 `callback_url: URL should be sent in callback_url field`
otherwise. Every `begin_order_payment` would create an attempt that Razorpay
then rejects, which `refresh_order_payment` records as `failed`
(`failure_code = gateway_rejected`).

Set it once on staging (this is configuration, not a schema change):

```sql
update private.payment_gateway
   set callback_url = 'https://vjllbcvcrcakvsjfzzaz.supabase.co/functions/v1/payment-callback'
 where id = 1;
```

Flow afterwards:

```
Razorpay hosted page
  → GET …/functions/v1/payment-callback?razorpay_* (HTTPS, required by Razorpay)
  → 200 page that forwards only the five documented razorpay_* params
  → radius://payment/callback?razorpay_* (app scheme, intercepted by openAuthSessionAsync)
  → app calls confirm_order_payment → HMAC checked in Postgres → capture re-read from Razorpay
```

The bridge is not a trust boundary: it forwards a signature that Postgres
verifies, it drops every other query parameter (so it is not an open redirect),
escapes all output, and sends `Cache-Control: no-store` and `Referrer-Policy:
no-referrer`. Web builds have no custom scheme, so they keep relying on
`refresh_order_payment` polling; the bridge still shows a "return to RADIUS"
page.

---

## 4. Razorpay webhook configuration (test mode)

Dashboard → **Account & Settings → Webhooks → Add New Webhook** (keep the
Test-mode toggle on).

- **URL**: `https://vjllbcvcrcakvsjfzzaz.supabase.co/functions/v1/razorpay-webhook`
- **Secret**: generate one in the dashboard, then store that exact value as
  `razorpay_webhook_secret` in Vault (step 2). A mismatch makes every delivery
  fail signature verification.
- **Alert email**: your own.
- **Active**: only after the secret is in Vault.

### Events to subscribe

Required — each maps to a handled branch in `public.razorpay_webhook`:

| Event | Effect |
| --- | --- |
| `payment_link.paid` | Applies a verified capture (`amount_paid` must equal the order total) |
| `payment.captured` | Applies a verified capture from the payment entity |
| `payment.failed` | Attempt → `failed`, order → `payment_status = failed` if still unpaid |
| `payment_link.cancelled` | Attempt → `cancelled` |
| `payment_link.expired` | Attempt → `expired` |
| `refund.created` | Imports/updates the refund row as `processing` |
| `refund.processed` | Refund → `refunded`; order → `paid → refunded` |
| `refund.failed` | Refund → `failed`; order stays `paid` |

Optional: `order.paid`. This integration uses Payment Links, not Orders, so the
event usually resolves to `outcome = unmapped` in `public.payment_events`. Only
add it if you also start creating Razorpay Orders.

Unrecognised events are stored with `outcome = ignored` and change nothing.
Duplicate deliveries are deduplicated on `payment_events.event_key`.

---

## 5. Enabling checkout (and disabling it again)

Checkout is refused until **all** of these hold:

1. `private.payment_gateway.enabled = true`
2. Vault has a non-empty `razorpay_key_id`
3. Vault has a non-empty `razorpay_key_secret`

Storing the secrets alone does **not** enable payments: the table is inserted
with `enabled = false`, no seed or fixture touches it, and
`private.payment_gateway_ready()` requires the flag as well. While it is false,
`begin_order_payment` raises "Online payment is not available yet…" **before**
inserting an attempt, so no phantom payment rows exist.

```sql
-- Verify (booleans only; runs as postgres in the SQL editor).
select enabled,
       provider,
       callback_url,
       private.payment_gateway_secret('key_id')         is not null as has_key_id,
       private.payment_gateway_secret('key_secret')     is not null as has_key_secret,
       private.payment_gateway_secret('webhook_secret') is not null as has_webhook_secret,
       private.payment_gateway_ready()                             as gateway_ready
  from private.payment_gateway
 where id = 1;

-- Enable only after the secrets and callback URL are verified.
update private.payment_gateway set enabled = true  where id = 1;

-- Rollback: stop offering online payment immediately.
update private.payment_gateway set enabled = false where id = 1;
```

`gateway_ready()` means *configured*, not *merchant-verified*: Razorpay key
validity can only be proven by a real gateway call. The first genuine check is
creating one ₹1 test-mode link (step 6). A wrong key surfaces as
`failure_code = gateway_rejected` on the attempt, with Razorpay's own
`error.description` in `failure_reason`; no order is marked paid.

Also confirm `${REF}.supabase.co` can reach Razorpay over HTTPS and that `pg_net`
is installed (the migration creates it):

```sql
select extname, extversion from pg_extension where extname = 'pg_net';
```

---

### What customers see while it is disabled (staging today)

| Surface | Behaviour | Rule |
| --- | --- | --- |
| Order screen button | No pay button at all | `canOfferOnlineCheckout` requires `gateway_configured`, so it is hidden for every attempt state |
| Payment copy | "Online payment is not available right now. Pay at the table — the restaurant will collect payment there." | a disabled gateway outranks stale attempt states and never says "try again" |
| Total row | "pay at the table" | read from `food_orders.payment_status` |
| Server | `begin_order_payment` raises before inserting | no phantom `order_payments` rows |
| PAID badge | only after a verified capture | no client value can set `payment_status = paid` |

A verified payment is still reported as paid if the gateway is switched off
after capture; only the offer to start a new checkout disappears.

## 6. What to check with real test-mode credentials

Do not fabricate these results. Run them against staging test mode only.

1. One dine-in order, pay by UPI in test mode → order becomes `paid`, one
   `order_payments` row `paid`, one `payment_events` row with `outcome = paid`.
2. Close the checkout without paying → attempt `cancelled`/`expired`, order
   `unpaid`.
3. Replay the same webhook body (`curl` from the Razorpay dashboard's webhook
   log) → `duplicate: true`, no second effect.
4. Send the same body with one byte changed → HTTP 400 `Invalid webhook
   signature`, order unchanged.
5. Cancel the paid order → refund row `requested`/`processing`, then `refunded`
   after `refund.processed`; order `refund_pending → refunded`.
6. Staff board (`staff_dine_in_orders`) shows the payment state without customer
   identity.

## 7. Tests

```bash
npm run test:payments          # payment model, callback parser, disabled-gateway rules (16)
npm run test:orders            # order model (9)
npm run test:reservations      # reservation model (12)
npm run test:functions         # webhook bridge + HTTPS callback bridge (18)
npx tsc --noEmit
npx expo lint
```

The staging harness (`node scripts/verify-staging-payments.mjs`) needs
`supabase/.temp/staging-accounts.json` and the staging publishable key; it
refuses to run against any URL that is not `vjllbcvcrcakvsjfzzaz`. Its
capture/refund cases are reported as `SKIP` until merchant credentials exist —
that is expected, not a pass. Current staging baseline with the gateway
disabled: 22 passed, 0 failed, 7 skipped.

## 8. Follow-up migration: rejected-signature audit (staging first)

`20261122000400` inserted an audit row into `public.payment_events` and then
raised `Invalid webhook signature`. A PL/pgSQL exception rolls the insert back,
so a forged or mis-signed delivery left no trace at all.

`20261122000700_webhook_signature_audit.sql` replaces `public.razorpay_webhook`:
a mismatch is recorded and returned as `{"outcome":"rejected_signature"}`, and
the Edge Function maps that outcome to HTTP 400. Razorpay therefore still counts
the delivery as failed and retries it, so events recover once a rotated secret
is corrected; the earlier design answered 400 from an exception and lost the row.

Apply this one file to **staging**:

```bash
psql "$STAGING_DB_URL" -f supabase/migrations/20261122000700_webhook_signature_audit.sql
```

Do not run `supabase db push` from a checkout whose linked project is not
staging — it applies every pending migration to whatever project is linked.

With `razorpay_webhook_secret` set, post a deliberately wrong signature and
check the audit row (values only, never the body):

```sql
select event_type, outcome, received_at, detail
  from public.payment_events
 where event_type = 'invalid_signature'
 order by received_at desc
 limit 5;
```

Expect `outcome = rejected_signature`, `detail->>'reason' = 'HMAC mismatch'`, a
body byte count and a signature length. No payload text is stored: the event key
is a fingerprint of body + signature.

Abuse control: the endpoint is public and `verify_jwt = false`, so a replay of
the same rejected bytes collapses onto one row, and at most 200 rejected rows
are written per hour. Past that the delivery is still rejected, just not logged.

Rollback: re-apply the `razorpay_webhook` definition from `20261122000400`
(restores the raise, loses the audit row again).

## 9. Known limitations

- **Rejected signatures are not audited until step 8 is applied.** The
  original definition rolls its audit insert back; the migration above is what
  makes the rejection durable.
- **`order.paid` may not map** to an attempt (see step 4).
- **`pg_net` responses are transient.** `refresh_order_payment` drains
  `net._http_response`; if a customer never revisits the screen, the webhook is
  what settles the order.
- **The bridge is a public HTTPS endpoint.** It exposes nothing but the
  parameters Razorpay itself puts in the URL, and those are useless without the
  app's authenticated `confirm_order_payment` call.
