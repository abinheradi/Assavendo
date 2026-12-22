import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient, createPublicClient, isSupabaseConfigured } from '../../../lib/supabase/admin';
import { limitRequest } from '../../../lib/rate-limit';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SLUG_RE = /^[a-z0-9-]{2,80}$/;
const TOOL_RE = /^[a-z-]{2,40}$/;

/** Trims, removes control characters and caps the length of visitor-supplied text. */
function clean(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00A0]/g, ' ')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

/**
 * Public contact endpoint used under every diagnostic problem/result and on the contact page.
 * Writes through the security-definer RPC av_submit_contact_request (anon key, RLS stays closed).
 * Body: { name, email, message, phone?, website?, locale?, source?, problemSlug?, problemTitle?, testTool?, testTarget?, company? (honeypot) }
 */
export async function POST(request: NextRequest) {
  /* Un formulaire de contact public est une porte ouverte au remplissage automatique. */
  const limited = await limitRequest(request, 'contact', { max: 5, windowMs: 10 * 60 * 1000, failClosed: true },
    { fr: 'Trop de messages envoyés. Réessayez dans quelques minutes.', en: 'Too many messages sent. Try again in a few minutes.' });
  if (limited) return limited;
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const locale = body.locale === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';

  // Honeypot field: real visitors never fill "company". Pretend success so bots do not retry.
  if (typeof body.company === 'string' && body.company.trim() !== '') {
    return NextResponse.json({ ok: true, id: null }, { status: 201 });
  }

  const name = clean(body.name, 120);
  const email = clean(body.email, 254).replace(/\s+/g, '').toLowerCase();
  const message = clean(body.message, 4000);
  const phone = clean(body.phone, 40) || null;
  const website = clean(body.website, 300) || null;
  const problemSlugRaw = clean(body.problemSlug, 80);
  const problemSlug = SLUG_RE.test(problemSlugRaw) ? problemSlugRaw : null;
  const problemTitle = clean(body.problemTitle, 200) || null;
  const testToolRaw = clean(body.testTool, 40);
  const testTool = TOOL_RE.test(testToolRaw) ? testToolRaw : null;
  const testTarget = clean(body.testTarget, 300) || null;
  const source = body.source === 'contact' ? 'contact' : 'services';

  if (name.length < 2) {
    return NextResponse.json({ error: fr ? 'Indiquez votre nom (2 caractères minimum).' : 'Please enter your name (at least 2 characters).', code: 'invalid_name' }, { status: 400 });
  }
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: fr ? 'Adresse e-mail invalide. Exemple : nom@domaine.com' : 'Invalid email address. Example: name@domain.com', code: 'invalid_email' }, { status: 400 });
  }
  if (message.length < 10) {
    return NextResponse.json({ error: fr ? 'Décrivez votre demande en quelques mots (10 caractères minimum).' : 'Please describe your request in a few words (at least 10 characters).', code: 'invalid_message' }, { status: 400 });
  }
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: fr ? 'Le formulaire de contact n’est pas encore disponible. Réessayez plus tard.' : 'The contact form is not available yet. Please try again later.' }, { status: 503 });
  }

  try {
    /* Rôle serveur : la fonction n'accepte plus d'appel direct avec la clé anonyme, sinon un
       script pouvait vider des demandes dans la base en contournant le plafond de la route. */
    const sb = createAdminClient();
    const { data, error } = await sb.rpc('av_submit_contact_request', {
      payload: {
        locale,
        name,
        email,
        phone,
        website,
        problemSlug,
        problemTitle,
        testTool,
        testTarget,
        message,
        source,
      },
    });
    if (error) {
      const msg = error.message || '';
      if (/invalid_name|invalid_email|invalid_message/.test(msg)) {
        return NextResponse.json({ error: fr ? 'Certaines informations sont incomplètes ou invalides.' : 'Some information is missing or invalid.', code: 'invalid_payload' }, { status: 400 });
      }
      console.error('contact request insert failed', msg);
      return NextResponse.json({ error: fr ? 'Votre message n’a pas pu être enregistré. Réessayez dans un instant.' : 'Your message could not be saved. Please try again shortly.' }, { status: 502 });
    }
    return NextResponse.json({ ok: true, id: data ?? null }, { status: 201, headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('contact request failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: fr ? 'Connexion impossible. Réessayez dans un instant.' : 'Connection failed. Please try again shortly.' }, { status: 500 });
  }
}
