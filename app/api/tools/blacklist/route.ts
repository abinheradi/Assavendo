import { NextRequest, NextResponse } from 'next/server';
import { normalizeDomain, resolvePublicIps } from '../../../../lib/services/http';
import { dohAnswers, dohQuery } from '../../../../lib/services/doh';
import type { BlacklistListing, BlacklistReport, CheckItem } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * IP and domain blocklists that still answer public DNS-over-HTTPS resolvers.
 * Spamhaus (zen/dbl) deliberately refuses DoH queries ("need.to.know.only") and
 * URIBL answers 127.0.0.1 for a test name, so both are excluded to avoid false positives.
 */
const IP_ZONES = ['bl.spamcop.net', 'dnsbl-1.uceprotect.net', 'all.s5h.net', 'psbl.surriel.com', 'dnsbl.dronebl.org'];
const DOMAIN_ZONES = ['multi.surbl.org'];

function reversedIpv4(ip: string): string | null {
  const parts = ip.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return null;
  return parts.reverse().join('.');
}

/** A DNSBL answer is an A record inside 127.0.0.0/8. NXDOMAIN (Status 3) means not listed. */
function isListedAnswer(data: string): boolean {
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(data.trim());
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'blacklist-check', { max: 20, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  const domain = normalizeDomain(request.nextUrl.searchParams.get('domain') ?? '');
  if (!domain) {
    return NextResponse.json({ ok: false, error: fr ? 'Nom de domaine invalide. Exemple : monsite.com' : 'Invalid domain name. Example: mysite.com' }, { status: 400 });
  }
  try {
    const ips = (await resolvePublicIps(domain)).filter((ip) => !ip.includes(':'));
    const ipv4 = ips[0] ?? null;
    const reversed = ipv4 ? reversedIpv4(ipv4) : null;

    const tasks: Array<Promise<BlacklistListing>> = [];
    if (reversed) {
      for (const zone of IP_ZONES) {
        tasks.push(
          dohQuery(`${reversed}.${zone}`, 'A', 5000).then((res) => {
            const answers = dohAnswers(res, 'A');
            const hit = answers.find(isListedAnswer) ?? null;
            return { zone, target: ipv4 as string, kind: 'ip' as const, listed: Boolean(hit), code: hit };
          }),
        );
      }
    }
    for (const zone of DOMAIN_ZONES) {
      tasks.push(
        dohQuery(`${domain}.${zone}`, 'A', 5000).then((res) => {
          const answers = dohAnswers(res, 'A');
          const hit = answers.find(isListedAnswer) ?? null;
          return { zone, target: domain, kind: 'domain' as const, listed: Boolean(hit), code: hit };
        }),
      );
    }
    const listings = await Promise.all(tasks);
    const listed = listings.filter((l) => l.listed);

    const checks: CheckItem[] = [];
    checks.push({
      id: 'ips',
      label: fr ? 'Adresse IP publique trouvée' : 'Public IP address found',
      status: ipv4 ? 'pass' : 'warn',
      detail: ipv4 ? ipv4 : fr ? 'Aucune adresse IPv4 : le domaine est peut-être sans hébergement ou introuvable.' : 'No IPv4 address: the domain may be unhosted or unresolvable.',
    });
    const listedIps = listed.filter((l) => l.kind === 'ip');
    checks.push({
      id: 'ip_blacklists',
      label: fr ? `IP sur liste noire (${IP_ZONES.length} listes vérifiées)` : `IP on a blocklist (${IP_ZONES.length} lists checked)`,
      status: !ipv4 ? 'info' : listedIps.length ? 'fail' : 'pass',
      detail: !ipv4
        ? fr
          ? 'Vérification impossible sans adresse IP.'
          : 'Cannot check without an IP address.'
        : listedIps.length
          ? listedIps.map((l) => `${l.zone}${l.code ? ` (${l.code})` : ''}`).join(', ')
          : fr
            ? 'Aucune liste ne signale cette adresse.'
            : 'No list reports this address.',
    });
    const listedDomains = listed.filter((l) => l.kind === 'domain');
    checks.push({
      id: 'domain_blacklists',
      label: fr ? 'Domaine sur liste noire (SURBL)' : 'Domain on a blocklist (SURBL)',
      status: listedDomains.length ? 'fail' : 'pass',
      detail: listedDomains.length
        ? listedDomains.map((l) => `${l.zone}${l.code ? ` (${l.code})` : ''}`).join(', ')
        : fr
          ? 'Le domaine n’est pas listé.'
          : 'The domain is not listed.',
    });
    checks.push({
      id: 'lists',
      label: fr ? 'Listes vérifiées' : 'Lists checked',
      status: 'info',
      detail: [...IP_ZONES, ...DOMAIN_ZONES].join(', '),
    });

    const report: BlacklistReport = {
      domain,
      ips,
      checks,
      listings,
      checkedAt: new Date().toISOString(),
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('blacklist tool failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: fr ? 'La vérification des listes noires a échoué.' : 'Blocklist check failed.' }, { status: 500 });
  }
}
