import type { ExternalTool, InternalTool, InternalToolId } from './types';

/**
 * Registry of the free diagnostic tools installed in the storefront.
 * - Internal tools live in /app/api/tools/* and run on our own server, free of charge.
 * - External tools are free public services opened in a new tab (no account needed for the core check).
 *
 * To add a tool: see docs/OUTILS_DIAGNOSTIC.md.
 */
export const INTERNAL_TOOLS: InternalTool[] = [
  {
    id: 'site-check',
    name: { fr: 'Analyse complète du site', en: 'Full website check' },
    description: {
      fr: 'Disponibilité, HTTPS et certificat, vitesse, en-têtes de sécurité, balises SEO, accessibilité de base, mobile, robots.txt et sitemap.',
      en: 'Availability, HTTPS and certificate, speed, security headers, SEO tags, basic accessibility, mobile, robots.txt and sitemap.',
    },
    input: 'url',
    endpoint: '/api/tools/site-check',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'links',
    name: { fr: 'Liens morts', en: 'Broken links' },
    description: {
      fr: 'Parcourt la page et vérifie les liens et ressources qu’elle contient : pages en erreur 404, images ou scripts introuvables.',
      en: 'Scans the page and checks the links and resources it contains: 404 pages, missing images or scripts.',
    },
    input: 'url',
    endpoint: '/api/tools/links',
    placeholder: { fr: 'ex. monsite.com/contact', en: 'e.g. mysite.com/contact' },
  },
  {
    id: 'dns',
    name: { fr: 'DNS & e-mail', en: 'DNS & email' },
    description: {
      fr: 'Enregistrements A, MX, TXT, SPF, DKIM, DMARC, NS, CAA et DNSSEC : la base pour recevoir ses e-mails et ne pas finir en spam.',
      en: 'A, MX, TXT, SPF, DKIM, DMARC, NS, CAA and DNSSEC records: the basics to receive email and stay out of spam.',
    },
    input: 'domain',
    endpoint: '/api/tools/dns',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'domain',
    name: { fr: 'Fiche nom de domaine', en: 'Domain lookup' },
    description: {
      fr: 'Registraire, date de création, date d’expiration, statuts et serveurs de noms, lus depuis le registre public (RDAP).',
      en: 'Registrar, creation date, expiry date, statuses and name servers, read from the public registry (RDAP).',
    },
    input: 'domain',
    endpoint: '/api/tools/domain',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'pagespeed',
    name: { fr: 'Score Google PageSpeed', en: 'Google PageSpeed score' },
    description: {
      fr: 'Score Lighthouse mobile de Google (performance, accessibilité, bonnes pratiques, SEO) si la clé gratuite PageSpeed est configurée.',
      en: 'Google Lighthouse mobile score (performance, accessibility, best practices, SEO) when the free PageSpeed key is configured.',
    },
    input: 'url',
    endpoint: '/api/tools/pagespeed',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'blacklist',
    name: { fr: 'Listes noires e-mail', en: 'Email blocklists' },
    description: {
      fr: 'Interroge les listes noires publiques (Spamcop, UCEPROTECT, S5H, SURBL…) pour l’adresse IP du site et le domaine : savoir si vos e-mails risquent d’être rejetés.',
      en: 'Queries public blocklists (Spamcop, UCEPROTECT, S5H, SURBL…) for the site IP and the domain: find out whether your emails risk being rejected.',
    },
    input: 'domain',
    endpoint: '/api/tools/blacklist',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'archive',
    name: { fr: 'Archives Wayback', en: 'Wayback archive' },
    description: {
      fr: 'Cherche les captures publiques du site dans la Wayback Machine : première et dernière capture, utile pour retrouver un ancien contenu ou prouver une modification.',
      en: 'Looks up public captures of the site in the Wayback Machine: first and last capture, useful to recover old content or prove a change.',
    },
    input: 'url',
    endpoint: '/api/tools/archive',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'schema',
    name: { fr: 'Données structurées & partage', en: 'Structured data & sharing' },
    description: {
      fr: 'Lit les blocs JSON-LD (schema.org), Open Graph, hreflang et canonical réellement présents dans la page : la base des résultats enrichis Google.',
      en: 'Reads the JSON-LD (schema.org), Open Graph, hreflang and canonical actually present on the page: the basis of Google rich results.',
    },
    input: 'url',
    endpoint: '/api/tools/schema',
    placeholder: { fr: 'ex. monsite.com/produit', en: 'e.g. mysite.com/product' },
  },
  {
    id: 'images',
    name: { fr: 'Images & poids visuel', en: 'Images & visual weight' },
    description: {
      fr: 'Contrôle chaque image de la page : texte alternatif, dimensions, format moderne (WebP, AVIF), chargement différé et variantes srcset.',
      en: 'Checks every image on the page: alt text, dimensions, modern format (WebP, AVIF), lazy loading and srcset variants.',
    },
    input: 'url',
    endpoint: '/api/tools/images',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'assets',
    name: { fr: 'Poids réel de la page', en: 'Real page weight' },
    description: {
      fr: 'Télécharge la page et ses scripts, styles et images pour mesurer le poids réel en Ko et désigner les ressources les plus lourdes.',
      en: 'Downloads the page and its scripts, styles and images to measure the real weight in KB and point out the heaviest resources.',
    },
    input: 'url',
    endpoint: '/api/tools/assets',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'hosting',
    name: { fr: 'Hébergement & serveur', en: 'Hosting & server' },
    description: {
      fr: 'Serveur, CDN, adresse IP, pays et hébergeur, serveurs de noms, temps de réponse et certificat : comprendre où est hébergé le site.',
      en: 'Server, CDN, IP address, country and hosting provider, name servers, response time and certificate: understand where the site is hosted.',
    },
    input: 'url',
    endpoint: '/api/tools/hosting',
    placeholder: { fr: 'ex. monsite.com', en: 'e.g. mysite.com' },
  },
  {
    id: 'password',
    name: { fr: 'Fuite de mot de passe', en: 'Password breach check' },
    description: {
      fr: 'Vérifie si un mot de passe apparaît dans des fuites de données connues, sans jamais l’envoyer en clair (méthode k-anonymity).',
      en: 'Checks whether a password appears in known data breaches, without ever sending it in clear text (k-anonymity method).',
    },
    input: 'password',
    endpoint: '/api/tools/password',
    placeholder: { fr: 'Mot de passe à tester', en: 'Password to test' },
  },
];

export const EXTERNAL_TOOLS: ExternalTool[] = [
  { id: 'psi', name: 'Google PageSpeed Insights', url: 'https://pagespeed.web.dev/', description: { fr: 'Test de vitesse officiel de Google, mobile et ordinateur.', en: 'Google’s official speed test, mobile and desktop.' } },
  { id: 'richresults', name: 'Google Rich Results Test', url: 'https://search.google.com/test/rich-results', description: { fr: 'Vérifie les données structurées (avis, produits, FAQ) éligibles aux résultats enrichis.', en: 'Checks structured data (reviews, products, FAQ) eligible for rich results.' } },
  { id: 'schemaorg', name: 'Schema Markup Validator', url: 'https://validator.schema.org/', description: { fr: 'Valide le balisage schema.org présent sur une page.', en: 'Validates the schema.org markup found on a page.' } },
  { id: 'gsc', name: 'Google Search Console', url: 'https://search.google.com/search-console/about', description: { fr: 'Outil gratuit de Google pour suivre l’indexation, les requêtes et les erreurs du site.', en: 'Free Google tool to monitor indexing, queries and site errors.' } },
  { id: 'bing', name: 'Bing Webmaster Tools', url: 'https://www.bing.com/webmasters/about', description: { fr: 'Équivalent gratuit de Search Console pour Bing et Copilot.', en: 'Free Search Console equivalent for Bing and Copilot.' } },
  { id: 'ssllabs', name: 'SSL Labs', url: 'https://www.ssllabs.com/ssltest/', description: { fr: 'Note détaillée du certificat et du chiffrement HTTPS.', en: 'Detailed grade of the HTTPS certificate and encryption.' } },
  { id: 'securityheaders', name: 'Security Headers', url: 'https://securityheaders.com/', description: { fr: 'Note des en-têtes de sécurité du site (HSTS, CSP, etc.).', en: 'Grades the site security headers (HSTS, CSP, etc.).' } },
  { id: 'internetnl', name: 'Internet.nl', url: 'https://internet.nl/', description: { fr: 'Test des standards internet modernes : HTTPS, DNSSEC, SPF, DKIM, DMARC, IPv6.', en: 'Tests modern internet standards: HTTPS, DNSSEC, SPF, DKIM, DMARC, IPv6.' } },
  { id: 'w3c', name: 'W3C Markup Validator', url: 'https://validator.w3.org/', description: { fr: 'Détecte les erreurs de code HTML d’une page.', en: 'Finds HTML errors on a page.' } },
  { id: 'w3clink', name: 'W3C Link Checker', url: 'https://validator.w3.org/checklink', description: { fr: 'Vérifie tous les liens d’une page et signale les liens morts.', en: 'Checks every link on a page and reports dead links.' } },
  { id: 'wave', name: 'WAVE', url: 'https://wave.webaim.org/', description: { fr: 'Audit d’accessibilité visuel : contrastes, textes alternatifs, structure.', en: 'Visual accessibility audit: contrast, alt text, structure.' } },
  { id: 'contrast', name: 'WebAIM Contrast Checker', url: 'https://webaim.org/resources/contrastchecker/', description: { fr: 'Vérifie qu’un texte reste lisible sur son fond.', en: 'Checks that text stays readable on its background.' } },
  { id: 'safebrowsing', name: 'Google Safe Browsing', url: 'https://transparencyreport.google.com/safe-browsing/search', description: { fr: 'Indique si un site est signalé comme dangereux ou piraté.', en: 'Shows whether a site is flagged as dangerous or hacked.' } },
  { id: 'virustotal', name: 'VirusTotal', url: 'https://www.virustotal.com/gui/home/url', description: { fr: 'Analyse une adresse ou un fichier avec des dizaines d’antivirus.', en: 'Scans a URL or file with dozens of antivirus engines.' } },
  { id: 'urlvoid', name: 'URLVoid', url: 'https://www.urlvoid.com/', description: { fr: 'Réputation d’un site et présence sur des listes noires.', en: 'Website reputation and presence on blocklists.' } },
  { id: 'mailtester', name: 'Mail Tester', url: 'https://www.mail-tester.com/', description: { fr: 'Envoie un e-mail à une adresse de test et obtient une note anti-spam.', en: 'Sends an email to a test address and returns an anti-spam score.' } },
  { id: 'mxtoolbox', name: 'MXToolbox', url: 'https://mxtoolbox.com/', description: { fr: 'Diagnostics MX, DNS, listes noires et tests SMTP gratuits.', en: 'Free MX, DNS, blacklist and SMTP diagnostics.' } },
  { id: 'emailheaders', name: 'Google Admin Toolbox — Messageheader', url: 'https://toolbox.googleapps.com/apps/messageheader/', description: { fr: 'Lit les en-têtes d’un e-mail pour comprendre pourquoi il est arrivé en spam ou a été bloqué.', en: 'Reads email headers to understand why a message went to spam or was blocked.' } },
  { id: 'dnschecker', name: 'DNSChecker', url: 'https://dnschecker.org/', description: { fr: 'Propagation d’un enregistrement DNS dans le monde entier.', en: 'Worldwide DNS record propagation.' } },
  { id: 'dnsviz', name: 'DNSViz', url: 'https://dnsviz.net/', description: { fr: 'Visualisation et diagnostic de la chaîne DNSSEC.', en: 'Visualises and diagnoses the DNSSEC chain.' } },
  { id: 'hibp', name: 'Have I Been Pwned', url: 'https://haveibeenpwned.com/', description: { fr: 'Adresses e-mail et mots de passe présents dans des fuites connues.', en: 'Email addresses and passwords found in known breaches.' } },
  { id: 'blacklight', name: 'Blacklight', url: 'https://themarkup.org/blacklight', description: { fr: 'Montre quels traceurs et cookies publicitaires un site installe réellement.', en: 'Shows which trackers and ad cookies a site really installs.' } },
  { id: 'wayback', name: 'Wayback Machine', url: 'https://web.archive.org/', description: { fr: 'Archives des anciennes versions d’un site : contenu perdu ou avant/après.', en: 'Archives of a site’s past versions: lost content or before/after.' } },
  { id: 'squoosh', name: 'Squoosh', url: 'https://squoosh.app/', description: { fr: 'Compresse une image dans le navigateur et montre le gain de poids.', en: 'Compresses an image in the browser and shows the weight saved.' } },
  { id: 'tinypng', name: 'TinyPNG', url: 'https://tinypng.com/', description: { fr: 'Compression simple d’images PNG, JPG et WebP.', en: 'Simple compression for PNG, JPG and WebP images.' } },
  { id: 'hemingway', name: 'Hemingway Editor', url: 'https://hemingwayapp.com/', description: { fr: 'Repère les phrases trop longues et les tournures lourdes dans un texte.', en: 'Flags long sentences and heavy wording in a text.' } },
  { id: 'pdf24', name: 'PDF24 Tools', url: 'https://tools.pdf24.org/', description: { fr: 'Boîte à outils PDF gratuite : signer, fusionner, compresser, convertir.', en: 'Free PDF toolbox: sign, merge, compress, convert.' } },
  { id: 'googleforms', name: 'Google Forms', url: 'https://forms.google.com/', description: { fr: 'Formulaires en ligne gratuits avec réponses centralisées dans un tableur.', en: 'Free online forms with answers collected in a spreadsheet.' } },
  { id: 'gbp', name: 'Google Business Profile', url: 'https://business.google.com/', description: { fr: 'Créer et compléter gratuitement la fiche d’établissement sur Google.', en: 'Create and complete the free business listing on Google.' } },
];

export function internalTool(id: InternalToolId): InternalTool {
  return INTERNAL_TOOLS.find((t) => t.id === id) as InternalTool;
}

export function externalTool(id: string): ExternalTool | undefined {
  return EXTERNAL_TOOLS.find((t) => t.id === id);
}

export function resolveExternalTools(ids: string[]): ExternalTool[] {
  return ids.map((id) => externalTool(id)).filter((t): t is ExternalTool => Boolean(t));
}
