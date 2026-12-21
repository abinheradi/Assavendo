import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { r: null };
}

/**
 * « Ma clé DNA fonctionne-t-elle ? » — la question qu'on se pose quand la grille arrive vide.
 *
 * La passerelle interroge `/resellers/me` et renvoie ce que DNA répond : nom du compte, groupe
 * de prix, statut, suspension. Si DNA refuse, on remonte son code exact (`InvalidApiKey`,
 * `IpNotWhitelisted`, …) au lieu d'un « erreur 401 » muet. Aucun secret n'est renvoyé.
 */
export async function GET() {
  const { r } = await guard();
  if (r) return r;

  const url = (process.env.DNA_GATEWAY_URL || '').replace(/\/$/, '');
  const token = process.env.DNA_GATEWAY_TOKEN || '';
  if (!url || !token) {
    return NextResponse.json({ ok: false, error: 'gateway_unconfigured', message: 'DNA_GATEWAY_URL / DNA_GATEWAY_TOKEN manquent sur Vercel.' }, { status: 503 });
  }

  try {
    const response = await fetch(`${url}/v1/account`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(50_000),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json({ ok: response.ok, status: response.status, account: response.ok ? payload : null, detail: response.ok ? null : payload }, { status: response.ok ? 200 : 502 });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: 'gateway_unreachable', message: error instanceof Error ? error.message : 'unknown' },
      { status: 504 },
    );
  }
}
