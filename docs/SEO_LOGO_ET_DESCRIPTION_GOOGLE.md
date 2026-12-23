# Logo et description dans Google : ce qui dépend du code, ce qui dépend de Google

État au 23/12/2026, hôte canonique `https://www.assavendo.store`.

## Ce que Google affiche aujourd'hui

| Élément | Ce que Google montre | Origine réelle |
| --- | --- | --- |
| Favicon (« logo » à gauche du résultat) | pastille sombre avec un « A » doré | capture du **build précédent**, conservée par Google |
| Titre du résultat `www` | « Assavendo — Digital products, web services and shipped … » | titre **anglais de l'ancien build** |
| Aperçu IA | « plateforme francophone … services web sur devis destinés aux entreprises », « 9 outils de diagnostic » | texte **d'une version antérieure du site**, plus présent nulle part dans le dépôt |
| Résultat `assavendo.shop` « Boutique Assavendo » | extrait ancien | page supprimée, redirigée en 301 vers `www` |

Ces trois éléments ne viennent pas de l'hébergeur. Vercel ne décide ni du favicon, ni du titre, ni du
texte affichés par Google : il sert des fichiers, Google en garde une copie et la montre jusqu'à son
prochain passage.

## Ce que le dépôt sert réellement (vérifié)

- `app/favicon.ico` — ICO multi-tailles 64/48/32/16 ; première image = **badge doré actuel**, pas le « A » sombre.
- `app/icon.png` — PNG 512×512, octet pour octet identique à `public/brand/logo.png`.
- `app/apple-icon.png` — 180×180, même badge.
- `app/manifest.ts` — icônes 192 et 512, `purpose: any` et `maskable`.
- Aucun `noindex`, aucune règle `X-Robots-Tag` sur la page d'accueil (les `noindex` ne visent que `/admin`,
  `/account`, panier, commande).

Autrement dit : **il n'y a plus d'ancien logo dans le projet**. Le seul endroit où il subsiste est la
copie que Google conserve.

## Ce que j'ai changé pour rendre le nouveau positionnement explicite

`lib/seo.ts`

- titre d'accueil FR : « Assavendo, trois catalogues et un seul panier » (EN : « three catalogues and one cart ») ;
- description FR : « Boutique bilingue FR/EN : noms de domaine, fichiers à télécharger, prestations web et
  articles expédiés. Prix en dollars US, livraison internationale. » — la description anglaise reprend les
  mêmes faits, puisqu'un tiers des visites arrive en anglais.

`app/layout.tsx` (JSON-LD)

- `Organization.areaServed` = « Worldwide », `slogan` aligné sur le titre, `WebSite.inLanguage` = `fr`, `en`
  (déjà présent).

`README.md`

- section « Ce que la boutique vend » : trois catalogues, FR/EN, prix en dollars US, livraison internationale,
  plus une phrase qui dit que toute description de « plateforme francophone de services web sur devis pour
  les entreprises » est périmée. Le README est public : il alimente les moteurs et les aperçus générés.

## Ce qu'il faut faire dans Search Console (compte `assavendo.store`)

La propriété existe déjà. L'écran « Vue d'ensemble » affiche « réessayez dans un jour environ » : c'est
normal, les données d'une propriété neuve mettent 24 à 48 h à apparaître. Les autres écrans fonctionnent
immédiatement.

1. **Indexation → Sitemaps** : ajouter `sitemap.xml` (propriété Domaine, donc pas de préfixe d'hôte).
   Vérifiez que le sitemap lu contient bien des URL en `https://www.assavendo.store/…`.
2. **Inspection de l'URL** : `https://www.assavendo.store/fr` → « Demander une indexation ». À refaire sur
   `/fr/shop`, `/fr/services`, `/fr/domaines`, `/en` (5 demandes par jour maximum, elles se remettent à zéro).
3. **Indexation → Suppressions → Nouvelle demande → Actualiser le résultat en cache** :
   `https://assavendo.shop/` et les URL `assavendo.shop` encore affichées. Cela ne supprime pas la page,
   cela force Google à rééditer l'extrait avec la version actuelle (la redirection 301 aidant).
4. **Paramètres → crawl** : rien à changer ; laisser le crawl automatique tranquille.

## Délais réalistes

| Élément | Délai après recrawl de l'accueil |
| --- | --- |
| Titre et description du résultat | 3 à 10 jours |
| Extrait de `assavendo.shop` requalifié en redirection | 1 à 3 semaines |
| Favicon (logo dans le résultat) | **3 à 6 semaines** — c'est de loin le plus lent, et purement côté Google |
| Aperçu IA réécrit | 2 à 6 semaines, dépend de l'ensemble des sources indexées |

Un favicon « vieux » après un mois n'est pas un bug du site : c'est la file de rafraîchissement de Google.
Le seul levier côté site est de ne plus jamais changer l'icône à la même URL pendant cette période
(ici les URL d'icônes sont versionnées par build, donc Google refetche une URL neuve à chaque déploiement).

## À ne pas faire

- Changer de domaine canonique encore une fois : chaque bascule remet les compteurs à zéro.
- Ajouter un favicon différent « pour voir » : deux icônes concurrentes ralentissent la bascule.
- Compter sur une demande de suppression d'URL pour effacer un extrait : la page est vivante et utile,
  seule la mise à jour du cache est appropriée.
- Google Ads sur ce compte (déjà refusé précédemment).
