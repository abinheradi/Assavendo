/**
 * Media enrichment for imported listings.
 *
 * Research agents usually return only the main image (and never videos), so an imported
 * product ended up with a single picture and an empty gallery. When the candidate carries a
 * public source URL, the page itself is read here and every product image — plus any
 * MP4/WebM video — is collected deterministically.
 */

const IMAGE_EXT = /\.(jpe?g|png|webp|avif|gif)(\?|$)/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m3u8)(\?|$)/i;
/** Avatars, sprites, tracking pixels and other non-product assets. */
const NOISE = /(sprite|icon|logo|avatar|badge|flag|pixel|qrcode|placeholder|loading|lazy|blank\.|1x1|spacer)/i;

export function isHttpUrl(value: unknown): boolean {
  return typeof value === 'string' && /^https?:\/\/\S+$/i.test(value);
}

/** Normalises protocol-relative and encoded URLs found in page markup. */
function absolutize(raw: string, base: string): string | null {
  let url = raw.trim().replace(/&amp;/g, '&');
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return null;
  if (url.startsWith('//')) url = `https:${url}`;
  else if (url.startsWith('/')) {
    try {
      const origin = new URL(base).origin;
      url = `${origin}${url}`;
    } catch {
      return null;
    }
  }
  if (!/^https?:\/\//i.test(url)) return null;
  return url.replace(/\\\//g, '/').slice(0, 1000);
}

function pushUnique(list: string[], url: string | null, max: number): void {
  if (!url || list.length >= max) return;
  if (list.includes(url)) return;
  list.push(url);
}

/** Extracts image and video URLs from a product page HTML. */
export function extractMediaFromHtml(html: string, pageUrl: string): { images: string[]; videos: string[] } {
  const images: string[] = [];
  const videos: string[] = [];
  const source = html.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');

  /* Open Graph / Twitter cards first: they are the product's own hero image. */
  for (const match of Array.from(source.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::secure_url)?["'][^>]+content=["']([^"']+)["']/gi))) {
    pushUnique(images, absolutize(match[1], pageUrl), 20);
  }
  for (const match of Array.from(source.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/gi))) {
    pushUnique(images, absolutize(match[1], pageUrl), 20);
  }

  /* <img src|data-src|data-lazy-src> and <source srcset> */
  for (const match of Array.from(source.matchAll(/<img[^>]+(?:data-src|data-lazy-src|data-original|src)=["']([^"']+)["']/gi))) {
    const url = absolutize(match[1], pageUrl);
    if (!url || !IMAGE_EXT.test(url) || NOISE.test(url)) continue;
    pushUnique(images, url, 20);
  }
  for (const match of Array.from(source.matchAll(/(?:srcset|data-srcset)=["']([^"']+)["']/gi))) {
    for (const part of match[1].split(',')) {
      const url = absolutize(part.trim().split(/\s+/)[0] ?? '', pageUrl);
      if (!url || !IMAGE_EXT.test(url) || NOISE.test(url)) continue;
      pushUnique(images, url, 20);
    }
  }

  /* Absolute CDN image URLs embedded in scripts (marketplace galleries are built in JS). */
  for (const match of Array.from(source.matchAll(/"(https?:\/\/[^"'\s]+?\.(?:jpe?g|png|webp)(?:\?[^"'\s]*)?)"/gi))) {
    const url = absolutize(match[1], pageUrl);
    if (!url || NOISE.test(url)) continue;
    pushUnique(images, url, 20);
  }

  /* Videos: <video src>, <source src>, and any absolute MP4/WebM reference. */
  for (const match of Array.from(source.matchAll(/<(?:video|source)[^>]+src=["']([^"']+)["']/gi))) {
    const url = absolutize(match[1], pageUrl);
    if (!url || !VIDEO_EXT.test(url)) continue;
    pushUnique(videos, url, 6);
  }
  for (const match of Array.from(source.matchAll(/"(https?:\/\/[^"'\s]+?\.(?:mp4|webm|mov)(?:\?[^"'\s]*)?)"/gi))) {
    pushUnique(videos, absolutize(match[1], pageUrl), 6);
  }

  return { images, videos };
}

/**
 * Reads the source page and merges the media it displays into the candidate.
 * Never throws: a blocked or slow page simply leaves the candidate unchanged.
 */
export async function enrichCandidateMedia<T extends { source_url: string | null; image_url: string | null; image_urls?: string[]; video_urls?: string[] }>(
  candidate: T,
  timeoutMs = 7000,
): Promise<T> {
  if (!isHttpUrl(candidate.source_url)) return candidate;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(candidate.source_url as string, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; AssavendoCatalogBot/1.0; +https://assavendo.store)',
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en,fr;q=0.8',
      },
      cache: 'no-store',
    });
    if (!response.ok) return candidate;
    const html = (await response.text()).slice(0, 1_500_000);
    const found = extractMediaFromHtml(html, candidate.source_url as string);
    const images = [...(candidate.image_urls ?? [])];
    if (!images.length && isHttpUrl(candidate.image_url)) images.push(candidate.image_url as string);
    for (const url of found.images) pushUnique(images, url, 20);
    const videos = [...(candidate.video_urls ?? [])];
    for (const url of found.videos) pushUnique(videos, url, 6);
    const main = isHttpUrl(candidate.image_url) ? (candidate.image_url as string) : images[0] ?? null;
    /* Keep the main image first so the gallery order matches the source page. */
    const ordered = main ? [main, ...images.filter((u) => u !== main)].slice(0, 20) : images.slice(0, 20);
    return { ...candidate, image_url: main, image_urls: ordered, video_urls: videos };
  } catch {
    return candidate;
  } finally {
    clearTimeout(timer);
  }
}
