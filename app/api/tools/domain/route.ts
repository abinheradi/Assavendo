import { NextRequest, NextResponse } from 'next/server';
import { normalizeDomain } from '../../../../lib/services/http';
import type { CheckItem, DomainReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

interface RdapEvent {
  eventAction?: string;
  eventDate?: string;
}
interface RdapEntity {
  roles?: string[];
  vcardArray?: [string, Array<[string, Record<string, unknown>, string, string]>];
  handle?: string;
  entities?: RdapEntity[];
}
interface RdapResponse {
  ldhName?: string;
  status?: string[];
  events?: RdapEvent[];
  nameservers?: Array<{ ldhName?: string }>;
  secureDNS?: { delegationSigned?: boolean };
  entities?: RdapEntity[];
  errorCode?: number;
  title?: string;
}

function vcardName(entity: RdapEntity | undefined): string | null {
  if (!entity) return null;
  const vcard = entity.vcardArray?.[1];
  if (!Array.isArray(vcard)) return null;
  for (const entry of vcard) {
    if (Array.isArray(entry) && entry[0] === 'fn' && typeof entry[3] === 'string' && entry[3].trim()) return entry[3].trim();
  }
  return null;
}

function findRegistrar(entities: RdapEntity[] | undefined): string | null {
  if (!entities) return null;
  for (const entity of entities) {
    if (entity.roles?.includes('registrar')) {
      const name = vcardName(entity);
      if (name) return name;
      if (entity.handle) return entity.handle;
    }
  }
  for (const entity of entities) {
    const nested = findRegistrar(entity.entities);
    if (nested) return nested;
  }
  return null;
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'whois-lookup', { max: 20, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  const domain = normalizeDomain(request.nextUrl.searchParams.get('domain') ?? '');
  if (!domain) {
    return NextResponse.json({ ok: false, error: fr ? 'Nom de domaine invalide. Exemple : monsite.com' : 'Invalid domain name. Example: mysite.com' }, { status: 400 });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      headers: { accept: 'application/rdap+json, application/json' },
      signal: controller.signal,
      redirect: 'follow',
      cache: 'no-store',
    });
    const rdapUrl = res.url || `https://rdap.org/domain/${domain}`;
    if (res.status === 404 || res.status === 400) {
      const report: DomainReport = {
        domain,
        found: false,
        registrar: null,
        createdAt: null,
        expiresAt: null,
        updatedAt: null,
        ageDays: null,
        daysToExpiry: null,
        statuses: [],
        nameservers: [],
        dnssec: false,
        checks: [{ id: 'exists', label: fr ? 'Domaine enregistré' : 'Domain registered', status: 'fail', detail: fr ? 'Aucune fiche trouvée dans le registre public : le domaine est probablement disponible ou l’extension n’est pas couverte par RDAP.' : 'No record found in the public registry: the domain is probably available or the extension is not covered by RDAP.' }],
        rdapUrl: null,
      };
      return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
    }
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: fr ? 'Le registre du domaine n’a pas répondu. Réessayez dans un instant.' : 'The domain registry did not respond. Try again shortly.' }, { status: 502 });
    }
    const data = (await res.json()) as RdapResponse;
    if (data.errorCode) {
      return NextResponse.json({ ok: false, error: fr ? 'Le registre a refusé la requête pour ce domaine.' : 'The registry refused the request for this domain.' }, { status: 502 });
    }
    const eventDate = (action: string) => data.events?.find((e) => (e.eventAction ?? '').toLowerCase() === action)?.eventDate ?? null;
    const createdAt = eventDate('registration');
    const expiresAt = eventDate('expiration');
    const updatedAt = eventDate('last changed') ?? eventDate('last update of rdap database');
    const toMs = (v: string | null) => (v ? new Date(v).getTime() : NaN);
    const createdMs = toMs(createdAt);
    const expiresMs = toMs(expiresAt);
    const now = Date.now();
    const ageDays = Number.isFinite(createdMs) ? Math.max(0, Math.round((now - createdMs) / 86_400_000)) : null;
    const daysToExpiry = Number.isFinite(expiresMs) ? Math.round((expiresMs - now) / 86_400_000) : null;
    const statuses = Array.isArray(data.status) ? data.status : [];
    const nameservers = (data.nameservers ?? []).map((n) => (n.ldhName ?? '').replace(/\.$/, '')).filter(Boolean);
    const dnssec = Boolean(data.secureDNS?.delegationSigned);
    const registrar = findRegistrar(data.entities);

    const checks: CheckItem[] = [
      { id: 'exists', label: fr ? 'Domaine enregistré' : 'Domain registered', status: 'pass', detail: registrar ? `${fr ? 'Registraire' : 'Registrar'} : ${registrar}` : undefined },
      {
        id: 'expiry',
        label: fr ? 'Date d’expiration' : 'Expiry date',
        status: daysToExpiry === null ? 'info' : daysToExpiry < 0 ? 'fail' : daysToExpiry < 30 ? 'fail' : daysToExpiry < 90 ? 'warn' : 'pass',
        detail: expiresAt ? `${new Date(expiresAt).toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB')} (${daysToExpiry !== null ? (daysToExpiry < 0 ? (fr ? `expiré depuis ${Math.abs(daysToExpiry)} jours` : `expired ${Math.abs(daysToExpiry)} days ago`) : (fr ? `dans ${daysToExpiry} jours` : `in ${daysToExpiry} days`)) : ''})` : fr ? 'Date non fournie par le registre.' : 'Date not provided by the registry.',
      },
      {
        id: 'age',
        label: fr ? 'Ancienneté du domaine' : 'Domain age',
        status: ageDays === null ? 'info' : ageDays < 30 ? 'warn' : 'pass',
        detail: ageDays !== null ? (fr ? `Créé il y a ${ageDays} jours` : `Created ${ageDays} days ago`) : undefined,
      },
      {
        id: 'lock',
        label: fr ? 'Verrou de transfert (clientTransferProhibited)' : 'Transfer lock (clientTransferProhibited)',
        status: statuses.some((s) => /transferprohibited/i.test(s)) ? 'pass' : 'warn',
        detail: statuses.length ? statuses.join(', ') : fr ? 'Aucun statut fourni.' : 'No status provided.',
      },
      { id: 'dnssec', label: 'DNSSEC', status: dnssec ? 'pass' : 'info', detail: dnssec ? (fr ? 'Signé.' : 'Signed.') : fr ? 'Non activé (optionnel).' : 'Not enabled (optional).' },
      { id: 'ns', label: fr ? 'Serveurs de noms' : 'Name servers', status: nameservers.length ? 'pass' : 'warn', detail: nameservers.length ? nameservers.join(', ') : fr ? 'Aucun serveur de noms listé.' : 'No name servers listed.' },
    ];

    const report: DomainReport = {
      domain,
      found: true,
      registrar,
      createdAt,
      expiresAt,
      updatedAt,
      ageDays,
      daysToExpiry,
      statuses,
      nameservers,
      dnssec,
      checks,
      rdapUrl,
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch {
    return NextResponse.json({ ok: false, error: fr ? 'Impossible d’interroger le registre du domaine.' : 'Could not query the domain registry.' }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
