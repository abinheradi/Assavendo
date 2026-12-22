/**
 * Une commande payée suit **un seul** chemin, quel que soit celui qui constate le paiement.
 *
 * Avant, le webhook Stripe et la page de confirmation faisaient chacun leur propre suite :
 * le webhook marquait payé, livrait le domaine et achetait chez le fournisseur ; la page de
 * confirmation marquait payé et livrait le domaine, mais n'achetait pas. Une commande constatée
 * par la page restait donc en attente d'un webhook qui pouvait ne jamais venir (endpoint
 * désactivé, panne, filtre). Ce module est le seul point d'entrée : il réclame la commande,
 * rattrape une livraison interrompue, puis exécute la livraison complète.
 *
 * Toutes les étapes sont idempotentes :
 *  - la réclamation du paiement est atomique en base (`av_claim_order_payment`) ;
 *  - la consommation du stock sérialise ses réservations (`for update`) ;
 *  - les liens de téléchargement, les tâches fournisseur, le coupon et la ligne de paiement sont
 *    uniques par commande ;
 *  - les e-mails ne partent pas deux fois (vérification dans `order_events`) ;
 *  - l'achat fournisseur relit l'état de la commande avant d'acheter.
 */
import type Stripe from 'stripe';
import { createAdminClient } from '../supabase/admin';
import { fulfilPaidOrder, type FulfilmentSummary } from './fulfilment';
import { markOrderPaid, type PaidSessionDetails } from './orders';
import type { AutoOrderResult } from '../suppliers/auto-order';

export interface PaidOrderOutcome {
  alreadyPaid: boolean;
  /** Une livraison précédente s'était arrêtée : elle a été reprise. */
  repaired: boolean;
  fulfilment: FulfilmentSummary | null;
  supplier: AutoOrderResult | null;
}

/**
 * Constate un paiement et exécute la livraison complète.
 *
 * Ne lève pas pour une étape de livraison en échec : chaque étape journalise et alerte, la
 * commande reste consultable et reprenable. Lève seulement si la commande est introuvable.
 */
export async function processPaidOrder(
  orderId: string,
  details: PaidSessionDetails,
  options: { stripe?: Stripe | null; session?: Stripe.Checkout.Session | null } = {},
): Promise<PaidOrderOutcome> {
  const sb = createAdminClient();
  const { data: before, error } = await sb
    .from('orders')
    .select('id, payment_status, fulfilment_completed_at')
    .eq('id', orderId)
    .maybeSingle();
  if (error || !before) throw new Error('Order not found');

  const paid = await markOrderPaid(orderId, details);

  /* Le perdant de la réclamation reprend une livraison restée inachevée : sans cela, une
     interruption entre « payé » et « livré » laissait la commande incomplète pour toujours. */
  let repaired = false;
  if (paid.alreadyPaid && !before.fulfilment_completed_at) {
    repaired = true;
    try {
      await markOrderPaid(orderId, details, { repair: true });
    } catch (repairError) {
      console.error('Paid order repair failed', orderId, repairError instanceof Error ? repairError.message : 'unknown');
    }
  }

  let fulfilment: FulfilmentSummary | null = null;
  try {
    fulfilment = await fulfilPaidOrder(orderId, { stripe: options.stripe, session: options.session });
  } catch (fulfilError) {
    console.error('Paid order fulfilment failed', orderId, fulfilError instanceof Error ? fulfilError.message : 'unknown');
  }

  return {
    alreadyPaid: paid.alreadyPaid,
    repaired,
    fulfilment,
    supplier: fulfilment?.supplier ?? null,
  };
}
