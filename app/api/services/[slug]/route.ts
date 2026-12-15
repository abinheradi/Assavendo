import { NextRequest, NextResponse } from 'next/server';
import { problemBySlug } from '../../../../lib/services/problems';

export const dynamic = 'force-dynamic';

/** Returns one problem/service entry (full texts) in the requested locale. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const locale = request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fr';
  const entry = problemBySlug(slug);
  if (!entry) {
    return NextResponse.json({ error: locale === 'fr' ? 'Ce service est introuvable.' : 'This service was not found.' }, { status: 404 });
  }
  const localized = {
    slug: entry.slug,
    domain: entry.domain,
    title: { fr: entry.title.fr, en: entry.title.en },
    problem: { fr: entry.problem.fr, en: entry.problem.en },
    solution: { fr: entry.solution.fr, en: entry.solution.en },
    proof: { fr: entry.proof.fr, en: entry.proof.en },
    lead: { fr: entry.lead.fr, en: entry.lead.en },
    tools: entry.tools,
    external: entry.external,
    serviceQuery: entry.serviceQuery,
    keywords: entry.keywords,
  };
  return NextResponse.json({ problem: localized, locale }, { headers: { 'cache-control': 'public, s-maxage=3600, stale-while-revalidate=86400' } });
}
