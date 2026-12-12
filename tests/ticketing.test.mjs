import test from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { validateCheckout, validateTier } from '../lib/ticket-validation.mjs';
import { createTicketToken, hashTicketToken, isTicketToken, tokenFromScan, ticketUrl } from '../lib/ticket-tokens.mjs';
import { sendTicketEmail } from '../lib/ticket-email.mjs';
import { handleStripeEvent } from '../lib/stripe-events.mjs';
import { ticketSalesEnabled, stripeIsLive, stripeSecretKey, stripeWebhookSecret, ticketRetentionMonths, eventEndDate } from '../lib/runtime-config.mjs';

const tierId = '6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f';
const orderId = '0b6a7c1d-2e3f-4a5b-8c9d-1e2f3a4b5c6d';
const checkout = { tier_id: tierId, buyer_name: ' Alex  Morgan ', buyer_email: 'Alex@Example.com', attendees: [{ name: 'Alex Morgan', email: 'alex@example.com' }, { name: 'Sam Lee', email: 'SAM@example.com' }], accept_terms: true };

test('checkout validation normalises input and keeps marketing opt-in off unless ticked', () => {
  const { value } = validateCheckout({ ...checkout, price: 1, amount_total: 1 });
  assert.equal(value.buyer_name, 'Alex Morgan');
  assert.equal(value.buyer_email, 'alex@example.com');
  assert.equal(value.attendees[1].email, 'sam@example.com');
  assert.equal(value.marketing_opt_in, false);
  // Client-supplied prices are never passed on: the database sets the price.
  assert.equal('price' in value || 'amount_total' in value, false);
  assert.equal(validateCheckout({ ...checkout, marketing_opt_in: 'on' }).value.marketing_opt_in, false);
  assert.equal(validateCheckout({ ...checkout, marketing_opt_in: true }).value.marketing_opt_in, true);
});

test('checkout validation rejects bad input', () => {
  assert.match(validateCheckout({ ...checkout, accept_terms: false }).error, /ticket terms/);
  assert.match(validateCheckout({ ...checkout, tier_id: 'x' }).error, /ticket type/);
  assert.match(validateCheckout({ ...checkout, attendees: [] }).error, /attendees/);
  assert.match(validateCheckout({ ...checkout, attendees: Array(21).fill(checkout.attendees[0]) }).error, /attendees/);
  assert.match(validateCheckout({ ...checkout, attendees: [{ name: 'A', email: 'nope' }] }).error, /attendee 1/);
  assert.match(validateCheckout({ ...checkout, website: 'spam' }).error, /website/);
  assert.match(validateCheckout({ ...checkout, buyer_name: 'x'.repeat(101) }).error, /name/);
  assert.ok(validateCheckout([]).error);
});

test('tier validation converts prices to cents and checks limits', () => {
  const { value } = validateTier({ name: 'Early Bird', price: '149.50', capacity: '200', active: true, sale_starts_at: '2027-01-01T09:00:00Z', sale_ends_at: '2027-03-01T09:00:00Z' });
  assert.equal(value.price_cents, 14950);
  assert.equal(value.capacity, 200);
  assert.equal(value.currency, 'eur');
  assert.equal(value.active, true);
  assert.match(validateTier({ name: 'X', price: 0.1, capacity: 1 }).error, /price/);
  assert.match(validateTier({ name: 'X', price: 10.555, capacity: 1 }).error, /decimal/);
  assert.match(validateTier({ name: 'X', price: 10, capacity: -1 }).error, /capacity/);
  assert.match(validateTier({ name: 'X', price: 10, capacity: 1, currency: 'usd' }).error, /EUR/);
  assert.match(validateTier({ name: 'X', price: 10, capacity: 1, sale_starts_at: '2027-02-01', sale_ends_at: '2027-01-01' }).error, /after/);
  assert.match(validateTier({ id: 'bad', name: 'X', price: 10, capacity: 1 }).error, /Unknown/);
});

test('ticket tokens are random, hashed, and parsed from scans', () => {
  const token = createTicketToken();
  assert.ok(isTicketToken(token));
  assert.notEqual(token, createTicketToken());
  assert.match(hashTicketToken(token), /^[0-9a-f]{64}$/);
  assert.equal(tokenFromScan(ticketUrl(token, 'https://www.buildeurope.io')), token);
  assert.equal(tokenFromScan(token), token);
  assert.equal(tokenFromScan('https://evil.example/x'), null);
  assert.equal(tokenFromScan('not a token'), null);
  assert.throws(() => hashTicketToken('short'));
});

const env = { RESEND_API_KEY: 'test-key', TICKET_EMAIL_FROM: 'tickets@example.com' };
const event = { origin: 'https://events.example.com', eventName: 'BUILD Europe 2027', eventWhen: 'October 2027', eventWhere: 'Amsterdam', buyerName: 'Pat Buyer' };
const ticket = { id: 'a1b2c3d4-0000-4000-8000-000000000000', attendee_name: 'Sam <Lee>', attendee_email: 'sam@example.com', tier_name: 'Standard', order_id: orderId };

test('ticket email carries a scannable inline QR code and escapes HTML', async () => {
  const token = createTicketToken();
  const logged = [];
  const original = console.log; console.log = (...args) => logged.push(args.join(' '));
  try {
    const result = await sendTicketEmail(ticket, token, event, env, async (url, options) => {
      assert.equal(url, 'https://api.resend.com/emails');
      assert.match(options.headers['Idempotency-Key'], /^build-europe-ticket-a1b2c3d4/);
      const body = JSON.parse(options.body);
      assert.deepEqual(body.to, ['sam@example.com']);
      assert.ok(body.html.includes('cid:ticket-qr'));
      assert.ok(body.html.includes('Sam &lt;Lee&gt;'));
      assert.ok(body.text.includes('Pat Buyer booked this ticket for you'));
      assert.ok(body.text.includes('/privacy'));
      const [attachment] = body.attachments;
      assert.equal(attachment.content_id, 'ticket-qr');
      const png = PNG.sync.read(Buffer.from(attachment.content, 'base64'));
      const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
      assert.equal(decoded.data, `https://events.example.com/t/${token}`);
      return new Response(null, { status: 200 });
    });
    assert.equal(result, 'sent');
  } finally { console.log = original; }
  assert.equal(logged.some(line => line.includes(token)), false);
});

test('ticket email reports configuration and provider failures', async () => {
  const token = createTicketToken();
  assert.equal(await sendTicketEmail(ticket, token, event, {}, () => { throw new Error('no'); }), 'not-configured');
  assert.equal(await sendTicketEmail(ticket, token, event, env, async () => new Response(null, { status: 500 })), 'failed');
  assert.equal(await sendTicketEmail(ticket, token, event, env, async () => { throw new Error('down'); }), 'failed');
});

function fakeDeps({ emailStatus = 'sent' } = {}) {
  const calls = [];
  return { calls, deps: {
    markOrderPaid: async (...args) => { calls.push(['paid', ...args]); return [{ id: 't1' }, { id: 't2' }]; },
    issueTicket: async (id, hash) => { calls.push(['issue', id, hash]); return { ...ticket, id }; },
    markEmailed: async (id) => { calls.push(['emailed', id]); },
    sendTicketEmail: async (issued, token) => { calls.push(['email', issued.id, token]); return emailStatus; },
    closeOrder: async (...args) => { calls.push(['close', ...args]); },
    refundOrder: async (...args) => { calls.push(['refund', ...args]); },
  } };
}
const session = (extra = {}) => ({ id: 'cs_test_123', payment_status: 'paid', amount_total: 29900, payment_intent: 'pi_123', metadata: { order_id: orderId }, ...extra });

test('a signed checkout.session.completed event issues and emails every ticket', async () => {
  const stripe = new Stripe('sk_test_123');
  const secret = 'whsec_test_secret';
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'checkout.session.completed', data: { object: session() } });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const verified = stripe.webhooks.constructEvent(payload, header, secret);
  const { calls, deps } = fakeDeps();
  assert.equal(await handleStripeEvent(verified, deps), 'fulfilled');
  assert.deepEqual(calls[0], ['paid', orderId, 'cs_test_123', 'pi_123', 29900]);
  assert.equal(calls.filter(call => call[0] === 'emailed').length, 2);
  // Each ticket gets its own token, and only the hash goes to the database.
  const issued = calls.filter(call => call[0] === 'issue');
  const emailed = calls.filter(call => call[0] === 'email');
  assert.notEqual(emailed[0][2], emailed[1][2]);
  assert.equal(issued[0][2], hashTicketToken(emailed[0][2]));
  // A forged signature is rejected before any handling.
  assert.throws(() => stripe.webhooks.constructEvent(payload, header, 'whsec_other'));
  assert.throws(() => stripe.webhooks.constructEvent(payload.replace('29900', '1'), header, secret));
});

test('webhook handling covers async payments, expiry, refunds and email failures', async () => {
  let { calls, deps } = fakeDeps();
  assert.equal(await handleStripeEvent({ type: 'checkout.session.completed', data: { object: session({ payment_status: 'unpaid' }) } }, deps), 'awaiting-payment');
  assert.equal(calls.length, 0);
  assert.equal(await handleStripeEvent({ type: 'checkout.session.async_payment_succeeded', data: { object: session() } }, deps), 'fulfilled');
  assert.equal(await handleStripeEvent({ type: 'checkout.session.expired', data: { object: session() } }, deps), 'expired');
  assert.deepEqual(calls.at(-1), ['close', 'cs_test_123', 'expired']);
  assert.equal(await handleStripeEvent({ type: 'checkout.session.async_payment_failed', data: { object: session() } }, deps), 'cancelled');
  assert.equal(await handleStripeEvent({ type: 'charge.refunded', data: { object: { refunded: false, payment_intent: 'pi_123' } } }, deps), 'partial-refund-ignored');
  assert.equal(await handleStripeEvent({ type: 'charge.refunded', data: { object: { refunded: true, payment_intent: 'pi_123' } } }, deps), 'refunded');
  assert.equal(await handleStripeEvent({ type: 'customer.created', data: { object: {} } }, deps), 'ignored');
  await assert.rejects(handleStripeEvent({ type: 'checkout.session.completed', data: { object: session({ metadata: {}, client_reference_id: null }) } }, deps), /ORDER_REFERENCE_MISSING/);
  ({ calls, deps } = fakeDeps({ emailStatus: 'failed' }));
  await assert.rejects(handleStripeEvent({ type: 'checkout.session.completed', data: { object: session() } }, deps), /EMAIL_FAILED/);
  assert.equal(calls.filter(call => call[0] === 'emailed').length, 0);
});

test('ticketing settings default to hidden and validate secrets', () => {
  assert.equal(ticketSalesEnabled({}), false);
  assert.equal(ticketSalesEnabled({ TICKET_SALES_ENABLED: 'yes' }), false);
  assert.equal(ticketSalesEnabled({ TICKET_SALES_ENABLED: ' TRUE ' }), true);
  assert.equal(stripeIsLive({ STRIPE_SECRET_KEY: 'sk_live_abc' }), true);
  assert.equal(stripeIsLive({ STRIPE_SECRET_KEY: 'sk_test_abc' }), false);
  assert.throws(() => stripeSecretKey({}), /Stripe secret key/);
  assert.throws(() => stripeWebhookSecret({ STRIPE_WEBHOOK_SECRET: 'abc' }), /signing secret/);
  assert.equal(ticketRetentionMonths({}), 12);
  assert.equal(ticketRetentionMonths({ TICKET_RETENTION_MONTHS: '999' }), 12);
  assert.equal(eventEndDate({ EVENT_END_DATE: '2027-10-15' }), '2027-10-15');
  assert.equal(eventEndDate({ EVENT_END_DATE: 'October' }), null);
});
