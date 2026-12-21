import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '../../../../../lib/supabase/server';
import { createAdminClient } from '../../../../../lib/supabase/admin';
import { updateNameServers } from '../../../../../lib/domains/dna';
import { limitRequest } from '../../../../../lib/rate-limit';
import { loadDnsConfig, readZone, reportDnsFailure } from '../../../../../lib/dns';
import { normalizeRecord, recordFqdn, validateRecord, type DnsRecordInput } from '../../../../../lib/dns/provider';

export const dynamic = 'force-dynamic';

/**
 * Enregistrements DNS du client.
 *
 * Le client ne voit jamais le nom du fournisseur DNS, ni un code d'erreur brut : il lit ce qu'il
 * a demandé et l'état réel (« actif », « en attente », « refusé »). Le détail technique part dans
 * les journaux et dans l'alerte à l'exploitant, comme pour le registraire.
 *
 * Toutes les écritures passent par la clé de service ; la vérification de propriété est faite ici,
 * avec la session du client et la commande associée au domaine.
 */

type Loc = 'fr' | 'en';

const M = {
  signIn: { fr: 'Connexion requise.', en: 'Sign-in required.' },
  domainMissing: { fr: 'Indiquez le domaine concerné.', en: 'Name the domain first.' },
  notFound: { fr: 'Domaine introuvable dans votre compte.', en: 'This domain is not in your account.' },
  loadFailed: { fr: 'Impossible de charger les enregistrements.', en: 'The records could not be loaded.' },
  saveFailed: { fr: 'L’enregistrement n’a pas pu être enregistré. Réessayez dans un instant.', en: 'The record could not be saved. Try again in a moment.' },
  invalidType: { fr: 'Choisissez un type d’enregistrement (A, AAAA, CNAME, MX, TXT ou CAA).', en: 'Choose a record type (A, AAAA, CNAME, MX, TXT or CAA).' },
  invalidHost: {
    fr: 'Le nom est invalide. Pour le domaine lui-même, laissez « @ » ; sinon, un sous-domaine comme « www ».',
    en: 'The host is invalid. For the domain itself, leave “@”; otherwise a subdomain such as “www”.',
  },
  invalidContent: {
    fr: 'La valeur ne correspond pas au type choisi. Exemple : 76.76.21.21 pour un A, une adresse e-mail pour un MX, un texte libre pour un TXT.',
    en: 'The value does not match the chosen type. Example: 76.76.21.21 for A, a host name for MX, free text for TXT.',
  },
  invalidPriority: { fr: 'Indiquez une priorité MX entre 0 et 65535.', en: 'Provide an MX priority between 0 and 65535.' },
  invalidTtl: { fr: 'La durée de mise en cache doit être comprise entre 60 et 86 400 secondes.', en: 'The cache duration must be between 60 and 86,400 seconds.' },
  duplicate: { fr: 'Cet enregistrement existe déjà.', en: 'This record already exists.' },
  noZone: {
    fr: 'Activez d’abord la gestion DNS de ce domaine : un bouton le fait pour vous.',
    en: 'Enable DNS management for this domain first: one button does it.',
  },
  unknownAction: { fr: 'Action inconnue.', en: 'Unknown action.' },
  providerDown: {
    fr: 'Notre service DNS est momentanément indisponible. Votre demande est enregistrée : nous l’appliquons dès que possible.',
    en: 'Our DNS service is temporarily unavailable. Your request is saved: we apply it as soon as possible.',
  },
  nsFailed: {
    fr: 'Le domaine est prêt, mais le changement de serveurs de noms a été refusé. Réessayez dans quelques minutes ou contactez-nous.',
    en: 'The domain is ready, but the name-server change was refused. Try again in a few minutes or contact us.',
  },
  pending: {
    fr: 'Demande enregistrée : elle sera appliquée par notre équipe sous peu.',
    en: 'Request saved: our team will apply it shortly.',
  },
  /* Le registraire refuse de changer les serveurs de noms d'un domaine qui n'existe pas encore :
     mieux vaut le dire une fois que laisser le client cliquer sur un bouton sans effet. */
  notYetRegistered: {
    fr: 'Votre domaine est en cours d’enregistrement : la gestion DNS s’ouvrira d’elle-même dès qu’il sera créé, sous un jour ouvré.',
    en: 'Your domain is still being registered: DNS management opens by itself as soon as it exists, within one business day.',
  },
} as const;

const say = (key: keyof typeof M, locale: Loc) => M[key][locale];

function localeOf(request: NextRequest, body?: Record<string, unknown>): Loc {
  const raw = String(body?.locale ?? request.nextUrl.searchParams.get('locale') ?? '');
  if (raw === 'en' || raw === 'fr') return raw;
  return 'fr';
}

interface OwnedDomain {
  id: string;
  domainName: string;
  nameservers: string[];
  state: string;
}

/**
 * Retrouve le domaine du client et vérifie qu'il lui appartient.
 * La propriété se lit sur la commande (identifiant client ou e-mail de commande), exactement comme
 * l'écran des domaines — pas sur un champ « déclaré ».
 */
type Ownership = { state: 'ok'; domain: OwnedDomain } | { state: 'anonymous' } | { state: 'missing' };

async function ownedDomain(domainName: string): Promise<Ownership> {
  let user: { id: string; email?: string | null } | null = null;
  try {
    const supabase = await createClient();
    const auth = await supabase.auth.getUser();
    user = auth.data.user;
  } catch {
    /* Configuration absente ou session illisible : on répond « connexion requise », jamais une
       erreur serveur — c'est la même règle que pour les routes d'administration. */
    return { state: 'anonymous' };
  }
  if (!user) return { state: 'anonymous' };
  const email = (user.email ?? '').toLowerCase();

  const sb = createAdminClient();
  const { data } = await sb
    .from('domain_registrations')
    .select('id,domain_name,nameservers,state,orders(customer_id,customer_email)')
    .eq('domain_name', domainName)
    .maybeSingle();
  if (!data) return { state: 'missing' };

  const row = data as unknown as {
    id: string; domain_name: string; nameservers: string[] | null; state: string;
    orders: { customer_id: string | null; customer_email: string | null } | null;
  };
  const order = row.orders;
  const owns = !!order && (order.customer_id === user.id || (!!email && (order.customer_email ?? '').toLowerCase() === email));
  if (!owns) return { state: 'missing' };
  return { state: 'ok', domain: { id: row.id, domainName: row.domain_name, nameservers: row.nameservers ?? [], state: row.state } };
}

function domainParam(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/\.$/, '');
}

export async function GET(request: NextRequest) {
  const locale = localeOf(request);
  const domain = domainParam(request.nextUrl.searchParams.get('domain'));
  if (!domain) return NextResponse.json({ error: say('domainMissing', locale) }, { status: 400 });

  const ownership = await ownedDomain(domain);
  if (ownership.state === 'anonymous') return NextResponse.json({ error: say('signIn', locale) }, { status: 401 });
  if (ownership.state === 'missing') return NextResponse.json({ error: say('notFound', locale) }, { status: 404 });
  const owned = ownership.domain;

  const config = await loadDnsConfig();
  const zone = await readZone(owned.domainName);
  const sb = createAdminClient();
  const { data: rows, error } = await sb
    .from('domain_dns_records')
    .select('id,record_type,host,content,ttl,priority,status,error_message,provider_record_id,created_at')
    .eq('registration_id', owned.id)
    .neq('status', 'deleted')
    .order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: say('loadFailed', locale) }, { status: 500 });

  return NextResponse.json({
    domain: owned.domainName,
    zone: zone
      ? {
        status: zone.status,
        nameservers: zone.nameservers,
        activatedAt: zone.activated_at,
      }
      : null,
    /* Le client ne sait pas quel fournisseur nous utilisons ; il lit « automatique » ou
       « appliqué par notre équipe ». C'est ce qui change ce qu'il doit attendre. */
    automatic: Boolean(config.client),
    /* `registered` : la gestion ne s'ouvre qu'une fois le domaine créé chez le registraire.
       L'écran s'en sert pour expliquer l'attente au lieu d'afficher un bouton sans effet. */
    registered: owned.state === 'registered',
    records: (rows ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      return {
        id: String(row.id),
        type: String(row.record_type),
        host: String(row.host),
        fqdn: recordFqdn(owned.domainName, String(row.host)),
        content: String(row.content),
        ttl: Number(row.ttl),
        priority: row.priority === null ? null : Number(row.priority),
        status: String(row.status),
        error: row.status === 'error' ? say('providerDown', locale) : null,
      };
    }),
  });
}

export async function POST(request: NextRequest) {
  const limited = await limitRequest(
    request,
    'account-dns',
    { max: 40, windowMs: 10 * 60 * 1000 },
    {
      fr: 'Trop de changements DNS en peu de temps. Réessayez dans quelques minutes.',
      en: 'Too many DNS changes in a short time. Try again in a few minutes.',
    },
  );
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
  }
  const locale = localeOf(request, body);
  const domain = domainParam(body.domain);
  if (!domain) return NextResponse.json({ error: say('domainMissing', locale) }, { status: 400 });

  const ownership = await ownedDomain(domain);
  if (ownership.state === 'anonymous') return NextResponse.json({ error: say('signIn', locale) }, { status: 401 });
  if (ownership.state === 'missing') return NextResponse.json({ error: say('notFound', locale) }, { status: 404 });
  const owned = ownership.domain;

  const config = await loadDnsConfig();
  const sb = createAdminClient();
  const action = String(body.action ?? '');

  /* ---- activer la gestion : zone + serveurs de noms ---------------------------- */
  if (action === 'activate') {
    if (owned.state !== 'registered') {
      return NextResponse.json({ automatic: false, activation: 'waiting', message: say('notYetRegistered', locale) });
    }
    if (!config.client) {
      /* Sans fournisseur : on ne fait pas semblant. La demande est consignée et l'exploitant
         pose les serveurs de noms à la main — c'est l'état d'aujourd'hui, mais visible. */
      return NextResponse.json({ automatic: false, message: say('pending', locale) });
    }
    const zone = await config.client.ensureZone(owned.domainName);
    if (!zone.ok) {
      await reportDnsFailure(owned.domainName, 'activate', zone.code, zone.detail);
      return NextResponse.json({ error: say('providerDown', locale), code: zone.code }, { status: 503 });
    }
    const nameservers = zone.value.nameservers.map((ns) => ns.toLowerCase());
    await sb.from('domain_dns_zones').upsert({
      domain_name: owned.domainName,
      provider: config.client.name,
      provider_zone_id: zone.value.id,
      nameservers,
      status: 'pending',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'domain_name' });

    if (!nameservers.length) {
      await reportDnsFailure(owned.domainName, 'activate', 'zone_missing', 'La zone créée ne renvoie aucun serveur de noms.');
      return NextResponse.json({ error: say('providerDown', locale) }, { status: 503 });
    }

    const nsResult = await updateNameServers(owned.domainName, nameservers);
    if (!nsResult.ok) {
      await reportDnsFailure(owned.domainName, 'nameservers', 'registrar_refused', nsResult.error ?? 'unknown');
      return NextResponse.json({ error: say('nsFailed', locale) }, { status: 502 });
    }
    /* Le registraire vient d'accepter : on aligne la ligne de suivi, sinon l'écran du compte
       continuerait d'afficher les anciens serveurs de noms juste après l'activation. */
    await sb.from('domain_registrations').update({
      nameservers,
      updated_at: new Date().toISOString(),
    }).eq('id', owned.id);
    return NextResponse.json({ automatic: true, activation: 'pending', nameservers });
  }

  /* ---- créer un enregistrement ------------------------------------------------ */
  if (action === 'create' || action === 'update') {
    const input = normalizeRecord({
      type: String(body.type ?? '') as DnsRecordInput['type'],
      host: body.host === undefined ? '@' : String(body.host),
      content: String(body.content ?? ''),
      ttl: body.ttl === undefined ? 3600 : Number(body.ttl),
      priority: body.priority === undefined || body.priority === null ? undefined : Number(body.priority),
    });
    const issue = validateRecord(input);
    if (issue) {
      const key = issue === 'type' ? 'invalidType' : issue === 'host' ? 'invalidHost' : issue === 'priority' ? 'invalidPriority' : issue === 'ttl' ? 'invalidTtl' : 'invalidContent';
      return NextResponse.json({ error: say(key, locale), field: issue }, { status: 400 });
    }

    if (action === 'create') {
      const { data: existing } = await sb
        .from('domain_dns_records')
        .select('id')
        .eq('registration_id', owned.id)
        .eq('record_type', input.type)
        .eq('host', input.host)
        .eq('content', input.content)
        .neq('status', 'deleted')
        .maybeSingle();
      if (existing) return NextResponse.json({ error: say('duplicate', locale) }, { status: 409 });

      const zone = await readZone(owned.domainName);
      let providerRecordId: string | null = null;
      let status = 'pending';
      let errorMessage: string | null = null;

      if (config.client && zone) {
        const created = await config.client.createRecord(zone.provider_zone_id, owned.domainName, input);
        if (created.ok) {
          providerRecordId = created.value.providerRecordId;
          status = 'active';
        } else {
          await reportDnsFailure(owned.domainName, 'create', created.code, created.detail);
          errorMessage = created.detail;
        }
      }

      const { data: inserted, error } = await sb.from('domain_dns_records').insert({
        registration_id: owned.id,
        domain_name: owned.domainName,
        record_type: input.type,
        host: input.host,
        content: input.content,
        ttl: input.ttl,
        priority: input.priority ?? null,
        status,
        provider: config.client?.name ?? null,
        provider_record_id: providerRecordId,
        error_message: errorMessage,
        created_by: null,
      }).select('id').maybeSingle();
      if (error) {
        console.error('DNS record insert failed', error.message);
        return NextResponse.json({ error: say('saveFailed', locale) }, { status: 500 });
      }
      const payload = {
        id: inserted?.id ?? null,
        status,
        message: status === 'active' ? null : say('providerDown', locale),
        needsZone: !zone,
      };
      return NextResponse.json(payload, { status: status === 'active' ? 201 : 202 });
    }

    /* update */
    const recordId = String(body.id ?? '');
    const { data: record } = await sb
      .from('domain_dns_records')
      .select('id,provider_record_id,status')
      .eq('id', recordId)
      .eq('registration_id', owned.id)
      .neq('status', 'deleted')
      .maybeSingle();
    if (!record) return NextResponse.json({ error: say('loadFailed', locale) }, { status: 404 });

    const zone = await readZone(owned.domainName);
    let status = 'pending';
    let errorMessage: string | null = null;
    if (config.client && zone && record.provider_record_id) {
      const updated = await config.client.updateRecord(zone.provider_zone_id, owned.domainName, String(record.provider_record_id), input);
      if (updated.ok) status = 'active';
      else {
        await reportDnsFailure(owned.domainName, 'update', updated.code, updated.detail);
        errorMessage = updated.detail;
      }
    }
    await sb.from('domain_dns_records').update({
      record_type: input.type,
      host: input.host,
      content: input.content,
      ttl: input.ttl,
      priority: input.priority ?? null,
      status,
      error_message: errorMessage,
      updated_at: new Date().toISOString(),
    }).eq('id', record.id);
    return NextResponse.json({ id: record.id, status });
  }

  /* ---- supprimer --------------------------------------------------------------- */
  if (action === 'delete') {
    const recordId = String(body.id ?? '');
    const { data: record } = await sb
      .from('domain_dns_records')
      .select('id,provider_record_id,status')
      .eq('id', recordId)
      .eq('registration_id', owned.id)
      .maybeSingle();
    if (!record) return NextResponse.json({ error: say('loadFailed', locale) }, { status: 404 });

    const zone = await readZone(owned.domainName);
    if (config.client && zone && record.provider_record_id) {
      const removed = await config.client.deleteRecord(zone.provider_zone_id, String(record.provider_record_id));
      if (!removed.ok && removed.code !== 'zone_missing') {
        await reportDnsFailure(owned.domainName, 'delete', removed.code, removed.detail);
        return NextResponse.json({ error: say('providerDown', locale) }, { status: 503 });
      }
    }
    await sb.from('domain_dns_records').update({ status: 'deleted', updated_at: new Date().toISOString() }).eq('id', record.id);
    return NextResponse.json({ id: record.id, status: 'deleted' });
  }

  return NextResponse.json({ error: say('unknownAction', locale) }, { status: 400 });
}
