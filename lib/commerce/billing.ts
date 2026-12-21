/**
 * Facturation récurrente des domaines.
 *
 * À l'achat d'un domaine, le client autorise le débit de sa carte pour le renouvellement. Stripe
 * garde le moyen de paiement ; nous ne stockons que son identifiant et de quoi l'afficher. Aucun
 * numéro de carte ne passe par notre base ni par nos journaux.
 *
 * Règle de sécurité : le montant débité est toujours recalculé depuis la grille (prix de vente du
 * renouvellement pour cette extension), jamais depuis une valeur envoyée par le client.
 */
import Stripe from 'stripe';
import { createAdminClient } from '../supabase/admin';

export interface BillingCard {
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
}

export interface BillingAccountRow {
  id: string;
  customer_id: string | null;
  email: string;
  stripe_customer_id: string;
  renewal_consent_at: string | null;
  renewal_consent_version: string | null;
}

export function stripeClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key, { timeout: 20_000, maxNetworkRetries: 1 });
}

/**
 * Retrouve — ou crée — le compte de facturation Stripe d'un e-mail.
 *
 * Un client invité puis inscrit garde le même compte : l'e-mail est la clé, pas l'identifiant
 * Supabase. Deux comptes Stripe pour une même personne rendraient la carte introuvable au
 * moment du renouvellement.
 */
export async function ensureBillingAccount(
  email: string,
  options: { customerId?: string | null; stripe?: Stripe } = {},
): Promise<BillingAccountRow | null> {
  const clean = email.trim().toLowerCase();
  if (!clean) return null;
  const stripe = options.stripe ?? stripeClient();
  if (!stripe) return null;

  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return null;
  }

  const { data: existing } = await sb
    .from('billing_accounts')
    .select('id,customer_id,email,stripe_customer_id,renewal_consent_at,renewal_consent_version')
    .eq('email', clean)
    .maybeSingle();
  if (existing) {
    /* Rattachement progressif : un invité qui crée un compte est reconnu sans changer de carte. */
    if (options.customerId && !existing.customer_id) {
      await sb.from('billing_accounts').update({ customer_id: options.customerId }).eq('id', existing.id);
      return { ...existing, customer_id: options.customerId };
    }
    return existing as BillingAccountRow;
  }

  let customer: Stripe.Customer;
  try {
    customer = await stripe.customers.create({
      email: clean,
      metadata: { source: 'assavendo', customer_id: options.customerId ?? '' },
    });
  } catch (error) {
    console.error('Stripe customer creation failed', error instanceof Error ? error.message : 'unknown');
    return null;
  }

  const { data: inserted, error } = await sb
    .from('billing_accounts')
    .insert({ email: clean, customer_id: options.customerId ?? null, stripe_customer_id: customer.id })
    .select('id,customer_id,email,stripe_customer_id,renewal_consent_at,renewal_consent_version')
    .maybeSingle();
  if (error) {
    /* Course entre deux onglets : le second insert viole l'unicité, on relit. */
    const { data: again } = await sb
      .from('billing_accounts')
      .select('id,customer_id,email,stripe_customer_id,renewal_consent_at,renewal_consent_version')
      .eq('email', clean)
      .maybeSingle();
    return (again as BillingAccountRow | null) ?? null;
  }
  return inserted as BillingAccountRow;
}

/**
 * Enregistre le moyen de paiement après un paiement réussi.
 *
 * Le mandat (`renewal_consent_at`) n'est écrit que si le client a coché la case au moment de
 * payer : sans ce consentement, aucune carte n'est enregistrée pour un débit futur.
 */
export async function savePaymentMethodFromSession(
  session: Stripe.Checkout.Session,
  options: { stripe: Stripe; consent: boolean; consentVersion?: string | null },
): Promise<{ saved: boolean; reason?: string; card?: BillingCard }> {
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id ?? null;
  if (!customerId) return { saved: false, reason: 'no_customer' };
  const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
  if (!paymentIntentId) return { saved: false, reason: 'no_payment_intent' };

  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return { saved: false, reason: 'no_database' };
  }

  const { data: account } = await sb
    .from('billing_accounts')
    .select('id,customer_id,email,stripe_customer_id,renewal_consent_at,renewal_consent_version')
    .eq('stripe_customer_id', customerId)
    .maybeSingle();
  if (!account) return { saved: false, reason: 'no_billing_account' };

  let intent: Stripe.PaymentIntent;
  try {
    intent = await options.stripe.paymentIntents.retrieve(paymentIntentId);
  } catch {
    return { saved: false, reason: 'intent_unreadable' };
  }
  const methodId = typeof intent.payment_method === 'string' ? intent.payment_method : intent.payment_method?.id ?? null;
  if (!methodId) return { saved: false, reason: 'no_payment_method' };

  let card: BillingCard = { brand: null, last4: null, expMonth: null, expYear: null };
  try {
    const method = await options.stripe.paymentMethods.retrieve(methodId);
    if (method.card) {
      card = { brand: method.card.brand, last4: method.card.last4, expMonth: method.card.exp_month, expYear: method.card.exp_year };
    }
    /* La carte doit être celle du client et disponible pour un débit hors session : sans ça,
       le renouvellement échouerait au pire moment (le jour de l'échéance). */
    if (typeof method.customer === 'string' && method.customer !== customerId) {
      await options.stripe.paymentMethods.attach(methodId, { customer: customerId });
    }
    await options.stripe.customers.update(customerId, {
      invoice_settings: { default_payment_method: methodId },
    });
  } catch (error) {
    console.error('Payment method setup failed', error instanceof Error ? error.message : 'unknown');
  }

  await sb.from('payment_methods').upsert(
    {
      billing_account_id: account.id,
      stripe_payment_method_id: methodId,
      brand: card.brand,
      last4: card.last4,
      exp_month: card.expMonth,
      exp_year: card.expYear,
      is_default: true,
      detached_at: null,
    },
    { onConflict: 'stripe_payment_method_id' },
  );

  await sb.from('payment_methods').update({ is_default: false }).eq('billing_account_id', account.id).neq('stripe_payment_method_id', methodId);
  await sb.from('payment_methods').update({ is_default: true }).eq('stripe_payment_method_id', methodId);

  if (options.consent) {
    await sb
      .from('billing_accounts')
      .update({
        renewal_consent_at: new Date().toISOString(),
        renewal_consent_version: options.consentVersion ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', account.id);
  }

  return { saved: true, card };
}

/** La carte utilisable pour un débit hors session, avec le mandat du client. */
export async function renewalBillingForEmail(email: string): Promise<
  | { ok: true; stripeCustomerId: string; paymentMethodId: string; card: BillingCard; consentAt: string | null }
  | { ok: false; reason: 'no_account' | 'no_consent' | 'no_card' }
> {
  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return { ok: false, reason: 'no_account' };
  }
  const clean = email.trim().toLowerCase();
  const { data: account } = await sb
    .from('billing_accounts')
    .select('id,customer_id,email,stripe_customer_id,renewal_consent_at,renewal_consent_version')
    .eq('email', clean)
    .maybeSingle();
  if (!account) return { ok: false, reason: 'no_account' };
  if (!account.renewal_consent_at) return { ok: false, reason: 'no_consent' };

  const { data: method } = await sb
    .from('payment_methods')
    .select('stripe_payment_method_id,brand,last4,exp_month,exp_year')
    .eq('billing_account_id', account.id)
    .is('detached_at', null)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!method) return { ok: false, reason: 'no_card' };

  return {
    ok: true,
    stripeCustomerId: account.stripe_customer_id,
    paymentMethodId: method.stripe_payment_method_id,
    card: { brand: method.brand, last4: method.last4, expMonth: method.exp_month, expYear: method.exp_year },
    consentAt: account.renewal_consent_at,
  };
}

/** La carte affichée dans l'espace client, sans mandat forcément présent. */
export async function billingSummaryForEmail(email: string): Promise<{ card: BillingCard | null; consentAt: string | null }> {
  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return { card: null, consentAt: null };
  }
  const { data: account } = await sb
    .from('billing_accounts')
    .select('id,renewal_consent_at')
    .eq('email', email.trim().toLowerCase())
    .maybeSingle();
  if (!account) return { card: null, consentAt: null };
  const { data: method } = await sb
    .from('payment_methods')
    .select('brand,last4,exp_month,exp_year')
    .eq('billing_account_id', account.id)
    .is('detached_at', null)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return {
    card: method ? { brand: method.brand, last4: method.last4, expMonth: method.exp_month, expYear: method.exp_year } : null,
    consentAt: account.renewal_consent_at,
  };
}

/** Portail Stripe : le client ajoute, remplace ou supprime sa carte lui-même. */
export async function createBillingPortalUrl(email: string, returnUrl: string, locale: 'fr' | 'en'): Promise<string | null> {
  const stripe = stripeClient();
  if (!stripe) return null;
  const clean = email.trim().toLowerCase();
  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return null;
  }
  const { data: account } = await sb
    .from('billing_accounts')
    .select('stripe_customer_id')
    .eq('email', clean)
    .maybeSingle();

  const stripeCustomerId = account?.stripe_customer_id ?? (await ensureBillingAccount(clean))?.stripe_customer_id ?? null;
  if (!stripeCustomerId) return null;

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: stripeCustomerId,
      return_url: returnUrl,
      locale: locale === 'fr' ? 'fr' : 'en',
    });
    return session.url;
  } catch (error) {
    console.error('Billing portal session failed', error instanceof Error ? error.message : 'unknown');
    return null;
  }
}
