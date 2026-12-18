import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A buyer who clicks an expired or used-up link must land on a page that explains it and
 * offers a way out, never on raw JSON.
 */
function problemPage(locale: string, title: string, detail: string, status: number) {
  const fr = locale !== 'en';
  const html = `<!doctype html><html lang="${fr ? 'fr' : 'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title} — Assavendo</title></head>
<body style="margin:0;background:#faf7f1;color:#1d1b18;font-family:system-ui,-apple-system,'Segoe UI',sans-serif">
<main style="max-width:560px;margin:0 auto;padding:64px 24px">
<p style="margin:0 0 12px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#8a857c">Assavendo</p>
<h1 style="margin:0 0 14px;font-size:1.6rem;line-height:1.25">${title}</h1>
<p style="margin:0 0 26px;font-size:0.98rem;line-height:1.6;color:#4a453d">${detail}</p>
<p style="margin:0 0 12px">
<a href="/${fr ? 'fr' : 'en'}/account" style="display:inline-block;background:#1d1b18;color:#fff;text-decoration:none;padding:11px 18px;border-radius:6px;font-size:14px;margin-right:8px">${fr ? 'Mes téléchargements' : 'My downloads'}</a>
<a href="mailto:contact@assavendo.store" style="display:inline-block;border:1px solid #d8d1c4;color:#1d1b18;text-decoration:none;padding:10px 17px;border-radius:6px;font-size:14px">${fr ? 'Écrire au support' : 'Contact support'}</a>
</p>
<p style="margin:22px 0 0;font-size:12px;color:#8a857c">${fr
      ? 'Si vous venez de payer, le lien envoyé par e-mail est valable une seule fois par téléchargement autorisé.'
      : 'If you have just paid, the link sent by e-mail is valid only for the downloads you were allowed.'}</p>
</main></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

/**
 * Private digital delivery endpoint. The unguessable grant token is the capability.
 * Every access consumes one download atomically, is journaled, then issues a short-lived
 * signed URL from private storage. Files are never publicly addressable.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  if (!UUID_RE.test(token)) {
    return problemPage(locale, locale === 'fr' ? 'Lien invalide' : 'Invalid link',
      locale === 'fr'
        ? 'Cette adresse ne correspond à aucun téléchargement. Vérifiez le lien reçu par e-mail ou retrouvez vos fichiers dans votre compte.'
        : 'This address does not match any download. Check the link in your e-mail or find your files in your account.', 400);
  }
  const sb = createAdminClient();
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
  const ipHash = createHash('sha256').update(ip).digest('hex').slice(0, 32);
  const userAgent = request.headers.get('user-agent') ?? '';

  const consume = (value: string) =>
    sb.rpc('av_consume_download', {
      p_token: value,
      p_ip_hash: ipHash,
      p_user_agent: userAgent.slice(0, 300),
    });

  let { data, error } = await consume(token);

  /* Compatibility: e-mails sent before the link was built from `download_grants.token` carried
     the row id. Both are random UUIDs already sent to that buyer, so accepting the id as an
     alias repairs those messages instead of leaving the customer with a dead link. */
  if (!error && data && (data as { ok?: boolean; reason?: string }).ok === false
      && (data as { reason?: string }).reason === 'not_found') {
    const { data: legacy } = await sb.from('download_grants').select('token').eq('id', token).maybeSingle();
    const legacyToken = (legacy as { token?: string } | null)?.token;
    if (legacyToken) ({ data, error } = await consume(legacyToken));
  }

  if (error || !data) {
    return problemPage(locale, locale === 'fr' ? 'Téléchargement momentanément indisponible' : 'Download temporarily unavailable',
      locale === 'fr'
        ? 'Notre service de fichiers ne répond pas pour le moment. Réessayez dans une minute : votre accès n’a pas été consommé.'
        : 'Our file service is not answering right now. Try again in a minute: your access was not consumed.', 502);
  }
  const result = data as { ok: boolean; reason?: string; bucket?: string; path?: string; title?: string };
  if (!result.ok) {
    const messages: Record<string, { fr: string; en: string }> = {
      not_found: { fr: 'Lien de téléchargement introuvable.', en: 'Download link not found.' },
      revoked: { fr: 'Accès révoqué (remboursement ou annulation).', en: 'Access revoked (refund or cancellation).' },
      expired: { fr: 'Ce lien de téléchargement a expiré.', en: 'This download link has expired.' },
      limit_reached: { fr: 'Nombre maximal de téléchargements atteint.', en: 'Maximum downloads reached.' },
      file_unavailable: { fr: 'Fichier momentanément indisponible.', en: 'File temporarily unavailable.' },
    };
    const msg = messages[result.reason ?? ''] ?? { fr: 'Téléchargement indisponible.', en: 'Download unavailable.' };
    const detail: Record<string, { fr: string; en: string }> = {
      not_found: {
        fr: 'Ce lien n’existe pas ou plus. Vérifiez l’adresse reçue par e-mail.',
        en: 'This link does not exist (any more). Check the address you received by e-mail.',
      },
      revoked: {
        fr: 'L’accès à ce fichier a été révoqué, en général après un remboursement ou une annulation.',
        en: 'Access to this file was revoked, usually after a refund or a cancellation.',
      },
      expired: {
        fr: 'La durée d’accès de ce fichier est terminée. Écrivez-nous : nous prolongeons l’accès si votre commande est valide.',
        en: 'The access window for this file has ended. Write to us: we extend access when your order is valid.',
      },
      limit_reached: {
        fr: 'Le nombre de téléchargements autorisés pour ce lien est atteint. Écrivez-nous : nous rouvrons l’accès si votre commande est valide.',
        en: 'The allowed number of downloads for this link has been reached. Write to us: we reopen access when your order is valid.',
      },
      file_unavailable: {
        fr: 'Le fichier est momentanément retiré. Nous le rétablissons rapidement ; vos droits restent valables.',
        en: 'The file is temporarily withdrawn. We restore it quickly; your rights remain valid.',
      },
    };
    const text = detail[result.reason ?? ''] ?? detail.not_found;
    return problemPage(locale, locale === 'fr' ? msg.fr : msg.en, locale === 'fr' ? text.fr : text.en, result.reason === 'not_found' ? 404 : 410);
  }

  /* `download` makes storage answer with `Content-Disposition: attachment` and a real file
     name. Without it the browser gets an inline response from another origin and Firefox
     sometimes refuses the download outright (the buyer then loses a download for nothing). */
  const path = result.path ?? '';
  const extension = /\.[a-z0-9]{1,8}$/i.exec(path)?.[0] ?? '';
  const baseName = (result.title || 'fichier')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'fichier';
  const { data: signed, error: signError } = await sb.storage
    .from(result.bucket ?? 'product-files')
    .createSignedUrl(path, 60, { download: `${baseName}${extension}` });
  if (signError || !signed?.signedUrl) {
    console.error('Signed URL failed', signError?.message ?? 'unknown');
    return problemPage(locale, locale === 'fr' ? 'Fichier momentanément indisponible' : 'File temporarily unavailable',
      locale === 'fr' ? 'Réessayez dans une minute, ou écrivez-nous si le problème persiste.' : 'Try again in a minute, or write to us if it persists.', 502);
  }
  return NextResponse.redirect(signed.signedUrl, { status: 302, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
