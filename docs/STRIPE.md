# Configurer Stripe pour les domaines

## Pas à pas, sans jargon

Avant tout : dans l'admin, produit domaine, bouton **« Vérifier Stripe »**. Il interroge ton compte
et affiche une croix rouge là où il manque quelque chose. C'est le point de départ et la preuve
que tout est en place.

**Ce que Stripe fait ici, en deux phrases.** Il encaisse le prix du domaine au moment de l'achat,
et il garde la carte du client pour pouvoir la redébiter, un an plus tard, afin de renouveler le
domaine sans que le client ait à refaire quoi que ce soit.

1. **Récupérer les deux clés.** Stripe → *Développeurs* → *Clés API*. Copier la clé secrète
   (`sk_live_…`) et la clé publiable (`pk_live_…`). Les deux doivent commencer par `pk_live_` et
   `sk_live_` : une clé de test (`sk_test_…`) n'enregistre aucun mandat réel.
2. **Les coller dans Vercel.** Projet → *Settings* → *Environment Variables* :
   `STRIPE_SECRET_KEY` et `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`. Puis **Redeploy**.
3. **Créer le webhook.** Stripe → *Développeurs* → *Webhooks* → *Ajouter un point de terminaison*.
   URL `https://www.assavendo.store/api/stripe/webhook`, puis cocher les sept événements listés
   plus bas. Copier la clé de signature (`whsec_…`).
4. **La coller dans Vercel** sous `STRIPE_WEBHOOK_SECRET`, puis **Redeploy**.
5. **Activer le portail client.** Stripe → *Paramètres* → *Facturation* → *Portail client* :
   activer, cocher « mettre à jour le moyen de paiement » et « historique des factures ».
6. **Renseigner l'entreprise.** Stripe → *Paramètres* → *Informations sur l'entreprise* :
   c'est ce qui s'imprime sur la facture PDF du renouvellement.
7. **Vérifier Radar**, puis rejouer **« Vérifier Stripe »** : tout doit être vert, sauf
   « Débits automatiques » qui reste rouge tant que `RENEWALS_AUTOPILOT=1` n'est pas mis.

Les sections qui suivent détaillent chaque étape et les cas particuliers.

Ce que la boutique utilise de Stripe, dans l'ordre, et ce qu'il faut activer dans le tableau de
bord. Rien n'est optionnel sauf mention explicite.

## 1. Clés

| Variable | Où | Remarque |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | *Développeurs › Clés API* — clé **secrète** | La clé de test (`sk_test_…`) ne doit jamais être en production : elle encaisse des cartes fictives et n'enregistre aucun mandat réel. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | même page — clé **publiable** | Doit appartenir au même mode (test/live) que la clé secrète. |

Après bascule en live, **révoquer** l'ancienne clé de test dans Vercel (la supprimer de l'env).

## 2. Webhook

*Développeurs › Webhooks › Ajouter un point de terminaison*

- URL : `https://www.assavendo.store/api/stripe/webhook`
- Événements à cocher **explicitement** :

| Événement | Ce qu'il déclenche |
| --- | --- |
| `checkout.session.completed` | Commande payée, enregistrement du domaine, **enregistrement de la carte** pour le renouvellement |
| `checkout.session.async_payment_succeeded` | Paiement différé confirmé (certains moyens de paiement) |
| `checkout.session.expired` | Libération d'une commande en attente |
| `checkout.session.async_payment_failed` | Paiement différé échoué |
| `payment_intent.payment_failed` | Annulation de la commande en attente |
| `charge.refunded` | Remboursement enregistré |
| `charge.dispute.created` | Litige enregistré |

- Copier la **clé de signature** (`whsec_…`) dans `STRIPE_WEBHOOK_SECRET`.
- La signature est vérifiée avant tout traitement : un webhook non signé est refusé en 400.
- Les événements sont dédupliqués (`stripe_events`) : un renvoi de Stripe ne double jamais une
  commande ni une inscription.

## 3. Enregistrer la carte pour le renouvellement

C'est fait côté code (`payment_intent_data.setup_future_usage = 'off_session'`), mais deux
réglages du compte conditionnent la réussite du **débit hors session** :

1. **Radar** — vérifier qu'aucune règle ne bloque les paiements initiés par le marchand
   (*Radar › Règles*). Un blocage « payment_intent off_session » ferait échouer chaque
   renouvellement, un par un.
2. **Authentification forte (3DS / SCA)** — un débit hors session peut revenir en
   `requires_action`. Le code le classe en échec (`declined`) et le client reçoit l'e-mail
   « mettre à jour ma carte » : il ne reste jamais bloqué sans explication.

## 4. Portail client

*Paramètres › Facturation › Portail client*

- **Activer** le portail : c'est lui qui sert le bouton « Gérer ma carte ».
- Cocher *Mettre à jour le moyen de paiement* et *Historique des factures*.
- Laisser *Annuler l'abonnement* désactivé : nous ne vendons pas d'abonnement, un clic
  malencontreux n'a rien à annuler.
- Ajouter l'URL de retour `https://www.assavendo.store/fr/account` dans les domaines autorisés.
- Renseigner une **politique de confidentialité** et un **lien conditions** : Stripe refuse
  d'ouvrir le portail sans eux.

## 5. Factures

Les factures de renouvellement sont émises par Stripe en « payé hors Stripe »
(`paid_out_of_band`), parce que l'argent est déjà encaissé par le `PaymentIntent`.

- *Paramètres › Facturation › Modèles de facture* : renseigner le nom légal, l'adresse et le
  numéro de TVA de l'éditeur. C'est ce qui apparaît sur le PDF.
- *Paramètres › Informations sur l'entreprise* : nom, adresse, indicatif téléphonique.
- Les factures d'achat initial passent par Stripe Checkout ; leur réglage vit dans
  *Paramètres › Paiements › Reçus*.

## 6. Taxes (optionnel)

`STRIPE_TAX_ENABLED=true` active `automatic_tax`. Sans cette variable, aucune taxe n'est calculée
automatiquement — utile seulement si la TVA est gérée en dehors.

## 7. Remboursements et litiges

Tout remboursement créé dans Stripe remonte par `charge.refunded` et s'inscrit dans l'historique
de la commande. Un remboursement de renouvellement (carte débitée, registre en échec) se fait à
la main depuis le tableau de bord : c'est volontaire, ce cas demande une décision humaine.

## 8. Recette avant d'armer

1. Mode **test**, carte `4242 4242 4242 4242` : acheter un domaine bon marché.
2. Vérifier dans Stripe que le client porte la carte (`default_payment_method` renseigné).
3. Vérifier en base : `billing_accounts.renewal_consent_at` non nul, une ligne
   `payment_methods` avec les quatre derniers chiffres.
4. `GET /api/cron/renewals?dry=1` avec `CRON_SECRET` : les domaines proches de l'échéance
   apparaissent en `would_charge`, aucun débit chez Stripe.
5. Mode **live**, `RENEWALS_AUTOPILOT=1`, puis un vrai renouvellement sur un domaine dont
   l'échéance est proche : carte débitée, facture émise, e-mail reçu, échéance à jour.

## 9. Ce que le code attend de Stripe, et rien d'autre

- Un client Stripe par e-mail (`billing_accounts`), pas par commande.
- Une carte par défaut, attachée et réutilisable hors session.
- Des `PaymentIntent` idempotents (`renewal_<ligne>`).
- Des factures PDF lisibles par le client.

Tout le reste — marges, prix, décisions — vient de la grille DomainNameAPI, jamais de Stripe.
