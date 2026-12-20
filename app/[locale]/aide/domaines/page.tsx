import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, BadgeCheck, Globe2, MailCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { isLocale } from '../../../../lib/i18n';
import { pageMetadata } from '../../../../lib/seo';

/**
 * Guide client du nom de domaine.
 *
 * Ce que le client lit ici : comment commander, ce qu'il reçoit, ce qu'il doit faire (valider
 * l'e-mail du registre), et comment il garde la main sur son nom. Pas de détail d'encaissement :
 * ce n'est pas son problème, et l'exposer n'aide personne.
 */
export const revalidate = 3600;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  return pageMetadata({
    locale,
    path: `/${locale}/aide/domaines`,
    title: locale === 'fr' ? 'Guide du nom de domaine' : 'Domain name guide',
    description: locale === 'fr'
      ? 'Commander un nom de domaine : recherche, prix, enregistrement, validation du titulaire, renouvellement et transfert. Tout ce qui se passe après le paiement.'
      : 'Ordering a domain name: search, price, registration, holder validation, renewal and transfer. Everything that happens after payment.',
  });
}

export default async function DomainGuidePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'fr';
  const fr = locale === 'fr';

  const faq = fr
    ? [
        {
          q: 'Quand mon domaine est-il actif ?',
          a: 'Dès que le registre l’a créé. En pratique sous un jour ouvré après le paiement, souvent en quelques minutes. Le domaine apparaît alors dans le WHOIS à votre nom.',
        },
        {
          q: 'Que se passe-t-il si l’e-mail de validation n’est pas confirmé ?',
          a: 'Le registre suspend le domaine au bout de 15 jours. Il suffit de cliquer sur le lien du message qu’il vous envoie ; si vous ne le trouvez pas, écrivez-nous et nous le relançons.',
        },
        {
          q: 'Puis-je utiliser mon domaine pour un site ou des e-mails ?',
          a: 'Oui. Dites-nous où votre site est hébergé (ou quel service e-mail vous utilisez) : nous posons les serveurs de noms ou les enregistrements DNS correspondants. Vous pouvez aussi nous demander de changer les DNS à tout moment.',
        },
        {
          q: 'Le domaine est-il vraiment à moi ?',
          a: 'Oui : vous êtes le titulaire enregistré, avec votre nom, votre adresse et votre e-mail. Le code d’autorisation de transfert (authCode) vous est remis sur demande : il prouve votre propriété et permet de partir chez un autre prestataire.',
        },
        {
          q: 'Que se passe-t-il au bout d’un an ?',
          a: 'Le domaine se renouvelle à l’échéance, au tarif de l’extension affiché sur la page Domaines. Nous vous prévenons avant la date pour que vous puissiez décider de continuer ou non.',
        },
        {
          q: 'Puis-je acheter une extension qui n’est pas dans la liste ?',
          a: 'La liste est celle des extensions que nous savons enregistrer. Une extension absente n’est pas proposée à l’achat : écrivez-nous, nous regardons si elle peut être ouverte.',
        },
      ]
    : [
        {
          q: 'When is my domain live?',
          a: 'As soon as the registry creates it — in practice within one business day of payment, often in minutes. It then appears in the WHOIS under your name.',
        },
        {
          q: 'What if I do not confirm the validation e-mail?',
          a: 'The registry suspends the domain after 15 days. Clicking the link in its message is enough; if you cannot find it, contact us and we will resend it.',
        },
        {
          q: 'Can I use the domain for a website or e-mail?',
          a: 'Yes. Tell us where your site is hosted (or which e-mail service you use): we set the name servers or the matching DNS records. You can also ask us to change DNS at any time.',
        },
        {
          q: 'Do I really own the domain?',
          a: 'Yes: you are the registered holder, with your name, address and e-mail. The transfer authorisation code (authCode) is available on request — it proves ownership and lets you move to another provider.',
        },
        {
          q: 'What happens after a year?',
          a: 'The domain renews at expiry, at the extension price shown on the Domains page. We warn you before the date so you can decide whether to keep it.',
        },
        {
          q: 'Can I buy an extension that is not listed?',
          a: 'The list holds the extensions we can register. An extension that is missing is not offered for sale: contact us and we will check whether it can be opened.',
        },
      ];

  return (
    <>
      <div className="container page-head">
        <p className="eyebrow">{fr ? 'Aide' : 'Help'}</p>
        <h1 className="display">{fr ? 'Votre nom de domaine, de A à Z' : 'Your domain name, end to end'}</h1>
        <p className="lede">
          {fr
            ? 'Comment commander, ce que vous recevez, et ce que vous devez faire pour que le domaine reste actif. Rien d’autre : pas de jargon, pas de frais surprise.'
            : 'How to order, what you receive, and what you must do to keep the domain active. Nothing else: no jargon, no surprise fees.'}
        </p>
      </div>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">{fr ? 'Commander' : 'Ordering'}</p>
              <h2 className="display">{fr ? 'Trois étapes' : 'Three steps'}</h2>
            </div>
          </div>
          <ol className="domain-steps">
            <li>
              <strong>{fr ? '1. Cherchez et choisissez' : '1. Search and choose'}</strong>
              <span>
                {fr
                  ? 'Depuis la page Domaines, tapez le nom sans extension. Chaque ligne affiche l’extension, son prix annuel et sa disponibilité réelle. Seules les lignes disponibles s’achètent.'
                  : 'From the Domains page, type the name without its extension. Each row shows the extension, its yearly price and real availability. Only available rows can be bought.'}
              </span>
            </li>
            <li>
              <strong>{fr ? '2. Désignez le titulaire' : '2. Name the holder'}</strong>
              <span>
                {fr
                  ? 'Au paiement, vous renseignez le nom, l’adresse postale, le pays et le téléphone du propriétaire du domaine. Le registre refuse une inscription sans ces informations, et un WHOIS inexact peut faire suspendre le nom.'
                  : 'At checkout you enter the owner’s name, postal address, country and phone. The registry refuses a registration without them, and an inaccurate WHOIS can get a name suspended.'}
              </span>
            </li>
            <li>
              <strong>{fr ? '3. Validez l’e-mail du registre' : '3. Confirm the registry e-mail'}</strong>
              <span>
                {fr
                  ? 'Le registre écrit à l’adresse du titulaire : un clic sur le lien et le domaine est confirmé. Sans validation sous 15 jours, il est suspendu.'
                  : 'The registry writes to the holder’s address: one click on the link and the domain is confirmed. Without confirmation within 15 days, it is suspended.'}
              </span>
            </li>
          </ol>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">{fr ? 'Après le paiement' : 'After payment'}</p>
              <h2 className="display">{fr ? 'Ce que vous recevez, et quand' : 'What you receive, and when'}</h2>
            </div>
          </div>
          <ul className="domain-points">
            <li><BadgeCheck size={16} aria-hidden="true" /> {fr ? 'La confirmation de commande, immédiatement après le paiement.' : 'The order confirmation, right after payment.'}</li>
            <li><Globe2 size={16} aria-hidden="true" /> {fr ? 'L’enregistrement du nom à votre nom sous un jour ouvré, avec ses serveurs de noms.' : 'Registration of the name in your name within one business day, with its name servers.'}</li>
            <li><MailCheck size={16} aria-hidden="true" /> {fr ? 'L’e-mail de validation du registre, à confirmer sous 15 jours.' : 'The registry validation e-mail, to confirm within 15 days.'}</li>
            <li><ShieldCheck size={16} aria-hidden="true" /> {fr ? 'Le code d’autorisation de transfert, sur simple demande.' : 'The transfer authorisation code, on request.'}</li>
            <li><RefreshCw size={16} aria-hidden="true" /> {fr ? 'Un rappel avant chaque échéance annuelle.' : 'A reminder before each yearly expiry.'}</li>
          </ul>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">FAQ</p>
              <h2 className="display">{fr ? 'Les questions qui reviennent' : 'Frequently asked'}</h2>
            </div>
          </div>
          <div className="domain-faq">
            {faq.map((entry) => (
              <details key={entry.q}>
                <summary>{entry.q}</summary>
                <p>{entry.a}</p>
              </details>
            ))}
          </div>
          <p style={{ marginTop: 24 }}>
            <Link href={`/${locale}/domaines`} className="btn btn-primary">
              {fr ? 'Chercher un nom de domaine' : 'Search for a domain'} <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
