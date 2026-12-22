/**
 * Ce qui doit arriver à une commande payée — en un seul endroit.
 *
 * Le webhook Stripe n'est pas le seul chemin : la page de confirmation réconcilie aussi un
 * paiement (Stripe peut être en retard, ou le webhook mal configuré). Quand les deux chemins
 * faisaient des choses différentes, un domaine acheté via la page de confirmation était
 * marqué payé **sans jamais être enregistré**. Ce module supprime cette divergence : peu
 * importe qui constate le paiement, la même suite s'exécute, et chaque étape est idempotente.
 */
import type Stripe from 'stripe';
import { alertAdmin } from '../notify/alerts';
import { createAdminClient } from '../supabase/admin';
import { autoRegisterOrderDomains, type AutoRegisterSummary } from '../domains/registration';
import { savePaymentMethodFromSession, type BillingCard } from './billing';
import { createPaidInvoice } from './renewal-invoice';
import { sendInvoiceEmail } from '../notify/email';
import { autoPlaceSupplierOrder, type AutoOrderResult } from '../suppliers/auto-order';

export interface FulfilmentSummary {
  domains: AutoRegisterSummary | null;
  billing: { saved: boolean; card?: BillingCard; reason?: string } | null;
  invoice: { invoiceId: string; pdfUrl: string | null; hostedUrl: string | null; number: string | null } | null;
  emailed: boolean;
  /** Achat chez le fournisseur. Il fait partie de la livraison, pas d'un chemin en particulier. */
  supplier?: AutoOrderResult | null;
  completedAt?: string | null;
  skipped?: string;
}

interface OrderRow {
  id: string;
  order_number: string;
  customer_email: string | null;
  customer_id: string | null;
  base_currency: string | null;
  display_currency: string | null;
  total_minor: number | null;
  display_total_minor: number | null;
  metadata: Record<string, unknown> | null;
}

/**
 * Exécute la livraison d'une commande payée. Ne lève jamais : une étape en échec est
 * enregistrée et rendue à l'appelant, les autres continuent.
 */
export async function fulfilPaidOrder(
  orderId: string,
  options: { stripe?: Stripe | null; session?: Stripe.Checkout.Session | null } = {},
): Promise<FulfilmentSummary> {
  const summary: FulfilmentSummary = { domains: null, billing: null, invoice: null, emailed: false, supplier: null };

  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return { ...summary, skipped: 'no_database' };
  }

  const { data: orderData } = await sb.from('orders').select('*').eq('id', orderId).maybeSingle();
  const order = orderData as OrderRow | null;
  if (!order) return { ...summary, skipped: 'order_missing' };

  /* 1. Le domaine payé est enregistré ici. C'est la promesse centrale : un client ne doit
        jamais payer un domaine qui n'existe pas. */
  try {
    summary.domains = await autoRegisterOrderDomains(sb, orderId);
  } catch (error) {
    console.error('Domain auto-registration failed', orderId, error instanceof Error ? error.message : 'unknown');
    await alertAdmin({
      subject: `Livraison incomplète, ${order.order_number}`,
      summary: 'Une partie de la livraison automatique a échoué (domaine, carte ou facture).',
      fields: [['Commande', order.order_number], ['Erreur', error instanceof Error ? error.message : 'unknown']],
      action: 'Vérifier la commande dans Admin › Commandes.',
      kind: 'fulfilment',
      severity: 'error',
      orderId,
    });
  }

  /* 2. La carte du renouvellement, seulement si le client l'a autorisée. */
  const session = options.session ?? null;
  if (session && options.stripe && session.metadata?.renewal_consent === '1' && session.payment_status === 'paid') {
    try {
      summary.billing = await savePaymentMethodFromSession(session, {
        stripe: options.stripe,
        consent: true,
        consentVersion: typeof session.metadata?.renewal_consent_version === 'string'
          ? session.metadata.renewal_consent_version
          : null,
      });
    } catch (error) {
      console.error('Payment method save failed', error instanceof Error ? error.message : 'unknown');
    }
  }

  /* 3. La facture, pour les commandes de domaine (les autres ont leur reçu Stripe). */
  const { data: items } = await sb.from('order_items').select('customer_input').eq('order_id', orderId);
  const isDomainOrder = (items ?? []).some((item) => Boolean(item.customer_input));

  const existingInvoice = typeof order.metadata?.invoice_id === 'string' ? order.metadata.invoice_id : null;
  if (isDomainOrder && options.stripe && !existingInvoice) {
    const stripeCustomerId = typeof session?.customer === 'string'
      ? session.customer
      : (session?.customer as Stripe.Customer | null)?.id ?? null;
    const currency = (session?.currency ?? order.base_currency ?? 'USD').toUpperCase();
    const amount = session?.amount_total ?? order.total_minor ?? order.display_total_minor ?? 0;

    if (stripeCustomerId && amount > 0) {
      const invoice = await createPaidInvoice(options.stripe, {
        customerId: stripeCustomerId,
        amountMinor: amount,
        currency,
        description: `Commande ${order.order_number}, nom de domaine`,
        metadata: { kind: 'domain_purchase', order_id: orderId, order_number: order.order_number },
        /* Le webhook et la page de confirmation peuvent livrer la même commande : la clé
           d'idempotence garantit une seule facture, même en cas de course. */
        idempotencyKey: `order_${orderId}`,
      });
      if (invoice) {
        summary.invoice = invoice;
        await sb
          .from('orders')
          .update({
            metadata: {
              ...(order.metadata ?? {}),
              invoice_id: invoice.invoiceId,
              invoice_pdf_url: invoice.pdfUrl,
              invoice_hosted_url: invoice.hostedUrl,
              invoice_number: invoice.number,
            },
          })
          .eq('id', orderId);

        /* 4. Le client reçoit le lien du PDF. Un e-mail raté n'annule ni la commande ni la
              facture : il reste consultable dans la commande. */
        if (order.customer_email) {
          const mail = await sendInvoiceEmail({
            to: order.customer_email,
            orderNumber: order.order_number,
            invoiceNumber: invoice.number,
            invoiceUrl: invoice.pdfUrl ?? invoice.hostedUrl,
            locale: 'fr',
            domainNames: (items ?? []).map((item) => String(item.customer_input ?? '')).filter(Boolean),
          });
          summary.emailed = mail.sent;
        }
      }
    }
  }

  /* 5. L'achat chez le fournisseur. Il était fait par le webhook seulement : une commande
        constatée par la page de confirmation était payée, mise en file, mais jamais achetée.
        `autoPlaceSupplierOrder` est idempotente par commande (elle relit l'état de la commande
        et ses tâches) : l'appeler ici, depuis les deux chemins, ne double aucun achat. */
  try {
    summary.supplier = await autoPlaceSupplierOrder(orderId);
  } catch (error) {
    console.error('Supplier purchase failed', orderId, error instanceof Error ? error.message : 'unknown');
    await alertAdmin({
      subject: `Achat fournisseur à reprendre, ${order.order_number}`,
      summary: 'La commande est payée mais l’achat automatique chez le fournisseur n’a pas abouti.',
      fields: [['Commande', order.order_number], ['Erreur', error instanceof Error ? error.message : 'unknown']],
      action: 'Admin › Commandes : passer la commande fournisseur à la main ou relancer.',
      kind: 'fulfilment',
      severity: 'error',
      orderId,
    });
  }

  /* 6. Une commande dont l'achat fournisseur a échoué (ou dont la tâche est encore tenue par un
        autre exécutant) ne doit **pas** être marquée livrée : `fulfilment_completed_at` sert de
        liste de reprise au cron quotidien. La marquer terminerait le suivi alors que rien n'a été
        commandé — c'était le cas avant, et l'échec était en plus invisible. */
  const supplier = summary.supplier;
  const deferred =
    supplier?.status === 'failed'
    || supplier?.status === 'manual_required'
    || (supplier?.status === 'skipped' && ['already_pending', 'claim_unavailable', 'already_manual_required'].includes(String(supplier.reason ?? '')));
  if (deferred) {
    const deferReason = String(supplier?.reason ?? supplier?.status ?? 'inconnu');
    /* Le cron repasse quotidiennement : une commande déjà signalée ne doit pas générer un
       nouvel e-mail à chaque passage. Une nouvelle tentative manuelle reste visible en base. */
    const { data: priorNotice } = await sb
      .from('order_events')
      .select('id')
      .eq('order_id', orderId)
      .eq('type', 'fulfilment_deferred')
      .limit(1)
      .maybeSingle();
    if (!priorNotice) {
      await sb.from('order_events').insert({
        order_id: orderId,
        type: 'fulfilment_deferred',
        message: `Livraison non terminée : achat fournisseur à reprendre (${deferReason}).`,
        metadata: { supplier_status: supplier?.status ?? null, reason: deferReason },
      });
      /* L'échec de paiement CJ a déjà sa propre alerte détaillée et la référence fournisseur. */
      if (deferReason !== 'supplier_payment_failed') {
        const manualRequired = supplier?.status === 'manual_required' || deferReason === 'already_manual_required';
        await alertAdmin({
          subject: `Achat fournisseur à reprendre, ${order.order_number}`,
          summary: manualRequired
            ? 'La commande est payée mais l’achat fournisseur nécessite une intervention manuelle. La clôture reste bloquée.'
            : 'La commande est payée mais l’achat chez le fournisseur n’a pas abouti. Elle reste dans la liste de reprise.',
          fields: [['Commande', order.order_number], ['Motif', deferReason]],
          action: manualRequired
            ? 'Vérifier ou régler la commande fournisseur, puis mettre à jour sa tâche dans Admin › Commandes.'
            : 'Surveiller la reprise quotidienne ; passer la commande à la main si elle échoue encore.',
          kind: 'supplier',
          severity: 'warning',
          orderId,
        }).catch(() => undefined);
      }
    }
    return summary;
  }

  /* 7. Marque la fin de la livraison. Un champ resté vide sur une commande payée est ce qui
        permet de la reprendre (cron quotidien, page de confirmation). */
  const completedAt = new Date().toISOString();
  const { error: completeError } = await sb
    .from('orders')
    .update({ fulfilment_completed_at: completedAt, updated_at: completedAt })
    .eq('id', orderId);
  if (!completeError) summary.completedAt = completedAt;

  return summary;
}
