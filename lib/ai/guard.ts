/* Shared admin guard for the AI automation routes (same contract as the other admin APIs:
   401 signed out, 403 non-admin, 403 + mfaRequired without an AAL2 session). */

import { NextResponse } from 'next/server';
import { getAdminContext } from '../admin';

export async function guardAdmin() {
  const c = await getAdminContext();
  if (!c.user) return { c, r: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  if (!c.isAdmin) return { c, r: NextResponse.json({ error: 'Administrator access required.' }, { status: 403 }) };
  if (!c.aal2) return { c, r: NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 }) };
  return { c, r: null };
}

export function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
