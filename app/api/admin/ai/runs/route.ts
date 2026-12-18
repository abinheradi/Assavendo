import { after, NextRequest, NextResponse } from 'next/server';
import { badRequest, guardAdmin, UUID_RE } from '../../../../../lib/ai/guard';
import { createRun, driveRun, normalizeOptions, PRODUCT_TYPE_OPTIONS } from '../../../../../lib/ai/engine';
import type { AiRunRow } from '../../../../../lib/ai/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function trimRun(run: AiRunRow, full = false) {
  return {
    id: run.id,
    kind: run.kind,
    status: run.status,
    stage: run.stage,
    supplier_id: run.supplier_id,
    category_id: run.category_id,
    brief: run.brief,
    options: normalizeOptions(run.options),
    progress: run.progress ?? {},
    candidates: full ? (Array.isArray(run.candidates) ? run.candidates : []) : (Array.isArray(run.candidates) ? run.candidates.slice(0, 10).map((c) => ({ title: c.title, source_url: c.source_url, cost_price: c.cost_price, currency: c.currency })) : []),
    result_summary: run.result_summary,
    error: run.error,
    trigger_source: run.trigger_source,
    provider_id: run.provider_id,
    draft_provider_id: run.draft_provider_id,
    agent_task_url: run.agent_task_url,
    trail: full ? (Array.isArray(run.trail) ? run.trail : []) : (Array.isArray(run.trail) ? run.trail.slice(-12) : []),
    log: full ? (Array.isArray(run.log) ? run.log.slice(-60) : []) : (Array.isArray(run.log) ? run.log.slice(-6) : []),
    drafts_created: run.drafts_created,
    requests: Number(run.requests ?? 0) || 0,
    tokens_in: Number(run.tokens_in ?? 0) || 0,
    tokens_out: Number(run.tokens_out ?? 0) || 0,
    cost_usd: Number(run.cost_usd ?? 0) || 0,
    started_at: run.started_at,
    finished_at: run.finished_at,
    created_at: run.created_at,
    updated_at: run.updated_at,
  };
}

export async function POST(request: NextRequest) {
  const { c, r } = await guardAdmin();
  if (r) return r;
  try {
    const b = (await request.json()) as Record<string, unknown>;
    const supplierId = typeof b.supplierId === 'string' && b.supplierId ? b.supplierId : null;
    if (supplierId && !UUID_RE.test(supplierId)) return badRequest('Invalid supplier.');
    if (supplierId) {
      const { data: supplier } = await c.supabase.from('suppliers').select('id,status').eq('id', supplierId).maybeSingle();
      if (!supplier) return badRequest('Supplier not found.');
      if ((supplier as { status: string }).status === 'paused') return badRequest('This supplier is paused — activate it or choose another one.');
    }
    const categoryId = typeof b.categoryId === 'string' && b.categoryId ? b.categoryId : null;
    if (categoryId && !UUID_RE.test(categoryId)) return badRequest('Invalid category.');
    const brief = String(b.brief ?? '').trim();
    if (brief.length > 2000) return badRequest('The brief is limited to 2000 characters.');
    const productType = String(b.productType ?? 'physical_dropship');
    if (!PRODUCT_TYPE_OPTIONS.includes(productType)) return badRequest('Invalid product type.');
    const count = Number(b.count ?? 5);
    if (!Number.isInteger(count) || count < 1 || count > 10) return badRequest('Number of products must be between 1 and 10.');
    const marginPercent = b.marginPercent === undefined || b.marginPercent === '' ? undefined : Number(b.marginPercent);
    if (marginPercent !== undefined && (!Number.isFinite(marginPercent) || marginPercent < 0 || marginPercent > 90)) {
      return badRequest('Margin must be between 0 and 90 percent.');
    }
    const language = b.language === 'en' ? 'en' : 'fr';

    const created = await createRun(c.supabase, {
      supplierId,
      categoryId,
      brief,
      options: {
        count,
        productType,
        marginPercent,
        researchMode: b.researchMode === 'agent_manus' || b.researchMode === 'chat' ? b.researchMode : 'auto',
        draftMode: b.draftMode === 'raw' ? 'raw' : 'ai',
        audit: b.audit === true,
        language,
      },
      requestedBy: c.user?.id ?? null,
      triggerSource: 'manual',
    });
    if ('error' in created) return NextResponse.json({ error: created.error }, { status: 400 });

    // Advance the run as far as this invocation allows (async agent runs return awaiting_agent).
    const driven = await driveRun(c.supabase, created.id, { deadlineAt: Date.now() + 45_000 });
    const { data: fresh } = await c.supabase.from('ai_runs').select('*').eq('id', created.id).maybeSingle();
    if (!fresh) return NextResponse.json({ error: 'Run created but could not be loaded.' }, { status: 500 });
    const run = trimRun(fresh as AiRunRow, true);
    /* Keep working after the response: an autonomous agent step takes minutes and
       the run used to stop dead as soon as the browser stopped polling. */
    const finished = 'skipped' in driven ? false : driven.done;
    if (!finished) {
      after(async () => {
        try {
          await driveRun(c.supabase, created.id, { deadlineAt: Date.now() + 45_000 });
        } catch {
          // the failure is recorded on the run itself
        }
      });
    }
    if ('skipped' in driven) return NextResponse.json({ run, done: false, pending: true }, { status: 201 });
    return NextResponse.json({ run, done: driven.done, pending: !driven.done }, { status: 201 });
  } catch (error) {
    console.error('AI run create failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Could not start the AI run.' }, { status: 500 });
  }
}

export async function DELETE() {
  const { c, r } = await guardAdmin();
  if (r) return r;
  try {
    // Preserve queued/running/awaiting-agent jobs. Product drafts are separate records and are never deleted here.
    const { data, error } = await c.supabase
      .from('ai_runs')
      .delete()
      .in('status', ['succeeded', 'partial', 'failed', 'cancelled'])
      .select('id');
    if (error) {
      console.error('AI run history delete failed', error.message);
      return NextResponse.json({ error: 'Could not clear completed AI history.' }, { status: 500 });
    }
    return NextResponse.json({ deleted: data?.length ?? 0, activeRetained: true, draftsRetained: true });
  } catch {
    return NextResponse.json({ error: 'Could not clear completed AI history.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const { c, r } = await guardAdmin();
  if (r) return r;
  try {
    const b = (await request.json()) as Record<string, unknown>;
    const id = String(b.id ?? '');
    if (!UUID_RE.test(id)) return badRequest('Invalid run id.');
    const action = String(b.action ?? 'advance');
    const { data: current } = await c.supabase.from('ai_runs').select('*').eq('id', id).maybeSingle();
    if (!current) return NextResponse.json({ error: 'Run not found.' }, { status: 404 });
    const row = current as AiRunRow;

    if (action === 'cancel') {
      if (['succeeded', 'partial', 'failed', 'cancelled'].includes(row.status)) {
        return NextResponse.json({ run: trimRun(row, true) });
      }
      // Clear the lock as part of the same write so an in-flight worker's CAS save cannot win
      // (saveRun filters on lock_epoch). The worker notices the ownership loss on its next save.
      await c.supabase.from('ai_runs').update({ status: 'cancelled', finished_at: new Date().toISOString(), lock_epoch: null }).eq('id', id);
      const { data: fresh } = await c.supabase.from('ai_runs').select('*').eq('id', id).maybeSingle();
      return NextResponse.json({ run: trimRun((fresh ?? row) as AiRunRow, true), done: true });
    }

    if (action === 'advance') {
      // Poll an awaiting run again: release a stale own lock is not needed (driveRun handles stale locks).
      const driven = await driveRun(c.supabase, id, { deadlineAt: Date.now() + 45_000 });
      const { data: fresh } = await c.supabase.from('ai_runs').select('*').eq('id', id).maybeSingle();
      const run = trimRun((fresh ?? row) as AiRunRow, true);
      if (!('skipped' in driven) && !driven.done) {
        after(async () => {
          try {
            await driveRun(c.supabase, id, { deadlineAt: Date.now() + 45_000 });
          } catch {
            // the failure is recorded on the run itself
          }
        });
      }
      if ('skipped' in driven) {
        return NextResponse.json({ run, done: false, pending: !['succeeded', 'partial', 'failed', 'cancelled'].includes(run.status), busy: true });
      }
      return NextResponse.json({ run, done: driven.done, pending: !driven.done });
    }

    return badRequest('Unknown run action.');
  } catch (error) {
    console.error('AI run update failed', error instanceof Error ? error.message : 'unknown');
    return badRequest('Invalid request body.');
  }
}
