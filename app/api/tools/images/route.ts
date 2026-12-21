import { NextRequest, NextResponse } from 'next/server';
import { parse } from 'node-html-parser';
import { normalizeUrl, safeFetch, ToolError } from '../../../../lib/services/http';
import type { CheckItem, ImagesReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_IMAGES = 60;

function formatOf(src: string): string {
  const clean = src.split('?')[0].split('#')[0].toLowerCase();
  const ext = clean.match(/\.([a-z0-9]{2,5})$/)?.[1] ?? '';
  if (['webp', 'avif', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'ico', 'bmp', 'tiff'].includes(ext)) {
    return ext === 'jpeg' ? 'jpg' : ext;
  }
  if (/\.(php|ashx|jpe?g)$/i.test(clean)) return 'jpg';
  return 'unknown';
}

export async function GET(request: NextRequest) {
  /* Outil gratuit côté visiteur, mais chaque appel sort sur Internet depuis nos serveurs :
     on plafonne par adresse pour qu'il ne devienne pas un relais. */
  const limited = await limitRequest(request, 'image-audit', { max: 15, windowMs: 10 * 60 * 1000 },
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
    const imgs = root.querySelectorAll('img').slice(0, MAX_IMAGES);

    const items = imgs.map((img) => {
      const rawSrc = img.getAttribute('src') ?? img.getAttribute('data-src') ?? '';
      let src = rawSrc;
      try {
        if (rawSrc) src = new URL(rawSrc, base).toString();
      } catch {
        /* keep raw value */
      }
      const format = formatOf(rawSrc || img.getAttribute('srcset') || '');
      const alt = img.getAttribute('alt');
      return {
        src: src || (fr ? '(image sans source)' : '(image without source)'),
        hasAlt: alt !== undefined && alt.trim().length > 0,
        hasDimensions: Boolean(img.getAttribute('width') || img.getAttribute('height') || img.getAttribute('style')?.match(/width|height/i)),
        lazy: (img.getAttribute('loading') ?? '').toLowerCase() === 'lazy',
        format,
      };
    });

    const total = items.length;
    const missingAlt = items.filter((i) => !i.hasAlt).length;
    const missingDimensions = items.filter((i) => !i.hasDimensions).length;
    const lazy = items.filter((i) => i.lazy).length;
    const modernFormat = items.filter((i) => ['webp', 'avif', 'svg'].includes(i.format)).length;
    const legacyFormat = items.filter((i) => ['jpg', 'jpeg', 'png', 'gif', 'bmp'].includes(i.format)).length;
    const withSrcset = imgs.filter((img) => img.getAttribute('srcset')).length;

    const checks: CheckItem[] = [
      {
        id: 'count',
        label: fr ? 'Images trouvées dans la page' : 'Images found on the page',
        status: total ? 'info' : 'info',
        detail: total
          ? total >= MAX_IMAGES
            ? fr
              ? `${MAX_IMAGES} premières images analysées (page volumineuse).`
              : `First ${MAX_IMAGES} images analysed (large page).`
            : `${total}`
          : fr
            ? 'Aucune image : rien à vérifier.'
            : 'No image: nothing to check.',
      },
      {
        id: 'alt',
        label: fr ? 'Textes alternatifs (alt)' : 'Alternative text (alt)',
        status: total === 0 ? 'pass' : missingAlt === 0 ? 'pass' : missingAlt / total > 0.5 ? 'fail' : 'warn',
        detail: total === 0 ? fr ? 'Aucune image.' : 'No image.' : missingAlt ? (fr ? `${missingAlt} image(s) sans alt sur ${total}.` : `${missingAlt} image(s) without alt out of ${total}.`) : fr ? 'Toutes les images ont un texte alternatif.' : 'All images have alternative text.',
      },
      {
        id: 'dimensions',
        label: fr ? 'Largeur et hauteur déclarées' : 'Width and height declared',
        status: total === 0 ? 'pass' : missingDimensions === 0 ? 'pass' : missingDimensions / total > 0.3 ? 'warn' : 'pass',
        detail: total === 0 ? fr ? 'Aucune image.' : 'No image.' : missingDimensions ? (fr ? `${missingDimensions} image(s) sans dimensions (décalage d’affichage).` : `${missingDimensions} image(s) without dimensions (layout shift).`) : fr ? 'Toutes les images déclarent leurs dimensions.' : 'All images declare their dimensions.',
      },
      {
        id: 'formats',
        label: fr ? 'Formats modernes (WebP, AVIF, SVG)' : 'Modern formats (WebP, AVIF, SVG)',
        status: total === 0 ? 'info' : legacyFormat === 0 ? 'pass' : modernFormat === 0 ? 'warn' : 'pass',
        detail: total === 0 ? fr ? 'Aucune image.' : 'No image.' : fr ? `${modernFormat} moderne(s), ${legacyFormat} ancien(s).` : `${modernFormat} modern, ${legacyFormat} legacy.`,
      },
      {
        id: 'lazy',
        label: fr ? 'Chargement différé (loading="lazy")' : 'Lazy loading (loading="lazy")',
        status: total === 0 ? 'info' : lazy > 0 ? 'pass' : 'warn',
        detail: total === 0 ? fr ? 'Aucune image.' : 'No image.' : lazy ? (fr ? `${lazy} image(s) en chargement différé.` : `${lazy} lazy-loaded image(s).`) : fr ? 'Aucune image en chargement différé : la page ralentit au premier affichage.' : 'No lazy-loaded image: the first render is slower.',
      },
      {
        id: 'srcset',
        label: 'srcset (images adaptatives)',
        status: total === 0 ? 'info' : withSrcset ? 'pass' : 'warn',
        detail: total === 0 ? fr ? 'Aucune image.' : 'No image.' : withSrcset ? (fr ? `${withSrcset} image(s) avec variantes de taille.` : `${withSrcset} image(s) with size variants.`) : fr ? 'Aucun srcset : les téléphones chargent la grande image.' : 'No srcset: phones download the full-size image.',
      },
    ];

    const report: ImagesReport = {
      url: normalized.input,
      finalUrl: page.finalUrl,
      total,
      missingAlt,
      missingDimensions,
      lazy,
      modernFormat,
      legacyFormat,
      withSrcset,
      items,
      checks,
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof ToolError) {
      return NextResponse.json({ ok: false, error: fr ? 'Impossible de lire la page à analyser. Vérifiez l’adresse.' : 'Could not read the page to analyse. Check the address.' }, { status: 502 });
    }
    return NextResponse.json({ ok: false, error: fr ? 'L’analyse des images a échoué.' : 'Image analysis failed.' }, { status: 500 });
  }
}
