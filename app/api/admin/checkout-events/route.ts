import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Payment diagnostics for the console: the last checkout attempts with their
 * exact server-side outcome, plus the configuration flags that most often
 * explain a failure (Stripe key, service-role key, origin).
 */
export async function GET() {
  const ctx = await getAdminContext();
  if (!ctx.user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!ctx.aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  const config = {
    stripe: Boolean(process.env.STRIPE_SECRET_KEY),
    stripeWebhook: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
    serviceRole: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
    appUrl: process.env.APP_URL ?? null,
  };

  try {
    const sb = createAdminClient();
    const { data, error } = await sb
      .from('checkout_events')
      .select('id, created_at, stage, ok, quote_id, order_id, locale, status_code, message')
      .order('created_at', { ascending: false })
      .limit(25);
    if (error) return NextResponse.json({ config, events: [], error: error.message });
    return NextResponse.json({ config, events: data ?? [] });
  } catch (error) {
    return NextResponse.json({
      config,
      events: [],
      error: error instanceof Error ? error.message : 'Could not read checkout events.',
    });
  }
}
