import { NextResponse } from 'next/server';
import { validateCheckout } from '@/lib/ticket-validation.mjs';
import { stripeIsLive, ticketSalesEnabled, trustedOrigin } from '@/lib/runtime-config.mjs';
import { consumeLimit, readJson } from '@/lib/request-guards';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { isAdmin } from '@/lib/admin';
import { appOrigin, attachCheckoutSession, cancelReservation, reserveTickets, stripe, ticketingAvailable } from '@/lib/tickets';
export const runtime = 'nodejs';

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const reservationErrors: Record<string, string> = {
  TIER_UNAVAILABLE: 'That ticket type is no longer available.',
  SALE_CLOSED: 'Sales for that ticket type are not open right now.',
  QUANTITY_INVALID: 'Please choose a valid number of tickets for that ticket type.',
  SOLD_OUT: 'Sorry, there are not enough tickets left of that type.',
};

export async function POST(request: Request) {
  let stage = 'ORIGIN';
  let orderId: string | null = null;
  try {
    // While sales are hidden, only signed-in organisers can preview checkout, and only in Stripe test mode.
    const live = ticketSalesEnabled();
    if (!live && (!(await isAdmin()) || stripeIsLive())) return json({ error: 'Not found.' }, 404);
    if (!trustedOrigin(request)) return json({ error: 'Please book from the BUILD Europe website.' }, 403);
    if (!ticketingAvailable()) return json({ error: 'Ticket sales are not available right now.' }, 503);
    stage = 'VALIDATION';
    let body;
    try { body = await readJson(request, 24000); } catch { return json({ error: 'Please send valid order details within the size limit.' }, 400); }
    const result = validateCheckout(body);
    if (result.error || !result.value) return json({ error: result.error }, 400);
    stage = 'RATE_LIMIT';
    if (!await consumeLimit(request, 'checkout', 10, 600)) return json({ error: 'Too many checkout attempts. Please try again in ten minutes.' }, 429);
    stage = 'STORAGE';
    let reservation;
    try { reservation = await reserveTickets(result.value); }
    catch (error) {
      const message = reservationErrors[(error as Error).message];
      if (message) return json({ error: message }, 409);
      throw error;
    }
    orderId = reservation.order_id;
    stage = 'PAYMENT';
    const origin = appOrigin(request);
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      client_reference_id: reservation.order_id,
      customer_email: result.value.buyer_email,
      line_items: [{ quantity: reservation.quantity, price_data: { currency: reservation.currency, unit_amount: reservation.unit_amount, product_data: { name: `BUILD Europe 2027 — ${reservation.tier_name}` } } }],
      metadata: { order_id: reservation.order_id },
      payment_intent_data: { metadata: { order_id: reservation.order_id } },
      // Stripe's minimum session lifetime; the database reservation lasts five minutes longer.
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      success_url: `${origin}/tickets/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/tickets?cancelled=1`,
    }, { idempotencyKey: `checkout-${reservation.order_id}` });
    await attachCheckoutSession(reservation.order_id, session.id);
    if (!session.url) throw new Error('Checkout URL missing');
    return json({ url: session.url }, 201);
  } catch (error) {
    if (orderId) await cancelReservation(orderId).catch(() => undefined);
    const reference = reportFailure('CHECKOUT', stage, error);
    return json({ error: 'We could not start checkout. Please try again shortly.', reference }, 503);
  }
}
