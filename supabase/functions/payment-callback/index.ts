/**
 * Razorpay payment-link return URL.
 *
 *   GET /functions/v1/payment-callback?razorpay_payment_id=...&razorpay_signature=...
 *
 * Set as the merchant `callback_url`:
 *   https://vjllbcvcrcakvsjfzzaz.supabase.co/functions/v1/payment-callback
 *
 * Razorpay only accepts http(s) callback URLs, so this HTTPS hop is what turns
 * its redirect into the app's `radius://payment/callback` deep link. It stores
 * nothing and verifies nothing: the app sends the forwarded signature to
 * public.confirm_order_payment, which checks the HMAC and the capture.
 *
 * Deploy to STAGING only:
 *   npx supabase@latest functions deploy payment-callback \
 *     --project-ref vjllbcvcrcakvsjfzzaz
 */

import { createCallbackHandler } from './handler.ts';

Deno.serve(createCallbackHandler());
