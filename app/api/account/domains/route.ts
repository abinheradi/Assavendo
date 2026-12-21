import { NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabase/server';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { applyDomainSetting, fetchAuthCode, fetchDomainInfo, updateNameServers } from '../../../../lib/domains/dna';
import { billingSummaryForEmail, createBillingPortalUrl, renewalBillingForEmail } from '../../../../lib/commerce/billing';

export const dynamic = 'force-dynamic';

/**
 * Espace client des domaines achetés.
 *
 * Le client qui paie un domaine le reçoit, et le gère : serveurs de noms, verrou de transfert,
 * confidentialité WHOIS, mode de renouvellement, code de transfert. Aucune réponse ne nomme le
 * registraire en amont — pour le client, la boutique est le registraire.
 *
 * Les réglages vivent chez le registraire ; `domain_registrations.management` n'est qu'un cache
 * d'affichage pour que l'écran s'ouvre quand la passerelle dort. Après chaque changement on
 * relit l'état réel : le client ne voit jamais une case cochée « parce qu'on l'a demandé ».
 */

const INFO_BUDGET_MS = 8_000;

interface StoredManagement {
  lockStatus?: boolean | null;
  privacyProtection?: boolean | null;
  renewalMode?: string | null;
  status?: string | null;
  statusReason?: string | null;
  remainingDays?: number | null;
  expiresAt?: string | null;
  checkedAt?: string | null;
}

interface RegistrationRow {
  id: string;
  domain_name: string;
  tld: string | null;
  state: string;
  dna_status: string | null;
  dna_status_reason: string | null;
  expires_at: string | null;
  nameservers: string[] | null;
  management: StoredManagement | null;
  created_at: string;
  order_id: string | null;
  orders: { id: string; order_number: string; customer_id: string | null; customer_email: string | null } | null;
}

const REGISTRATION_COLUMNS =
  'id,domain_name,tld,state,dna_status,dna_status_reason,expires_at,nameservers,management,created_at,order_id,orders(id,order_number,customer_id,customer_email)';

/** Une réponse du registraire ne doit jamais faire attendre l'écran plus que quelques secondes. */
async function withBudget<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise, guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Message client : jamais de code, jamais de vocabulaire de registraire. */
function friendly(error?: string, message?: string): string {
  const code = `${error || ''} ${message || ''}`;
  if (code.includes('10070')) return "Le domaine attend la validation de documents par le registre. Les changements seront possibles dès qu'il sera validé.";
  if (code.includes('Dns:10022') || code.includes('Dns:10025')) return 'Le registre exige entre 2 et 13 serveurs de noms pour ce domaine.';
  if (code.includes('Dns:10013')) return 'Deux serveurs de noms identiques ont été saisis.';
  if (code.includes('Dns:10005')) return 'Indiquez au moins deux serveurs de noms.';
  if (code.includes('Dnssec')) return "Le DNSSEC du domaine empêche la modification pour l'instant. Réessayez dans quelques minutes.";
  if (code.includes('Tld:10001')) return "Cette extension ne propose pas la confidentialité des données personnelles.";
  if (code.includes('10032')) return 'Le verrou ne peut pas être retiré pendant une procédure de changement de titulaire en cours.';
  if (code.includes('10016')) return "L'état du domaine ne permet pas ce changement pour le moment.";
  if (code.includes('10044') || code.includes('10007') || code.includes('1021')) return 'Domaine introuvable.';
  if (code.includes('gateway_unconfigured') || code.includes('gateway_unreachable')) return 'Le service est momentanément indisponible. Réessayez dans un instant.';
  return 'Le registre a refusé la demande. Réessayez ou contactez-nous si cela persiste.';
}

async function ownedDomain(domainName: string) {
  const supabase = await createClient();
  const { data: userData, error } = await supabase.auth.getUser();
  if (error || !userData?.user) return { error: NextResponse.json({ error: 'Connexion requise.' }, { status: 401 }) };
  const user = userData.user;
  const sb = createAdminClient();
  const { data, error: rowError } = await sb
    .from('domain_registrations')
    .select(REGISTRATION_COLUMNS)
    .eq('domain_name', domainName)
    .maybeSingle();
  if (rowError || !data) return { error: NextResponse.json({ error: 'Domaine introuvable.' }, { status: 404 }) };
  const row = data as unknown as RegistrationRow;
  const email = (user.email || '').toLowerCase();
  const order = row.orders;
  const owns = order ? order.customer_id === user.id || (!!email && (order.customer_email || '').toLowerCase() === email) : false;
  if (!owns) return { error: NextResponse.json({ error: 'Domaine introuvable.' }, { status: 404 }) };
  return { user, sb, row, order };
}

/** Quelles extensions vendent la confidentialité WHOIS — lu dans la grille, pas supposé. */
async function privacyAvailability(sb: ReturnType<typeof createAdminClient>): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>();
  try {
    const { data: product } = await sb.from('products').select('id').eq('slug', 'nom-de-domaine').maybeSingle();
    if (!product) return map;
    const { data: variants } = await sb
      .from('product_variants')
      .select('name_en,attributes')
      .eq('product_id', product.id);
    for (const variant of variants ?? []) {
      const attributes = (variant.attributes ?? {}) as Record<string, unknown>;
      const tld = String(attributes.tld ?? variant.name_en ?? '').toLowerCase();
      if (tld) map.set(tld, attributes.privacy_available === true);
    }
  } catch {
    /* Pas de grille : l'interrupteur reste masqué, jamais proposé à l'aveugle. */
  }
  return map;
}

export async function GET() {
  try {
    const supabase = await createClient();
    const { data: userData, error } = await supabase.auth.getUser();
    if (error || !userData?.user) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 });
    const user = userData.user;
    const email = (user.email || '').toLowerCase();
    const sb = createAdminClient();

    const { data: myOrders } = await sb
      .from('orders')
      .select('id')
      .or(`customer_id.eq.${user.id}${email ? `,and(customer_id.is.null,customer_email.eq.${email})` : ''}`)
      .limit(200);
    const orderIds = (myOrders ?? []).map((o) => o.id);
    if (!orderIds.length) return NextResponse.json({ domains: [] });

    const { data: rows, error: rowsError } = await sb
      .from('domain_registrations')
      .select(REGISTRATION_COLUMNS)
      .in('order_id', orderIds)
      .order('created_at', { ascending: false })
      .limit(200);
    if (rowsError) return NextResponse.json({ error: 'Impossible de charger vos domaines.' }, { status: 500 });

    const merged = new Map<string, RegistrationRow>();
    for (const row of (rows ?? []) as unknown as RegistrationRow[]) {
      merged.set(row.domain_name.toLowerCase(), row);
    }
    const list = Array.from(merged.values());

    /* État réel chez le registraire, en parallèle et sous budget : un domaine qui répond mal
       ne bloque pas les autres, et un cache froid n'empêche pas l'écran de s'ouvrir. */
    const live = new Map<string, Awaited<ReturnType<typeof fetchDomainInfo>>>();
    const active = list.filter((row) => row.state === 'registered');
    const answers = await Promise.all(
      active.map((row) => withBudget(fetchDomainInfo(row.domain_name), INFO_BUDGET_MS).catch(() => null)),
    );
    active.forEach((row, index) => {
      const answer = answers[index];
      if (answer) live.set(row.domain_name.toLowerCase(), answer);
    });

    const privacy = await privacyAvailability(sb);

    /* Dernier renouvellement payé par domaine : le client doit pouvoir retrouver sa facture
       sans écrire au support. */
    const renewalHistory = new Map<string, { amountMinor: number | null; currency: string | null; paidAt: string | null; invoiceUrl: string | null; invoiceNumber: string | null; termEnd: string | null }>();
    if (list.length) {
      const { data: renewals } = await sb
        .from('domain_renewals')
        .select('registration_id,amount_minor,currency,status,term_end,updated_at,invoice_hosted_url,invoice_pdf_url,invoice_id')
        .in('registration_id', list.map((row) => row.id ?? '').filter(Boolean))
        .eq('status', 'paid')
        .order('updated_at', { ascending: false })
        .limit(200);
      for (const renewal of renewals ?? []) {
        const key = String(renewal.registration_id);
        if (!renewalHistory.has(key)) {
          renewalHistory.set(key, {
            amountMinor: renewal.amount_minor ?? null,
            currency: renewal.currency ?? null,
            paidAt: renewal.updated_at ?? null,
            invoiceUrl: renewal.invoice_pdf_url || renewal.invoice_hosted_url || null,
            invoiceNumber: renewal.invoice_id ?? null,
            termEnd: renewal.term_end ?? null,
          });
        }
      }
    }

    /* Le cache est réécrit à chaque lecture réussie : il ne sert qu'en cas de passerelle muette. */
    const cacheWrites = active
      .map((row) => ({ row, info: live.get(row.domain_name.toLowerCase()) }))
      .filter((entry) => entry.info)
      .map(({ row, info }) => {
        const management: StoredManagement = {
          lockStatus: info?.lockStatus ?? null,
          privacyProtection: info?.privacyProtection ?? null,
          renewalMode: info?.renewalMode ?? null,
          status: info?.status ?? null,
          statusReason: info?.statusReason ?? null,
          remainingDays: info?.remainingDay ?? null,
          expiresAt: info?.expirationDate ?? null,
          checkedAt: new Date().toISOString(),
        };
        return sb.from('domain_registrations').update({ management }).eq('domain_name', row.domain_name);
      });
    if (cacheWrites.length) await Promise.allSettled(cacheWrites);

    const domains = list.map((row) => {
      const key = row.domain_name.toLowerCase();
      const info = live.get(key) ?? null;
      const cached = row.management ?? {};
      const tld = `.${(row.tld || row.domain_name.split('.').slice(1).join('.')).replace(/^\./, '')}`.toLowerCase();
      return {
        name: row.domain_name,
        tld,
        state: row.state,
        /* `active` = le registraire a enregistré ; l'état DNS peut différer (documents, hold). */
        status: info?.status ?? cached.status ?? row.dna_status,
        statusReason: info?.statusReason ?? cached.statusReason ?? row.dna_status_reason,
        expiresAt: info?.expirationDate ?? cached.expiresAt ?? row.expires_at,
        remainingDays: info?.remainingDay ?? cached.remainingDays ?? null,
        nameservers: info?.nameservers?.length ? info.nameservers : (Array.isArray(row.nameservers) ? row.nameservers : []),
        lockStatus: info?.lockStatus ?? cached.lockStatus ?? null,
        privacyProtection: info?.privacyProtection ?? cached.privacyProtection ?? null,
        renewalMode: info?.renewalMode ?? cached.renewalMode ?? null,
        privacyAvailable: privacy.get(tld) === true,
        live: Boolean(info),
        orderNumber: row.orders?.order_number ?? null,
        registeredAt: row.created_at,
        lastRenewal: renewalHistory.get(row.id) ?? null,
      };
    });

    /* La carte qui servira au renouvellement, et le mandat du client. Sans carte, l'écran
       propose d'en ajouter une au lieu d'afficher un interrupteur qui échouerait. */
    const billing = await billingSummaryForEmail(email);

    return NextResponse.json({
      domains,
      billing: { card: billing.card, consentAt: billing.consentAt },
    });
  } catch {
    return NextResponse.json({ error: 'Impossible de charger vos domaines.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      domain?: string;
      action?: string;
      nameServers?: unknown;
      locked?: unknown;
      enabled?: unknown;
      renewalMode?: unknown;
    };
    /* Portail Stripe : le client ajoute ou remplace sa carte lui-même, jamais nous. */
    if (body.action === 'billing-portal') {
      const supabaseAuth = await createClient();
      const { data: authUser } = await supabaseAuth.auth.getUser();
      const email = (authUser.user?.email || '').toLowerCase();
      if (!email) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 });
      const origin = new URL(request.url).origin;
      const url = await createBillingPortalUrl(email, `${origin}/fr/account`, 'fr');
      if (!url) {
        return NextResponse.json(
          { error: "Le gestionnaire de carte n'est pas disponible pour le moment. Réessayez dans un instant." },
          { status: 502 },
        );
      }
      return NextResponse.json({ url });
    }

    const domainName = String(body.domain || '').trim().toLowerCase();
    if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(domainName)) {
      return NextResponse.json({ error: 'Domaine invalide.' }, { status: 400 });
    }
    const owned = await ownedDomain(domainName);
    if ('error' in owned) return owned.error;
    const { sb, row } = owned;

    const patchCache = async (management: Partial<StoredManagement>) => {
      await sb
        .from('domain_registrations')
        .update({ management: { ...(row.management ?? {}), ...management, checkedAt: new Date().toISOString() } })
        .eq('domain_name', row.domain_name);
    };

    /* Le code de transfert n'est jamais stocké : régénéré à la demande, affiché une seule fois. */
    if (body.action === 'auth-code') {
      const result = await fetchAuthCode(domainName);
      if (!result.ok || !result.authCode) {
        return NextResponse.json({ error: friendly(result.error, result.message) }, { status: 502 });
      }
      return NextResponse.json({ authCode: result.authCode });
    }

    if (row.state !== 'registered') {
      return NextResponse.json(
        { error: "Le domaine n'est pas encore actif. Les réglages seront disponibles dès son activation." },
        { status: 409 },
      );
    }

    if (body.action === 'nameservers') {
      const list = (Array.isArray(body.nameServers) ? body.nameServers : [])
        .map((host) => String(host || '').trim().toLowerCase())
        .filter(Boolean);
      const unique = Array.from(new Set(list));
      if (unique.length < 2 || unique.length > 13) {
        return NextResponse.json({ error: 'Indiquez entre 2 et 13 serveurs de noms.' }, { status: 400 });
      }
      if (!unique.every((host) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host))) {
        return NextResponse.json({ error: 'Un serveur de noms est mal formé (ex. ns1.exemple.com).' }, { status: 400 });
      }
      const result = await updateNameServers(domainName, unique);
      if (!result.ok) return NextResponse.json({ error: friendly(result.error, result.message) }, { status: 502 });
      await sb.from('domain_registrations').update({ nameservers: unique, updated_at: new Date().toISOString() }).eq('domain_name', row.domain_name);
      return NextResponse.json({ ok: true, nameservers: unique });
    }

    if (body.action === 'lock') {
      if (typeof body.locked !== 'boolean') return NextResponse.json({ error: 'État du verrou manquant.' }, { status: 400 });
      const result = await applyDomainSetting(domainName, { kind: 'lock', locked: body.locked });
      if (!result.ok) return NextResponse.json({ error: friendly(result.error, result.message) }, { status: 502 });
      await patchCache({ lockStatus: body.locked });
      return NextResponse.json({ ok: true, lockStatus: body.locked });
    }

    if (body.action === 'privacy') {
      if (typeof body.enabled !== 'boolean') return NextResponse.json({ error: 'État de la confidentialité manquant.' }, { status: 400 });
      const result = await applyDomainSetting(domainName, { kind: 'privacy', enabled: body.enabled });
      if (!result.ok) return NextResponse.json({ error: friendly(result.error, result.message) }, { status: 502 });
      await patchCache({ privacyProtection: body.enabled });
      return NextResponse.json({ ok: true, privacyProtection: body.enabled });
    }

    if (body.action === 'renewal-mode') {
      const mode = String(body.renewalMode || '');
      if (mode === 'AutoRenew') {
        const supabaseAuth = await createClient();
        const { data: authUser } = await supabaseAuth.auth.getUser();
        const billing = await renewalBillingForEmail((authUser.user?.email || '').toLowerCase());
        if (!billing.ok) {
          const cardReady = billing.reason === 'no_card' || billing.reason === 'no_account';
          return NextResponse.json(
            {
              error: cardReady
                ? "Ajoutez d'abord un moyen de paiement : sans carte enregistrée, le renouvellement automatique ne peut pas être honoré."
                : "L'autorisation de renouvellement n'est pas enregistrée sur ce compte. Ajoutez ou mettez à jour votre carte pour l'activer.",
              code: 'card_required',
            },
            { status: 409 },
          );
        }
      }
      if (mode !== 'AutoRenew' && mode !== 'AutoExpire') {
        return NextResponse.json({ error: 'Mode de renouvellement inconnu.' }, { status: 400 });
      }
      const result = await applyDomainSetting(domainName, { kind: 'renewal', mode });
      if (!result.ok) return NextResponse.json({ error: friendly(result.error, result.message) }, { status: 502 });
      await patchCache({ renewalMode: mode });
      return NextResponse.json({ ok: true, renewalMode: mode });
    }

    return NextResponse.json({ error: 'Action inconnue.' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Demande impossible.' }, { status: 500 });
  }
}
