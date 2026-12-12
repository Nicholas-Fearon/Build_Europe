import { NextResponse } from 'next/server';
import { isUuid } from '@/lib/ticket-validation.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { issueAndEmailTickets } from '@/lib/stripe-events.mjs';
import { serviceClient } from '@/lib/supabase/server';
import { adminJson, adminMutation } from '@/lib/admin-route';
import { appOrigin, auditLog, fulfilmentDeps } from '@/lib/tickets';
export const runtime = 'nodejs';

/** Organiser ticket actions: resend (re-issues a new QR, invalidating the old one) or void. */
export async function POST(request: Request) {
  try {
    const guard = await adminMutation(request, { limit: 60 });
    if (guard instanceof NextResponse) return guard;
    const { action, id } = guard.body;
    if (!isUuid(id) || !['resend', 'void'].includes(action as string)) return adminJson({ error: 'Unknown ticket action.' }, 400);
    const client = serviceClient();
    if (action === 'void') {
      const { data, error } = await client.from('tickets').update({ status: 'void' }).eq('id', id).neq('status', 'void').select('id').maybeSingle();
      if (error) throw Object.assign(new Error('Void failed'), { code: error.code });
      if (!data) return adminJson({ error: 'That ticket is already void or does not exist.' }, 409);
      await auditLog(guard.email, 'ticket.void', id as string);
      return adminJson({ success: true });
    }
    const { data: ticket, error } = await client.from('tickets').select('id,attendee_name,attendee_email,order_id,status,ticket_orders(status),ticket_tiers(name)').eq('id', id).maybeSingle();
    if (error) throw Object.assign(new Error('Lookup failed'), { code: error.code });
    const order = ticket?.ticket_orders as unknown as { status: string } | null;
    if (!ticket || ticket.status === 'void' || order?.status !== 'paid') return adminJson({ error: 'Only tickets on paid orders can be resent.' }, 409);
    const tier = ticket.ticket_tiers as unknown as { name: string } | null;
    try {
      await issueAndEmailTickets([{ id: ticket.id, attendee_name: ticket.attendee_name, attendee_email: ticket.attendee_email, order_id: ticket.order_id, tier_name: tier?.name || 'Ticket' }], fulfilmentDeps(appOrigin(request)));
    } catch { return adminJson({ error: 'The ticket was re-issued but the email could not be sent. Check the email settings and try again.' }, 502); }
    await auditLog(guard.email, 'ticket.resend', id as string);
    return adminJson({ success: true });
  } catch (error) {
    const reference = reportFailure('TICKETS', 'STORAGE', error);
    return adminJson({ error: 'Could not update the ticket.', reference }, 503);
  }
}
