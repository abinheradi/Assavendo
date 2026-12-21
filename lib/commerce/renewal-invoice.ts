/**
 * Facture d'un renouvellement.
 *
 * L'argent est déjà encaissé par le débit hors session. Ce module ne fait qu'émettre le
 * document : Stripe produit un PDF et une page hébergée, nous gardons les deux liens. Une
 * facture émise « payée hors Stripe » est le geste correct — le paiement existe, il est
 * simplement enregistré par nous, pas par une session de paiement.
 *
 * Ne lève jamais : une facture manquante ne doit pas invalider un renouvellement réussi.
 */
import Stripe from 'stripe';

export interface RenewalInvoice {
  invoiceId: string;
  pdfUrl: string | null;
  hostedUrl: string | null;
  number: string | null;
}

export async function createRenewalInvoice(
  stripe: Stripe,
  input: {
    customerId: string;
    amountMinor: number;
    currency: string;
    domain: string;
    termEnd: string;
    paymentIntentId: string;
    locale: 'fr' | 'en';
  },
): Promise<RenewalInvoice | null> {
  if (input.amountMinor <= 0) return null;
  const description = input.locale === 'fr'
    ? `Renouvellement du domaine ${input.domain} — échéance ${input.termEnd}`
    : `Renewal of ${input.domain} — term ending ${input.termEnd}`;

  try {
    await stripe.invoiceItems.create({
      customer: input.customerId,
      amount: input.amountMinor,
      currency: input.currency.toLowerCase(),
      description,
      metadata: { kind: 'domain_renewal', domain: input.domain },
    });

    const draft = await stripe.invoices.create({
      customer: input.customerId,
      auto_advance: false,
      collection_method: 'charge_automatically',
      description,
      metadata: {
        kind: 'domain_renewal',
        domain: input.domain,
        term_end: input.termEnd,
        payment_intent: input.paymentIntentId,
      },
    });

    const finalized = await stripe.invoices.finalizeInvoice(draft.id, { auto_advance: false });

    /* Le débit a déjà eu lieu : on ne redemande rien à la carte, on enregistre le paiement. */
    const paid = await stripe.invoices.pay(finalized.id, { paid_out_of_band: true });

    return {
      invoiceId: paid.id,
      pdfUrl: paid.invoice_pdf ?? null,
      hostedUrl: paid.hosted_invoice_url ?? null,
      number: paid.number ?? null,
    };
  } catch (error) {
    console.error('Renewal invoice failed', input.domain, error instanceof Error ? error.message : 'unknown');
    return null;
  }
}
