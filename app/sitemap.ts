import type { MetadataRoute } from 'next';
import { getListedCatalog } from '../lib/commerce/store';
import { LOCALES, isLocale } from '../lib/i18n';

/**
 * Every indexable page, in both languages, with the language alternates Google expects.
 * Products come from the live catalogue, so a new listing is discoverable the day it ships.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.APP_URL || 'https://www.assavendo.store').replace(/\/$/, '');
  const now = new Date();

  /* `/domaines` et `/aide` sont des pages d'entrée réelles (recherche de nom, guides) : elles
     manquaient au sitemap, donc Google ne les découvrait que par liens internes. */
  const staticPaths = [
    '', '/shop', '/services', '/domaines', '/aide', '/contact', '/track',
    '/legal/terms', '/legal/privacy', '/legal/shipping', '/legal/returns',
  ];
  const priorities: Record<string, number> = { '': 1, '/shop': 0.9, '/domaines': 0.9, '/services': 0.8 };

  const entries: MetadataRoute.Sitemap = [];
  for (const locale of LOCALES) {
    for (const path of staticPaths) {
      entries.push({
        url: `${base}/${locale}${path}`,
        lastModified: now,
        changeFrequency: path === '' || path === '/shop' || path === '/domaines' ? 'daily' : 'monthly',
        priority: priorities[path] ?? 0.6,
        alternates: {
          languages: Object.fromEntries(LOCALES.map((l) => [l, `${base}/${l}${path}`])),
        },
      });
    }
  }

  try {
    const catalog = await getListedCatalog();
    for (const product of catalog) {
      const updated = product.updated_at ? new Date(product.updated_at) : now;
      for (const locale of LOCALES) {
        if (!isLocale(locale)) continue;
        entries.push({
          url: `${base}/${locale}/product/${product.slug}`,
          lastModified: updated,
          changeFrequency: 'weekly',
          priority: 0.8,
          alternates: {
            languages: Object.fromEntries(LOCALES.map((l) => [l, `${base}/${l}/product/${product.slug}`])),
          },
        });
      }
    }
  } catch {
    /* A catalogue read failure must not take the sitemap down; static pages are still valid. */
  }

  return entries;
}
