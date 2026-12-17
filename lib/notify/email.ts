/**
 * Transactional e-mail, optional by design.
 *
 * The storefront must never claim that a confirmation "was sent" when no e-mail
 * provider is configured, so every send reports its real outcome and the order
 * page only shows the claim when it actually happened.
 *
 * Configure with RESEND_API_KEY + EMAIL_FROM (e.g. "Assavendo <orders@example.com>").
 * EMAIL_REPLY_TO is optional.
 */

export interface EmailResult {
  sent: boolean;
  reason: 'sent' | 'not_configured' | 'failed';
  detail?: string;
}

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

interface OrderEmailInput {
  to: string;
  orderNumber: string;
  totalLabel: string;
  itemLines: Array<{ title: string; quantity: number; totalLabel: string }>;
  orderUrl: string;
  locale: 'fr' | 'en';
  hasDownloads: boolean;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

/** Sends the "payment confirmed" e-mail. Never throws: the caller records the outcome. */
export async function sendOrderPaidEmail(input: OrderEmailInput): Promise<EmailResult> {
  if (!emailConfigured()) return { sent: false, reason: 'not_configured' };
  const fr = input.locale === 'fr';
  const subject = fr
    ? `Commande ${input.orderNumber} confirmée — Assavendo`
    : `Order ${input.orderNumber} confirmed — Assavendo`;
  const rows = input.itemLines
    .map((line) => `<tr><td style="padding:6px 0">${escapeHtml(line.title)}</td><td style="padding:6px 0;text-align:right">× ${line.quantity}</td><td style="padding:6px 0;text-align:right">${escapeHtml(line.totalLabel)}</td></tr>`)
    .join('');
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#111;line-height:1.5">
  <h1 style="font-size:20px;margin:0 0 4px">${fr ? 'Paiement confirmé' : 'Payment confirmed'}</h1>
  <p style="margin:0 0 16px;color:#555">${fr ? 'Merci pour votre commande' : 'Thank you for your order'} <strong>${escapeHtml(input.orderNumber)}</strong>.</p>
  <table style="width:100%;border-collapse:collapse;margin:0 0 12px">${rows}</table>
  <p style="margin:0 0 16px;font-size:16px"><strong>${fr ? 'Total payé' : 'Total paid'} : ${escapeHtml(input.totalLabel)}</strong></p>
  <p style="margin:0 0 16px">
    ${input.hasDownloads
      ? (fr ? 'Vos téléchargements sont disponibles depuis la page de la commande.' : 'Your downloads are available on the order page.')
      : (fr ? 'Nous préparons l’expédition et vous recevrez le suivi dès l’envoi.' : 'We are preparing the shipment; tracking follows as soon as it ships.')}
  </p>
  <p style="margin:0 0 16px"><a href="${escapeHtml(input.orderUrl)}" style="color:#b4442a">${fr ? 'Voir ma commande' : 'View my order'}</a></p>
  <p style="margin:24px 0 0;font-size:12px;color:#777">Assavendo</p>
</body></html>`;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [input.to],
        subject,
        html,
        ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      return { sent: false, reason: 'failed', detail: `${res.status} ${detail}` };
    }
    return { sent: true, reason: 'sent' };
  } catch (error) {
    return { sent: false, reason: 'failed', detail: error instanceof Error ? error.message : 'unknown' };
  }
}
