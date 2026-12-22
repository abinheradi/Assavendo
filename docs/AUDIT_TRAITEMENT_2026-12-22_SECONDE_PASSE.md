# Seconde passe d'audit (22 décembre 2026) — traitement

La seconde passe confirme les correctifs de la première et relève quatre défauts de concurrence
et de règles d'accès, plus des avertissements d'exploitation. Traitement point par point, avec ce
qui est corrigé, comment c'est vérifié, et ce qui reste manuel.

## P1-01 — double consommation du stock

**Constat.** `av_commit_order_stock` lisait les réservations `active` sans verrou, puis les
marquait `committed`. Deux traitements simultanés (webhook + page de confirmation) pouvaient lire
la même réservation avant que l'un ne la referme, et décrémenter le stock deux fois.

**Correction.** La boucle de sélection prend désormais `for update` : la seconde transaction
attend le verrou, puis réévalue sa qualification en READ COMMITTED et ne voit plus la réservation
comme active. La fermeture (`status = 'committed'`) reste dans la même instruction que la lecture.

**Vérifié en base** (dans un bloc annulé, donc sans laisser de trace) : un stock de 10 avec une
réservation de 2 passe à 8 au premier appel, **reste à 8** au second.

## P1-03 — transition de paiement non atomique

**Constat.** `markOrderPaid` testait `payment_status` en JavaScript, puis écrivait bien plus loin :
les deux appels pouvaient lire « non payé » et exécuter tous deux les effets secondaires.

**Correction.** Nouvelle RPC `av_claim_order_payment(p_order, p_session, p_payment_intent)`, une
seule instruction `UPDATE … WHERE payment_status <> 'paid' RETURNING`. Celui qui obtient la ligne
traite la commande, l'autre reçoit `claimed = false` et ne réexécute rien. La colonne
`orders.fulfilment_completed_at` marque la fin de la livraison : un champ vide sur une commande
payée est ce qui la rend reprenable.

**Reprise.** Trois chemins de reprise, tous gratuits : la page de confirmation reprend une
commande payée mais non livrée ; le webhook suivant fait de même ; le ménage quotidien
(`/api/cron/maintenance`) balaie les commandes payées depuis plus de 10 minutes et non livrées.
Chaque étape étant idempotente, rejouer ne double rien — et les e-mails ne repartent pas
(`order_events` consulté avant envoi).

**Vérifié en base** : première réclamation `claimed = true`, seconde `claimed = false`.

## P1-02 — règles de publication des variantes et des paliers

**Constat.** La policy des variantes ignorait `b2b_only` ; celle des paliers ignorait `b2b_only`
et les fenêtres `publish_at`/`unpublish_at`. `av_cart_add` ne vérifiait pas les dates : un
identifiant connu suffisait à mettre au panier un produit futur, expiré ou réservé aux
professionnels.

**Correction.** Les deux policies reprennent exactement les conditions de la policy des produits
(publié, visible, non B2B, dans sa fenêtre). `av_cart_add` applique les mêmes conditions.

## P1-04 — divergence webhook / réconciliation

**Constat.** Le webhook achetait chez le fournisseur, la page de confirmation non : une commande
réconciliée par la page restait payée sans achat fournisseur si le webhook n'arrivait pas.

**Correction.** Un seul orchestrateur, `lib/commerce/paid-order.ts` (`processPaidOrder`) :
réclamation atomique, reprise éventuelle, puis livraison complète — domaine, carte, facture **et
achat fournisseur**. Le webhook et la page de confirmation l'appellent tous les deux ; l'achat
fournisseur a été déplacé dans `fulfilPaidOrder`, donc il fait partie de la livraison et non d'un
chemin particulier.

## P2-06 — disponibilité calculée sans voir les réservations

**Constat.** `product_availability` était `security_invoker` : sous RLS, un visiteur ne voit
aucune ligne de `stock_reservations`, donc `reserved_quantity = 0`. La boutique affichait plus de
stock disponible qu'il n'y en avait.

**Correction.** Nouvelle fonction `av_product_availability(p_ids)` (SECURITY DEFINER) qui renvoie
**uniquement un agrégat** (inventaire, réservé) pour les produits réellement publics. Les lignes
de réservation ne sortent jamais. La vue reste en place pour compatibilité et délègue à la
fonction ; `lib/commerce/store.ts` appelle directement la fonction.

**Vérifié en base** : vue et fonction renvoient les 9 mêmes produits ; avec une réservation de 3,
la fonction renvoie bien `reserved_quantity = 3` là où la vue en renvoyait 0.

## P2-07 — avertissements Supabase

| Avertissement | Traitement |
| --- | --- |
| `search_path` mutable (`av_normalize_customer_input`, `touch_updated_at`) | `search_path = public, pg_temp` figé sur les deux. |
| `is_admin()` exécutable par `anon` | `EXECUTE` retiré à `anon` (et à `public`), conservé pour `authenticated` — les policies d'administration ne s'appliquent qu'aux comptes connectés. |
| 12 policies réévaluant `auth.uid()` par ligne | Réécrites en `(select auth.uid())` / `(select auth.jwt())` : évaluées une fois par requête. Règles identiques, mot pour mot. |
| 5 paires d'index dupliqués (l'audit en comptait 3) | Le doublon non unique de chaque paire est supprimé : `billing_accounts_email_lower_idx`, `domain_registrations_expiry_idx`, `domain_registrations_order_id_idx`, `payment_methods_account_idx`, `payment_methods_customer_idx`. Les index uniques qui les couvrent restent. |
| Policies permissives multiples | Non traité : les fusionner change la sémantique d'accès sans test d'intrusion derrière. Documenté comme risque accepté, à traiter avec une revue externe. |

## P2-05 — limitation de débit

- L'adresse cliente est lue dans `x-vercel-forwarded-for`, sinon `x-real-ip`, sinon le **dernier**
  maillon de `x-forwarded-for`. Prendre le premier maillon permettait à un script de changer de
  compteur à chaque requête en forgeant l'en-tête. Trois cas de forge sont testés.
- `av_cart_add` appelle le compteur partagé (120 écritures/minute par panier), parce que les RPC
  panier sont publiques et appelables sans passer par les routes. Limite assumée et documentée :
  un script qui crée un panier neuf à chaque appel n'est arrêté que par la limite par adresse.

## P2-02 — deux endpoints Stripe Live

- Le code accepte plusieurs secrets de signature (`STRIPE_WEBHOOK_SECRET` séparé par des
  virgules) : pendant la bascule, l'endpoint redondant ne répond plus 400 en boucle. Testé.
- **Reste manuel** : supprimer l'endpoint `assavendo.vercel.app` dans Stripe, et ne garder que les
  sept événements réellement traités (`checkout.session.completed`,
  `checkout.session.async_payment_succeeded`, `checkout.session.expired`,
  `checkout.session.async_payment_failed`, `payment_intent.payment_failed`, `charge.refunded`,
  `charge.dispute.created`).

## P2-01 — DNA

- Sonde de catalogue : le cron quotidien mesure l'âge de la grille réellement servie et alerte
  au-delà de 72 h, ou dès qu'une synchronisation échoue. Les prix en base ne sont jamais perdus.
- **Reste manuel** : compte revendeur DNA (identifiants, IP autorisée, quota) et les 504 de la
  passerelle. Le code ne peut pas réparer un fournisseur.

## P2-03 — Node

`engines: node >= 22` dans `package.json`, et la CI utilise **Node 26**, la version du runtime
Vercel : une CI qui compile sur une autre version ne prouve pas que le build de production passe.

## P2-04 — mots de passe compromis

**Manuel** : Supabase → Authentication → Providers → Password → *Check against HaveIBeenPwned*.

## Ce qui reste manuel, en résumé

1. Stripe : supprimer l'endpoint redondant, ne garder que les sept événements du tableau ci-dessus.
2. Supabase : activer la protection HIBP.
3. DNA : état du compte revendeur, IP autorisée, quotas.
4. Fiscalité : décider des règles de TVA par pays avant d'activer `STRIPE_TAX_ENABLED`.
5. Logs : log drain externe.
6. Policies permissives multiples : revue externe.

## Vérifications

- `tsc` propre, **53/53** tests, build de production, E2E **11/11**.
- Base : requêtes de vérification ci-dessus (stock, réclamation, disponibilité, quota panier),
  toutes exécutées dans des blocs annulés — aucune donnée de production modifiée.
