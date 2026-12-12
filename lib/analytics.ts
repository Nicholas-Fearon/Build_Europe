'use client';
// Thin wrapper around gtag. Events are only sent when Google Analytics has been loaded,
// which happens only after the visitor accepts analytics cookies (see CookieConsent).
// Never pass names, email addresses, ticket tokens or other personal data here.
type Gtag = (...args: unknown[]) => void;
declare global { interface Window { gtag?: Gtag; dataLayer?: unknown[]; __beAnalyticsLoaded?: boolean } }

export function track(event: string, params: Record<string, string | number | boolean | object[]> = {}) {
  if (typeof window === 'undefined' || !window.__beAnalyticsLoaded || !window.gtag) return;
  window.gtag('event', event, params);
}
