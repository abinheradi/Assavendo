/**
 * Enregistrement d'un domaine payé, côté serveur.
 *
 * Le parcours normal : le client paie (Stripe), le webhook appelle
 * `autoRegisterOrderDomains`, le domaine est créé chez le registraire dans la seconde. Personne
 * n'a de bouton à cliquer — un client ne doit jamais payer un domaine qui n'est pas enregistré.
 *
 * Le mode manuel reste disponible (panneau commande) pour rejouer une ligne dont
 * l'enregistrement a échoué : même code, même idempotence.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildDnaContacts, registrantFromMetadata, type RegistrantInput } from './contacts';
import { applyDomainSetting, fetchDomainInfo, registerDomain } from './dna';
import { loadDomainDefaults } from './settings';
import { loadDnsConfig, reportDnsFailure } from '../dns';
import { alertAdmin } from '../notify/alerts';
import { sendDomainActiveEmail } from '../notify/email';

const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Les serveurs de noms de la boutique chez DNA. Deux au minimum, sinon l'inscription échoue. */
export function nameServers(): string[] {
  const configured = (process.env.DNA_NAMESERVERS || 'tr.apiname.com,eu.apiname.com')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return configured.length >= 2 ? configured : ['tr.apiname.com', 'eu.apiname.com'];
}

interface AddressRow {
  full_name?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  region?: string | null;
  postal_code?: string | null;
  country?: string | null;
  phone?: string | null;
}

/**
 * Sans données de titulaire, l'inscription est impossible : le registre exige une adresse
 * postale et un téléphone. On refuse explicitement au lieu d'envoyer des contacts inventés,
 * qui suspendraient le domaine.
 */
export function registrantFor(order: Record<string, unknown>): RegistrantInput | null {
  const metadata = (order.metadata ?? {}) as Record<string, unknown>;
  if (metadata.registrant) {
    const parsed = registrantFromMetadata(metadata.registrant);
    if (parsed) return parsed;
  }

  const address = (order.billing_address ?? order.shipping_address) as AddressRow | null;
  if (!address) return null;
  const phone = String(address.phone || '').replace(/\D/g, '');
  if (phone.length < 7) return null;
  const phoneCountryCode = String(metadata.phone_country_code || '').replace(/\D/g, '') || phone.slice(0, 3);
  const candidate: RegistrantInput = {
    fullName: String(address.full_name || ''),
    company: '',
    email: String(order.customer_email || ''),
    address: String(address.line1 || ''),
    address2: String(address.line2 || ''),
    city: String(address.city || ''),
    state: String(address.region || ''),
    postalCode: String(address.postal_code || ''),
    country: String(address.country || ''),
    phoneCountryCode,
    phone,
  };
  return buildDnaContacts(candidate).ok ? candidate : null;
}

export function domainOf(value: unknown): string {
  return String(value || '').trim().toLowerCase().replace(/\.$/, '');
}

export interface RegisterOutcome {
  ok: boolean;
  domainName: string;
  code?: string;
  message?: string;
  statusName?: string | null;
  domainId?: string | null;
  expiresAt?: string | null;
  correlationId?: string | null;
  needsAttention?: boolean;
  /** true quand le domaine était déjà enregistré : aucun second débit. */
  already?: boolean;
  /** true quand la commande venait du mode test Stripe : rien n'a été enregistré chez le registraire. */
  testMode?: boolean;
}

/**
 * Enregistre une ligne de commande. Idempotent : un domaine déjà `registered` n'est jamais
 * renvoyé au registraire (deux débits pour un seul nom), un échec laisse la ligne `failed`
 * pour être rejouée.
 */
export async function registerOrderDomain(
  supabase: SupabaseClient,
  params: { orderId: string; orderItemId: string; period?: number; registrant?: RegistrantInput | null },
): Promise<RegisterOutcome> {
  const { orderId, orderItemId } = params;

  const { data: order } = await supabase
    .from('orders')
    .select('id, order_number, customer_email, payment_status, billing_address, shipping_address, metadata')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return { ok: false, domainName: '', code: 'order_missing', message: 'Order not found.' };

  const { data: item } = await supabase
    .from('order_items')
    .select('id, title_snapshot, customer_input, quantity')
    .eq('id', orderItemId)
    .eq('order_id', orderId)
    .maybeSingle();
  if (!item) return { ok: false, domainName: '', code: 'line_missing', message: 'Order line not found.' };

  const domainName = domainOf(item.customer_input);
  if (!DOMAIN_RE.test(domainName)) {
    return { ok: false, domainName, code: 'no_domain', message: 'This line carries no domain name.' };
  }

  /* Commande payée avec la clé de test Stripe : aucun argent n'a été encaissé, donc aucun domaine
     réel ne doit être créé — un enregistrement consomme le solde revendeur. La ligne est marquée
     `test` : elle ne passe ni en renouvellement, ni dans le décompte des domaines enregistrés,
     et l'admin la voit pour ce qu'elle est. */
  if ((process.env.STRIPE_SECRET_KEY ?? '').trim().startsWith('sk_test_')) {
    /* Un même paiement est constaté deux fois (webhook + page de confirmation) : sans cette
       lecture, la console recevrait deux alertes identiques pour la même commande. On regarde la
       trace elle-même, pas l'état du domaine — c'est ce qui permet de compléter une trace
       manquante en rejouant la commande. */
    const [{ data: alreadyEvents }, { data: alreadyAlerts }] = await Promise.all([
      supabase.from('order_events').select('id').eq('order_id', orderId).eq('type', 'domain_registration_skipped').limit(1),
      supabase.from('admin_alerts').select('id').eq('order_id', orderId).eq('kind', 'domain_test_order').limit(1),
    ]);
    const eventTraced = (alreadyEvents ?? []).length > 0;
    const alertTraced = (alreadyAlerts ?? []).length > 0;

    await supabase.from('domain_registrations').upsert(
      {
        order_id: orderId,
        order_item_id: orderItemId,
        domain_name: domainName,
        tld: `.${domainName.split('.').pop() || ''}`,
        period: Number(params.period ?? 1) || 1,
        state: 'test',
        nameservers: nameServers(),
        error_code: 'stripe_test_mode',
        error_message: 'Commande payée en mode test Stripe : aucun enregistrement réel.',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'domain_name' },
    );
    if (!eventTraced) {
      await supabase.from('order_events').insert({
        order_id: orderId,
        type: 'domain_registration_skipped',
        message: `${domainName} : commande en mode test Stripe, aucun enregistrement réel effectué.`,
        metadata: { domain: domainName, reason: 'stripe_test_mode' },
      });
    }
    /* Le constat doit aussi apparaître dans la console : c'est là que l'exploitant vérifie que
       la demande est bien arrivée. Pas d'e-mail : un test n'est pas un incident. */
    if (!alertTraced) await alertAdmin({
      subject: `Commande de test : ${domainName} — rien n’a été envoyé au registraire`,
      summary: `La commande ${order?.order_number ?? ''} a été payée avec la clé Stripe de test. Aucun domaine n’a été créé et aucun solde revendeur n’a été débité.`,
      fields: [
        ['Domaine', domainName],
        ['Commande', order?.order_number ?? '—'],
        ['Client', order?.customer_email ?? '—'],
      ],
      action: 'Aucune action. Pour un domaine réel, la commande doit être payée avec la clé Stripe de production (sk_live_…).',
      kind: 'domain_test_order',
      severity: 'info',
      orderId,
      notify: false,
    });
    return {
      ok: true,
      testMode: true,
      domainName,
      message: 'Test-mode payment: no real registration was made.',
    };
  }

  const { data: existing } = await supabase
    .from('domain_registrations')
    .select('id, state, dna_status, dna_domain_id, expires_at')
    .eq('domain_name', domainName)
    .maybeSingle();
  if (existing?.state === 'registered') {
    return {
      ok: true,
      already: true,
      domainName,
      statusName: existing.dna_status ?? null,
      domainId: existing.dna_domain_id ?? null,
      expiresAt: existing.expires_at ?? null,
    };
  }

  const registrant = params.registrant ?? registrantFor(order as Record<string, unknown>);
  if (!registrant) {
    return {
      ok: false,
      domainName,
      code: 'registrant_missing',
      message: 'Registrant details are incomplete: the registry needs a postal address, a city, a country and a phone number.',
    };
  }
  const built = buildDnaContacts(registrant);
  if (!built.ok) {
    return { ok: false, domainName, code: 'registrant_invalid', message: `Registrant details rejected: ${built.problem}` };
  }

  /* Les réglages de l'admin sont la vérité : période par défaut, serveurs de noms, verrou et
     confidentialité appliqués juste après l'inscription. */
  const defaults = await loadDomainDefaults(supabase);
  const requested = Number(params.period ?? defaults.period);
  const period = Number.isInteger(requested) && requested >= 1 && requested <= 10 ? requested : defaults.period;
  /* Si un fournisseur DNS est branché, le domaine naît sur **sa** zone : le client peut créer ses
     enregistrements dès la première connexion, sans clic d'activation. Sans fournisseur, on garde
     les serveurs de noms configurés — l'activation reste possible plus tard depuis le compte. */
  let servers = defaults.nameservers.length >= 2 ? defaults.nameservers : nameServers();
  const dns = await loadDnsConfig();
  if (dns.client) {
    const zone = await dns.client.ensureZone(domainName);
    if (zone.ok && zone.value.nameservers.length >= 2) {
      servers = zone.value.nameservers.map((ns) => ns.toLowerCase());
      const { error: zoneError } = await supabase.from('domain_dns_zones').upsert({
        domain_name: domainName,
        provider: dns.client.name,
        provider_zone_id: zone.value.id,
        nameservers: servers,
        status: 'pending',
        updated_at: new Date().toISOString(),
      }, { onConflict: 'domain_name' });
      if (zoneError) await reportDnsFailure(domainName, 'zone-store', 'db_error', zoneError.message);
    } else {
      /* La vente ne doit pas échouer pour un incident DNS : on garde les serveurs de noms de repli
         et l'exploitant reçoit le détail réel. */
      await reportDnsFailure(
        domainName,
        'zone-on-registration',
        zone.ok ? 'no_nameservers' : zone.code,
        zone.ok ? 'La zone créée ne renvoie aucun serveur de noms.' : zone.detail,
      );
    }
  }

  /* La ligne de suivi est écrite *avant* l'appel au registraire : elle porte l'état, le titulaire
     et les serveurs de noms. Elle est créée une seule fois (le nom de domaine est unique) et son
     état n'est pas réécrit ici : la prise de bail ci-dessous en est seule responsable. */
  const { error: trackError } = await supabase.from('domain_registrations').upsert(
    {
      order_id: orderId,
      order_item_id: orderItemId,
      domain_name: domainName,
      tld: `.${domainName.split('.').pop() || ''}`,
      period,
      state: 'pending',
      registrant,
      nameservers: servers,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'domain_name', ignoreDuplicates: true },
  );
  if (trackError) {
    await alertAdmin({
      subject: `Suivi de domaine impossible, ${domainName}`,
      summary: `La ligne de suivi de ${domainName} n'a pas pu être enregistrée : l'enregistrement n'a pas été tenté.`,
      fields: [
        ['Commande', order.order_number],
        ['Domaine', domainName],
        ['Erreur base', trackError.message],
      ],
      action: 'Vérifier la table domain_registrations, puis Admin › Commandes › « Enregistrer ».',
      kind: 'domain_registration',
      severity: 'error',
      orderId,
    });
    return {
      ok: false,
      domainName,
      code: 'tracking_failed',
      message: `Tracking row could not be written: ${trackError.message}`,
    };
  }

  /* La prise de bail d'enregistrement. Deux exécutions simultanées (webhook Stripe, page de
     confirmation, cron) lisaient la même ligne « pending » et appelaient toutes deux le
     registraire : le solde revendeur était débité deux fois, une des deux réponses était perdue.
     L'état `registering` est exclusif ; il expire au bout de 20 minutes pour qu'un processus tué
     en plein appel ne bloque pas le domaine pour toujours. Un état `registering` plus récent que
     ce délai signifie qu'un autre exécutant travaille : on le laisse finir. */
  const staleBefore = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from('domain_registrations')
    .update({
      state: 'registering',
      registrant,
      nameservers: servers,
      error_code: null,
      error_message: null,
      updated_at: new Date().toISOString(),
    })
    .eq('domain_name', domainName)
    .or(`state.in.(pending,failed),and(state.eq.registering,updated_at.lt."${staleBefore}")`)
    .select('id, state, dna_status, dna_domain_id, expires_at');

  if (claimError) {
    await alertAdmin({
      subject: `Enregistrement non tenté, ${domainName}`,
      summary: `Le verrou d'enregistrement de ${domainName} n'a pas pu être posé : rien n'a été envoyé au registraire.`,
      fields: [
        ['Commande', order.order_number],
        ['Domaine', domainName],
        ['Erreur base', claimError.message],
      ],
      action: 'Vérifier domain_registrations, puis Admin › Commandes › « Enregistrer ».',
      kind: 'domain_registration',
      severity: 'error',
      orderId,
    });
    return { ok: false, domainName, code: 'claim_failed', message: `Registration lock failed: ${claimError.message}` };
  }

  if (!claimed || !claimed.length) {
    /* La ligne existe et n'est pas à nous. Soit le domaine est déjà enregistré, soit une autre
       exécution est en cours : dans les deux cas, on n'appelle pas le registraire. */
    const { data: current } = await supabase
      .from('domain_registrations')
      .select('id, state, dna_status, dna_domain_id, expires_at, error_code, error_message')
      .eq('domain_name', domainName)
      .maybeSingle();
    if (current?.state === 'registered') {
      return {
        ok: true,
        already: true,
        domainName,
        statusName: current.dna_status ?? null,
        domainId: current.dna_domain_id ?? null,
        expiresAt: current.expires_at ?? null,
      };
    }
    if (current?.state === 'test') {
      return { ok: true, testMode: true, domainName, message: 'Test-mode payment: no real registration was made.' };
    }
    return {
      ok: false,
      domainName,
      code: 'registration_in_progress',
      message: `Registration of ${domainName} is already in progress; this attempt made no registry call.`,
    };
  }

  const outcome = await registerDomain({ domainName, period, nameServers: servers, contacts: built.contacts });
  const now = new Date().toISOString();

  if (!outcome.ok) {
    await supabase
      .from('domain_registrations')
      .update({
        state: 'failed',
        error_code: outcome.errorCode ?? null,
        error_message: outcome.errorMessage ?? null,
        correlation_id: outcome.correlationId ?? null,
        updated_at: now,
      })
      .eq('domain_name', domainName)
      .eq('state', 'registering');
    /* L'exploitant doit l'apprendre dans la seconde, avec le message réel du registraire —
       le client, lui, ne verra qu'un incident technique. */
    await alertAdmin({
      subject: `Domaine non enregistré, ${domainName}`,
      summary: `L'enregistrement de ${domainName} a échoué. La commande est payée : il faut débloquer le domaine.`,
      fields: [
        ['Commande', order.order_number],
        ['Domaine', domainName],
        ['Code registraire', outcome.errorCode ?? '—'],
        ['Message registraire', outcome.errorMessage ?? '—'],
        ['Corrélation', outcome.correlationId ?? '—'],
      ],
      action: 'Recharger le solde revendeur si le message parle de balance, puis Admin › Commandes › « Enregistrer ».',
      kind: 'domain_registration',
      severity: 'error',
      orderId,
    });
    await supabase.from('order_events').insert({
      order_id: orderId,
      type: 'domain_registration_failed',
      message: `Inscription de ${domainName} refusée par DomainNameAPI : ${outcome.errorMessage || outcome.errorCode || 'erreur inconnue'}`,
      metadata: { domain: domainName, error_code: outcome.errorCode ?? null, correlation_id: outcome.correlationId ?? null },
    });
    return {
      ok: false,
      domainName,
      code: outcome.errorCode ?? 'dna_error',
      message: outcome.errorMessage ?? 'DomainNameAPI refused the registration.',
      correlationId: outcome.correlationId ?? null,
    };
  }

  await supabase
    .from('domain_registrations')
    .update({
      state: 'registered',
      dna_status: outcome.statusName ?? null,
      dna_domain_id: outcome.domainId ?? null,
      expires_at: outcome.expirationDate ? new Date(outcome.expirationDate).toISOString() : null,
      correlation_id: outcome.correlationId ?? null,
      error_code: null,
      error_message: null,
      checked_at: now,
      updated_at: now,
    })
    .eq('domain_name', domainName);

  if (outcome.domainId) {
    await supabase.from('order_items').update({ supplier_order_ref: outcome.domainId }).eq('id', orderItemId);
  }

  /* Verrou et confidentialité : appliqués tout de suite, sans jamais faire échouer une
     inscription déjà payée. Un refus d'extension (10001 : pas de confidentialité) est normal. */
  const hardening: string[] = [];
  if (defaults.lockAfterRegister) {
    const locked = await applyDomainSetting(domainName, { kind: 'lock', locked: true });
    hardening.push(locked.ok ? 'verrouillé' : `verrou refusé (${locked.error ?? 'inconnu'})`);
  }
  if (defaults.privacyAfterRegister) {
    const privacy = await applyDomainSetting(domainName, { kind: 'privacy', enabled: true });
    if (!privacy.ok) hardening.push(`confidentialité refusée (${privacy.error ?? 'inconnu'})`);
  }

  await supabase.from('order_events').insert({
    order_id: orderId,
    type: 'domain_registered',
    message: `${domainName} enregistré chez DomainNameAPI (statut ${outcome.statusName || 'inconnu'}).${hardening.length ? ` ${hardening.join(', ')}.` : ''}`,
    metadata: { domain: domainName, domain_id: outcome.domainId ?? null, status: outcome.statusName ?? null, correlation_id: outcome.correlationId ?? null },
  });

  /* Le client apprend que son domaine existe au moment où il existe — avec le lien pour gérer
     ses DNS lui-même. Un échec d'e-mail ne remet pas en cause un domaine déjà enregistré. */
  if (order?.customer_email) {
    const base = (process.env.APP_URL || 'https://www.assavendo.store').replace(/\/$/, '');
    const locale = String((order as Record<string, unknown>).locale ?? 'fr') === 'en' ? 'en' : 'fr';
    await sendDomainActiveEmail({
      to: String(order.customer_email),
      domain: domainName,
      orderNumber: order.order_number ?? null,
      locale,
      expiresAt: outcome.expirationDate ? new Date(outcome.expirationDate).toISOString() : null,
      manageUrl: `${base}/${locale}/account/domains`,
    }).catch(() => null);
  }

  return {
    ok: true,
    domainName,
    statusName: outcome.statusName ?? null,
    domainId: outcome.domainId ?? null,
    expiresAt: outcome.expirationDate ?? null,
    correlationId: outcome.correlationId ?? null,
    needsAttention: outcome.statusName !== 'Active',
  };
}

export interface AutoRegisterSummary {
  attempted: number;
  registered: number;
  already: number;
  failed: { domain: string; code: string; message: string }[];
}

/**
 * Enregistre tous les domaines d'une commande payée. Ne lève jamais : un webhook Stripe ne doit
 * pas échouer parce que le registraire est indisponible — la commande garde la trace et
 * l'opérateur peut rejouer.
 */
export async function autoRegisterOrderDomains(supabase: SupabaseClient, orderId: string): Promise<AutoRegisterSummary> {
  const summary: AutoRegisterSummary = { attempted: 0, registered: 0, already: 0, failed: [] };

  const { data: order } = await supabase.from('orders').select('id, payment_status').eq('id', orderId).maybeSingle();
  if (!order || order.payment_status !== 'paid') return summary;

  const { data: items } = await supabase
    .from('order_items')
    .select('id, customer_input')
    .eq('order_id', orderId);

  for (const item of items ?? []) {
    const domainName = domainOf(item.customer_input);
    if (!DOMAIN_RE.test(domainName)) continue;
    summary.attempted += 1;
    try {
      const outcome = await registerOrderDomain(supabase, { orderId, orderItemId: String(item.id) });
      if (outcome.ok && outcome.already) summary.already += 1;
      else if (outcome.ok) summary.registered += 1;
      else summary.failed.push({ domain: outcome.domainName || domainName, code: outcome.code ?? 'unknown', message: outcome.message ?? '' });
    } catch (error) {
      summary.failed.push({ domain: domainName, code: 'exception', message: error instanceof Error ? error.message : 'unknown' });
    }
  }

  return summary;
}

/** Rafraîchit l'état d'un domaine déjà enregistré (lecture seule, 1 point de quota). */
export async function refreshDomainStatus(supabase: SupabaseClient, orderId: string, orderItemId: string) {
  const { data: item } = await supabase
    .from('order_items')
    .select('id, customer_input')
    .eq('id', orderItemId)
    .eq('order_id', orderId)
    .maybeSingle();
  const domainName = domainOf(item?.customer_input);
  if (!DOMAIN_RE.test(domainName)) return { ok: false as const, code: 'no_domain' };

  const info = await fetchDomainInfo(domainName);
  if (!info) return { ok: false as const, code: 'gateway_unreachable' };

  const now = new Date().toISOString();
  await supabase
    .from('domain_registrations')
    .update({
      dna_status: info.status,
      dna_status_reason: info.statusReason,
      expires_at: info.expirationDate ? new Date(info.expirationDate).toISOString() : null,
      checked_at: now,
      updated_at: now,
    })
    .eq('domain_name', domainName);

  return { ok: true as const, domainName, info };
}
