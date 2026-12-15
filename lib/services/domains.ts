import type { DiagnosticDomain } from './types';

export const DOMAINS: DiagnosticDomain[] = [
  {
    id: 'web',
    name: { fr: 'Site web & bugs', en: 'Website & bugs' },
    blurb: {
      fr: 'Site lent, en panne, mal affiché sur mobile, formulaire muet, liens morts, hébergement instable.',
      en: 'Slow site, outage, broken on mobile, silent contact form, dead links, unstable hosting.',
    },
  },
  {
    id: 'security',
    name: { fr: 'Sécurité & données', en: 'Security & data' },
    blurb: {
      fr: 'HTTPS, en-têtes de sécurité, piratage, mots de passe fuités, spams, sauvegardes, RGPD.',
      en: 'HTTPS, security headers, hacking, leaked passwords, spam, backups, GDPR.',
    },
  },
  {
    id: 'seo',
    name: { fr: 'Référencement & visibilité', en: 'SEO & visibility' },
    blurb: {
      fr: 'Invisible sur Google, balises mal rédigées, indexation lente, fiche locale, mots-clés.',
      en: 'Invisible on Google, poor tags, slow indexing, local listing, keywords.',
    },
  },
  {
    id: 'email',
    name: { fr: 'E-mail & nom de domaine', en: 'Email & domain' },
    blurb: {
      fr: 'E-mails en spam, SPF/DKIM/DMARC, adresse professionnelle, DNS qui ne se propage pas, domaine expiré.',
      en: 'Emails in spam, SPF/DKIM/DMARC, professional address, DNS not propagating, expiring domain.',
    },
  },
  {
    id: 'content',
    name: { fr: 'Contenu, design & conversion', en: 'Content, design & conversion' },
    blurb: {
      fr: 'Textes qui vendent, logo et identité visuelle, photos produits, accessibilité, traductions, pages légales.',
      en: 'Copy that sells, logo and brand identity, product photos, accessibility, translations, legal pages.',
    },
  },
  {
    id: 'shop',
    name: { fr: 'Vente en ligne & paiement', en: 'Online sales & payments' },
    blurb: {
      fr: 'Paiement refusé, paniers abandonnés, fiches produits, livraison, TVA et factures, avis clients.',
      en: 'Declined payments, abandoned carts, product pages, shipping, VAT and invoices, customer reviews.',
    },
  },
  {
    id: 'tools',
    name: { fr: 'Outils, fichiers & démarches', en: 'Tools, files & admin tasks' },
    blurb: {
      fr: 'Signer un PDF, créer un formulaire, gérer ses mots de passe, sauvegarder ses fichiers, changer de messagerie.',
      en: 'Sign a PDF, build a form, manage passwords, back up files, switch email provider.',
    },
  },
  {
    id: 'data',
    name: { fr: 'Données, automatisation & IA', en: 'Data, automation & AI' },
    blurb: {
      fr: 'Tableaux de bord, rapports automatisés, migration de données, IA sans fuite, conformité RGPD.',
      en: 'Dashboards, automated reports, data migration, safe AI use, GDPR compliance.',
    },
  },
];

export function domainById(id: string): DiagnosticDomain | undefined {
  return DOMAINS.find((d) => d.id === id);
}
