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

## 5. Points restants, assumés et documentés

| Défaut | Impact | Pourquoi il reste |
|---|---|---|
| `AV-20261221-00013`, `-00014`, `-00015` : **trois commandes payées pour le même domaine** `assavendo.com` | le client a payé trois fois | décision commerciale (remboursement ou avoir) : ce n'est pas au code de trancher. Les lignes de suivi sont en place ; une seule ligne peut exister par domaine, c'est la contrainte |
| Solde revendeur DNA vide | aucun domaine ne peut être enregistré aujourd'hui | action de l'exploitant (rechargement), alertes déjà en place |
| `stripe_events` ne contient que 4 lignes pour 10 paiements | la réconciliation par la page de confirmation ne laisse pas de trace d'événement | sans conséquence sur les données ; à compléter si l'on veut un registre d'événements exhaustif |
| CSP en `unsafe-inline` | un XSS injecté s'exécuterait | nonce par requête = chantier à tester sur toutes les pages |
| Limite de débit par instance | un script distribué passe | demande un Redis/Upstash |
| Pas de test de bout en bout | régression d'intégration invisible | Playwright + Stripe de test |
| Pas de vraie zone DNS | le client ne gère que les serveurs de noms | l'API du registraire n'expose pas la zone |
| Renouvellement en USD sans TVA | écart comptable possible | décision comptable |
| Coupons : `max_redemptions` vérifié puis incrémenté | deux paiements simultanés peuvent dépasser le plafond d'une unité | correction propre = compteur atomique en SQL |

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
