import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isLocale, createTranslator, type Locale } from '../../../../lib/i18n';
import { getPublicSettings } from '../../../../lib/commerce/store';
import { countryName } from '../../../../lib/format';
import {
  LEGAL_DEFAULTS,
  LEGAL_DOCS,
  LEGAL_UPDATED_AT,
  OFFICIAL_SITE,
  extractToc,
  getLegalDoc,
  isLegalDoc,
  legalUpdatedLabel,
  readableAddress,
  type IdentityRow,
} from '../../../../lib/legal';
import { LegalDocumentBody, LegalTocList, type LegalRenderContext } from '../../../../components/legal/legal-doc';

export const dynamic = 'force-dynamic';

type Params = Promise<{ locale: string; doc: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale: raw, doc } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  if (!isLegalDoc(doc)) return { title: locale === 'fr' ? 'Document introuvable' : 'Document not found' };
  const content = getLegalDoc(doc, locale);
  return {
    title: content.title,
    description: content.summary,
    alternates: {
      canonical: `/${locale}/legal/${doc}`,
      languages: { fr: `/fr/legal/${doc}`, en: `/en/legal/${doc}` },
    },
  };
}

export default async function LegalPage({ params }: { params: Params }) {
  const { locale: raw, doc } = await params;
  const locale: Locale = isLocale(raw) ? raw : 'fr';
  if (!isLegalDoc(doc)) notFound();
  const t = createTranslator(locale);
  const settings = await getPublicSettings();
  const content = getLegalDoc(doc, locale);
  const toc = extractToc(content.body);

  const legalName = settings.legal_name || LEGAL_DEFAULTS.legalName;
  const companyNumber = settings.company_number || LEGAL_DEFAULTS.companyNumber;
  const address = readableAddress(settings.registered_address || LEGAL_DEFAULTS.registeredAddress);
  const email = settings.contact_email || LEGAL_DEFAULTS.contactEmail;
  const site = OFFICIAL_SITE;
  const country = countryName(settings.store_country || LEGAL_DEFAULTS.country, locale);

  const identity: IdentityRow[] = [
    { label: t('legalLegalName'), value: legalName },
    { label: t('legalForm'), value: t('legalFormValue') },
    { label: t('legalCompanyNumber'), value: companyNumber },
    { label: t('legalRegistry'), value: t('legalRegistryValue') },
    { label: t('legalRegisteredAddress'), value: address },
    { label: t('legalCountry'), value: country },
  ];
  if (settings.vat_number) identity.push({ label: t('legalVat'), value: settings.vat_number });
  identity.push({ label: t('legalContact'), value: email, href: `mailto:${email}` });
  identity.push({ label: t('legalWebsite'), value: site.replace(/^https?:\/\//, ''), href: site });

  const ctx: LegalRenderContext = { locale, email, legalName, address, site, identity };
  const otherDocs = LEGAL_DOCS.filter((d) => d !== doc);

  return (
    <div className="container legal-page">
      <header className="legal-head">
        <p className="eyebrow">{content.eyebrow}</p>
        <h1 className="display legal-title">{content.title}</h1>
        <p className="lede legal-summary">{content.summary}</p>
        <p className="legal-meta">
          <span>
            <time dateTime={LEGAL_UPDATED_AT}>{t('legalIntro', { date: legalUpdatedLabel(locale) })}</time>
          </span>
          {locale === 'en' && <span className="legal-meta-sep">{t('legalPrevails')}</span>}
        </p>
      </header>

      <div className="legal-layout">
        <aside className="legal-aside">
          <nav className="legal-toc" aria-label={t('legalToc')}>
            <p className="legal-toc-title">
              {t('legalToc')} <span className="legal-toc-count">{t('legalTocCount', { count: toc.length })}</span>
            </p>
            <LegalTocList entries={toc} />
          </nav>
          <details className="legal-toc-details">
            <summary className="legal-toc-summary">
              {t('legalToc')} <span className="legal-toc-count">{t('legalTocCount', { count: toc.length })}</span>
            </summary>
            <LegalTocList entries={toc} />
          </details>
        </aside>

        <article className="legal-article prose">
          <LegalDocumentBody body={content.body} ctx={ctx} identityTitle={t('legalSeller')} />
        </article>
      </div>

      <nav className="legal-related" aria-label={t('legalOtherDocs')}>
        <p className="legal-related-title">{t('legalOtherDocs')}</p>
        <div className="legal-related-links">
          {otherDocs.map((other) => (
            <Link key={other} href={`/${locale}/legal/${other}`} className="legal-related-link">
              {getLegalDoc(other, locale).title}
            </Link>
          ))}
          <Link href={`/${locale}/contact`} className="legal-related-link">
            {t('legalContact')}
          </Link>
        </div>
      </nav>
    </div>
  );
}
