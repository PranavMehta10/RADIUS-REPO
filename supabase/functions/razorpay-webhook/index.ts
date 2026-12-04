/**
 * Razorpay webhook endpoint.
 *
 *   POST /functions/v1/razorpay-webhook
 *   header: x-razorpay-signature
 *   body:   the raw Razorpay webhook JSON
 *
 * Deploy to STAGING only (JWT verification is disabled in supabase/config.toml,
 * because Razorpay cannot send an Authorization header):
 *
 *   npx supabase@latest functions deploy razorpay-webhook \
 *     --project-ref vjllbcvcrcakvsjfzzaz
 *
 * The request logic lives in handler.ts and is covered by handler.test.mjs.
 * This file only supplies platform configuration.
 */

import { createWebhookHandler, resolveApiKey } from './handler.ts';

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').trim();
const API_KEY = resolveApiKey((name) => Deno.env.get(name));

Deno.serve(
  createWebhookHandler({
    supabaseUrl: SUPABASE_URL,
    apiKey: API_KEY,
  }),
);
