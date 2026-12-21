import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabase/server';
import { createBillingPortalUrl } from '../../../../lib/commerce/billing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * « Gérer ma carte » et « Mes factures » : une seule porte, celle de Stripe.
 *
 * Le client y change sa carte, télécharge ses reçus et ses factures, et met à jour son adresse
 * de facturation — sans jamais nous écrire. Rien n'est stocké chez nous : Stripe reste le
 * document légal.
 */
export async function POST(request: NextRequest) {
  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  }
  const { data: userData } = await supabase.auth.getUser();
  const email = (userData?.user?.email || '').toLowerCase();
  if (!email) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 });

  let locale: 'fr' | 'en' = 'fr';
  let returnTo: string | null = null;
  try {
    const body = (await request.json()) as { locale?: string; return?: string };
    if (body.locale === 'en') locale = 'en';
    if (typeof body.return === 'string' && body.return.startsWith('/')) returnTo = body.return;
  } catch {
    /* corps facultatif */
  }

  const origin = new URL(request.url).origin;
  const url = await createBillingPortalUrl(email, `${origin}${returnTo ?? `/${locale}/account`}`, locale);
  if (!url) {
    return NextResponse.json(
      {
        error: locale === 'fr'
          ? "Le gestionnaire de carte n'est pas encore disponible : aucun moyen de paiement n'est encore enregistré sur ce compte."
          : 'The card manager is not available yet: no payment method is stored on this account.',
      },
      { status: 502 },
    );
  }
  return NextResponse.json({ url });
}
