'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CONSENT_COOKIE, CONSENT_MAX_AGE_SECONDS, analyticsAllowedOnPath, cookieDomains, parseConsent, readCookie, serializeConsent } from '@/lib/consent.mjs';

const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || '';
const validId = /^G-[A-Z0-9]{4,20}$/.test(GA_ID);

function gtag(...args: unknown[]) { window.dataLayer = window.dataLayer || []; window.dataLayer.push(args); }

// Google Analytics is loaded only after an explicit "Accept"; consent defaults are all denied.
function loadAnalytics() {
  if (!validId || window.__beAnalyticsLoaded || !analyticsAllowedOnPath(location.pathname)) return;
  (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = false;
  window.gtag = function () { // eslint-disable-next-line prefer-rest-params
    (window.dataLayer = window.dataLayer || []).push(arguments);
  };
  window.gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  window.gtag('consent', 'update', { analytics_storage: 'granted' });
  window.gtag('set', 'ads_data_redaction', true);
  window.gtag('js', new Date());
  // Query strings are dropped so nothing sensitive (e.g. a Stripe session id) reaches Google.
  window.gtag('config', GA_ID, { page_location: location.origin + location.pathname, allow_google_signals: false, allow_ad_personalization_signals: false });
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`;
  document.head.appendChild(script);
  window.__beAnalyticsLoaded = true;
  window.dispatchEvent(new Event('be-analytics-ready'));
}

function disableAnalytics() {
  if (!validId) return;
  (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = true;
  if (window.gtag) window.gtag('consent', 'update', { analytics_storage: 'denied' });
  else gtag('consent', 'update', { analytics_storage: 'denied' });
  window.__beAnalyticsLoaded = false;
  // Remove any Google Analytics cookies already set on this site.
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0].trim();
    if (name === '_ga' || name.startsWith('_ga_') || name === '_gid') {
      for (const domain of cookieDomains(location.hostname)) document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
    }
  }
}

function store(analytics: boolean) {
  document.cookie = `${CONSENT_COOKIE}=${serializeConsent(analytics)}; Max-Age=${CONSENT_MAX_AGE_SECONDS}; path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
}

export function openCookieSettings() { window.dispatchEvent(new Event('be-open-cookie-settings')); }

export default function CookieConsent() {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!validId) return;
    const choice = parseConsent(readCookie(document.cookie, CONSENT_COOKIE));
    if (choice) { setAnalytics(choice.analytics); if (choice.analytics) loadAnalytics(); return; }
    // Global Privacy Control is treated as a refusal: no banner, no analytics. Settings stay available.
    if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
    setOpen(true);
  }, []);

  useEffect(() => {
    const reopen = () => { const choice = parseConsent(readCookie(document.cookie, CONSENT_COOKIE)); setAnalytics(!!choice?.analytics); setDetails(true); setOpen(true); };
    window.addEventListener('be-open-cookie-settings', reopen);
    return () => window.removeEventListener('be-open-cookie-settings', reopen);
  }, []);
  useEffect(() => { if (open) heading.current?.focus(); }, [open, details]);

  const decide = useCallback((allow: boolean) => {
    store(allow);
    setAnalytics(allow); setOpen(false); setDetails(false);
    if (allow) loadAnalytics(); else disableAnalytics();
  }, []);

  if (!open) return null;
  return <div className="cookie-consent" role="dialog" aria-modal="false" aria-labelledby="cookie-consent-title" onKeyDown={event => { if (event.key === 'Escape' && details && parseConsent(readCookie(document.cookie, CONSENT_COOKIE))) setOpen(false); }}>
    <h2 id="cookie-consent-title" tabIndex={-1} ref={heading}>{details ? 'Cookie settings' : 'Your privacy choices'}</h2>
    {!details
      ? <p>We’d like to use Google Analytics cookies to understand how people use this site so we can improve it. They’re only set if you accept. Essential cookies that make the site work are always on. <a href="/cookies">Cookie Policy</a></p>
      : <div className="cookie-categories">
        <label><input type="checkbox" checked disabled/><span><strong>Strictly necessary</strong> — remembers your cookie choice and keeps organisers signed in. Always on.</span></label>
        <label><input type="checkbox" checked={analytics} onChange={event => setAnalytics(event.target.checked)}/><span><strong>Analytics</strong> — Google Analytics measures visits and ticket bookings anonymously. No advertising. Off unless you turn it on.</span></label>
      </div>}
    <div className="cookie-actions">
      {details
        ? <><button className="button dark" onClick={() => decide(analytics)}>Save choices</button><button className="button" onClick={() => decide(false)}>Reject all</button><button className="button" onClick={() => decide(true)}>Accept all</button></>
        : <><button className="button dark" onClick={() => decide(true)}>Accept analytics</button><button className="button dark" onClick={() => decide(false)}>Reject</button><button className="cookie-manage" onClick={() => setDetails(true)}>Manage preferences</button></>}
    </div>
  </div>;
}
