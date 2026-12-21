import Link from 'next/link';
import type { Metadata } from 'next';
import { ArrowRight, BadgeCheck, Globe2, MailCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { isLocale } from '../../../../lib/i18n';
import { pageMetadata } from '../../../../lib/seo';

/**
 * Guide client du nom de domaine.
 *
 * Ton volontairement commercial : c'est la boutique qui vend et qui livre, pas un intermédiaire
 * qui renvoie le client ailleurs. On ne parle donc ni de registraire, ni de compte revendeur :
 * le client lit ce qu'il achète, ce qu'il reçoit et ce qu'il doit faire.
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
      ? 'Commander un nom de domaine : recherche, prix, enregistrement à votre nom, confirmation, mise en service et renouvellement.'
      : 'Ordering a domain name: search, price, registration in your name, confirmation, go-live and renewal.',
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
          a: 'Sous un jour ouvré après votre paiement, souvent en quelques minutes. Nous vous envoyons la confirmation dès qu’il est créé à votre nom.',
        },
        {
          q: 'Je n’ai pas reçu l’e-mail de confirmation, que faire ?',
          a: 'Vérifiez les indésirables de l’adresse indiquée au paiement. Sinon écrivez-nous : nous relançons la demande et le domaine reste actif pendant ce temps, tant que le délai de 15 jours n’est pas dépassé.',
        },
        {
          q: 'Puis-je utiliser mon domaine pour un site ou des e-mails ?',
          a: 'Oui. Dites-nous où votre site est hébergé et quel service e-mail vous utilisez : nous configurons le domaine en conséquence. Vous pouvez aussi nous demander un changement de DNS à tout moment.',
        },
        {
          q: 'Le domaine est-il vraiment à moi ?',
          a: 'Oui. Il est enregistré avec vos coordonnées : vous en êtes le propriétaire, pas un locataire. Si vous souhaitez le déplacer un jour, nous vous remettons le code nécessaire, sans condition.',
        },
        {
          q: 'Que se passe-t-il au bout d’un an ?',
          a: 'Nous vous prévenons avant l’échéance. Si vous renouvelez, le tarif est celui de l’extension affiché sur la page Domaines ; sinon le domaine s’arrête à la date prévue, jamais avant, et jamais sans avertissement.',
        },
        {
          q: 'Puis-je prendre une extension qui n’est pas dans la liste ?',
          a: 'La liste contient les extensions que nous enregistrons. Si la vôtre manque, écrivez-nous : nous regardons si nous pouvons l’ouvrir pour vous.',
        },
        {
          q: 'Puis-je acheter plusieurs années d’un coup ?',
          a: 'Oui sur la plupart des extensions. Indiquez-nous la durée souhaitée avant de payer et nous ajustons la commande au tarif annuel affiché.',
        },
      ]
    : [
        {
          q: 'When is my domain live?',
          a: 'Within one business day of your payment, often in minutes. We send the confirmation as soon as it is created in your name.',
        },
        {
          q: 'I did not get the confirmation e-mail, what now?',
          a: 'Check the spam folder of the address given at checkout. Otherwise contact us: we resend it, and the domain stays active as long as the 15-day window is not over.',
        },
        {
          q: 'Can I use the domain for a website or e-mail?',
          a: 'Yes. Tell us where your site is hosted and which e-mail service you use: we configure the domain accordingly. You can also ask for a DNS change at any time.',
        },
        {
          q: 'Do I really own the domain?',
          a: 'Yes. It is registered with your details: you own it, you do not rent it. If you ever want to move it, we hand over the required code, with no conditions.',
        },
        {
          q: 'What happens after a year?',
          a: 'We warn you before the expiry date. If you renew, the price is the extension price shown on the Domains page; otherwise the domain stops on the planned date, never before and never without notice.',
        },
        {
          q: 'Can I buy an extension that is not listed?',
          a: 'The list holds the extensions we register. If yours is missing, contact us and we will check whether we can open it for you.',
        },
        {
          q: 'Can I buy several years at once?',
          a: 'Yes, on most extensions. Tell us the term you want before paying and we adjust the order at the yearly price shown.',
        },
      ];

  return (
    <>
      <div className="container page-head">
        <p className="eyebrow">{fr ? 'Aide' : 'Help'}</p>
        <h1 className="display">{fr ? 'Votre nom de domaine, de A à Z' : 'Your domain name, end to end'}</h1>
        <p className="lede">
          {fr
            ? 'Commander, recevoir, mettre en service et garder votre domaine. Rien d’autre : pas de jargon, pas de frais surprise.'
            : 'Order, receive, go live and keep your domain. Nothing else: no jargon, no surprise fees.'}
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
                  ? 'Depuis la page Domaines, tapez le nom sans extension. Chaque ligne affiche l’extension, son prix annuel et sa disponibilité en direct. Seules les lignes disponibles s’achètent.'
                  : 'From the Domains page, type the name without its extension. Each row shows the extension, its yearly price and live availability. Only available rows can be bought.'}
              </span>
            </li>
            <li>
              <strong>{fr ? '2. Indiquez le propriétaire' : '2. Name the owner'}</strong>
              <span>
                {fr
                  ? 'Au paiement, vous renseignez le nom, l’adresse, le pays et le téléphone de la personne ou de l’entreprise qui possédera le domaine. Un dossier incomplet ne peut pas être créé.'
                  : 'At checkout, enter the name, address, country and phone of the person or company that will own the domain. An incomplete record cannot be created.'}
              </span>
            </li>
            <li>
              <strong>{fr ? '3. Confirmez votre e-mail' : '3. Confirm your e-mail'}</strong>
              <span>
                {fr
                  ? 'Un e-mail de confirmation vous est envoyé : un clic sur le lien et votre domaine est actif. Sans confirmation sous 15 jours, il est suspendu jusqu’à validation.'
                  : 'A confirmation e-mail is sent to you: one click and your domain is active. Without confirmation within 15 days, it is suspended until validated.'}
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
            <li><Globe2 size={16} aria-hidden="true" /> {fr ? 'Votre domaine enregistré à votre nom sous un jour ouvré, prêt à être relié à votre site.' : 'Your domain registered in your name within one business day, ready to be linked to your site.'}</li>
            <li><MailCheck size={16} aria-hidden="true" /> {fr ? 'L’e-mail de confirmation à valider sous 15 jours.' : 'The confirmation e-mail to validate within 15 days.'}</li>
            <li><ShieldCheck size={16} aria-hidden="true" /> {fr ? 'Le code de transfert, si un jour vous voulez déplacer votre domaine ailleurs.' : 'The transfer code, should you ever want to move your domain elsewhere.'}</li>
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
