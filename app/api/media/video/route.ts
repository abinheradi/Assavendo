import { NextRequest } from 'next/server';
import { isSupplierVideoProxyNeeded } from '../../../../lib/media/playback';
import { decodeRef } from '../../../../lib/media/ref';
import { limitRequest } from '../../../../lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CJ_REFERER = 'https://developers.cjdropshipping.com';
const PASSTHROUGH = ['content-type', 'accept-ranges', 'content-range', 'etag', 'last-modified'];

/**
 * Streams a supplier-hosted video to the storefront.
 *
 * CJ's video host rejects a browser request without its own Referer, and refuses to be embedded
 * without one: proxying keeps the clip playable while the bytes still come from the supplier.
 * Only CJ hosts are accepted, so this route can never be used as an open relay.
 */
export async function GET(request: NextRequest) {
  /* Proxy d'images/vidéos fournisseurs : la réponse est mise en cache un an côté CDN, mais un
     script qui change d'URL à chaque appel contourne le cache et consomme notre bande passante. */
  const limited = await limitRequest(request, 'media-proxy', { max: 300, windowMs: 60 * 1000 },
    { fr: 'Trop de demandes d’images. Patientez une minute.', en: 'Too many image requests. Wait a minute.' });
  if (limited) return limited;

  const params = request.nextUrl.searchParams;
  const src = params.get('id') ? (decodeRef(params.get('id')!) ?? '') : (params.get('src') ?? '');
  let target: URL;
  try {
    target = new URL(src);
  } catch {
    return new Response('Invalid video source.', { status: 400 });
  }
  if (target.protocol !== 'https:' || !isSupplierVideoProxyNeeded(src)) {
    return new Response('Unsupported video source.', { status: 400 });
  }

  const range = request.headers.get('range');
  const headers: Record<string, string> = {
    Referer: CJ_REFERER,
    Accept: 'video/*,*/*;q=0.5',
    'User-Agent': 'Mozilla/5.0 (compatible; AssavendoMedia/1.0)',
  };
  if (range) headers.Range = range;

  /* The timeout only covers the handshake. A total timeout used to abort the body of a long
     download halfway, which is what a half-played / cropped clip in the shop looked like. */
  const controller = new AbortController();
  const handshake = setTimeout(() => controller.abort(), 15_000);
  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      headers,
      redirect: 'follow',
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch {
    return new Response('Video source unreachable.', { status: 502 });
  } finally {
    clearTimeout(handshake);
  }

  if (!upstream.ok && upstream.status !== 206) {
    return new Response('Video source refused the request.', { status: 502 });
  }

  const out = new Headers();
  for (const key of PASSTHROUGH) {
    const value = upstream.headers.get(key);
    if (value) out.set(key, value);
  }
  if (!out.has('content-type')) out.set('content-type', 'video/mp4');
  /* `fetch` decompresses the body but keeps the compressed length: forwarding it would truncate
     the stream, so the accurate length is only passed when no encoding was in play. */
  const length = upstream.headers.get('content-length');
  if (length && !upstream.headers.has('content-encoding')) out.set('content-length', length);
  out.set('cache-control', 'public, max-age=3600');

  return new Response(upstream.body, { status: upstream.status, headers: out });
}
