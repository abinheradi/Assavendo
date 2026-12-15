# Bloc « Diagnostic & services » — guide d’ajout d’outils et de problèmes

Ce document accompagne le bloc public `/[locale]/services` (FR/EN) et explique comment
ajouter des outils de test **gratuits** et de nouveaux problèmes/prestations.

> Règle produit : le nombre de problèmes, de services ou d’outils n’est **jamais** affiché
> ni mentionné dans l’interface publique. Les entrées constituent un échantillon représentatif
> destiné à attirer et rassurer les visiteurs.

## 1. Architecture

```
lib/services/
  types.ts         types partagés (domaines, outils, problème, rapports d’outils)
  domains.ts       domaines de problèmes (web, sécurité, seo, email, contenu, boutique, outils, données)
  tools.ts         registre des outils internes (/api/tools/*) et externes (liens gratuits)
  problems/        catalogue des problèmes/prestations (un fichier par domaine)
    index.ts       agrégation + recherche par mots-clés
  http.ts          fetch sécurisé (anti-SSRF, redirections, plafond d’octets, délai)
  analyze.ts       analyse HTML (sécurité, vitesse, SEO, accessibilité, contenu)
  password.ts      force du mot de passe (partagé avec la route serveur)

app/api/tools/
  site-check/route.ts   analyse complète d’une URL (GET ?url=&locale=)
  links/route.ts        liens et ressources de la page (GET ?url=&locale=)
  dns/route.ts          DNS + e-mail SPF/DKIM/DMARC (GET ?domain=&locale=)
  domain/route.ts       fiche RDAP du domaine (GET ?domain=&locale=)
  password/route.ts     fuite de mot de passe, k-anonymity (POST {password, locale})
  pagespeed/route.ts    score Google PageSpeed (GET ?url=&locale=&strategy=)
app/api/services/[slug]/route.ts   détail d’un problème (GET ?locale=)

components/services/
  diagnostic-kit.tsx     carte problème, panneau de test, rendu des rapports, traduction
  services-explorer.tsx  explorateur (domaines, recherche, liste, fiche, test)
  featured-probe.tsx     test express affiché en haut de page
  services.css           styles (jetons de app/globals.css, clair/sombre)
app/[locale]/services/page.tsx     page publique
```

## 2. Outils installés (tous gratuits)

| Outil | Type | Coût | Remarque |
| --- | --- | --- | --- |
| Analyse complète du site | interne (`/api/tools/site-check`) | gratuit | aucune clé |
| Liens morts | interne (`/api/tools/links`) | gratuit | aucune clé |
| DNS & e-mail | interne (`/api/tools/dns`) | gratuit | DNS-over-HTTPS public Google (`/resolve`), aucune clé |
| Fiche nom de domaine | interne (`/api/tools/domain`) | gratuit | RDAP public (`rdap.org`), aucune clé |
| Fuite de mot de passe | interne (`/api/tools/password`) | gratuit | Have I Been Pwned range API, aucune clé |
| Score Google PageSpeed | interne (`/api/tools/pagespeed`) | gratuit | **clé gratuite requise** : `PAGESPEED_API_KEY` |
| Outils externes (PageSpeed Insights, SSL Labs, Internet.nl, WAVE, Mail Tester, HIBP, Blacklight, W3C…) | liens | gratuits | ouverts dans un nouvel onglet |

### Score Google PageSpeed — activer la clé gratuite
1. Créer une clé API sur https://console.cloud.google.com/apis/credentials (gratuit, sans facturation).
2. Activer « PageSpeed Insights API » : https://console.cloud.google.com/apis/library/pagespeedonline.googleapis.com
3. Ajouter la variable d’environnement `PAGESPEED_API_KEY` dans Vercel (Project → Settings → Environment Variables), puis redéployer.

Sans clé, le test de vitesse intégré reste disponible et le panneau PageSpeed affiche un message clair.
Quota gratuit : ~25 000 requêtes/jour.

## 3. Ajouter un outil externe gratuit
Dans `lib/services/tools.ts`, section `EXTERNAL_TOOLS` :
```ts
{ id: 'mon-outil', name: 'Nom affiché', url: 'https://exemple.org/', description: { fr: '…', en: '…' } },
```
Puis ajouter `'mon-outil'` au champ `external` des problèmes concernés (fichiers `lib/services/problems/*.ts`).

Critères : gratuit sans compte pour l’essai de base, page en HTTPS, service reconnu et stable.

## 4. Ajouter un outil interne (appel serveur)
1. Créer `app/api/tools/mon-outil/route.ts` avec `export const dynamic = 'force-dynamic'` et `maxDuration` adapté.
   Utiliser `normalizeUrl` / `normalizeDomain` / `safeFetch` de `lib/services/http.ts` (blocage des réseaux privés, redirections, plafond d’octets).
2. Ajouter le type de rapport dans `lib/services/types.ts`, l’entrée dans `INTERNAL_TOOLS` (`lib/services/tools.ts`)
   et le rendu dans `components/services/diagnostic-kit.tsx` (`ReportView`).
3. Référencer l’identifiant dans le champ `tools` des problèmes concernés.

## 5. Ajouter un problème / une prestation
Dans le fichier du domaine (`lib/services/problems/web.ts`, etc.), ajouter un objet `ProblemEntry` :
```ts
{
  slug: 'mon-probleme',            // unique, kebab-case
  domain: 'web',
  title: { fr: '…', en: '…' },
  problem: { fr: '…', en: '…' },   // texte réel, explicatif
  solution: { fr: '…', en: '…' },  // méthode concrète
  proof: { fr: '…', en: '…' },     // preuve vérifiable
  lead: { fr: '…', en: '…' },      // délai indicatif
  tools: ['site-check'],           // outils internes applicables
  external: ['psi', 'wave'],       // outils externes gratuits
  serviceQuery: 'vitesse site web',// recherche passée à la boutique
  keywords: ['lent', 'speed', '…'],// recherche de l’explorateur
}
```
Le libellé `serviceQuery` est utilisé pour proposer la prestation correspondante dans la boutique
(`/[locale]/shop?family=services&q=…`). Créer/associer le produit `web_service` correspondant côté administration.

## 6. Vérifications avant mise en ligne
```bash
npx tsc --noEmit
npm run build
```
Contrôles : `/fr/services`, `/en/services`, `/api/services/<slug>`, `/api/tools/*`,
absence de tout nombre de problèmes/services/outils dans l’interface, textes FR et EN complets.
