import { NextRequest, NextResponse } from 'next/server';
import { normalizeUrl } from '../../../../lib/services/http';
import type { PagespeedReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface PsiAudit {
  displayValue?: string;
  score?: number | null;
}
interface PsiResponse {
  error?: { message?: string; code?: number };
  lighthouseResult?: {
    categories?: Record<string, { score?: number | null }>;
    audits?: Record<string, PsiAudit>;
  };
}

function auditValue(audits: Record<string, PsiAudit> | undefined, id: string): string | null {
  const audit = audits?.[id];
  if (!audit) return null;
  return audit.displayValue ?? (typeof audit.score === 'number' ? `${Math.round(audit.score * 100)}%` : null);
}

function errorMessage(locale: 'fr' | 'en', code: string): string {
  const fr: Record<string, string> = {
    invalid_url: 'Adresse invalide. Exemple : monsite.com',
    not_configured: 'Le score Google PageSpeed nécessite une clé gratuite (variable d’environnement PAGESPEED_API_KEY). En attendant, le test de vitesse intégré reste disponible.',
    quota: 'Le quota gratuit de l’API PageSpeed est atteint pour le moment. Réessayez plus tard ou utilisez le test de vitesse intégré.',
    failed: 'Google PageSpeed n’a pas pu analyser cette page.',
    timeout: 'L’analyse Google PageSpeed a dépassé le temps imparti. Réessayez.',
  };
  const en: Record<string, string> = {
    invalid_url: 'Invalid address. Example: mysite.com',
    not_configured: 'The Google PageSpeed score requires a free key (PAGESPEED_API_KEY environment variable). Meanwhile, the built-in speed test is still available.',
    quota: 'The free PageSpeed API quota is reached for now. Try again later or use the built-in speed test.',
    failed: 'Google PageSpeed could not analyse this page.',
    timeout: 'The Google PageSpeed analysis timed out. Try again.',
  };
  return (locale === 'fr' ? fr : en)[code] ?? (locale === 'fr' ? 'Analyse impossible.' : 'Analysis failed.');
}

export async function GET(request: NextRequest) {
  /* Chaque analyse sort sur Internet et peut consommer un quota facturé : on plafonne. */
  const limited = await limitRequest(request, 'pagespeed', { max: 8, windowMs: 10 * 60 * 1000, failClosed: true },
    { fr: 'Trop d’analyses demandées. Réessayez dans quelques minutes.', en: 'Too many checks requested. Try again in a few minutes.' });
  if (limited) return limited;

  const params = request.nextUrl.searchParams;
  const locale = params.get('locale') === 'en' ? 'en' : 'fr';
  const strategy = params.get('strategy') === 'desktop' ? 'desktop' : 'mobile';
  const normalized = normalizeUrl(params.get('url') ?? '');
  if (!normalized) {
    return NextResponse.json({ ok: false, error: errorMessage(locale, 'invalid_url') }, { status: 400 });
  }
  const key = process.env.PAGESPEED_API_KEY || process.env.GOOGLE_PAGESPEED_API_KEY || '';
  const target = normalized.url.toString();
  const categories = ['performance', 'accessibility', 'best-practices', 'seo'].map((c) => `category=${c}`).join('&');
  const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(target)}&strategy=${strategy}&${categories}${key ? `&key=${encodeURIComponent(key)}` : ''}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 55_000);
  try {
    const res = await fetch(apiUrl, { signal: controller.signal, cache: 'no-store' });
    const data = (await res.json().catch(() => ({}))) as PsiResponse;
    if (res.status === 429 || data.error?.code === 429) {
      const report: PagespeedReport = {
        configured: Boolean(key),
        url: target,
        strategy,
        scores: null,
        metrics: [],
        note: errorMessage(locale, key ? 'quota' : 'not_configured'),
      };
      return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
    }
    if (!res.ok || !data.lighthouseResult) {
      const report: PagespeedReport = {
        configured: Boolean(key),
        url: target,
        strategy,
        scores: null,
        metrics: [],
        note: errorMessage(locale, key ? 'failed' : 'not_configured'),
      };
      return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
    }
    const cats = data.lighthouseResult.categories ?? {};
    const audits = data.lighthouseResult.audits;
    const pct = (v: number | null | undefined) => (typeof v === 'number' ? Math.round(v * 100) : null);
    const metrics: Array<{ label: string; value: string }> = [];
    const push = (label: string, id: string) => {
      const value = auditValue(audits, id);
      if (value) metrics.push({ label, value });
    };
    push(locale === 'fr' ? 'Premier affichage (FCP)' : 'First Contentful Paint (FCP)', 'first-contentful-paint');
    push('Largest Contentful Paint (LCP)', 'largest-contentful-paint');
    push('Total Blocking Time (TBT)', 'total-blocking-time');
    push(locale === 'fr' ? 'Décalage cumulé (CLS)' : 'Cumulative Layout Shift (CLS)', 'cumulative-layout-shift');
    push('Speed Index', 'speed-index');
    push(locale === 'fr' ? 'Données réelles (CrUX)' : 'Real-user data (CrUX)', 'metrics');
    const report: PagespeedReport = {
      configured: Boolean(key),
      url: target,
      strategy,
      scores: {
        performance: pct(cats.performance?.score),
        accessibility: pct(cats.accessibility?.score),
        bestPractices: pct(cats['best-practices']?.score),
        seo: pct(cats.seo?.score),
      },
      metrics,
      note: key ? null : errorMessage(locale, 'not_configured'),
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const aborted = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
    const report: PagespeedReport = {
      configured: Boolean(key),
      url: target,
      strategy,
      scores: null,
      metrics: [],
      note: errorMessage(locale, aborted ? 'timeout' : 'failed'),
    };
    return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
  } finally {
    clearTimeout(timer);
  }
}
