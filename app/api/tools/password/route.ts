import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { passwordStrength } from '../../../../lib/services/password';
import type { PasswordReport } from '../../../../lib/services/types';
import { limitRequest } from '../../../../lib/rate-limit';

export const dynamic = 'force-dynamic';
export const maxDuration = 20;

/**
 * Checks a password against the Have I Been Pwned range API using k-anonymity:
 * only the first 5 characters of the SHA-1 hash ever leave the server.
 */
export async function POST(request: NextRequest) {
  /* Le test passe par l'API publique de Have I Been Pwned : on évite d'en faire un proxy. */
  const limited = await limitRequest(request, 'password-check', { max: 40, windowMs: 10 * 60 * 1000 },
    { fr: 'Trop de tests. Réessayez dans quelques minutes.', en: 'Too many checks. Try again in a few minutes.' });
  if (limited) return limited;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request.' }, { status: 400 });
  }
  const locale = body.locale === 'en' ? 'en' : 'fr';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) {
    return NextResponse.json({ ok: false, error: locale === 'fr' ? 'Saisissez un mot de passe à tester.' : 'Enter a password to test.' }, { status: 400 });
  }
  if (password.length > 256) {
    return NextResponse.json({ ok: false, error: locale === 'fr' ? 'Mot de passe trop long.' : 'Password too long.' }, { status: 400 });
  }
  const strength = passwordStrength(password, locale);
  const sha1 = createHash('sha1').update(password).digest('hex').toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  let pwned: number | null = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'Add-Padding': 'true', 'user-agent': 'Assavendo-PasswordCheck/1.0' },
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (res.ok) {
      const text = await res.text();
      for (const line of text.split(/\r?\n/)) {
        const [hashSuffix, count] = line.trim().split(':');
        if (hashSuffix === suffix) {
          pwned = Number(count) || 0;
          break;
        }
      }
      if (pwned === null) pwned = 0;
    }
  } catch {
    pwned = null;
  }
  const report: PasswordReport = { checked: pwned !== null, pwned, strength };
  return NextResponse.json({ ok: true, report }, { headers: { 'cache-control': 'no-store' } });
}
