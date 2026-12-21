import { NextRequest } from 'next/server';
import { isSupplierImageUrl } from '../../../../lib/media/public-image';
import { decodeRef } from '../../../../lib/media/ref';
import { limitRequest } from '../../../../lib/rate-limit';

export const runtime = 'nodejs';

const PASSTHROUGH = ['content-type', 'etag', 'last-modified'];

/**
 * Streams a supplier-hosted product picture to the storefront.
 *
 * Imported listings point at the supplier CDN; serving them directly leaks the marketplace
 * hostname in the markup, in `og:image` and in the browser's image URL. This route keeps the
 * bytes coming from the supplier while the buyer only ever sees our own domain. Only known
 * supplier CDNs are accepted, so it cannot be used as an open relay.
 */
export async function GET(request: NextRequest) {
  /* Proxy d'images/vidéos fournisseurs : la réponse est mise en cache un an côté CDN, mais un
     script qui change d'URL à chaque appel contourne le cache et consomme notre bande passante. */
  const limited = await limitRequest(request, 'media-proxy', { max: 300, windowMs: 60 * 1000 },
    { fr: 'Trop de demandes d’images. Patientez une minute.', en: 'Too many image requests. Wait a minute.' });
  if (limited) return limited;

  const params = request.nextUrl.searchParams;
  const src = params.get('id')
    ? (decodeRef(params.get('id')!) ?? '')
    : (params.get('src') ?? '');
  let target: URL;
  try {
    target = new URL(src);
  } catch {
    return new Response('Invalid image source.', { status: 400 });
  }
  if (target.protocol !== 'https:' || !isSupplierImageUrl(src)) {
    return new Response('Unsupported image source.', { status: 400 });
  }

  const controller = new AbortController();
  const handshake = setTimeout(() => controller.abort(), 10_000);
  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      headers: {
        Accept: 'image/avif,image/webp,image/*,*/*;q=0.5',
        'User-Agent': 'Mozilla/5.0 (compatible; AssavendoMedia/1.0)',
      },
      redirect: 'follow',
      signal: controller.signal,
      /* Not stored in the framework data cache (2 MB cap would truncate a large picture): the
         response headers below let the CDN keep it for a year instead. */
      cache: 'no-store',
    });
  } catch {
    return new Response('Image source unreachable.', { status: 502 });
  } finally {
    clearTimeout(handshake);
  }

  if (!upstream.ok) {
    return new Response('Image source refused the request.', { status: 502 });
  }
  const type = upstream.headers.get('content-type') ?? '';
  if (!/^image\//i.test(type)) {
    return new Response('Image source returned something else.', { status: 502 });
  }

  const out = new Headers();
  for (const key of PASSTHROUGH) {
    const value = upstream.headers.get(key);
    if (value) out.set(key, value);
  }
  out.set('Cache-Control', 'public, max-age=604800, s-maxage=31536000, stale-while-revalidate=86400');
  out.set('X-Content-Type-Options', 'nosniff');
  return new Response(upstream.body, { status: 200, headers: out });
}

export async function HEAD(request: NextRequest) {
  const response = await GET(request);
  return new Response(null, { status: response.status, headers: response.headers });
}
