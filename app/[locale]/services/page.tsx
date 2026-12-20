import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ArrowRight, CheckCircle2, Globe2, ShieldCheck, Sparkles, Wrench } from 'lucide-react';
import { createTranslator, isLocale } from '../../../lib/i18n';
import { problemIndex } from '../../../lib/services/problems';
import { ServicesExplorer } from '../../../components/services/services-explorer';
import { FeaturedProbe } from '../../../components/services/featured-probe';
import { getPublicSettings } from '../../../lib/commerce/store';
import { pageMetadata } from '../../../lib/seo';
import { LEGAL_DEFAULTS } from '../../../lib/legal/meta';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'fr';
  return pageMetadata({
    locale,
    path: `/${locale}/services`,
    title: locale === 'fr' ? 'Diagnostic gratuit de site, e-mail et domaine' : 'Free site, e-mail and domain checks',
    description: locale === 'fr'
      ? 'Identifiez votre problème (site lent, sécurité, référencement, e-mails, vente en ligne…) et lancez un test gratuit directement depuis le navigateur, puis découvrez la prestation qui le résout.'
      : 'Identify your issue (slow site, security, SEO, email, online sales…) and run a free test right in your browser, then discover the service that resolves it.',
  });
}

export const dynamic = 'force-dynamic';

export default async function ServicesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ focus?: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const sp = await searchParams;
  const t = createTranslator(locale);
  const fr = locale === 'fr';
  const index = problemIndex(locale);
  const focusSlug = typeof sp.focus === 'string' ? sp.focus : undefined;
  const settings = await getPublicSettings().catch(() => null);
  const contactEmail = settings?.contact_email || LEGAL_DEFAULTS.contactEmail;

  return (
    <>
      <div className="container page-head svc-head">
        <p className="eyebrow">{t('svcEyebrow')}</p>
        <h1 className="display">{t('svcTitle')}</h1>
        <p className="lede">{t('svcSubtitle')}</p>
        <div className="svc-head-points">
          <span><CheckCircle2 size={15} aria-hidden="true" /> {t('svcPointFree')}</span>
          <span><Sparkles size={15} aria-hidden="true" /> {t('svcPointInstant')}</span>
          <span><ShieldCheck size={15} aria-hidden="true" /> {t('svcPointProof')}</span>
        </div>
      </div>

      <div className="container">
        <FeaturedProbe locale={locale} />
      </div>

      <div className="container section svc-section">
        <div className="section-head">
          <div>
            <p className="eyebrow">{t('svcFindEyebrow')}</p>
            <h2 className="display">{t('svcFindTitle')}</h2>
          </div>
        </div>
        <Suspense fallback={<div className="svc-skeleton" aria-busy="true" />}>
          <ServicesExplorer index={index} focusSlug={focusSlug} locale={locale} contactEmail={contactEmail} />
        </Suspense>
      </div>

      <section className="section svc-howto">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">{t('svcHowEyebrow')}</p>
              <h2 className="display">{t('svcHowTitle')}</h2>
            </div>
          </div>
          <div className="family-grid">
            <div className="family-card" style={{ minHeight: 0 }}>
              <span className="family-icon"><Wrench size={21} /></span>
              <h3>{t('svcHow1Title')}</h3>
              <p>{t('svcHow1Text')}</p>
            </div>
            <div className="family-card" style={{ minHeight: 0 }}>
              <span className="family-icon"><ShieldCheck size={21} /></span>
              <h3>{t('svcHow2Title')}</h3>
              <p>{t('svcHow2Text')}</p>
            </div>
            <div className="family-card" style={{ minHeight: 0 }}>
              <span className="family-icon"><Globe2 size={21} /></span>
              <h3>{t('svcHow3Title')}</h3>
              <p>{t('svcHow3Text')}</p>
            </div>
          </div>
          <div className="svc-tail-cta">
            <Link href={`/${locale}/shop?family=services`} className="btn btn-primary btn-lg">
              {t('svcCtaAll')} <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <span className="muted">
              {fr
                ? 'Prestations accompagnées : périmètre clair, livrables suivis dans votre espace client.'
                : 'Accompanied services: clear scope, deliverables tracked in your account.'}
            </span>
          </div>
        </div>
      </section>
    </>
  );
}
