/**
 * Messages de renouvellement envoyés au client — et une seule fois chacun.
 *
 * Trois moments comptent : prévenir avant l'échéance (pour que le client puisse arrêter ou
 * changer de carte), confirmer après le renouvellement (avec la facture), et alerter quand le
 * paiement échoue (sinon le client découvre le problème le jour où son site tombe).
 *
 * `domain_notices` porte l'unicité (domaine, échéance, type) : un cron rejoué ne renvoie pas
 * deux rappels. Un envoi raté n'est pas réessayé indéfiniment : il est tracé, et l'admin le voit.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { emailConfigured, escapeHtml, sendEmail } from '../notify/email';

export type NoticeKind = 'reminder_30' | 'reminder_7' | 'renewed' | 'payment_failed' | 'expired' | 'manual_action';

interface NoticeBase {
  sb: SupabaseClient;
  registrationId: string;
  domain: string;
  termEnd: string;
  email: string;
  locale?: 'fr' | 'en';
}

function money(minor: number | null | undefined, currency: string | null | undefined, locale: 'fr' | 'en'): string {
  if (typeof minor !== 'number') return '—';
  const amount = minor / 100;
  try {
    return new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-GB', {
      style: 'currency',
      currency: (currency || 'USD').toUpperCase(),
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${(currency || 'USD').toUpperCase()}`;
  }
}

function accountUrl(locale: 'fr' | 'en'): string {
  const base = (process.env.APP_URL || 'https://www.assavendo.store').replace(/\/$/, '');
  return `${base}/${locale}/account`;
}

/**
 * Réserve le droit d'envoyer : renvoie false si ce message existe déjà pour cette échéance.
 * L'insertion est la serrure — deux exécutions simultanées n'en envoient qu'une.
 */
async function claim(base: NoticeBase, kind: NoticeKind): Promise<string | null> {
  const { data, error } = await base.sb
    .from('domain_notices')
    .insert({
      registration_id: base.registrationId,
      domain_name: base.domain,
      term_end: base.termEnd,
      kind,
      status: 'skipped',
      detail: 'envoi en cours',
    })
    .select('id')
    .maybeSingle();
  if (error || !data) return null;
  return data.id as string;
}

async function settle(sb: SupabaseClient, noticeId: string, sent: boolean, detail?: string) {
  await sb
    .from('domain_notices')
    .update({ status: sent ? 'sent' : 'failed', detail: detail?.slice(0, 300) ?? null })
    .eq('id', noticeId);
}

function layout(title: string, intro: string, rows: string, footer: string, ctaUrl: string, ctaLabel: string): string {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f7f5f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1b18;line-height:1.55">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:10px;padding:28px">
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8a857c">Assavendo</p>
    <h1 style="margin:0 0 10px;font-size:21px">${title}</h1>
    <p style="margin:0 0 18px;color:#555">${intro}</p>
    <div style="padding:14px 16px;border:1px solid #e7e2d8;border-radius:8px;background:#fbf9f5;font-size:14px">${rows}</div>
    <p style="margin:20px 0"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#1d1b18;color:#fff;text-decoration:none;padding:11px 16px;border-radius:6px;font-size:14px;font-weight:600">${ctaLabel}</a></p>
    <p style="margin:0;font-size:13px;color:#555">${footer}</p>
    <p style="margin:18px 0 0;font-size:12px;color:#8a857c;border-top:1px solid #eee;padding-top:12px">Assavendo — ce message concerne votre domaine ; il n’est pas une newsletter.</p>
  </div>
</body></html>`;
}

export async function sendRenewalReminder(input: NoticeBase & {
  amountMinor: number | null;
  currency: string | null;
  daysLeft: number;
  card?: { brand: string | null; last4: string | null } | null;
}): Promise<boolean> {
  if (!emailConfigured()) return false;
  const locale = input.locale ?? 'fr';
  const fr = locale === 'fr';
  const kind: NoticeKind = input.daysLeft <= 10 ? 'reminder_7' : 'reminder_30';
  const noticeId = await claim(input, kind);
  if (!noticeId) return false;

  const date = new Date(input.termEnd).toLocaleDateString(fr ? 'fr-FR' : 'en-GB');
  const price = money(input.amountMinor, input.currency, locale);
  const card = input.card?.last4 ? `${(input.card.brand || '').toUpperCase()} •••• ${input.card.last4}` : (fr ? 'votre carte enregistrée' : 'your saved card');

  const subject = fr
    ? `Votre domaine ${input.domain} sera renouvelé le ${date}`
    : `Your domain ${input.domain} renews on ${date}`;

  const rows = fr
    ? `<div><strong>Domaine</strong> — ${escapeHtml(input.domain)}</div>
       <div style="margin-top:6px"><strong>Renouvellement</strong> — ${escapeHtml(date)}</div>
       <div style="margin-top:6px"><strong>Montant</strong> — ${escapeHtml(price)}</div>
       <div style="margin-top:6px"><strong>Moyen de paiement</strong> — ${escapeHtml(card)}</div>`
    : `<div><strong>Domain</strong> — ${escapeHtml(input.domain)}</div>
       <div style="margin-top:6px"><strong>Renewal</strong> — ${escapeHtml(date)}</div>
       <div style="margin-top:6px"><strong>Amount</strong> — ${escapeHtml(price)}</div>
       <div style="margin-top:6px"><strong>Payment method</strong> — ${escapeHtml(card)}</div>`;

  const intro = fr
    ? `Dans ${input.daysLeft} jour(s), nous renouvelons votre domaine et débitons le moyen de paiement enregistré. Rien à faire si vous voulez le garder — mais si vous préférez ne pas renouveler, ou changer de carte, c’est encore le moment.`
    : `In ${input.daysLeft} day(s) we will renew your domain and charge the saved payment method. Nothing to do if you want to keep it — but if you would rather not renew, or change your card, now is the time.`;

  const footer = fr
    ? 'Le montant peut varier légèrement si le tarif de l’extension change avant l’échéance. Aucun autre prélèvement n’est effectué : un renouvellement couvre une année.'
    : 'The amount may vary slightly if the extension price changes before the renewal date. No other charge is made: one renewal covers one year.';

  const html = layout(
    fr ? 'Votre domaine arrive à échéance' : 'Your domain is coming up for renewal',
    intro, rows, footer, accountUrl(locale),
    fr ? 'Gérer mon domaine' : 'Manage my domain',
  );
  const text = [subject, '', fr ? `Domaine : ${input.domain}` : `Domain: ${input.domain}`, `${fr ? 'Montant' : 'Amount'} : ${price}`, accountUrl(locale)].join('\n');

  const result = await sendEmail({ to: input.email, subject, html, text });
  await settle(input.sb, noticeId, result.sent, result.detail ?? result.reason);
  return result.sent;
}

export async function sendRenewalReceipt(input: NoticeBase & {
  amountMinor: number | null;
  currency: string | null;
  newExpiry: string | null;
  invoicePdfUrl: string | null;
  invoiceHostedUrl: string | null;
  invoiceNumber: string | null;
}): Promise<boolean> {
  if (!emailConfigured()) return false;
  const locale = input.locale ?? 'fr';
  const fr = locale === 'fr';
  const noticeId = await claim(input, 'renewed');
  if (!noticeId) return false;

  const price = money(input.amountMinor, input.currency, locale);
  const next = input.newExpiry ? new Date(input.newExpiry).toLocaleDateString(fr ? 'fr-FR' : 'en-GB') : '—';
  const invoiceLink = input.invoicePdfUrl || input.invoiceHostedUrl;

  const subject = fr
    ? `Domaine ${input.domain} renouvelé jusqu’au ${next}`
    : `Domain ${input.domain} renewed until ${next}`;

  const rows = fr
    ? `<div><strong>Domaine</strong> — ${escapeHtml(input.domain)}</div>
       <div style="margin-top:6px"><strong>Nouvelle échéance</strong> — ${escapeHtml(next)}</div>
       <div style="margin-top:6px"><strong>Montant débité</strong> — ${escapeHtml(price)}</div>
       ${input.invoiceNumber ? `<div style="margin-top:6px"><strong>Facture</strong> — ${escapeHtml(input.invoiceNumber)}</div>` : ''}`
    : `<div><strong>Domain</strong> — ${escapeHtml(input.domain)}</div>
       <div style="margin-top:6px"><strong>New expiry</strong> — ${escapeHtml(next)}</div>
       <div style="margin-top:6px"><strong>Amount charged</strong> — ${escapeHtml(price)}</div>
       ${input.invoiceNumber ? `<div style="margin-top:6px"><strong>Invoice</strong> — ${escapeHtml(input.invoiceNumber)}</div>` : ''}`;

  const intro = fr
    ? 'Votre domaine a été renouvelé automatiquement, comme vous l’avez autorisé. Il est à vous pour une année de plus, sans coupure.'
    : 'Your domain has been renewed automatically, as you authorised. It is yours for another year, with no interruption.';

  const footer = invoiceLink
    ? (fr
        ? `Votre facture est disponible : ${invoiceLink}`
        : `Your invoice is available: ${invoiceLink}`)
    : (fr
        ? 'La facture suit dans un message séparé.'
        : 'The invoice follows in a separate message.');

  const html = layout(
    fr ? 'Domaine renouvelé' : 'Domain renewed',
    intro, rows, escapeHtml(footer), invoiceLink ?? accountUrl(locale),
    invoiceLink ? (fr ? 'Télécharger ma facture' : 'Download my invoice') : (fr ? 'Voir mon domaine' : 'View my domain'),
  );
  const text = [subject, `${fr ? 'Montant' : 'Amount'} : ${price}`, invoiceLink ?? accountUrl(locale)].join('\n');

  const result = await sendEmail({ to: input.email, subject, html, text });
  await settle(input.sb, noticeId, result.sent, result.detail ?? result.reason);
  return result.sent;
}

export async function sendRenewalFailed(input: NoticeBase & {
  amountMinor: number | null;
  currency: string | null;
  reason: string;
  attemptsLeft: number;
}): Promise<boolean> {
  if (!emailConfigured()) return false;
  const locale = input.locale ?? 'fr';
  const fr = locale === 'fr';
  const noticeId = await claim(input, 'payment_failed');
  if (!noticeId) return false;

  const price = money(input.amountMinor, input.currency, locale);
  const date = new Date(input.termEnd).toLocaleDateString(fr ? 'fr-FR' : 'en-GB');

  const subject = fr
    ? `Action requise : le renouvellement de ${input.domain} n’a pas abouti`
    : `Action needed: the renewal of ${input.domain} did not go through`;

  const rows = fr
    ? `<div><strong>Domaine</strong> — ${escapeHtml(input.domain)}</div>
       <div style="margin-top:6px"><strong>Échéance</strong> — ${escapeHtml(date)}</div>
       <div style="margin-top:6px"><strong>Montant tenté</strong> — ${escapeHtml(price)}</div>
       <div style="margin-top:6px"><strong>Raison</strong> — ${escapeHtml(input.reason)}</div>`
    : `<div><strong>Domain</strong> — ${escapeHtml(input.domain)}</div>
       <div style="margin-top:6px"><strong>Renewal date</strong> — ${escapeHtml(date)}</div>
       <div style="margin-top:6px"><strong>Amount attempted</strong> — ${escapeHtml(price)}</div>
       <div style="margin-top:6px"><strong>Reason</strong> — ${escapeHtml(input.reason)}</div>`;

  const intro = fr
    ? `Nous n’avons pas pu débiter votre moyen de paiement pour renouveler ${input.domain}. Votre domaine reste actif jusqu’au ${date} : mettez à jour votre carte avant cette date et nous retenterons automatiquement.`
    : `We could not charge your payment method to renew ${input.domain}. Your domain stays active until ${date}: update your card before then and we will try again automatically.`;

  const footer = fr
    ? `Tentatives restantes : ${input.attemptsLeft}. Si le paiement échoue encore, le domaine expirera à la date prévue et ne sera plus protégé.`
    : `Attempts left: ${input.attemptsLeft}. If payment fails again, the domain will expire on the scheduled date and will no longer be protected.`;

  const html = layout(
    fr ? 'Le renouvellement n’a pas abouti' : 'Renewal did not go through',
    intro, rows, footer, accountUrl(locale),
    fr ? 'Mettre à jour ma carte' : 'Update my card',
  );
  const text = [subject, intro, accountUrl(locale)].join('\n\n');

  const result = await sendEmail({ to: input.email, subject, html, text });
  await settle(input.sb, noticeId, result.sent, result.detail ?? result.reason);
  return result.sent;
}
