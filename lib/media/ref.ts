/**
 * Opaque references for media that still lives at the supplier.
 *
 * Putting a supplier CDN URL in a query string (`?src=https%3A%2F%2Fcf.cjdropshipping.com…`)
 * hands the customer the address of the source shop as soon as they open the image or the video
 * in a new tab. The URL is therefore base64url-encoded, which keeps it opaque in the markup
 * without needing any storage. The route still checks the host allowlist, so this is only
 * obfuscation — the security boundary stays the allowlist.
 *
 * This module runs on both sides (a client gallery component builds video URLs), so it avoids
 * `Buffer` and relies on the web-standard `btoa`/`atob` present in Node and in browsers.
 */

function toBase64(binary: string): string {
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(binary, 'binary').toString('base64');
}

function fromBase64(value: string): string {
  if (typeof atob === 'function') return atob(value);
  return Buffer.from(value, 'base64').toString('binary');
}

export function encodeRef(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return toBase64(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeRef(ref: string): string | null {
  try {
    const binary = fromBase64(ref.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}
