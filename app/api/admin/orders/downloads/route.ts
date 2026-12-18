import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { createAdminClient } from '../../../../../lib/supabase/admin';
import { downloadUrl, ensureDownloadGrants, usableGrants } from '../../../../../lib/commerce/downloads';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sends the delivery e-mail again from the order screen.
 *
 * Two situations justify it: the buyer lost the e-mail, or the file was attached *after* the
 * payment. Missing grants are created first (idempotent), so the support never has to guess
 * whether a link exists.
 */
export async function POST(req: NextRequest) {
  const { user, isAdmin, aal2 } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  let body: { id?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const id = String(body.id ?? '');
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 });

  const sb = createAdminClient();
  const { data: order, error } = await sb
    .from('orders')
    .select('id, order_number, customer_email, locale, payment_status')
    .eq('id', id)
    .maybeSingle();
  if (error || !order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  if (order.payment_status !== 'paid') {
    return NextResponse.json(
      { error: 'Cette commande n’est pas payée : aucun lien ne peut être envoyé.' },
      { status: 409 },
    );
  }
  if (!order.customer_email) {
    return NextResponse.json({ error: 'Aucune adresse e-mail sur cette commande.' }, { status: 409 });
  }

  const delivery = await ensureDownloadGrants(id);
  const grants = usableGrants(delivery.grants);
  if (!grants.length) {
    return NextResponse.json(
      {
        error: delivery.pending
          ? 'Aucun fichier actif n’est attaché aux produits numériques de cette commande. Ajoutez le fichier dans la fiche produit, puis renvoyez.'
          : 'Aucun lien de téléchargement utilisable pour cette commande (révoqué, expiré ou quota atteint).',
        pending: delivery.pending,
      },
      { status: 409 },
    );
  }

  const locale = order.locale === 'en' ? 'en' : 'fr';
  const appUrl = (process.env.APP_URL ?? '').replace(/\/$/, '');
  const { sendDownloadEmail } = await import('../../../../../lib/notify/email');
  const mail = await sendDownloadEmail({
    to: order.customer_email,
    orderNumber: order.order_number,
    locale,
    orderUrl: `${appUrl}/${locale}/account`,
    downloads: grants.map((grant) => ({
      url: downloadUrl(grant.token, locale),
      title: grant.title,
      expiresAt: grant.expiresAt,
      maxDownloads: grant.maxDownloads,
      remaining: grant.maxDownloads === null ? null : Math.max(0, grant.maxDownloads - grant.downloadCount),
    })),
  });

  await sb.from('order_events').insert({
    order_id: id,
    type: mail.sent ? 'email_download_resent' : 'email_download_skipped',
    message: mail.sent
      ? `Delivery e-mail resent by an administrator to ${order.customer_email} with ${grants.length} link(s).`
      : mail.reason === 'not_configured'
        ? 'Delivery e-mail not sent: no e-mail provider is configured (RESEND_API_KEY / EMAIL_FROM).'
        : `Delivery e-mail failed: ${mail.detail ?? 'unknown error'}.`,
    metadata: { reason: mail.reason, links: grants.length, created: delivery.created, actor_id: user.id },
  });

  if (!mail.sent) {
    const message = mail.reason === 'not_configured'
      ? 'Aucun service d’e-mail n’est configuré (RESEND_API_KEY / EMAIL_FROM) : le lien n’a pas pu être envoyé.'
      : `L’envoi a échoué : ${mail.detail ?? 'erreur inconnue'}.`;
    return NextResponse.json({ error: message, links: grants.length }, { status: 502 });
  }

  return NextResponse.json({
    sent: true,
    to: order.customer_email,
    links: grants.length,
    created: delivery.created,
  });
}
