import QRCode from 'qrcode';
import { ticketEmailFrom } from './runtime-config.mjs';
import { ticketUrl } from './ticket-tokens.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function qrPng(url) { return QRCode.toBuffer(url, { type: 'png', errorCorrectionLevel: 'M', margin: 2, width: 360 }); }

/**
 * Emails one attendee their QR ticket through Resend. The QR code is an inline (cid:) attachment,
 * so it shows without loading remote images. Returns 'sent', 'not-configured' or 'failed'.
 * The token is never logged.
 * @param {{id:string, attendee_name:string, attendee_email:string, tier_name:string, order_id:string}} ticket
 * @param {string} token
 * @param {{origin:string, eventName:string, eventWhen:string, eventWhere:string, buyerName?:string}} event
 */
export async function sendTicketEmail(ticket, token, event, env = process.env, send = fetch) {
  const key = env.RESEND_API_KEY?.trim();
  const from = ticketEmailFrom(env);
  if (!key || !from) return 'not-configured';
  const link = ticketUrl(token, event.origin);
  const privacy = new URL('/privacy', event.origin).href;
  const terms = new URL('/terms#tickets', event.origin).href;
  const reference = ticket.id.slice(0, 8).toUpperCase();
  try {
    const png = await qrPng(link);
    const boughtBy = event.buyerName && event.buyerName !== ticket.attendee_name ? `${event.buyerName} booked this ticket for you. ` : '';
    const text = [
      `Hi ${ticket.attendee_name},`, '',
      `Here is your ticket for ${event.eventName}.`, '',
      `Ticket: ${ticket.tier_name}`, `Name: ${ticket.attendee_name}`, `When: ${event.eventWhen}`, `Where: ${event.eventWhere}`, `Reference: ${reference}`, '',
      `Show the QR code in this email at the entrance, or open your ticket here: ${link}`,
      'Keep this link private: anyone with it can use your ticket.', '',
      `${boughtBy}We use your name and email to issue your ticket and admit you to the event. Privacy notice: ${privacy}`,
      `Ticket terms: ${terms}`,
    ].join('\n');
    const html = `<!doctype html><html><body style="margin:0;background:#f7f6f0;font-family:Arial,Helvetica,sans-serif;color:#21231e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td><p style="font-size:12px;letter-spacing:2px;margin:0 0 16px">BUILD EUROPE / YOUR TICKET</p>
<h1 style="font-size:26px;margin:0 0 8px">${escape(event.eventName)}</h1>
<p style="margin:0 0 24px;color:#62655c">${escape(event.eventWhen)} · ${escape(event.eventWhere)}</p>
<p style="margin:0 0 4px"><strong>${escape(ticket.attendee_name)}</strong></p>
<p style="margin:0 0 24px">${escape(ticket.tier_name)} · Ref ${escape(reference)}</p>
<p style="text-align:center;margin:0 0 16px"><img src="cid:ticket-qr" width="260" height="260" alt="QR code for your ticket" style="display:inline-block"></p>
<p style="text-align:center;margin:0 0 24px"><a href="${escape(link)}" style="color:#21231e">Open your ticket in a browser</a></p>
<p style="font-size:13px;color:#62655c;margin:0 0 12px">Show this QR code at the entrance. Keep it private: anyone with it can use your ticket.</p>
<p style="font-size:12px;color:#62655c;margin:0">${escape(boughtBy)}We use your name and email to issue your ticket and admit you to the event. <a href="${escape(privacy)}" style="color:#62655c">Privacy notice</a> · <a href="${escape(terms)}" style="color:#62655c">Ticket terms</a></p>
</td></tr></table></td></tr></table></body></html>`;
    const response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': `build-europe-ticket-${ticket.id}-${token.slice(0, 12)}` },
      body: JSON.stringify({
        from, to: [ticket.attendee_email], reply_to: 'info@buildeurope.io',
        subject: `Your ticket: ${event.eventName}`, text, html,
        attachments: [{ filename: 'ticket-qr.png', content: png.toString('base64'), content_type: 'image/png', content_id: 'ticket-qr' }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    return response.ok ? 'sent' : 'failed';
  } catch { return 'failed'; }
}
