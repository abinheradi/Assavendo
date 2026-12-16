import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

/**
 * Ends an in-progress admin sign-in when the console page unloads (browser
 * back, tab close, link away) so an abandoned authenticator step never
 * leaves the caller connected on the storefront.
 *
 * Only the caller's own session is touched, and only while it is an
 * administrator session that has not reached the second factor (aal1):
 * a completed sign-in and any pre-existing customer session are kept.
 * Called via navigator.sendBeacon, so it must always answer 200.
 */
export async function POST() {
  try {
    const { supabase, user, isAdmin, aal2 } = await getAdminContext();
    if (user && isAdmin && !aal2) await supabase.auth.signOut();
  } catch { /* best effort: the beacon cannot read failures anyway */ }
  return NextResponse.json({ ok: true });
}
