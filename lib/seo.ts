import type { Metadata } from 'next';

/** Canonical host: the storefront, unless a deployment overrides it. */
export const SITE_URL = (process.env.APP_URL || 'https://www.assavendo.store').replace(/\/+$/, '');
export const SITE_NAME = 'Assavendo';

/**
 * Descriptions are written for the search result, not for the home page: they must state the two
 * facts the old site got wrong — the store is bilingual (FR/EN) and its prices are in US dollars
 * with international shipping. Kept under ~155 characters so Google shows them whole.
 */
export const SITE_DESCRIPTION = {
  fr: 'Boutique bilingue FR/EN : noms de domaine, fichiers à télécharger, prestations web et articles expédiés. Prix en dollars US, livraison internationale.',
  en: 'Bilingual FR/EN store: domain names, downloadable files, web work and shipped items. US-dollar prices, worldwide shipping.',
} as const;

/** Short titles: search results cut around 60 characters, brand included. */
export const HOME_TITLE = {
  fr: 'Assavendo, trois catalogues et un seul panier',
  en: 'Assavendo, three catalogues and one cart',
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
  absoluteTitle = false,
}: {
  locale: 'fr' | 'en';
  path: string;
  title: string;
  description: string;
  type?: 'website' | 'article' | 'product';
  image?: string | null;
  /** Set when the title already carries the brand, or when the template would push it past 60 characters. */
  absoluteTitle?: boolean;
}): Metadata {
  const other = locale === 'fr' ? 'en' : 'fr';
  const images = image
    ? [{ url: image, alt: title }]
    : [{ url: `${SITE_URL}/og`, width: 1200, height: 630, alt: `${SITE_NAME}, ${title}` }];
  /* "Assavendo — …" must not become "Assavendo — … · Assavendo": no template on branded titles. */
  const resolvedTitle = absoluteTitle || title.includes(SITE_NAME) ? { absolute: title } : title;
  return {
    title: resolvedTitle,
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

/** Cuts a title on a word boundary so a search result never shows a truncated word. */
export function shortenTitle(value: string, max = 58): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`;
}

/** Escapes a JSON-LD payload so a product title can never close the script tag. */
export function jsonLdScript(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
