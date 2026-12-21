import { NextRequest, NextResponse } from 'next/server';
import { parse } from 'node-html-parser';
import { normalizeUrl, safeFetch, ToolError } from '../../../../lib/services/http';
import type { AssetsReport, CheckItem } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const CONCURRENCY = 6;
const MAX_ASSETS = 30;
const BUDGET_MS = 20_000;
const PER_ASSET_MS = 4000;

type AssetKind = 'script' | 'style' | 'image' | 'font' | 'other';

function kindOf(url: string, hint: AssetKind): AssetKind {
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  if (hint !== 'other') return hint;
  if (/\.(woff2?|ttf|otf|eot)$/.test(clean)) return 'font';
  if (/\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(clean)) return 'image';
  if (/\.css$/.test(clean)) return 'style';
  if (/\.m?js$/.test(clean)) return 'script';
  return 'other';
}

async function measure(asset: { url: string; type: AssetKind }): Promise<{ url: string; type: string; bytes: number | null; ok: boolean }> {
  const normalized = normalizeUrl(asset.url);
  if (!normalized) return { url: asset.url, type: asset.type, bytes: null, ok: false };
  try {
    const res = await safeFetch(normalized, { method: 'GET', timeoutMs: PER_ASSET_MS, maxRedirects: 3, maxBytes: 3_000_000 });
    const lengthHeader = res.headers.get('content-length');
    const bytes = lengthHeader && Number(lengthHeader) > 0 && res.bodyBytes === 0 ? Number(lengthHeader) : res.bodyBytes || (lengthHeader ? Number(lengthHeader) : null);
    return { url: asset.url, type: asset.type, bytes: Number.isFinite(bytes as number) ? (bytes as number) : null, ok: res.status >= 200 && res.status < 400 };
  } catch {
    return { url: asset.url, type: asset.type, bytes: null, ok: false };
  }
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'asset-audit', { max: 15, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  const normalized = normalizeUrl(request.nextUrl.searchParams.get('url') ?? '');
  if (!normalized) {
    return NextResponse.json({ ok: false, error: fr ? 'Adresse invalide. Exemple : monsite.com' : 'Invalid address. Example: mysite.com' }, { status: 400 });
  }
  const started = Date.now();
  try {
    const page = await safeFetch(normalized, { timeoutMs: 12_000, maxBytes: 2_000_000 });
    const html = page.body ? new TextDecoder('utf-8').decode(page.body) : '';
    const root = parse(html, { comment: false });
    const base = new URL(page.finalUrl);
    const seen = new Set<string>();
    const assets: Array<{ url: string; type: AssetKind }> = [];
    const push = (raw: string | undefined, hint: AssetKind) => {
      if (!raw) return;
      const value = raw.trim();
      if (!value || /^(data:|javascript:|#)/i.test(value)) return;
      let abs: URL;
      try {
        abs = new URL(value, base);
      } catch {
        return;
      }
      if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return;
      const key = abs.toString();
      if (seen.has(key)) return;
      seen.add(key);
      assets.push({ url: key, type: kindOf(key, hint) });
    };
    for (const el of root.querySelectorAll('script[src]')) push(el.getAttribute('src'), 'script');
    for (const el of root.querySelectorAll('link[rel~="stylesheet"][href]')) push(el.getAttribute('href'), 'style');
    for (const el of root.querySelectorAll('link[rel="preload"][href]')) {
      const as = (el.getAttribute('as') ?? '').toLowerCase();
      push(el.getAttribute('href'), as === 'font' ? 'font' : as === 'style' ? 'style' : as === 'script' ? 'script' : 'other');
    }
    for (const el of root.querySelectorAll('img[src]')) push(el.getAttribute('src'), 'image');

    const selected = assets.slice(0, MAX_ASSETS);
    const items: Array<{ url: string; type: string; bytes: number | null; ok: boolean }> = [];
    for (let i = 0; i < selected.length; i += CONCURRENCY) {
      if (Date.now() - started > BUDGET_MS) {
        for (const rest of selected.slice(i)) items.push({ url: rest.url, type: rest.type, bytes: null, ok: true });
        break;
      }
      const chunk = await Promise.all(selected.slice(i, i + CONCURRENCY).map(measure));
      items.push(...chunk);
    }

    const totalBytes = items.reduce((sum, i) => sum + (i.bytes ?? 0), 0);
    const byType = { script: 0, style: 0, image: 0, font: 0, other: 0 };
    for (const item of items) {
      const k = item.type as AssetKind;
      if (k in byType) byType[k] += item.bytes ?? 0;
      else byType.other += item.bytes ?? 0;
    }
    const heavy = [...items].filter((i) => i.bytes !== null).sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0)).slice(0, 8);
    const htmlBytes = page.bodyBytes;
    const total = htmlBytes + totalBytes;

    const kb = (n: number) => `${Math.round(n / 1024)} Ko`;
    const checks: CheckItem[] = [
      {
        id: 'html',
        label: fr ? 'Page HTML seule' : 'HTML page alone',
        status: htmlBytes < 150_000 ? 'pass' : htmlBytes < 500_000 ? 'warn' : 'fail',
        detail: kb(htmlBytes),
      },
      {
        id: 'assets',
        label: fr ? 'Ressources mesurées' : 'Measured resources',
        status: 'info',
        detail: fr ? `${items.length} ressource(s), ${kb(totalBytes)}.` : `${items.length} resource(s), ${kb(totalBytes)}.`,
      },
      {
        id: 'total',
        label: fr ? 'Poids total de la page' : 'Total page weight',
        status: total < 1_000_000 ? 'pass' : total < 3_000_000 ? 'warn' : 'fail',
        detail: fr
          ? `${kb(total)} (HTML ${kb(htmlBytes)} + ressources ${kb(totalBytes)})`
          : `${kb(total)} (HTML ${kb(htmlBytes)} + resources ${kb(totalBytes)})`,
      },
      {
        id: 'scripts',
        label: fr ? 'Poids des scripts' : 'Script weight',
        status: byType.script < 300_000 ? 'pass' : byType.script < 1_000_000 ? 'warn' : 'fail',
        detail: `${kb(byType.script)}, ${items.filter((i) => i.type === 'script').length} ${fr ? 'fichier(s)' : 'file(s)'}`,
      },
      {
        id: 'images',
        label: fr ? 'Poids des images de la page d’accueil' : 'Image weight on the first page',
        status: byType.image < 500_000 ? 'pass' : byType.image < 2_000_000 ? 'warn' : 'fail',
        detail: kb(byType.image),
      },
      {
        id: 'failures',
        label: fr ? 'Ressources injoignables' : 'Unreachable resources',
        status: items.some((i) => !i.ok) ? 'fail' : 'pass',
        detail: items.some((i) => !i.ok)
          ? (fr ? `${items.filter((i) => !i.ok).length} ressource(s) en erreur.` : `${items.filter((i) => !i.ok).length} resource(s) failed.`)
          : fr
            ? 'Toutes les ressources répondent.'
            : 'All resources respond.',
      },
      {
        id: 'heaviest',
        label: fr ? 'Ressources les plus lourdes' : 'Heaviest resources',
        status: 'info',
        detail: heavy.length ? heavy.map((h) => `${h.url.split('/').pop()?.split('?')[0] ?? h.url} (${h.bytes !== null ? Math.round(h.bytes / 1024) + ' Ko' : '?'})`).join(', ') : '—',
      },
    ];

    const report: AssetsReport = {
      url: normalized.input,
      finalUrl: page.finalUrl,
      htmlBytes,
      totalBytes,
      requests: items.length,
      byType,
      items,
      checks,
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof ToolError) {
      return NextResponse.json({ ok: false, error: fr ? 'Impossible de lire la page à analyser. Vérifiez l’adresse.' : 'Could not read the page to analyse. Check the address.' }, { status: 502 });
    }
    return NextResponse.json({ ok: false, error: fr ? 'La mesure du poids de la page a échoué.' : 'Page weight measurement failed.' }, { status: 500 });
  }
}
