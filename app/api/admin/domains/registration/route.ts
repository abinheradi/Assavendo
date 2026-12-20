import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { buildDnaContacts, registrantFromMetadata, type RegistrantInput } from '../../../../../lib/domains/contacts';
import { fetchDomainInfo, registerDomain } from '../../../../../lib/domains/dna';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const DOMAIN_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Les serveurs de noms de la boutique chez DNA. Deux au minimum, sinon l'inscription échoue. */
function nameServers(): string[] {
  const configured = (process.env.DNA_NAMESERVERS || 'tr.apiname.com,eu.apiname.com')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return configured.length >= 2 ? configured : ['tr.apiname.com', 'eu.apiname.com'];
}

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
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
function registrantFor(order: Record<string, unknown>, body: Record<string, unknown>): RegistrantInput | null {
  const fromBody = body.registrant ? registrantFromMetadata(body.registrant) : null;
  if (fromBody) return fromBody;

  const metadata = (order.metadata ?? {}) as Record<string, unknown>;
  const fromOrder = metadata.registrant ? registrantFromMetadata(metadata.registrant) : null;
  if (fromOrder) return fromOrder;

  const address = (order.billing_address ?? order.shipping_address) as AddressRow | null;
  if (!address) return null;
  const phone = String(address.phone || '').replace(/\D/g, '');
  if (phone.length < 7) return null;
  /* L'indicatif n'est pas stocké séparément : on prend les deux chiffres de tête, ce qui
     couvre la Tanzanie (255) et la France (33) mais pas les indicatifs à un chiffre. Le
     formulaire de commande envoie désormais le pays de téléphone explicitement. */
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

export async function POST(request: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId : '';
  const orderItemId = typeof body.orderItemId === 'string' ? body.orderItemId : '';
  if (!orderId || !orderItemId) return NextResponse.json({ error: 'orderId and orderItemId are required.' }, { status: 400 });

  const { data: order } = await c.supabase
    .from('orders')
    .select('id, order_number, customer_email, payment_status, billing_address, shipping_address, metadata')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });

  const { data: item } = await c.supabase
    .from('order_items')
    .select('id, title_snapshot, customer_input, quantity')
    .eq('id', orderItemId)
    .eq('order_id', orderId)
    .maybeSingle();
  if (!item) return NextResponse.json({ error: 'Order line not found.' }, { status: 404 });

  const domainName = String(item.customer_input || '').trim().toLowerCase().replace(/\.$/, '');
  if (!DOMAIN_RE.test(domainName)) {
    return NextResponse.json({ error: 'This line carries no domain name.', code: 'no_domain' }, { status: 400 });
  }

  /* Un domaine payé puis inscrit deux fois, c'est deux débits pour un seul nom. */
  const { data: existing } = await c.supabase
    .from('domain_registrations')
    .select('id, state, dna_status, dna_domain_id, expires_at')
    .ilike('domain_name', domainName)
    .maybeSingle();
  if (existing?.state === 'registered') {
    return NextResponse.json({ error: 'This domain is already registered.', code: 'already_registered', registration: existing }, { status: 409 });
  }

  const registrant = registrantFor(order as Record<string, unknown>, body);
  if (!registrant) {
    return NextResponse.json(
      {
        error: 'Registrant details are incomplete: the registry needs a postal address, a city, a country and a phone number.',
        code: 'registrant_missing',
      },
      { status: 422 },
    );
  }
  const built = buildDnaContacts(registrant);
  if (!built.ok) {
    return NextResponse.json({ error: `Registrant details rejected: ${built.problem}`, code: 'registrant_invalid', field: built.problem }, { status: 422 });
  }

  const period = Number(body.period ?? 1);
  const servers = nameServers();

  await c.supabase.from('domain_registrations').upsert(
    {
      order_id: orderId,
      order_item_id: orderItemId,
      domain_name: domainName,
      tld: `.${domainName.split('.').pop() || ''}`,
      period: Number.isInteger(period) && period >= 1 && period <= 10 ? period : 1,
      state: 'pending',
      registrant,
      nameservers: servers,
      error_code: null,
      error_message: null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'domain_name' },
  );

  const outcome = await registerDomain({
    domainName,
    period: Number.isInteger(period) && period >= 1 && period <= 10 ? period : 1,
    nameServers: servers,
    contacts: built.contacts,
  });

  const now = new Date().toISOString();

  if (!outcome.ok) {
    await c.supabase
      .from('domain_registrations')
      .update({ state: 'failed', error_code: outcome.errorCode ?? null, error_message: outcome.errorMessage ?? null, correlation_id: outcome.correlationId ?? null, updated_at: now })
      .ilike('domain_name', domainName);
    await c.supabase.from('order_events').insert({
      order_id: orderId,
      type: 'domain_registration_failed',
      message: `Inscription de ${domainName} refusée par DomainNameAPI : ${outcome.errorMessage || outcome.errorCode || 'erreur inconnue'}`,
      metadata: { domain: domainName, error_code: outcome.errorCode ?? null, correlation_id: outcome.correlationId ?? null },
    });
    const hint = outcome.errorCode === 'paid_disabled'
      ? 'ALLOW_PAID n’est pas armé sur la passerelle Render.'
      : outcome.errorCode === 'gateway_unconfigured'
        ? 'DNA_GATEWAY_URL / DNA_GATEWAY_TOKEN manquent sur Vercel.'
        : outcome.errorCode ?? undefined;
    return NextResponse.json(
      { error: outcome.errorMessage || 'DomainNameAPI refused the registration.', code: outcome.errorCode ?? 'dna_error', hint, correlationId: outcome.correlationId },
      { status: 502 },
    );
  }

  await c.supabase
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
    .ilike('domain_name', domainName);

  if (outcome.domainId) {
    await c.supabase.from('order_items').update({ supplier_order_ref: outcome.domainId }).eq('id', orderItemId);
  }

  await c.supabase.from('order_events').insert({
    order_id: orderId,
    type: 'domain_registered',
    message: `${domainName} enregistré chez DomainNameAPI (statut ${outcome.statusName || 'inconnu'}).`,
    metadata: { domain: domainName, domain_id: outcome.domainId ?? null, status: outcome.statusName ?? null, correlation_id: outcome.correlationId ?? null },
  });

  return NextResponse.json({
    domainName,
    state: 'registered',
    dnaStatus: outcome.statusName ?? null,
    domainId: outcome.domainId ?? null,
    expiresAt: outcome.expirationDate ?? null,
    /* Un statut autre que Active n'est pas une erreur : le domaine attend des documents
       ou une validation de contact. On le dit au lieu de laisser croire que c'est fini. */
    needsAttention: outcome.statusName !== 'Active',
    correlationId: outcome.correlationId ?? null,
  });
}

/** Rafraîchit l'état d'un domaine déjà enregistré (lecture seule, 1 point de quota). */
export async function PUT(request: NextRequest) {
  const { c, r } = await guard();
  if (r) return r;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const orderId = typeof body.orderId === 'string' ? body.orderId : '';
  const orderItemId = typeof body.orderItemId === 'string' ? body.orderItemId : '';
  if (!orderId || !orderItemId) return NextResponse.json({ error: 'orderId and orderItemId are required.' }, { status: 400 });

  const { data: item } = await c.supabase
    .from('order_items')
    .select('id, customer_input')
    .eq('id', orderItemId)
    .eq('order_id', orderId)
    .maybeSingle();
  const domainName = String(item?.customer_input || '').trim().toLowerCase();
  if (!DOMAIN_RE.test(domainName)) return NextResponse.json({ error: 'This line carries no domain name.', code: 'no_domain' }, { status: 400 });

  const info = await fetchDomainInfo(domainName);
  if (!info) return NextResponse.json({ error: 'DomainNameAPI did not answer.', code: 'gateway_unreachable' }, { status: 502 });

  const now = new Date().toISOString();
  await c.supabase
    .from('domain_registrations')
    .update({
      dna_status: info.status,
      dna_status_reason: info.statusReason,
      expires_at: info.expirationDate ? new Date(info.expirationDate).toISOString() : null,
      checked_at: now,
      updated_at: now,
    })
    .ilike('domain_name', domainName);

  return NextResponse.json({ domainName, dnaStatus: info.status, statusReason: info.statusReason, expiresAt: info.expirationDate, remainingDay: info.remainingDay, nameservers: info.nameservers });
}
