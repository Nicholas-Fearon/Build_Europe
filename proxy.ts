import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { authMode, supabasePublicConfig } from './lib/runtime-config.mjs';

// Content Security Policy with a fresh nonce per request. Next.js reads the nonce from the
// request's CSP header and applies it to its own scripts; scripts those load (e.g. Google
// Analytics, only after consent) are trusted through 'strict-dynamic'.
function contentSecurityPolicy(nonce: string) {
  const dev = process.env.NODE_ENV === 'development';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://www.googletagmanager.com${dev ? " 'unsafe-eval'" : ''}`,
    // Inline style attributes are low risk and used by React components.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com",
    "font-src 'self'",
    `connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com${dev ? ' ws:' : ''}`,
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

function isPrivatePath(pathname: string) { return /^\/(admin|api\/admin)(\/|$)/.test(pathname); }

export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = contentSecurityPolicy(nonce);
  const next = () => {
    const headers = new Headers(request.headers);
    headers.set('x-nonce', nonce);
    headers.set('Content-Security-Policy', csp);
    const response = NextResponse.next({ request: { headers } });
    response.headers.set('Content-Security-Policy', csp);
    if (isPrivatePath(request.nextUrl.pathname)) response.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return response;
  };
  let response = next();
  // Supabase session refresh is only needed for the organiser area.
  if (!isPrivatePath(request.nextUrl.pathname) || authMode() !== 'supabase') return response;
  try {
    const config = supabasePublicConfig();
    const client = createServerClient(config.url, config.key, {
      cookieOptions: { name: 'build-europe-auth', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (values, headers) => {
          values.forEach(({ name, value }) => request.cookies.set(name, value));
          const previous = response.cookies.getAll();
          response = next();
          previous.forEach(cookie => response.cookies.set(cookie));
          values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers || {}).forEach(([key, value]) => response.headers.set(key, value));
          response.headers.set('Cache-Control', 'private, no-store, max-age=0');
        },
      },
    });
    await client.auth.getUser();
  } catch { /* Protected readers and routes independently verify authorisation. */ }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|webp|ico|txt|xml)$).*)'],
};
