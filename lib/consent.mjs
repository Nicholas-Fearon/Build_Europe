// Cookie consent helpers shared by the banner, analytics loader and tests.
// Bump CONSENT_VERSION whenever the optional cookies or their purposes change: everyone is asked again.
export const CONSENT_COOKIE = 'be_consent';
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 182; // about six months

/** Returns {version, analytics, at} for a current, well-formed choice, otherwise null (ask again). */
export function parseConsent(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 200) return null;
  try {
    const value = JSON.parse(decodeURIComponent(raw));
    if (!value || value.v !== CONSENT_VERSION || typeof value.a !== 'boolean' || typeof value.t !== 'number') return null;
    return { version: value.v, analytics: value.a, at: value.t };
  } catch { return null; }
}
export function serializeConsent(analytics, now = Date.now()) {
  return encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION, a: analytics === true, t: Math.floor(now / 1000) }));
}
export function readCookie(cookieString, name) {
  for (const part of (cookieString || '').split(';')) {
    const index = part.indexOf('=');
    if (index > -1 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}
/** Analytics never runs on private or token-bearing pages. */
export function analyticsAllowedOnPath(pathname) {
  return typeof pathname === 'string' && !/^\/(admin|t|api)(\/|$)/.test(pathname);
}
/** Cookie domains to clear when analytics consent is withdrawn (host and each parent domain). */
export function cookieDomains(hostname) {
  const parts = (hostname || '').split('.');
  if (parts.length < 2 || /^\d+$/.test(parts.at(-1)) || hostname === 'localhost') return [''];
  const domains = [''];
  for (let i = 0; i < parts.length - 1; i++) domains.push('.' + parts.slice(i).join('.'));
  return domains;
}
