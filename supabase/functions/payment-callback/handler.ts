/**
 * Razorpay payment-link callback bridge — HTTPS -> app deep link.
 *
 * Why this exists: Razorpay only accepts a fully-qualified http(s) callback
 * URL for Payment Links, so `radius://payment/callback` is rejected at link
 * creation ("callback_url: URL should be sent in callback_url field"). Razorpay
 * redirects the customer's browser here with the signed result in the query
 * string; this page hands those exact parameters to the app's own scheme.
 *
 * This is a stateless hop, not a verifier:
 *   - only the five documented razorpay_* parameters are forwarded;
 *   - nothing is parsed into a session, stored, or logged;
 *   - the app's server verifies the HMAC and then re-checks the capture with
 *     Razorpay, so a tampered link can only produce a rejected confirmation.
 *
 * Runtime-agnostic on purpose: handler.test.mjs exercises it under `node --test`.
 */

export const APP_SCHEME = 'radius';

/** Documented Razorpay payment-link callback parameters, in forwarding order. */
export const CALLBACK_PARAMS = [
  'razorpay_payment_id',
  'razorpay_payment_link_id',
  'razorpay_payment_link_reference_id',
  'razorpay_payment_link_status',
  'razorpay_signature',
] as const;

const HTML_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  // Inline script (the redirect) and inline style only; no external resources.
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
};

/**
 * Builds `radius://payment/callback?...` from the gateway's query string.
 * Unknown parameters are dropped, so this can never become an open redirect.
 */
export function buildDeepLink(search: string, scheme = APP_SCHEME): string {
  const incoming = new URLSearchParams(search);
  const forwarded = new URLSearchParams();
  for (const key of CALLBACK_PARAMS) {
    const value = incoming.get(key);
    if (value) forwarded.set(key, value);
  }
  const query = forwarded.toString();
  return `${scheme}://payment/callback${query ? `?${query}` : ''}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderCallbackPage(deepLink: string, search: string): string {
  const hasResult = CALLBACK_PARAMS.some((key) =>
    new URLSearchParams(search).get(key)
  );

  const href = escapeHtml(deepLink);
  // JSON.stringify escapes quotes; \u003c keeps a value from closing <script>.
  const jsTarget = JSON.stringify(deepLink).replace(/</g, '\\u003c');

  const headline = hasResult ? 'Payment received' : 'Return to RADIUS';
  const detail = hasResult
    ? 'Razorpay has finished. Return to RADIUS to see the verified status of this order — the app confirms the capture with Razorpay before anything is marked paid.'
    : 'No payment details were returned. You can close this page and check the order in RADIUS.';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(headline)} · RADIUS</title>
<meta http-equiv="refresh" content="0;url=${href}">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
         background: #080808; color: #f5f2ec;
         font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Manrope, sans-serif; }
  main { max-width: 22rem; padding: 2rem 1.5rem; text-align: center; }
  h1 { font-size: 1.25rem; letter-spacing: 0.02em; margin: 0 0 0.75rem; }
  p { color: #b8b2a7; margin: 0 0 1.75rem; }
  a { display: inline-block; padding: 0.85rem 1.5rem; border-radius: 999px;
      background: #f5f2ec; color: #080808; font-weight: 600; text-decoration: none; }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(headline)}</h1>
  <p>${escapeHtml(detail)}</p>
  <a href="${href}">Open RADIUS</a>
</main>
<script>location.replace(${jsTarget});</script>
</body>
</html>
`;
}

export interface CallbackHandlerOptions {
  scheme?: string;
}

export function createCallbackHandler(options: CallbackHandlerOptions = {}) {
  return function handleCallback(request: Request): Response {
    if (request.method !== 'GET') {
      return new Response('Use GET', {
        status: 405,
        headers: { Allow: 'GET', 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    // Razorpay appends the signed result to the callback URL's query string.
    const search = new URL(request.url).search;
    const deepLink = buildDeepLink(search, options.scheme);

    return new Response(renderCallbackPage(deepLink, search), {
      status: 200,
      headers: HTML_HEADERS,
    });
  };
}
