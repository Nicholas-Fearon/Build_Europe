import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getAdminIdentity } from '@/lib/admin';
import { stripeIsLive, ticketSalesEnabled } from '@/lib/runtime-config.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { publicPageMetadata } from '@/lib/seo';
import { getPublicTiers, ticketingAvailable, type PublicTier } from '@/lib/tickets';
import TicketCheckout from '@/components/TicketCheckout';
import Star from '@/components/Star';
export const runtime = 'nodejs';

export async function generateMetadata(): Promise<Metadata> {
  const base = publicPageMetadata('/tickets', 'Tickets | BUILD Europe 2027 Amsterdam', 'Book your ticket for BUILD Europe 2027 in Amsterdam. Choose your ticket type and receive a QR ticket by email.');
  // Kept out of search engines until ticket sales go live.
  return ticketSalesEnabled() ? base : { ...base, robots: { index: false, follow: false } };
}

export default async function TicketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const live = ticketSalesEnabled();
  const preview = !live && !!(await getAdminIdentity());
  // Hidden from customers until TICKET_SALES_ENABLED=true; organisers can preview.
  if (!live && !preview) notFound();
  let tiers: PublicTier[] = [];
  let unavailable = !ticketingAvailable();
  if (!unavailable) {
    try { tiers = await getPublicTiers(); } catch (error) { reportFailure('TICKETS', 'PAGE', error); unavailable = true; }
  }
  const cancelled = (await searchParams).cancelled === '1';
  return <section className="register section-pad enquiry-page">
    <div className="register-copy">
      {preview && <p className="preview-banner" role="note"><strong>Preview — not live.</strong> Only signed-in organisers can see this page. {stripeIsLive() ? 'Live Stripe keys are configured, so checkout is disabled in preview.' : 'Checkout uses Stripe test mode.'}</p>}
      <a className="back-link" href="/">← Back to home</a>
      <p className="eyebrow">TICKETS / BE IN THE ROOM</p>
      <h1 className="page-title">Get your ticket<span>.</span></h1>
      <p>Two days of practical learning, real engineering stories and meaningful connections in Amsterdam.</p>
      <p>Every attendee receives their own QR ticket by email. Show it at the entrance to check in.</p>
      <div className="event-details">
        <div><span>PLANNED FOR</span><strong>October 2027</strong><small>Exact dates to be announced</small></div>
        <div><span>PROPOSED LOCATION</span><strong>Amsterdam, Netherlands</strong><small>Venue to be announced</small></div>
      </div>
      <Star className="register-star"/>
    </div>
    {unavailable
      ? <div className="form-card"><h3>Ticket sales are temporarily unavailable.</h3><p className="form-description">Please try again shortly. {preview && 'Organisers: ticketing needs the hosted Supabase database with supabase/tickets.sql applied.'}</p></div>
      : <TicketCheckout tiers={tiers} cancelled={cancelled}/>}
  </section>;
}
