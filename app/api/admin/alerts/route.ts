import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const dynamic = 'force-dynamic';

/**
 * Alertes techniques, dans la console.
 *
 * Même contenu que l'e-mail d'alerte, mais consultable, triable et archivable — et surtout
 * présent même quand `RESEND_API_KEY` n'est pas configuré. C'est le filet de sécurité : un
 * domaine payé et non enregistré doit apparaître ici, pas seulement dans une boîte mail.
 */
async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

export async function GET(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  /* Le journal est fermé aux rôles « anon » et « authenticated » (aucune politique RLS) :
     la lecture passe donc par le client serveur, une fois le contrôle admin + MFA fait. */
  const sb = createAdminClient();
  const unreadOnly = req.nextUrl.searchParams.get('unread') === '1';
  const limit = Math.min(Number(req.nextUrl.searchParams.get('limit') ?? 100) || 100, 300);

  let query = sb
    .from('admin_alerts')
    .select('id,severity,kind,title,body,fields,action,order_id,email_sent,email_error,read_at,created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (unreadOnly) query = query.is('read_at', null);

  const [{ data, error }, { count }] = await Promise.all([
    query,
    sb.from('admin_alerts').select('id', { count: 'exact', head: true }).is('read_at', null),
  ]);

  if (error) {
    /* La table peut ne pas encore exister sur un déploiement antérieur à la migration : on le
       dit clairement plutôt que d'afficher un écran vide trompeur. */
    const missing = /relation .* does not exist|schema cache/i.test(error.message);
    return NextResponse.json(
      { alerts: [], unread: 0, error: missing ? 'migration_pending' : 'read_failed', detail: error.message },
      { status: missing ? 503 : 500, headers: { 'cache-control': 'no-store' } },
    );
  }

  return NextResponse.json(
    { alerts: data ?? [], unread: count ?? 0 },
    { headers: { 'cache-control': 'no-store' } },
  );
}

/** { id } pour marquer une alerte lue, { all: true } pour tout marquer lu, { id, reopen: true } pour annuler. */
export async function PATCH(req: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;
  let body: { id?: unknown; all?: unknown; reopen?: unknown } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const sb = createAdminClient();
  const reopen = body.reopen === true;
  if (body.all === true && !reopen) {
    const { error } = await sb
      .from('admin_alerts')
      .update({ read_at: new Date().toISOString() })
      .is('read_at', null);
    if (error) return NextResponse.json({ error: 'Could not update alerts.' }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const id = typeof body.id === 'string' ? body.id : '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid alert.' }, { status: 400 });

  const { error } = await sb
    .from('admin_alerts')
    .update({ read_at: reopen ? null : new Date().toISOString() })
    .eq('id', id);
  if (error) return NextResponse.json({ error: 'Could not update alert.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}
