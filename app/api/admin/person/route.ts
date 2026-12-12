import { NextResponse } from 'next/server';
import { validatePersonEmail } from '@/lib/ticket-validation.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { serviceClient } from '@/lib/supabase/server';
import { adminJson, adminMutation } from '@/lib/admin-route';
import { auditLog } from '@/lib/tickets';
export const runtime = 'nodejs';

/**
 * Data-subject requests by email: `export` returns everything held (access/portability);
 * `erase` deletes enquiries and anonymises ticket records, keeping only financial order data.
 */
export async function POST(request: Request) {
  try {
    const guard = await adminMutation(request, { limit: 30 });
    if (guard instanceof NextResponse) return guard;
    const email = validatePersonEmail(guard.body.email);
    const action = guard.body.action;
    if (!email || !['export', 'erase'].includes(action as string)) return adminJson({ error: 'Enter a valid email address.' }, 400);
    if (action === 'erase' && guard.body.confirm !== email) return adminJson({ error: 'Type the email address again to confirm erasure.' }, 400);
    const { data, error } = await serviceClient().rpc(action === 'export' ? 'admin_person_export' : 'admin_person_erase', { p_email: email });
    if (error) throw Object.assign(new Error('Privacy request failed'), { code: error.code });
    // The audit log records that a request was handled, not the person's details.
    await auditLog(guard.email, action === 'export' ? 'privacy.export' : 'privacy.erase', '', action === 'erase' ? data : {});
    return adminJson({ success: true, data });
  } catch (error) {
    const reference = reportFailure('TICKETS', 'PRIVACY', error);
    return adminJson({ error: 'Could not complete the privacy request.', reference }, 503);
  }
}
