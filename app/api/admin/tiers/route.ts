import { NextResponse } from 'next/server';
import { validateTier } from '@/lib/ticket-validation.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { serviceClient } from '@/lib/supabase/server';
import { adminJson, adminMutation } from '@/lib/admin-route';
import { auditLog } from '@/lib/tickets';
export const runtime = 'nodejs';

/** Creates a tier, or updates one when `id` is given. */
export async function POST(request: Request) {
  try {
    const guard = await adminMutation(request);
    if (guard instanceof NextResponse) return guard;
    const result = validateTier(guard.body);
    if (result.error || !result.value) return adminJson({ error: result.error }, 400);
    const { id, ...fields } = result.value as { id?: string } & Record<string, unknown>;
    const client = serviceClient();
    const query = id ? client.from('ticket_tiers').update(fields).eq('id', id).select('id').maybeSingle() : client.from('ticket_tiers').insert(fields).select('id').single();
    const { data, error } = await query;
    if (error) throw Object.assign(new Error('Tier save failed'), { code: error.code });
    if (!data) return adminJson({ error: 'Unknown ticket tier.' }, 404);
    await auditLog(guard.email, id ? 'tier.update' : 'tier.create', data.id, fields);
    return adminJson({ success: true, id: data.id });
  } catch (error) {
    const reference = reportFailure('TICKETS', 'STORAGE', error);
    return adminJson({ error: 'Could not save the ticket tier.', reference }, 503);
  }
}
