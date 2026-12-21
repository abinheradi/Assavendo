import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Order tracking by order number + email (both required). Returns a narrow public projection. */
export async function POST(request: NextRequest) {
  /* Numéro de commande + e-mail : deux secrets devinables. Sans plafond, un script peut
     balayer les numéros d'une journée. */
  const limited = await limitRequest(request, 'order-lookup', { max: 10, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop de recherches. Réessayez dans quelques minutes.', en: 'Too many lookups. Try again in a few minutes.' });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber.trim().toUpperCase() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const locale = String(body.locale ?? 'fr') === 'en' ? 'en' : 'fr';
  if (!orderNumber || !email || !EMAIL_RE.test(email)) {
    return NextResponse.json(
      { error: locale === 'fr' ? 'Renseignez le numéro de commande et l’adresse e-mail utilisée.' : 'Enter the order number and the email used at checkout.' },
      { status: 400 },
    );
  }
  let sb;
  try {
    /* Clé de service : la fonction n'est plus exécutable par le rôle anonyme, sinon n'importe qui
       pouvait l'appeler en direct sur PostgREST en contournant le plafond de recherches. */
    sb = createAdminClient();
  } catch {
    /* Configuration absente ou incomplète : le client doit lire une indisponibilité temporaire,
       pas une erreur serveur. */
    return NextResponse.json(
      { error: locale === 'fr' ? 'Recherche momentanément indisponible.' : 'Lookup is temporarily unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const { data, error } = await sb.rpc('av_lookup_order', { p_number: orderNumber, p_email: email });
  if (error) {
    console.error('Order lookup failed', error.message);
    return NextResponse.json({ error: locale === 'fr' ? 'Recherche momentanément indisponible.' : 'Lookup is temporarily unavailable.' }, { status: 502 });
  }
  if (!data) {
    return NextResponse.json(
      { error: locale === 'fr' ? 'Aucune commande ne correspond à ces informations.' : 'No order matches these details.' },
      { status: 404 },
    );
  }
  return NextResponse.json({ order: data }, { headers: { 'Cache-Control': 'no-store' } });
}
