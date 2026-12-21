import { NextRequest, NextResponse } from 'next/server';
import { extractCheckableLinks } from '../../../../lib/services/analyze';
import { normalizeUrl, safeFetch, ToolError } from '../../../../lib/services/http';
import type { LinksReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const CONCURRENCY = 8;
const MAX_LINKS = 24;
const BUDGET_MS = 22_000;
const PER_CHECK_MS = 4000;

type LinkResult = { url: string; status: number | null; ok: boolean; internal: boolean };

async function checkOne(link: { url: string; internal: boolean }): Promise<LinkResult> {
  const normalized = normalizeUrl(link.url);
  if (!normalized) return { url: link.url, status: null, ok: false, internal: link.internal };
  try {
    let res = await safeFetch(normalized, { method: 'HEAD', timeoutMs: PER_CHECK_MS, maxRedirects: 3, maxBytes: 0 });
    if (res.status === 405 || res.status === 501 || res.status === 403 || res.status === 400) {
      res = await safeFetch(normalized, { method: 'GET', timeoutMs: PER_CHECK_MS, maxRedirects: 3, maxBytes: 1 });
    }
    return { url: link.url, status: res.status, ok: res.status >= 200 && res.status < 400, internal: link.internal };
  } catch {
    return { url: link.url, status: null, ok: false, internal: link.internal };
  }
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'link-audit', { max: 15, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const params = request.nextUrl.searchParams;
  const locale = params.get('locale') === 'en' ? 'en' : 'fr';
  const normalized = normalizeUrl(params.get('url') ?? '');
  if (!normalized) {
    return NextResponse.json({ ok: false, error: locale === 'fr' ? 'Adresse invalide. Exemple : monsite.com/contact' : 'Invalid address. Example: mysite.com/contact' }, { status: 400 });
  }
  const started = Date.now();
  try {
    const page = await safeFetch(normalized, { timeoutMs: 9_000, maxBytes: 1_500_000 });
    const html = page.body ? new TextDecoder('utf-8').decode(page.body) : '';
    const candidates = extractCheckableLinks(html, page.finalUrl, MAX_LINKS);
    const results: LinkResult[] = [];
    for (let i = 0; i < candidates.length; i += CONCURRENCY) {
      if (Date.now() - started > BUDGET_MS) {
        // Out of time budget: report the remaining links as unchecked instead of timing out.
        for (const rest of candidates.slice(i)) results.push({ url: rest.url, status: null, ok: false, internal: rest.internal });
        break;
      }
      const slice = candidates.slice(i, i + CONCURRENCY);
      const chunk = await Promise.all(slice.map((l) => checkOne(l)));
      results.push(...chunk);
    }
    const report: LinksReport = {
      url: normalized.input,
      finalUrl: page.finalUrl,
      checked: results.length,
      broken: results.filter((r) => !r.ok).length,
      links: results,
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof ToolError) {
      return NextResponse.json({ ok: false, error: locale === 'fr' ? 'Impossible de lire la page à analyser. Vérifiez l’adresse.' : 'Could not read the page to analyse. Check the address.' }, { status: 502 });
    }
    return NextResponse.json({ ok: false, error: locale === 'fr' ? 'L’analyse des liens a échoué.' : 'Link analysis failed.' }, { status: 500 });
  }
}
