# Vercel — état et corrections du 23 décembre 2026

Compte : équipe **Assavendo** (`team_LlJq18dPiYJ8pAVbj0HbKrRl`, plan Hobby).
Projet unique survivant : **`assavendo`** — `prj_rnLyR8a31D0pmWTlWFi4IM2iNdmg`, framework Next.js, lié au dépôt
GitHub **`assavendo/assavendo`** (id `1497557013`), branche de production `main`.

---

## 1. Ce qui était cassé

| # | Défaut | Effet réel |
| --- | --- | --- |
| 1 | **Domaine `assavendo.store` détaché de Vercel** : le projet qui le portait (`prj_ixzE43…`) a été supprimé, ce qui a retiré le domaine du compte | La boutique n'était plus joignable sur son domaine principal ; `www.assavendo.store` ne résolvait plus |
| 2 | **Variables Supabase pointant vers la mauvaise base** (`guedhfqivccvoveeqtch`) au lieu de la base du projet (`tjmktwjvuwdqyttdzput`) | Catalogue vide (« le catalogue ouvre bientôt »), commandes, comptes et administration sur une base étrangère |
| 3 | `NEXT_PUBLIC_SITE_URL` = `https://assavendo.shop` | URLs absolues, metadata et Open Graph pointant vers le domaine de transition |
| 4 | `APP_URL` **absente** | Le code retombait sur son défaut interne (`www.assavendo.store`, qui ne résolvait pas) |
| 5 | `assavendo.vercel.app` redirigeait vers `assavendo.shop` | Ancien alias public envoyé vers le mauvais domaine |
| 6 | `www.assavendo.store` rattaché mais **sans enregistrement DNS** côté Cloudflare | Hôte canonique injoignable |

Le reste de la configuration Vercel était sain : 5 crons (`/api/cron/{ai,suppliers,domains,renewals,maintenance}`)
bien enregistrés depuis `vercel.json`, protection des déploiements de préversion (SSO sauf domaines personnalisés),
build Next.js par défaut, unmetered `main` branch tracking.

## 2. Ce qui a été corrigé (fait, vérifié)

- **Domaines rétablis sur le projet `assavendo`** :
  - `assavendo.store` → **hôte canonique**, sans redirection ;
  - `www.assavendo.store` → 308 vers `assavendo.store` ;
  - `assavendo.vercel.app` → 301 vers `assavendo.store` ;
  - `assavendo.shop` / `www.assavendo.shop` : **301 vers `assavendo.store`** (appliqué le 23/12 après constat qu'ils servaient
    déjà la même boutique — réversible en un appel si l'adresse doit redevenir autonome).
- **Variables corrigées** (production et préversion quand pertinent) :
  - `NEXT_PUBLIC_SUPABASE_URL` → `https://tjmktwjvuwdqyttdzput.supabase.co` ;
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` → clé anon de la base du projet ;
  - `SUPABASE_SERVICE_ROLE_KEY` → clé `service_role` de la base du projet (sensible, production) ;
  - `NEXT_PUBLIC_SITE_URL` → `https://assavendo.store` ;
  - `APP_URL` → `https://assavendo.store` (créée).
- **Deux redéploiements de production** pour appliquer les variables :
  `dpl_4A2TvxENMBuQZrLGJPvJKQwiduAj` puis `dpl_AdfWaMfBD73hUxPxBfKZMFPR4Afz` (READY, PROMOTED).

### Vérifications en production

- `https://assavendo.store/fr` → boutique complète, **13 produits de la bonne base** (drone XT606, kit UI, imprimante BT-58L…).
- `https://assavendo.store/robots.txt` → `Host: https://assavendo.store`, `Sitemap: https://assavendo.store/sitemap.xml`.
- `https://assavendo.store/sitemap.xml` → 40 URL (20 FR + 20 EN), produits inclus.
- `https://assavendo.vercel.app` → 301 vers `https://assavendo.store/en` ; `og:image` = `https://assavendo.store/og`.
- `https://assavendo.shop/fr` → même boutique, mêmes 13 produits.

## 3. Actions à faire hors de cette session (dans l'ordre)

1. **Cloudflare (bloquant)** — zone `assavendo.store`, ajouter :
   - `CNAME www → b8ce58cb52440fd5.vercel-dns-017.com` (`cname.vercel-dns.com` fonctionne aussi) ;
   - **proxy désactivé** (nuage gris) pour `www` ; si le proxy est conservé, SSL/TLS doit être en *Full (strict)*.
   Tant que cet enregistrement manque, `www.assavendo.store` renvoie une erreur DNS (la redirection 308 est déjà en place côté Vercel).
2. **Stripe → Webhooks** — l'ancien endpoint (`assavendo.vercel.app/api/stripe/webhook`) reçoit désormais un **301**, et Stripe ne suit pas les redirections : les paiements ne seraient pas confirmés. Créer ou modifier l'endpoint vers `https://assavendo.store/api/stripe/webhook`, puis reporter le secret de signature dans `STRIPE_WEBHOOK_SECRET`.
3. **`NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`** — absente (la valeur fournie par l'intégration Stripe est `ASSAVENDO_STRIPE_PUBLISHABLE_KEY`, que le code ne lit pas). Sans elle, seule la page d'état Stripe de l'admin est incomplète ; le paiement hébergé fonctionne. À renseigner avec la clé `pk_live_…`.
4. **E-mail transactionnel** — `EMAIL_FROM`, `EMAIL_REPLY_TO` et `ADMIN_ALERT_EMAIL` sont absentes : aucune confirmation de commande, aucune facture, aucune alerte technique. (`RESEND_API_KEY` est présente.)
5. **Registraire** — `DNA_RESELLER_ID`, `DNA_API_KEY`, `DNA_GATEWAY_URL`, `DNA_GATEWAY_TOKEN`, `DNA_NAMESERVERS` absentes : la recherche et l'enregistrement de domaines restent masqués. Facultatif tant que la vente de domaines est fermée : `RENEWALS_AUTOPILOT` non défini = aucun débit automatique.
6. **Secrets absents en préversion** — la plupart des secrets ne ciblent que `production` : les déploiements de préversion ne peuvent ni lire la base, ni encaisser. À répliquer si les préversions doivent être testables de bout en bout.
7. **`LEGAL_*`** — les variables existent mais semblent vides : vérifier que les mentions légales publient bien raison sociale, adresse et e-mail.
8. ~~**`assavendo.shop`**~~ — **fait** : 301 vers `assavendo.store`. Google doit recrawler ; l'ancien résultat « Boutique Assavendo » disparaîtra au bout de quelques jours.
9. **GitHub** — `homepage` est déjà `https://assavendo.store` ✔. Restent la description, les topics et l'introduction du README (qui affiche encore « ne considérez pas le projet prêt à accepter des commandes »).

## 4. Réserves

- Le plan Hobby plafonne les crons et les déploiements simultanés ; les cinq tâches planifiées passent, mais un usage commercial réel demandera un plan payant.
- Les changements de variables ne s'appliquent qu'à un **nouveau** déploiement : toute modification future d'environnement exige un redéploiement.
- Le domaine de production est proxifié par Cloudflare : le certificat et les en-têtes servis peuvent différer de ceux de Vercel. À contrôler après l'ajout de `www`.

---

## 5. Incident du 23/12 (après-midi) — projet supprimé puis reconstruit

Le projet Vercel `assavendo` a été **supprimé** depuis le tableau de bord. Conséquences réelles :

- la boutique est devenue injoignable dès l'expiration du cache Cloudflare (l'alias `*.vercel.app` répondait déjà plus) ;
- **toutes les variables d'environnement du projet ont disparu avec lui** (Stripe, Resend, CRON_SECRET, Turnstile, LEGAL_*, DNA_*, etc.) ;
- **rien n'a changé dans Google** : l'index et les extraits ne dépendent pas de l'hébergeur et ne se mettent pas à jour parce qu'un projet est supprimé. Supprimer un site ne fait qu'ajouter des liens morts, ce qui retarde la correction.

### Reconstruction effectuée

- Nouveau projet `assavendo` : `prj_EaXuw1pLwJNfiA0Tt8EURyST3PFk`, Next.js, lié à `assavendo/assavendo` (branche `main`).
- Variables rétablies : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_URL`, `NEXT_PUBLIC_SITE_URL`.
- Déploiement de production `dpl_FAzaaRmVrTEvL2XNY4mjZ5c9s7XR` (commit `8010c55`) : READY, PROMOTED ; les 5 crons de `vercel.json` sont de nouveau enregistrés.
- Domaines rattachés : `assavendo.store` (canonique), `www.assavendo.store` (308 → apex), `assavendo.shop` (sert directement, faute de DNS sur `.store`), `assavendo.vercel.app`.

### État au moment d'écrire

| Hôte | État |
| --- | --- |
| `https://assavendo.shop` | **fonctionne** — boutique complète, 13 produits de la bonne base |
| `https://assavendo.store` | **ne résout pas** : aucune réponse DNS côté Cloudflare (`aValues` vide) |
| `https://www.assavendo.store` | même cause (CNAME absent) |

### Enregistrements Cloudflare à créer

- `A` — nom `@` — `216.198.79.1` (ajouter `64.29.17.1`, ou `76.76.21.21` en secours) — proxy **désactivé**
- `CNAME` — nom `www` — `67e96892a4050c99.vercel-dns-017.com` (ou `cname.vercel-dns.com`) — proxy **désactivé**

Dès que ces deux enregistrements existent, `assavendo.store` sert la boutique et `www` redirige vers l'apex.

### Variables à ressaisir (perdues avec l'ancien projet)

`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `ADMIN_ALERT_EMAIL`, `CRON_SECRET`, `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `AI_MASTER_KEY`, `SUPPLIER_CREDENTIAL_KEY`, `IP_HASH_SALT`, `LEGAL_*`, `DNA_*`, `DNS_PROVIDER_TOKEN`, `DNS_ACCOUNT_ID`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `QUOTE_SIGNING_SECRET`, `PAGESPEED_API_KEY`, `UNSPLASH_ACCESS_KEY`, `RENEWALS_AUTOPILOT`, `STRIPE_TAX_ENABLED`.

Sans elles : navigation et catalogue fonctionnent, mais **aucun paiement, aucun e-mail de commande, aucune vente de domaine, aucune tâche planifiée**.

### 6. État final (23/12, après-midi) — hôte canonique = `www`

L'apex `assavendo.store` est désormais correctement configuré côté DNS (A `216.198.79.65` / `64.29.17.65`,
`misconfigured: false`) et redirige vers `www`. Le canonique applicatif a donc été replacé sur `www`, qui est
l'hôte qui répond réellement.

| Hôte | Comportement | Vérifié |
| --- | --- | --- |
| `https://www.assavendo.store` | **canonique**, sert la boutique | oui — 13 produits |
| `https://assavendo.store` | 301 → `https://www.assavendo.store` | oui |
| `https://assavendo.shop` | 301 → `https://www.assavendo.store` | oui |
| `https://assavendo.vercel.app` | 301 → `https://www.assavendo.store` | oui |

Variables : `APP_URL` et `NEXT_PUBLIC_SITE_URL` = `https://www.assavendo.store` (redéploiement
`dpl_AEzkbWUSoM1EGW5YEKFCFag3EZkY`). Vérifié en production :

- `https://www.assavendo.store/sitemap.xml` → 40 URL, **toutes en `www`** ;
- `https://www.assavendo.store/robots.txt` → `Host: https://www.assavendo.store`, sitemap sur `www` ;
- `og:image` et canoniques → `https://www.assavendo.store`.

Adresse à soumettre en Search Console : `https://www.assavendo.store/sitemap.xml` (propriété « Domaine »
`assavendo.store`, qui couvre l'apex et `www`).
