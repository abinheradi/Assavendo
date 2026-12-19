import { extractMediaFromHtml } from '../ai/medias';
import type { ImportedProduct } from './types';

const IMAGE_MAX = 20;
const VIDEO_MAX = 6;

/**
 * Supplier APIs expose a subset of the listing: a 20-photo product often comes back with four, and
 * the videos are not in the response at all. The listing page itself still shows them, so it is
 * read here and merged in — without ever inventing a URL.
 *
 * Best effort by design: a slow or blocked page leaves the record untouched.
 */
export async function enrichSupplierMedia(product: ImportedProduct, timeoutMs = 8000): Promise<ImportedProduct> {
  const page = product.pageUrl || product.sourceUrl;
  if (!/^https?:\/\//i.test(page)) return product;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(page, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36',
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en,fr;q=0.8',
      },
      cache: 'no-store',
    });
    if (!res.ok) return product;
    const html = (await res.text()).slice(0, 2_000_000);
    const found = extractMediaFromHtml(html, page);

    const images = [...product.images];
    for (const url of found.images) {
      if (images.length >= IMAGE_MAX) break;
      if (!images.includes(url)) images.push(url);
    }
    const videos = [...product.videos];
    for (const url of found.videos) {
      if (videos.length >= VIDEO_MAX) break;
      if (!videos.includes(url)) videos.push(url);
    }

    return { ...product, images: images.slice(0, IMAGE_MAX), videos: videos.slice(0, VIDEO_MAX) };
  } catch {
    return product;
  } finally {
    clearTimeout(timer);
  }
}
