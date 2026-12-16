import { NextResponse } from 'next/server';
import { guardAdmin } from '../../../../lib/ai/guard';
import { loadSafeProviders, domainOrder } from '../../../../lib/ai/registry';
import { PROVIDER_PRESETS } from '../../../../lib/ai/presets';
import { canEncrypt } from '../../../../lib/ai/crypto';
import { normalizeOptions } from '../../../../lib/ai/engine';
import type { AiRunRow, SafeAiProvider } from '../../../../lib/ai/types';

export const dynamic = 'force-dynamic';

function trimRun(run: AiRunRow, full = false) {
  const log = Array.isArray(run.log) ? run.log : [];
  const trail = Array.isArray(run.trail) ? run.trail : [];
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
    trail: full ? trail : trail.slice(-12),
    log: full ? log.slice(-60) : log.slice(-6),
    drafts_created: run.drafts_created,
    started_at: run.started_at,
    finished_at: run.finished_at,
    created_at: run.created_at,
    updated_at: run.updated_at,
  };
}

function orderSummary(providers: SafeAiProvider[], domain: 'research' | 'drafting') {
  return domainOrder(providers, domain).map((p) => ({
    id: p.id,
    name: p.name,
    model: p.model,
    protocol: p.protocol,
    status: p.status,
    priority: p.priority,
  }));
}

export async function GET(request: Request) {
  const { c, r } = await guardAdmin();
  if (r) return r;
  const url = new URL(request.url);
  const runId = url.searchParams.get('run');

  try {
    if (runId) {
      const { data, error } = await c.supabase.from('ai_runs').select('*').eq('id', runId).maybeSingle();
      if (error || !data) return NextResponse.json({ error: 'Run not found.' }, { status: 404 });
      return NextResponse.json({ run: trimRun(data as AiRunRow, true) });
    }

    const [providers, runsRes, suppliersRes, categoriesRes, settingsRes] = await Promise.all([
      loadSafeProviders(c.supabase),
      c.supabase.from('ai_runs').select('*').order('created_at', { ascending: false }).limit(40),
      c.supabase.from('suppliers').select('id,name,status').order('name').limit(200),
      c.supabase.from('categories').select('id,slug,name_en,name_fr,active').order('sort_order').limit(100),
      c.supabase.from('store_settings').select('key,value').in('key', ['base_currency', 'store_country', 'default_margin_percent']),
    ]);
    if (runsRes.error) console.error('AI runs query failed', runsRes.error.message);
    const runs = ((runsRes.data ?? []) as AiRunRow[]).map((run) => trimRun(run, false));
    const settingMap = new Map<string, unknown>();
    for (const row of (settingsRes.data ?? []) as Array<{ key: string; value: unknown }>) settingMap.set(row.key, row.value);

    return NextResponse.json({
      providers,
      runs,
      order: {
        research: orderSummary(providers, 'research'),
        drafting: orderSummary(providers, 'drafting'),
      },
      meta: {
        presets: PROVIDER_PRESETS,
        suppliers: (suppliersRes.data ?? []).map((s: Record<string, unknown>) => ({ id: String(s.id), name: String(s.name), status: String(s.status) })),
        categories: (categoriesRes.data ?? []).map((cat: Record<string, unknown>) => ({
          id: String(cat.id),
          slug: String(cat.slug),
          name_en: String(cat.name_en),
          name_fr: String(cat.name_fr),
          active: cat.active !== false,
        })),
        store: {
          currency: String(settingMap.get('base_currency') ?? 'USD').toUpperCase(),
          country: String(settingMap.get('store_country') ?? 'GB').toUpperCase(),
          defaultMargin: Number(settingMap.get('default_margin_percent') ?? 0) || 0,
        },
        encryptionReady: canEncrypt(),
        cronConfigured: Boolean(process.env.CRON_SECRET),
      },
    });
  } catch (error) {
    console.error('AI overview failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Could not load the AI automation workspace.' }, { status: 500 });
  }
}
