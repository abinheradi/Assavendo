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

/**
 * Envoi brut, réutilisable par les messages qui n'ont pas la forme d'une commande (rappels de
 * renouvellement, reçus de domaine). Ne lève jamais : l'appelant enregistre le résultat.
 */
export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
}): Promise<EmailResult> {
  if (!emailConfigured()) return { sent: false, reason: 'not_configured' };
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
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...((input.replyTo ?? process.env.EMAIL_REPLY_TO) ? { reply_to: input.replyTo ?? process.env.EMAIL_REPLY_TO } : {}),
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

export { escapeHtml };

interface OrderEmailInput {
  to: string;
  orderNumber: string;
  totalLabel: string;
  itemLines: Array<{ title: string; quantity: number; totalLabel: string }>;
  orderUrl: string;
  locale: 'fr' | 'en';
  hasDownloads: boolean;
  /** Signed one-time-capability links created for this order. */
  downloads?: Array<{ url: string; title: string; expiresAt: string | null; maxDownloads: number | null }>;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

/**
 * Sends the "payment confirmed" e-mail. Never throws: the caller records the outcome.
 * Written as a shop notification, not a marketing message: what was bought, what was
 * charged, what happens next, and where to ask a question.
 */
export async function sendOrderPaidEmail(input: OrderEmailInput): Promise<EmailResult> {
  if (!emailConfigured()) return { sent: false, reason: 'not_configured' };
  const fr = input.locale === 'fr';
  const subject = fr
    ? `Commande ${input.orderNumber} payée : la suite, étape par étape`
    : `Order ${input.orderNumber} paid: what happens next`;

  const rows = input.itemLines
    .map(
      (line) =>
        `<tr><td style="padding:7px 0;border-bottom:1px solid #eee">${escapeHtml(line.title)}</td>` +
        `<td style="padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">× ${line.quantity}</td>` +
        `<td style="padding:7px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${escapeHtml(line.totalLabel)}</td></tr>`,
    )
    .join('');

  const nextSteps = input.hasDownloads
    ? (fr
      ? 'Vos fichiers sont disponibles immédiatement depuis la page de la commande. Le lien reste accessible depuis votre compte, avec le nombre de téléchargements restants et sa date d’expiration.'
      : 'Your files are available right away on the order page. The link stays reachable from your account, along with the remaining downloads and its expiry date.')
    : (fr
      ? 'Nous préparons l’expédition avec le fournisseur. Dès que le colis part, le numéro de suivi apparaît sur la page de la commande et nous vous envoyons un second e-mail.'
      : 'We are preparing the shipment with the supplier. As soon as the parcel leaves, the tracking number appears on the order page and we send you a second e-mail.');

  /* The buyer must be able to download from the e-mail itself: waiting for the order page
     is where digital orders lose buyers. The link is the capability, so it is shown once,
     with its limits written next to it. */
  const links = input.downloads ?? [];
  const linkBlock = links.length
    ? `<div style="margin:0 0 20px;padding:14px 16px;border:1px solid #e7e2d8;border-radius:8px;background:#fbf9f5">
        <p style="margin:0 0 10px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#8a857c">${fr ? 'Vos fichiers' : 'Your files'}</p>
        ${links
          .map((link) => {
            const limits = [
              link.maxDownloads ? (fr ? `${link.maxDownloads} téléchargements` : `${link.maxDownloads} downloads`) : (fr ? 'téléchargements illimités' : 'unlimited downloads'),
              link.expiresAt
                ? `${fr ? 'valable jusqu’au' : 'valid until'} ${new Date(link.expiresAt).toLocaleDateString(fr ? 'fr-FR' : 'en-GB')}`
                : (fr ? 'sans date d’expiration' : 'no expiry'),
            ].join(fr ? ' · ' : ' · ');
            return `<p style="margin:0 0 10px"><a href="${escapeHtml(link.url)}" style="display:inline-block;background:#1d1b18;color:#fff;text-decoration:none;padding:9px 14px;border-radius:6px;font-size:14px">${fr ? 'Télécharger' : 'Download'}, ${escapeHtml(link.title)}</a><br><span style="font-size:12px;color:#6b665e">${escapeHtml(limits)}</span></p>`;
          })
          .join('')}
        <p style="margin:6px 0 0;font-size:12px;color:#6b665e">${fr
          ? 'Ce lien vous est personnel. Il reste accessible depuis votre commande et votre compte.'
          : 'This link is personal to you. It stays available from your order and your account.'}</p>
      </div>`
    : '';

  const html = `<!doctype html><html lang="${fr ? 'fr' : 'en'}"><body style="margin:0;padding:24px;background:#f7f5f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1b18;line-height:1.55">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:10px;padding:28px">
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8a857c">Assavendo</p>
    <h1 style="margin:0 0 6px;font-size:21px">${fr ? 'Paiement reçu, commande confirmée' : 'Payment received, order confirmed'}</h1>
    <p style="margin:0 0 20px;color:#555">${fr ? 'Commande' : 'Order'} <strong>${escapeHtml(input.orderNumber)}</strong></p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 12px;font-size:14px">
      <thead><tr>
        <th style="text-align:left;padding-bottom:6px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#8a857c">${fr ? 'Article' : 'Item'}</th>
        <th style="text-align:right;padding-bottom:6px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#8a857c">${fr ? 'Qté' : 'Qty'}</th>
        <th style="text-align:right;padding-bottom:6px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#8a857c">${fr ? 'Montant' : 'Amount'}</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p style="margin:0 0 20px;font-size:16px">${fr ? 'Total débité' : 'Total charged'} : <strong>${escapeHtml(input.totalLabel)}</strong></p>
    ${linkBlock}
    <h2 style="margin:0 0 6px;font-size:15px">${fr ? 'Et maintenant ?' : 'What happens next'}</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#333">${nextSteps}</p>
    <p style="margin:0 0 24px"><a href="${escapeHtml(input.orderUrl)}" style="display:inline-block;background:#b4442a;color:#fff;text-decoration:none;padding:11px 18px;border-radius:6px;font-size:14px">${fr ? 'Ouvrir ma commande' : 'Open my order'}</a></p>
    <p style="margin:0 0 6px;font-size:13px;color:#555">${fr
      ? 'Une question sur cette commande ? Répondez simplement à cet e-mail : la réponse arrive dans notre boîte support et nous répondons sous un jour ouvré.'
      : 'A question about this order? Just reply to this e-mail: it reaches our support inbox and we answer within one business day.'}</p>
    <p style="margin:18px 0 0;font-size:12px;color:#8a857c;border-top:1px solid #eee;padding-top:12px">${fr
      ? 'Assavendo, boutique en ligne éditée au Royaume-Uni. Ce message concerne votre commande ; il n’est pas une newsletter.'
      : 'Assavendo, online store registered in the United Kingdom. This message concerns your order; it is not a newsletter.'}</p>
  </div>
</body></html>`;

  const text = [
    fr ? 'Paiement reçu, commande confirmée' : 'Payment received, order confirmed',
    `${fr ? 'Commande' : 'Order'} ${input.orderNumber}`,
    '',
    ...input.itemLines.map((line) => `- ${line.title} × ${line.quantity} : ${line.totalLabel}`),
    '',
    `${fr ? 'Total débité' : 'Total charged'} : ${input.totalLabel}`,
    '',
    nextSteps,
    '',
    ...(links.length
      ? [fr ? 'Vos fichiers :' : 'Your files:', ...links.map((link) => `- ${link.title} : ${link.url}`), '']
      : []),
    `${fr ? 'Votre commande' : 'Your order'} : ${input.orderUrl}`,
    '',
    fr ? 'Une question ? Répondez à cet e-mail, nous répondons sous un jour ouvré.' : 'A question? Reply to this e-mail, we answer within one business day.',
    'Assavendo',
  ].join('\n');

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
        text,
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

export interface DownloadEmailInput {
  to: string;
  orderNumber: string;
  locale: 'fr' | 'en';
  orderUrl: string;
  downloads: Array<{ url: string; title: string; expiresAt: string | null; maxDownloads: number | null; remaining?: number | null }>;
}

/**
 * The delivery e-mail: nothing but the files.
 *
 * The receipt already links the order page, but a buyer who has just paid expects a message
 * that *is* the download — one button per file, its limits written next to it. Kept separate so
 * it can be resent alone from the order screen when a link is lost or a file is added later.
 */
export async function sendDownloadEmail(input: DownloadEmailInput): Promise<EmailResult> {
  if (!emailConfigured()) return { sent: false, reason: 'not_configured' };
  const fr = input.locale === 'fr';
  const subject = fr
    ? `Vos fichiers, commande ${input.orderNumber}`
    : `Your files, order ${input.orderNumber}`;

  const buttons = input.downloads
    .map((link) => {
      const limits = [
        link.remaining && link.remaining > 1
          ? (fr ? `${link.remaining} téléchargements restants` : `${link.remaining} downloads left`)
          : link.maxDownloads
            ? (fr ? `${link.maxDownloads} téléchargement(s) au total` : `${link.maxDownloads} download(s) in total`)
            : (fr ? 'téléchargements illimités' : 'unlimited downloads'),
        link.expiresAt
          ? `${fr ? 'valable jusqu’au' : 'valid until'} ${new Date(link.expiresAt).toLocaleDateString(fr ? 'fr-FR' : 'en-GB')}`
          : (fr ? 'sans date d’expiration' : 'no expiry'),
      ].join(' · ');
      return `<div style="margin:0 0 14px">
        <a href="${escapeHtml(link.url)}" style="display:inline-block;background:#1d1b18;color:#fff;text-decoration:none;padding:11px 16px;border-radius:6px;font-size:14px;font-weight:600">${fr ? 'Télécharger' : 'Download'}, ${escapeHtml(link.title)}</a>
        <div style="margin-top:5px;font-size:12px;color:#6b665e">${escapeHtml(limits)}</div>
      </div>`;
    })
    .join('');

  const html = `<!doctype html><html lang="${fr ? 'fr' : 'en'}"><body style="margin:0;padding:24px;background:#f7f5f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1b18;line-height:1.55">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:10px;padding:28px">
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8a857c">Assavendo</p>
    <h1 style="margin:0 0 6px;font-size:21px">${fr ? 'Vos fichiers sont prêts' : 'Your files are ready'}</h1>
    <p style="margin:0 0 20px;color:#555">${fr ? 'Commande' : 'Order'} <strong>${escapeHtml(input.orderNumber)}</strong></p>
    <div style="padding:16px;border:1px solid #e7e2d8;border-radius:8px;background:#fbf9f5">${buttons}</div>
    <p style="margin:18px 0 8px;font-size:13px;color:#555">${fr
      ? 'Ces liens vous sont personnels : ne les transférez pas. Si un téléchargement échoue, réessayez dans une minute, l’essai raté ne consomme pas un droit.'
      : 'These links are personal to you: do not forward them. If a download fails, try again in a minute, a failed attempt does not use up a download.'}</p>
    <p style="margin:0 0 22px"><a href="${escapeHtml(input.orderUrl)}" style="display:inline-block;border:1px solid #d8d1c4;color:#1d1b18;text-decoration:none;padding:10px 16px;border-radius:6px;font-size:14px">${fr ? 'Voir ma commande' : 'View my order'}</a></p>
    <p style="margin:0 0 6px;font-size:13px;color:#555">${fr
      ? 'Un souci avec un fichier ? Répondez à cet e-mail : la réponse arrive dans notre boîte support et nous répondons sous un jour ouvré.'
      : 'A problem with a file? Reply to this e-mail: it reaches our support inbox and we answer within one business day.'}</p>
    <p style="margin:18px 0 0;font-size:12px;color:#8a857c;border-top:1px solid #eee;padding-top:12px">${fr
      ? 'Assavendo, boutique en ligne éditée au Royaume-Uni. Ce message concerne votre commande ; il n’est pas une newsletter.'
      : 'Assavendo, online store registered in the United Kingdom. This message concerns your order; it is not a newsletter.'}</p>
  </div>
</body></html>`;

  const text = [
    fr ? 'Vos fichiers sont prêts' : 'Your files are ready',
    `${fr ? 'Commande' : 'Order'} ${input.orderNumber}`,
    '',
    ...input.downloads.map((link) => `- ${link.title} : ${link.url}`),
    '',
    `${fr ? 'Votre commande' : 'Your order'} : ${input.orderUrl}`,
    '',
    'Assavendo',
  ].join('\n');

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
        text,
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

export interface InvoiceEmailInput {
  to: string;
  orderNumber: string;
  invoiceNumber: string | null;
  invoiceUrl: string | null;
  locale: 'fr' | 'en';
  domainNames: string[];
}

/**
 * La facture, envoyée après un achat de domaine.
 *
 * Le client a payé : il doit recevoir le document sans le demander. Le lien pointe vers le PDF
 * Stripe — nous n'imprimons pas de facture nous-mêmes, ce serait une deuxième vérité comptable.
 */
export async function sendInvoiceEmail(input: InvoiceEmailInput): Promise<EmailResult> {
  if (!emailConfigured()) return { sent: false, reason: 'not_configured' };
  const fr = input.locale === 'fr';
  const subject = fr
    ? `Votre facture, commande ${input.orderNumber}`
    : `Your invoice, order ${input.orderNumber}`;

  const domainLine = input.domainNames.length
    ? `<p style="margin:0 0 14px;color:#555">${fr ? 'Domaine' : 'Domain'} : <strong>${input.domainNames.map(escapeHtml).join(', ')}</strong></p>`
    : '';

  const html = `<!doctype html><html lang="${fr ? 'fr' : 'en'}"><body style="margin:0;padding:24px;background:#f7f5f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1b18;line-height:1.55">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:10px;padding:28px">
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8a857c">Assavendo</p>
    <h1 style="margin:0 0 12px;font-size:21px">${fr ? 'Votre facture est prête' : 'Your invoice is ready'}</h1>
    <p style="margin:0 0 12px;color:#555">${fr ? 'Commande' : 'Order'} <strong>${escapeHtml(input.orderNumber)}</strong>${input.invoiceNumber ? ` · ${fr ? 'facture' : 'invoice'} ${escapeHtml(input.invoiceNumber)}` : ''}</p>
    ${domainLine}
    ${input.invoiceUrl
      ? `<p style="margin:0 0 22px"><a href="${escapeHtml(input.invoiceUrl)}" style="display:inline-block;background:#1d1b18;color:#fff;text-decoration:none;padding:11px 16px;border-radius:6px;font-size:14px;font-weight:600">${fr ? 'Télécharger ma facture (PDF)' : 'Download my invoice (PDF)'}</a></p>`
      : `<p style="margin:0 0 22px;color:#555">${fr ? 'La facture sera disponible depuis votre commande.' : 'The invoice will be available from your order.'}</p>`}
    <p style="margin:0;font-size:13px;color:#555">${fr
      ? 'Conservez ce document : il tient lieu de justificatif d’achat. Le renouvellement de votre domaine sera facturé séparément, à chaque échéance.'
      : 'Keep this document: it is your proof of purchase. Your domain renewal will be invoiced separately, at each term.'}</p>
    <p style="margin:18px 0 0;font-size:12px;color:#8a857c;border-top:1px solid #eee;padding-top:12px">Assavendo, ce message concerne votre commande ; il n’est pas une newsletter.</p>
  </div>
</body></html>`;

  const text = [
    subject,
    `${fr ? 'Commande' : 'Order'} ${input.orderNumber}`,
    input.invoiceUrl ? `${fr ? 'Facture' : 'Invoice'} : ${input.invoiceUrl}` : '',
    '',
    'Assavendo',
  ].filter(Boolean).join('\n');

  return sendEmail({ to: input.to, subject, html, text });
}

interface DomainActiveEmailInput {
  to: string;
  domain: string;
  orderNumber: string | null;
  locale: 'fr' | 'en';
  expiresAt: string | null;
  /** Espace client où le domaine se gère (DNS, verrou, transfert). */
  manageUrl: string;
}

/**
 * « Votre domaine est en ligne. »
 *
 * Le client vient de payer un nom : ce message lui dit que c'est fait, jusqu'à quand il est
 * valable, et où il gère lui-même ses enregistrements DNS. Il arrive au même moment que
 * l'enregistrement chez le registraire — pas une promesse, une constatation.
 */
export async function sendDomainActiveEmail(input: DomainActiveEmailInput): Promise<EmailResult> {
  const fr = input.locale !== 'en';
  const expiry = input.expiresAt
    ? new Date(input.expiresAt).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { day: '2-digit', month: 'long', year: 'numeric' })
    : null;

  const subject = fr
    ? `${input.domain} est enregistré à votre nom`
    : `${input.domain} is registered in your name`;

  const lines = fr
    ? [
        `Bonjour,`,
        `Votre domaine ${input.domain} vient d'être enregistré à votre nom chez le registraire.`,
        expiry ? `Il est valable jusqu'au ${expiry} ; nous vous prévenons avant l'échéance pour le renouvellement.` : `Nous vous prévenons avant l'échéance pour le renouvellement.`,
        `Vous gérez vous-même vos enregistrements DNS (site, sous-domaine, e-mail, vérification) depuis votre compte, sans nous écrire.`,
        `Gérer mon domaine : ${input.manageUrl}`,
        `Un e-mail du registraire peut vous demander de confirmer vos coordonnées : c'est la seule démarche obligatoire, sous 15 jours.`,
      ]
    : [
        `Hello,`,
        `Your domain ${input.domain} has just been registered in your name at the registry.`,
        expiry ? `It is valid until ${expiry}; we will warn you before it expires.` : `We will warn you before it expires.`,
        `You manage your own DNS records (website, subdomain, e-mail, verification) from your account, without contacting us.`,
        `Manage my domain: ${input.manageUrl}`,
        `The registrar may e-mail you to confirm your details: that is the only mandatory step, within 15 days.`,
      ];

  const para = (text: string) => `<p style="margin:0 0 12px;color:#33302b;font-size:15px;line-height:1.55">${escapeHtml(text)}</p>`;
  const html = `<div style="font-family:Inter,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px">
    <h1 style="margin:0 0 16px;font-size:20px;color:#1f1d19">${escapeHtml(subject)}</h1>
    ${lines.slice(0, 4).map(para).join('')}
    <p style="margin:20px 0"><a href="${escapeHtml(input.manageUrl)}" style="display:inline-block;background:#c8552c;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">${fr ? 'Gérer mon domaine' : 'Manage my domain'}</a></p>
    ${para(lines[5])}
    ${input.orderNumber ? `<p style="margin:0;color:#8a8175;font-size:12.5px">${fr ? 'Commande' : 'Order'} ${escapeHtml(input.orderNumber)}</p>` : ''}
  </div>`;

  return sendEmail({
    to: input.to,
    subject,
    html,
    text: lines.join('\n\n'),
  });
}
