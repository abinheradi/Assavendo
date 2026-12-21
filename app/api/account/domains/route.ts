import { NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabase/server';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { fetchAuthCode, updateNameServers } from '../../../../lib/domains/dna';

export const dynamic = 'force-dynamic';

/**
 * Espace client des domaines achetés.
 *
 * Le client qui paie un domaine le reçoit : il doit pouvoir changer ses serveurs de noms et
 * récupérer son code d'autorisation de transfert sans passer par nous. Aucune de ces réponses
 * ne nomme le registraire en amont — pour le client, la boutique est le registraire.
 *
 * La propriété est vérifiée à chaque appel : la ligne de domaine doit appartenir à une commande
 * dont le client est soit le titulaire du compte, soit l'acheteur invité avec le même e-mail.
 */

interface RegistrationRow {
  domain_name: string;
  tld: string | null;
  state: string;
  dna_status: string | null;
  dna_status_reason: string | null;
  expires_at: string | null;
  nameservers: string[] | null;
  created_at: string;
  order_id: string | null;
  orders: { id: string; order_number: string; customer_id: string | null; customer_email: string | null } | null;
}

async function ownedDomain(domainName: string) {
  const supabase = await createClient();
  const { data: userData, error } = await supabase.auth.getUser();
  if (error || !userData?.user) return { error: NextResponse.json({ error: 'Connexion requise.' }, { status: 401 }) };
  const user = userData.user;
  const sb = createAdminClient();
  const { data, error: rowError } = await sb
    .from('domain_registrations')
    .select('domain_name,tld,state,dna_status,dna_status_reason,expires_at,nameservers,created_at,order_id,orders(id,order_number,customer_id,customer_email)')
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

/** Message client, sans code ni vocabulaire de registraire. */
function friendly(error?: string, message?: string): string {
  const code = `${error || ''} ${message || ''}`;
  if (code.includes('10070')) return "Le domaine attend la validation de documents par le registre. Les changements seront possibles dès qu'il sera validé.";
  if (code.includes('Dns:10022') || code.includes('Dns:10025')) return 'Le registre exige entre 2 et 13 serveurs de noms pour ce domaine.';
  if (code.includes('Dns:10013')) return 'Deux serveurs de noms identiques ont été saisis.';
  if (code.includes('Dns:10005')) return 'Indiquez au moins deux serveurs de noms.';
  if (code.includes('Dnssec')) return "Le DNSSEC du domaine empêche la modification pour l'instant. Réessayez dans quelques minutes.";
  if (code.includes('10044') || code.includes('10007')) return 'Domaine introuvable.';
  if (code.includes('gateway_unconfigured') || code.includes('gateway_unreachable')) return 'Le service est momentanément indisponible. Réessayez dans un instant.';
  return "Le registre a refusé la demande. Réessayez ou contactez-nous si cela persiste.";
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
      .select('domain_name,tld,state,dna_status,dna_status_reason,expires_at,nameservers,created_at,order_id,orders(id,order_number,customer_id,customer_email)')
      .in('order_id', orderIds)
      .order('created_at', { ascending: false })
      .limit(200);
    if (rowsError) return NextResponse.json({ error: 'Impossible de charger vos domaines.' }, { status: 500 });

    const merged = new Map<string, RegistrationRow>();
    for (const row of (rows ?? []) as unknown as RegistrationRow[]) {
      merged.set(row.domain_name.toLowerCase(), row);
    }

    const domains = Array.from(merged.values()).map((row) => ({
      name: row.domain_name,
      tld: row.tld,
      state: row.state,
      status: row.dna_status,
      statusReason: row.dna_status_reason,
      expiresAt: row.expires_at,
      nameservers: Array.isArray(row.nameservers) ? row.nameservers : [],
      orderNumber: row.orders?.order_number ?? null,
      registeredAt: row.created_at,
    }));

    return NextResponse.json({ domains });
  } catch {
    return NextResponse.json({ error: 'Impossible de charger vos domaines.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { domain?: string; action?: string; nameServers?: unknown };
    const domainName = String(body.domain || '').trim().toLowerCase();
    if (!/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(domainName)) {
      return NextResponse.json({ error: 'Domaine invalide.' }, { status: 400 });
    }
    const owned = await ownedDomain(domainName);
    if ('error' in owned) return owned.error;
    const { sb, row } = owned;

    if (body.action === 'auth-code') {
      const result = await fetchAuthCode(domainName);
      if (!result.ok || !result.authCode) {
        return NextResponse.json({ error: friendly(result.error, result.message) }, { status: 502 });
      }
      // Le code n'est jamais stocké : il est régénéré à la demande et affiché une seule fois.
      return NextResponse.json({ authCode: result.authCode });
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
      if (row.state !== 'registered') {
        return NextResponse.json({ error: "Le domaine n'est pas encore actif. Les réglages seront disponibles dès son activation." }, { status: 409 });
      }
      const result = await updateNameServers(domainName, unique);
      if (!result.ok) return NextResponse.json({ error: friendly(result.error, result.message) }, { status: 502 });
      await sb.from('domain_registrations').update({ nameservers: unique, updated_at: new Date().toISOString() }).eq('domain_name', row.domain_name);
      return NextResponse.json({ ok: true, nameservers: unique });
    }

    return NextResponse.json({ error: 'Action inconnue.' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Demande impossible.' }, { status: 500 });
  }
}
