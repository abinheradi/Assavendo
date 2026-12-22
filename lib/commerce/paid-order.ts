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
  /**
   * Résultat de la prise de bail :
   *  - `done` : la livraison a été exécutée (ou était déjà terminée) ;
   *  - `in_progress` : un autre exécutant la détient, on n'entre pas en concurrence ;
   *  - `lease_unavailable` : la base a refusé le bail, rien n'a été exécuté ;
   *  - `amount_mismatch` : le montant encaissé ne correspond pas à la commande, rien n'est livré.
   */
  delivery: 'done' | 'in_progress' | 'lease_unavailable' | 'already_complete' | 'amount_mismatch';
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

  /* Paiement incohérent : l'incident est déjà journalisé et l'exploitant alerté. On ne prend ni
     bail ni livraison — la commande reste non payée tant qu'un humain n'a pas tranché. */
  if (paid.amountMismatch) {
    return { alreadyPaid: false, repaired: false, fulfilment: null, supplier: null, delivery: 'amount_mismatch' };
  }

  /* Une commande déjà livrée n'a rien à reprendre : on s'arrête là sans prendre de bail. */
  if (before.fulfilment_completed_at) {
    return { alreadyPaid: paid.alreadyPaid, repaired: false, fulfilment: null, supplier: null, delivery: 'already_complete' };
  }

  /* Le bail de livraison. `fulfilment_completed_at` dit « c'est fini », il ne dit pas « quelqu'un
     travaille en ce moment » : sans bail, deux appels simultanés (webhook + page de confirmation,
     ou deux événements Stripe) exécutaient la même suite d'effets externes — deux e-mails, deux
     achats fournisseur. Le perdant du bail sort immédiatement, sans bruit. */
  const { data: leaseRaw, error: leaseError } = await sb.rpc('av_claim_order_fulfilment', {
    p_order: orderId,
    p_lease_seconds: 600,
  });
  if (leaseError) {
    console.error('Fulfilment lease failed', orderId, leaseError.message);
    return { alreadyPaid: paid.alreadyPaid, repaired: false, fulfilment: null, supplier: null, delivery: 'lease_unavailable' };
  }
  const lease = (leaseRaw ?? {}) as { claimed?: boolean; owner?: string };
  if (lease.claimed !== true || !lease.owner) {
    /* La RPC peut refuser parce qu'une autre exécution vient de terminer entre la lecture
       initiale et la réclamation. Relire l'état distingue « déjà terminé » de « bail occupé ». */
    const { data: latest, error: latestError } = await sb
      .from('orders')
      .select('fulfilment_completed_at')
      .eq('id', orderId)
      .maybeSingle();
    if (latestError) {
      return { alreadyPaid: paid.alreadyPaid, repaired: false, fulfilment: null, supplier: null, delivery: 'lease_unavailable' };
    }
    if (latest?.fulfilment_completed_at) {
      return { alreadyPaid: paid.alreadyPaid, repaired: false, fulfilment: null, supplier: null, delivery: 'already_complete' };
    }
    return { alreadyPaid: paid.alreadyPaid, repaired: false, fulfilment: null, supplier: null, delivery: 'in_progress' };
  }

  let repaired = false;
  let fulfilment: FulfilmentSummary | null = null;
  try {
    /* Relecture sous le bail : même si un état a changé entre la première lecture et la
       réclamation, aucun effet externe ne repart après une clôture déjà enregistrée. */
    const { data: afterClaim, error: afterClaimError } = await sb
      .from('orders')
      .select('fulfilment_completed_at')
      .eq('id', orderId)
      .maybeSingle();
    if (afterClaimError || !afterClaim) {
      return { alreadyPaid: paid.alreadyPaid, repaired: false, fulfilment: null, supplier: null, delivery: 'lease_unavailable' };
    }
    if (afterClaim.fulfilment_completed_at) {
      return { alreadyPaid: paid.alreadyPaid, repaired: false, fulfilment: null, supplier: null, delivery: 'already_complete' };
    }

    /* Le perdant de la réclamation du paiement répare les réservations restées en attente ; la
       réparation se fait sous le bail, donc elle ne court-circuite jamais une livraison en cours. */
    if (paid.alreadyPaid) {
      repaired = true;
      try {
        await markOrderPaid(orderId, details, { repair: true });
      } catch (repairError) {
        console.error('Paid order repair failed', orderId, repairError instanceof Error ? repairError.message : 'unknown');
      }
    }

    try {
      fulfilment = await fulfilPaidOrder(orderId, { stripe: options.stripe, session: options.session });
    } catch (fulfilError) {
      console.error('Paid order fulfilment failed', orderId, fulfilError instanceof Error ? fulfilError.message : 'unknown');
    }
  } finally {
    /* Toujours rendre le bail : une livraison interrompue doit pouvoir être reprise tout de
       suite (page de confirmation, cron), pas après l'expiration du bail. */
    const { error: releaseError } = await sb.rpc('av_release_order_fulfilment', { p_order: orderId, p_owner: lease.owner });
    if (releaseError) console.error('Fulfilment lease release failed', orderId, releaseError.message);
  }

  return {
    alreadyPaid: paid.alreadyPaid,
    repaired,
    fulfilment,
    supplier: fulfilment?.supplier ?? null,
    delivery: 'done',
  };
}
