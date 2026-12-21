# Revendre des noms de domaine avec DomainNameAPI

Ce document décrit **ce que DomainNameAPI impose**, dans son ordre, et où chaque étape vit dans
le dépôt. Il remplace l'approche « produit de catalogue » : un domaine n'est pas un article avec
une quantité et des variantes, c'est une **inscription chez un registre** avec un titulaire, une
durée, des serveurs de noms et un statut qui évolue après le paiement.

Sources (documentation publique de DNA, décembre 2026) :

- guide d'intégration : <https://www.domainnameapi.com/docs/>
- inscription : <https://www.domainnameapi.com/docs/domains/register/>
- contacts : <https://www.domainnameapi.com/docs/contacts/>
- disponibilité : <https://www.domainnameapi.com/docs/domains/availability/>
- état d'un domaine : <https://www.domainnameapi.com/docs/domains/info/>
- guide pour agents IA : <https://www.domainnameapi.com/docs/getting-started/ai-agents/>

## Les cinq étapes du panneau DNA

Le tableau de bord DNA affiche « Se lancer » avec cinq étapes. Voici ce que chacune demande
réellement, et l'état côté boutique.

| # | Étape DNA | Ce qu'elle exige | État Assavendo |
| --- | --- | --- | --- |
| 1 | Recharger l'équilibre | un solde positif, sinon l'inscription est refusée (`insufficient balance`) | **fait** par l'utilisateur |
| 2 | Configurer l'accès API | Reseller ID + clé API + adresse IP du serveur dans la liste blanche | **fait** côté Render (passerelle) ; l'IP de Vercel ne peut pas être déclarée, d'où la passerelle |
| 3 | Connecter un panneau de facturation | WHMCS, WiseCP, HostBill, Blesta… **ou son propre logiciel** | sans objet : la boutique est le logiciel. C'est l'objet de ce document |
| 4 | Enregistrer un premier domaine | formulaire du panneau | **fait** à la main par l'utilisateur. La boutique sait désormais le faire à sa place |
| 5 | Acheter un premier certificat SSL | module SSL + CSR | **non** : les SSL restent en brouillon, hors périmètre |

L'étape 3 n'est donc pas « installer WHMCS ». DNA vend des modules aux hébergeurs ; nous
n'en avons pas besoin, l'API suffit.

## Ce qui distingue un domaine d'un article de boutique

| Article | Domaine |
| --- | --- |
| prix fixe par produit/variante | prix **par nom** : un nom premium ne coûte pas le prix de son extension |
| quantité libre | **une** inscription par domaine, 1 à 10 ans, selon `registrationPeriods` de l'extension |
| livraison après paiement | inscription **chez le registre**, qui peut répondre `Active` ou `WaitingForDocument` |
| pas d'identité du client | **quatre contacts** (Registrant, Admin, Tech, Billing) avec adresse postale et téléphone |
| rien à renouveler | à renouveler avant expiration, avec relances et mode de renouvellement |
| — | e-mail du titulaire à **vérifier sous 15 jours**, sinon le domaine est suspendu |

C'est pour cela que le tunnel de commande demande désormais les coordonnées du titulaire quand
le panier contient un domaine : sans elles, le registre refuse l'inscription, et l'argent est
déjà encaissé.

## Le parcours, de bout en bout

0. **Le catalogue vient du compte.** Les extensions vendues sont celles que DNA tarife pour
   le compte (une variante par extension, créée automatiquement) ; aucune liste n'est écrite à
   la main. La **recherche** interroge une sélection de 30 extensions au plus (DNA refuse les
   lots plus grands) : cette sélection se règle dans l'admin (case « Recherche » de la grille
   des extensions). Toutes les autres extensions restent en vente et se vérifient en tapant le
   nom complet.
0b. **Pas de fiche produit.** Le nom de domaine n'est plus un article du catalogue : il n'a ni
   page produit, ni sélecteur de « modèles ». `/{locale}/product/nom-de-domaine` redirige vers
   `/{locale}/domaines`, le produit est exclu de toutes les listes (accueil, boutique, sitemap,
   `/api/catalog`) et ne sert plus qu'à porter les variantes et les prix du tunnel de commande.
1. **Recherche** — la page `/{locale}/domaines` (lien « Domaines » dans l'en-tête) pose la
   question pour **toutes les extensions vendues en un seul appel** (`bulk-search`, 10 points).
   Derrière, `POST /api/v1/domains/search` (`{domainName}`) renvoie `info.status`
   (`AVAILABLE`, `NOTAVAILABLE`, `UNSUPPORTEDTLD`…), `info.price`, `isPremium`,
   `isDocumentRequired`. 1 point de quota, réponse mise en cache 10 s, 2 appels/s maximum.
   Dans la boutique : `POST /api/domains/check` → passerelle `POST /v1/domains/search`.
2. **Prix** — **aucun prix n'est saisi à la main**. La passerelle lit `GET /api/v1/resellers/me`
   pour connaître le **groupe de prix du compte** (`resellerGroupName`) et retient la colonne
   `prices[]` correspondante, pas « Standard » par défaut : un compte remisé ne doit pas être
   facturé au tarif plein. `lib/domains/catalog.ts`
   (`syncDomainPrices`) lit `GET /api/v1/products/tlds` (gratuit, hors quota, cache 1 h côté
   passerelle), applique `DNA_MARGIN_PERCENT` via `salePriceMinor`, et écrit le résultat sur la
   variante de l'extension. Une extension que DNA ne tarife pas est désactivée : elle ne
   s'affiche pas et ne s'achète pas. Tant que la synchronisation n'a pas abouti, la page
   affiche « tarifs en cours de chargement » — jamais un prix inventé.
3. **Panier et paiement** — le nom saisi est porté par `order_items.customer_input` ; les
   coordonnées du titulaire par `orders.metadata.registrant` (validées par
   `lib/domains/contacts.ts` avant l'encaissement).
4. **Inscription — automatique.** À la réception du webhook Stripe
   (`checkout.session.completed`), `autoRegisterOrderDomains` enregistre chaque ligne porteuse
   d'un domaine. Le client n'attend pas qu'un opérateur clique. La boutique envoie
   `POST /api/v1/domains/register-with-contacts` via la passerelle, avec quatre contacts, les
   serveurs de noms de la boutique et la durée. Le solde revendeur est débité à cet instant.
5. **Après l'inscription** — la réponse n'est pas « c'est fini » :
   - `status: Active` → le domaine fonctionne, l'e-mail de confirmation part au titulaire ;
   - `WaitingForRegistration` / `WaitingForDocument` → il faut téléverser des pièces ;
   - dans tous les cas, l'e-mail du titulaire doit être vérifié sous 15 jours.
   La boutique stocke le statut, l'expiration et l'identifiant DNA dans
   `domain_registrations`, et le bouton **Rafraîchir** relit `GET /api/v1/domains/info`.
   Si le registraire refuse (solde épuisé, IP bloquée, pièces manquantes), la ligne passe en
   `failed` avec sa raison, un événement est écrit sur la commande, et le bouton
   **« Enregistrer chez DNA »** du panneau commande rejoue le même code — sans double débit
   pour un domaine déjà enregistré.

## Où vit le code

| Sujet | Fichier |
| --- | --- |
| appels DNA, jamais côté navigateur | `services/dna-gateway/server.mjs` (Render) + `lib/domains/dna.ts` (site) |
| contacts et règles du registre | `lib/domains/contacts.ts` |
| grille de prix synchronisée depuis DNA | `lib/domains/catalog.ts`, `app/api/admin/domains/prices`, `lib/domains/pricing.ts` |
| inscription d'une commande (auto + manuelle) | `lib/domains/registration.ts`, `app/api/admin/domains/registration/route.ts`, `app/api/stripe/webhook/route.ts` |
| guide client (livraison, validation, transfert) | `app/[locale]/aide/domaines/page.tsx` |
| recherche publique | `app/[locale]/domaines/page.tsx`, `components/shop/domain-search.tsx`, `app/api/domains/availability` |
| suivi des domaines vendus | `supabase/migrations/20261220140000_domain_registrations.sql` |
| saisie du titulaire | `app/[locale]/checkout/page.tsx`, `app/api/checkout/route.ts` |

## Règles de sécurité appliquées

- **La clé ne quitte jamais Render.** Le site ne détient qu'un jeton de passerelle.
- **Aucun appel payant sans argent encaissé.** La passerelle refuse `/v1/domains/register` sauf
  si `ALLOW_PAID=1` **et** `confirm: true`. Le seul appel automatique part du webhook Stripe,
  après un paiement `paid` : on n'enregistre jamais avant d'être payé.
- **Idempotence.** `domain_registrations` est unique par `domain_name` : une nouvelle tentative
  sur un domaine déjà `registered` ne rappelle pas DNA.
- **Pas de double inscription.** Un domaine déjà `registered` en base renvoie 409 avant l'appel.
- **Pas de retry aveugle.** Après un timeout, on relit l'état (`/domains/info`) au lieu de
  renvoyer une inscription.
- **On garde la corrélation.** `X-Correlation-ID` est envoyé à DNA et stocké
  (`domain_registrations.correlation_id`), avec l'identifiant DNA du domaine.
- **Pas de contact inventé.** Coordonnées incomplètes = erreur claire, pas de faux `state` ni de
  pays deviné : un contact faux suspend le domaine.

## Ce que le client lit, et ce qu'il doit faire

La page `/{locale}/aide/domaines` explique le parcours sans jargon technique :

1. chercher le nom, choisir une extension **disponible** au prix annuel affiché ;
2. payer en désignant le titulaire (nom, adresse postale, pays, téléphone) ;
3. recevoir la confirmation, puis l'enregistrement sous un jour ouvré ;
4. **valider l'e-mail du registre sous 15 jours** — sans ça, suspension ;
5. garder la main : DNS modifiables sur demande, `authCode` remis pour partir ailleurs,
   rappel avant chaque échéance.

Aucune information d'encaissement n'y figure : le client n'a pas à savoir où va l'argent,
seulement ce qu'il reçoit et quand.

## Ce qui reste à faire

1. **Vérification de l'e-mail du titulaire** : appeler `GET /api/v1/contacts/verification/check`
   et relancer `POST /api/v1/contacts/verification/request` avant l'échéance de 15 jours.
2. **Renouvellement** : `/domains/renew/check` puis `/domains/renew`, avec relances à J-30.
   Aujourd'hui un domaine acheté n'est pas renouvelé automatiquement.
3. **Téléversement des pièces** pour les extensions qui en demandent (`/domains/documents`).
4. **Diagnostic des prix** : `GET /api/admin/domains/prices?sync=1` force une synchronisation
   et renvoie la raison exacte d'un échec (passerelle endormie, IP refusée, compte suspendu,
   grille vide). C'est le premier endroit à regarder quand la page Domaines reste sans prix.
5. **Tests en environnement OTE** (`https://ote.domainresellerapi.com` + clé de test) avant la
   première inscription réelle : le solde n'y est pas débité.

## Espace client : le domaine appartient à l'acheteur

Un domaine payé doit être utilisable sans nous écrire. Une fois la commande réglée, le client
retrouve ses domaines dans **Mon compte → Mes domaines** :

- **Serveurs de noms** — il saisit les deux à treize hôtes de son hébergeur (ou ceux de la
  boutique pour utiliser la zone DNS interne). La passerelle envoie `dnssecMode: 2` : les DS
  sont retirés avant la bascule, le domaine ne devient jamais injoignable.
- **Code de transfert** — régénéré à la demande, affiché une seule fois, jamais stocké. C'est
  la preuve de propriété du client s'il veut partir ailleurs.

La propriété est vérifiée à chaque appel : la ligne `domain_registrations` doit être rattachée à
une commande dont l'utilisateur est le titulaire (`orders.customer_id`) ou l'acheteur invité avec
le même e-mail. Les messages d'erreur sont traduits pour un client (« en attente de documents »,
« entre 2 et 13 serveurs »), sans code d'API ni mention du registraire.

Routes : `GET|POST /api/account/domains` · passerelle `PUT /v1/domains/name-servers`,
`PUT /v1/domains/auth-code` → DNA `PUT /domains/dns/name-server`, `PUT /domains/auth`.

## Réglages que le client pilote lui-même

Chaque domaine actif expose quatre réglages dans **Mon compte → Mes domaines**. Ils ne coûtent
rien, ne passent jamais par Stripe, et sont appliqués chez le registraire avant d'être affichés :

| Réglage | Appel | Remarque |
| --- | --- | --- |
| Verrou de transfert | `POST /domains/lock` · `/unlock` | Un domaine vendu reste verrouillé par défaut. Un déverrouillage s'affiche immédiatement, c'est un risque assumé par le client. |
| Confidentialité WHOIS | `POST /domains/privacy` | `privacyStatus` est **obligatoire** côté API. L'interrupteur n'apparaît que si l'extension le propose (`isPrivacyAvailable` de la grille, stocké en `attributes.privacy_available`). |
| Mode de renouvellement | `POST /domains/renewal-mode` | `AutoRenew` (1) ou `AutoExpire` (2). ⚠️ `AutoRenew` débite **notre** solde sans appel de notre part : il n'engage le client que si sa facturation est ensuite assurée. |
| Code de transfert | `PUT /domains/auth` | Régénéré à la demande. Il invalide immédiatement le précédent : ne jamais le faire sans que le client l'ait demandé. |

L'état affiché vient de `GET /domains/info` (verrou, confidentialité, mode, jours restants), relu
après chaque changement. `domain_registrations.management` n'est qu'un cache d'affichage pour que
l'écran s'ouvre quand la passerelle Render dort ; il ne décide de rien.

## Cycle de vie et renouvellement

`lib/domains/lifecycle.ts` relit chaque jour l'état des domaines enregistrés, du plus proche de
l'expiration au plus lointain (30 par passage, séquentiel et espacé — le registraire plafonne à
5 requêtes par seconde). Le cron `30 3 * * *` (`/api/cron/domains`) enchaîne la grille des prix
puis ce passage ; `?job=prices` et `?job=lifecycle` permettent de les jouer séparément.

Le passage **ne renouvelle rien** : il met à jour `expires_at`, `dna_status` et le cache, et
signale ce qui expire (≤ 7 jours, ≤ 45 jours, expiré, plus actif). Un renouvellement reste un
débit chez le registraire et une facture pour le client ; il ne doit jamais partir d'une tâche de
fond sans que le paiement soit acquis.

## Visibilité côté boutique

L'écran admin du produit domaine affiche, sous la grille des prix, **les domaines vendus par
échéance** (`GET /api/admin/domains/prices` → `renewals`) : domaine, client, date d'expiration,
jours restants (en rouge sous 30 jours), mode de renouvellement. Aucun appel au registraire :
tout vient de `domain_registrations`, donc l'écran s'ouvre même si la passerelle dort.

## Renouvellement payé (carte enregistrée à l'achat)

Le client autorise le débit de sa carte pour le renouvellement **au moment de payer un domaine**.
Sans cette case cochée, le paiement est refusé : mieux vaut un panier non validé qu'un domaine
laissé sans renouvellement.

**Chaîne complète**

1. `POST /api/checkout` exige `renewalConsent: true` dès qu'une ligne est un domaine.
2. Stripe Checkout est créé avec un **client Stripe dédié à l'e-mail** (`billing_accounts`) et
   `payment_intent_data.setup_future_usage = 'off_session'`.
3. Le webhook `checkout.session.completed` enregistre le moyen de paiement
   (`payment_methods` : marque, quatre derniers chiffres, expiration — jamais le numéro) et la
   date du mandat (`billing_accounts.renewal_consent_at`), avec la version des textes acceptés.
4. `/api/cron/renewals` (5 h 45) appelle `runDomainRenewals()` : domaines en `AutoRenew` à moins
   de 14 jours, mandat + carte présents, prix de renouvellement lu dans la grille.
5. Le registre est interrogé **gratuitement** (`/domains/renew/check`) avant tout débit. Refus du
   registre = aucun euro prélevé.
6. Débit hors session (`off_session: true, confirm: true`) avec une clé d'idempotence par ligne.
7. Le domaine est renouvelé et l'échéance relue au registre — jamais calculée.

**Garde-fous**

- `RENEWALS_AUTOPILOT=1` est obligatoire pour un débit réel ; sinon le passage ne fait que
  constater (`would_charge`) et remplir le journal. C'est un frein volontaire : un déploiement
  ne doit pas pouvoir déclencher une série de prélèvements.
- `domain_renewals` est unique sur `(registration_id, term_end)` : deux exécutions simultanées ne
  peuvent pas débiter la même année. Trois tentatives au maximum par échéance.
- Carte refusée → ligne `failed`, le client garde son domaine jusqu'à l'échéance et peut régulariser ;
  le renouvellement est retenté au passage suivant.
- **Carte débitée mais registre en échec** → ligne `failed` avec l'identifiant du paiement Stripe.
  À traiter à la main : remboursement ou reprise. Cet état doit être surveillé, c'est le seul qui
  laisse le client payé sans domaine renouvelé.

**Prix et devise** — le renouvellement est facturé dans la devise de la grille (`priced_currency`,
USD chez DNA), pas dans la devise d'affichage de la commande d'origine. Le tarif appliqué est
celui du jour du renouvellement, jamais celui de l'année précédente.

**Ce que le client voit** — dans `Mon compte → Mes domaines` : la carte de renouvellement
(marque, quatre derniers chiffres, expiration), un bouton **« Gérer ma carte »** (portail Stripe,
il ajoute/remplace/supprime lui-même) et l'interrupteur de renouvellement automatique, désactivé
tant qu'aucune carte/mandat n'existe.

**Variables** : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (événements `checkout.session.completed`,
`payment_intent.payment_failed`, `charge.refunded`), `RENEWALS_AUTOPILOT=1` pour activer les débits,
`CRON_SECRET` pour `/api/cron/renewals`.

## Messages et factures du renouvellement

Trois messages, jamais deux fois pour la même échéance (`domain_notices` porte l'unicité) :

| Moment | Déclencheur | Contenu |
| --- | --- | --- |
| J-30 puis J-7 | `sendRenewalReminders()` (cron, 5 h 45) | Domaine, date, montant, carte utilisée. Le client peut arrêter ou changer de carte avant le débit. Envoyé seulement si le domaine est en `AutoRenew`. |
| Renouvellement réussi | `sendRenewalReceipt()` dans le travail de débit | Nouvelle échéance, montant débité, lien vers la facture. |
| Carte refusée | `sendRenewalFailed()` | Raison, date d'échéance, nombre de tentatives restantes, bouton « mettre à jour ma carte ». |

**Facture** — après un débit réussi, `createRenewalInvoice()` émet une facture Stripe :
`invoiceItem` → `invoice` → `finalizeInvoice` → `pay({ paid_out_of_band: true })`. L'argent a déjà
été encaissé par le `PaymentIntent` ; la facture en est le document, avec PDF et page hébergée
conservés dans `domain_renewals.invoice_pdf_url` / `invoice_hosted_url`.

Un échec de facture **n'invalide jamais** un renouvellement réussi : la ligne garde son paiement,
l'admin le voit dans l'historique.

**Où le client retrouve tout** — `Mon compte → Mes domaines` affiche le dernier renouvellement et
le lien de facture ; le bouton « Gérer ma carte » ouvre le portail Stripe.

**Cron** : `/api/cron/renewals` (`45 5 * * *`), `?job=reminders` ou `?job=renewals` pour jouer un
seul volet, `?dry=1` pour un passage sans débit, `?live=1` pour forcer un débit réel.

**Prérequis e-mail** : `RESEND_API_KEY` + `EMAIL_FROM`. Sans eux, aucun message ne part — les
lignes `domain_notices` restent `failed`/`skipped` et le cron le dit, il ne prétend rien.

## Quand le registre ne répond pas

La recherche du site vérifie jusqu'à 30 extensions en un seul appel (`bulk-search`). Ce chemin peut
tomber seul : instance de passerelle endormie, quota, IP refusée par le registraire. Avant, l'écran
affichait alors « À vérifier » partout et **plus aucun bouton d'achat** : la boutique semblait
fermée sans explication.

Aujourd'hui, dans l'ordre :

1. **lot refusé ou vide → vérification d'un seul nom** (`/v1/domains/search`) sur l'extension que le
   client a tapée. C'est celle qu'il veut acheter : elle redevient achetable immédiatement.
2. **chaque ligne « À vérifier » porte un bouton « Vérifier »** qui vérifie ce nom seul, sans
   attendre une nouvelle recherche.
3. l'écran dit clairement que la vérification est partielle et propose de relancer la recherche ;
   un résultat partiel n'est **pas** mis en cache dix minutes, pour ne pas prolonger la panne.
4. **Admin › Réglages › Noms de domaine › « Diagnostic du registraire »** interroge les trois
   chemins — catalogue, nom seul, lot — et affiche le statut HTTP et le code exact de chacun. C'est
   la ligne à transmettre au fournisseur.

Règle constante : un refus ne devient jamais `available`. Le pire résultat possible est « à
vérifier », jamais une vente d'un nom déjà pris.

## Commandes payées en mode test Stripe

Une commande payée avec la clé `sk_test_…` n'encaisse aucun argent : elle ne doit donc **pas**
consommer le solde revendeur en créant un domaine réel. La ligne de suivi est écrite en
`state = 'test'` (`domain_registrations_state_check` accepte `test`), avec le motif
`stripe_test_mode`.

Conséquences : la ligne n'entre ni dans les renouvellements, ni dans le décompte des domaines
enregistrés, ni dans la délégation DNS — l'admin la voit comme un test, le client aussi. Pour un
domaine réel, la clé Stripe doit être `sk_live_…` (Admin › Réglages › Noms de domaine affiche le
mode en cours).

## Combien rapporte un domaine

Le prix de vente suit le **tarif revendeur** de DomainNameAPI, auquel s'applique une marge en
pourcentage (`domain_margin_percent`, réglable dans Admin › Réglages › Noms de domaine, 25 % par
défaut). Le calcul est dans `lib/domains/pricing.ts` : `salePriceMinor` arrondit au `,90`
**supérieur** : le prix ne passe jamais sous `coût × (1 + marge)`, sur aucune extension.
Il n'y a plus de « coût + 1 $ » — cette règle laissait un .shop à 2,99 $ pour 1,99 $ de coût, soit
1 $ de marge pour 25 % annoncés ; il vaut 2,90 $, et 0,99 $ de coût donne 1,90 $.

**Marge à 0 % = prix brut DNA.** C'est le mode d'un achat d'essai : `salePriceMinor` renvoie
alors exactement le coût revendeur, au centime près — aucun arrondi au `,90`, aucun supplément.
Un `.design` à 58,49 $ de coût se vend 58,49 $. Chaque vente perd en revanche les frais Stripe
(2,9 % + 0,30 $) : l'écran admin l'annonce, la colonne « marge nette » passe en rouge. Remettez
la marge à 25 % après le test ; l'enregistrement du réglage relance le recalcul des prix.

**Pourquoi un pourcentage et pas « coût + 1 $ »** : les frais d'encaissement Stripe (2,9 % +
0,30 $) sont proportionnels au prix. Avec une marge fixe de 1 $, la marge devenait négative
au-delà d'environ 24 $ de prix de vente — **322 des 724 extensions se vendaient à perte**
(un .io à 45,99 $ perdait 0,63 $ par vente). Le pourcentage, lui, grandit avec le prix.

| Extension | Coût | Prix de vente | Marge nette (après Stripe) |
| --- | --- | --- | --- |
| .org | 9,99 $ | 12,90 $ | 2,24 $ |
| .com | 11,99 $ | 15,90 $ | 3,15 $ |
| .net | 13,99 $ | 17,90 $ | 3,09 $ |
| .fr | 14,99 $ | 18,90 $ | 3,06 $ |
| .co | 19,49 $ | 24,90 $ | 4,39 $ |
| .africa | 25,90 $ | 32,90 $ | 5,75 $ |
| .io | 44,99 $ | 56,90 $ | 9,96 $ |
| .shop | 1,99 $ | 2,90 $ | 0,53 $ |
| .sbs | 0,99 $ | 1,90 $ | 0,55 $ |

`netMarginMinor()` et `breakEvenPriceMinor()` sont les deux formules de référence : l'admin affiche
la colonne **Marge nette** (rouge si négative), et un test unitaire vérifie qu'aucune extension de
la grille ne se vend à perte.

**Limites à connaître** : les frais retenus sont ceux d'une carte internationale standard. Une
conversion de devise (client qui paie en TZS, compte Stripe en USD) ajoute environ 1 à 2 % ; la TVA
sur les renouvellements (`store_vat_rate`, 0 par défaut) n'est pas de la marge. Enfin, les coûts
utilisés sont ceux que DNA renvoie : à confirmer une fois sur une facture réelle du panneau
revendeur.
