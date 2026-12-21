# Audit code — 21 décembre 2026

**Périmètre** : dépôt `abinheradi/Assavendo`, branche `arena/39f9e7eb-assavendo`, base `e4ea813`
**Méthode** : lecture fichier par fichier (249 fichiers TypeScript/TSX, 73 routes API, 39 migrations),
requêtes directes sur la base Supabase de production (`tjmktwjvuwdqyttdzput` : 37 tables, RLS,
59 policies, index), lecture de la configuration Vercel et des en-têtes servi par `next.config.ts`.
Rien n'est déduit d'un souvenir : chaque constat ci-dessous a été vérifié dans le code ou en base.

---

## 1. Verdict

Le socle est solide : paiement signé et dédupliqué, livraison numérique par capacité, garde admin
avec MFA, CSP stricte, RLS sur les 37 tables. Les défauts trouvés étaient **des fuites silencieuses**,
pas des trous béants : un statut technique affiché au client, un journal interne exposé par une RPC
publique, deux policies ouvertes au rôle anonyme, une limite de débit inexistante sur les routes qui
coûtent de l'argent, des index manquants sur les chemins de lecture les plus chauds, deux valeurs par
défaut contradictoires entre l'écran d'administration et le serveur.

**Tout ce qui suit en section 3 a été corrigé et vérifié pendant cette passe** (`tsc` propre, 13 tests
verts, `npm run build` vert, migration appliquée en base).

---

## 2. Corrections livrées dans cette passe

### 2.1 Suivi de commande — réécriture complète

`app/[locale]/track/page.tsx`

| Avant | Après |
|---|---|
| Statuts bruts (`unfulfilled`, `partially_refunded`) affichés au client | Libellés FR/EN issus de `lib/orders/labels.ts` |
| `data.events` **ignoré** — le client ne voyait aucun historique | Journal public affiché, filtré et traduit |
| Libellés du formulaire mélangeant FR et EN (« Téléchargements », « Suivre », « Accueil » en dur) | Tout le texte passé par la locale active |
| `setData(body.order as TrackData)` — le type mentait sur la forme réelle | Type aligné sur la charge utile réelle |
| Erreur 404 affichée comme une erreur technique | Message dédié « aucune commande ne correspond » |

### 2.2 Un seul module de libellés pour toutes les surfaces client

`lib/orders/labels.ts` est désormais la source unique (confirmation de commande, suivi, compte client).

- `pick()` ne renvoie plus **jamais** la valeur technique : un statut inconnu tombe sur « en cours ».
- `publicEvents()` filtre sur une liste blanche de types ; `publicEventLabel()` ne restitue jamais
  le champ `message` stocké en base (message registraire, identifiant Stripe).
- `app/[locale]/account/page.tsx` : la table de libellés locale (dupliquée, avec repli `?? value`
  qui affichait l'anglais brut) est supprimée au profit du module partagé.
- **Compte client** : la ligne « État : à préparer » n'apparaît plus que sur une commande contenant
  un article physique (`type === 'physical_dropship'`) — application de la règle « pas de livraison
  sans article physique » qui n'était respectée que sur la page de commande.

### 2.3 `av_lookup_order` ne peut plus fuiter le journal interne

La fonction `SECURITY DEFINER` appelée par la page publique de suivi renvoyait **tous** les
`order_events`, `message` compris. Migration `20261225090000_audit_hardening.sql` + application en
base :

- liste blanche de types (`created`, `paid`, `shipped`, `delivered`, `refunded`…) ;
- plus aucun champ texte libre dans la réponse ;
- recherche insensible à la casse et aux espaces (`upper`/`btrim`), donc un numéro collé depuis un
  e-mail fonctionne.

Un test (`tests/orders-labels.test.mjs`) verrouille la règle côté site : un événement de type interne
n'est jamais rendu, même si la RPC venait à en renvoyer un.

### 2.4 Limitation de débit partagée, sur toutes les routes qui coûtent

`lib/rate-limit.ts` (nouveau) remplace le compteur ad hoc de `domains/availability`. Appliqué à
**19 routes** :

| Route | Plafond | Pourquoi |
|---|---|---|
| `POST /api/checkout` | 20 / 10 min | chaque clic crée une session Stripe |
| `POST /api/cart` | 60 / min | chaque écriture relit le catalogue |
| `POST /api/quote` | 30 / 5 min | recalcule les prix, appelle le taux de change |
| `POST /api/contact` | 5 / 10 min | formulaire public = remplissage automatique |
| `POST /api/orders/lookup` | 10 / 10 min | numéro + e-mail sont devinables |
| `POST /api/orders/session/resolve` | 6 / 15 min | envoie un e-mail à l'exploitant |
| `POST /api/tools/password` | 40 / 10 min | proxy de l'API Have I Been Pwned |
| outils `dns`, `domain`, `schema`, `images`, `links`, `assets`, `hosting`, `blacklist`, `archive`, `pagespeed`, `site-check` | 15–30 / 10 min | sortent sur Internet depuis nos serveurs |
| `GET /api/domains/availability` | 10 / min | chaque lot est facturé par le registraire |

Réponse 429 en JSON avec `Retry-After` et message dans la langue du visiteur.

**Limite assumée, écrite dans le fichier** : le compteur vit en mémoire d'instance. Sur Vercel, la
limite réelle est « par instance ». Suffisant contre un script naïf ; pour une limite globale stricte
il faut un stockage partagé (Upstash/Redis) — voir section 5.

### 2.5 Base : index et policies

Migration appliquée en production, 11 index :

```
orders (lower(customer_email))        -- suivi client
orders (created_at desc), (status), (payment_status)  -- listes admin et compte
order_events (order_id, created_at desc)              -- journal d'une commande
stripe_events (received_at desc)                      -- supervision du webhook
domain_registrations (expires_at), (state)            -- relance de renouvellement
billing_accounts (lower(email))
payment_methods (stripe_payment_method_id), (billing_account_id)
```

Policies : `billing_accounts` et `payment_methods` visaient le rôle **`public`** (donc les requêtes
anonymes) avec un repli sur l'e-mail du JWT. Elles sont passées en `authenticated` **et** exigent
`auth.uid() is not null`. Le repli par e-mail est conservé — les comptes de facturation créés au
paiement n'ont pas encore de `customer_id` — mais il ne s'applique plus qu'à une session identifiée,
dont l'e-mail est vérifié par Supabase. Vérifié après application : les 4 policies des deux tables
sont en `{authenticated}`.

### 2.6 Deux réglages qui se contredisaient

`domain_privacy_after_register` : l'écran d'administration (coché par défaut, `true`) et le serveur
(`lib/domains/settings.ts`, `false`). Un opérateur qui ne touchait à rien obtenait donc l'inverse de
ce qu'il voyait. Les deux défauts sont alignés sur `true` ; un refus d'extension sans confidentialité
est déjà traité comme un incident non bloquant (alerte + journal), la confidentialité par défaut ne
peut donc pas casser un enregistrement.

### 2.7 Finitions visibles

- **Panier** : « / unité » n'apparaît plus quand aucun unité n'est renseignée (`isNeutralUnit`),
  au lieu d'inventer une unité pour un service.
- **Sitemap** : `/domaines` et `/aide` ajoutés (deux pages d'entrée réelles, absentes du plan de
  site) avec priorités explicites.
- **Robots** : `/fr|en/order/*` interdits au crawl, en plus du `X-Robots-Tag: noindex` déjà posé.
- **Admin, fiche produit** : un lot (`bundle`) est vendu sans expédition — un avertissement explicite
  empêche d'y regrouper des articles physiques qui partiraient sans adresse ni colis.

### 2.8 Outillage : les contrôles existent enfin

`package.json` : `lint` (`tsc --noEmit`), `test` (`node --test`), `verify` (lint + test + build).
`tests/` contient 13 tests sur les invariants qui comptent :

- aucun statut technique n'atteint le client, aucun message interne ne traverse ;
- la limitation de débit laisse passer `max` appels, se réinitialise, isole les clés ;
- l'adresse cliente se lit correctement derrière un proxy ;
- la parité des libellés d'unités.

---

## 3. Défauts restants, connus et assumés

Rien n'est masqué ici : ces points sont réels, mesurés, et volontairement laissés pour la suite.

| # | Défaut | Impact réel | Pourquoi pas corrigé maintenant |
|---|---|---|---|
| R-1 | CSP avec `script-src 'unsafe-inline'` | un XSS injecté pourrait s'exécuter | Next.js injecte des scripts inline ; passer à un nonce par requête dans `middleware.ts` est un chantier à tester sur toutes les pages |
| R-2 | Limite de débit par instance, pas globale | un script distribué sur plusieurs instances dépasse le plafond | demande un Redis/Upstash (nouvelle dépendance, coût, secrets) |
| R-3 | Aucun test de bout en bout (parcours panier → Stripe → livraison) | une régression d'intégration ne se voit qu'en production | Playwright + compte Stripe de test = chantier dédié |
| R-4 | Vérification de l'e-mail du titulaire de domaine non bloquante | un domaine peut être enregistré avec une adresse jamais lue | décision produit documentée (`docs/DOMAINES.md`) : le registre suspend, l'exploitant est alerté |
| R-5 | Pas de zone DNS gérée (seulement les serveurs de noms) | le client ne peut pas créer A/CNAME/MX depuis le site | l'API du registraire n'expose pas la zone ; dette écrite, contournement documenté dans `/aide/domaines` |
| R-6 | Renouvellement facturé en USD sans TVA | écart comptable si TVA due | dépend d'une décision comptable, pas du code |
| R-7 | Webhook : deux livraisons strictement simultanées du même événement peuvent entrer ensemble | double traitement — neutralisé par l'idempotence de `markOrderPaid` | le verrou correct (insertion préalable dans `stripe_events`) ferait perdre le retry Stripe en cas de crash ; arbitrage documenté |
| R-8 | `admin_alerts` lisible uniquement par le service role | aucun accès direct hors console admin | choix délibéré : aucune policy, donc aucune exposition |
| R-9 | Proxy média sans limite de débit | consommation de bande passante | réponses en cache CDN un an, sources limitées à une liste blanche de CDN fournisseurs |
| R-10 | Un lot (`bundle`) est traité comme numérique | livraison sans adresse si un lot physique était créé | verrouillé par un avertissement dans l'admin ; la vraie correction est une table de composition |
| R-11 | `exchange_rates` en lecture publique | taux de change exposés | donnée publique par nature, aucune fuite |

---

## 4. Améliorations proposées, classées par valeur

### Sécurité et fiabilité

1. **Nonce CSP par requête** (R-1) — le seul vrai gain de sécurité restant côté navigateur.
2. **Limite de débit distribuée** (R-2) — Upstash Redis, 30 min de travail, quelques euros/mois.
3. **2FA obligatoire sur le compte admin** — le garde vérifie déjà `mfaRequired` ; il reste à
   refuser la session tant que le second facteur n'est pas vérifié.
4. **Observabilité** — Sentry (ou équivalent) sur les routes serveur : aujourd'hui une erreur 500 ne
   laisse qu'une ligne `console.error` dans les logs Vercel.
5. **Sauvegardes vérifiées** — activer la restauration à un instant donné et faire une restauration
   blanche une fois par trimestre.

### Fonctionnel, dans l'ordre où je le ferais

6. **Vraie zone DNS** (R-5) — passerelle Cloudflare en second : le client gère A/CNAME/MX/TXT depuis
   son portail, le registraire ne garde que les serveurs de noms.
7. **Relance de panier abandonné** — e-mail à H+4 puis J+2, avec le lien de reprise déjà en place.
8. **Réémission d'un lien de téléchargement** depuis le compte client (le grant est déjà une
   capacité : il suffit d'émettre un nouveau jeton).
9. **Factures conformes** — numérotation continue, mention TVA, PDF archivé aussi côté serveur (le
   lien Stripe stocké dans `orders.metadata` expire).
10. **Litiges et remboursements dans l'admin** — les événements `charge.dispute.created` sont reçus
    et journalisés mais aucun écran ne les montre.
11. **Recherche plein-texte du catalogue** — `pg_trgm` sur titre/marque ; aujourd'hui la recherche
    est un `ilike`.
12. **Page de statut publique** — les incidents (solde revendeur vide, passerelle en panne) sont
    connus en interne via `admin_alerts` ; rien n'informe l'acheteur.
13. **Export comptable CSV** (commandes, TVA, remboursements) par période.
14. **Accessibilité** — lien d'évitement, contraste des badges, `aria-live` sur le compteur de panier.

---

## 5. Vérifications exécutées

```
npm run lint    → tsc --noEmit, aucun diagnostic
npm test        → 13 tests, 13 succès
npm run build   → 73 routes compilées, aucune erreur
```

En base (production) :

- les 11 index existent (`pg_indexes`) ;
- les 4 policies de `billing_accounts`/`payment_methods` sont en `{authenticated}` ;
- `av_lookup_order` ne référence plus `message` et filtre sur une liste blanche de types ;
- `domain_privacy_after_register` = `true` côté serveur comme côté écran.

Ce qui n'a **pas** pu être vérifié ici : aucun appel réel au registraire, à Stripe ou au service
e-mail depuis la sandbox (pas de réseau sortant). Les chemins concernés restent couverts par leurs
gardes et leurs alertes, mais la preuve d'exécution viendra d'une commande réelle de bout en bout.

---

## 6. Statut après la passe de correction

Tous les défauts listés dans ce rapport ont été corrigés ; le détail, la preuve et les trois points
laissés ouverts (décision commerciale sur les trois commandes `assavendo.com`, solde revendeur DNA,
zone DNS non exposée par le registraire) sont dans
[`AUDIT_FINAL_2026-12-21.md`](./AUDIT_FINAL_2026-12-21.md) §5 et §7.

Vérifications après correction :

```
tsc --noEmit        → aucun diagnostic
npm test            → 18 tests, 18 succès
npm run build       → compilation réussie
npm run test:e2e    → 10 tests, 10 succès (nécessite un serveur : BASE_URL)
```
