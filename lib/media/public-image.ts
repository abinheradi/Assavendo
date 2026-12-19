import { encodeRef } from './ref';

/**
 * Serving supplier pictures without telling the buyer where they come from.
 *
 * Imported listings keep the supplier's own image URLs (cf.cjdropshipping.com, ae01.alicdn.com…).
 * Rendering those directly shows the marketplace hostname in the page source, in the `og:image`
 * meta tag and in every "save image as…" dialog — the exact trail that sends a customer to buy
 * the same item cheaper at the source. Those hosts are therefore streamed through our own route,
 * which also lets us control caching and stop a hotlink-protected host from breaking the gallery.
 *
 * Everything already hosted on our storage, or on a host that is not a supplier CDN, is left as is.
 */

const SUPPLIER_IMAGE_HOST =
  /(^|\.)(cjdropshipping\.(com|cn)|alicdn\.com|aliexpress\.(com|ru)|alibaba\.com|taobao\.com|tmall\.com|1688\.com|dhgate\.com|aliyuncs\.com)$/i;

/** A clip must never be rewritten to the image route: the gallery would lose its player. */
const VIDEO_FILE = /\.(mp4|webm|mov|m4v|ogv)(?:$|[?#])/i;

export function isSupplierImageHost(hostname: string): boolean {
  return SUPPLIER_IMAGE_HOST.test(hostname);
}

export function isVideoUrl(url: string): boolean {
  return VIDEO_FILE.test(url);
}

/** True for an http(s) picture hosted by a supplier CDN. */
export function isSupplierImageUrl(url: string): boolean {
  if (isVideoUrl(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && isSupplierImageHost(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Public URL to put in a `<img src>`: proxied for supplier CDNs, untouched otherwise.
 *
 * Only pictures are rewritten. `download-only-api.cjdropshipping.com` also matches the host
 * allowlist, and videos used to be sent to the *image* route (they came back as a broken
 * picture, and the gallery then filtered them out and showed nothing at all).
 */
export function publicImageUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (!/^https?:\/\//i.test(url)) return url;
  if (isVideoUrl(url)) return url;
  if (!isSupplierImageUrl(url)) return url;
  return `/api/media/image?id=${encodeRef(url)}`;
}

/** Absolute URL for `og:image` and JSON-LD, where a relative path is not allowed. */
export function absoluteUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  const base = (process.env.APP_URL || 'https://assavendo.store').replace(/\/$/, '');
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
}
