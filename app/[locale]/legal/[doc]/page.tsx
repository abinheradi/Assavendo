import { notFound } from 'next/navigation';
import { isLocale, createTranslator } from '../../../../lib/i18n';
import type { Metadata } from 'next';

const DOCS = ['terms', 'privacy', 'shipping', 'returns'] as const;
type Doc = (typeof DOCS)[number];

export function generateStaticParams() {
  return ['fr', 'en'].flatMap((locale) => DOCS.map((doc) => ({ locale, doc })));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; doc: string }> }): Promise<Metadata> {
  const { locale, doc } = await params;
  const t = createTranslator(isLocale(locale) ? locale : 'fr');
  const title = doc === 'terms' ? t('footerTerms') : doc === 'privacy' ? t('footerPrivacy') : doc === 'shipping' ? t('footerShipping') : t('footerReturns');
  return { title, alternates: { canonical: `/${locale}/legal/${doc}`, languages: { fr: `/fr/legal/${doc}`, en: `/en/legal/${doc}` } } };
}

export default async function LegalPage({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale: raw, doc } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  if (!DOCS.includes(doc as Doc)) notFound();
  const t = createTranslator(locale);
  const map: Record<Doc, { title: string; body: string }> = {
    terms: { title: t('footerTerms'), body: t('termsBody') },
    privacy: { title: t('footerPrivacy'), body: t('privacyBody') },
    shipping: { title: t('footerShipping'), body: t('shippingBody') },
    returns: { title: t('footerReturns'), body: t('returnsBody') },
  };
  const content = map[doc as Doc];
  return (
    <div className="container">
      <div className="page-head">
        <p className="eyebrow">{t('footerLegal')}</p>
        <h1 className="display" style={{ fontSize: '2.2rem' }}>{content.title}</h1>
        <p className="muted">{t('legalIntro')}</p>
      </div>
      <article className="prose">
        <p>{content.body}</p>
        <h2>{locale === 'fr' ? 'Contact' : 'Contact'}</h2>
        <p>{locale === 'fr' ? 'Pour toute question relative à cette page, utilisez le suivi de commande ou écrivez-nous à l’adresse de contact publiée sur la boutique.' : 'For any question about this page, use order tracking or write to the contact address published on the store.'}</p>
      </article>
    </div>
  );
}
