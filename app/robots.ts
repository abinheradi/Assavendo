import type { MetadataRoute } from 'next';

/**
 * Crawlers get the storefront and its legal pages; the admin console, the API, the cart and
 * the checkout stay out of the index — they are private or meaningless in a search result.
 */
export default function robots(): MetadataRoute.Robots {
  const base = (process.env.APP_URL || 'https://www.assavendo.store').replace(/\/$/, '');
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin', '/api/', '/fr/cart', '/en/cart', '/fr/checkout', '/en/checkout', '/fr/account', '/en/account'],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
