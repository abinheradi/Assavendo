/**
 * Alertes internes.
 *
 * Règle de base : un client ne voit jamais un message d'infrastructure (« Insufficient balance »,
 * code 10051, corrélation DNA…). Il voit « un incident technique, notre équipe est prévenue ».
 * Le détail réel part ici, vers la boîte de l'exploitant — immédiatement, tant que l'incident
 * est encore réparable.
 *
 * Destination : ADMIN_ALERT_EMAIL (recommandé) ou, à défaut, EMAIL_FROM. Ne lève jamais :
 * une alerte ne doit pas faire échouer un paiement déjà encaissé.
 */
import { emailConfigured, escapeHtml, sendEmail } from './email';

export interface AlertResult {
  sent: boolean;
  reason: 'sent' | 'not_configured' | 'failed';
  detail?: string;
}

export function alertRecipient(): string | null {
  const raw = process.env.ADMIN_ALERT_EMAIL || process.env.EMAIL_FROM || '';
  const match = raw.match(/[^\s<>",;]+@[^\s<>",;]+\.[^\s<>",;]{2,}/);
  return match ? match[0] : null;
}

export async function alertAdmin(input: {
  subject: string;
  summary: string;
  fields?: Array<[string, string | number | null | undefined]>;
  action?: string;
}): Promise<AlertResult> {
  const to = alertRecipient();
  if (!to || !emailConfigured()) {
    console.error('[ALERTE]', input.subject, input.summary, input.fields ?? []);
    return { sent: false, reason: 'not_configured' };
  }

  const rows = (input.fields ?? [])
    .filter(([, value]) => value !== null && value !== undefined && String(value) !== '')
    .map(([label, value]) => `<tr><td style="padding:4px 12px 4px 0;color:#6b6b6b">${escapeHtml(label)}</td><td style="padding:4px 0;font-weight:600">${escapeHtml(String(value))}</td></tr>`)
    .join('');

  const html = `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:14px;line-height:1.55;color:#161616">
    <p style="margin:0 0 12px"><strong>${escapeHtml(input.subject)}</strong></p>
    <p style="margin:0 0 14px">${escapeHtml(input.summary)}</p>
    ${rows ? `<table style="border-collapse:collapse;font-size:13px">${rows}</table>` : ''}
    ${input.action ? `<p style="margin:16px 0 0;padding:10px 12px;background:#f4f4f2;border-radius:6px;font-size:13px">${escapeHtml(input.action)}</p>` : ''}
    <p style="margin:16px 0 0;color:#6b6b6b;font-size:12px">Alerte automatique — Assavendo.</p>
  </div>`;

  const text = [
    input.subject,
    '',
    input.summary,
    ...(input.fields ?? [])
      .filter(([, value]) => value !== null && value !== undefined && String(value) !== '')
      .map(([label, value]) => `${label} : ${value}`),
    ...(input.action ? ['', input.action] : []),
  ].join('\n');

  const result = await sendEmail({ to, subject: input.subject, html, text });
  if (!result.sent) {
    console.error('[ALERTE non envoyée]', input.subject, input.summary, input.fields ?? []);
  }
  return { sent: result.sent, reason: result.reason, detail: result.detail };
}
