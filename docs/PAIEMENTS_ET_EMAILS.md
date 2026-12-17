# Paiements, webhooks et e-mails

## 1. Confirmation d'un paiement

Deux chemins convergent sur le même état de commande :

1. **Webhook Stripe** — `POST /api/stripe/webhook` (source de vérité, instantané).
2. **Réconciliation à la lecture** — la page de confirmation (`/api/orders/session`) interroge Stripe avec l'identifiant de session ; si la session est `paid` et que la commande ne l'est pas encore, elle est marquée payée immédiatement (`markOrderPaid`, idempotent).

Le second chemin existe parce qu'un webhook peut être absent, mal configuré ou retardé : sans lui, une commande réellement payée restait « en attente » indéfiniment.

### Configurer le webhook (Stripe)

| Champ | Valeur |
| --- | --- |
| URL du point de terminaison | `https://assavendo-pearl.vercel.app/api/stripe/webhook` |
| Événements | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`, `charge.dispute.created` |
| Signature | copier la clé (`whsec_…`) dans la variable Vercel **`STRIPE_WEBHOOK_SECRET`** |

Tant que le webhook n'est pas créé, `stripe_events` reste vide et chaque confirmation dépend de la réconciliation à la lecture (la commande est bien marquée payée, mais seulement quand quelqu'un ouvre la page).

Diagnostic : **Console → Commandes → Diagnostic des paiements** (25 dernières tentatives, configuration Stripe, URL attendue du webhook).

## 2. E-mails transactionnels

Actuellement, l'e-mail de confirmation de paiement part à condition d'être configuré. Sans configuration, le site **ne prétend pas** avoir envoyé un e-mail : la page de commande affiche « Confirmation par e-mail non envoyée : service e-mail non configuré » et un événement `email_skipped` est enregistré dans l'historique de la commande.

Variables à ajouter dans Vercel (Production) :

| Variable | Exemple | Rôle |
| --- | --- | --- |
| `RESEND_API_KEY` | `re_…` | Clé API Resend |
| `EMAIL_FROM` | `Assavendo <commandes@assavendo.com>` | Expéditeur (domaine vérifié dans Resend) |
| `EMAIL_REPLY_TO` | `support@assavendo.com` | Facultatif |

Le domaine d'envoi doit être vérifié chez le fournisseur, sinon l'API refuse l'envoi (l'événement `email_skipped` en indique alors la raison exacte).

## 3. Bon à savoir

- Une commande peut être marquée `delivered` avec un paiement `pending` — c'est un état incohérent ; la réconciliation le corrige dès que la page de confirmation est ouverte.
- Les commandes physiques n'affichent pas de section « Téléchargements » : elles affichent l'état de livraison et le suivi.
