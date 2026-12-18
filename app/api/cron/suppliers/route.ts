import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '../../../../lib/supabase/admin';
import { syncSupplier, type SyncResult } from '../../../../lib/sourcing/sync';
import { ingestPendingProductImages } from '../../../../lib/media/ingest';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Hard ceilings: the function must answer before the platform timeout. */
const MAX_PER_RUN = 8;
const TIME_BUDGET_MS = 40_000;
/** Absolute stop, below `maxDuration`, so the response always leaves the function. */
const DEADLINE_MS = 52_000;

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
 * Scheduled supplier synchronisation (Vercel Cron, daily — the Hobby plan rejects
 * sub-daily schedules, so the per-supplier interval is used to decide who is due).
 * Only suppliers with `sync_enabled = true` and a due interval are processed, oldest first,
 * so a large supplier list spreads over several invocations instead of timing out.
 */
export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Cron is not configured (CRON_SECRET missing).' }, { status: 503 });
  }
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  try {
    const supabase = createAdminClient();
    const { data: suppliers, error } = await supabase
      .from('suppliers')
      .select('id,name,feed_url,last_sync_at,sync_interval_minutes')
      .eq('sync_enabled', true)
      .order('last_sync_at', { ascending: true, nullsFirst: true })
      .limit(25);
    if (error) {
      console.error('Supplier sync query failed', error.message);
      return NextResponse.json({ error: 'Could not list suppliers to synchronise.' }, { status: 500 });
    }

    const now = Date.now();
    const due = ((suppliers ?? []) as Array<{ id: string; feed_url: string | null; last_sync_at: string | null; sync_interval_minutes: number | null }>)
      .filter((supplier) => Boolean(supplier.feed_url))
      .filter((supplier) => {
        if (!supplier.last_sync_at) return true;
        const interval = Math.max(5, Number(supplier.sync_interval_minutes ?? 60));
        const last = Date.parse(supplier.last_sync_at);
        return !Number.isFinite(last) || now - last >= interval * 60_000;
      })
      .slice(0, MAX_PER_RUN);

    const results: SyncResult[] = [];
    const started = Date.now();
    for (const supplier of due.slice(0, MAX_PER_RUN)) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      results.push(await syncSupplier(supabase, supplier.id));
    }

    /* Whatever time is left goes to listings whose photo is still borrowed from a supplier
       CDN. Same run, so a live product never waits for someone to press a button. */
    const remaining = DEADLINE_MS - (Date.now() - started);
    const images = remaining > 5_000
      ? await ingestPendingProductImages(supabase, { limit: 4, timeBudgetMs: Math.min(remaining - 3_000, 20_000) })
      : { checked: 0, moved: 0, failures: [] };

    return NextResponse.json({
      ok: true,
      processed: results.length,
      pending: Math.max(0, ((suppliers ?? []) as unknown[]).length - results.length),
      results,
      images,
      at: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Supplier cron failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Cron run failed.' }, { status: 500 });
  }
}
