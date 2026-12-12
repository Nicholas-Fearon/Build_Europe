import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { getAdminIdentity } from '@/lib/admin';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { stripeIsLive, ticketSalesEnabled } from '@/lib/runtime-config.mjs';
import { getAdminTickets, getAdminTiers, ticketingAvailable } from '@/lib/tickets';
import AdminLogin from '@/components/AdminLogin';
import TicketAdmin from '@/components/TicketAdmin';
export const metadata: Metadata = { title: 'Tickets — Build Europe admin', robots: { index: false, follow: false } };
export const runtime = 'nodejs';

export default async function AdminTicketsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  try {
    const identity = await getAdminIdentity();
    if (!identity) return <AdminLogin/>;
    const params = await searchParams;
    const q = typeof params.q === 'string' ? params.q.trim().slice(0, 150) : '';
    const page = Math.max(1, Math.min(10000, Number.parseInt(typeof params.page === 'string' ? params.page : '1', 10) || 1));
    if (!ticketingAvailable()) return <section className="section-pad admin-dashboard"><p className="eyebrow">BUILD EUROPE / TICKETS</p><h1 className="page-title">Ticketing is not set up.</h1><p>Ticketing needs the hosted Supabase database with <code>supabase/tickets.sql</code> applied. See docs/PRODUCTION.md.</p><a href="/admin" className="text-link">Back to the dashboard ↗</a></section>;
    const [tiers, tickets] = await Promise.all([getAdminTiers(), getAdminTickets(q, page)]);
    return <TicketAdmin tiers={tiers} tickets={tickets} query={{ q, page }} email={identity.email} salesLive={ticketSalesEnabled()} stripeLive={stripeIsLive()}/>;
  } catch (error) {
    unstable_rethrow(error);
    const reference = reportFailure('ADMIN', 'PAGE', error);
    return <section className="section-pad"><h1 className="page-title">Tickets are unavailable.</h1><p>We could not load ticketing. Check that supabase/tickets.sql has been applied.</p><p className="admin-note">Reference: {reference}</p><a href="/admin/tickets" className="text-link">Try again ↻</a></section>;
  }
}
