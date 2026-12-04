/**
 * Razorpay webhook bridge — request logic, runtime-agnostic.
 *
 * Razorpay can only POST a raw JSON body and cannot send custom headers, while
 * PostgREST needs an `apikey` header and named RPC arguments. This module is
 * the thinnest possible bridge:
 *
 *   raw body  ->  { p_body, p_signature }  ->  public.razorpay_webhook
 *
 * It holds NO secrets and verifies NOTHING: the HMAC is checked inside Postgres
 * against `razorpay_webhook_secret` (Vault), and only that function can move an
 * order to paid. Nothing here trusts the payload.
 *
 * Keeping this free of `Deno.*` lets the same code run under `node --test`
 * (see handler.test.mjs), which is how the raw-body and signature-header
 * forwarding are actually verified. `index.ts` only wires Deno.serve.
 */

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface WebhookHandlerOptions {
  /** Project API URL, e.g. https://<ref>.supabase.co */
  supabaseUrl: string;
  /**
   * Publishable (anon) API key used for the PostgREST call. The RPC is granted
   * to `anon`; its credential is the webhook signature, not this key.
   */
  apiKey: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  log?: (message: string) => void;
}

const RPC_PATH = '/rest/v1/rpc/razorpay_webhook';
const SUMMARY_LIMIT = 200;

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/**
 * Picks the API key the platform actually injects.
 *
 * Supabase now injects `SUPABASE_PUBLISHABLE_KEYS` (a named JSON dictionary)
 * and only keeps `SUPABASE_ANON_KEY` for legacy projects. Reading only the
 * legacy variable would make this function answer 500 on a project that has
 * migrated to publishable keys, so try the documented order and fall back.
 */
export function resolveApiKey(
  read: (name: string) => string | undefined,
): string {
  const dictionary = read('SUPABASE_PUBLISHABLE_KEYS');
  if (dictionary) {
    try {
      const parsed = JSON.parse(dictionary) as Record<string, unknown>;
      const preferred = parsed.default ??
        Object.values(parsed).find((value) => typeof value === 'string');
      if (typeof preferred === 'string' && preferred.trim()) {
        return preferred.trim();
      }
    } catch {
      // Fall through to the single-key variables below.
    }
  }

  for (const name of ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY']) {
    const value = read(name);
    if (value && value.trim()) return value.trim();
  }

  return '';
}

function isRejectedSignature(payload: unknown): boolean {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    (payload as Record<string, unknown>).outcome === 'rejected_signature'
  );
}

export function createWebhookHandler(options: WebhookHandlerOptions) {
  const fetchImpl: FetchLike =
    options.fetchImpl ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 10_000;
  const log = options.log ?? ((message: string) => console.log(message));
  const endpoint = `${options.supabaseUrl.replace(/\/+$/, '')}${RPC_PATH}`;

  return async function handleWebhook(request: Request): Promise<Response> {
    if (request.method !== 'POST') {
      return json(405, { error: 'Use POST' }, { Allow: 'POST' });
    }

    if (!options.supabaseUrl || !options.apiKey) {
      // Missing platform configuration is our problem, not the gateway's: a 500
      // makes Razorpay retry instead of dropping the event.
      log('razorpay-webhook: SUPABASE_URL / API key not set');
      return json(500, { error: 'Webhook receiver is not configured' });
    }

    // Never trim or rewrite the signature: it is compared byte-for-byte.
    const signature = request.headers.get('x-razorpay-signature') ?? '';
    if (!signature.trim()) {
      return json(400, { error: 'Missing signature' });
    }

    // Read the exact bytes Razorpay signed. The string is forwarded unchanged;
    // it is never parsed, re-serialized or normalized in transit.
    const rawBody = await request.text();
    if (!rawBody) {
      return json(400, { error: 'Empty body' });
    }

    let upstream: Response;
    try {
      upstream = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // supabase-js sends both; the gateway accepts a publishable key in
          // `apikey`, and `Authorization` keeps the legacy path working too.
          apikey: options.apiKey,
          Authorization: `Bearer ${options.apiKey}`,
        },
        // JSON-encoding the string preserves every character of the raw body,
        // so the HMAC computed in Postgres covers what Razorpay signed.
        body: JSON.stringify({ p_body: rawBody, p_signature: signature }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      log(
        `razorpay-webhook: upstream unreachable (${
          (error as Error)?.message ?? 'unknown error'
        })`,
      );
      return json(502, { error: 'Verification service unreachable' });
    }

    const text = await upstream.text();
    let payload: unknown = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = { raw: text.slice(0, SUMMARY_LIMIT) };
    }

    // Log the outcome only: the payload can contain customer contact details.
    log(
      `razorpay-webhook ${upstream.status} ${
        JSON.stringify(payload)?.slice(0, SUMMARY_LIMIT) ?? ''
      }`,
    );

    // A rejected signature is reported by Postgres as an outcome (not an
    // exception) so its audit row is not rolled back. Turn it back into a
    // failed delivery: Razorpay then flags it and retries, which recovers an
    // event once a rotated secret is corrected.
    if (upstream.ok && isRejectedSignature(payload)) {
      return json(400, { error: 'Invalid webhook signature' });
    }
    if (upstream.ok) {
      return json(200, { received: true });
    }
    if (upstream.status === 400) {
      // A bad signature or an unconfigured secret must not be retried forever.
      return json(400, payload ?? { error: 'Rejected' });
    }
    return json(502, { error: 'Webhook could not be processed' });
  };
}
