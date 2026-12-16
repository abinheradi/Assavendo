import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { driveActiveRuns } from '../../../../lib/ai/engine';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Scheduler endpoint for AI automation (Vercel Cron or any external scheduler).
 * Protected by CRON_SECRET: Vercel sends `Authorization: Bearer $CRON_SECRET`;
 * a `?key=$CRON_SECRET` query parameter is also accepted for manual triggers.
 * Every invocation drives in-flight runs one polling step forward, which is what
 * lets asynchronous Manus agent tasks finish across function timeouts.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'Cron is not configured (CRON_SECRET missing).' }, { status: 503 });
  }
  const auth = request.headers.get('authorization') ?? '';
  const url = new URL(request.url);
  const provided = auth.startsWith('Bearer ') ? auth.slice(7).trim() : (url.searchParams.get('key') ?? '');
  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  const valid = a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
  if (!valid) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  try {
    const supabase = createAdminClient();
    const result = await driveActiveRuns(supabase, 50_000);
    return NextResponse.json({ ok: true, ...result, at: new Date().toISOString() });
  } catch (error) {
    console.error('AI cron failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Cron run failed.' }, { status: 500 });
  }
}
