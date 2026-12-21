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
  /**
   * `'unsafe-inline'` reste nécessaire pour les scripts de démarrage que Next.js injecte dans le
   * document. Un nonce par requête supprimerait cette tolérance, mais rendrait **chaque page
   * dynamique** : la coquille HTML n'est plus identique pour tous les visiteurs, donc plus de
   * cache CDN. C'est un arbitrage de produit, pas un oubli — voir docs/AUDIT_FINAL_2026-12-21.md.
   * En attendant, `script-src-attr 'none'` ferme la porte la plus facile : aucun attribut
   * `onclick=` / `onerror=` ne peut s'exécuter, même injecté.
   */
  "script-src 'self' 'unsafe-inline'",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' https://*.supabase.co https://api.stripe.com",
  "frame-src https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "form-action 'self'",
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

/**
 * Cart, checkout, account and order pages are client-side views with no useful crawlable text.
 * `robots.txt` already keeps them out; this header stops the indexing even if a crawler lands
 * on one through a shared link.
 */
const noindexedPages = [
  '/:locale(fr|en)/cart',
  '/:locale(fr|en)/checkout',
  '/:locale(fr|en)/account',
  '/:locale(fr|en)/order/:orderNumber',
];
const noindex = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  /* Le nom de domaine n'est plus une fiche produit : un ancien lien (ou un résultat de
     recherche) doit atterrir sur l'écran de recherche, pas sur une page morte. */
  async redirects() {
    return [
      { source: '/:locale(fr|en)/product/nom-de-domaine', destination: '/:locale/domaines', permanent: true },
    ];
  },
  async headers() {
    return [
      ...cachedPages.map((source) => ({ source, headers: pageCache })),
      ...noindexedPages.map((source) => ({ source, headers: noindex })),
      { source: '/:path*', headers: securityHeaders },
    ];
  },
};

export default nextConfig;
