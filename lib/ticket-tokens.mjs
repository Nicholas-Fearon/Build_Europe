import { createHash, randomBytes } from 'node:crypto';
// QR ticket tokens are 256-bit random values. Only their SHA-256 hash is stored.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export function createTicketToken() { return randomBytes(32).toString('base64url'); }
export function isTicketToken(value) { return typeof value === 'string' && TOKEN.test(value); }
export function hashTicketToken(token) {
  if (!isTicketToken(token)) throw new Error('Invalid ticket token');
  return createHash('sha256').update(token).digest('hex');
}
export function ticketUrl(token, origin) { return new URL(`/t/${token}`, origin).href; }
/** Accepts a scanned QR value (full ticket URL or bare token) and returns the token, or null. */
export function tokenFromScan(value) {
  if (typeof value !== 'string' || value.length > 500) return null;
  const trimmed = value.trim();
  if (isTicketToken(trimmed)) return trimmed;
  try {
    const match = new URL(trimmed).pathname.match(/^\/t\/([A-Za-z0-9_-]{43})\/?$/);
    return match ? match[1] : null;
  } catch { return null; }
}
