import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../../lib/admin';
import { registrantFromMetadata, type RegistrantInput } from '../../../../../lib/domains/contacts';
import { refreshDomainStatus, registerOrderDomain } from '../../../../../lib/domains/registration';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function guard() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

/**
 * Rejoue l'enregistrement d'une ligne, à la main.
 *
 * Le parcours normal est automatique (webhook Stripe → `autoRegisterOrderDomains`) ; cette
 * route sert quand le registraire a refusé (solde épuisé, IP bloquée, pièces manquantes).
 * Même code, même idempotence : un domaine déjà enregistré n'est pas débité deux fois.
 */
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

  const override: RegistrantInput | null = body.registrant ? registrantFromMetadata(body.registrant) : null;
  const outcome = await registerOrderDomain(c.supabase, {
    orderId,
    orderItemId,
    period: Number(body.period ?? 1),
    registrant: override,
  });

  if (!outcome.ok) {
    const status = outcome.code === 'order_missing' || outcome.code === 'line_missing' ? 404
      : outcome.code === 'no_domain' ? 400
        : outcome.code?.startsWith('registrant_') ? 422
          : 502;
    const hint = outcome.code === 'paid_disabled'
      ? 'ALLOW_PAID n’est pas armé sur la passerelle Render.'
      : outcome.code === 'gateway_unconfigured'
        ? 'DNA_GATEWAY_URL / DNA_GATEWAY_TOKEN manquent sur Vercel.'
        : outcome.code ?? undefined;
    return NextResponse.json({ error: outcome.message, code: outcome.code, hint, correlationId: outcome.correlationId }, { status });
  }

  return NextResponse.json({
    domainName: outcome.domainName,
    /* `testMode` : la commande venait du mode test Stripe, rien n'est parti chez le registraire.
       L'écran le dit au lieu d'annoncer un enregistrement qui n'a pas eu lieu. */
    ...(outcome.testMode ? { testMode: true, state: 'test' as const } : { state: 'registered' as const }),
    already: Boolean(outcome.already),
    dnaStatus: outcome.statusName ?? null,
    domainId: outcome.domainId ?? null,
    expiresAt: outcome.expiresAt ?? null,
    /* Un statut autre que Active n'est pas une erreur : le domaine attend des documents ou une
       validation de contact. On le dit au lieu de laisser croire que c'est fini. */
    needsAttention: outcome.needsAttention === true,
    correlationId: outcome.correlationId ?? null,
  });
}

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

  const result = await refreshDomainStatus(c.supabase, orderId, orderItemId);
  if (!result.ok) {
    return result.code === 'no_domain'
      ? NextResponse.json({ error: 'This line carries no domain name.', code: 'no_domain' }, { status: 400 })
      : NextResponse.json({ error: 'DomainNameAPI did not answer.', code: 'gateway_unreachable' }, { status: 502 });
  }

  return NextResponse.json({
    domainName: result.domainName,
    dnaStatus: result.info.status,
    statusReason: result.info.statusReason,
    expiresAt: result.info.expirationDate,
    remainingDay: result.info.remainingDay,
    nameservers: result.info.nameservers,
  });
}
