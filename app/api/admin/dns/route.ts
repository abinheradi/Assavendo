import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { loadDnsConfig, resetDnsConfigCache, reportDnsFailure, readZone } from '../../../../lib/dns';
import { recordFqdn } from '../../../../lib/dns/provider';

export const dynamic = 'force-dynamic';

/**
 * Console DNS : état du fournisseur, zones, et file d'attente des enregistrements.
 *
 * La file existe pour un cas précis : quand aucun fournisseur n'est configuré (ou qu'il tombe), les
 * demandes du client ne sont pas perdues — elles attendent ici. L'exploitant les applique puis
 * marque la ligne « appliquée », ce qui la fait passer en `active` côté client.
 */

const PROVIDERS = new Set(['none', 'cloudflare']);

async function guard() {
  const ctx = await getAdminContext();
  if (!ctx.user) return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!ctx.isAdmin) return { response: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!ctx.aal2) return { response: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { response: null };
}

export async function GET() {
  const { response } = await guard();
  if (response) return response;

  const config = await loadDnsConfig(true);
  const sb = createAdminClient();

  const [{ data: records }, { data: zones }] = await Promise.all([
    sb.from('domain_dns_records')
      .select('id,domain_name,record_type,host,content,ttl,priority,status,error_message,provider,created_at')
      .neq('status', 'deleted')
      .order('created_at', { ascending: false })
      .limit(200),
    sb.from('domain_dns_zones')
      .select('domain_name,provider,nameservers,status,activated_at,updated_at')
      .order('updated_at', { ascending: false })
      .limit(100),
  ]);

  return NextResponse.json({
    provider: config.provider,
    ready: Boolean(config.client),
    problem: config.problem,
    tokenPresent: Boolean((process.env.DNS_PROVIDER_TOKEN ?? '').trim()),
    accountPresent: Boolean((process.env.DNS_ACCOUNT_ID ?? '').trim()),
    zones: zones ?? [],
    records: (records ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      const domain = String(r.domain_name);
      return {
        id: String(r.id),
        domain,
        type: String(r.record_type),
        host: String(r.host),
        fqdn: recordFqdn(domain, String(r.host)),
        content: String(r.content),
        ttl: Number(r.ttl),
        priority: r.priority === null ? null : Number(r.priority),
        status: String(r.status),
        error: r.error_message ? String(r.error_message) : null,
        provider: r.provider ? String(r.provider) : null,
        createdAt: String(r.created_at),
      };
    }),
  });
}

export async function POST(request: NextRequest) {
  const { response } = await guard();
  if (response) return response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
  }
  const action = String(body.action ?? '');
  const sb = createAdminClient();

  /* ---- choisir le fournisseur --------------------------------------------------- */
  if (action === 'set-provider') {
    const provider = String(body.provider ?? 'none');
    if (!PROVIDERS.has(provider)) return NextResponse.json({ error: 'Fournisseur inconnu.' }, { status: 400 });
    const { error } = await sb.from('store_settings').upsert({
      key: 'dns_provider',
      value: provider,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'key' });
    if (error) return NextResponse.json({ error: 'Enregistrement impossible.' }, { status: 500 });
    resetDnsConfigCache();
    return NextResponse.json({ ok: true, provider });
  }

  /* ---- test de connexion -------------------------------------------------------- */
  if (action === 'test') {
    const config = await loadDnsConfig(true);
    if (!config.client) {
      return NextResponse.json({
        ok: false,
        problem: config.problem,
        detail: config.problem === 'not_selected'
          ? 'Choisissez d’abord un fournisseur.'
          : config.problem === 'missing_token'
            ? 'Le jeton DNS est absent de l’environnement (DNS_PROVIDER_TOKEN).'
            : 'L’identifiant de compte est absent (DNS_ACCOUNT_ID) : la lecture fonctionne, la création de zone non.',
      }, { status: 200 });
    }
    const checked = await config.client.verify();
    if (!checked.ok) {
      await reportDnsFailure('(test)', 'verify', checked.code, checked.detail);
      return NextResponse.json({ ok: false, problem: checked.code, detail: checked.detail }, { status: 200 });
    }
    return NextResponse.json({ ok: true, zones: checked.value.zones, accountPresent: Boolean((process.env.DNS_ACCOUNT_ID ?? '').trim()) });
  }

  /* ---- marquer une demande comme appliquée (file d'attente) --------------------- */
  if (action === 'mark-applied') {
    const id = String(body.id ?? '');
    const { data: record } = await sb
      .from('domain_dns_records')
      .select('id,domain_name,record_type,host,content,ttl,priority,status')
      .eq('id', id)
      .maybeSingle();
    if (!record) return NextResponse.json({ error: 'Enregistrement introuvable.' }, { status: 404 });

    /* Si un fournisseur est disponible, on pousse l'enregistrement plutôt que de le déclarer
       appliqué : sinon l'écran du client afficherait un état que personne n'a posé. */
    const config = await loadDnsConfig();
    if (config.client) {
      const zone = await readZone(String(record.domain_name));
      if (zone) {
        const created = await config.client.createRecord(zone.provider_zone_id, String(record.domain_name), {
          type: String(record.record_type) as 'A',
          host: String(record.host),
          content: String(record.content),
          ttl: Number(record.ttl),
          priority: record.priority === null ? null : Number(record.priority),
        });
        if (!created.ok) {
          await reportDnsFailure(String(record.domain_name), 'admin-apply', created.code, created.detail);
          return NextResponse.json({ error: `Le fournisseur a refusé : ${created.code}` }, { status: 502 });
        }
        await sb.from('domain_dns_records').update({
          status: 'active',
          provider: config.client.name,
          provider_record_id: created.value.providerRecordId,
          error_message: null,
          updated_at: new Date().toISOString(),
        }).eq('id', id);
        return NextResponse.json({ ok: true, status: 'active', pushed: true });
      }
    }
    await sb.from('domain_dns_records').update({
      status: 'active',
      error_message: null,
      updated_at: new Date().toISOString(),
    }).eq('id', id);
    return NextResponse.json({ ok: true, status: 'active', pushed: false });
  }

  /* ---- rejeter une demande ------------------------------------------------------ */
  if (action === 'reject') {
    const id = String(body.id ?? '');
    const note = String(body.note ?? '').slice(0, 300);
    const { error } = await sb.from('domain_dns_records').update({
      status: 'error',
      error_message: note || 'Refusé par l’exploitant.',
      updated_at: new Date().toISOString(),
    }).eq('id', id);
    if (error) return NextResponse.json({ error: 'Enregistrement impossible.' }, { status: 500 });
    return NextResponse.json({ ok: true, status: 'error' });
  }

  return NextResponse.json({ error: 'Action inconnue.' }, { status: 400 });
}
