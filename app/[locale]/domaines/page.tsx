import type { Metadata } from 'next';
import { ArrowRight, BadgeCheck, CheckCircle2, Globe2, MailCheck, ShieldCheck, Timer } from 'lucide-react';
import { formatMinor } from '../../../lib/format';
import { isLocale } from '../../../lib/i18n';
import { pageMetadata } from '../../../lib/seo';
import { DomainSearch } from '../../../components/shop/domain-search';
import { loadDomainOffer, syncDomainPrices } from '../../../lib/domains/catalog';

/* La grille est rafraîchie depuis le registrar à chaque rendu : la page ne doit jamais figer
   un prix au moment du build. */
export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  return pageMetadata({
    locale,
    path: `/${locale}/domaines`,
    title: locale === 'fr' ? 'Rechercher un nom de domaine' : 'Search for a domain name',
    description: locale === 'fr'
      ? 'Cherchez votre nom de domaine, comparez les extensions disponibles et commandez en ligne. Votre domaine est enregistré à votre nom sous un jour ouvré.'
      : 'Search your domain name, compare available extensions and order online. Your domain is registered in your name within one business day.',
  });
}

export default async function DomainsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  /* `?name=` vient de la barre de recherche de l'en-tête : le client tape son domaine
     n'importe où dans la boutique et arrive ici avec la recherche déjà lancée. */
  searchParams: Promise<{ name?: string }>;
}) {
  const { locale: raw } = await params;
  const { name: rawName } = await searchParams;
  const initialTerm = typeof rawName === 'string' ? rawName.slice(0, 80) : '';
  const locale = isLocale(raw) ? raw : 'fr';
  const fr = locale === 'fr';

  /* Rafraîchissement en tâche de fond : la page ne doit pas attendre le réveil de la passerelle.
     La recherche, elle, attend la grille — c'est là que le prix doit être juste. */
  void syncDomainPrices().catch(() => null);
  const offer = await loadDomainOffer();
  const currency = offer.currency;
  const tiers = offer.tiers;
  const priced = tiers.length > 0;

  const steps = fr
    ? [
        { title: '1. Cherchez votre nom', text: 'Tapez le nom seul, par exemple « assavendo ». Nous vérifions en une seule fois toutes les extensions que nous proposons.' },
        { title: '2. Choisissez votre extension', text: 'Le prix affiché est le prix annuel que vous payez, sans frais d’activation. Un nom déjà pris ou vendu en premium n’est pas proposé à l’achat.' },
        { title: '3. Passez commande', text: 'Au paiement, vous indiquez qui sera propriétaire du domaine : nom complet, adresse, pays et téléphone. C’est ce dossier qui crée votre domaine.' },
        { title: '4. Nous enregistrons sous un jour ouvré', text: 'Votre domaine est créé à votre nom, avec les serveurs adaptés à votre projet. Vous recevez la confirmation, puis vos informations de gestion.' },
        { title: '5. Confirmez votre adresse e-mail', text: 'Un e-mail de confirmation vous est envoyé : cliquez sur le lien sous 15 jours. Passé ce délai, le domaine est suspendu — un clic suffit à le réactiver.' },
      ]
    : [
        { title: '1. Search for your name', text: 'Type the name alone, for example “assavendo”. We check every extension we offer in one go.' },
        { title: '2. Pick your extension', text: 'The price shown is the yearly price you pay, with no setup fee. A name already taken, or sold as premium, is not offered for purchase.' },
        { title: '3. Place your order', text: 'At checkout you say who will own the domain: full name, address, country and phone. That record is what creates your domain.' },
        { title: '4. We register within one business day', text: 'Your domain is created in your name, with the name servers your project needs. You receive the confirmation, then your management details.' },
        { title: '5. Confirm your e-mail address', text: 'We e-mail you a confirmation link: click it within 15 days. After that the domain is suspended — one click is enough to restore it.' },
      ];

  return (
    <>
      <div className="container page-head">
        <p className="eyebrow">{fr ? 'Noms de domaine' : 'Domain names'}</p>
        <h1 className="display">{fr ? 'Réservez votre nom de domaine' : 'Reserve your domain name'}</h1>
        <p className="lede">
          {fr
            ? 'Disponibilité vérifiée en direct. Vous cherchez, vous choisissez, vous payez : votre domaine est enregistré à votre nom sous un jour ouvré.'
            : 'Availability checked live. You search, you choose, you pay: your domain is registered in your name within one business day.'}
        </p>
      </div>

      <div className="container" style={{ paddingBottom: 24 }}>
        {!priced && (
          <div className="alert alert-info" style={{ marginBottom: 16 }}>
            <Globe2 size={16} aria-hidden="true" />
            <div>
              {fr
                ? 'Les tarifs d’une partie des extensions sont en cours de mise à jour. Vous pouvez déjà vérifier vos noms : les extensions prêtes s’affichent avec leur prix.'
                : 'Prices for some extensions are being updated. You can already check your names: ready extensions appear with their price.'}
            </div>
          </div>
        )}
        <DomainSearch locale={locale} productId={offer.productId} initialTerm={initialTerm} />
      </div>

      {priced && (
        <section className="section" style={{ paddingTop: 12 }}>
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">{fr ? 'Tarifs' : 'Pricing'}</p>
                <h2 className="display">
                  {fr ? `Nos extensions (${tiers.length})` : `Our extensions (${tiers.length})`}
                </h2>
              </div>
              {offer.pricedAt && (
                <p className="summary-note" style={{ margin: 0 }}>
                  {fr ? 'Tarifs en vigueur au ' : 'Prices effective '}
                  {new Date(`${offer.pricedAt}T00:00:00Z`).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}
                </p>
              )}
            </div>
            <p className="summary-note" style={{ margin: '0 0 10px' }}>
              {fr
                ? `Les ${tiers.length} extensions que nous pouvons enregistrer pour vous, à leur prix réel. La recherche vérifie une sélection ; tapez un nom avec son extension pour vérifier celle que vous voulez.`
                : `The ${tiers.length} extensions we can register for you, at their real price. The search checks a selection; type a name with its extension to check the one you want.`}
            </p>
            <div className="adm-table-wrap" style={{ boxShadow: 'none', maxHeight: 460, overflowY: 'auto' }}>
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
              <h2 className="display">{fr ? 'De la recherche à la mise en service' : 'From search to go-live'}</h2>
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
              <h2 className="display">{fr ? 'Votre domaine vous appartient' : 'The domain is yours'}</h2>
            </div>
          </div>
          <ul className="domain-points">
            <li><BadgeCheck size={16} aria-hidden="true" /> {fr ? 'Le domaine est enregistré à votre nom, avec vos coordonnées : vous en êtes propriétaire, pas locataire.' : 'The domain is registered in your name, with your details: you own it, you are not renting it.'}</li>
            <li><MailCheck size={16} aria-hidden="true" /> {fr ? 'Une confirmation vous est demandée sous 15 jours, sur l’adresse e-mail indiquée au paiement. C’est la seule démarche obligatoire.' : 'A confirmation is required within 15 days, at the e-mail address given at checkout. It is the only mandatory step.'}</li>
            <li><Globe2 size={16} aria-hidden="true" /> {fr ? 'Nous mettons le domaine en service avec les serveurs de noms adaptés à votre projet : dites-nous où votre site est hébergé, nous configurons.' : 'We set the domain live with the name servers your project needs: tell us where your site is hosted and we configure it.'}</li>
            <li><ShieldCheck size={16} aria-hidden="true" /> {fr ? 'Vous gardez la main : changement de serveurs ou de DNS à tout moment, sur simple demande.' : 'You stay in control: name servers and DNS changes at any time, on request.'}</li>
            <li><Timer size={16} aria-hidden="true" /> {fr ? 'Renouvellement annuel : nous vous prévenons avant l’échéance, votre domaine n’est jamais coupé sans avertissement.' : 'Yearly renewal: we warn you before the expiry date; your domain is never cut off without notice.'}</li>
          </ul>
          <p style={{ marginTop: 18 }}>
            <a href={`/${locale}/aide/domaines`} className="btn btn-outline">
              {fr ? 'Tout savoir sur votre domaine' : 'Everything about your domain'} <ArrowRight size={15} aria-hidden="true" />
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
