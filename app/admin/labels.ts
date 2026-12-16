import type { AdminLang } from './i18n';
import { titleCase } from './types';

/**
 * French labels for every status/type token used across the admin
 * (product, order, payment, fulfilment, message, supplier, zone and tax
 * values). Unknown tokens fall back to titleCase, so new enum values are
 * never rendered blank.
 */
const FR_LABELS: Record<string, string> = {
  /* Product statuses */
  draft: 'Brouillon',
  pending_review: 'À vérifier',
  published: 'Publié',
  suspended: 'Suspendu',
  archived: 'Archivé',

  /* Product types */
  physical: 'Physique',
  service: 'Service',
  digital: 'Numérique',
  subscription: 'Abonnement',
  booking: 'Réservation',
  digital_download: 'Téléchargement numérique',
  digital_license: 'Licence numérique',
  digital_subscription: 'Abonnement numérique',
  web_service: 'Service web',
  physical_dropship: 'Produit physique (dropship)',
  bundle: 'Pack',

  /* Order / payment / shipping statuses */
  pending: 'En attente',
  paid: 'Payée',
  processing: 'En préparation',
  shipped: 'Expédiée',
  delivered: 'Livrée',
  cancelled: 'Annulée',
  refunded: 'Remboursée',
  failed: 'Échouée',
  partial_refund: 'Remboursement partiel',
  disputed: 'Contestée',

  /* Fulfilment */
  unfulfilled: 'Non préparée',
  partial: 'Partielle',
  fulfilled: 'Préparée',

  /* Messages */
  new: 'Nouveau',
  read: 'Lu',
  answered: 'Répondu',

  /* Suppliers / zones / coupons / launch state */
  active: 'Actif',
  inactive: 'Inactif',
  paused: 'En pause',
  live: 'En ligne',
  accepted: 'Acceptée',
  submitted: 'Soumise',

  /* Tax classes (digital/service share the product-type labels above) */
  standard: 'Standard',
  reduced: 'Réduite',
  zero: 'Zéro',
  exempt: 'Exonérée',
};

/** Localized replacement for titleCase: FR dictionary, English title case. */
export function statusLabel(value: string | null | undefined, lang: AdminLang): string {
  const s = String(value ?? '').trim();
  if (!s) return '—';
  if (lang === 'fr') return FR_LABELS[s] ?? titleCase(s);
  return titleCase(s);
}
