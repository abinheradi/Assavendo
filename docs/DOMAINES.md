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

1. **Recherche** — la page `/{locale}/domaines` (lien « Domaines » dans l'en-tête) pose la
   question pour **toutes les extensions vendues en un seul appel** (`bulk-search`, 10 points).
   Derrière, `POST /api/v1/domains/search` (`{domainName}`) renvoie `info.status`
   (`AVAILABLE`, `NOTAVAILABLE`, `UNSUPPORTEDTLD`…), `info.price`, `isPremium`,
   `isDocumentRequired`. 1 point de quota, réponse mise en cache 10 s, 2 appels/s maximum.
   Dans la boutique : `POST /api/domains/check` → passerelle `POST /v1/domains/search`.
2. **Prix** — la liste des extensions vient de `GET /api/v1/products/tlds` (gratuit, hors quota,
   cache 1 h côté passerelle). `info.price` d'une recherche est le prix de vente pour **la plus
   courte période** de l'extension : il fait foi pour ce nom-là.
3. **Panier et paiement** — le nom saisi est porté par `order_items.customer_input` ; les
   coordonnées du titulaire par `orders.metadata.registrant` (validées par
   `lib/domains/contacts.ts` avant l'encaissement).
4. **Inscription** — l'admin ouvre la commande et clique **« Enregistrer chez DNA »**
   (`app/api/admin/domains/registration`). La boutique envoie
   `POST /api/v1/domains/register-with-contacts` via la passerelle, avec quatre contacts, les
   serveurs de noms de la boutique et la durée. Le solde revendeur est débité à cet instant.
5. **Après l'inscription** — la réponse n'est pas « c'est fini » :
   - `status: Active` → le domaine fonctionne, l'e-mail de confirmation part au titulaire ;
   - `WaitingForRegistration` / `WaitingForDocument` → il faut téléverser des pièces ;
   - dans tous les cas, l'e-mail du titulaire doit être vérifié sous 15 jours.
   La boutique stocke le statut, l'expiration et l'identifiant DNA dans
   `domain_registrations`, et le bouton **Rafraîchir** relit `GET /api/v1/domains/info`.

## Où vit le code

| Sujet | Fichier |
| --- | --- |
| appels DNA, jamais côté navigateur | `services/dna-gateway/server.mjs` (Render) + `lib/domains/dna.ts` (site) |
| contacts et règles du registre | `lib/domains/contacts.ts` |
| prix issus de la liste DNA | `app/api/admin/domains/prices`, `lib/domains/pricing.ts` |
| inscription d'une commande | `app/api/admin/domains/registration/route.ts` |
| recherche publique | `app/[locale]/domaines/page.tsx`, `components/shop/domain-search.tsx`, `app/api/domains/availability` |
| suivi des domaines vendus | `supabase/migrations/20261220140000_domain_registrations.sql` |
| saisie du titulaire | `app/[locale]/checkout/page.tsx`, `app/api/checkout/route.ts` |

## Règles de sécurité appliquées

- **La clé ne quitte jamais Render.** Le site ne détient qu'un jeton de passerelle.
- **Aucun appel payant automatique.** La passerelle refuse `/v1/domains/register` sauf si
  `ALLOW_PAID=1` **et** `confirm: true` ; l'admin confirme dans une boîte de dialogue.
- **Pas de double inscription.** Un domaine déjà `registered` en base renvoie 409 avant l'appel.
- **Pas de retry aveugle.** Après un timeout, on relit l'état (`/domains/info`) au lieu de
  renvoyer une inscription.
- **On garde la corrélation.** `X-Correlation-ID` est envoyé à DNA et stocké
  (`domain_registrations.correlation_id`), avec l'identifiant DNA du domaine.
- **Pas de contact inventé.** Coordonnées incomplètes = erreur claire, pas de faux `state` ni de
  pays deviné : un contact faux suspend le domaine.

## Ce qui reste à faire

1. **Déclencher l'inscription après paiement** (webhook Stripe) au lieu d'un clic admin. À faire
   seulement quand le parcours manuel aura tourné quelques fois sans erreur.
2. **Vérification de l'e-mail du titulaire** : appeler `GET /api/v1/contacts/verification/check`
   et relancer `POST /api/v1/contacts/verification/request` avant l'échéance de 15 jours.
3. **Renouvellement** : `/domains/renew/check` puis `/domains/renew`, avec relances à J-30.
   Aujourd'hui un domaine acheté n'est pas renouvelé automatiquement.
4. **Téléversement des pièces** pour les extensions qui en demandent (`/domains/documents`).
5. **Tests en environnement OTE** (`https://ote.domainresellerapi.com` + clé de test) avant la
   première inscription réelle : le solde n'y est pas débité.
