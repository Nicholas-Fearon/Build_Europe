import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getAdminIdentity } from '@/lib/admin';
import { ticketSalesEnabled } from '@/lib/runtime-config.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { formatPrice } from '@/lib/format';
import { orderSummaryForSession, ticketingAvailable } from '@/lib/tickets';
import PurchaseTracker from '@/components/PurchaseTracker';
export const runtime = 'nodejs';
export const metadata: Metadata = { title: 'Booking received | BUILD Europe', robots: { index: false, follow: false } };

export default async function TicketSuccessPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!ticketSalesEnabled() && !(await getAdminIdentity())) notFound();
  const sessionId = (await searchParams).session_id;
  let order: Awaited<ReturnType<typeof orderSummaryForSession>> = null;
  // The order's paid status only ever comes from the verified Stripe webhook, not from this URL.
  if (typeof sessionId === 'string' && /^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId) && ticketingAvailable()) {
    try { order = await orderSummaryForSession(sessionId); } catch (error) { reportFailure('TICKETS', 'PAGE', error); }
  }
  const paid = order?.status === 'paid';
  return <section className="section-pad ticket-success">
    <p className="eyebrow">TICKETS / BOOKING</p>
    <h1 className="page-title">{paid ? <>You’re in<span>.</span></> : <>Thank you<span>.</span></>}</h1>
    {paid && order
      ? <>
        <p>Your payment of {formatPrice(order.amount_total_cents, order.currency)} for {order.quantity} × {order.tier_name} is confirmed.</p>
        <p>Each attendee will receive their own QR ticket by email within a few minutes. Show it at the entrance to check in.</p>
        <PurchaseTracker orderId={order.id} value={order.amount_total_cents / 100} currency={order.currency.toUpperCase()} tier={order.tier_name} quantity={order.quantity}/>
      </>
      : <>
        <p>We’re confirming your payment with Stripe. Once it’s confirmed, each attendee will receive their QR ticket by email.</p>
        <p>Some payment methods take a little longer to confirm. You don’t need to book again.</p>
      </>}
    <p>Haven’t received your ticket after an hour? Check your spam folder, then email <a className="text-link" href="mailto:info@buildeurope.io">info@buildeurope.io</a>.</p>
    <a className="button dark" href="/">Back to BUILD Europe <span>↗</span></a>
  </section>;
}
