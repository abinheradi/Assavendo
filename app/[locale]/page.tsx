import Link from 'next/link';
import { Activity, ArrowRight, Download, Globe2, Layers, Package, ShieldCheck, Truck, Wrench } from 'lucide-react';
import { getPublishedCatalog, publicProduct } from '../../lib/commerce/store';
import { createTranslator, isLocale, PRODUCT_TYPE_FAMILIES } from '../../lib/i18n';
import { ProductCard } from '../../components/shop/product-card';
import type { Metadata } from 'next';
import { HOME_TITLE, SITE_DESCRIPTION, pageMetadata } from '../../lib/seo';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'fr';
  return pageMetadata({
    locale,
    path: `/${locale}`,
    title: HOME_TITLE[locale],
    description: SITE_DESCRIPTION[locale],
  });
}

/* Public catalogue pages: rendered once, cached by the CDN, refreshed every five minutes. The
   admin also revalidates them on save, so a new product never waits for the timer. */
export const revalidate = 300;

export function generateStaticParams() {
  return [{ locale: 'fr' }, { locale: 'en' }];
}

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const t = createTranslator(locale);
  const catalog = await getPublishedCatalog();
  const products = catalog.map((p) => publicProduct(p, locale));
  const featured = products.slice(0, 8);

  const families = [
    {
      id: 'digital',
      href: `/${locale}/shop?family=digital`,
      icon: <Download size={21} />,
      title: t('homeDigitalTitle'),
      text: t('homeDigitalText'),
    },
    {
      id: 'services',
      href: `/${locale}/shop?family=services`,
      icon: <Wrench size={21} />,
      title: t('homeServicesTitle'),
      text: t('homeServicesText'),
    },
    {
      id: 'physical',
      href: `/${locale}/shop?family=physical`,
      icon: <Truck size={21} />,
      title: t('homePhysicalTitle'),
      text: t('homePhysicalText'),
    },
    {
      id: 'diagnostics',
      href: `/${locale}/services`,
      icon: <Activity size={21} />,
      title: t('navDiagnostics'),
      text: locale === 'fr' ? 'Disponibilité, HTTPS, vitesse, référencement, e-mails. Trois tests gratuits qui montrent ce qui bloque, puis la correction chiffrée.' : 'Availability, HTTPS, speed, SEO, e-mail. Three free checks that show what blocks you, then the fix with its price.',
    },
  ];

  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <p className="eyebrow reveal">{t('homeEyebrow')}</p>
          <h1 className="display reveal reveal-1">{t('homeTitle')}</h1>
          <p className="lede reveal reveal-2">{t('homeSubtitle')}</p>
          <div className="hero-actions reveal reveal-3">
            <Link href={`/${locale}/shop`} className="btn btn-primary btn-lg">
              {t('homeExplore')} <ArrowRight size={17} />
            </Link>
            <Link href="#families" className="btn btn-outline btn-lg">{t('homeHowItWorks')}</Link>
          </div>
          <div className="hero-trust">
            <span><ShieldCheck size={15} /> {t('homeTrustSecureTitle')}</span>
            <span><Layers size={15} /> {t('homeTrustPriceTitle')}</span>
            <span><Globe2 size={15} /> {locale === 'fr' ? 'Multi-devises' : 'Multi-currency'}</span>
          </div>
        </div>
      </section>

      <section className="section" id="families" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">{locale === 'fr' ? 'LES TROIS FAMILLES' : 'THE THREE FAMILIES'}</p>
              <h2 className="display">{t('homeFamiliesTitle')}</h2>
            </div>
          </div>
          <div className="family-grid">
            {families.map((f) => (
              <Link key={f.id} href={f.href} className="family-card">
                <span className="family-icon">{f.icon}</span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
                <span className="family-link">{t('homeExplore')} <ArrowRight size={15} /></span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">{locale === 'fr' ? 'CATALOGUE' : 'CATALOGUE'}</p>
              <h2 className="display">{t('homeFeatured')}</h2>
            </div>
            {products.length > 0 && (
              <Link href={`/${locale}/shop`} className="btn btn-ghost">
                {t('homeViewAll')} <ArrowRight size={16} />
              </Link>
            )}
          </div>
          {featured.length === 0 ? (
            <div className="empty-state">
              <span className="icon-circle"><Package size={24} /></span>
              <h3 className="display" style={{ fontSize: '1.4rem' }}>{t('homeEmptyTitle')}</h3>
              <p className="muted">{t('homeEmptyText')}</p>
            </div>
          ) : (
            <div className="product-grid">
              {featured.map((p, i) => (
                <ProductCard key={p.id} product={p} locale={locale} priority={i < 4} />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="family-grid">
            <div className="family-card" style={{ minHeight: 0 }}>
              <span className="family-icon"><ShieldCheck size={21} /></span>
              <h3>{t('homeTrustSecureTitle')}</h3>
              <p>{t('homeTrustSecureText')}</p>
            </div>
            <div className="family-card" style={{ minHeight: 0 }}>
              <span className="family-icon"><Layers size={21} /></span>
              <h3>{t('homeTrustPriceTitle')}</h3>
              <p>{t('homeTrustPriceText')}</p>
            </div>
            <div className="family-card" style={{ minHeight: 0 }}>
              <span className="family-icon"><Truck size={21} /></span>
              <h3>{t('homeTrustDeliveryTitle')}</h3>
              <p>{t('homeTrustDeliveryText')}</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
