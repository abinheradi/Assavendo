/**
 * Turning a supplier video URL into something a browser can actually play.
 *
 * CJ hosts its product videos on a download endpoint that only answers requests carrying a
 * `Referer: https://developers.cjdropshipping.com` header (and rate-limits heavy direct use).
 * A `<video src>` pointing there fails on every browser, so those clips are streamed through
 * our own route, which adds the header and forwards byte ranges.
 */

import { encodeRef } from './ref';

const CJ_VIDEO_HOST = /(^|\.)cjdropshipping\.(com|cn)$/i;

export function isSupplierVideoProxyNeeded(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && CJ_VIDEO_HOST.test(parsed.hostname);
  } catch {
    return false;
  }
}

/** Public URL to put in a `<video src>`: proxied for CJ, untouched for everything else. */
export function playbackUrl(url: string): string {
  if (!/^https?:\/\//i.test(url)) return url;
  if (!isSupplierVideoProxyNeeded(url)) return url;
  return `/api/media/video?id=${encodeRef(url)}`;
}
