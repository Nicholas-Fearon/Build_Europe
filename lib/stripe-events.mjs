import { createTicketToken, hashTicketToken } from './ticket-tokens.mjs';
import { isUuid } from './ticket-validation.mjs';

export class FulfilmentError extends Error {
  constructor(code) { super(code); this.name = 'FulfilmentError'; this.code = code; }
}

/**
 * Issues a fresh QR token for each ticket and emails it. Re-running is safe: tickets already
 * emailed are skipped by the database, and a re-issued token replaces an undelivered one.
 * Returns the number of tickets emailed; throws if any email could not be sent so Stripe retries.
 */
export async function issueAndEmailTickets(tickets, deps) {
  let sent = 0, failed = 0;
  for (const ticket of tickets) {
    const token = createTicketToken();
    const hash = hashTicketToken(token);
    const issued = await deps.issueTicket(ticket.id, hash);
    const status = await deps.sendTicketEmail(issued, token).catch(() => 'failed');
    if (status === 'sent') { await deps.markEmailed(ticket.id, hash); sent++; } else failed++;
  }
  if (failed) throw new FulfilmentError('EMAIL_FAILED');
  return sent;
}

/**
 * Applies a verified Stripe event. Orders are only marked paid here, never from the browser.
 * @returns {Promise<string>} a short outcome label for logging (no personal data).
 */
export async function handleStripeEvent(event, deps) {
  const object = event?.data?.object;
  switch (event?.type) {
    case 'checkout.session.completed':
      if (object.payment_status !== 'paid' && object.payment_status !== 'no_payment_required') return 'awaiting-payment';
      return fulfil(object, deps);
    case 'checkout.session.async_payment_succeeded':
      return fulfil(object, deps);
    case 'checkout.session.async_payment_failed':
      await deps.closeOrder(object.id, 'cancelled');
      return 'cancelled';
    case 'checkout.session.expired':
      await deps.closeOrder(object.id, 'expired');
      return 'expired';
    case 'charge.refunded': {
      // Only a full refund voids the order's tickets; partial refunds are handled manually.
      const paymentIntent = typeof object.payment_intent === 'string' ? object.payment_intent : object.payment_intent?.id;
      if (!object.refunded || !paymentIntent) return 'partial-refund-ignored';
      await deps.refundOrder(paymentIntent);
      return 'refunded';
    }
    default:
      return 'ignored';
  }
}

async function fulfil(session, deps) {
  const orderId = session.metadata?.order_id || session.client_reference_id;
  if (!isUuid(orderId)) throw new FulfilmentError('ORDER_REFERENCE_MISSING');
  const paymentIntent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null;
  const tickets = await deps.markOrderPaid(orderId, session.id, paymentIntent, session.amount_total);
  await issueAndEmailTickets(tickets, deps);
  return 'fulfilled';
}
