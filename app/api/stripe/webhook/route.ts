import { NextResponse } from 'next/server';
import { stripeWebhookSecret } from '@/lib/runtime-config.mjs';
import { reportFailure } from '@/lib/diagnostics.mjs';
import { handleStripeEvent } from '@/lib/stripe-events.mjs';
import { appOrigin, fulfilmentDeps, stripe } from '@/lib/tickets';
export const runtime = 'nodejs';

const MAX_BYTES = 256 * 1024;
const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// Stripe calls this server-to-server, so there is no browser origin to check.
// Authenticity comes from the signature, verified against the raw body.
export async function POST(request: Request) {
  let stage = 'SIGNATURE';
  let event;
  try {
    const signature = request.headers.get('stripe-signature');
    if (!signature || Number(request.headers.get('content-length') || 0) > MAX_BYTES) return json({ error: 'Invalid request.' }, 400);
    const body = await request.text();
    if (Buffer.byteLength(body) > MAX_BYTES) return json({ error: 'Invalid request.' }, 400);
    try { event = stripe().webhooks.constructEvent(body, signature, stripeWebhookSecret()); }
    catch (error) {
      if ((error as Error)?.name === 'ConfigurationError') throw error;
      return json({ error: 'Invalid signature.' }, 400);
    }
    stage = 'PAYMENT';
    const outcome = await handleStripeEvent(event, fulfilmentDeps(appOrigin(request)));
    console.info(JSON.stringify({ event: 'stripe_webhook', type: event.type, outcome }));
    return json({ received: true });
  } catch (error) {
    // A 5xx makes Stripe retry with backoff, e.g. after a temporary email or database failure.
    const code = (error as { code?: string })?.code;
    const reference = reportFailure('WEBHOOK', code === 'EMAIL_FAILED' ? 'EMAIL' : stage, error);
    return json({ error: 'Webhook processing failed.', reference }, 500);
  }
}
