import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { hashTicketToken, isTicketToken, ticketUrl } from '@/lib/ticket-tokens.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { formatDateTime } from '@/lib/format';
import { serviceClient } from '@/lib/supabase/server';
import { appOrigin, eventDetails, ticketingAvailable } from '@/lib/tickets';
export const runtime = 'nodejs';
export const metadata: Metadata = { title: 'Your ticket | BUILD Europe', robots: { index: false, follow: false }, referrer: 'no-referrer' };

type Ticket = { id: string; attendee_name: string; tier_name: string; status: string; checked_in_at: string | null };

/** The attendee's own ticket. The URL token is the credential; only its hash is stored. */
export default async function TicketPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isTicketToken(token) || !ticketingAvailable()) notFound();
  let ticket: Ticket | null = null;
  try {
    const { data, error } = await serviceClient().rpc('ticket_by_token', { p_token_hash: hashTicketToken(token) });
    if (error) throw Object.assign(new Error('Lookup failed'), { code: error.code });
    ticket = data as Ticket | null;
  } catch (error) { reportFailure('TICKETS', 'PAGE', error); }
  if (!ticket) notFound();
  const origin = appOrigin();
  const event = eventDetails(origin);
  const qr = await QRCode.toDataURL(ticketUrl(token, origin), { errorCorrectionLevel: 'M', margin: 2, width: 360 });
  return <section className="section-pad ticket-view">
    <p className="eyebrow">BUILD EUROPE / YOUR TICKET</p>
    <h1 className="page-title">{event.eventName}</h1>
    <p>{event.eventWhen} · {event.eventWhere}</p>
    <div className="ticket-card">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} width={260} height={260} alt="QR code for this ticket"/>
      <p className="ticket-card-name">{ticket.attendee_name}</p>
      <p>{ticket.tier_name} · Ref {ticket.id.slice(0, 8).toUpperCase()}</p>
      {ticket.checked_in_at && <p className="ticket-card-status">Checked in {formatDateTime(ticket.checked_in_at)}</p>}
    </div>
    <p className="form-note">Show this QR code at the entrance. Keep this page private: anyone with the link can use your ticket.</p>
  </section>;
}
