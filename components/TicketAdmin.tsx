'use client';
import { useState, type FormEvent } from 'react';
import { formatDateTime, formatPrice } from '@/lib/format';
import type { AdminTicketPage, AdminTier } from '@/lib/tickets';

async function post(url: string, body: object) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
  return result;
}
// datetime-local inputs work in local time; the API stores UTC.
const toLocalInput = (value: string | null) => value ? new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
const fromLocalInput = (value: FormDataEntryValue | null) => typeof value === 'string' && value ? new Date(value).toISOString() : null;

function TierForm({ tier, onDone }: { tier?: AdminTier; onDone: () => void }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError('');
    const data = new FormData(event.currentTarget);
    try {
      await post('/api/admin/tiers', {
        ...(tier ? { id: tier.id } : {}),
        name: data.get('name'), description: data.get('description'), price: Number(data.get('price')), currency: data.get('currency'),
        capacity: Number(data.get('capacity')), max_per_order: Number(data.get('max_per_order')), sort_order: Number(data.get('sort_order')),
        sale_starts_at: fromLocalInput(data.get('sale_starts_at')), sale_ends_at: fromLocalInput(data.get('sale_ends_at')), active: data.get('active') === 'on',
      });
      onDone(); window.location.reload();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); setPending(false); }
  }
  return <form className="admin-detail tier-form" onSubmit={submit}>
    <h3>{tier ? `Edit ${tier.name}` : 'New ticket tier'}</h3>
    <div className="field-grid">
      <label>Name<input name="name" required maxLength={80} defaultValue={tier?.name} placeholder="e.g. Early Bird"/></label>
      <label>Price (incl. VAT)<input name="price" type="number" min="0.5" max="10000" step="0.01" required defaultValue={tier ? tier.price_cents / 100 : ''}/></label>
    </div>
    <label>Description<textarea name="description" maxLength={500} rows={2} defaultValue={tier?.description}/></label>
    <div className="field-grid">
      <label>Currency<select name="currency" defaultValue={tier?.currency || 'eur'}><option value="eur">EUR</option><option value="gbp">GBP</option></select></label>
      <label>Capacity<input name="capacity" type="number" min="0" max="100000" required defaultValue={tier?.capacity ?? 100}/></label>
    </div>
    <div className="field-grid">
      <label>Max tickets per order<input name="max_per_order" type="number" min="1" max="20" required defaultValue={tier?.max_per_order ?? 10}/></label>
      <label>Display order<input name="sort_order" type="number" min="-1000" max="1000" defaultValue={tier?.sort_order ?? 0}/></label>
    </div>
    <div className="field-grid">
      <label>Sale starts (optional)<input name="sale_starts_at" type="datetime-local" defaultValue={toLocalInput(tier?.sale_starts_at ?? null)}/></label>
      <label>Sale ends (optional)<input name="sale_ends_at" type="datetime-local" defaultValue={toLocalInput(tier?.sale_ends_at ?? null)}/></label>
    </div>
    <label className="consent"><input type="checkbox" name="active" defaultChecked={tier?.active ?? false}/><span>Active (shown on the tickets page)</span></label>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="admin-actions"><button className="button dark" disabled={pending}>{pending ? 'Saving…' : 'Save tier'} ↗</button><button type="button" className="admin-secondary" onClick={onDone}>Cancel</button></div>
  </form>;
}

function PrivacyTools() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  async function run(action: 'export' | 'erase') {
    setMessage('');
    let confirm: string | null = null;
    if (action === 'erase') {
      confirm = window.prompt(`This permanently deletes enquiries and anonymises ticket records for ${email}. Order amounts are kept for accounting. It cannot be undone.\n\nType the email address again to confirm.`);
      if (!confirm) return;
    }
    setPending(true);
    try {
      const result = await post('/api/admin/person', { action, email, confirm });
      if (action === 'export') {
        const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob); link.download = `personal-data-export-${new Date().toISOString().slice(0, 10)}.json`; link.click();
        URL.revokeObjectURL(link.href);
        setMessage('Export downloaded. Send it to the person securely.');
      } else {
        setMessage(`Done: ${result.data.enquiries_deleted} enquiries deleted, ${result.data.orders_anonymised} orders and ${result.data.tickets_anonymised} tickets anonymised.`);
      }
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Request failed.'); }
    setPending(false);
  }
  return <section className="admin-detail" aria-labelledby="privacy-tools-title">
    <h2 id="privacy-tools-title">Privacy requests</h2>
    <p className="admin-note">Handle access (export) and erasure requests for one email address across enquiries and ticketing. Verify the requester’s identity first.</p>
    <div className="admin-toolbar"><label>Email address<input type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254}/></label>
      <button className="button dark" disabled={pending || !email} onClick={() => run('export')}>Export data ↓</button>
      <button className="admin-secondary" disabled={pending || !email} onClick={() => run('erase')}>Erase…</button></div>
    {message && <p role="status" className="admin-note">{message}</p>}
  </section>;
}

export default function TicketAdmin({ tiers, tickets, query, email, salesLive, stripeLive }: { tiers: AdminTier[]; tickets: AdminTicketPage; query: { q: string; page: number }; email: string; salesLive: boolean; stripeLive: boolean }) {
  const [editing, setEditing] = useState<AdminTier | 'new' | null>(null);
  const [notice, setNotice] = useState('');
  const totals = tiers.reduce((sum, tier) => ({ sold: sum.sold + tier.issued, checkedIn: sum.checkedIn + tier.checked_in }), { sold: 0, checkedIn: 0 });
  const revenue = tiers.reduce<Record<string, number>>((sum, tier) => ({ ...sum, [tier.currency]: (sum[tier.currency] || 0) + tier.revenue_cents }), {});
  const href = (page: number) => `/admin/tickets?${new URLSearchParams({ ...(query.q ? { q: query.q } : {}), page: String(page) })}`;
  async function act(action: 'resend' | 'void', id: string, name: string) {
    if (action === 'void' && !window.confirm(`Void the ticket for ${name}? Its QR code will stop working. This does not refund the payment (refund in Stripe).`)) return;
    if (action === 'resend' && !window.confirm(`Send ${name} a new QR ticket? Their previous QR code will stop working.`)) return;
    try { await post('/api/admin/tickets', { action, id }); setNotice(action === 'void' ? 'Ticket voided.' : 'New ticket emailed.'); window.location.reload(); }
    catch (err) { setNotice(err instanceof Error ? err.message : 'Action failed.'); }
  }
  return <section className="section-pad admin-dashboard">
    <div className="admin-heading"><div><p className="eyebrow">BUILD EUROPE / TICKETS</p><h1 className="page-title">Tickets & check-in.</h1>
      <p className="admin-subtitle">Ticket sales are <strong>{salesLive ? 'LIVE' : 'hidden from customers'}</strong>{salesLive ? '' : ' — preview them at /tickets while signed in'}. Stripe is in <strong>{stripeLive ? 'live' : 'test'}</strong> mode.</p>
      <p className="admin-account">Signed in as {email}</p></div>
      <div className="admin-actions"><a className="admin-secondary" href="/admin">Enquiries ↗</a><a className="admin-secondary" href="/tickets">View tickets page ↗</a><a className="button dark" href="/admin/check-in">Door check-in ↗</a></div></div>
    {notice && <p role="status" className="admin-note">{notice}</p>}
    <div className="admin-stats"><a href="#tiers"><span>Tickets issued</span><strong>{totals.sold}</strong></a><a href="#tiers"><span>Checked in</span><strong>{totals.checkedIn}</strong></a>
      {Object.entries(revenue).map(([currency, cents]) => <a key={currency} href="#tiers"><span>Revenue ({currency.toUpperCase()})</span><strong>{formatPrice(cents, currency)}</strong></a>)}</div>

    <div className="admin-result-heading" id="tiers"><h2>Ticket tiers</h2><button className="button dark" onClick={() => setEditing('new')}>Add tier +</button></div>
    {editing && <TierForm tier={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)}/>}
    {tiers.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th scope="col">Tier</th><th scope="col">Price</th><th scope="col">Sold / capacity</th><th scope="col">Sale window</th><th scope="col">Status</th><th scope="col">Edit</th></tr></thead><tbody>
      {tiers.map(tier => <tr key={tier.id}><td><strong>{tier.name}</strong><span>{tier.description}</span></td><td>{formatPrice(tier.price_cents, tier.currency)}</td>
        <td>{tier.issued} / {tier.capacity}{tier.reserved ? <span>{tier.reserved} in checkout</span> : null}</td>
        <td>{tier.sale_starts_at || tier.sale_ends_at ? `${formatDateTime(tier.sale_starts_at)} → ${formatDateTime(tier.sale_ends_at)}` : 'Always'}</td>
        <td><span className={`admin-badge ${tier.active ? 'attend' : 'speak'}`}>{tier.active ? 'Active' : 'Hidden'}</span></td>
        <td><button className="admin-view" onClick={() => setEditing(tier)}>Edit<span className="sr-only"> {tier.name}</span> ↗</button></td></tr>)}
    </tbody></table></div> : <div className="admin-empty"><h2>No ticket tiers yet.</h2><p>Add your first tier, e.g. Early Bird, Standard or VIP.</p></div>}

    <div className="admin-result-heading"><h2>Tickets</h2><p className="admin-results" role="status">{tickets.total} {tickets.total === 1 ? 'ticket' : 'tickets'}{query.q ? ' matching your search' : ''}</p></div>
    <form action="/admin/tickets" method="get" className="admin-search-form"><div className="admin-toolbar"><label>Search tickets<input type="search" name="q" maxLength={150} defaultValue={query.q} placeholder="Attendee or buyer name/email, ticket or order ID"/></label><button className="button dark">Search ↗</button></div></form>
    {tickets.records.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th scope="col">Attendee</th><th scope="col">Tier</th><th scope="col">Buyer</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead><tbody>
      {tickets.records.map(ticket => <tr key={ticket.id}><td><strong>{ticket.attendee_name}</strong><span>{ticket.attendee_email}</span></td><td>{ticket.tier_name}<span>Ref {ticket.id.slice(0, 8).toUpperCase()}</span></td>
        <td>{ticket.buyer_name}<span>{ticket.buyer_email}{ticket.marketing_opt_in ? ' · news opt-in' : ''}</span></td>
        <td>{ticket.order_status !== 'paid' ? ticket.order_status : ticket.status === 'void' ? 'Void' : ticket.checked_in_at ? `Checked in ${formatDateTime(ticket.checked_in_at)}` : ticket.emailed_at ? 'Emailed' : ticket.status === 'issued' ? 'Email pending' : 'Reserved'}</td>
        <td>{ticket.order_status === 'paid' && ticket.status !== 'void' && <><button className="admin-view" onClick={() => act('resend', ticket.id, ticket.attendee_name)}>Resend</button> <button className="admin-view" onClick={() => act('void', ticket.id, ticket.attendee_name)}>Void</button></>}</td></tr>)}
    </tbody></table></div> : <div className="admin-empty"><h2>{query.q ? 'No matching tickets.' : 'No tickets sold yet.'}</h2></div>}
    {tickets.pages > 1 && <nav className="admin-pagination" aria-label="Ticket pages">{tickets.page > 1 ? <a href={href(tickets.page - 1)}>← Previous</a> : <span/>}<span>Page {tickets.page} of {tickets.pages}</span>{tickets.page < tickets.pages ? <a href={href(tickets.page + 1)}>Next →</a> : <span/>}</nav>}

    <PrivacyTools/>
    <p className="admin-note">Refunds are made in the Stripe dashboard; a full refund automatically voids that order’s tickets. All organiser actions are recorded in the audit log.</p>
  </section>;
}
