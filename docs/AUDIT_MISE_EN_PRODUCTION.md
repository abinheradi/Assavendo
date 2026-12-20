# Audit complet — peux-tu passer en production ?

**Date** : 16 décembre 2026 · **Commit audité** : `3328e1d` (main) · **Prod** : `assavendo.store` (`dpl_CPa7csfj9uFXH7TyyYjDNf8UQcLC`, READY/PROMOTED)

---

## 1. Verdict en 30 secondes

> **La plateforme est prête. La boutique ne l'est pas encore.**

Le code, la sécurité, les paiements et les données sont d'un niveau production. Trois choses empêchent
d'encaisser de l'argent réel **aujourd'hui** :

| # | Bloquant | Preuve | Effort |
|---|---|---|---|
| **P0-1** | **Stripe est en mode TEST** — aucune carte réelle ne peut être débitée | les 6 commandes portent `cs_test_…` ; `STRIPE_SECRET_KEY` n'a pas été modifiée depuis le 17/12 | 20 min + 1 test live |
| **P0-2** | **Catalogue quasi vide** : 1 produit publié, 7 brouillons non publiables | `products` : 1 `published`, 7 `draft` (0 image, 0 poids, 1 à 0 $) | 1–2 jours |
| **P0-3** | **Aucune fiscalité** : 0 taxe collectée | `tax_minor = 0` sur toutes les commandes ; `STRIPE_TAX_ENABLED` absent de Vercel ; `tax_mode = manual_review_required` ; `store_vat_number` vide | décision comptable |

Tant que ces trois points ne sont pas clos, ouvrir la boutique au public revient à encaisser à perte
(P0-3), sur un catalogue d'un seul article (P0-2), avec un terminal de paiement de démonstration (P0-1).

---

## 2. Méthode

Audit mené sur quatre sources, pas sur des impressions :

- **Code** : 165 fichiers TypeScript, 51 routes API, 13 pages, `tsc --noEmit` propre, `npm run build` vert.
- **Base de production** (Supabase `tjmktwjvuwdqyttdzput`) : schéma, RLS, volumétrie, commandes, événements.
- **Configuration Vercel** : variables d'environnement, déploiements, alias.
- **Site en ligne** : accueil, boutique, fiche produit, panier, mentions légales, admin, API publiques.
- **Dépendances** : `npm audit`.

---

## 3. Tableau de bord de la production

| Domaine | État réel |
|---|---|
| Produits | **8** : 1 publié (BT-58L, 17,00 $) + 7 brouillons |
| Qualité des 7 brouillons | 7/7 sans galerie, 7/7 sans poids, 1/7 à 0 $, 2/7 à description courte |
| Produit publié | coût 11,90 $ → prix 17,00 $ (marge 30 %), poids 294 g, 1 seule image (hotlink), 1 palier de prix |
| Commandes | 6 (3 en mode test payées, 3 échouées/annulées), 0 commande réelle |
| Paiements | Stripe **test**, webhook vérifié (signature) et fonctionnel : 2 événements reçus |
| Notifications e-mail | Resend configuré ; 1 e-mail envoyé avec succès, 2 « skipped » avant configuration |
| Livraison | 5 zones actives : TZ 3 $, KE 8 $, RW 10 $, UG 9 $ + « Monde entier » 9 $ (repli, 249 pays) |
| Catégories | **164** (taxonomie complète) pour 1 produit → navigation très majoritairement vide |
| Coupons | 0 |
| Fournisseurs | 1 (`Assavendo`, manuel) — **pas de flux**, synchro automatique inopérante en l'état |
| IA | 12 fournisseurs configurés ; Cerebras (9 succès) et OpenRouter (13 succès) sains ; 11 clés Manus en échec |
| Fichiers numériques / licences | 0 / 0 |
| Conversations support | 1 demande de contact en attente |
| Sécurité RLS | **31/31 tables protégées**, 1 à 3 politiques chacune |
| Dépendances | 3 vulnérabilités modérées (`node-html-parser` → `css-what`) |
| Tests automatisés | **0** · Linter : **aucun** · Observabilité : aucune (ni Sentry, ni analytics) |

---

## 4. Ce qui est solide (à ne pas retoucher)

Ces points sont au-dessus de ce qu'on trouve dans la plupart des boutiques lancées :

1. **Paiement** — devis horodaté qui fige prix/devise/livraison avant Stripe, idempotence par clé,
   webhook à signature vérifiée, table `stripe_events` pour l'idempotence, `payment_status` distinct de
   `status` (un statut « processing » ne fait jamais foi comme preuve de paiement).
2. **Sécurité** — RLS partout, admin protégé par rôle **et** MFA `aal2`, en-têtes de sécurité
   (HSTS, `X-Frame-Options: DENY`, nosniff), `poweredByHeader: false`, secrets serveur uniquement.
3. **Anti-SSRF** — `lib/services/http.ts` : résolution DNS, rejet des IP privées/link-local,
   plafond d'octets et timeout. Le diagnostic de site ne peut pas être détourné vers ton réseau interne.
4. **Calculs monétaires** — entiers en centimes, devise de base + devise d'affichage avec taux FX figé,
   arrondi contrôlé, conversion serveur systématique.
5. **Livraison** — tarifs par zone, priorité « pays nommé > règle mondiale », 249 destinations,
   refus explicite quand aucune règle ne couvre la destination.
6. **Contenu produit** — descriptions FR **et** EN longues, paramètres fournisseur conservés,
   paliers et variantes, JSON-LD, mentions légales complètes (identité, Companies House, adresse).
7. **Exploitation** — crons protégés par `CRON_SECRET`, budget de temps, audit log des actions admin,
   `/api/shipping/countries` mis en cache 60 s, budgets de build propres.

---

## 5. Bloquants P0 — détail et correctifs

### P0-1 · Stripe en mode test

**Constat** : toutes les sessions de paiement sont des `cs_test_…` (dernière commande payée :
18/12 06:10). `STRIPE_SECRET_KEY` n'a pas été mise à jour depuis le 17/12. Le bouton « Payer »
fonctionne donc… avec les cartes de test de Stripe uniquement.

**Correctif** : dans Stripe → basculer en mode **Live**, récupérer la clé `sk_live_…`, recréer un
endpoint webhook de production (événements `checkout.session.completed`,
`checkout.session.async_payment_succeeded`, `payment_intent.payment_failed`, `charge.refunded`),
copier le nouveau `whsec_…` dans Vercel, redéployer, puis **faire une commande réelle à 1 $** et la
rembourser. Vérifier dans `payments` que la ligne est `succeeded` et que l'e-mail part.

### P0-2 · Catalogue

**Constat** : 1 produit publié. Les 7 brouillons n'ont ni galerie, ni poids — la porte de publication
les bloque, ce qui est le comportement voulu… mais la boutique ne peut pas vivre avec un article.

**Correctif** : reprendre les 7 brouillons un par un (onglet Logistique → paramètres fournisseur →
« Remplir les champs vides », galerie d'images, poids). Objectif réaliste : **20 à 30 produits
publiés** avant lancement public. Les 164 catégories doivent être ramenées aux branches réellement
utilisées (ou la navigation restera vide).

### P0-3 · Fiscalité

**Constat** : `tax_minor = 0` sur 100 % des commandes ; `STRIPE_TAX_ENABLED` n'existe pas dans Vercel ;
`tax_mode = manual_review_required` ; `store_vat_number` vide ; société UK (Companies House
17155782) vendant au Royaume-Uni, en Europe et en Afrique de l'Est.

**Correctif** : arbitrage comptable (TVA UK, seuil de franchise, IOSS pour l'UE, import VAT pour
TZ/KE/UG/RW), puis soit activer Stripe Tax (`STRIPE_TAX_ENABLED=true` + enregistrements fiscaux),
soit afficher clairement « prix HT, taxes à l'import à la charge du client » dans les CGV et sur la
fiche produit. **Ne pas lancer sans cette décision** : tu vendrais à perte sur chaque commande
européenne.

---

## 6. Points P1 — à corriger dans la semaine qui suit le lancement

| Sujet | Constat précis | Effort |
|---|---|---|
| **SEO** | aucun `robots.txt`, aucun `sitemap.xml` → Google indexe mal une boutique neuve | 1 h |
| **Pages d'erreur** | aucun `error.tsx` ni `not-found.tsx` : un crash affiche le message brut Next, une URL fausse aussi | 1 h |
| **Crash « reading 'some' »** | `pricing.shippingGroups.some(...)` sans garde (panier, 2 endroits) — c'est la signature exacte du crash observé ; un payload de panier sans ce champ casse la page | 30 min |
| **Images** | toutes les images produit sont des liens chauds `s.alicdn.com` (retirées par AliExpress = fiche cassée) ; `next/image` utilisé nulle part | 2 h |
| ~~Filtres boutique~~ | **Faux positif vérifié** : `shop-browser.tsx` lit bien `?family=`, `?q=` et `?category=` ; la recherche existe dans l'en-tête. Rien à corriger | — |
| **Débit** | aucune limitation de débit sur `/api/quote`, `/api/cart`, `/api/checkout`, `/api/contact`, `/api/tools/*` → création de sessions Stripe et scans de sites au frais de la boutique | 2 h |
| **E-mails** | 1 seul envoi réussi, 2 « skipped » historiques : refaire un test complet (confirmation, expédition, remboursement) après configuration Resend | 1 h |
| **Fuite de marge** | la description publiée cite le prix fournisseur (« 11,11 € l'unité à partir de 40 unités ») dans une boutique en USD : à retirer du prompt de génération | 1 h |
| **Session compte client** | le middleware ne rafraîchit la session que sur `/admin`, pas sur `/account` → déconnexions inattendues | 30 min |
| ~~Mentions légales~~ | **Corrigé** : site et e-mail de contact par défaut passés sur `assavendo.store` (le `.shop` n'existait pas) ; la TVA reste masquée tant qu'aucun numéro n'est saisi dans **Réglages → Boutique** | — |
| **Schéma SQL** | `supabase/schema.sql` ne reflète plus la prod (colonnes produit/fournisseur ajoutées depuis) → un nouvel environnement serait incomplet | 1 h |
| **Synchro fournisseur** | cron **quotidien** (limite Hobby) et fournisseur unique **sans flux** : l'automatisation est prête mais inutilisée | 30 min |
| **Contact en attente** | 1 demande client non traitée dans la console | 10 min |

---

## 7. Points P2 — qualité et croissance

- **Aucun test automatisé, aucun linter** : chaque évolution repose sur `tsc` + relecture. Un socle de
  tests sur le calcul des prix, la livraison et le panier éviterait les régressions silencieuses.
- **Aucune observabilité** : ni Sentry, ni Vercel Analytics, ni journal structuré. Une erreur en
  production n'est visible par personne.
- **Dépendances** : 3 vulnérabilités modérées liées au parseur HTML (DoS par sélecteurs profondément
  imbriqués). Risque réel limité par les plafonds d'octets de `safeFetch`, mais à traiter
  (`node-html-parser` 9.x) avant d'exposer davantage le diagnostic.
- **Performance** : images non optimisées, 164 catégories chargées sur la boutique, aucune mesure.
- **0 coupon** : les promotions existent en code, rien n'est configuré.
- **B2B** : les paliers de prix et le drapeau `b2b_only` existent, mais l'accès professionnel n'est pas
  encore contrôlé par une validation de compte.

---

## 8. Plan recommandé en 3 vagues

**Vague 1 — débloquer l'encaissement (½ journée)**
1. Stripe live + webhook production + commande test réelle remboursée.
2. Décision fiscalité + activation (ou mention légale explicite).
3. Correction du crash panier, `error.tsx`/`not-found.tsx`, `robots.txt`/`sitemap.xml`.

**Vague 2 — rendre la boutique crédible (1 à 2 jours)**
4. 20–30 produits publiés complets (images copiées dans Supabase Storage, poids, descriptions).
5. Filtres et recherche de la boutique + branches de catégories réellement utilisées.
6. Test bout en bout : commande physique, commande numérique, remboursement, e-mails.

**Vague 3 — durcissement (1 journée)**
7. Limitation de débit sur les routes publiques.
8. Resynchronisation de `schema.sql` + tests sur le calcul des prix.
9. Observabilité (Sentry + analytics) avant toute campagne d'acquisition.

---

## 9. Checklist go-live

- [ ] Clé Stripe **live** en place et commande réelle encaissée puis remboursée
- [ ] Webhook live vérifié (`stripe_events` reçoit les événements)
- [ ] Décision fiscale écrite (TVA/IOSS/import) et reflétée dans les prix ou les CGV
- [ ] ≥ 20 produits publiés, chacun avec galerie, poids, description FR/EN
- [ ] Catégories nettoyées (navigation sans branche vide)
- [ ] Panier/checkout testés sur mobile, en FR et EN, avec un produit physique et un numérique
- [ ] E-mails transactionnels vérifiés (confirmation, expédition, remboursement)
- [ ] `robots.txt` + `sitemap.xml` en ligne, fiche produit indexable (JSON-LD présent)
- [ ] Pages d'erreur et 404 de marque
- [x] Mentions légales corrigées (`assavendo.store`, e-mail de contact ; TVA à saisir quand elle sera attribuée)
- [ ] Surveillance active (Sentry) et alerte en cas d'échec de paiement
- [ ] Sauvegarde/restauration Supabase vérifiée

---

## 9 bis. Correctifs livrés après cet audit

- **Crash panier** : `pricing.shippingGroups` et `pricing.lines` lus défensivement (panier, paiement,
  fiche produit : variantes, paliers). Plus de page blanche sur un payload incomplet.
- **Pages d'erreur et 404** : `app/[locale]/error.tsx`, `app/[locale]/not-found.tsx`,
  `app/not-found.tsx`, composant `StatusScreen` (bilingue, avec référence d'incident).
- **SEO** : `app/robots.ts` (admin et API exclus) et `app/sitemap.ts` (pages statiques + produits,
  avec alternates FR/EN), JSON-LD produit complété (marque, URL).
- **Images** : `lib/media/ingest.ts` copie les photos fournisseur dans le bucket public
  `product-media` (garde-fous type/taille, timeout), appelé à chaque import IA, plus une route
  admin `POST /api/admin/products/ingest-images` et un bouton **Copier les images** dans l'onglet
  Produits. La fiche publiée ne dépend plus du CDN d'AliExpress.
- **Fuite de marge** : `stripSupplierPricing()` retire les phrases de prix fournisseur des
  descriptions générées, les prompts interdisent de citer le prix de gros, et la description
  publiée de la BT-58L a été nettoyée en base (plus de « 11,11 € l'unité »).
- **Textes client** : 90 chaînes FR/EN réécrites (accueil, boutique, panier, paiement, commande,
  suivi, compte, services, contact, pied de page), messages d'erreur du paiement, e-mail de
  confirmation réécrit (étapes suivantes, version texte, réponse au support).
- **Accords et titres** : les compteurs affichés (« 1 résultat » / « 3 résultats », panier,
  liens morts, images, blocs JSON-LD) passent par `countLabel()`, qui choisit la forme
  singulière ou plurielle au lieu d'afficher « (s) ». Les pages panier et paiement ont leur
  propre titre et sont marquées `noindex`.
- **Copie des images en tâche de fond** : le cron quotidien des fournisseurs termine par
  `ingestPendingProductImages()` — les fiches dont la photo pointe encore sur un CDN
  fournisseur sont rapatriées automatiquement, quelques-unes par jour, dans la limite du temps
  d'exécution. Le bouton admin reste là pour un rapatriement immédiat.

- **Identité visuelle** : le logo fourni (badge doré) remplace le wordmark texte dans l'en-tête,
  le tiroir mobile, le pied de page et la console admin ; il sert aussi de favicon (`app/icon.png`,
  `app/apple-icon.png`, `app/favicon.ico`), d'icône d'application (`app/manifest.ts`), de logo
  `Organization` dans le JSON-LD et de visuel de la carte Open Graph (`/og`).
- **Mentions légales** : le domaine affiché (`assavendo.shop`) et l'e-mail de contact par défaut
  (`contact@assavendo.shop`) ne correspondaient pas au site ; les deux pointent désormais sur
  `assavendo.store`. Les pages contact et services reprennent cette adresse quand le réglage est
  vide, au lieu de n'afficher aucun e-mail.
- **Indexation** : `X-Robots-Tag: noindex, nofollow` ajouté sur panier, paiement, compte et suivi
  de commande (`next.config.ts`) — `robots.txt` ne suffit pas quand un lien est partagé.
- **Hôte canonique** : Vercel redirige déjà `assavendo.store` → `www.assavendo.store` (308) au
  niveau du domaine. Une redirection inverse dans le middleware créait une boucle : elle a été
  retirée, et toutes les URLs canoniques (métadonnées, `sitemap.xml`, `robots.txt`, JSON-LD,
  mentions légales) pointent désormais sur `https://www.assavendo.store`, l'hôte réellement servi.
- **Titres manquants** : `/track` et `/account` héritaient du titre de l'accueil (et `/en/track`
  affichait le titre français). Chacune a son `layout.tsx` de métadonnées ; `/account` est
  explicitement `noindex`.
- **Langue par défaut** : une requête sans `Accept-Language` (robot, curl, premier lien partagé)
  partait sur `/en` ; elle part désormais sur `/fr`, la langue principale de la boutique.
- **Session client** : le middleware rafraîchit la session Supabase sur `/fr/account` et
  `/en/account`, plus seulement sur `/admin`.
- **Dépendances** : `node-html-parser` 7 → 9 (chaîne `css-select`/`css-what`) ; `npm audit` ne
  remonte plus aucune vulnérabilité, en production comme en développement.

### Vérifications faites sur le build de production

- **404 dans une locale** : `next build` puis `next start`, requêtes réelles.
  `/fr/xyz123` → **HTTP 404** avec la page de marque complète (12 116 octets, « Cette page n'existe
  plus à cette adresse », liens catalogue et accueil) ; `/en/xyz123` → 404 avec la version
  anglaise ; `/xyz123` → 307 vers `/fr/xyz123`. Le catch-all `app/[locale]/[...rest]` fonctionne :
  le « Failed to fetch page » observé sur `assavendo.store` était une limite de l'outil de
  lecture, pas un défaut du site.
- **Titres** : `/fr/cart` → « Panier · Assavendo », `/fr/checkout` → « Finaliser la commande ·
  Assavendo », versions anglaises correctes, `noindex` présent.
- **404 produit** : `/fr/product/produit-inexistant` répond **200** avec le contenu 404 (rendu en
  flux, l'en-tête part avant l'appel à `notFound()`). Le contenu est correct, le code HTTP l'est
  moins : à corriger sur la fiche produit lors du prochain passage.

## 10. Réponse directe

**Peux-tu aller en production maintenant ?** Techniquement, oui : le site est en ligne, stable, sécurisé,
et le tunnel de paiement fonctionne de bout en bout. **Commercialement, non** : sans clé Stripe live tu
n'encaisses rien, avec un seul produit tu n'as pas de boutique, et sans fiscalité tu perds de l'argent
sur chaque vente hors Royaume-Uni.

Les points P0-1 et P0-3 se règlent en une demi-journée (dont une partie dépend de Stripe et de ton
comptable, pas de moi). Le P0-2 est le vrai chantier : c'est du contenu, pas du code.
