// Server-side validation for ticket checkout and admin tier management.
// Limits mirror the database CHECK constraints in supabase/tickets.sql.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_TICKETS_PER_ORDER = 20;

function text(value, max) {
  if (value !== undefined && value !== null && typeof value !== 'string') return null;
  const trimmed = (value || '').trim().replace(/\s+/g, ' ');
  return trimmed.length > max ? null : trimmed;
}
function email(value) {
  const result = text(value, 254);
  return result && EMAIL.test(result) ? result.toLowerCase() : null;
}
export function isUuid(value) { return typeof value === 'string' && UUID.test(value); }

export function validateCheckout(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Please send valid order details.' };
  if (input.website) return { error: 'Please leave the website field empty.' };
  if (!isUuid(input.tier_id)) return { error: 'Please choose a ticket type.' };
  const buyerName = text(input.buyer_name, 100);
  if (!buyerName) return { error: 'Please enter your name.' };
  const buyerEmail = email(input.buyer_email);
  if (!buyerEmail) return { error: 'Please enter a valid email address.' };
  if (!Array.isArray(input.attendees) || input.attendees.length < 1 || input.attendees.length > MAX_TICKETS_PER_ORDER) return { error: 'Please add between 1 and 20 attendees.' };
  const attendees = [];
  for (const [index, attendee] of input.attendees.entries()) {
    if (!attendee || typeof attendee !== 'object') return { error: `Please complete attendee ${index + 1}.` };
    const name = text(attendee.name, 100);
    if (!name) return { error: `Please enter a name for attendee ${index + 1}.` };
    const address = email(attendee.email);
    if (!address) return { error: `Please enter a valid email for attendee ${index + 1}.` };
    attendees.push({ name, email: address });
  }
  if (input.accept_terms !== true) return { error: 'Please confirm you have read the ticket terms and privacy notice.' };
  // Marketing consent is optional, separate, and only true when explicitly ticked.
  return { value: { tier_id: input.tier_id, buyer_name: buyerName, buyer_email: buyerEmail, attendees, marketing_opt_in: input.marketing_opt_in === true } };
}

function optionalDate(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return { ok: false };
  return { ok: true, value: new Date(value).toISOString() };
}
function integer(value, min, max) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

/** Validates an admin tier create/update. Prices arrive in major units (e.g. 149.50) and are stored in cents. */
export function validateTier(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Please send valid tier details.' };
  if (input.id !== undefined && !isUuid(input.id)) return { error: 'Unknown ticket tier.' };
  const name = text(input.name, 80);
  if (!name) return { error: 'Please enter a tier name.' };
  const description = text(input.description, 500);
  if (description === null) return { error: 'The description must be 500 characters or fewer.' };
  const price = typeof input.price === 'string' ? Number(input.price) : input.price;
  // Stripe's minimum card charge is 0.50 in EUR and GBP.
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0.5 || price > 10000) return { error: 'Please enter a price between 0.50 and 10,000.' };
  const priceCents = Math.round(price * 100);
  if (Math.abs(priceCents - price * 100) > 1e-6) return { error: 'Prices can have at most two decimal places.' };
  const currency = input.currency === undefined ? 'eur' : input.currency;
  if (!['eur', 'gbp'].includes(currency)) return { error: 'Please choose EUR or GBP.' };
  const capacity = integer(input.capacity, 0, 100000);
  if (capacity === null) return { error: 'Please enter a capacity between 0 and 100,000.' };
  const maxPerOrder = integer(input.max_per_order ?? 10, 1, MAX_TICKETS_PER_ORDER);
  if (maxPerOrder === null) return { error: 'Tickets per order must be between 1 and 20.' };
  const sortOrder = integer(input.sort_order ?? 0, -1000, 1000);
  if (sortOrder === null) return { error: 'Please enter a valid display order.' };
  const starts = optionalDate(input.sale_starts_at);
  const ends = optionalDate(input.sale_ends_at);
  if (!starts.ok || !ends.ok) return { error: 'Please enter valid sale dates.' };
  if (starts.value && ends.value && Date.parse(ends.value) <= Date.parse(starts.value)) return { error: 'The sale end must be after the sale start.' };
  return { value: {
    ...(input.id ? { id: input.id } : {}),
    name, description, price_cents: priceCents, currency, capacity, max_per_order: maxPerOrder, sort_order: sortOrder,
    sale_starts_at: starts.value, sale_ends_at: ends.value, active: input.active === true,
  } };
}

/** Admin person tools accept a single email address. */
export function validatePersonEmail(value) { return email(value); }
