import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { runDomainRenewals, sendRenewalReminders } from '../../../../lib/domains/renewal';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { loadDomainDefaults } from '../../../../lib/domains/settings';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : (new URL(request.url).searchParams.get('key') ?? '');
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/**
 * Renouvellement payé des domaines, une fois par jour.
 *
 * Le travail ne débite que si `RENEWALS_AUTOPILOT=1` : sans cette variable, il se contente de
 * constater (« would_charge ») et de remplir le journal. C'est volontaire — un déploiement ne
 * doit jamais pouvoir déclencher une série de débits imprévus. `?live=1` force l'exécution
 * réelle pour un test manuel (le secret cron reste exigé).
 */
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const live = params.get('live') === '1' ? true : params.get('dry') === '1' ? false : undefined;
  const limit = Number(params.get('limit') ?? '8');

  const job = params.get('job') ?? 'all';

  /* Les rappels passent en premier : prévenir avant de débiter, jamais l'inverse. */
  /* La fenêtre de renouvellement se règle dans Admin › Réglages › Noms de domaine. */
  const defaults = await loadDomainDefaults(createAdminClient());
  const reminders = job === 'renewals' ? null : await sendRenewalReminders({ limit: 40 });
  const renewals = job === 'reminders' ? null : await runDomainRenewals({
    limit: Number.isFinite(limit) ? limit : 8,
    horizonDays: defaults.renewalHorizonDays,
    live,
  });

  return NextResponse.json({ reminders, renewals });
}
