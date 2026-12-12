import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { cronSecret, eventEndDate, ticketRetentionMonths } from '@/lib/runtime-config.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { serviceClient } from '@/lib/supabase/server';
export const runtime = 'nodejs';

function authorised(request: Request) {
  const secret = cronSecret();
  const given = request.headers.get('authorization') || '';
  const expected = `Bearer ${secret}`;
  return secret.length >= 16 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Daily retention job (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`). */
export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ error: 'Unauthorised.' }, { status: 401 });
  try {
    const end = eventEndDate();
    let passed = false;
    if (end) {
      const cutoff = new Date(`${end}T23:59:59Z`);
      cutoff.setUTCMonth(cutoff.getUTCMonth() + ticketRetentionMonths());
      passed = Date.now() > cutoff.getTime();
    }
    const { data, error } = await serviceClient().rpc('purge_ticket_data', { p_event_cutoff_passed: passed });
    if (error) throw Object.assign(new Error('Retention failed'), { code: error.code });
    console.info(JSON.stringify({ event: 'ticket_retention', ...data }));
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    const reference = reportFailure('CRON', 'RETENTION', error);
    return NextResponse.json({ error: 'Retention job failed.', reference }, { status: 500 });
  }
}
