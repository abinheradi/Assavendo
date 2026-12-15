import type { ProblemEntry, ProblemIndexItem } from '../types';
import { WEB_PROBLEMS } from './web';
import { SECURITY_PROBLEMS } from './security';
import { SEO_PROBLEMS } from './seo';
import { EMAIL_PROBLEMS } from './email';
import { CONTENT_PROBLEMS } from './content';
import { SHOP_PROBLEMS } from './shop';
import { TOOLS_PROBLEMS } from './tools';
import { DATA_PROBLEMS } from './data';
import { DELIVERABILITY_PROBLEMS } from './deliverability';
import { TECHNICAL_PROBLEMS } from './technical';

export const PROBLEMS: ProblemEntry[] = [
  ...WEB_PROBLEMS,
  ...SECURITY_PROBLEMS,
  ...SEO_PROBLEMS,
  ...EMAIL_PROBLEMS,
  ...CONTENT_PROBLEMS,
  ...SHOP_PROBLEMS,
  ...TOOLS_PROBLEMS,
  ...DATA_PROBLEMS,
  ...DELIVERABILITY_PROBLEMS,
  ...TECHNICAL_PROBLEMS,
];

export function problemBySlug(slug: string): ProblemEntry | undefined {
  return PROBLEMS.find((p) => p.slug === slug);
}

/** Titles and keywords for the whole catalogue, in the requested locale. */
export function problemIndex(locale: 'fr' | 'en'): ProblemIndexItem[] {
  return PROBLEMS.map((p) => ({
    slug: p.slug,
    domain: p.domain,
    title: p.title[locale],
    excerpt: p.problem[locale].split(/(?<=[.!?])\s/)[0] ?? p.problem[locale],
    keywords: p.keywords,
  }));
}

/**
 * Lightweight keyword search used by the public explorer.
 * Matches accents loosely (é ≈ e) and requires every word of the query to match
 * the title, the keywords or the short excerpt.
 */
export function searchProblems(items: ProblemIndexItem[], query: string): ProblemIndexItem[] {
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const words = normalize(query).split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return items;
  return items.filter((item) => {
    const haystack = normalize(`${item.title} ${item.keywords.join(' ')} ${item.excerpt}`);
    return words.every((w) => haystack.includes(w));
  });
}
