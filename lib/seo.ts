import type { Metadata } from 'next';

/** Canonical host: the storefront, unless a deployment overrides it. */
export const SITE_URL = (process.env.APP_URL || 'https://www.assavendo.store').replace(/\/+$/, '');
export const SITE_NAME = 'Assavendo';

export const SITE_DESCRIPTION = {
  fr: 'Assavendo réunit dans une même boutique des produits numériques, des prestations web et des articles expédiés par des fournisseurs vérifiés.',
  en: 'Assavendo brings digital products, web services and supplier-shipped items together in one verified store.',
} as const;

/** Short titles: search results cut around 60 characters, brand included. */
export const HOME_TITLE = {
  fr: 'Assavendo — Boutique numérique et articles expédiés',
  en: 'Assavendo — Digital goods and shipped items',
} as const;

/**
 * One entry point for page metadata: canonical URL, language alternates, Open Graph and a
 * Twitter card. Pages that omit `openGraph` inherit nothing usable from a static template, so
 * every page goes through here.
 */
export function pageMetadata({
  locale,
  path,
  title,
  description,
  type = 'website',
  image,
}: {
  locale: 'fr' | 'en';
  path: string;
  title: string;
  description: string;
  type?: 'website' | 'article' | 'product';
  image?: string | null;
}): Metadata {
  const other = locale === 'fr' ? 'en' : 'fr';
  const images = image
    ? [{ url: image, alt: title }]
    : [{ url: `${SITE_URL}/opengraph-image`, width: 1200, height: 630, alt: `${SITE_NAME} — ${title}` }];
  return {
    title,
    description,
    alternates: {
      canonical: path,
      languages: {
        [locale]: path,
        [other]: path.replace(`/${locale}`, `/${other}`),
        'x-default': path.replace(`/${locale}`, '/fr'),
      },
    },
    openGraph: {
      type: type === 'product' ? 'website' : type,
      url: `${SITE_URL}${path}`,
      siteName: SITE_NAME,
      title,
      description,
      locale: locale === 'fr' ? 'fr_FR' : 'en_US',
      alternateLocale: locale === 'fr' ? ['en_US'] : ['fr_FR'],
      images,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: images.map((entry) => entry.url),
    },
  };
}

/** Escapes a JSON-LD payload so a product title can never close the script tag. */
export function jsonLdScript(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
