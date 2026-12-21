import { NextRequest, NextResponse } from 'next/server';
import { parse } from 'node-html-parser';
import { normalizeUrl, safeFetch, ToolError } from '../../../../lib/services/http';
import type { CheckItem, SchemaReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** Collects every @type value found in a JSON-LD document (objects, arrays, @graph). */
function collectTypes(node: unknown, out: Set<string>): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectTypes(item, out);
    return;
  }
  if (typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;
  const type = obj['@type'];
  if (typeof type === 'string') out.add(type);
  else if (Array.isArray(type)) type.forEach((t) => typeof t === 'string' && out.add(t));
  for (const key of Object.keys(obj)) {
    if (key === '@type') continue;
    collectTypes(obj[key], out);
  }
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'schema-check', { max: 20, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  const normalized = normalizeUrl(request.nextUrl.searchParams.get('url') ?? '');
  if (!normalized) {
    return NextResponse.json({ ok: false, error: fr ? 'Adresse invalide. Exemple : monsite.com' : 'Invalid address. Example: mysite.com' }, { status: 400 });
  }
  try {
    const page = await safeFetch(normalized, { timeoutMs: 12_000, maxBytes: 2_000_000 });
    const html = page.body ? new TextDecoder('utf-8').decode(page.body) : '';
    const root = parse(html, { comment: false });
    const base = new URL(page.finalUrl);
    const meta = (selector: string) => root.querySelector(selector)?.getAttribute('content')?.trim() ?? null;

    const blocks = root.querySelectorAll('script[type="application/ld+json"]');
    const types = new Set<string>();
    let invalidBlocks = 0;
    for (const block of blocks) {
      const raw = block.text.trim();
      if (!raw) continue;
      try {
        collectTypes(JSON.parse(raw), types);
      } catch {
        invalidBlocks += 1;
      }
    }
    const microdata = root.querySelectorAll('[itemscope]').length;
    const canonicalRaw = root.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null;
    let canonical: string | null = null;
    if (canonicalRaw) {
      try {
        canonical = new URL(canonicalRaw, base).toString();
      } catch {
        canonical = canonicalRaw;
      }
    }
    const hreflang = root
      .querySelectorAll('link[rel="alternate"][hreflang]')
      .map((el) => ({ lang: el.getAttribute('hreflang') ?? '', href: el.getAttribute('href') ?? '' }))
      .filter((x) => x.lang);

    const openGraph = {
      title: meta('meta[property="og:title"]'),
      image: meta('meta[property="og:image"]'),
      description: meta('meta[property="og:description"]'),
      type: meta('meta[property="og:type"]'),
    };
    const twitterCard = meta('meta[name="twitter:card"]');

    const typeList = Array.from(types).sort();
    const checks: CheckItem[] = [
      {
        id: 'jsonld',
        label: 'JSON-LD',
        status: blocks.length ? 'pass' : microdata ? 'warn' : 'info',
        detail: blocks.length
          ? fr
            ? `${blocks.length} bloc(s) détecté(s).`
            : `${blocks.length} block(s) found.`
          : microdata
            ? fr
              ? 'Pas de JSON-LD, mais du microdata est présent.'
              : 'No JSON-LD, but microdata is present.'
            : fr
              ? 'Aucun balisage structuré : pas de résultats enrichis possibles.'
              : 'No structured markup: rich results are not possible.',
      },
      {
        id: 'valid',
        label: fr ? 'JSON-LD valide' : 'Valid JSON-LD',
        status: invalidBlocks ? 'fail' : blocks.length ? 'pass' : 'info',
        detail: invalidBlocks
          ? fr
            ? `${invalidBlocks} bloc(s) illisible(s) : une virgule en trop ou un guillemet cassé suffit à invalider le balisage.`
            : `${invalidBlocks} unreadable block(s): a stray comma or broken quote invalidates the markup.`
          : blocks.length
            ? fr
              ? 'Tous les blocs se lisent sans erreur.'
              : 'All blocks parse without error.'
            : fr
              ? 'Aucun bloc à valider.'
              : 'No block to validate.',
      },
      {
        id: 'types',
        label: fr ? 'Types détectés' : 'Detected types',
        status: typeList.length ? 'info' : 'info',
        detail: typeList.length ? typeList.join(', ') : fr ? 'Aucun type.' : 'No type.',
      },
      {
        id: 'opengraph',
        label: 'Open Graph',
        status: openGraph.title || openGraph.image ? 'pass' : 'warn',
        detail: [openGraph.title ? 'og:title' : null, openGraph.image ? 'og:image' : null, openGraph.description ? 'og:description' : null].filter(Boolean).join(', ') || (fr ? 'Absent : les liens partagés n’ont ni titre ni image.' : 'Missing: shared links have no title or image.'),
      },
      {
        id: 'canonical',
        label: fr ? 'Adresse canonique' : 'Canonical URL',
        status: canonical ? 'pass' : 'warn',
        detail: canonical ?? (fr ? 'Absente.' : 'Missing.'),
      },
      {
        id: 'hreflang',
        label: 'hreflang',
        status: hreflang.length ? 'pass' : 'info',
        detail: hreflang.length ? hreflang.map((h) => `${h.lang} → ${h.href}`).join(' | ') : fr ? 'Aucune version linguistique déclarée.' : 'No language version declared.',
      },
    ];

    const report: SchemaReport = {
      url: normalized.input,
      finalUrl: page.finalUrl,
      checks,
      types: typeList,
      jsonLdBlocks: blocks.length,
      invalidBlocks,
      microdata,
      openGraph,
      twitterCard,
      canonical,
      hreflang,
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof ToolError) {
      return NextResponse.json({ ok: false, error: fr ? 'Impossible de lire la page à analyser. Vérifiez l’adresse.' : 'Could not read the page to analyse. Check the address.' }, { status: 502 });
    }
    return NextResponse.json({ ok: false, error: fr ? 'L’analyse des données structurées a échoué.' : 'Structured data analysis failed.' }, { status: 500 });
  }
}
