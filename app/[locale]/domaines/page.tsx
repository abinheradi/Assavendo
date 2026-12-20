import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ArrowRight, BadgeCheck, CheckCircle2, Globe2, MailCheck, ShieldCheck, Timer } from 'lucide-react';
import { formatMinor } from '../../../lib/format';
import { isLocale } from '../../../lib/i18n';
import { pageMetadata } from '../../../lib/seo';
import { DomainSearch } from '../../../components/shop/domain-search';
import { loadDomainOffer, syncDomainPrices } from '../../../lib/domains/catalog';

/* La grille vient de DomainNameAPI : la page est rendue à la demande pour ne jamais figer un
   prix au moment du build. */
export const dynamic = 'force-dynamic';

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

  /* La grille est réalignée sur DNA en tâche de fond : la page ne doit pas attendre le réveil de
     l'instance Render gratuite (jusqu'à une minute). La recherche, elle, attend la
     synchronisation — c'est là que le prix doit être juste. */
  void syncDomainPrices().catch(() => null);
  const offer = await loadDomainOffer();
  const currency = offer.currency;
  const tiers = offer.tiers;
  const sellable = Boolean(offer.productId) && tiers.length > 0;

  const steps = fr
    ? [
        { title: '1. Cherchez votre nom', text: 'Tapez le nom seul (par exemple « assavendo »). Nous interrogeons le registre pour toutes les extensions vendues, en une fois.' },
        { title: '2. Choisissez une extension disponible', text: 'Le prix affiché est le prix de vente à l’année, celui que vous paierez. Une extension déjà prise ou vendue en premium n’est pas proposée à l’achat.' },
        { title: '3. Payez et désignez le titulaire', text: 'Au paiement, vous indiquez le nom, l’adresse postale, le pays et le téléphone du propriétaire du domaine. Ces informations partent chez le registre : elles doivent être exactes.' },
        { title: '4. Nous enregistrons sous un jour ouvré', text: 'Le domaine est créé à votre nom. Vous recevez la confirmation de commande, puis les informations de gestion dès que le registre a validé.' },
        { title: '5. Validez l’e-mail du registre', text: 'Le registre envoie un e-mail à l’adresse du titulaire. Il doit être validé sous 15 jours, sinon le domaine est suspendu.' },
      ]
    : [
        { title: '1. Search for your name', text: 'Type the name alone (for example “assavendo”). We ask the registry about every extension we sell, in one go.' },
        { title: '2. Pick an available extension', text: 'The price shown is the yearly price you pay. A name already taken, or sold as a premium, is not offered for purchase.' },
        { title: '3. Pay and name the holder', text: 'At checkout you give the owner’s full name, postal address, country and phone. Those details go to the registry: they must be accurate.' },
        { title: '4. We register within one business day', text: 'The domain is created in your name. You receive the order confirmation, then the management details once the registry has validated.' },
        { title: '5. Confirm the registry e-mail', text: 'The registry e-mails the holder. It must be confirmed within 15 days, otherwise the domain is suspended.' },
      ];

  return (
    <>
      <div className="container page-head">
        <p className="eyebrow">{fr ? 'Noms de domaine' : 'Domain names'}</p>
        <h1 className="display">{fr ? 'Réservez votre nom de domaine' : 'Reserve your domain name'}</h1>
        <p className="lede">
          {fr
            ? 'Disponibilité vérifiée en direct chez le registre. Vous cherchez, vous choisissez, vous payez : le domaine est enregistré à votre nom sous un jour ouvré.'
            : 'Availability checked live with the registry. You search, you choose, you pay: the domain is registered in your name within one business day.'}
        </p>
      </div>

      <div className="container" style={{ paddingBottom: 24 }}>
        {sellable ? (
          <DomainSearch locale={locale} productId={offer.productId as string} />
        ) : (
          <div className="alert alert-info">
            <Globe2 size={16} aria-hidden="true" />
            <div>
              {fr
                ? 'Les tarifs des extensions sont en cours de chargement depuis le registrar (ils ne sont saisis à la main nulle part). Réessayez dans un instant ou écrivez-nous.'
                : 'Extension prices are being loaded from the registrar (they are not entered by hand anywhere). Try again shortly or contact us.'}
            </div>
          </div>
        )}
      </div>

      {sellable && (
        <section className="section" style={{ paddingTop: 12 }}>
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">{fr ? 'Tarifs' : 'Pricing'}</p>
                <h2 className="display">{fr ? 'Les extensions vendues' : 'Extensions we sell'}</h2>
              </div>
              {offer.pricedAt && (
                <p className="summary-note" style={{ margin: 0 }}>
                  {fr ? 'Tarifs revendeur du ' : 'Reseller prices of '}
                  {new Date(`${offer.pricedAt}T00:00:00Z`).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}
                </p>
              )}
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
                  {tiers.map((tier) => (
                    <tr key={tier.variantId}>
                      <td><span className="cell-main">{tier.tld}</span></td>
                      <td className="cell-num">{tier.priceMinor === null ? '—' : formatMinor(tier.priceMinor, tier.currency || currency, locale)}</td>
                      <td className="cell-num">{tier.renewalMinor === null ? '—' : formatMinor(tier.renewalMinor, tier.currency || currency, locale)}</td>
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
              <p className="eyebrow">{fr ? 'Comment ça marche' : 'How it works'}</p>
              <h2 className="display">{fr ? 'De la recherche à la livraison' : 'From search to delivery'}</h2>
            </div>
          </div>
          <ol className="domain-steps">
            {steps.map((step) => (
              <li key={step.title}>
                <strong>{step.title}</strong>
                <span>{step.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">{fr ? 'Ce que vous recevez' : 'What you receive'}</p>
              <h2 className="display">{fr ? 'Votre domaine, à votre nom' : 'Your domain, in your name'}</h2>
            </div>
          </div>
          <ul className="domain-points">
            <li><BadgeCheck size={16} aria-hidden="true" /> {fr ? 'Vous êtes le titulaire officiel : le nom, l’adresse et l’e-mail saisis au paiement figurent dans le WHOIS.' : 'You are the official holder: the name, address and e-mail given at checkout appear in the WHOIS.'}</li>
            <li><MailCheck size={16} aria-hidden="true" /> {fr ? 'Un e-mail de validation vous est envoyé par le registre : validez-le sous 15 jours pour éviter la suspension.' : 'The registry e-mails you a validation link: confirm it within 15 days to avoid suspension.'}</li>
            <li><Globe2 size={16} aria-hidden="true" /> {fr ? 'Les serveurs de noms sont posés dès l’enregistrement. Dites-nous où votre site est hébergé : nous les ajustons, ou nous vous transmettons les identifiants à utiliser.' : 'Name servers are set at registration. Tell us where your site is hosted: we adjust them, or send you the records to use.'}</li>
            <li><ShieldCheck size={16} aria-hidden="true" /> {fr ? 'Vous restez libre : le code d’autorisation de transfert vous est remis sur demande, il prouve votre propriété pour partir ailleurs.' : 'You stay free: the transfer authorisation code is available on request; it proves ownership if you move elsewhere.'}</li>
            <li><Timer size={16} aria-hidden="true" /> {fr ? 'Renouvellement annuel : nous vous prévenons avant l’échéance, le domaine n’est jamais coupé sans avertissement.' : 'Annual renewal: we warn you before the expiry date; the domain is never cut off without notice.'}</li>
          </ul>
          <p style={{ marginTop: 18 }}>
            <a href={`/${locale}/aide/domaines`} className="btn btn-outline">
              {fr ? 'Guide complet du domaine' : 'Full domain guide'} <ArrowRight size={15} aria-hidden="true" />
            </a>
          </p>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="alert alert-info">
            <CheckCircle2 size={16} aria-hidden="true" />
            <div>
              {fr
                ? 'Un prix par an, sans frais cachés : le montant affiché est celui débité. Le renouvellement se fait à l’échéance, au tarif de l’extension indiqué ci-dessus.'
                : 'One yearly price, no hidden fees: the amount shown is what is charged. Renewal happens at expiry, at the extension price shown above.'}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
