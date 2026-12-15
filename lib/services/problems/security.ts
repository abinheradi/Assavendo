import type { ProblemEntry } from '../types';

export const SECURITY_PROBLEMS: ProblemEntry[] = [
  {
    slug: 'site-pirate',
    domain: 'security',
    title: { fr: 'Mon site a été piraté ou modifié sans mon accord', en: 'My website was hacked or altered without my consent' },
    problem: {
      fr: 'Des pages inconnues apparaissent, le site redirige vers une autre adresse, ou Google affiche un avertissement « site dangereux ». Des liens cachés et des scripts malveillants servent souvent à du spam ou au phishing.',
      en: 'Unknown pages appear, the site redirects elsewhere, or Google shows a “dangerous site” warning. Hidden links and malicious scripts are often used for spam or phishing.',
    },
    solution: {
      fr: 'Nous coupons la propagation, identifions la faille d’entrée (extension vulnérable, mot de passe repris ailleurs, accès FTP oublié), nettoyons les fichiers et la base, puis verrouillons les accès : double authentification, sauvegardes saines, surveillance des modifications.',
      en: 'We stop propagation, identify the entry point (vulnerable extension, reused password, forgotten FTP account), clean files and database, then lock access down: two-factor authentication, healthy backups, change monitoring.',
    },
    proof: {
      fr: 'Rapport de nettoyage, site déclaré sain dans les outils de réputation et surveillance active pendant 30 jours après l’intervention.',
      en: 'Cleanup report, site cleared in reputation tools and active monitoring for 30 days after the work.',
    },
    lead: { fr: 'Urgence : mise en sécurité sous 24 à 48 h', en: 'Urgent: secured within 24 to 48 h' },
    tools: ['site-check', 'archive', 'hosting'],
    external: ['safebrowsing', 'virustotal', 'urlvoid', 'hibp'],
    serviceQuery: 'nettoyage site piraté',
    keywords: ['piraté', 'hacked', 'hack', 'malware', 'virus', 'redirection', 'phishing', 'sécurité', 'compromis'],
  },
  {
    slug: 'https-certificat',
    domain: 'security',
    title: { fr: 'Le site n’est pas en HTTPS ou le certificat expire', en: 'The site is not on HTTPS or the certificate is expiring' },
    problem: {
      fr: 'Le navigateur affiche « connexion non sécurisée » ou « votre connexion n’est pas privée ». Sans HTTPS valide, les données du formulaire circulent en clair et une grande partie des visiteurs abandonne immédiatement.',
      en: 'The browser shows “not secure” or “your connection is not private”. Without a valid HTTPS certificate, form data travels in clear text and many visitors leave at once.',
    },
    solution: {
      fr: 'Nous installons un certificat gratuit et automatique (Let’s Encrypt), forçons le passage de tout le site en HTTPS, corrigeons les ressources encore appelées en http et mettons en place le renouvellement automatique.',
      en: 'We install a free automatic certificate (Let’s Encrypt), force the whole site to HTTPS, fix resources still loaded over http and set up automatic renewal.',
    },
    proof: {
      fr: 'Contrôle du certificat (émetteur, date d’expiration, validité), redirection http vers https et absence de contenu mixte.',
      en: 'Certificate check (issuer, expiry date, validity), http to https redirect and no mixed content.',
    },
    lead: { fr: 'Même jour', en: 'Same day' },
    tools: ['site-check', 'hosting'],
    external: ['ssllabs', 'internetnl'],
    serviceQuery: 'certificat https ssl',
    keywords: ['https', 'ssl', 'certificat', 'certificate', 'sécurisé', 'secure', 'expire', 'let’s encrypt', 'mixed content'],
  },
  {
    slug: 'en-tetes-securite',
    domain: 'security',
    title: { fr: 'Le site n’a pas d’en-têtes de sécurité', en: 'The site lacks security headers' },
    problem: {
      fr: 'Sans en-têtes comme HSTS, Content-Security-Policy ou X-Frame-Options, le site reste exposé au détournement de clic, à l’injection de scripts et au downgrade de connexion. Les auditeurs de sécurité et certains acheteurs le sanctionnent.',
      en: 'Without headers such as HSTS, Content-Security-Policy or X-Frame-Options, the site stays exposed to clickjacking, script injection and connection downgrade. Security auditors and some buyers penalise it.',
    },
    solution: {
      fr: 'Nous analysons les en-têtes actuels, définissons une politique adaptée aux ressources réellement utilisées (polices, scripts, images) et l’activons avec HSTS, X-Frame-Options, Referrer-Policy et Permissions-Policy.',
      en: 'We analyse current headers, define a policy suited to the resources really used (fonts, scripts, images) and enable it with HSTS, X-Frame-Options, Referrer-Policy and Permissions-Policy.',
    },
    proof: {
      fr: 'Liste des en-têtes lus en direct sur la réponse du serveur, avant et après, avec la note de conformité.',
      en: 'Headers read live from the server response, before and after, with the compliance score.',
    },
    lead: { fr: '1 à 3 jours', en: '1 to 3 days' },
    tools: ['site-check'],
    external: ['securityheaders', 'ssllabs'],
    serviceQuery: 'sécurité en-têtes site web',
    keywords: ['en-têtes', 'headers', 'hsts', 'csp', 'content security policy', 'x-frame', 'sécurité', 'security'],
  },
  {
    slug: 'mot-de-passe-fuite',
    domain: 'security',
    title: { fr: 'Mon mot de passe a fuité ou est trop faible', en: 'My password leaked or is too weak' },
    problem: {
      fr: 'Un mot de passe court ou réutilisé sur plusieurs sites finit dans une fuite de données. Des attaquants l’essaient alors automatiquement sur votre messagerie, votre site ou vos réseaux sociaux.',
      en: 'A short or reused password eventually appears in a data breach. Attackers then try it automatically on your email, your site or your social accounts.',
    },
    solution: {
      fr: 'Nous vérifions si le mot de passe figure dans des fuites connues sans l’envoyer en clair, puis nous mettons en place un gestionnaire de mots de passe, des mots de passe longs et uniques, et la double authentification sur les comptes critiques.',
      en: 'We check whether the password appears in known breaches without sending it in clear text, then set up a password manager, long unique passwords and two-factor authentication on critical accounts.',
    },
    proof: {
      fr: 'Résultat du test de fuite (nombre d’apparitions), et capture de la double authentification activée sur le compte principal.',
      en: 'Breach test result (number of appearances), and screenshot of two-factor authentication enabled on the main account.',
    },
    lead: { fr: '1 à 2 jours', en: '1 to 2 days' },
    tools: ['password'],
    external: ['hibp'],
    serviceQuery: 'sécurité comptes mots de passe',
    keywords: ['mot de passe', 'password', 'fuite', 'leak', 'pwned', '2fa', 'double authentification', 'sécurité'],
  },
  {
    slug: 'spam-formulaire',
    domain: 'security',
    title: { fr: 'Je reçois des centaines de spams par mon formulaire', en: 'My form brings hundreds of spam messages' },
    problem: {
      fr: 'Des robots remplissent le formulaire de contact ou d’inscription : messages publicitaires, liens douteux, faux comptes. Les vraies demandes se noient et le temps est perdu à trier.',
      en: 'Bots fill in the contact or sign-up form: ads, dubious links, fake accounts. Real requests get buried and time is wasted sorting.',
    },
    solution: {
      fr: 'Nous ajoutons une protection invisible pour l’humain (champ piège, délai minimal, jeton signé) ou un captcha léger, limitons le nombre d’envois par adresse et filtrent les liens suspects avant envoi.',
      en: 'We add protection that is invisible to humans (honeypot field, minimum delay, signed token) or a light captcha, rate-limit submissions per address and filter suspicious links before delivery.',
    },
    proof: {
      fr: 'Avant / après : nombre de spams reçus sur une semaine et test d’envoi humain réussi.',
      en: 'Before / after: number of spam messages received over a week and a successful human submission test.',
    },
    lead: { fr: '1 à 2 jours', en: '1 to 2 days' },
    tools: ['site-check'],
    external: ['mailtester'],
    serviceQuery: 'anti-spam formulaire',
    keywords: ['spam', 'robot', 'bot', 'captcha', 'formulaire', 'form', 'pourriel', 'faux comptes'],
  },
  {
    slug: 'sauvegardes',
    domain: 'security',
    title: { fr: 'Je n’ai pas de sauvegarde fiable', en: 'I have no reliable backup' },
    problem: {
      fr: 'Un site supprimé par erreur, un hébergement résilié ou un piratage peut tout effacer. Sans copie récente stockée ailleurs, des années de contenu et de commandes disparaissent.',
      en: 'A site deleted by mistake, a cancelled host or a hack can wipe everything. Without a recent copy stored elsewhere, years of content and orders vanish.',
    },
    solution: {
      fr: 'Nous mettons en place des sauvegardes automatiques quotidiennes (fichiers, base de données, e-mails), chiffrées et conservées chez un prestataire différent de l’hébergeur, avec une restauration testée.',
      en: 'We set up automatic daily backups (files, database, email), encrypted and stored with a provider separate from the host, with a tested restore.',
    },
    proof: {
      fr: 'Preuve de restauration : copie de sécurité remise à zéro sur un environnement de test et site fonctionnel.',
      en: 'Restore proof: backup restored from scratch on a test environment with a working site.',
    },
    lead: { fr: '1 à 3 jours', en: '1 to 3 days' },
    tools: ['site-check', 'archive'],
    external: ['wayback'],
    serviceQuery: 'sauvegarde site web',
    keywords: ['sauvegarde', 'backup', 'restauration', 'restore', 'copie', 'perte de données', 'archive'],
  },
  {
    slug: 'site-signale-dangereux',
    domain: 'security',
    title: { fr: 'Google signale mon site comme dangereux', en: 'Google flags my site as dangerous' },
    problem: {
      fr: 'Un écran rouge « site trompeur devant vous » s’affiche avant d’atteindre la page. Le plus souvent, le site a été détourné pour héberger des contenus frauduleux ou distribuer des logiciels malveillants.',
      en: 'A red “deceptive site ahead” screen appears before reaching the page. Most often the site was hijacked to host fraudulent content or distribute malware.',
    },
    solution: {
      fr: 'Nous nettoyons le site et la base de données, corrigeons la cause de l’intrusion, puis demandons la levée du signalement auprès de Google après vérification dans la Search Console.',
      en: 'We clean the site and database, fix the cause of the intrusion, then request review of the flag with Google after verification in Search Console.',
    },
    proof: {
      fr: 'Site de nouveau sans avertissement, demande de réexamen envoyée et suivi de la levée du signalement.',
      en: 'Site without warning again, review request submitted and follow-up on the flag removal.',
    },
    lead: { fr: '2 à 7 jours selon la levée du signalement', en: '2 to 7 days depending on flag removal' },
    tools: ['site-check', 'blacklist', 'hosting'],
    external: ['safebrowsing', 'virustotal', 'gsc'],
    serviceQuery: 'levée signalement google site',
    keywords: ['signalé', 'flagged', 'dangereux', 'dangerous', 'google', 'défiguré', 'hack', 'avertissement'],
  },
  {
    slug: 'conformite-rgpd',
    domain: 'security',
    title: { fr: 'Mon site n’est pas conforme au RGPD (cookies, confidentialité)', en: 'My site is not GDPR compliant (cookies, privacy)' },
    problem: {
      fr: 'Des traceurs publicitaires se chargent avant tout consentement, la politique de confidentialité manque ou ne cite pas les bons prestataires. Un contrôle ou une plainte peut entraîner une mise en demeure.',
      en: 'Ad trackers load before any consent, the privacy policy is missing or does not name the right processors. An audit or complaint can lead to a formal notice.',
    },
    solution: {
      fr: 'Nous listons les cookies et traceurs réellement posés, ajoutons une bannière de consentement conforme (refus aussi simple que l’acceptation), rédigeons ou corrigeons la politique de confidentialité et les mentions légales, et bloquons les traceurs non essentiels avant accord.',
      en: 'We list the cookies and trackers actually set, add a compliant consent banner (refusal as easy as acceptance), write or fix the privacy policy and legal notice, and block non-essential trackers before consent.',
    },
    proof: {
      fr: 'Inventaire des traceurs avant / après, capture de la bannière avec le refus fonctionnel et pages légales publiées.',
      en: 'Tracker inventory before / after, screenshot of the banner with working refusal and published legal pages.',
    },
    lead: { fr: '3 à 10 jours', en: '3 to 10 days' },
    tools: ['site-check'],
    external: ['blacklight'],
    serviceQuery: 'conformité rgpd cookies',
    keywords: ['rgpd', 'gdpr', 'cookies', 'consentement', 'consent', 'confidentialité', 'privacy', 'conformité', 'traceurs'],
  },
  {
    slug: 'acces-non-autorise',
    domain: 'security',
    title: { fr: 'Trop de personnes ont accès à mon site ou mes comptes', en: 'Too many people have access to my site or accounts' },
    problem: {
      fr: 'Un ancien prestataire, un développeur ou un associé conserve ses identifiants. Les accès ne sont jamais retirés et personne ne sait qui peut modifier quoi.',
      en: 'A former contractor, developer or partner still has their credentials. Access is never revoked and nobody knows who can change what.',
    },
    solution: {
      fr: 'Nous reprenons la main sur les accès : propriétaire unique du domaine et de l’hébergement, comptes nominatifs avec les droits minimums, rotation des mots de passe, suppression des accès inutiles et double authentification.',
      en: 'We take back control of access: single owner of the domain and hosting, named accounts with minimum rights, password rotation, removal of unneeded access and two-factor authentication.',
    },
    proof: {
      fr: 'Liste des accès avant / après et capture des connexions avec double authentification activée.',
      en: 'Access list before / after and screenshot of logins with two-factor authentication enabled.',
    },
    lead: { fr: '1 à 3 jours', en: '1 to 3 days' },
    tools: ['password'],
    external: ['hibp'],
    serviceQuery: 'audit accès sécurité',
    keywords: ['accès', 'access', 'identifiants', 'credentials', 'prestataire', 'droits', 'permissions', 'sécurité'],
  },
  {
    slug: 'fraude-site-usurpation',
    domain: 'security',
    title: { fr: 'Quelqu’un copie mon site ou usurpe mon nom', en: 'Someone copies my site or impersonates my brand' },
    problem: {
      fr: 'Un concurrent recopie vos textes et images, ou un escroc utilise votre nom de domaine dans des messages frauduleux. Les clients se trompent et votre réputation est atteinte.',
      en: 'A competitor copies your texts and images, or a scammer uses your domain name in fraudulent messages. Customers get confused and your reputation suffers.',
    },
    solution: {
      fr: 'Nous rassemblons les preuves (captures horodatées, adresses), déposons une réclamation auprès de l’hébergeur ou du registraire concerné et demandons le retrait pour contrefaçon ou phishing. Nous renforçons ensuite votre identité en ligne.',
      en: 'We collect evidence (timestamped screenshots, addresses), file a complaint with the relevant host or registrar and request removal for copyright infringement or phishing. We then strengthen your online identity.',
    },
    proof: {
      fr: 'Dossier de preuves constitué, réclamations envoyées et suivi jusqu’au retrait ou à la réponse du registraire.',
      en: 'Evidence file assembled, complaints sent and follow-up until removal or the registrar’s response.',
    },
    lead: { fr: '3 à 15 jours selon les délais des plateformes', en: '3 to 15 days depending on platform timelines' },
    tools: ['domain', 'archive', 'hosting'],
    external: ['safebrowsing', 'wayback'],
    serviceQuery: 'usurpation identité en ligne',
    keywords: ['copie', 'copied', 'plagiat', 'usurpation', 'impersonation', 'phishing', 'escroquerie', 'marque'],
  },
];
