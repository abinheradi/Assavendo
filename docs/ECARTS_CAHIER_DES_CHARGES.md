# Assavendo — État du système vs cahier des charges v1.1

Référence : `docs/Cahier_des_charges_boutique_internationale_v1.1.txt` (v1.1, 15 décembre 2026).
Ce document trace ce qui est livré, ce qui reste à faire et les décisions à valider (§1.3 du cahier).

## 1. Ce qui était en place avant (constat)

- Boutique = page HTML unique avec 4 produits fictifs codés en dur (images Unsplash, notes inventées, « 2 400+ clients » — interdit par §2.7).
- Panier en mémoire volatile (perdu au rechargement), pas de page produit, pas de routing, pas de i18n par URL, pas de SEO, pas de thème persistant.
- Éléments d'interface morts : recherche, wishlist, newsletter.
- Côté serveur : 3 types de produits (`digital`/`service`/`physical`), pas de variantes, paliers, B2B, devis, coupons, téléchargements, workflow services, factures.
- Base Supabase vide (0 produit, 0 fournisseur, 0 commande).

## 2. Ce qui est livré dans cette itération

### Base de données (5 migrations appliquées, 28 tables publiques)
- Catalogue multi-types : `digital_download`, `digital_license`, `digital_subscription`, `web_service`, `physical_dropship`, `bundle` + statut (`draft`, `pending_review`, `published`, `suspended`, `archived`), visibilité, B2B-only, MOQ, multiples, packs, unités, inventaire, coût, marges, TVA.
- Variantes, paliers dégressifs (`product_price_tiers`, modes `all_units`/`progressive`), fichiers numériques (`product_files`), clés de licence.
- Panier persistant serveur (`carts`, `cart_items`, RPC `av_cart_*`), devis horodatés (`price_quotes`, RPC `av_create_quote`/`av_get_quote`), coupons (`coupons`, `coupon_redemptions`).
- Commandes : `orders` (devise comptable + devise d'affichage, taux figé, statuts paiement/fulfilment séparés), `order_items` (prix liste + prix effectif, remise ligne, snapshot), `payments`, `order_events`, `fulfillment_jobs`, `stock_reservations`, `download_grants`, `download_events`, `stripe_events`, `exchange_rates`, `addresses`, `store_settings` (+ `av_public_settings()`).
- RLS activée sur toutes les tables publiques ; politiques admin via `is_admin()`.

### API (routes Next.js)
- `GET /api/config` — paramètres publics, devise, pays, taux appliqué.
- `GET/POST /api/cart` — panier serveur persisté (add/set/remove/clear/currency/country/coupon).
- `POST /api/quote` — devis figé TTL configurable (15 min par défaut), taux + source + date.
- `POST /api/checkout` — validation serveur du devis, création commande `pending`, session Stripe, clé d'idempotence.
- `POST /api/stripe/webhook` — signature vérifiée, idempotence par événement, commande payée seulement par webhook, création des droits de téléchargement, jobs fournisseurs, enregistrements de paiement, remboursements.
- `POST /api/orders/lookup`, `GET /api/orders/session`, `GET /api/account/orders` (commandes + téléchargements).
- `GET /api/download/[token]` — téléchargement privé à jeton, quota et expiration contrôlés, redirection signée.
- `GET /api/rates`, `GET /api/catalog`.
- Automatisation IA (admin) : `/api/admin/ai` (vue d'ensemble : fournisseurs, exécutions, ordre de bascule), `/api/admin/ai/providers` (CRUD, clés chiffrées AES-256-GCM côté serveur ou variables d'environnement), `/api/admin/ai/providers/test` (test de clé/modèle + solde), `/api/admin/ai/runs` (lancement d'une recherche produits, avancement, annulation). Fournisseurs prêts par domaine (`research`, `drafting`) : OpenRouter, DeepSeek, Groq, Gemini, Mistral, Together, Cerebras, SambaNova, NVIDIA, Moonshot, Qwen, Manus (agent asynchrone), tout point d'accès compatible OpenAI. Routeur de bascule (`lib/ai/router.ts`) : le meilleur fournisseur prêt est essayé d'abord (priorité puis dernier usage), et en cas d'échec, de quota, de crédit épuisé (402/429/`insufficient_quota`, solde vérifié avant appel via `/key`, `/user/balance`, `/v2/usage.availableCredits`) ou de panne, le suivant prend automatiquement le relais ; états persistés (`ready`, `cooldown`, `exhausted`, `error`, `untested`) avec fenêtres de retour. Une exécution `ai_runs` enchaîne recherche (chat ou tâche Manus `task.create` + `task.listMessages`, relancée par le planificateur ou par l'onglet ouvert) puis rédaction bilingue et création de brouillons `products.status='draft'` liés au fournisseur (`supplier_id`), avec coût, marge et métadonnées de traçabilité. Onglet admin « Automatisation IA » (FR/EN) : gestion des fournisseurs (ajout, test, activation, réinitialisation, suppression), ordre de bascule, formulaire de recherche (fournisseur, catégorie, type, marge, langue, mode, brief), suivi des exécutions (étapes, candidats, tentatives, journal). Planificateur : `/api/cron/ai` protégé par `CRON_SECRET` (cron Vercel quotidien dans `vercel.json` ; un planificateur externe peut l'appeler toutes les 1–2 min) et interrogation continue tant que l'onglet est ouvert. Table `ai_providers` (RLS admin, clé jamais renvoyée, audit par noms de colonnes) et `ai_runs`. Migration `supabase/migrations/20261216120000_ai_automation.sql`. Suivi d'usage (`20261216130000_ai_automation_usage.sql`) : chaque fournisseur cumule requêtes, jetons et coût estimé (`requests_count`, `tokens_used`, `cost_usd`, OpenRouter `usage.include` + tarifs par défaut), chaque exécution enregistre `requests`, `tokens_in`, `tokens_out`, `cost_usd` et la vue d'ensemble agrège un total « consommation IA » ; une empreinte SHA-256 non réversible de la clé (`key_fingerprint`) invalide l'état `ready` dès que la clé change. Relecture qualité optionnelle : après la rédaction, un second appel à un **autre** fournisseur de rédaction (≤ 2 tours, jamais bloquant) corrige titres, descriptions et étiquettes avant création des lignes. Bouton « Lister les modèles » dans le formulaire fournisseur (`POST /api/admin/ai/providers/test {kind:'models'}` → `GET /v1/models`, lecture seule), réglages avancés par fournisseur (`check_credits`, `max_tokens`, `reasoning_effort`), détection des quotas 429 avec `Retry-After` / `x-ratelimit-reset*` (formats `1m30s` compris) et fenêtres 6 h (quotidien) / 1 h (horaire), reprise d'une exécution interrompue sans redemander la rédaction ni recréer les brouillons (`next_index`), modèles par défaut des fournisseurs actualisés (Gemini 3.8 Flash, Groq GPT-OSS 120B, DeepSeek V4 Flash, Kimi K3…), noms de modèles suggérés dans le formulaire. Base URL `http://localhost` acceptée en plus de `https://` pour les instances locales compatibles OpenAI. Durcissement : les variables d'environnement réservées du serveur (`SUPABASE_*`, `STRIPE_*`, `CRON_*`, `NEXT_PUBLIC_*`, `VERCEL_*`, `AI_KEYS_SECRET`, …) sont refusées comme source de clé fournisseur, et les liens `agent_task_url`/`source_url` rendus dans l'admin ne sont cliquables que s'ils utilisent `http(s)` (blocage de `javascript:`).
- Back-office : `/api/admin/{session,dashboard,logout,products,catalog,coupons,orders,fulfillment,settings,shipping,suppliers}` avec vérification rôle + MFA (AAL2). `GET /api/admin/session` renvoie l'état de la session et du rôle : l'écran de connexion de `/admin` l'appelle avant tout flux MFA pour refuser un compte non-admin. La session de la tentative rejetée est détruite immédiatement (aucune connexion résiduelle sur la boutique), aucune inscription TOTP n'est faite sur le compte, et un panneau dédié propose « Go to customer sign-in » vers le compte client. L'écran de saisie du code s'affiche aussi lorsqu'un facteur TOTP existe déjà (connexion ultérieure) : sans cela, le défi MFA était créé en arrière-plan et l'UI retombait sur le formulaire de connexion, donnant l'impression que « rien ne se passait ». Tant que l'étape MFA n'est pas terminée, quitter `/admin` détruit la session (`POST /api/admin/logout` appelé au déchargement de la page, limité aux sessions admin aal1) : une connexion admin abandonnée ne laisse jamais le compte client connecté sur la boutique. Un bouton « Cancel sign-in » propose aussi d'annuler explicitement.

### Devise et internationalisation
- Moteur FX (`lib/rates.ts`) : source open.er-api.com, taux stockés dans `exchange_rates`, fallback 72 h, marge FX, arrondi d'affichage configurable, taux figé dans le devis et la commande.
- FR/EN par URL (`/fr/...`, `/en/...`), détection `Accept-Language` + cookie `av_locale`, redirection middleware, balises hreflang/canonical, JSON-LD produit.

### Boutique (refonte complète)
- Accueil, boutique avec filtres/recherche, fiche produit (galerie, variantes, paliers, JSON-LD), panier, checkout avec devis verrouillé et compte à rebours, confirmation de commande, suivi invité, compte client (Supabase Auth + commandes + téléchargements), pages légales (CGV, confidentialité, livraison, retours).
- Thème clair/sombre persisté, design system complet (variables CSS, responsive, états skeletons), panier latéral, recherche globale.
- Suppression des faux signaux de confiance.

### Back-office
- Connexion admin + MFA TOTP obligatoire, tableau de bord (CA encaissé 30 jours, commandes payées, catalogue, clients), produits (types/statuts/paliers/variantes/fichiers), commandes (statuts paiement/fulfilment séparés), coupons, fournisseurs, zones de livraison, files de fulfilment, réglages.

## 3. Écarts restants (par priorité du cahier §1.4)

### P0 — avant lancement
- **Fournisseurs de paiement non configurés** : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` absents sur Vercel → checkout renvoie 503 `payment_not_configured`.
- **Catalogue vide** : aucune donnée produit/fournisseur/zone réelle à saisir.
- **Emails transactionnels** (§7.6, §11.3) : aucun envoi (Resend/Postmark/Supabase SMTP) — confirmation, téléchargements, expéditions, factures.
- **Factures PDF / numérotation** (§7.6, §11.8) : non implémenté.
- **Taxes** (§3.6) : mode `manual_review_required`; Stripe Tax activable (`STRIPE_TAX_ENABLED`) mais règles, collecte d'identifiants fiscaux B2B et export comptable à faire.
- **Adresses client enregistrées**, préférences, langue de compte (§6.2–6.3) : partiel (table `addresses` créée, UI non branchée).
- **Réinitialisation mot de passe, vérification e-mail** : dépend de la config Supabase Auth (site URL à passer sur le domaine de prod).
- **Sauvegardes, monitoring, alertes** (§16) : à mettre en place au niveau Supabase/Vercel.
- **En-têtes de sécurité** : présents dans `next.config.ts`; à compléter par une CSP.

### P1 — important
- **B2B complet** (§4.7, §6.4–6.5, §11.7) : modèle de données à créer (comptes pro, segments, listes de prix, prix contractuels, workflow d'approbation).
- **Workflow prestations web** (§9) : cycle de vie projet, brief, jalons, livrables, révisions — tables et UI à créer.
- **Devis sur mesure** (§9.5) : demande de devis → proposition → acceptation → acompte — non implémenté.
- **Abonnements numériques** (§4.4, §4.9) : type de produit présent, facturation récurrente Stripe à brancher.
- **Sync catalogue/stocks fournisseurs** (§10.2–10.3), portail fournisseur (§10.9).
- **Rôles granulaires** (§11.2) : aujourd'hui un seul rôle `admin`; rôles métier et permissions par module à créer.
- **Rapports et exports** (§11.1, §11.8) : indicateurs de base seulement.
- **Avis vérifiés** (§4.10), fidélité, recommandations.
- **Recherche globale** : filtres catalogue côté client ; indexation serveur à renforcer si le catalogue grandit.

### P2 — évolutif
- Marketplace multi-vendeurs (Stripe Connect), application mobile, affiliation, multi-entrepôts.

## 4. Décisions à valider (cahier §1.3) — bloquantes pour la mise en production

1. Pays d'immatriculation de l'entreprise et pays du compte bancaire de règlement.
2. Devise comptable de base (actuellement `USD` par défaut — à confirmer ou changer avant toute vente).
3. Identité légale, adresse commerciale, numéros fiscaux, juridiction.
4. Vente en nom propre ou marketplace avec vendeurs tiers.
5. Pays acceptés / exclus à la vente.
6. Familles de produits autorisées et catégories sous restriction.
7. Fournisseurs initiaux, transporteurs, entrepôts, pays d'expédition.
8. Politique de retour/remboursement/annulation/garantie par type de produit.
9. Politique de livraison (gratuite, payante, express, seuils).
10. Règles de marge et prix planchers par catégorie.
11. Niveau de personnalisation des prestations web (prix fixe, devis, forfait, abonnement, jalons).
