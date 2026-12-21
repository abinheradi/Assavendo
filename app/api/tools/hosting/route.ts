import { NextRequest, NextResponse } from 'next/server';
import { inspectTls, normalizeUrl, resolvePublicIps, safeFetch, ToolError } from '../../../../lib/services/http';
import { dohAnswers, dohQuery } from '../../../../lib/services/doh';
import type { CheckItem, HostingReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

interface GeoApi {
  success?: boolean;
  country?: string;
  city?: string;
  connection?: { asn?: number; isp?: string; org?: string };
}

async function geoFor(ip: string): Promise<HostingReport['geo']> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as GeoApi;
    if (data.success === false) return null;
    return {
      country: data.country ?? null,
      city: data.city ?? null,
      isp: data.connection?.isp ?? null,
      org: data.connection?.org ?? null,
      asn: data.connection?.asn ? `AS${data.connection.asn}` : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'hosting-check', { max: 15, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  const normalized = normalizeUrl(request.nextUrl.searchParams.get('url') ?? '');
  if (!normalized) {
    return NextResponse.json({ ok: false, error: fr ? 'Adresse invalide. Exemple : monsite.com' : 'Invalid address. Example: mysite.com' }, { status: 400 });
  }
  try {
    const page = await safeFetch(normalized, { method: 'HEAD', timeoutMs: 10_000, maxBytes: 0 });
    const base = new URL(page.finalUrl);
    const host = base.hostname;
    const [ips, tls, nsRes, aaaaRes, geo] = await Promise.all([
      resolvePublicIps(host),
      base.protocol === 'https:' ? inspectTls(host) : Promise.resolve(null),
      dohQuery(host, 'NS', 5000),
      dohQuery(host, 'AAAA', 5000),
      (async () => {
        const list = await resolvePublicIps(host);
        const v4 = list.find((ip) => !ip.includes(':')) ?? list[0] ?? null;
        return v4 ? geoFor(v4) : null;
      })(),
    ]);
    const nameservers = dohAnswers(nsRes, 'NS').map((d) => d.replace(/\.$/, ''));
    const ipv6 = dohAnswers(aaaaRes, 'AAAA');
    const server = page.headers.get('server');
    const poweredBy = page.headers.get('x-powered-by');
    const cdn = page.headers.get('cf-ray') ? 'Cloudflare' : page.headers.get('x-vercel-id') || page.headers.get('x-vercel-cache') ? 'Vercel' : page.headers.get('x-amz-cf-id') ? 'CloudFront' : page.headers.get('x-served-by') ? 'Fastly' : page.headers.get('x-cache') || page.headers.get('via') ? 'Proxy/CDN' : null;

    const checks: CheckItem[] = [
      {
        id: 'host',
        label: fr ? 'Serveur qui héberge le site' : 'Server hosting the site',
        status: 'info',
        detail: [server, cdn].filter(Boolean).join(' · ') || (fr ? 'Inconnu (en-têtes masqués).' : 'Unknown (headers hidden).'),
      },
      {
        id: 'ip',
        label: 'IPv4',
        status: ips.length ? 'pass' : 'fail',
        detail: ips.filter((ip) => !ip.includes(':')).join(', ') || (fr ? 'Aucune adresse IPv4.' : 'No IPv4 address.'),
      },
      {
        id: 'ipv6',
        label: 'IPv6',
        status: ipv6.length ? 'pass' : 'info',
        detail: ipv6.length ? ipv6.join(', ') : fr ? 'Aucune adresse IPv6 (optionnel).' : 'No IPv6 address (optional).',
      },
      {
        id: 'geo',
        label: fr ? 'Localisation et hébergeur' : 'Location and provider',
        status: geo ? 'info' : 'info',
        detail: geo ? [geo.city, geo.country, geo.isp, geo.org, geo.asn].filter(Boolean).join(' · ') : fr ? 'Information indisponible.' : 'Information unavailable.',
      },
      {
        id: 'nameservers',
        label: fr ? 'DNS chez le même prestataire ?' : 'DNS at the same provider?',
        status: nameservers.length >= 2 ? 'pass' : nameservers.length === 1 ? 'warn' : 'fail',
        detail: nameservers.length
          ? fr
            ? `${nameservers.length} serveur(s) de noms : ${nameservers.join(', ')}.`
            : `${nameservers.length} name server(s): ${nameservers.join(', ')}.`
          : fr
            ? 'Aucun serveur de noms lisible.'
            : 'No name server readable.',
      },
      {
        id: 'ttfb',
        label: fr ? 'Temps de réponse aux en-têtes (TTFB)' : 'Time to first byte (TTFB)',
        status: page.headersMs < 800 ? 'pass' : page.headersMs < 1800 ? 'warn' : 'fail',
        detail: `${page.headersMs} ms`,
      },
      {
        id: 'tls',
        label: fr ? 'Certificat TLS' : 'TLS certificate',
        status: tls ? (tls.valid ? 'pass' : 'fail') : 'info',
        detail: tls ? (tls.valid ? `${tls.issuer ?? 'TLS'} · ${fr ? 'expire dans' : 'expires in'} ${tls.daysLeft ?? '?'} ${fr ? 'jours' : 'days'}` : fr ? 'Certificat invalide ou expiré.' : 'Invalid or expired certificate.') : fr ? 'Site non HTTPS.' : 'Site not HTTPS.',
      },
      {
        id: 'powered_by',
        label: fr ? 'Technologies exposées' : 'Exposed technologies',
        status: poweredBy ? 'warn' : 'pass',
        detail: poweredBy ? `X-Powered-By : ${poweredBy}` : fr ? 'Aucune technologie révélée par les en-têtes.' : 'No technology revealed by headers.',
      },
    ];

    const report: HostingReport = {
      url: normalized.input,
      finalUrl: page.finalUrl,
      host,
      ip: ips.find((ip) => !ip.includes(':')) ?? ips[0] ?? null,
      ipv6,
      nameservers,
      server,
      cdn,
      ttfbMs: page.headersMs,
      geo,
      checks,
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof ToolError) {
      return NextResponse.json({ ok: false, error: fr ? 'Impossible de joindre le site. Vérifiez l’adresse.' : 'Could not reach the site. Check the address.' }, { status: 502 });
    }
    return NextResponse.json({ ok: false, error: fr ? 'L’analyse de l’hébergement a échoué.' : 'Hosting analysis failed.' }, { status: 500 });
  }
}
