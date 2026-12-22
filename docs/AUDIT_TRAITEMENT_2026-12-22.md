# Audit du 22 décembre 2026 — ce qui est corrigé, ce qui reste

L'audit a été lu intégralement et repris point par point. Ce document est la trace de ce qui a
changé, de ce qui a été vérifié, et de ce qui ne peut pas être corrigé dans le code. Il est fait
pour être relu dans six mois sans avoir à fouiller l'historique.

Règle suivie partout : **ne rien casser**. Chaque correction est soit additive, soit protégée par
la même livraison côté code et côté base. Aucun comportement existant n'a été retiré sans un
remplacement équivalent.

## P0 — le prix payé pouvait être choisi par le client

| Constat | Ce qui a changé |
| --- | --- |
| `av_create_quote` était exécutable par `anon` et `authenticated` : n'importe qui pouvait écrire un devis aux montants de son choix, et le checkout relisait ce devis pour fixer le total. | La RPC n'est plus exécutable que par `service_role` (migration `20261222120000`). `/api/quote` appelle désormais la base avec le client serveur. |
| Le devis stocké n'était pas authentifié : une écriture directe en base suffisait à falsifier les prix de ligne. | Le payload est signé en HMAC-SHA256 (`lib/commerce/quote-integrity.ts`, clé `QUOTE_SIGNING_SECRET` sinon `SUPABASE_SERVICE_ROLE_KEY`). `/api/checkout` refuse un devis non signé ou modifié (`409 quote_untrusted`) et alerte l'exploitant quand la signature est présente mais fausse. |
| `av_get_quote` était aussi ouverte : un visiteur pouvait tenter de lire un devis par son identifiant. | Même traitement : `service_role` uniquement, la propriété du panier reste vérifiée par le jeton. |

Ce que voit le client : un devis créé avant le déploiement est refusé avec un message qui dit quoi
faire (« recalculez le panier, rien n'a été débité »), et le panier en redemande un automatiquement
sans quitter la page.

## P1 — états incohérents et surface d'API trop large

| Constat | Ce qui a changé |
| --- | --- |
| `payment_intent.payment_failed` annulait la commande et libérait le stock **à chaque tentative refusée**. Un client qui réessayait avec une autre carte pouvait payer une commande déjà annulée — et une vente sans stock. | Le refus d'une tentative est enregistré (`order_events.payment_attempt_failed`, code Stripe, empreinte) sans toucher la commande ni le stock. Seuls les événements terminaux annulent : `checkout.session.expired`, `async_payment_failed`. `cancelPendingOrder` refuse toujours d'annuler une commande payée. |
| Transitions commande/stock non atomiques entre le webhook et la page de confirmation. | Vérifié : `av_commit_order_stock` ne consomme que les réservations encore `active` (un second appel ne décompte rien), `cancelPendingOrder` refuse une commande payée, et l'événement Stripe est réclamé une seule fois (`av_claim_stripe_event`). Le chemin restant non atomique est l'émission des liens de téléchargement en cas d'appels strictement simultanés — doublon possible, jamais de perte d'accès. |
| 19 fonctions `SECURITY DEFINER` étaient exécutables sans être connecté, dont des helpers internes (`av_cart_json`, `av_cart_id`, `av_cart_merge`, fonctions de trigger). | Liste blanche stricte : 11 fonctions restent publiques (panier et réglages publics, qui prennent le jeton de panier comme secret), tout le reste est `service_role`. Vérifié après migration. |
| `profiles.role` avait `'admin'` pour valeur par défaut : un profil créé en oubliant le rôle devenait administrateur. | Défaut `'customer'`. Attribution admin explicite uniquement. Aucun profil existant n'a été modifié (1 admin, 2 clients, inchangés). |
| `product_availability` n'appliquait pas les filtres du catalogue public. | La vue reprend explicitement les conditions de la policy publique (publié, visible, non B2B, fenêtre de publication). En `security_invoker`, elle ne peut de toute façon rien montrer de plus. |
| Limitation de débit en mémoire seulement : N appels par instance, remis à zéro à chaque démarrage à froid. Upstash n'est pas configuré. | Nouveau compteur partagé en base (`rate_limit_counters` + RPC `av_rate_limit_hit`, atomique), utilisé automatiquement quand Redis est absent, avec repli local en 800 ms si la base ne répond pas. Upstash reste prioritaire s'il est configuré un jour. |
| `product_variants.product_id` à `null` (12 erreurs le 21 décembre). | Tous les chemins d'écriture passent aujourd'hui `product_id`, et la colonne est `NOT NULL` : une rechute échoue bruyamment. Les erreurs d'écriture de la synchronisation des domaines sont remontées dans l'écran admin au lieu d'être avalées. |
| Protection contre les mots de passe compromis (HIBP) désactivée. | **Action manuelle**, deux minutes : Supabase → Authentication → Providers → Password → *Check against HaveIBeenPwned*. Impossible à faire depuis le code. |

## P2 — ce qui a été vu en production

| Constat | Ce qui a changé |
| --- | --- |
| Passerelle DNA : `TLD catalogue unreachable`, `Bulk search 504`, `401` — pages domaines et panier en erreur le 22 décembre. | Le chargement du catalogue passe de 50 s à 20 s ; les échecs consécutifs sont espacés de 1 → 2 → 4 → 8 → 15 minutes au lieu d'être retentés à chaque page vue. Un échec ne supprime aucun prix : la grille en base reste celle qui est facturée, avec sa date. Le `401` restant vient d'un jeton/`accountSuspended` à vérifier côté DNA. |
| `Invoice is already paid` : le webhook et la page de confirmation créaient deux factures pour un seul paiement. | Émission idempotente : clés `invoice_order_<commande>_*` / `invoice_renewal_<paiement>_*` sur chaque appel Stripe. Une facture déjà payée est relue et renvoyée au lieu d'échouer. |
| `registrar_refused` sur `assavendo.com` (×2). | Rien à corriger dans le code : le registre refuse un domaine déjà déposé ailleurs. Le message d'erreur client le dit déjà. |
| Aucune vérification automatique avant fusion. | `.github/workflows/verify.yml` : types, 48 tests unitaires et build de production à chaque pull request et sur `main`. C'est exactement `npm run verify`. |
| Deux webhooks Stripe live, dont un vers `assavendo.vercel.app`. | **Action manuelle** : supprimer le webhook de l'ancienne URL dans le dashboard Stripe, sinon chaque paiement est traité deux fois (idempotent, mais bruyant). |
| CSP avec `unsafe-inline`. | **Non traité volontairement.** Passer à une CSP à nonce touche au rendu de toutes les pages : cela se fait dans une livraison dédiée, avec test visuel page par page. Le compromis actuel (CSP stricte sauf inline) est documenté. |
| Policies RLS qui réévaluent `auth.uid()` par ligne. | Non bloquant (volumétrie faible). À revoir si une table dépasse quelques dizaines de milliers de lignes. |

## P3 — exploitation

| Constat | Suite |
| --- | --- |
| Pas de log drain. | **Action manuelle** : Vercel → Logs → Drain (ou un simple export quotidien). |
| `STRIPE_TAX_ENABLED` absent, TVA à `0` codée en dur, `EXCHANGE_RATE_API_KEY` absent. | Les montants affichés sont hors taxe tant que `STRIPE_TAX_ENABLED=1` n'est pas posé. C'est un choix fiscal à assumer explicitement, pas un bug : à ouvrir avec la comptabilité avant d'activer. |

## Vérifications passées avec cette livraison

- `tsc --noEmit` propre.
- `npm test` : **48/48**, dont 6 nouveaux tests sur la signature du devis (montant modifié,
  ligne modifiée, signature absente, signature d'une autre clé, ordre des clés).
- `npm run build` : succès.
- `npm run test:e2e` contre le build : **11/11**.
- Base : `anon` ne peut plus exécuter `av_create_quote` ni `av_get_quote` ; `service_role` le peut ;
  `profiles.role` par défaut `'customer'` ; 11 fonctions `SECURITY DEFINER` publiques au lieu de 19 ;
  compteur de débit testé (3 appels autorisés, 4ᵉ refusé).
