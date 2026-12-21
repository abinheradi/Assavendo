import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '../../../../lib/supabase/server';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Le profil du client, chez lui.
 *
 * Jusqu'ici le client ne pouvait rien corriger : un nom mal saisi, une adresse déménagée, un
 * téléphone oublié exigeaient de passer par le support. Ces informations sont aussi celles que
 * nous transmettons au registre pour un nom de domaine — une adresse fausse peut suspendre un
 * domaine. Le client doit donc pouvoir la corriger lui-même, avec des champs validés.
 */

const COUNTRY_RE = /^[A-Z]{2}$/;

function clean(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00A0]/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

export async function GET() {
  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  }
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  const user = userData.user;

  const [{ data: profile }, { data: addresses }] = await Promise.all([
    supabase.from('profiles').select('full_name,preferred_locale,email').eq('id', user.id).maybeSingle(),
    supabase
      .from('addresses')
      .select('id,kind,full_name,company,line1,line2,city,region,postal_code,country_code,phone,is_default')
      .eq('user_id', user.id)
      .order('is_default', { ascending: false }),
  ]);

  return NextResponse.json(
    {
      email: user.email ?? profile?.email ?? null,
      fullName: profile?.full_name ?? '',
      preferredLocale: profile?.preferred_locale ?? 'fr',
      addresses: addresses ?? [],
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function PATCH(request: NextRequest) {
  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
  }
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  const user = userData.user;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const fullName = clean(body.fullName, 120);
  const phone = clean(body.phone, 32);
  const line1 = clean(body.line1, 200);
  const city = clean(body.city, 80);
  const country = clean(body.country, 2).toUpperCase();

  if (body.fullName !== undefined && fullName.length < 2) {
    return NextResponse.json({ error: 'Votre nom est trop court.', field: 'fullName' }, { status: 400 });
  }
  if (country && !COUNTRY_RE.test(country)) {
    return NextResponse.json({ error: 'Choisissez un pays.', field: 'country' }, { status: 400 });
  }
  const wantsAddress = [line1, city, country, phone].some(Boolean);
  if (wantsAddress) {
    if (!line1 || !city || !country) {
      return NextResponse.json({ error: 'Une adresse a besoin d’une rue, d’une ville et d’un pays.', field: 'address' }, { status: 400 });
    }
    /* Le registre refuse une adresse sans téléphone joignable : on bloque ici plutôt que de
       découvrir le problème au moment d'enregistrer un domaine. */
    if (phone.replace(/\D/g, '').length < 7) {
      return NextResponse.json({ error: 'Un numéro de téléphone valide est requis pour une adresse.', field: 'phone' }, { status: 400 });
    }
  }

  const sb = createAdminClient();
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.fullName !== undefined) updates.full_name = fullName;
  if (body.preferredLocale === 'fr' || body.preferredLocale === 'en') updates.preferred_locale = body.preferredLocale;
  const { error: profileError } = await sb.from('profiles').upsert(
    { id: user.id, email: user.email ?? null, ...updates },
    { onConflict: 'id' },
  );
  if (profileError) {
    console.error('Profile update failed', profileError.message);
    return NextResponse.json({ error: 'Enregistrement impossible pour le moment.' }, { status: 500 });
  }

  if (wantsAddress) {
    const shipping = {
      user_id: user.id,
      kind: 'shipping',
      full_name: fullName || clean(body.addressFullName, 120) || null,
      company: clean(body.company, 120) || null,
      line1,
      line2: clean(body.line2, 200) || null,
      city,
      region: clean(body.region, 80) || null,
      postal_code: clean(body.postalCode, 20) || null,
      country_code: country,
      phone,
      is_default: true,
      updated_at: new Date().toISOString(),
    };
    const { data: existing } = await sb
      .from('addresses')
      .select('id')
      .eq('user_id', user.id)
      .eq('kind', 'shipping')
      .order('is_default', { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error: addressError } = existing
      ? await sb.from('addresses').update(shipping).eq('id', existing.id)
      : await sb.from('addresses').insert(shipping);
    if (addressError) {
      console.error('Address update failed', addressError.message);
      return NextResponse.json({ error: 'Adresse non enregistrée.' }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
