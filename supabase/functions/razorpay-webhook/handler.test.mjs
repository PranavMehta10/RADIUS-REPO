import assert from 'node:assert/strict';
import test from 'node:test';

import { createWebhookHandler, resolveApiKey } from './handler.ts';

const ENDPOINT = 'https://vjllbcvcrcakvsjfzzaz.supabase.co/rest/v1/rpc/razorpay_webhook';
const FUNCTION_URL = 'https://vjllbcvcrcakvsjfzzaz.supabase.co/functions/v1/razorpay-webhook';
const SIGNATURE = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';

/** Records every upstream call so the forwarded request can be inspected. */
function upstream(response) {
  const calls = [];
  const fetchImpl = async (input, init) => {
    calls.push({ input, init });
    if (response instanceof Error) throw response;
    return response;
  };
  return { calls, fetchImpl };
}

function handler(fetchImpl, overrides = {}) {
  return createWebhookHandler({
    supabaseUrl: 'https://vjllbcvcrcakvsjfzzaz.supabase.co',
    apiKey: 'sb_publishable_test',
    fetchImpl,
    log: () => {},
    ...overrides,
  });
}

function post(body, signature = SIGNATURE) {
  const headers = signature === null ? {} : { 'x-razorpay-signature': signature };
  return new Request(FUNCTION_URL, { method: 'POST', headers, body });
}

function okUpstream() {
  return new Response(JSON.stringify({ event: 'payment.captured', outcome: 'paid' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

test('forwards the exact raw body Razorpay signed', async () => {
  const raw =
    '{"event":"payment.captured", "payload":{"payment":{"entity":' +
    '{"notes":{"label":"Café ₹1,000 — ‘test’"}}}}}\n';
  const { calls, fetchImpl } = upstream(okUpstream());

  const response = await handler(fetchImpl)(post(raw));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input, ENDPOINT, 'must call the PostgREST RPC, not the table API');

  const forwarded = JSON.parse(calls[0].init.body);
  assert.equal(forwarded.p_body, raw, 'the body must be forwarded unchanged, byte for byte');
  assert.equal(forwarded.p_signature, SIGNATURE);
  assert.equal(calls[0].init.headers.apikey, 'sb_publishable_test');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sb_publishable_test');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.method, 'POST');
});

test('preserves the signature header verbatim, including its case', async () => {
  const mixedCase = 'A1B2c3D4E5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const { calls, fetchImpl } = upstream(okUpstream());

  await handler(fetchImpl)(post('{"event":"payment.captured"}', mixedCase));

  assert.equal(calls[0].init.body.includes(mixedCase), true);
  assert.equal(JSON.parse(calls[0].init.body).p_signature, mixedCase);
});

test('rejects anything that is not a POST', async () => {
  const { calls, fetchImpl } = upstream(okUpstream());
  const response = await handler(fetchImpl)(
    new Request(FUNCTION_URL, { method: 'GET' }),
  );

  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'POST');
  assert.equal(calls.length, 0);
});

test('rejects a request with no signature before calling Postgres', async () => {
  const { calls, fetchImpl } = upstream(okUpstream());
  const response = await handler(fetchImpl)(post('{"event":"payment.captured"}', null));

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Missing signature' });
  assert.equal(calls.length, 0);
});

test('rejects an empty body before calling Postgres', async () => {
  const { calls, fetchImpl } = upstream(okUpstream());
  const response = await handler(fetchImpl)(post(''));

  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test('fails closed when the platform injected no URL or key', async () => {
  const { calls, fetchImpl } = upstream(okUpstream());

  for (const overrides of [{ apiKey: '' }, { supabaseUrl: '' }]) {
    const response = await handler(fetchImpl, overrides)(post('{"event":"payment.captured"}'));
    assert.equal(response.status, 500, 'a misconfigured receiver must ask the gateway to retry');
    assert.deepEqual(await response.json(), { error: 'Webhook receiver is not configured' });
  }
  assert.equal(calls.length, 0);
});

test('a rejected signature upstream becomes a 400 with the reason, not a silent 200', async () => {
  const rejection = new Response(
    JSON.stringify({ code: 'P0001', message: 'Invalid webhook signature' }),
    { status: 400, headers: { 'content-type': 'application/json' } },
  );
  const response = await handler(upstream(rejection).fetchImpl)(
    post('{"event":"payment.captured"}'),
  );

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    code: 'P0001',
    message: 'Invalid webhook signature',
  });
});

test('a recorded rejected signature is answered 400, never a silent 200', async () => {
  // 20261122000700 returns the rejection as JSON so the payment_events audit
  // row survives. The bridge must still fail the delivery.
  const rejection = new Response(
    JSON.stringify({
      event: 'invalid_signature',
      outcome: 'rejected_signature',
      audit_id: '0b0e9d7c-3f2a-4c1e-9a4b-6f1d2c3b4a59',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
  const response = await handler(upstream(rejection).fetchImpl)(
    post('{"event":"payment.captured"}'),
  );

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Invalid webhook signature' });
});

test('an upstream outage becomes a retryable 502 instead of a lost event', async () => {
  const serverError = new Response('upstream exploded', { status: 503 });
  const fromServer = await handler(upstream(serverError).fetchImpl)(
    post('{"event":"payment.captured"}'),
  );
  assert.equal(fromServer.status, 502);
  assert.deepEqual(await fromServer.json(), { error: 'Webhook could not be processed' });

  const unreachable = await handler(upstream(new Error('connect ECONNREFUSED')).fetchImpl)(
    post('{"event":"payment.captured"}'),
  );
  assert.equal(unreachable.status, 502);
  assert.deepEqual(await unreachable.json(), { error: 'Verification service unreachable' });
});

test('a non-JSON upstream error body is summarised instead of crashing', async () => {
  const html = new Response('<html>bad gateway</html>', { status: 400 });
  const response = await handler(upstream(html).fetchImpl)(post('{"event":"payment.captured"}'));

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { raw: '<html>bad gateway</html>' });
});

test('resolves the API key from the current injected variables, then the legacy ones', () => {
  const read = (values) => (name) => values[name];

  assert.equal(
    resolveApiKey(
      read({
        SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'sb_publishable_dictionary' }),
        SUPABASE_ANON_KEY: 'legacy-anon',
      }),
    ),
    'sb_publishable_dictionary',
    'the named publishable dictionary is the documented default',
  );

  assert.equal(
    resolveApiKey(
      read({ SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ primary: 'sb_publishable_named' }) }),
    ),
    'sb_publishable_named',
    'a project can rename its default key',
  );

  assert.equal(
    resolveApiKey(
      read({ SUPABASE_PUBLISHABLE_KEYS: '{not json', SUPABASE_ANON_KEY: 'legacy-anon' }),
    ),
    'legacy-anon',
    'a malformed dictionary must not break the receiver',
  );

  assert.equal(
    resolveApiKey(read({ SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_single' })),
    'sb_publishable_single',
  );
  assert.equal(resolveApiKey(read({ SUPABASE_ANON_KEY: 'legacy-anon' })), 'legacy-anon');
  assert.equal(
    resolveApiKey(read({ SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: '   ' }) })),
    '',
    'a blank key counts as missing',
  );
  assert.equal(resolveApiKey(read({})), '');
});
