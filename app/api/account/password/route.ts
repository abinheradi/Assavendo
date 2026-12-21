import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Changement de mot de passe.
 *
 * Un e-mail de réinitialisation plutôt qu'un champ « ancien / nouveau » : c'est vérifiable, ça
 * fonctionne aussi si le mot de passe est oublié, et ça ne laisse jamais un mot de passe
 * transiter par une page dont on ne maîtrise pas l'historique.
 */
export async function POST(request: NextRequest) {
  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  }
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user?.email) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 });

  let locale: 'fr' | 'en' = 'fr';
  try {
    const body = (await request.json()) as { locale?: string };
    if (body.locale === 'en') locale = 'en';
  } catch {
    /* corps facultatif */
  }

  const origin = new URL(request.url).origin;
  const { error } = await supabase.auth.resetPasswordForEmail(userData.user.email, {
    redirectTo: `${origin}/${locale}/account?reset=1`,
  });
  if (error) {
    console.error('Password reset failed', error.message);
    return NextResponse.json(
      { error: locale === 'fr' ? 'Envoi impossible pour le moment. Réessayez dans un instant.' : 'Could not send right now. Try again shortly.' },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true, email: userData.user.email });
}
