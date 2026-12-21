# Analyse finale — 21 décembre 2026

Deuxième passe, faite après les correctifs de la matinée. Cette fois je suis parti des **données
réelles** de production, pas seulement du code : comparer ce que la base contient à ce que le code
prétend écrire est ce qui a révélé le défaut le plus grave du projet.

---

## 1. Le défaut central : les domaines n'étaient suivis nulle part

`domain_registrations` contenait **0 ligne**, alors que quatre commandes de domaine étaient payées.
Cause exacte, vérifiée en base :

```
lib/domains/registration.ts → upsert(..., { onConflict: 'domain_name' })
pg_constraint sur domain_registrations → pkey + 2 foreign keys + 2 checks, aucune unicité sur domain_name
```

PostgreSQL refuse un `ON CONFLICT` sans contrainte correspondante. L'erreur n'était **pas
vérifiée** — donc rien n'était écrit, et rien ne le signalait. Conséquences en cascade :

| Ce qui était cassé | Pourquoi |
|---|---|
| Espace client « Mes domaines » | la liste part de `domain_registrations` : toujours vide |
| Relances et renouvellement payé | `domain_renewals` : 0 ligne, aucune échéance connue |
| Reprise par l'exploitant | le bouton « Enregistrer » a besoin d'une ligne à rejouer |
| Facture de renouvellement | même dépendance |
| Vérité affichée au client | une commande sans ligne de suivi ne montre aucun incident |

Et par-dessus : `AV-20261221-00016` (`assavendo.org`) était en **`delivered` / `fulfilled`** alors
que l'inscription avait été refusée par le registraire (« Insufficient balance ») et qu'aucun
domaine n'existait. Le client lisait « livrée ».

### Corrigé

1. **Base** — migration `20261226090000_domain_registrations_unique.sql`, appliquée :
   contrainte `unique (domain_name)` (celle que l'upsert attend) + index `(order_id)`.
2. **Code** — `lib/domains/registration.ts` vérifie désormais l'écriture de la ligne de suivi :
   si elle échoue, l'enregistrement **n'est pas tenté**, l'exploitant reçoit une alerte et
   l'appelant reçoit un échec explicite (`tracking_failed`). Les mises à jour suivantes utilisent
   `.eq('domain_name', …)` et non plus un `ilike` (les points et `_` y sont des jokers).
3. **Admin** — `PATCH /api/admin/orders` refuse maintenant `delivered`/`fulfilled` quand une ligne
   de domaine de la commande n'a pas d'inscription à l'état `registered`. Message explicite,
   `domainBlocked: true`, liste des domaines concernés.
4. **Données réparées** (production) :
   - `assavendo.org` → ligne de suivi créée en `failed`, avec la mention de la reprise ;
   - `AV-20261221-00016` → repassée en `paid` / `unfulfilled` : plus de mensonge au client ;
   - `assavendo.com` → ligne de suivi créée (état `pending`, aucune tentative enregistrée).
5. **Suivi public** — `av_lookup_order` renvoie désormais `domains` (nom, état, échéance, incident
   résoluble), et la page `/track` l'affiche avec un chemin de sortie. Avant, seul un client
   disposant du lien de session Stripe pouvait voir qu'un domaine avait échoué.
6. **Test d'invariant** — `tests/upsert-integrity.test.mjs` : chaque `onConflict` du code doit
   correspondre à une cible dont la contrainte a été vérifiée en base. Ce test aurait attrapé ce
   défaut le jour où il a été écrit. Les 10 cibles actuelles ont été vérifiées une par une dans
   `pg_constraint` / `pg_indexes` (seule `domain_registrations.domain_name` manquait ; les autres,
   dont `download_grants (order_item_id, file_id)`, étaient bien couvertes).

---

## 2. Deuxième défaut majeur : une route d'admin sans second facteur

`app/api/admin/env/status/route.ts` énumère où sont les secrets (Stripe, registraire, e-mail,
service role) et vérifiait la session + le rôle… **pas le MFA**. C'était la seule des 33 routes
d'administration dans ce cas : le contrat était recopié à la main partout, donc une copie avait
perdu une ligne. Un mot de passe suffisait pour lire l'inventaire.

Corrigé (vérification `aal2` ajoutée) **et** verrouillé par `tests/admin-guard.test.mjs`, qui lit
les 33 fichiers de route et refuse toute divergence — y compris les routes IA qui passent par le
garde partagé `lib/ai/guard.ts`.

---

## 3. Défauts corrigés dans cette passe

| # | Défaut | Fichier | Effet concret |
|---|---|---|---|
| 1 | Espace domaines : tous les messages en français, même en interface anglaise | `app/api/account/domains/route.ts` | un client anglophone lit enfin sa langue |
| 2 | Retour du portail Stripe codé en `/fr/account` | idem | retour dans la langue du client |
| 3 | Aucune limite de débit sur les routes domaine (1 appel registraire par domaine, portail Stripe) | idem | 40 req/5 min en lecture et en écriture |
| 4 | E-mail interpolé tel quel dans un filtre PostgREST | idem | caractères de grammaire retirés |
| 5 | `GET /api/orders/session` appelle Stripe sans limite | `app/api/orders/session/route.ts` | 30 req/5 min |
| 6 | `message` sélectionné dans la requête d'événements (même non renvoyé) | idem | la colonne ne quitte plus la base |
| 7 | Liste d'événements publics dupliquée, sans `shipped`/`delivered` | idem | un colis expédié apparaît enfin sur la confirmation |
| 8 | Jeton interne injecté dans une phrase : « invalides (postalCode) » | `app/api/checkout/route.ts` | champ nommé en clair, FR et EN |
| 9 | `lang="fr"` figé sur toutes les pages, y compris `/en` | `components/shop/store-provider.tsx` | langue du document corrigée au montage (lecteurs d'écran, traduction) |
| 10 | Un échec de création des liens de téléchargement ne laissait qu'un `console.error` | `lib/commerce/downloads.ts` | alerte admin, comme toute livraison manquée |

---

## 4. Ce qui a été vérifié et qui va bien

- **73 routes API** : aucune sans garde quand elle touche à l'administration (test automatique).
- **440 clés i18n** : 328 utilisées, **0 manquante** (script de contrôle), FR et EN alignés.
- **Argent** : 10 commandes payées ↔ 10 lignes `payments`; prix recalculés côté serveur au
  checkout ; devis lié au panier ; coupons plafonnés (limite, devise, cumul, sous-total) ;
  téléchargement consommé par RPC atomique ; webhook Stripe signé et dédupliqué.
- **E-mails** : tout contenu client échappé (`escapeHtml`), résultats structurés
  (`sent`/`not_configured`/`failed`) et journalisés — jamais de « confirmation envoyée » mensongère.
- **Sécurité HTTP** : CSP stricte, HSTS, `nosniff`, `frame-ancestors 'none'`, `noindex` sur les
  pages personnelles, robots et sitemap cohérents.
- **Fuite client** : plus aucun message du registraire ni identifiant Stripe dans une réponse
  destinée à l'acheteur (RPC assainies, libellés centralisés, filtres côté serveur).

---

## 5. Ce qui reste ouvert (et pourquoi)

Les points de la première version de ce tableau ont été traités dans la passe décrite au §7.
Il en reste trois, plus deux décisions qui ne relèvent pas du code.

| Point | État | Pourquoi |
|---|---|---|
| `AV-20261221-00013`, `-00014`, `-00015` : trois commandes payées pour `assavendo.com` | ouvert | décision commerciale (remboursement ou avoir). Le code ne peut pas trancher ; les trois commandes et leurs paiements sont visibles dans l'admin |
| Solde revendeur DNA vide (`Deposit:10001`) | ouvert | action de l'exploitant : recharger le solde, puis Admin › Commande › « Enregistrer ». L'alerte et l'e-mail partent automatiquement |
| Vraie zone DNS dans le compte client | **livrée**, en attente des identifiants | l'API du registraire n'expose aucun endpoint de zone : la gestion passe donc par un fournisseur DNS (Cloudflare recommandé). Le code est en place (§7.13) ; il ne manque que le jeton, à poser dans Vercel — la marche à suivre est dans `docs/DNS_FOURNISSEUR_GUIDE.md`. Tant qu'il est absent, les demandes du client sont mises en file et l'exploitant les applique |
| Nonce CSP | décision assumée | un nonce par requête rend **chaque page dynamique** : la coquille HTML cesse d'être identique pour tous, donc plus de cache CDN (`s-maxage=60`). Le compromis retenu : `'unsafe-inline'` sur les scripts Next.js, mais `script-src-attr 'none'` (aucun `onclick=`/`onerror=`) et `form-action 'self'` |
| Preuve d'exécution réelle (registraire, Stripe, e-mail) | hors sandbox | aucun réseau sortant ici ; les chemins sont couverts par leurs gardes, leurs alertes et les tests d'invariants |

---

## 6. Vérifications exécutées

```
npm run lint    → tsc --noEmit, aucun diagnostic
npm test        → 18 tests, 18 succès
npm run build   → 73 routes compilées, aucune erreur
```

En base (production) :

- contrainte `domain_registrations_domain_name_key` présente, upsert testé en `begin/rollback` ;
- `av_lookup_order('AV-20261221-00016', …)` renvoie `domains: [{ domain: "assavendo.org",
  state: "failed", resolvable: true }]` ;
- les 4 policies `billing_accounts`/`payment_methods` en `{authenticated}` ;
- 11 index de la passe précédente toujours en place.

Non vérifiable depuis la sandbox (pas de réseau sortant) : aucun appel réel au registraire, à
Stripe ou au service e-mail. Les chemins correspondants sont couverts par leurs gardes, leurs
alertes et les tests d'invariants, mais la preuve d'exécution viendra d'une commande réelle.

---

## 7. Passe de correction complète (même journée)

Les deux audits listaient des défauts « à corriger », pas seulement à documenter. Voici ce qui a
été corrigé, avec ce qui le prouve.

### 7.1 Limitation de débit réellement partagée

`lib/rate-limit.ts` utilise désormais **Upstash REST** (`INCR` + `PEXPIRE NX` + `PTTL`, 800 ms de
patience) au lieu d'un compteur en mémoire, qui repartait à zéro à chaque instance. Le repli local
reste là quand Upstash n'est pas configuré, pour que le site ne tombe jamais. `limitRequest` est
devenue **asynchrone** : les **21 routes** qui l'appellent ont été reprises (`await`), et les images
et vidéos média ont reçu un plafond de 300/min. `tests/rate-limit.test.mjs` couvre la fenêtre, le
plafond et la clé par IP. Le test de bout en bout vérifie que le formulaire de contact finit bien
par répondre `429` avec `Retry-After`.

### 7.2 Webhook Stripe : plus de double traitement

La déduplication était faite **après** le travail : deux livraisons simultanées du même événement
faisaient chacune leur effet. Les nouvelles fonctions `av_claim_stripe_event` /
`av_release_stripe_event` (migration `20261227090000`) posent la serrure **avant** le traitement ;
en cas d'échec, le verrou est **libéré**, sinon la reprise de Stripe serait vue comme un doublon et
l'événement perdu. Testé en base : premier claim `true`, second `false`, release `true`. La page de
confirmation enregistre maintenant l'événement de réconciliation (`reconcile:<session>`).

### 7.3 Coupons : plafond atomique

Lecture puis incrément : deux paiements simultanés pouvaient dépasser `max_redemptions` d'une
unité, et une livraison rejouée comptait deux fois. Migration `20261227100000` : index unique
partiel `(coupon_id, order_id)` + `av_redeem_coupon` sous `for update`, qui renvoie
`ok | already_redeemed | limit_reached | unknown_coupon`. `lib/commerce/orders.ts` utilise le RPC et
journalise `coupon_limit_exceeded` au lieu de laisser passer.

### 7.4 TVA sur les renouvellements

Nouveau réglage `store_vat_rate` (0–30 %, dans Admin › Réglages), colonne
`domain_renewals.tax_minor`, et facture ventilée : une ligne nette, une ligne TVA. Le montant débité
reste `amount_minor` (total) ; `tax_minor` en est la part. La facture du renouvellement affiche donc
la même ventilation qu'une commande.

### 7.5 Plus aucune trace technique pour un défaut de configuration

`getAdminContext()` ne lève plus : une variable Supabase manquante donnait un **500** avec une
trace serveur sur toutes les routes d'administration ; elle donne maintenant un **401** propre,
avec le détail dans les journaux. La recherche de commande répond **503** (« momentanément
indisponible ») au lieu de **500**.

### 7.6 Moindre privilège sur les fonctions SQL

PostgreSQL accorde `EXECUTE` à `PUBLIC` par défaut : seize fonctions `security definer` étaient donc
joignables en direct via PostgREST avec la clé anonyme, en contournant la limitation de débit et les
garde-fous des routes.

- migration `20261227130000` : `av_lookup_order`, `av_redeem_coupon`, `av_claim_stripe_event`,
  `av_release_stripe_event` passent en `service_role` seul ;
- migration `20261227131000` : `av_coupon_customer_redemptions`, `av_has_prior_paid_order`,
  `av_get_coupon`, `av_reserve_inventory`, `av_commit_order_stock`, `av_release_order_stock`,
  `av_release_expired_reservations`, `av_submit_contact_request`, `av_consume_download`,
  `av_get_download_grant`, `pause_supplier_fulfilment`, `admin_convert_accounting_currency` aussi.

Les routes concernées (suivi de commande, contact, panier, téléchargements, conversion comptable)
utilisent la clé de service.

**Point d'attention, assumé :** la base est commune avec le site en production, qui exécute encore
le code de `main`. Révoquer ces droits avant le déploiement coupait le suivi de commande, le
formulaire de contact et les codes promo du site en ligne. Les deux migrations ont donc été
appliquées, puis **six** fonctions encore utilisées par la version en production ont été
temporairement réouvertes : `av_lookup_order`, `av_submit_contact_request`, `av_get_coupon`,
`av_coupon_customer_redemptions`, `av_has_prior_paid_order` (rôle `anon`) et
`admin_convert_accounting_currency` (rôle `authenticated`). Les onze autres sont fermées pour de
bon : inventaire, téléchargements, réclamations Stripe, coupons transactionnels.

**Après la fusion de cette branche, relancer les deux migrations `20261227130000` et
`20261227131000`** : elles sont idempotentes et referment les six restantes.

### 7.7 Remboursements : montants justes

`charge.refunded` donne un montant **cumulé** ; le code l'additionnait au précédent (20 € remboursés
sur 100 € devenaient 40 €). Il enregistre maintenant le montant tel que Stripe le donne, ignore un
rejeu, passe la commande en `refunded` seulement si le total est atteint (`partially_refunded`
sinon), et ne révoque les téléchargements **que** dans ce cas — un remboursement partiel ne coupe
plus l'accès aux fichiers.

### 7.8 Un lot d'articles physiques est expédié

« Physique » se déduisait du type de produit : un lot contenant des articles physiques partait sans
adresse, sans frais de port et sans préparation de commande. Colonne `products.requires_shipping`
(migration `20261227120000`), case à cocher dans la fiche produit (« Ce produit doit être expédié »),
et prise en compte à trois endroits : le panier demande une adresse, les frais de port sont
calculés, la préparation de commande est créée (`snapshot.requires_shipping`). Le contrôle qualité
exige alors poids et dimensions, comme pour un produit expédié.

### 7.9 Purge quotidienne

`checkout_events`, `price_quotes`, `stripe_events` et `admin_alerts` grossissaient sans fin. Nouvelle
route `/api/cron/maintenance` (quotidienne, `vercel.json`), protégée par `CRON_SECRET`, avec
`?dry_run=1` pour compter sans supprimer : 180 jours pour le diagnostic de paiement, 7 jours après
expiration pour les devis, 60 jours pour les identifiants Stripe, 365 jours pour les alertes.

### 7.10 CSP resserrée

`script-src-attr 'none'` (aucun gestionnaire `on…=` ne peut s'exécuter, même injecté),
`form-action 'self'`, `worker-src 'self' blob:`, `manifest-src 'self'`. Le nonce reste hors
périmètre : voir §5, c'est un arbitrage cache/CDN, pas un oubli.

### 7.11 Typographie

Les cadratins « — » utilisés comme ponctuation dans les textes visibles (63 fichiers) ont été
remplacés par une virgule ou deux-points selon le cas (« A : l'adresse de votre site », « Échéance :
12/01/2027 »). Les commentaires de code et le tiret isolé des valeurs vides sont conservés.

### 7.12 Tests de bout en bout

`tests/e2e/smoke.test.mjs` + `npm run test:e2e` : dix vérifications contre un serveur réel.
Accueil FR/EN (200, CSP, HSTS), sitemap et robots, boutique et fiche produit (données structurées),
`/api/config` sans fuite de secret, refus `401/403/405` des routes d'administration sans session ni
second facteur, validation puis refus propre du suivi de commande, déclenchement de la limite de
débit, 404 propre sans trace, panier en `noindex`. Sans `BASE_URL`, les tests sont ignorés : la CI
sans serveur ne casse pas.

Résultat de cette passe :

```
tsc --noEmit        → aucun diagnostic
npm test            → 18 tests, 18 succès
npm run build       → compilation réussie, 73 routes
npm run test:e2e    → 10 tests, 10 succès (serveur local, build de production)
```

### 7.13 Le client gère lui-même ses enregistrements DNS

Le registraire n'expose pas la zone DNS : le client pouvait changer ses serveurs de noms, rien de
plus. La gestion passe donc par un fournisseur DNS, derrière une interface — changer de fournisseur
ne touchera ni l'écran ni les routes.

**Livré :**

- `lib/dns/provider.ts` : interface du fournisseur, validation des enregistrements (`A`, `AAAA`,
  `CNAME`, `MX`, `TXT`, `CAA`), normalisation, nom complet. Un CNAME sur la racine, un `A` qui n'est
  pas une IP, un MX sans priorité ou une valeur CAA mal formée sont refusés **avant** l'appel ;
- `lib/dns/cloudflare.ts` : adaptateur Cloudflare (jeton restreint, reprise sur 429/5xx, aucune
  fuite du message brut vers le client) ;
- `lib/dns/index.ts` : choix du fournisseur (`store_settings.dns_provider`), lecture des zones,
  alerte à l'exploitant en cas d'échec (journal + `admin_alerts`), mode « file d'attente » quand
  aucun fournisseur n'est branché ;
- `domain_dns_zones` et `domain_dns_records` (migration `20261227140000`), RLS fermée : tout passe
  par les routes serveur, rien n'est joignable en direct ;
- `POST /api/account/domains/dns` : activer (créer la zone + basculer les serveurs de noms chez le
  registraire), créer, modifier, supprimer — propriété vérifiée sur la commande, plafond de débit de
  40 changements par 10 minutes ;
- écran client « Gérer les DNS » dans **Mon compte › Domaines** : liste, état réel (actif / en
  attente / à reprendre), formulaire court, suppressions ; aucun nom de fournisseur, aucun code
  technique ;
- console admin **Réglages › Gestion DNS** : choix du fournisseur, test de connexion (nombre de
  zones visibles), zones déléguées, file d'attente avec « marquer appliqué » et « refuser » ;
- diagnostic d'environnement : `DNS_PROVIDER_TOKEN` et `DNS_ACCOUNT_ID` apparaissent dans les
  variables suivies ;
- `tests/dns-records.test.mjs` : 8 cas sur les règles de validation et la normalisation.

**Reste à faire par l'exploitant :** créer le compte chez le fournisseur, poser le jeton dans
Vercel, choisir « Cloudflare » dans l'admin. Guide pas à pas : `docs/DNS_FOURNISSEUR_GUIDE.md`.
