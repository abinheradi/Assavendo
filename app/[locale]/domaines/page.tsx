import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, CheckCircle2, Globe2, ShieldCheck } from 'lucide-react';
import { getPublishedCatalog, publicProduct } from '../../../lib/commerce/store';
import { formatMinor } from '../../../lib/format';
import { isLocale } from '../../../lib/i18n';
import { pageMetadata } from '../../../lib/seo';
import { DomainSearch } from '../../../components/shop/domain-search';

/* Le catalogue change peu, la disponibilité est vérifiée en direct par l'API : la page
   elle-même peut être mise en cache quelques minutes. */
export const revalidate = 300;

const DOMAIN_SLUG = 'nom-de-domaine';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  return pageMetadata({
    locale,
    path: `/${locale}/domaines`,
    title: locale === 'fr' ? 'Rechercher un nom de domaine' : 'Search for a domain name',
    description: locale === 'fr'
      ? 'Vérifiez la disponibilité réelle d’un nom de domaine chez le registre, comparez les extensions vendues et commandez en ligne. Enregistrement sous un jour ouvré.'
      : 'Check a domain name against the registry, compare the extensions we sell and order online. Registered within one business day.',
  });
}

export default async function DomainsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const fr = locale === 'fr';

  const catalog = await getPublishedCatalog().catch(() => []);
  const found = catalog.find((product) => product.slug === DOMAIN_SLUG) ?? null;
  const product = found ? publicProduct(found, locale) : null;
  const variants = product?.variants ?? [];
  const currency = product?.baseCurrency ?? 'USD';

  return (
    <>
      <div className="container page-head">
        <p className="eyebrow">{fr ? 'Noms de domaine' : 'Domain names'}</p>
        <h1 className="display">{fr ? 'Réservez votre nom de domaine' : 'Reserve your domain name'}</h1>
        <p className="lede">
          {fr
            ? 'Disponibilité vérifiée en direct chez le registre, prix affiché par an, enregistrement sous un jour ouvré.'
            : 'Availability checked live with the registry, price shown per year, registered within one business day.'}
        </p>
      </div>

      <div className="container" style={{ paddingBottom: 40 }}>
        {product ? (
          <DomainSearch locale={locale} productId={product.id} />
        ) : (
          <div className="alert alert-info">
            <Globe2 size={16} aria-hidden="true" />
            <div>
              {fr
                ? 'La vente de noms de domaine n’est pas encore ouverte. Écrivez-nous pour être prévenu.'
                : 'Domain sales are not open yet. Contact us to be notified.'}
            </div>
          </div>
        )}
      </div>

      {variants.length > 0 && (
        <section className="section">
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">{fr ? 'Tarifs' : 'Pricing'}</p>
                <h2 className="display">{fr ? 'Les extensions vendues' : 'Extensions we sell'}</h2>
              </div>
            </div>
            <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
              <table className="adm-table adm-table-compact" style={{ minWidth: 420 }}>
                <thead>
                  <tr>
                    <th>{fr ? 'Extension' : 'Extension'}</th>
                    <th className="cell-num">{fr ? 'Enregistrement / an' : 'Registration / year'}</th>
                    <th className="cell-num">{fr ? 'Renouvellement' : 'Renewal'}</th>
                  </tr>
                </thead>
                <tbody>
                  {variants.map((variant) => (
                    <tr key={variant.id}>
                      <td><span className="cell-main">{variant.name}</span></td>
                      <td className="cell-num">{variant.priceMinor === null ? '—' : formatMinor(variant.priceMinor, variant.currency || currency, locale)}</td>
                      <td className="cell-num">{variant.renewalMinor === null ? '—' : formatMinor(variant.renewalMinor, variant.currency || currency, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">{fr ? 'Ce qui est compris' : 'What is included'}</p>
              <h2 className="display">{fr ? 'Un domaine, pas une surprime' : 'A domain, no hidden premium'}</h2>
            </div>
          </div>
          <ul className="domain-points">
            <li><CheckCircle2 size={16} aria-hidden="true" /> {fr ? 'Disponibilité interrogée chez le registre avant l’achat, pas une estimation.' : 'Availability asked at the registry before purchase, not an estimate.'}</li>
            <li><ShieldCheck size={16} aria-hidden="true" /> {fr ? 'WHOIS confidentiel sur les extensions qui le permettent, e-mail du titulaire à valider sous 15 jours.' : 'WHOIS privacy where the extension allows it; the holder’s e-mail must be verified within 15 days.'}</li>
            <li><Globe2 size={16} aria-hidden="true" /> {fr ? 'Serveurs de noms posés à l’enregistrement ; vous pouvez les changer ensuite.' : 'Name servers set at registration; you can change them later.'}</li>
          </ul>
          <p style={{ marginTop: 18 }}>
            <Link href={`/${locale}/product/${DOMAIN_SLUG}`} className="btn btn-outline">
              {fr ? 'Voir la fiche détaillée' : 'See the full listing'} <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
