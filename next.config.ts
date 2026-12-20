import type { NextConfig } from 'next';

/**
 * Content-Security-Policy: the storefront loads its own scripts (Next.js hydration), Google
 * Fonts stylesheets and remote product images (supplier CDNs, Supabase storage). Payments go
 * through a full-page redirect to Stripe Checkout, so no Stripe script runs on our pages: the
 * policy stays closed to every other origin.
 */
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' https://*.supabase.co https://api.stripe.com",
  "frame-src https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com",
  "form-action 'self' https://checkout.stripe.com",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

/**
 * Public pages are the same document for every visitor (no cookie, no header), so the CDN may
 * keep them: 60 s matches the data cache, and `stale-while-revalidate` serves the previous copy
 * while the new one is built. Personal pages (cart, checkout, account, orders) keep Next's
 * `private, no-store`.
 */
const pageCache = [{ key: 'Cache-Control', value: 'public, s-maxage=60, stale-while-revalidate=300' }];
const cachedPages = [
  '/:locale(fr|en)',
  '/:locale(fr|en)/shop',
  '/:locale(fr|en)/product/:slug',
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      ...cachedPages.map((source) => ({ source, headers: pageCache })),
      { source: '/:path*', headers: securityHeaders },
    ];
  },
};

export default nextConfig;
