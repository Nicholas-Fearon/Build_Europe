import { NextResponse } from 'next/server';
import { isUuid } from '@/lib/ticket-validation.mjs';
import { hashTicketToken, tokenFromScan } from '@/lib/ticket-tokens.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { serviceClient } from '@/lib/supabase/server';
import { adminJson, adminMutation } from '@/lib/admin-route';
export const runtime = 'nodejs';

/** Validates a scanned QR (or a ticket id chosen from manual search) and admits it once. */
export async function POST(request: Request) {
  try {
    // Door scanning is fast-paced, so allow a higher rate than other organiser actions.
    const guard = await adminMutation(request, { limit: 600, maxBytes: 2000 });
    if (guard instanceof NextResponse) return guard;
    // Manual fallback: search paid tickets by name, email or reference.
    if (typeof guard.body.search === 'string') {
      const search = guard.body.search.trim().slice(0, 150);
      if (search.length < 2) return adminJson({ records: [] });
      const { data, error } = await serviceClient().rpc('admin_tickets_page', { p_search: search, p_page: 1, p_page_size: 10 });
      if (error) throw Object.assign(new Error('Search failed'), { code: error.code });
      const records = (data?.records || []).filter((row: { order_status: string }) => row.order_status === 'paid')
        .map((row: Record<string, unknown>) => ({ id: row.id, attendee_name: row.attendee_name, attendee_email: row.attendee_email, tier_name: row.tier_name, status: row.status, checked_in_at: row.checked_in_at }));
      return adminJson({ records });
    }
    const token = tokenFromScan(guard.body.scan);
    const ticketId = isUuid(guard.body.ticket_id) ? guard.body.ticket_id as string : null;
    if (!token && !ticketId) return adminJson({ result: 'invalid' });
    const { data, error } = await serviceClient().rpc('check_in_ticket', { p_token_hash: token ? hashTicketToken(token) : null, p_ticket_id: token ? null : ticketId, p_admin: guard.email });
    if (error) throw Object.assign(new Error('Check-in failed'), { code: error.code });
    return adminJson(data);
  } catch (error) {
    const reference = reportFailure('TICKETS', 'CHECK_IN', error);
    return adminJson({ error: 'Check-in is unavailable. Try again.', reference }, 503);
  }
}
