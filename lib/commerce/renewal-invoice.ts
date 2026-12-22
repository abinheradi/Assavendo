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

/**
 * Facture « déjà payée » : le document d'un encaissement qui a eu lieu par un autre chemin
 * (achat via Checkout, ou débit hors session). Stripe fournit le PDF et la page hébergée.
 */
export async function createPaidInvoice(
  stripe: Stripe,
  input: {
    customerId: string;
    amountMinor: number;
    currency: string;
    description: string;
    metadata?: Record<string, string>;
    /** Ligne supplémentaire (TVA) ajoutée sur la même facture. */
    extraLine?: { amountMinor: number; description: string } | null;
    /**
     * Clé d'idempotence stable (commande, renouvellement). Le webhook et la page de
     * confirmation livrent la même commande en parallèle : sans elle, deux factures étaient
     * créées pour un seul paiement, et la seconde échouait sur « Invoice is already paid ».
     */
    idempotencyKey?: string | null;
  },
): Promise<RenewalInvoice | null> {
  if (input.amountMinor <= 0) return null;
  const key = (input.idempotencyKey ?? '').trim().replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 120);
  const idem = (suffix: string) => (key ? { idempotencyKey: `invoice_${key}_${suffix}` } : undefined);
  try {
    await stripe.invoiceItems.create({
      customer: input.customerId,
      amount: input.amountMinor,
      currency: input.currency.toLowerCase(),
      description: input.description,
      metadata: input.metadata ?? {},
    }, idem('item'));
    if (input.extraLine && input.extraLine.amountMinor > 0) {
      await stripe.invoiceItems.create({
        customer: input.customerId,
        amount: input.extraLine.amountMinor,
        currency: input.currency.toLowerCase(),
        description: input.extraLine.description,
        metadata: input.metadata ?? {},
      }, idem('tax'));
    }

    const draft = await stripe.invoices.create({
      customer: input.customerId,
      auto_advance: false,
      collection_method: 'charge_automatically',
      description: input.description,
      metadata: input.metadata ?? {},
    }, idem('draft'));

    if (draft.status === 'paid') {
      return {
        invoiceId: draft.id,
        pdfUrl: draft.invoice_pdf ?? null,
        hostedUrl: draft.hosted_invoice_url ?? null,
        number: draft.number ?? null,
      };
    }

    const finalized = draft.status === 'draft'
      ? await stripe.invoices.finalizeInvoice(draft.id, { auto_advance: false }, idem('finalize'))
      : draft;

    if (finalized.status === 'paid') {
      return {
        invoiceId: finalized.id,
        pdfUrl: finalized.invoice_pdf ?? null,
        hostedUrl: finalized.hosted_invoice_url ?? null,
        number: finalized.number ?? null,
      };
    }

    /* Le débit a déjà eu lieu : on ne redemande rien à la carte, on enregistre le paiement. */
    const paid = await stripe.invoices.pay(finalized.id, { paid_out_of_band: true }, idem('pay'));

    return {
      invoiceId: paid.id,
      pdfUrl: paid.invoice_pdf ?? null,
      hostedUrl: paid.hosted_invoice_url ?? null,
      number: paid.number ?? null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown';
    /* Une facture déjà payée n'est pas un échec : on relit la facture et on renvoie ses liens. */
    if (/already paid/i.test(message)) {
      const candidate = (error as { raw?: { param?: string }; param?: string }).raw?.param
        ?? (error as { param?: string }).param
        ?? (message.match(/\bin_[A-Za-z0-9]+/)?.[0] ?? '');
      try {
        if (!candidate.startsWith('in_')) throw new Error('no invoice id');
        const existing = await stripe.invoices.retrieve(candidate);
        if (existing?.id) {
          return {
            invoiceId: existing.id,
            pdfUrl: existing.invoice_pdf ?? null,
            hostedUrl: existing.hosted_invoice_url ?? null,
            number: existing.number ?? null,
          };
        }
      } catch {
        /* on retombe sur le journal ci-dessous */
      }
    }
    console.error('Invoice creation failed', input.description, message);
    return null;
  }
}

export async function createRenewalInvoice(
  stripe: Stripe,
  input: {
    customerId: string;
    amountMinor: number;
    /** Part de TVA incluse dans `amountMinor`, pour que la facture la nomme au lieu de la noyer. */
    taxMinor?: number;
    currency: string;
    domain: string;
    termEnd: string;
    paymentIntentId: string;
    locale: 'fr' | 'en';
  },
): Promise<RenewalInvoice | null> {
  /* Un renouvellement taxé doit le dire : la ligne porte le net, une seconde ligne porte la TVA,
     et la facture affiche le total réellement débité. Sans cela, la comptabilité voyait un
     montant global sans ventilation. */
  const hasTax = Number(input.taxMinor ?? 0) > 0;
  const netMinor = hasTax ? input.amountMinor - Number(input.taxMinor) : input.amountMinor;
  const description = input.locale === 'fr'
    ? `Renouvellement du domaine ${input.domain}, échéance ${input.termEnd}`
    : `Renewal of ${input.domain}, term ending ${input.termEnd}`;
  const taxLabel = input.locale === 'fr' ? 'TVA' : 'VAT';
  return createPaidInvoice(stripe, {
    customerId: input.customerId,
    amountMinor: netMinor,
    currency: input.currency,
    description,
    extraLine: hasTax
      ? { amountMinor: Number(input.taxMinor), description: `${taxLabel}, ${description}` }
      : null,
    metadata: {
      kind: 'domain_renewal',
      domain: input.domain,
      term_end: input.termEnd,
      payment_intent: input.paymentIntentId,
    },
    idempotencyKey: `renewal_${input.paymentIntentId}`,
  });
}
