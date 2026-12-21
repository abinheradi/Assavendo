/**
 * Renouvellement payé des domaines.
 *
 * Le client a autorisé, à l'achat, le débit de sa carte pour renouveler son domaine. Ce module
 * exécute cette promesse — et rien de plus :
 *
 * 1. il ne touche qu'aux domaines en `AutoRenew` (le client peut couper à tout moment) ;
 * 2. il vérifie d'abord, gratuitement, que le registre acceptera le renouvellement, **avant**
 *    de débiter la carte : on ne prend pas l'argent d'un renouvellement impossible ;
 * 3. une ligne par domaine et par échéance (`domain_renewals`) : deux exécutions simultanées ne
 *    peuvent pas débiter deux fois la même année ;
 * 4. chaque débit porte une clé d'idempotence Stripe, et chaque renouvellement est rejouable.
 *
 * Un domaine qui échoue n'empêche pas les autres : l'erreur est écrite, visible, et retentée
 * au prochain passage.
 */
import Stripe from 'stripe';
import { alertAdmin } from '../notify/alerts';
import { createAdminClient } from '../supabase/admin';
import { renewalBillingForEmail, stripeClient } from '../commerce/billing';
import { fetchDomainInfo, renewDomain } from './dna';
import { createRenewalInvoice } from '../commerce/renewal-invoice';
import { sendRenewalFailed, sendRenewalReceipt, sendRenewalReminder } from './notices';

export interface RenewalAttempt {
  domain: string;
  outcome: 'paid' | 'declined' | 'skipped' | 'failed' | 'would_charge';
  amountMinor?: number | null;
  currency?: string | null;
  reason?: string;
  expiresAt?: string | null;
}

export interface RenewalSummary {
  checked: number;
  paid: number;
  declined: number;
  skipped: number;
  failed: number;
  live: boolean;
  attempts: RenewalAttempt[];
}

interface RegistrationRow {
  id: string;
  domain_name: string;
  tld: string | null;
  expires_at: string | null;
  management: Record<string, unknown> | null;
  order_id: string | null;
  orders: { order_number: string | null; customer_email: string | null; customer_id: string | null } | null;
}

interface VariantPrice {
  renewalMinor: number | null;
  currency: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function dayKey(value: string): string {
  return new Date(value).toISOString().slice(0, 10);
}

/** Le prix de vente du renouvellement, lu dans la grille — jamais dans la commande d'origine. */
async function renewalPrices(sb: ReturnType<typeof createAdminClient>): Promise<Map<string, VariantPrice>> {
  const map = new Map<string, VariantPrice>();
  const { data: product } = await sb
    .from('products')
    .select('id,base_currency')
    .eq('slug', 'nom-de-domaine')
    .maybeSingle();
  if (!product) return map;
  const { data: variants } = await sb
    .from('product_variants')
    .select('name_en,attributes')
    .eq('product_id', product.id)
    .eq('active', true);
  for (const variant of variants ?? []) {
    const attributes = (variant.attributes ?? {}) as Record<string, unknown>;
    const tld = String(attributes.tld ?? variant.name_en ?? '').toLowerCase();
    const renewal = Number(attributes.renewal_minor);
    if (!tld) continue;
    map.set(tld, {
      renewalMinor: Number.isFinite(renewal) && renewal > 0 ? Math.round(renewal) : null,
      currency: String(attributes.priced_currency ?? product.base_currency ?? 'USD').toUpperCase(),
    });
  }
  return map;
}

/** Taux de TVA des renouvellements, réglé dans Admin › Réglages (0 = aucune TVA). */
async function loadVatRate(sb: ReturnType<typeof createAdminClient>): Promise<number> {
  try {
    const { data } = await sb.from('store_settings').select('value').eq('key', 'store_vat_rate').maybeSingle();
    const rate = Number((data as { value?: unknown } | null)?.value ?? 0);
    return Number.isFinite(rate) && rate > 0 && rate <= 30 ? rate : 0;
  } catch {
    return 0;
  }
}

/** TVA en unités mineures, arrondie au plus proche. */
function vatOf(amountMinor: number, ratePercent: number): number {
  if (!ratePercent) return 0;
  return Math.round((amountMinor * ratePercent) / 100);
}

function stripeMessage(error: unknown): { code: string; message: string; declined: boolean } {
  if (error instanceof Stripe.errors.StripeCardError) {
    return {
      code: error.code ?? error.decline_code ?? 'card_declined',
      message: error.message,
      declined: true,
    };
  }
  if (error instanceof Stripe.errors.StripeError) {
    return { code: error.code ?? 'stripe_error', message: error.message, declined: false };
  }
  return { code: 'unknown_error', message: error instanceof Error ? error.message : 'unknown', declined: false };
}

export async function runDomainRenewals(
  options: { limit?: number; horizonDays?: number; live?: boolean } = {},
): Promise<RenewalSummary> {
  const limit = Math.max(1, Math.min(options.limit ?? 8, 30));
  const horizonDays = Math.max(1, Math.min(options.horizonDays ?? 14, 45));
  /* Interrupteur volontaire : sans `RENEWALS_AUTOPILOT=1`, le travail ne fait que constater.
     Aucun débit massif ne peut partir d'un déploiement par accident. */
  const live = options.live ?? /^(1|true|yes|on)$/i.test(String(process.env.RENEWALS_AUTOPILOT ?? ''));
  const summary: RenewalSummary = { checked: 0, paid: 0, declined: 0, skipped: 0, failed: 0, live, attempts: [] };

  const stripe = stripeClient();
  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return summary;
  }
  if (!stripe) {
    summary.attempts.push({ domain: '*', outcome: 'skipped', reason: 'stripe_unconfigured' });
    return summary;
  }

  const horizon = new Date(Date.now() + horizonDays * 86_400_000).toISOString();
  const { data: rows } = await sb
    .from('domain_registrations')
    .select('id,domain_name,tld,expires_at,management,order_id,orders(order_number,customer_email,customer_id)')
    .eq('state', 'registered')
    .not('expires_at', 'is', null)
    .lte('expires_at', horizon)
    .order('expires_at', { ascending: true })
    .limit(limit);

  const registrations = (rows ?? []) as unknown as RegistrationRow[];
  if (!registrations.length) return summary;
  const [prices, vatRate] = await Promise.all([renewalPrices(sb), loadVatRate(sb)]);

  for (const row of registrations) {
    summary.checked += 1;
    const domain = row.domain_name.toLowerCase();
    const expiresAt = row.expires_at as string;
    const termEnd = dayKey(expiresAt);

    /* 1. Le client veut-il encore du renouvellement automatique ? */
    if (row.management?.renewalMode !== 'AutoRenew') {
      summary.skipped += 1;
      summary.attempts.push({ domain, outcome: 'skipped', reason: 'renewal_off' });
      continue;
    }

    /* 2. A-t-il une carte utilisable et un mandat ? */
    const email = row.orders?.customer_email ?? '';
    if (!email) {
      summary.skipped += 1;
      summary.attempts.push({ domain, outcome: 'skipped', reason: 'no_customer_email' });
      continue;
    }
    const billing = await renewalBillingForEmail(email);
    if (!billing.ok) {
      summary.skipped += 1;
      summary.attempts.push({ domain, outcome: 'skipped', reason: billing.reason });
      await sb.from('domain_renewals').upsert(
        {
          registration_id: row.id,
          domain_name: row.domain_name,
          term_end: termEnd,
          status: 'skipped',
          error_code: billing.reason,
          error_message: 'Aucun moyen de paiement utilisable pour le renouvellement.',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'registration_id,term_end', ignoreDuplicates: true },
      );
      continue;
    }

    /* 3. Le prix, dans la grille. Pas de prix = pas de débit. */
    const tld = `.${String(row.tld ?? domain.split('.').slice(1).join('.')).replace(/^\./, '')}`.toLowerCase();
    const price = prices.get(tld);
    const amountMinor = price?.renewalMinor ?? null;
    if (!price || !amountMinor) {
      summary.skipped += 1;
      summary.attempts.push({ domain, outcome: 'skipped', reason: 'no_renewal_price' });
      continue;
    }
    const currency = price.currency.toLowerCase();
    /* TVA appliquée au renouvellement, si l'exploitant en a réglé une. Le montant stocké est le
       total débité ; la part de TVA est conservée à côté pour la facture et la comptabilité. */
    const vatMinor = vatOf(amountMinor, vatRate);
    const totalMinor = amountMinor + vatMinor;

    /* 4. Journal : une ligne par échéance. Un renouvellement déjà payé n'est jamais rejoué. */
    const { data: existing } = await sb
      .from('domain_renewals')
      .select('id,status,attempt,stripe_payment_intent_id')
      .eq('registration_id', row.id)
      .eq('term_end', termEnd)
      .maybeSingle();
    if (existing) {
      if (existing.status === 'paid' || existing.status === 'manual') {
        summary.skipped += 1;
        summary.attempts.push({ domain, outcome: 'skipped', reason: 'already_renewed' });
        continue;
      }
      if (existing.status === 'charging') {
        summary.skipped += 1;
        summary.attempts.push({ domain, outcome: 'skipped', reason: 'charge_in_flight' });
        continue;
      }
      if (Number(existing.attempt) >= 3) {
        summary.skipped += 1;
        summary.attempts.push({ domain, outcome: 'skipped', reason: 'too_many_attempts' });
        continue;
      }
      await sb
        .from('domain_renewals')
        .update({ status: 'charging', attempt: Number(existing.attempt) + 1, updated_at: new Date().toISOString() })
        .eq('id', existing.id);
      summary.attempts.push(await executeRenewal({
        sb, stripe, live, domain: row.domain_name, registrationId: row.id, termEnd, email,
        amountMinor: totalMinor, taxMinor: vatMinor, currency, customerId: billing.stripeCustomerId, paymentMethodId: billing.paymentMethodId,
        renewalId: existing.id, summary,
      }));
      await sleep(200);
      continue;
    }

    const { data: inserted, error: insertError } = await sb
      .from('domain_renewals')
      .insert({
        registration_id: row.id,
        domain_name: row.domain_name,
        term_end: termEnd,
        amount_minor: totalMinor,
        tax_minor: vatMinor,
        currency: currency.toUpperCase(),
        status: 'charging',
      })
      .select('id')
      .maybeSingle();
    if (insertError || !inserted) {
      /* Conflit d'unicité : une autre exécution a pris cette échéance. On la laisse faire. */
      summary.skipped += 1;
      summary.attempts.push({ domain, outcome: 'skipped', reason: 'concurrent_run' });
      continue;
    }

    summary.attempts.push(await executeRenewal({
      sb, stripe, live, domain: row.domain_name, registrationId: row.id, termEnd, email,
      amountMinor: totalMinor, taxMinor: vatMinor, currency, customerId: billing.stripeCustomerId, paymentMethodId: billing.paymentMethodId,
      renewalId: inserted.id, summary,
    }));
    await sleep(200);
  }

  return summary;
}

async function executeRenewal(input: {
  sb: ReturnType<typeof createAdminClient>;
  stripe: Stripe;
  live: boolean;
  domain: string;
  registrationId: string;
  termEnd: string;
  email: string;
  amountMinor: number;
  /** Part de TVA incluse dans `amountMinor` (0 si aucune). */
  taxMinor?: number;
  currency: string;
  customerId: string;
  paymentMethodId: string;
  renewalId: string;
  summary: RenewalSummary;
}): Promise<RenewalAttempt> {
  const { sb, stripe, live, domain, amountMinor, currency, email } = input;
  const noticeBase = { sb, registrationId: input.registrationId, domain, termEnd: input.termEnd, email, locale: 'fr' as const };

  /* 5. Le registre accepterait-il ce renouvellement ? Gratuit, et fait avant tout débit. */
  const check = await renewDomain(domain, { period: 1, check: true });
  if (!check.ok) {
    await sb
      .from('domain_renewals')
      .update({
        status: 'skipped',
        error_code: check.error ?? 'not_renewable',
        error_message: 'Le registre refuse le renouvellement : aucun débit effectué.',
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.renewalId);
    input.summary.skipped += 1;
    return { domain, outcome: 'skipped', reason: check.error ?? 'not_renewable', amountMinor };
  }

  if (!live) {
    await sb
      .from('domain_renewals')
      .update({ status: 'scheduled', error_code: 'autopilot_off', updated_at: new Date().toISOString() })
      .eq('id', input.renewalId);
    input.summary.skipped += 1;
    return { domain, outcome: 'would_charge', amountMinor, currency, reason: 'autopilot_off' };
  }

  /* 6. Le débit. Clé d'idempotence liée à la ligne : rejouer ne débite pas deux fois. */
  let intent: Stripe.PaymentIntent;
  try {
    intent = await stripe.paymentIntents.create(
      {
        amount: amountMinor,
        currency,
        customer: input.customerId,
        payment_method: input.paymentMethodId,
        off_session: true,
        confirm: true,
        description: `Renouvellement ${domain}`,
        metadata: { kind: 'domain_renewal', domain, renewal_id: input.renewalId, term_end: input.termEnd },
      },
      { idempotencyKey: `renewal_${input.renewalId}` },
    );
  } catch (error) {
    const failure = stripeMessage(error);
    await sb
      .from('domain_renewals')
      .update({
        status: 'failed',
        error_code: failure.code,
        error_message: failure.message.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.renewalId);
    if (failure.declined) input.summary.declined += 1;
    else input.summary.failed += 1;
    /* Double trace : le client reçoit son avis, l'exploitant reçoit l'alerte (e-mail + console). */
    if (!failure.declined) {
      await alertAdmin({
        subject: `Renouvellement refusé, ${domain}`,
        summary: 'Le débit hors session du renouvellement a échoué. Le domaine n’a pas été renouvelé.',
        fields: [['Domaine', domain], ['Code', failure.code], ['Message', failure.message.slice(0, 300)]],
        action: 'Vérifier la carte du client (portail Stripe) ou renouveler manuellement avant l’échéance.',
        kind: 'renewal',
        severity: 'error',
      });
    }
    /* Le client doit l'apprendre maintenant, pas le jour où son site tombe. */
    await sendRenewalFailed({
      ...noticeBase,
      amountMinor,
      currency,
      reason: failure.code,
      attemptsLeft: Math.max(0, 3 - (await currentAttempt(sb, input.renewalId))),
    }).catch(() => false);
    return { domain, outcome: failure.declined ? 'declined' : 'failed', reason: failure.code, amountMinor, currency };
  }

  /* 7. L'argent est encaissé : le domaine doit être renouvelé. Si le registre refuse, la ligne
     reste en échec avec l'identifiant du paiement, à reconcilier (remboursement ou reprise),
     jamais ignorée. */
  const renewed = await renewDomain(domain, { period: 1, check: false });
  if (!renewed.ok) {
    await sb
      .from('domain_renewals')
      .update({
        status: 'failed',
        stripe_payment_intent_id: intent.id,
        error_code: renewed.error ?? 'gateway_failed_after_charge',
        error_message: 'Carte débitée, renouvellement refusé par le registre : à traiter (remboursement ou reprise).',
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.renewalId);
    input.summary.failed += 1;
    await alertAdmin({
      subject: `Carte débitée mais domaine non renouvelé, ${domain}`,
      summary: 'Le paiement a été encaissé puis le registre a refusé le renouvellement. À traiter : remboursement ou reprise.',
      fields: [['Domaine', domain], ['Paiement', intent.id], ['Code', renewed.error ?? 'gateway_failed_after_charge']],
      action: 'Reprendre le renouvellement depuis Admin › Réglages › Noms de domaine, ou rembourser le client.',
      kind: 'renewal',
      severity: 'error',
    });
    return { domain, outcome: 'failed', reason: 'renewal_refused_after_charge', amountMinor, currency };
  }

  const info = await fetchDomainInfo(domain);
  const expiresAt = renewed.expirationDate ?? info?.expirationDate ?? null;
  await sb
    .from('domain_renewals')
    .update({
      status: 'paid',
      stripe_payment_intent_id: intent.id,
      gateway_status: renewed.status ?? null,
      error_code: null,
      error_message: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.renewalId);

  await sb
    .from('domain_registrations')
    .update({
      expires_at: expiresAt,
      dna_status: renewed.status ?? info?.status ?? null,
      management: {
        ...((await sb.from('domain_registrations').select('management').eq('id', input.registrationId).maybeSingle()).data?.management ?? {}),
        expiresAt,
        status: renewed.status ?? info?.status ?? null,
        remainingDays: info?.remainingDay ?? null,
        checkedAt: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.registrationId);

  /* Le document, puis le message. Ni l'un ni l'autre ne peut invalider un renouvellement réussi :
     si Stripe refuse la facture, la ligne garde son paiement et l'admin le voit. */
  const invoice = await createRenewalInvoice(stripe, {
    customerId: input.customerId,
    amountMinor,
    taxMinor: input.taxMinor ?? 0,
    currency,
    domain,
    termEnd: input.termEnd,
    paymentIntentId: intent.id,
    locale: 'fr',
  });
  if (invoice) {
    await sb
      .from('domain_renewals')
      .update({
        invoice_id: invoice.invoiceId,
        invoice_pdf_url: invoice.pdfUrl,
        invoice_hosted_url: invoice.hostedUrl,
        receipt_sent_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.renewalId);
  }

  await sendRenewalReceipt({
    ...noticeBase,
    amountMinor,
    currency,
    newExpiry: expiresAt,
    invoicePdfUrl: invoice?.pdfUrl ?? null,
    invoiceHostedUrl: invoice?.hostedUrl ?? null,
    invoiceNumber: invoice?.number ?? null,
  }).catch(() => false);

  input.summary.paid += 1;
  return { domain, outcome: 'paid', amountMinor, currency, expiresAt };
}

async function currentAttempt(sb: ReturnType<typeof createAdminClient>, renewalId: string): Promise<number> {
  const { data } = await sb.from('domain_renewals').select('attempt').eq('id', renewalId).maybeSingle();
  return Number(data?.attempt ?? 1);
}

export interface ReminderSummary {
  checked: number;
  sent: number;
  skipped: number;
  details: Array<{ domain: string; days: number; outcome: 'sent' | 'skipped'; reason?: string }>;
}

/**
 * Rappels avant échéance : 30 jours, puis 7 jours.
 *
 * Le client doit pouvoir arrêter un renouvellement ou changer de carte avant qu'on débite.
 * L'envoi n'a lieu qu'une fois par échéance (`domain_notices`), et seulement pour les domaines
 * réellement en renouvellement automatique : inutile d'annoncer un débit qui n'aura pas lieu.
 */
export async function sendRenewalReminders(options: { limit?: number; days?: number } = {}): Promise<ReminderSummary> {
  const limit = Math.max(1, Math.min(options.limit ?? 40, 200));
  const horizonDays = Math.max(8, Math.min(options.days ?? 31, 60));
  const summary: ReminderSummary = { checked: 0, sent: 0, skipped: 0, details: [] };

  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return summary;
  }

  const now = Date.now();
  const { data: rows } = await sb
    .from('domain_registrations')
    .select('id,domain_name,tld,expires_at,management,orders(order_number,customer_email,customer_id)')
    .eq('state', 'registered')
    .not('expires_at', 'is', null)
    .gte('expires_at', new Date(now).toISOString())
    .lte('expires_at', new Date(now + horizonDays * 86_400_000).toISOString())
    .order('expires_at', { ascending: true })
    .limit(limit);

  const registrations = (rows ?? []) as unknown as RegistrationRow[];
  if (!registrations.length) return summary;
  const prices = await renewalPrices(sb);

  for (const row of registrations) {
    summary.checked += 1;
    const domain = row.domain_name.toLowerCase();
    const expiresAt = row.expires_at as string;
    const termEnd = dayKey(expiresAt);
    const daysLeft = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000));

    if (row.management?.renewalMode !== 'AutoRenew') {
      summary.skipped += 1;
      summary.details.push({ domain, days: daysLeft, outcome: 'skipped', reason: 'renewal_off' });
      continue;
    }
    const email = row.orders?.customer_email ?? '';
    if (!email) {
      summary.skipped += 1;
      summary.details.push({ domain, days: daysLeft, outcome: 'skipped', reason: 'no_customer_email' });
      continue;
    }

    const tld = `.${String(row.tld ?? domain.split('.').slice(1).join('.')).replace(/^\./, '')}`.toLowerCase();
    const price = prices.get(tld);
    const billing = await renewalBillingForEmail(email);

    const sent = await sendRenewalReminder({
      sb,
      registrationId: row.id,
      domain: row.domain_name,
      termEnd,
      email,
      locale: 'fr',
      daysLeft,
      amountMinor: price?.renewalMinor ?? null,
      currency: price?.currency ?? null,
      card: billing.ok ? billing.card : null,
    }).catch(() => false);

    if (sent) {
      summary.sent += 1;
      summary.details.push({ domain, days: daysLeft, outcome: 'sent' });
    } else {
      /* Pas d'e-mail configuré, ou rappel déjà parti pour cette échéance. */
      summary.skipped += 1;
      summary.details.push({ domain, days: daysLeft, outcome: 'skipped', reason: 'already_sent_or_no_email' });
    }
  }

  return summary;
}
