import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Clock, ShieldCheck } from 'lucide-react';
import { createTranslator, isLocale } from '../../../lib/i18n';
import { pageMetadata } from '../../../lib/seo';
import { getPublicSettings } from '../../../lib/commerce/store';
import { ContactForm } from '../../../components/services/contact-form';
import { LEGAL_DEFAULTS } from '../../../lib/legal/meta';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'fr';
  return pageMetadata({
    locale,
    path: `/${locale}/contact`,
    title: locale === 'fr' ? 'Contact — réponse sous 1 jour ouvré' : 'Contact — reply within 1 business day',
    description: locale === 'fr'
      ? 'Un problème sur votre site, vos e-mails ou votre boutique ? Écrivez-nous : diagnostic gratuit, réponse sous 1 jour ouvré, périmètre et délai annoncés à l’avance.'
      : 'An issue with your site, your email or your shop? Write to us: free diagnosis, reply within 1 business day, scope and lead time announced upfront.',
  });
}

export const dynamic = 'force-dynamic';

export default async function ContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ problem?: string; tool?: string; target?: string }>;
}) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const sp = await searchParams;
  const t = createTranslator(locale);
  const settings = await getPublicSettings();
  // Fall back to the published operator address: an empty setting must not leave the page without a contact.
  const contactEmail = settings.contact_email || LEGAL_DEFAULTS.contactEmail;
  const problemTitle = typeof sp.problem === 'string' ? sp.problem.slice(0, 200) : undefined;
  const testTool = typeof sp.tool === 'string' ? sp.tool.slice(0, 40) : undefined;
  const testTarget = typeof sp.target === 'string' ? sp.target.slice(0, 300) : undefined;
  const defaultMessage = problemTitle
    ? t('svcContactPrefill').replace('{problem}', problemTitle)
    : testTool
      ? t('svcContactPrefillResult').replace('{tool}', testTool).replace('{target}', testTarget ?? '').trim()
      : '';

  return (
    <div className="container section svc-contact-page">
      <div className="svc-contact-hero">
        <div>
          <p className="eyebrow">{t('svcContactPageEyebrow')}</p>
          <h1 className="display">{t('svcContactPageTitle')}</h1>
          <p className="lede">{t('svcContactPageSub')}</p>
          <ul className="svc-contact-points">
            <li><Clock size={16} aria-hidden="true" /> {t('svcContactPagePoint1')}</li>
            <li><ShieldCheck size={16} aria-hidden="true" /> {t('svcContactPagePoint2')}</li>
            <li><CheckCircle2 size={16} aria-hidden="true" /> {t('svcContactPagePoint3')}</li>
          </ul>
          <div className="svc-contact-why">
            <h2>{t('svcContactPageWhy')}</h2>
            <ul>
              <li>{t('svcContactPageWhy1')}</li>
              <li>{t('svcContactPageWhy2')}</li>
              <li>{t('svcContactPageWhy3')}</li>
            </ul>
          </div>
          <Link href={`/${locale}/services`} className="btn btn-ghost btn-sm">
            <ArrowLeft size={15} aria-hidden="true" /> {t('svcContactPageBack')}
          </Link>
        </div>
        <div className="svc-contact-card">
          <ContactForm
            locale={locale}
            source="contact"
            problemTitle={problemTitle}
            testTool={testTool}
            testTarget={testTarget}
            defaultMessage={defaultMessage}
            contactEmail={contactEmail || undefined}
          />
        </div>
      </div>
    </div>
  );
}
