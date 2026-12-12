'use client';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { formatPrice } from '@/lib/format';
import { track } from '@/lib/analytics';
import type { PublicTier } from '@/lib/tickets';

type Attendee = { name: string; email: string };
const blank: Attendee = { name: '', email: '' };

export default function TicketCheckout({ tiers, cancelled }: { tiers: PublicTier[]; cancelled: boolean }) {
  const available = tiers.filter(tier => tier.remaining > 0 && (!tier.sale_starts_at || Date.parse(tier.sale_starts_at) <= Date.now()) && (!tier.sale_ends_at || Date.parse(tier.sale_ends_at) > Date.now()));
  const [tierId, setTierId] = useState(available[0]?.id || '');
  const [quantity, setQuantity] = useState(1);
  const [buyer, setBuyer] = useState<Attendee>(blank);
  const [buyerAttends, setBuyerAttends] = useState(true);
  const [attendees, setAttendees] = useState<Attendee[]>([blank]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [message, setMessage] = useState(cancelled ? 'Checkout was cancelled. Your tickets have not been booked and you have not been charged.' : '');
  const tier = available.find(item => item.id === tierId);
  const maxQuantity = tier ? Math.min(tier.max_per_order, tier.remaining) : 1;

  useEffect(() => {
    if (tiers.length) track('view_item_list', { item_list_name: 'Tickets', items: tiers.map(item => ({ item_id: item.id, item_name: item.name, price: item.price_cents / 100 })) });
  }, [tiers]);
  useEffect(() => { setAttendees(current => Array.from({ length: quantity }, (_, index) => current[index] || blank)); }, [quantity]);
  useEffect(() => { if (quantity > maxQuantity) setQuantity(Math.max(1, maxQuantity)); }, [maxQuantity, quantity]);

  const people = useMemo(() => attendees.map((attendee, index) => index === 0 && buyerAttends ? buyer : attendee), [attendees, buyer, buyerAttends]);
  const total = tier ? formatPrice(tier.price_cents * quantity, tier.currency) : '';

  function updateAttendee(index: number, field: keyof Attendee, value: string) {
    setAttendees(current => current.map((attendee, position) => position === index ? { ...attendee, [field]: value } : attendee));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tier) return;
    const data = new FormData(event.currentTarget);
    setStatus('loading'); setMessage('');
    try {
      const response = await fetch('/api/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tier_id: tier.id, buyer_name: buyer.name, buyer_email: buyer.email, attendees: people,
          accept_terms: data.get('accept_terms') === 'on', marketing_opt_in: data.get('marketing_opt_in') === 'on', website: data.get('website') || '',
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.url) throw new Error(result.error || 'We could not start checkout. Please try again.');
      track('begin_checkout', { currency: tier.currency.toUpperCase(), value: tier.price_cents * quantity / 100, items: [{ item_id: tier.id, item_name: tier.name, quantity }] });
      window.location.assign(result.url);
    } catch (error) {
      setStatus('error'); setMessage(error instanceof Error ? error.message : 'Please try again.');
    }
  }

  if (!available.length) return <div className="form-card"><h3>Tickets are not on sale right now.</h3><p className="form-description">Register your interest to hear as soon as tickets are released.</p><a className="button dark form-submit" href="/attend">Register interest <span>↗</span></a></div>;

  return <form className="form-card ticket-form" onSubmit={submit}>
    <h3>Choose your ticket.</h3>
    {message && <p className={status === 'error' ? 'error' : 'form-description'} role={status === 'error' ? 'alert' : 'status'}>{message}</p>}
    <fieldset className="ticket-tiers"><legend>Ticket type</legend>
      {available.map(item => <label key={item.id} className={`ticket-tier${item.id === tierId ? ' selected' : ''}`}>
        <input type="radio" name="tier" value={item.id} checked={item.id === tierId} onChange={() => setTierId(item.id)}/>
        <span className="ticket-tier-name">{item.name}</span>
        <strong className="ticket-tier-price">{formatPrice(item.price_cents, item.currency)}</strong>
        {item.description && <span className="ticket-tier-description">{item.description}</span>}
        {item.remaining <= 20 && <span className="ticket-tier-remaining">Only {item.remaining} left</span>}
      </label>)}
    </fieldset>
    <label>Number of tickets<select value={quantity} onChange={event => setQuantity(Number(event.target.value))}>
      {Array.from({ length: maxQuantity }, (_, index) => index + 1).map(value => <option key={value} value={value}>{value}</option>)}
    </select></label>
    <h4 className="ticket-section-title">Your details</h4>
    <div className="field-grid">
      <label>Full name <span>*</span><input autoComplete="name" required maxLength={100} value={buyer.name} onChange={event => setBuyer({ ...buyer, name: event.target.value })}/></label>
      <label>Email address <span>*</span><input type="email" autoComplete="email" required maxLength={254} value={buyer.email} onChange={event => setBuyer({ ...buyer, email: event.target.value })}/></label>
    </div>
    <label className="consent"><input type="checkbox" checked={buyerAttends} onChange={event => setBuyerAttends(event.target.checked)}/><span>I’m attending (use my details for the first ticket)</span></label>
    {attendees.map((attendee, index) => index === 0 && buyerAttends ? null : <fieldset key={index} className="ticket-attendee"><legend>Attendee {index + 1}</legend>
      <div className="field-grid">
        <label>Full name <span>*</span><input required maxLength={100} value={attendee.name} onChange={event => updateAttendee(index, 'name', event.target.value)}/></label>
        <label>Email address <span>*</span><input type="email" required maxLength={254} value={attendee.email} onChange={event => updateAttendee(index, 'email', event.target.value)}/></label>
      </div>
    </fieldset>)}
    {quantity > 1 && <p className="form-note ticket-note">Each attendee receives their own QR ticket by email. Please only enter details for people who expect to receive their ticket from us.</p>}
    <div className="honeypot" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off"/></label></div>
    <label className="consent"><input type="checkbox" name="accept_terms" required/><span>I have read the <a href="/terms#tickets" target="_blank">ticket terms</a>, including that tickets for this dated event are not covered by the 14-day cancellation right, and the <a href="/privacy#tickets" target="_blank">privacy notice</a>. <span aria-hidden="true">*</span></span></label>
    <label className="consent"><input type="checkbox" name="marketing_opt_in"/><span>Optional: send me BUILD Europe news and future event updates by email. You can unsubscribe at any time.</span></label>
    {tier && <p className="ticket-total"><span>Total ({quantity} × {tier.name})</span><strong>{total}</strong></p>}
    <p className="form-note">Prices include any applicable VAT. Payment is handled securely by Stripe; we never see your card details.</p>
    <button className="button dark form-submit" disabled={status === 'loading' || !tier}>{status === 'loading' ? 'Opening secure checkout…' : 'Continue to payment'}<span>↗</span></button>
  </form>;
}
