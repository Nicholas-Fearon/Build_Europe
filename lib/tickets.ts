import 'server-only';
import Stripe from 'stripe';
import { conference } from './seo';
import { serviceClient } from './supabase/server';
import { siteOrigin, storageMode, stripeSecretKey } from './runtime-config.mjs';
import { sendTicketEmail } from './ticket-email.mjs';

export type PublicTier = { id: string; name: string; description: string; price_cents: number; currency: string; max_per_order: number; sale_starts_at: string | null; sale_ends_at: string | null; remaining: number };
export type AdminTier = PublicTier & { capacity: number; active: boolean; sort_order: number; created_at: string; issued: number; reserved: number; checked_in: number; revenue_cents: number };
export type AdminTicket = { id: string; created_at: string; attendee_name: string; attendee_email: string; status: 'reserved' | 'issued' | 'void'; checked_in_at: string | null; emailed_at: string | null; tier_name: string; order_id: string; order_status: string; buyer_name: string; buyer_email: string; marketing_opt_in: boolean };
export type AdminTicketPage = { records: AdminTicket[]; total: number; page: number; pages: number };
export type IssuedTicket = { id: string; attendee_name: string; attendee_email: string; tier_name: string; order_id: string };

/** Ticketing needs the hosted database; local JSONL storage is not supported. */
export function ticketingAvailable() {
  try { return storageMode() === 'supabase' && !!serviceClient(); } catch { return false; }
}

let stripeClient: Stripe | null = null;
export function stripe() {
  stripeClient ??= new Stripe(stripeSecretKey(), { maxNetworkRetries: 2, timeout: 15000, appInfo: { name: 'BUILD Europe tickets' } });
  return stripeClient;
}

/** Request-independent site origin for links in emails and Stripe redirects. */
export function appOrigin(request?: Request) {
  return siteOrigin() || (request ? new URL(request.url).origin : 'http://127.0.0.1:3000');
}

export function eventDetails(origin: string) {
  const confirmed = /^\d{4}-\d{2}-\d{2}$/.test(conference.startDate);
  const when = confirmed
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'Europe/Amsterdam' }).format(new Date(conference.startDate))
    : `${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${conference.startDate}-01`))} (exact date to be confirmed by email)`;
  const where = conference.venueName ? `${conference.venueName}, ${conference.city}` : `${conference.city}, Netherlands (venue to be confirmed by email)`;
  return { origin, eventName: conference.name, eventWhen: when, eventWhere: where };
}

function dbError(error: { code?: string; message?: string } | null, fallback: string) {
  const known = error?.message && /^[A-Z_]{3,40}$/.test(error.message) ? error.message : fallback;
  return Object.assign(new Error(known), { code: known });
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await serviceClient().rpc(name, args);
  if (error) throw dbError(error, 'DATABASE_ERROR');
  return data as T;
}

export const getPublicTiers = () => rpc<PublicTier[]>('public_ticket_tiers');
export const getAdminTiers = () => rpc<AdminTier[]>('admin_ticket_tiers');
export const getAdminTickets = (search: string, page: number) => rpc<AdminTicketPage>('admin_tickets_page', { p_search: search, p_page: page, p_page_size: 25 });

export type Reservation = { order_id: string; tier_name: string; unit_amount: number; currency: string; quantity: number; amount_total: number };
export function reserveTickets(input: { tier_id: string; buyer_name: string; buyer_email: string; marketing_opt_in: boolean; attendees: { name: string; email: string }[] }) {
  return rpc<Reservation>('reserve_tickets', { p_tier_id: input.tier_id, p_buyer_name: input.buyer_name, p_buyer_email: input.buyer_email, p_marketing: input.marketing_opt_in, p_attendees: input.attendees });
}
export async function attachCheckoutSession(orderId: string, sessionId: string) {
  const { error } = await serviceClient().from('ticket_orders').update({ stripe_checkout_session_id: sessionId }).eq('id', orderId).eq('status', 'pending');
  if (error) throw dbError(error, 'DATABASE_ERROR');
}
export async function cancelReservation(orderId: string) {
  const client = serviceClient();
  await client.from('ticket_orders').update({ status: 'cancelled' }).eq('id', orderId).eq('status', 'pending');
  await client.from('tickets').update({ status: 'void' }).eq('order_id', orderId).eq('status', 'reserved');
}

export async function orderSummaryForSession(sessionId: string) {
  const { data, error } = await serviceClient().from('ticket_orders').select('id,status,quantity,amount_total_cents,currency,ticket_tiers(name)').eq('stripe_checkout_session_id', sessionId).maybeSingle();
  if (error) throw dbError(error, 'DATABASE_ERROR');
  if (!data) return null;
  const tier = data.ticket_tiers as unknown as { name: string } | null;
  return { id: data.id as string, status: data.status as string, quantity: data.quantity as number, amount_total_cents: data.amount_total_cents as number, currency: data.currency as string, tier_name: tier?.name || 'Ticket' };
}

/** Dependencies for lib/stripe-events.mjs, bound to the database, Resend and the site origin. */
export function fulfilmentDeps(origin: string) {
  const event = eventDetails(origin);
  const buyers = new Map<string, string>();
  return {
    markOrderPaid: async (orderId: string, sessionId: string, paymentIntent: string | null, amount: number) =>
      rpc<IssuedTicket[]>('mark_ticket_order_paid', { p_order_id: orderId, p_session_id: sessionId, p_payment_intent: paymentIntent, p_amount: amount }),
    issueTicket: (ticketId: string, hash: string) => rpc<IssuedTicket>('issue_ticket', { p_ticket_id: ticketId, p_token_hash: hash }),
    markEmailed: (ticketId: string, hash: string) => rpc<null>('mark_ticket_emailed', { p_ticket_id: ticketId, p_token_hash: hash }),
    closeOrder: (sessionId: string, status: 'expired' | 'cancelled') => rpc<null>('close_ticket_order', { p_session_id: sessionId, p_status: status }),
    refundOrder: (paymentIntent: string) => rpc<null>('refund_ticket_order', { p_payment_intent: paymentIntent }),
    sendTicketEmail: async (ticket: IssuedTicket, token: string) => {
      if (!buyers.has(ticket.order_id)) {
        const { data } = await serviceClient().from('ticket_orders').select('buyer_name').eq('id', ticket.order_id).maybeSingle();
        buyers.set(ticket.order_id, (data?.buyer_name as string) || '');
      }
      return sendTicketEmail(ticket, token, { ...event, buyerName: buyers.get(ticket.order_id) });
    },
  };
}

export async function auditLog(adminEmail: string, action: string, target = '', details: Record<string, unknown> = {}) {
  const { error } = await serviceClient().from('admin_audit_log').insert({ admin_email: adminEmail, action, target, details });
  if (error) throw dbError(error, 'AUDIT_FAILED');
}
