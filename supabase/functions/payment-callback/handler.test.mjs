import assert from 'node:assert/strict';
import test from 'node:test';

import { parsePaymentCallback } from '../../../src/lib/paymentModel.ts';
import {
  buildDeepLink,
  CALLBACK_PARAMS,
  createCallbackHandler,
  escapeHtml,
  renderCallbackPage,
} from './handler.ts';

const FUNCTION_URL = 'https://vjllbcvcrcakvsjfzzaz.supabase.co/functions/v1/payment-callback';

/** A realistic signed return from a Razorpay payment link. */
const RAZORPAY_QUERY =
  '?razorpay_payment_id=pay_ABC123&razorpay_payment_link_id=plink_1' +
  '&razorpay_payment_link_reference_id=FD-1A2B3C4D-1&razorpay_payment_link_status=paid' +
  '&razorpay_signature=9f86d081884c7d659a2feaa0c55ad015';

function deepLinkFor(query) {
  const link = buildDeepLink(query);
  return { link, params: new URLSearchParams(link.slice(link.indexOf('?') + 1)) };
}

test('turns the HTTPS callback into the app deep link the client parses', () => {
  const { link, params } = deepLinkFor(RAZORPAY_QUERY);

  assert.match(link, /^radius:\/\/payment\/callback\?/);
  assert.deepEqual([...params.keys()], [...CALLBACK_PARAMS]);
  assert.equal(params.get('razorpay_payment_id'), 'pay_ABC123');
  assert.equal(params.get('razorpay_payment_link_reference_id'), 'FD-1A2B3C4D-1');
  assert.equal(params.get('razorpay_signature'), '9f86d081884c7d659a2feaa0c55ad015');

  // The contract that matters: the shipped client parser accepts it unchanged.
  assert.deepEqual(parsePaymentCallback(link), {
    paymentId: 'pay_ABC123',
    signature: '9f86d081884c7d659a2feaa0c55ad015',
    linkId: 'plink_1',
    linkReference: 'FD-1A2B3C4D-1',
    linkStatus: 'paid',
  });
});

test('forwards only documented Razorpay parameters and drops everything else', () => {
  const { link } = deepLinkFor(
    '?razorpay_payment_id=pay_1&next=https%3A%2F%2Fevil.test%2Fsteal&utm_source=x' +
      '&razorpay_signature=ab',
  );

  assert.ok(!link.includes('evil.test'), 'a callback must not become an open redirect');
  assert.ok(!link.includes('utm_source'));
  assert.equal(buildDeepLink(''), 'radius://payment/callback');
  assert.equal(buildDeepLink('?'), 'radius://payment/callback');
});

test('encodes parameter values so they survive the extra hop', () => {
  const { params } = deepLinkFor(
    '?razorpay_payment_link_reference_id=FD%2F1+2&razorpay_signature=ab%2Bcd',
  );

  assert.equal(params.get('razorpay_payment_link_reference_id'), 'FD/1 2');
  assert.equal(params.get('razorpay_signature'), 'ab+cd');
});

test('escapes HTML so a crafted callback cannot inject markup', () => {
  assert.equal(escapeHtml('<b>&"\'</b>'), '&lt;b&gt;&amp;&quot;&#39;&lt;/b&gt;');

  const { link } = deepLinkFor(
    '?razorpay_payment_id=%22%3E%3C%2Fscript%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E',
  );
  const page = renderCallbackPage(link, '?razorpay_payment_id=x');

  assert.ok(!page.includes('</script><script>alert'), 'markup must never reach the page raw');
  assert.ok(!page.includes('alert(1)'), 'the value is percent-encoded on the way through');
  assert.ok(page.includes('http-equiv="refresh"'), 'the page must still redirect');
});

test('renders a usable page when Razorpay returned nothing', () => {
  const page = renderCallbackPage(buildDeepLink(''), '');
  assert.ok(page.includes('No payment details'));
  assert.ok(page.includes('radius://payment/callback'));
});

test('serves a GET redirect page with no-store headers', async () => {
  const response = await createCallbackHandler()(new Request(`${FUNCTION_URL}${RAZORPAY_QUERY}`));

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');

  const page = await response.text();
  assert.ok(page.includes('radius://payment/callback?'));
  assert.ok(page.includes('razorpay_signature=9f86d081884c7d659a2feaa0c55ad015'));
});

test('refuses anything but a GET', async () => {
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const response = await createCallbackHandler()(
      new Request(FUNCTION_URL, { method, body: method === 'POST' ? '{}' : undefined }),
    );
    assert.equal(response.status, 405, `${method} must not be accepted`);
    assert.equal(response.headers.get('allow'), 'GET');
  }
});
