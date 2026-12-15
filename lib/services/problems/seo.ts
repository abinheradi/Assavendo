import type { ProblemEntry } from '../types';

export const SEO_PROBLEMS: ProblemEntry[] = [
  {
    slug: 'invisible-google',
    domain: 'seo',
    title: { fr: 'Mon site est invisible sur Google', en: 'My site is invisible on Google' },
    problem: {
      fr: 'En tapant le nom de l’activité, on ne trouve ni le site ni la fiche. Le site est peut-être bloqué à l’indexation par une balise, absent de la Search Console, sans sitemap ou tout simplement jamais soumis.',
      en: 'Searching the business name returns neither the site nor the listing. The site may be blocked from indexing by a tag, absent from Search Console, without a sitemap or simply never submitted.',
    },
    solution: {
      fr: 'Nous vérifions l’indexation réelle (balise robots, robots.txt, statut des pages), créons la Search Console et Bing, soumettons le sitemap, corrigeons les blocages et rédigeons les titres et descriptions des pages prioritaires.',
      en: 'We check real indexing (robots tag, robots.txt, page status), set up Search Console and Bing, submit the sitemap, fix blocks and write titles and descriptions for priority pages.',
    },
    proof: {
      fr: 'Contrôles robots, sitemap et balises sur les pages clés, puis suivi des pages indexées dans la Search Console.',
      en: 'Robots, sitemap and tag checks on key pages, then follow-up of indexed pages in Search Console.',
    },
    lead: { fr: '2 à 5 jours pour les corrections, 2 à 6 semaines pour l’indexation', en: '2 to 5 days for fixes, 2 to 6 weeks for indexing' },
    tools: ['site-check', 'schema', 'archive'],
    external: ['gsc', 'bing'],
    serviceQuery: 'référencement seo google',
    keywords: ['google', 'invisible', 'indexation', 'index', 'seo', 'référencement', 'introuvable', 'robots', 'sitemap'],
  },
  {
    slug: 'balises-seo-mal-ecrites',
    domain: 'seo',
    title: { fr: 'Mes titres et descriptions Google sont mauvais ou absents', en: 'My Google titles and descriptions are poor or missing' },
    problem: {
      fr: 'Google affiche le nom du site ou une phrase tronquée à la place d’un titre clair. Sans titre ni description travaillés, le visiteur ne comprend pas pourquoi il devrait cliquer.',
      en: 'Google shows the site name or a cut-off sentence instead of a clear title. Without a crafted title and description, visitors don’t see why they should click.',
    },
    solution: {
      fr: 'Nous lisons les balises réellement produites par chaque page, corrigeons les doublons et les absences, rédigeons des titres de 50 à 60 caractères et des descriptions de 140 à 160 caractères orientées sur l’intention de recherche.',
      en: 'We read the tags each page actually outputs, fix duplicates and missing ones, and write 50–60 character titles and 140–160 character descriptions focused on search intent.',
    },
    proof: {
      fr: 'Liste des balises avant / après page par page, avec longueur et unicité vérifiées.',
      en: 'Tag list before / after page by page, with length and uniqueness verified.',
    },
    lead: { fr: '1 à 3 jours', en: '1 to 3 days' },
    tools: ['site-check', 'schema'],
    external: ['gsc', 'richresults'],
    serviceQuery: 'optimisation balises seo',
    keywords: ['titre', 'title', 'description', 'meta', 'balise', 'tag', 'snippet', 'seo'],
  },
  {
    slug: 'contenu-duplique-canonical',
    domain: 'seo',
    title: { fr: 'Mon contenu est dupliqué (plusieurs adresses pour la même page)', en: 'My content is duplicated (several addresses for the same page)' },
    problem: {
      fr: 'La même page est accessible en http et https, avec et sans www, avec des paramètres de suivi. Google ne sait pas laquelle présenter et répartit la visibilité entre plusieurs copies.',
      en: 'The same page is reachable over http and https, with and without www, with tracking parameters. Google does not know which to show and splits visibility across copies.',
    },
    solution: {
      fr: 'Nous choisissons une adresse de référence, redirigeons les variantes en 301 et posons une balise canonical sur chaque page. Les paramètres inutiles sont neutralisés côté référencement.',
      en: 'We pick one reference address, redirect variants with 301 and place a canonical tag on each page. Useless parameters are neutralised on the SEO side.',
    },
    proof: {
      fr: 'Contrôle de l’adresse canonique et de la redirection des variantes (http, www) pour chacune des pages clés.',
      en: 'Check of the canonical address and variant redirects (http, www) for each key page.',
    },
    lead: { fr: '1 à 3 jours', en: '1 to 3 days' },
    tools: ['site-check', 'schema'],
    external: ['gsc'],
    serviceQuery: 'canonical contenu dupliqué seo',
    keywords: ['dupliqué', 'duplicate', 'canonical', 'www', 'http', 'variantes', 'seo', 'contenu'],
  },
  {
    slug: 'site-disparu-google',
    domain: 'seo',
    title: { fr: 'Mon site a disparu des résultats Google', en: 'My site has disappeared from Google results' },
    problem: {
      fr: 'Le trafic s’est effondré du jour au lendemain. Il peut s’agir d’une balise « noindex » posée par erreur, d’une mise à jour de l’algorithme, d’une pénalité pour contenu dupliqué ou d’un problème technique qui empêche Google de lire les pages.',
      en: 'Traffic collapsed overnight. It may be a “noindex” tag added by mistake, an algorithm update, a duplicate-content penalty or a technical problem preventing Google from reading the pages.',
    },
    solution: {
      fr: 'Nous comparons l’état actuel avec la Search Console, vérifions le noindex et le robots.txt, analysons les pages perdues et corrigeons la cause technique ou éditoriale avant de demander une nouvelle exploration.',
      en: 'We compare the current state with Search Console, check noindex and robots.txt, analyse lost pages and fix the technical or editorial cause before requesting a re-crawl.',
    },
    proof: {
      fr: 'Diagnostic écrit de la cause, corrections appliquées et suivi des impressions et clics sur les semaines suivantes.',
      en: 'Written diagnosis of the cause, fixes applied and follow-up of impressions and clicks over the following weeks.',
    },
    lead: { fr: '2 à 5 jours pour le diagnostic et les corrections', en: '2 to 5 days for diagnosis and fixes' },
    tools: ['site-check', 'archive'],
    external: ['gsc', 'bing'],
    serviceQuery: 'audit chute trafic google',
    keywords: ['disparu', 'chute', 'trafic', 'google', 'pénalité', 'penalty', 'noindex', 'déclassement', 'seo'],
  },
  {
    slug: 'fiche-google-business',
    domain: 'seo',
    title: { fr: 'Ma fiche Google est incomplète ou introuvable', en: 'My Google listing is incomplete or missing' },
    problem: {
      fr: 'Sur Google Maps et dans les résultats locaux, la fiche est absente, sans horaires, sans photos ou avec une ancienne adresse. Les clients qui cherchent « près de moi » ne vous trouvent pas.',
      en: 'On Google Maps and local results, the listing is missing, has no hours or photos, or shows an old address. Customers searching “near me” cannot find you.',
    },
    solution: {
      fr: 'Nous créons ou revendiquons la fiche, complétons catégories, horaires, zone desservie, photos et description, puis ajoutons un site lié et encourageons les avis clients.',
      en: 'We create or claim the listing, complete categories, hours, service area, photos and description, then add a linked website and encourage customer reviews.',
    },
    proof: {
      fr: 'Fiche vérifiée avec toutes les sections remplies, URL publiée et lien vers le site confirmé.',
      en: 'Verified listing with all sections filled, published URL and confirmed link to the site.',
    },
    lead: { fr: '2 à 5 jours (validation Google incluse)', en: '2 to 5 days (including Google verification)' },
    tools: ['site-check', 'schema'],
    external: ['gbp', 'gsc'],
    serviceQuery: 'fiche google business local seo',
    keywords: ['google business', 'fiche', 'maps', 'local', 'seo local', 'horaires', 'avis', 'établissement'],
  },
  {
    slug: 'choix-mots-cles',
    domain: 'seo',
    title: { fr: 'Je ne sais pas quels mots-clés viser', en: 'I don’t know which keywords to target' },
    problem: {
      fr: 'Les pages parlent de l’entreprise au lieu de répondre aux recherches réelles des clients. Résultat : beaucoup de texte, peu de visites et des visiteurs qui ne sont pas acheteurs.',
      en: 'Pages talk about the company instead of answering what customers actually search. Result: lots of text, few visits and visitors who don’t buy.',
    },
    solution: {
      fr: 'Nous identifions les recherches réalistes à votre niveau de concurrence (volume, intention, difficulté), associons chaque mot-clé principal à une page existante ou à créer et réécrivons les contenus prioritaires.',
      en: 'We identify realistic searches for your competition level (volume, intent, difficulty), map each main keyword to an existing or new page and rewrite priority content.',
    },
    proof: {
      fr: 'Liste de mots-clés avec intention et page cible, puis plan de contenus priorisé.',
      en: 'Keyword list with intent and target page, then a prioritised content plan.',
    },
    lead: { fr: '3 à 7 jours', en: '3 to 7 days' },
    tools: ['site-check'],
    external: ['gsc', 'bing'],
    serviceQuery: 'recherche mots-clés seo',
    keywords: ['mots-clés', 'keywords', 'recherche', 'volume', 'intention', 'contenu', 'seo', 'stratégie'],
  },
  {
    slug: 'images-non-optimisees-seo',
    domain: 'seo',
    title: { fr: 'Mes images ne sont pas trouvées par Google', en: 'My images are not found by Google' },
    problem: {
      fr: 'Les photos des produits ou des réalisations sont nommées « IMG_1234.jpg » et sans texte alternatif. Elles ne ressortent pas dans la recherche d’images et n’aident pas les lecteurs d’écran.',
      en: 'Photos of products or work are named “IMG_1234.jpg” with no alternative text. They don’t appear in image search and don’t help screen readers.',
    },
    solution: {
      fr: 'Nous renommons les images avec des mots descriptifs, ajoutons un texte alternatif utile, déclarons les dimensions pour éviter les décalages et les compressons en WebP sans perte visible.',
      en: 'We rename images with descriptive words, add useful alternative text, declare dimensions to avoid layout shifts and compress them to WebP with no visible loss.',
    },
    proof: {
      fr: 'Contrôle du nombre d’images sans texte alternatif ni dimensions avant / après, et gain de poids mesuré.',
      en: 'Count of images without alt text or dimensions before / after, and measured weight saving.',
    },
    lead: { fr: '1 à 3 jours', en: '1 to 3 days' },
    tools: ['site-check', 'images'],
    external: ['squoosh', 'wave'],
    serviceQuery: 'optimisation images seo',
    keywords: ['image', 'images', 'alt', 'texte alternatif', 'webp', 'compression', 'seo', 'photos'],
  },
  {
    slug: 'donnees-structurees',
    domain: 'seo',
    title: { fr: 'Mon site n’affiche pas d’étoiles, de prix ni de FAQ dans Google', en: 'My site shows no stars, prices or FAQ in Google' },
    problem: {
      fr: 'Sans données structurées (schema.org), Google ne peut pas afficher les résultats enrichis : note moyenne, prix, disponibilité, questions fréquentes. Le résultat est plus terne que celui des concurrents.',
      en: 'Without structured data (schema.org), Google cannot show rich results: rating, price, availability, frequently asked questions. The result looks duller than competitors’.',
    },
    solution: {
      fr: 'Nous ajoutons le balisage adapté à chaque page (Produit, Organisation, Article, FAQ, Fil d’Ariane) avec les informations réellement visibles, puis validons chaque type avant mise en ligne.',
      en: 'We add markup suited to each page (Product, Organization, Article, FAQ, Breadcrumb) using information actually visible, then validate each type before going live.',
    },
    proof: {
      fr: 'Validation du balisage sans erreur dans l’outil Google et types de résultats enrichis détectés.',
      en: 'Error-free markup validation in Google’s tool and detected rich result types.',
    },
    lead: { fr: '2 à 5 jours', en: '2 to 5 days' },
    tools: ['site-check', 'schema'],
    external: ['richresults', 'schemaorg'],
    serviceQuery: 'données structurées schema seo',
    keywords: ['données structurées', 'structured data', 'schema', 'étoiles', 'faq', 'rich results', 'seo', 'balisage'],
  },
  {
    slug: 'lenteur-indexation',
    domain: 'seo',
    title: { fr: 'Les nouvelles pages mettent des semaines à être indexées', en: 'New pages take weeks to get indexed' },
    problem: {
      fr: 'Les articles ou fiches produits publiés restent introuvables longtemps. Le site n’a pas de sitemap à jour, aucune Search Console ne signale les nouveautés ou la structure de liens internes est trop faible.',
      en: 'Published articles or product pages stay unfindable for a long time. The site has no up-to-date sitemap, no Search Console highlights new content or internal linking is too weak.',
    },
    solution: {
      fr: 'Nous générons un sitemap automatique, le déclarons dans la Search Console, ajoutons des liens internes vers les nouvelles pages et demandons l’indexation des pages prioritaires.',
      en: 'We generate an automatic sitemap, declare it in Search Console, add internal links to new pages and request indexing for priority pages.',
    },
    proof: {
      fr: 'Sitemap en ligne et déclaré, liens internes ajoutés, et suivi de la date d’indexation des nouvelles pages.',
      en: 'Sitemap live and declared, internal links added, and follow-up of new pages’ indexation dates.',
    },
    lead: { fr: '1 à 3 jours pour la mise en place', en: '1 to 3 days for setup' },
    tools: ['site-check'],
    external: ['gsc', 'bing'],
    serviceQuery: 'indexation sitemap seo',
    keywords: ['indexation', 'sitemap', 'nouvelle page', 'article', 'google', 'exploration', 'crawl', 'seo'],
  },
  {
    slug: 'traductions-hreflang',
    domain: 'seo',
    title: { fr: 'Mon site multilingue est mal indexé', en: 'My multilingual site is badly indexed' },
    problem: {
      fr: 'Version française et version anglaise se concurrencent dans Google, ou seule une langue est trouvée. Les balises de langue (hreflang) manquent ou se contredisent.',
      en: 'French and English versions compete in Google, or only one language is found. Language tags (hreflang) are missing or contradict each other.',
    },
    solution: {
      fr: 'Nous mettons en place des adresses distinctes par langue, des balises hreflang réciproques et cohérentes, et vérifions que chaque page pointe bien vers sa traduction.',
      en: 'We set up distinct addresses per language, reciprocal and consistent hreflang tags, and verify that each page correctly points to its translation.',
    },
    proof: {
      fr: 'Matrice hreflang des pages clés vérifiée (réciprocité et code langue) et indexation confirmée pour chaque langue.',
      en: 'hreflang matrix of key pages checked (reciprocity and language code) and indexing confirmed for each language.',
    },
    lead: { fr: '3 à 7 jours', en: '3 to 7 days' },
    tools: ['site-check', 'schema'],
    external: ['gsc'],
    serviceQuery: 'seo multilingue hreflang',
    keywords: ['hreflang', 'multilingue', 'langue', 'traduction', 'seo', 'google', 'index', 'international'],
  },
];
