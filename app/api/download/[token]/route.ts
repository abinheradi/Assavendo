import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Private digital delivery endpoint. The unguessable grant token is the capability.
 * Every access consumes one download atomically, is journaled, then issues a short-lived
 * signed URL from private storage. Files are never publicly addressable.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  if (!UUID_RE.test(token)) {
    return NextResponse.json({ error: locale === 'fr' ? 'Lien invalide.' : 'Invalid link.' }, { status: 400 });
  }
  const sb = createAdminClient();
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
  const ipHash = createHash('sha256').update(ip).digest('hex').slice(0, 32);
  const userAgent = request.headers.get('user-agent') ?? '';

  const { data, error } = await sb.rpc('av_consume_download', {
    p_token: token,
    p_ip_hash: ipHash,
    p_user_agent: userAgent.slice(0, 300),
  });
  if (error || !data) {
    return NextResponse.json({ error: locale === 'fr' ? 'Téléchargement indisponible.' : 'Download unavailable.' }, { status: 502 });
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
    return NextResponse.json({ error: locale === 'fr' ? msg.fr : msg.en, code: result.reason }, { status: result.reason === 'not_found' ? 404 : 410 });
  }

  const { data: signed, error: signError } = await sb.storage.from(result.bucket ?? 'product-files').createSignedUrl(result.path ?? '', 60);
  if (signError || !signed?.signedUrl) {
    console.error('Signed URL failed', signError?.message ?? 'unknown');
    return NextResponse.json({ error: locale === 'fr' ? 'Fichier momentanément indisponible.' : 'File temporarily unavailable.' }, { status: 502 });
  }
  return NextResponse.redirect(signed.signedUrl, { status: 302, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
