/**
 * Traduction des états et du journal d'une commande, côté client.
 *
 * Les statuts sont stockés en anglais technique (`unfulfilled`, `partially_refunded`…) et le
 * journal contient des messages internes — messages du registraire, identifiants Stripe. Un
 * acheteur ne doit voir ni l'un ni l'autre : il lit « payée », « en préparation », « paiement
 * confirmé ». Ce fichier est la seule source de ces libellés, pour que la page de confirmation,
 * le suivi et le compte client ne divergent jamais.
 */
import type { Locale } from '../i18n';

type Copy = Record<Locale, string>;

const ORDER_STATUS: Record<string, Copy> = {
  pending: { fr: 'en attente', en: 'pending' },
  awaiting_payment: { fr: 'en attente du paiement', en: 'awaiting payment' },
  paid: { fr: 'payée', en: 'paid' },
  processing: { fr: 'en préparation', en: 'processing' },
  completed: { fr: 'terminée', en: 'completed' },
  cancelled: { fr: 'annulée', en: 'cancelled' },
  refunded: { fr: 'remboursée', en: 'refunded' },
  partially_refunded: { fr: 'partiellement remboursée', en: 'partially refunded' },
  failed: { fr: 'échouée', en: 'failed' },
  on_hold: { fr: 'en pause', en: 'on hold' },
};

const PAYMENT_STATUS: Record<string, Copy> = {
  pending: { fr: 'en attente', en: 'pending' },
  authorized: { fr: 'autorisé', en: 'authorised' },
  paid: { fr: 'payé', en: 'paid' },
  failed: { fr: 'échoué', en: 'failed' },
  refunded: { fr: 'remboursé', en: 'refunded' },
  partially_refunded: { fr: 'partiellement remboursé', en: 'partially refunded' },
  cancelled: { fr: 'annulé', en: 'cancelled' },
  disputed: { fr: 'contesté', en: 'disputed' },
};

const FULFILLMENT_STATUS: Record<string, Copy> = {
  unfulfilled: { fr: 'à préparer', en: 'to prepare' },
  partial: { fr: 'partiellement préparée', en: 'partially fulfilled' },
  fulfilled: { fr: 'préparée', en: 'fulfilled' },
  shipped: { fr: 'expédiée', en: 'shipped' },
  delivered: { fr: 'livrée', en: 'delivered' },
  cancelled: { fr: 'annulée', en: 'cancelled' },
  returned: { fr: 'retournée', en: 'returned' },
};

/**
 * Journal : seuls ces types sont montrés au client — et jamais le message stocké, qui peut
 * contenir une réponse du registraire ou un identifiant interne.
 */
export const PUBLIC_EVENT_TYPES = [
  'created',
  'checkout_consent',
  'paid',
  'payment_received',
  'email_sent',
  'email_skipped',
  'domain_registered',
  'domain_registration_pending',
  'domain_registration_failed',
  'customer_resolution_requested',
  'refunded',
  'cancelled',
  'shipped',
  'delivered',
] as const;

const EVENT_COPY: Record<string, Copy> = {
  created: { fr: 'Commande créée, en attente du paiement.', en: 'Order created, awaiting payment.' },
  checkout_consent: { fr: 'Conditions de vente acceptées.', en: 'Terms of sale accepted.' },
  paid: { fr: 'Paiement confirmé.', en: 'Payment confirmed.' },
  payment_received: { fr: 'Paiement reçu.', en: 'Payment received.' },
  email_sent: { fr: 'Confirmation envoyée par e-mail.', en: 'Confirmation e-mail sent.' },
  email_skipped: {
    fr: 'Confirmation par e-mail non envoyée : service e-mail non configuré.',
    en: 'Confirmation e-mail not sent: e-mail service not configured.',
  },
  domain_registered: { fr: 'Nom de domaine enregistré à votre nom.', en: 'Domain name registered in your name.' },
  domain_registration_pending: { fr: 'Enregistrement du domaine en cours.', en: 'Domain registration in progress.' },
  domain_registration_failed: {
    fr: 'Vérification technique en cours sur votre commande.',
    en: 'A technical check is running on your order.',
  },
  customer_resolution_requested: {
    fr: 'Votre demande a été transmise à notre équipe.',
    en: 'Your request reached our team.',
  },
  refunded: { fr: 'Remboursement effectué.', en: 'Refund issued.' },
  cancelled: { fr: 'Commande annulée.', en: 'Order cancelled.' },
  shipped: { fr: 'Colis expédié.', en: 'Parcel shipped.' },
  delivered: { fr: 'Colis livré.', en: 'Parcel delivered.' },
};

/* Un état inconnu (nouveau statut ajouté en base, faute de frappe) ne doit jamais s'afficher
   en anglais technique : on rend un libellé neutre, jamais la valeur brute. */
const NEUTRAL: Copy = { fr: 'en cours', en: 'in progress' };

function pick(map: Record<string, Copy>, value: string | null | undefined, locale: Locale): string {
  if (!value) return '—';
  return map[value]?.[locale] ?? NEUTRAL[locale];
}

export function orderStatusLabel(value: string | null | undefined, locale: Locale): string {
  return pick(ORDER_STATUS, value, locale);
}

export function paymentStatusLabel(value: string | null | undefined, locale: Locale): string {
  return pick(PAYMENT_STATUS, value, locale);
}

export function fulfillmentStatusLabel(value: string | null | undefined, locale: Locale): string {
  return pick(FULFILLMENT_STATUS, value, locale);
}

/** Libellé d'un événement public, ou `null` si le type n'est pas destiné au client. */
export function publicEventLabel(type: string, locale: Locale): string | null {
  return EVENT_COPY[type]?.[locale] ?? null;
}

/** Filtre le journal côté client : type connu seulement, aucun message interne. */
export function publicEvents<T extends { type: string }>(events: T[]): T[] {
  const allowed = new Set<string>(PUBLIC_EVENT_TYPES);
  return events.filter((event) => allowed.has(event.type));
}
