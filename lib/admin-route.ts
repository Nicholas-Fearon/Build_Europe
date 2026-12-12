import 'server-only';
import { NextResponse } from 'next/server';
import { getAdminIdentity } from './admin';
import { trustedOrigin } from './runtime-config.mjs';
import { consumeLimit, readJson } from './request-guards';
import { ticketingAvailable } from './tickets';

export const adminJson = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0' } });

/**
 * Shared guard for organiser API mutations: same-origin (CSRF), a verified admin session,
 * rate limiting, ticketing storage and a size-limited JSON body.
 */
export async function adminMutation(request: Request, { limit = 120, maxBytes = 8000 } = {}): Promise<{ email: string; body: Record<string, unknown> } | NextResponse> {
  if (!trustedOrigin(request)) return adminJson({ error: 'Invalid request origin.' }, 403);
  const identity = await getAdminIdentity();
  if (!identity) return adminJson({ error: 'Please sign in again.' }, 401);
  if (!await consumeLimit(request, 'admin-action', limit, 600)) return adminJson({ error: 'Too many requests. Please wait a few minutes.' }, 429);
  if (!ticketingAvailable()) return adminJson({ error: 'Ticketing needs the hosted Supabase database.' }, 503);
  let body: unknown;
  try { body = await readJson(request, maxBytes); } catch { return adminJson({ error: 'Please send valid details.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return adminJson({ error: 'Please send valid details.' }, 400);
  return { email: identity.email, body: body as Record<string, unknown> };
}
