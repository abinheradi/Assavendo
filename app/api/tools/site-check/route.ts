import { NextRequest, NextResponse } from 'next/server';
import { analyzeHtml } from '../../../../lib/services/analyze';
import { inspectTls, normalizeUrl, resolvePublicIps, safeFetch, ToolError } from '../../../../lib/services/http';
import type { SiteReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function errorText(locale: 'fr' | 'en', code: string): string {
  const fr: Record<string, string> = {
    invalid_url: 'Adresse invalide. Exemple attendu : monsite.com',
    blocked_target: 'Cette adresse ne peut pas être analysée (réseau interne ou privé).',
    dns_failed: 'Le nom de domaine n’existe pas ou ne se résout pas.',
    timeout: 'Le site met trop de temps à répondre. Réessayez ou vérifiez l’adresse.',
    fetch_failed: 'Impossible de joindre le site.',
    too_many_redirects: 'Trop de redirections successives.',
    bad_redirect: 'Redirection invalide vers une adresse non autorisée.',
  };
  const en: Record<string, string> = {
    invalid_url: 'Invalid address. Expected format: mysite.com',
    blocked_target: 'This address cannot be analysed (internal or private network).',
    dns_failed: 'The domain name does not exist or cannot be resolved.',
    timeout: 'The site is taking too long to respond. Try again or check the address.',
    fetch_failed: 'Could not reach the site.',
    too_many_redirects: 'Too many successive redirects.',
    bad_redirect: 'Invalid redirect to a disallowed address.',
  };
  return (locale === 'fr' ? fr : en)[code] ?? (locale === 'fr' ? 'L’analyse a échoué.' : 'The analysis failed.');
}

/** Fetches a URL (following redirects safely) and returns its body as text. */
async function fetchText(root: URL, path: string, timeoutMs = 5000): Promise<{ status: number | null; text: string }> {
  const target = new URL(path, root);
  const normalized = normalizeUrl(target.toString());
  if (!normalized) return { status: null, text: '' };
  try {
    const res = await safeFetch(normalized, { timeoutMs, maxBytes: 400_000, maxRedirects: 3 });
    const text = res.body ? new TextDecoder('utf-8').decode(res.body) : '';
    return { status: res.status, text };
  } catch {
    return { status: null, text: '' };
  }
}

export async function GET(request: NextRequest) {
  /* Chaque analyse sort sur Internet et peut consommer un quota facturé : on plafonne. */
  const limited = await limitRequest(request, 'site-check', { max: 10, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const params = request.nextUrl.searchParams;
  const locale = params.get('locale') === 'en' ? 'en' : 'fr';
  const normalized = normalizeUrl(params.get('url') ?? '');
  if (!normalized) {
    return NextResponse.json({ ok: false, error: errorText(locale, 'invalid_url') }, { status: 400 });
  }
  try {
    const result = await safeFetch(normalized, { timeoutMs: 13_000, maxBytes: 2_500_000 });
    const base = new URL(result.finalUrl);
    const html = result.body ? new TextDecoder('utf-8').decode(result.body) : '';
    const [tls, ips, robotsRes] = await Promise.all([
      base.protocol === 'https:' ? inspectTls(base.hostname) : Promise.resolve({ valid: false, daysLeft: null, issuer: null, subject: null, validTo: null, error: 'no_tls' }),
      resolvePublicIps(base.hostname),
      fetchText(base, '/robots.txt'),
    ]);

    const robotsText = robotsRes.text ?? '';
    const robotsPresent = robotsRes.status === 200 && robotsText.length > 0;
    let robotsSitemap: string | null = null;
    let robotsBlocksAll: boolean | null = null;
    if (robotsPresent) {
      const sitemapMatch = robotsText.match(/^\s*sitemap:\s*(\S+)/im);
      robotsSitemap = sitemapMatch ? sitemapMatch[1] : null;
      // "User-agent: *" followed by a blanket Disallow: /
      const groupMatch = robotsText.match(/user-agent:\s*\*\s*(?:\r?\n(?!\s*user-agent:)[^\n]*)*/i);
      if (groupMatch) {
        robotsBlocksAll = /^\s*disallow:\s*\/\s*(?:$|[#\r\n])/im.test(groupMatch[0]);
      } else if (/^\s*disallow:\s*\/\s*$/im.test(robotsText)) {
        robotsBlocksAll = true;
      }
    }

    let sitemapUrl: string | null = robotsSitemap;
    if (!sitemapUrl) {
      // Common convention, checked only when robots.txt declares nothing.
      sitemapUrl = new URL('/sitemap.xml', base).toString();
    }
    if (sitemapUrl) {
      try {
        sitemapUrl = new URL(sitemapUrl, base).toString();
      } catch {
        sitemapUrl = new URL('/sitemap.xml', base).toString();
      }
    }
    const sitemapRes = sitemapUrl ? await fetchText(base, sitemapUrl) : { status: null as number | null, text: '' };
    const sitemapReport = {
      url: sitemapUrl,
      present: sitemapRes.status === 200,
      status: sitemapRes.status,
    };

    const contentLengthHeader = result.headers.get('content-length');
    const report: SiteReport = analyzeHtml({
      html,
      finalUrl: result.finalUrl,
      status: result.status,
      headers: result.headers,
      tls,
      redirects: result.redirects,
      timing: { headersMs: result.headersMs, totalMs: result.totalMs },
      bodyBytes: result.bodyBytes,
      contentLength: contentLengthHeader ? Number(contentLengthHeader) || null : null,
      encoding: result.headers.get('content-encoding'),
      resolvedIp: ips[0] ?? null,
      robots: { present: robotsPresent, sitemap: robotsSitemap, blocksAll: robotsBlocksAll },
      sitemap: sitemapReport,
      guessedScheme: normalized.guessedScheme,
    });
    report.input = normalized.input;
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof ToolError) {
      const status = error.code === 'timeout' || error.code === 'fetch_failed' || error.code === 'dns_failed' ? 502 : 400;
      return NextResponse.json({ ok: false, error: errorText(locale, error.code), code: error.code }, { status });
    }
    console.error('site-check failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: locale === 'fr' ? 'L’analyse a échoué.' : 'The analysis failed.' }, { status: 500 });
  }
}
