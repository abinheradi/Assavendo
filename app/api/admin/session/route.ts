import { NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';

export const dynamic = 'force-dynamic';

/**
 * Reports the caller's session and role so the admin console can decide
 * before running any MFA flow: only administrators proceed; a valid
 * non-admin session is surfaced explicitly instead of being silently kept.
 * Exposes no store data — only the caller's own state.
 */
export async function GET() {
  const { user, isAdmin, aal2 } = await getAdminContext();
  if (!user) {
    return NextResponse.json({ signedIn: false, isAdmin: false, aal2: false, email: null });
  }
  return NextResponse.json({ signedIn: true, isAdmin, aal2, email: user.email ?? null });
}
