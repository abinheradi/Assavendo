/* Orchestration engine for AI runs (supplier research → product drafts).
   A run is persisted in ai_runs and advanced step by step so it can resume after a
   Vercel function timeout:
     1. research — OpenAI-compatible chat providers (failover across all keys) or an
        autonomous Manus agent task (polled across scheduler passes with the same
        provider that created it).
     2. drafting — bilingual copy from a drafting provider, then one product row per
        candidate inserted with status='draft' (linked to the supplier).
   Every provider call goes through the failover router. Server-only. */

import type { SupabaseClient } from '@supabase/supabase-js';
import { getFxRate } from '../rates';
import { extractJsonObject } from './json';
import {
  assembleDraftRow,
  computeDraftPrice,
  DRAFT_INSERT_FIELDS,
  toMinor,
  uniqueSku,
  uniqueSlug,
} from './drafts';
import {
  buildDraftMessages,
  buildManusResearchPrompt,
  buildResearchMessages,
  fallbackDrafts,
  normalizeDraftResult,
  normalizeResearchResult,
  researchStructuredSchema,
  type CategoryOption,
  type SupplierProfile,
} from './prompts';
import { loadProviderRuntime } from './registry';
import {
  orderedForDomain,
  pollAgentTask,
  runChatAcrossProviders,
  nudgeAgentTask,
  startAgentAcrossProviders,
  type RouterAttempt,
} from './router';
import type {
  AiRunRow,
  DraftItem,
  LogEntry,
  ResearchCandidate,
  TrailEntry,
} from './types';

export type RunLanguage = 'fr' | 'en';

export interface RunOptions {
  count: number;
  productType: string;
  marginPercent: number;
  researchMode: 'auto' | 'agent_manus' | 'chat';
  draftMode: 'ai' | 'raw';
  language: RunLanguage;
  supplierId: string | null;
  categoryId: string | null;
  brief: string;
}

export const DEFAULT_RUN_OPTIONS: RunOptions = {
  count: 5,
  productType: 'physical_dropship',
  marginPercent: 30,
  researchMode: 'auto',
  draftMode: 'ai',
  language: 'fr',
  supplierId: null,
  categoryId: null,
  brief: '',
};

export const PRODUCT_TYPE_OPTIONS = ['physical_dropship', 'digital_download', 'digital_license', 'digital_subscription', 'web_service', 'bundle'];
export const RUN_LOCK_STALE_MS = 150_000;

const MAX_RESEARCH_BATCHES = 4;
const MAX_DRAFT_ROUNDS = 3;
const AGENT_POLL_TIMEOUT_S = 20 * 60;
const AGENT_NUDGE_AFTER_POLLS = 4;

export interface EngineCopy {
  noResearchProvider: string;
  noDraftingProvider: string;
  noProvidersAll: string;
  researchFailed: string;
  noCandidates: string;
  agentStartFailed: string;
  agentNoCandidates: string;
  agentFailed: string;
  agentTimeout: string;
  agentNudge: string;
  agentWaiting: string;
  agentStarted: string;
  agentFinished: string;
  researchChat: string;
  researchDone: (n: number) => string;
  draftingSkipped: string;
  draftingFailedAll: string;
  draftingFallback: string;
  draftCreated: (title: string) => string;
  draftFailed: (title: string, message: string) => string;
  summary: (n: number) => string;
  noDraftCreated: string;
  stoppedUnexpectedly: string;
}

const COPY: Record<RunLanguage, EngineCopy> = {
  fr: {
    noResearchProvider: 'Aucun fournisseur IA n’est prêt pour la recherche. Ajoutez une clé dans l’onglet Automatisation IA.',
    noDraftingProvider: 'Aucun fournisseur IA n’est prêt pour la rédaction. Ajoutez une clé dans l’onglet Automatisation IA.',
    noProvidersAll: 'Aucun fournisseur IA prêt — vérifiez les clés et les crédits.',
    researchFailed: 'La recherche a échoué sur tous les fournisseurs.',
    noCandidates: 'Les fournisseurs IA n’ont retourné aucun produit exploitable.',
    agentStartFailed: 'Impossible de démarrer une tâche Manus.',
    agentNoCandidates: 'L’agent Manus s’est arrêté sans retourner de produits. Réessayez ou passez en mode fournisseurs de chat.',
    agentFailed: 'La tâche de l’agent Manus a échoué.',
    agentTimeout: 'L’agent Manus n’a pas terminé en 20 minutes.',
    agentNudge: 'L’agent attendait une réponse — demande envoyée pour qu’il termine avec les produits trouvés.',
    agentWaiting: 'L’agent attend une action à confirmer : ouvrez la tâche dans Manus pour la valider (aucune action externe n’est approuvée automatiquement).',
    agentStarted: 'Tâche de recherche autonome Manus démarrée.',
    agentFinished: 'Recherche Manus terminée',
    researchChat: 'Recherche via les fournisseurs de chat.',
    researchDone: (n) => `Recherche : ${n} produit(s) trouvé(s). Préparation des brouillons.`,
    draftingSkipped: 'Rédaction ignorée (mode brut) : les brouillons sont construits directement depuis la recherche.',
    draftingFailedAll: 'La rédaction a échoué sur tous les fournisseurs — contenu construit depuis la recherche.',
    draftingFallback: 'Aucun fournisseur n’a produit de texte exploitable — contenu construit depuis la recherche.',
    draftCreated: (title) => `Brouillon créé : ${title}`,
    draftFailed: (title, message) => `Impossible de créer le brouillon « ${title} » : ${message}`,
    summary: (n) => `${n} brouillon(s) de produit préparé(s), à relire dans Produits.`,
    noDraftCreated: 'Aucun brouillon n’a pu être créé.',
    stoppedUnexpectedly: 'L’exécution IA s’est arrêtée de façon inattendue.',
  },
  en: {
    noResearchProvider: 'No AI provider is ready for research. Add a key in the AI automation tab.',
    noDraftingProvider: 'No AI provider is ready for drafting. Add a key in the AI automation tab.',
    noProvidersAll: 'No AI provider is ready — check keys and credits.',
    researchFailed: 'Research failed on every provider.',
    noCandidates: 'The AI providers returned no usable product.',
    agentStartFailed: 'Could not start a Manus agent task.',
    agentNoCandidates: 'The Manus agent stopped without returning products. Try again or switch to chat providers.',
    agentFailed: 'The Manus agent task failed.',
    agentTimeout: 'The Manus agent did not finish within 20 minutes.',
    agentNudge: 'The agent was waiting for input — asked it to finish with the products found so far.',
    agentWaiting: 'The agent is waiting for an action confirmation: open the task in Manus to review it (external actions are never approved automatically).',
    agentStarted: 'Autonomous Manus research task started.',
    agentFinished: 'Manus research finished',
    researchChat: 'Research through chat providers.',
    researchDone: (n) => `Research produced ${n} candidate(s). Preparing drafts.`,
    draftingSkipped: 'Drafting skipped (raw mode): drafts are built straight from the research.',
    draftingFailedAll: 'Drafting failed on every provider — content built from the research.',
    draftingFallback: 'No provider produced usable copy — content built from the research.',
    draftCreated: (title) => `Draft created: ${title}`,
    draftFailed: (title, message) => `Could not create draft “${title}”: ${message}`,
    summary: (n) => `${n} product draft(s) prepared, ready for review in Products.`,
    noDraftCreated: 'No draft product could be created.',
    stoppedUnexpectedly: 'The AI run stopped unexpectedly.',
  },
};

function copyFor(lang: RunLanguage): EngineCopy {
  return COPY[lang] ?? COPY.en;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function normalizeOptions(raw: unknown): RunOptions {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const intOr = (v: unknown, fallback: number, min: number, max: number) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  return {
    count: intOr(b.count, DEFAULT_RUN_OPTIONS.count, 1, 10),
    productType: PRODUCT_TYPE_OPTIONS.includes(String(b.productType)) ? String(b.productType) : DEFAULT_RUN_OPTIONS.productType,
    marginPercent: Number.isFinite(Number(b.marginPercent)) ? Math.min(90, Math.max(0, Number(b.marginPercent))) : DEFAULT_RUN_OPTIONS.marginPercent,
    researchMode: b.researchMode === 'agent_manus' || b.researchMode === 'chat' ? b.researchMode : 'auto',
    draftMode: b.draftMode === 'raw' ? 'raw' : 'ai',
    language: b.language === 'en' ? 'en' : 'fr',
    supplierId: typeof b.supplierId === 'string' && /^[0-9a-f-]{36}$/i.test(b.supplierId) ? b.supplierId : null,
    categoryId: typeof b.categoryId === 'string' && /^[0-9a-f-]{36}$/i.test(b.categoryId) ? b.categoryId : null,
    brief: String(b.brief ?? '').trim().slice(0, 2000),
  };
}

interface RunContext {
  supabase: SupabaseClient;
  runId: string;
  run: AiRunRow;
  options: RunOptions;
  copy: EngineCopy;
  trail: TrailEntry[];
  log: LogEntry[];
  epoch: number;
}

function entry(level: LogEntry['level'], message: string): LogEntry {
  return { at: nowIso(), level, message: message.slice(0, 600) };
}

function addLog(ctx: RunContext, level: LogEntry['level'], message: string): void {
  ctx.log = [...ctx.log.slice(-199), entry(level, message)];
}

function setCurrent(ctx: RunContext, stage: 'research' | 'drafting' | 'done', provider: string | null, model: string | null): void {
  const progress = { ...(ctx.run.progress ?? {}) } as Record<string, unknown>;
  progress.current = provider ? { stage, provider, model } : null;
  ctx.run = { ...ctx.run, progress };
}

/** Persists run fields only if this worker still owns the claim (lock_epoch match). */
async function saveRun(ctx: RunContext, patch: Partial<AiRunRow> & Record<string, unknown>): Promise<boolean> {
  const { data, error } = await ctx.supabase
    .from('ai_runs')
    .update({ ...patch, trail: ctx.trail, log: ctx.log, lock_epoch: ctx.epoch })
    .eq('id', ctx.runId)
    .eq('lock_epoch', ctx.epoch)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error('AI run save failed', error.message);
    return false;
  }
  if (!data) return false;
  ctx.run = { ...ctx.run, ...(patch as Partial<AiRunRow>), trail: ctx.trail, log: ctx.log };
  return true;
}

async function releaseLock(ctx: RunContext): Promise<void> {
  await ctx.supabase.from('ai_runs').update({ lock_epoch: null }).eq('id', ctx.runId).eq('lock_epoch', ctx.epoch);
}

const TERMINAL_STATUSES = ['succeeded', 'partial', 'failed', 'cancelled'];

/** Compare-and-set claim on a non-terminal run: only one worker can hold the lock. */
async function claimRun(supabase: SupabaseClient, snapshot: AiRunRow): Promise<number | null> {
  const epoch = Date.now();
  let query = supabase
    .from('ai_runs')
    .update({ lock_epoch: epoch })
    .eq('id', snapshot.id)
    .in('status', ['queued', 'running', 'awaiting_agent']);
  if (snapshot.lock_epoch === null || snapshot.lock_epoch === undefined) query = query.is('lock_epoch', null);
  else query = query.eq('lock_epoch', snapshot.lock_epoch);
  const { data } = await query.select('id').maybeSingle();
  return data ? epoch : null;
}

function makeContext(supabase: SupabaseClient, run: AiRunRow, epoch: number): RunContext {
  const options = normalizeOptions(run.options);
  return {
    supabase,
    runId: run.id,
    run: { ...run, progress: (run.progress && typeof run.progress === 'object' ? run.progress : {}) as Record<string, unknown> },
    options,
    copy: copyFor(options.language),
    trail: Array.isArray(run.trail) ? [...run.trail] : [],
    log: Array.isArray(run.log) ? [...run.log] : [],
    epoch,
  };
}

/* -------------------------------------------------------------------------- */
/* Lookups                                                                    */
/* -------------------------------------------------------------------------- */

async function loadSupplierProfile(supabase: SupabaseClient, supplierId: string | null): Promise<SupplierProfile | null> {
  if (!supplierId) return null;
  const { data } = await supabase.from('suppliers').select('id,name,shipping_regions,sla_days,contact_email').eq('id', supplierId).maybeSingle();
  if (!data) return null;
  const row = data as Record<string, unknown>;
  return {
    id: String(row.id),
    name: String(row.name ?? 'Supplier'),
    regions: Array.isArray(row.shipping_regions) ? (row.shipping_regions as unknown[]).filter((x): x is string => typeof x === 'string') : [],
    sla_days: row.sla_days === null || row.sla_days === undefined ? null : Number(row.sla_days),
  };
}

async function loadOtherSuppliers(supabase: SupabaseClient, excludeId: string | null): Promise<SupplierProfile[]> {
  const { data } = await supabase.from('suppliers').select('id,name,shipping_regions,sla_days,status').in('status', ['active', 'pending']).limit(30);
  return ((data ?? []) as Array<Record<string, unknown>>)
    .filter((s) => s.id !== excludeId)
    .map((s) => ({
      id: String(s.id),
      name: String(s.name ?? 'Supplier'),
      regions: Array.isArray(s.shipping_regions) ? (s.shipping_regions as unknown[]).filter((x): x is string => typeof x === 'string') : [],
      sla_days: s.sla_days === null || s.sla_days === undefined ? null : Number(s.sla_days),
    }));
}

async function loadCategories(supabase: SupabaseClient): Promise<CategoryOption[]> {
  const { data } = await supabase.from('categories').select('id,slug,name_en,name_fr').eq('active', true).order('sort_order').limit(100);
  return ((data ?? []) as Array<Record<string, unknown>>).map((c) => ({
    id: String(c.id),
    slug: String(c.slug),
    name_en: String(c.name_en),
    name_fr: String(c.name_fr),
  }));
}

async function loadStoreConfig(supabase: SupabaseClient): Promise<{ currency: string; country: string; defaultMargin: number }> {
  const { data } = await supabase.from('store_settings').select('key,value').in('key', ['base_currency', 'store_country', 'default_margin_percent']);
  const map = new Map<string, unknown>();
  for (const row of (data ?? []) as Array<{ key: string; value: unknown }>) map.set(row.key, row.value);
  const currency = String(map.get('base_currency') ?? 'USD').toUpperCase().slice(0, 3) || 'USD';
  const country = String(map.get('store_country') ?? 'GB').toUpperCase().slice(0, 2) || 'GB';
  const defaultMargin = Number(map.get('default_margin_percent') ?? 0) || 0;
  return { currency: /^[A-Z]{3}$/.test(currency) ? currency : 'USD', country: /^[A-Z]{2}$/.test(country) ? country : 'GB', defaultMargin };
}

function dedupeCandidates(existing: ResearchCandidate[], incoming: ResearchCandidate[]): ResearchCandidate[] {
  const seen = new Set(existing.map((c) => `${c.title.toLowerCase()}|${c.source_url ?? ''}`));
  const out = [...existing];
  for (const candidate of incoming) {
    const key = `${candidate.title.toLowerCase()}|${candidate.source_url ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Terminal states                                                            */
/* -------------------------------------------------------------------------- */

async function failRun(ctx: RunContext, message: string): Promise<void> {
  addLog(ctx, 'error', message);
  setCurrent(ctx, 'done', null, null);
  await saveRun(ctx, {
    status: 'failed',
    error: message.slice(0, 500),
    result_summary: null,
    finished_at: nowIso(),
    progress: ctx.run.progress,
  });
  await releaseLock(ctx);
}

/* -------------------------------------------------------------------------- */
/* Stage 1 — research                                                         */
/* -------------------------------------------------------------------------- */

interface ResearchInputs {
  supplier: SupplierProfile | null;
  others: SupplierProfile[];
  categories: CategoryOption[];
  currency: string;
  country: string;
}

async function researchWithChat(ctx: RunContext, inputs: ResearchInputs, deadlineAt?: number): Promise<ResearchCandidate[]> {
  const { supabase, options, trail } = ctx;
  const candidates: ResearchCandidate[] = [];
  const attempted = new Set<string>();
  let batches = 0;
  while (candidates.length < options.count && batches < MAX_RESEARCH_BATCHES) {
    if (deadlineAt && batches > 0 && Date.now() >= deadlineAt) {
      addLog(ctx, 'info', 'Time budget reached mid-research — continuing with the next pass.');
      break;
    }
    const remaining = options.count - candidates.length;
    const messages = buildResearchMessages({
      supplier: inputs.supplier,
      otherSuppliers: inputs.others,
      categories: inputs.categories,
      brief: options.brief,
      count: Math.min(remaining, 5),
      productType: options.productType,
      currency: inputs.currency,
      storeCountry: inputs.country,
      language: options.language,
    });
    let addedThisBatch = 0;
    let parsedOnce = false;
    for (let parseRound = 0; parseRound < 3 && !parsedOnce; parseRound++) {
      const result = await runChatAcrossProviders(supabase, 'research', messages, {
        stage: 'research',
        jsonMode: true,
        maxTokens: 2400,
        temperature: parseRound === 0 ? 0.4 : 0.1,
        trail,
        exclude: parseRound === 0 ? undefined : Array.from(attempted),
        onAttempt: async (attempt: RouterAttempt) => {
          attempted.add(attempt.providerId);
          setCurrent(ctx, 'research', attempt.provider, attempt.model);
          await saveRun(ctx, {
            provider_id: attempt.providerId,
            progress: ctx.run.progress,
          });
        },
      });
      if (!result.ok) {
        if (parseRound === 0) {
          addLog(ctx, 'error', `${ctx.copy.researchFailed} ${result.failure?.message ?? ''}`.trim());
        }
        break;
      }
      if (result.providerId) attempted.add(result.providerId);
      const parsed = extractJsonObject(result.content ?? '');
      if (!parsed) {
        addLog(ctx, 'warn', `Research reply from ${result.providerName} was not valid JSON — trying another provider.`);
        continue;
      }
      parsedOnce = true;
      const normalized = normalizeResearchResult(parsed, remaining);
      if (normalized.summary) {
        addLog(ctx, 'info', `Research note (${result.providerName}): ${normalized.summary.slice(0, 300)}`);
      }
      const merged = dedupeCandidates(candidates, normalized.candidates);
      addedThisBatch = merged.length - candidates.length;
      candidates.splice(0, candidates.length, ...merged);
    }
    batches += 1;
    if (!parsedOnce) {
      if (!candidates.length) throw new Error('NO_RESEARCH_CANDIDATES');
      break;
    }
    if (addedThisBatch === 0) break;
  }
  return candidates;
}

async function startAgent(ctx: RunContext, inputs: ResearchInputs): Promise<boolean> {
  const { supabase, options, trail } = ctx;
  const prompt = buildManusResearchPrompt({
    supplier: inputs.supplier,
    otherSuppliers: inputs.others,
    categories: inputs.categories,
    brief: options.brief,
    count: options.count,
    productType: options.productType,
    currency: inputs.currency,
    storeCountry: inputs.country,
    language: options.language,
  });
  const result = await startAgentAcrossProviders(supabase, prompt, researchStructuredSchema(), {
    title: `Assavendo research${inputs.supplier ? ` — ${inputs.supplier.name}` : ''}`,
    trail,
    onAttempt: async (attempt: RouterAttempt) => {
      setCurrent(ctx, 'research', attempt.provider, attempt.model);
      await saveRun(ctx, { provider_id: attempt.providerId, progress: ctx.run.progress });
    },
  });
  if (!result.ok || !result.taskId || !result.providerId) {
    addLog(ctx, 'error', `${ctx.copy.agentStartFailed} ${result.failure?.message ?? ''}`.trim());
    return false;
  }
  addLog(ctx, 'info', ctx.copy.agentStarted);
  setCurrent(ctx, 'research', result.providerName ?? 'Manus agent', null);
  await saveRun(ctx, {
    status: 'awaiting_agent',
    stage: 'research',
    provider_id: result.providerId,
    agent_task_id: result.taskId,
    agent_task_url: result.taskUrl ?? null,
    progress: { ...ctx.run.progress, agent_polls: 0, agent_nudges: 0, agent_status: 'running' },
  });
  return true;
}

function parseAgentOutput(info: { lastMessage: string | null; structured: Record<string, unknown> | null }, limit: number) {
  if (info.structured) {
    const normalized = normalizeResearchResult(info.structured, limit);
    if (normalized.candidates.length) return normalized;
  }
  if (info.lastMessage) {
    const parsed = extractJsonObject(info.lastMessage);
    if (parsed) {
      const normalized = normalizeResearchResult(parsed, limit);
      if (normalized.candidates.length) return normalized;
    }
  }
  return { candidates: [] as ResearchCandidate[], summary: '' };
}

/**
 * Polls the Manus task once, updates the run, and returns:
 * 'continue' (still working, lock released for next pass), 'done' (candidates saved),
 * or 'error' (message already logged on the run).
 */
async function pollAgent(ctx: RunContext): Promise<'continue' | 'done' | 'error'> {
  const { supabase, run } = ctx;
  if (!run.provider_id || !run.agent_task_id) {
    await failRun(ctx, ctx.copy.agentFailed);
    return 'error';
  }
  const progress = (run.progress ?? {}) as Record<string, unknown>;
  const polls = Number(progress.agent_polls ?? 0) + 1;
  const nudges = Number(progress.agent_nudges ?? 0);
  const startedAt = run.started_at ? new Date(run.started_at).getTime() : Date.now();
  const timedOut = Date.now() - startedAt > AGENT_POLL_TIMEOUT_S * 1000;

  const result = await pollAgentTask(supabase, run.provider_id, run.agent_task_id);
  if (!result.ok) {
    if (timedOut) {
      await failRun(ctx, `${ctx.copy.agentTimeout} ${result.failure.message}`.trim());
      return 'error';
    }
    addLog(ctx, 'warn', `Agent poll failed (will retry): ${result.failure.message}`);
    await saveRun(ctx, {
      status: 'awaiting_agent',
      progress: { ...progress, agent_polls: polls },
    });
    await releaseLock(ctx);
    return 'continue';
  }
  const info = result.info;

  if (info.status === 'stopped' && !info.hasRunningBackgroundJobs) {
    const parsed = parseAgentOutput(info, ctx.options.count);
    if (parsed.summary) addLog(ctx, 'info', `Agent note: ${parsed.summary.slice(0, 400)}`);
    if (!parsed.candidates.length) {
      if (info.structuredOk === false && info.structuredError) {
        addLog(ctx, 'warn', `Agent structured output failed: ${info.structuredError}`);
      }
      await failRun(ctx, ctx.copy.agentNoCandidates);
      return 'error';
    }
    const merged = dedupeCandidates(run.candidates ?? [], parsed.candidates).slice(0, ctx.options.count);
    addLog(ctx, 'info', `${ctx.copy.agentFinished}: ${merged.length} candidate(s).`);
    setCurrent(ctx, 'research', null, null);
    await saveRun(ctx, {
      status: 'running',
      stage: 'research',
      candidates: merged,
      agent_task_url: info.taskUrl ?? run.agent_task_url,
      progress: {
        ...progress,
        agent_polls: polls,
        agent_status: info.status,
        agent_credits_used: info.creditsUsed,
      },
    });
    return 'done';
  }

  if (info.status === 'error') {
    await failRun(ctx, `${ctx.copy.agentFailed} ${info.structuredError ?? ''}`.trim());
    return 'error';
  }

  if (timedOut) {
    await failRun(ctx, ctx.copy.agentTimeout);
    return 'error';
  }

  // Waiting: never confirm external actions automatically; only nudge plain questions.
  let nudged = nudges;
  const shouldNudge =
    info.status === 'waiting' &&
    info.waitType !== 'addonInteraction' &&
    nudges < 2 &&
    (polls >= AGENT_NUDGE_AFTER_POLLS || (polls === 1 && info.waitType === 'messageAskUser'));
  if (shouldNudge) {
    const sent = await nudgeAgentTask(supabase, run.provider_id, run.agent_task_id, ctx.copy.agentNudge);
    if (sent.ok) {
      nudged += 1;
      addLog(ctx, 'info', ctx.copy.agentNudge);
    } else {
      addLog(ctx, 'warn', ctx.copy.agentWaiting);
    }
  }

  addLog(ctx, 'info', info.status === 'running'
    ? `Agent working… (poll ${polls})`
    : `Agent status: ${info.status}${info.waitType ? ` — waiting for ${info.waitType}` : ''}. Will poll again on the next pass.`);
  setCurrent(ctx, 'research', run.agent_task_id ? 'Manus agent' : null, null);
  await saveRun(ctx, {
    status: 'awaiting_agent',
    agent_task_url: info.taskUrl ?? run.agent_task_url,
    progress: {
      ...progress,
      agent_polls: polls,
      agent_nudges: nudged,
      agent_status: info.status,
      agent_wait_type: info.waitType,
    },
  });
  await releaseLock(ctx);
  return 'continue';
}

/* -------------------------------------------------------------------------- */
/* Stage 2 — drafting & draft product creation                                */
/* -------------------------------------------------------------------------- */

async function draftAndCreateProducts(ctx: RunContext, inputs: ResearchInputs, defaultMargin: number): Promise<number> {
  const { supabase, options, trail } = ctx;
  const candidates = ctx.run.candidates ?? [];
  if (!candidates.length) return 0;

  let drafts: DraftItem[] = [];
  let draftingProviderId: string | null = null;

  if (options.draftMode === 'raw') {
    drafts = fallbackDrafts(candidates);
    addLog(ctx, 'info', ctx.copy.draftingSkipped);
  } else {
    const attempted = new Set<string>();
    for (let round = 0; round < MAX_DRAFT_ROUNDS && !drafts.length; round++) {
      const budget = Math.min(3200, Math.max(900, 300 * candidates.length + 500));
      const result = await runChatAcrossProviders(
        supabase,
        'drafting',
        buildDraftMessages(candidates, {
          supplierName: inputs.supplier?.name ?? null,
          currency: inputs.currency,
          categories: inputs.categories,
          language: options.language,
        }),
        {
          stage: 'drafting',
          jsonMode: true,
          maxTokens: budget,
          temperature: round === 0 ? 0.5 : 0.2,
          trail,
          exclude: round === 0 ? undefined : Array.from(attempted),
          onAttempt: async (attempt: RouterAttempt) => {
            attempted.add(attempt.providerId);
            setCurrent(ctx, 'drafting', attempt.provider, attempt.model);
            await saveRun(ctx, {
              draft_provider_id: attempt.providerId,
              progress: ctx.run.progress,
            });
          },
        },
      );
      if (!result.ok) {
        addLog(ctx, 'warn', `${ctx.copy.draftingFailedAll} ${result.failure?.message ?? ''}`.trim());
        break;
      }
      if (result.providerId) attempted.add(result.providerId);
      const parsed = extractJsonObject(result.content ?? '');
      if (!parsed) {
        addLog(ctx, 'warn', `Drafting reply from ${result.providerName} was not valid JSON — trying another provider.`);
        continue;
      }
      const normalized = normalizeDraftResult(parsed, candidates);
      if (!normalized.some((d) => d.title_en && d.description_en)) {
        addLog(ctx, 'warn', `Drafting reply from ${result.providerName} contained no usable draft — trying another provider.`);
        continue;
      }
      drafts = normalized;
      draftingProviderId = result.providerId ?? null;
    }
    if (!drafts.length) {
      drafts = fallbackDrafts(candidates);
      addLog(ctx, 'warn', ctx.copy.draftingFallback);
    }
  }

  const categoryMap = new Map<string, string>();
  for (const c of inputs.categories) {
    categoryMap.set(c.slug, c.id);
    categoryMap.set(c.id, c.id);
  }
  const defaultCategoryId = options.categoryId && inputs.categories.some((c) => c.id === options.categoryId) ? options.categoryId : null;
  const byIndex = new Map<number, DraftItem>();
  for (const d of drafts) byIndex.set(d.index, d);

  let created = 0;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const draft = byIndex.get(i + 1) ?? fallbackDrafts([candidate])[0];

    let candidateCurrency = (candidate.currency || inputs.currency).toUpperCase();
    if (!/^[A-Z]{3}$/.test(candidateCurrency)) candidateCurrency = inputs.currency;
    let costMinor = toMinor(candidate.cost_price, candidateCurrency);
    if (costMinor !== null && candidateCurrency !== inputs.currency) {
      try {
        const fx = await getFxRate(candidateCurrency, inputs.currency);
        if (fx.rate > 0) costMinor = Math.round(costMinor * fx.rate);
      } catch {
        costMinor = null;
      }
    }
    const effectiveMargin = options.marginPercent > 0 ? options.marginPercent : defaultMargin;
    const basePriceMinor = computeDraftPrice(costMinor, draft.suggested_price, inputs.currency, options.marginPercent, defaultMargin);

    let slug = await uniqueSlug(supabase, draft.title_en || candidate.title);
    let sku = await uniqueSku(supabase, draft.sku ?? candidate.supplier_sku, 'AI');
    const content = {
      title_en: draft.title_en,
      title_fr: draft.title_fr,
      short_description_en: draft.short_description_en,
      short_description_fr: draft.short_description_fr,
      description_en: draft.description_en,
      description_fr: draft.description_fr,
      tags: draft.tags,
      sku,
      unit_label: draft.unit_label || 'unit',
      category_id: draft.category_slug ? categoryMap.get(draft.category_slug) ?? null : null,
      image_url: draft.image_url ?? candidate.image_url ?? null,
      gallery: [] as string[],
      suggested_price: draft.suggested_price,
    };
    let row = assembleDraftRow(
      content,
      {
        supplierId: inputs.supplier?.id ?? options.supplierId ?? null,
        supplierName: inputs.supplier?.name ?? '',
        supplierSku: candidate.supplier_sku ?? null,
        costMinor,
        currency: inputs.currency,
        productType: options.productType,
        marginPercent: effectiveMargin,
        categoryMap,
        defaultCategoryId,
        campaignTag: 'ai-sourcing',
      },
      slug,
      sku,
      basePriceMinor,
    );

    let inserted = false;
    for (let attempt = 0; attempt < 3 && !inserted; attempt++) {
      const payload: Record<string, unknown> = {};
      for (const field of DRAFT_INSERT_FIELDS) payload[field] = (row as unknown as Record<string, unknown>)[field];
      const { error } = await supabase.from('products').insert(payload).select('id').maybeSingle();
      if (!error) {
        inserted = true;
        created += 1;
        addLog(ctx, 'info', ctx.copy.draftCreated(row.title_en));
        break;
      }
      if (/slug/i.test(error.message)) {
        slug = await uniqueSlug(supabase, `${slug}-${attempt + 2}`);
        row = { ...row, slug };
      } else if (/sku/i.test(error.message)) {
        sku = await uniqueSku(supabase, `${draft.sku ?? candidate.supplier_sku ?? 'AI'}-${attempt + 2}`, 'AI');
        row = { ...row, sku };
      } else {
        addLog(ctx, 'error', ctx.copy.draftFailed(row.title_en, error.message.slice(0, 200)));
        break;
      }
    }
  }

  if (draftingProviderId) {
    await saveRun(ctx, { draft_provider_id: draftingProviderId });
  }
  return created;
}

async function runDraftingStage(ctx: RunContext, inputs: ResearchInputs, defaultMargin: number): Promise<void> {
  if (!ctx.run.candidates?.length) {
    await failRun(ctx, ctx.copy.noCandidates);
    return;
  }
  const created = await draftAndCreateProducts(ctx, inputs, defaultMargin);
  const ok = created > 0;
  const message = ok ? ctx.copy.summary(created) : ctx.copy.noDraftCreated;
  if (!ok) addLog(ctx, 'error', message);
  setCurrent(ctx, 'done', null, null);
  const progress = { ...(ctx.run.progress ?? {}), current: null, drafting: { created } } as Record<string, unknown>;
  await saveRun(ctx, {
    status: ok ? 'succeeded' : 'partial',
    stage: 'done',
    drafts_created: created,
    result_summary: ok ? message : null,
    error: ok ? null : message,
    finished_at: nowIso(),
    progress,
  });
  await releaseLock(ctx);
}

/* -------------------------------------------------------------------------- */
/* Driver                                                                     */
/* -------------------------------------------------------------------------- */

export type DriveResult =
  | { skipped: true }
  | { done: boolean; ok: boolean; run: AiRunRow; status: string };

/**
 * Advances a queued/running/awaiting run as far as the current invocation allows.
 * Returns { skipped: true } when another worker holds the lock or the run is terminal.
 * Returns { done: false } when the run awaits a Manus agent (call again shortly).
 */
export interface DriveOptions {
  /** Soft deadline (epoch ms) for this invocation; the run is resumable past it. */
  deadlineAt?: number;
}

export async function driveRun(supabase: SupabaseClient, runId: string, driveOpts: DriveOptions = {}): Promise<DriveResult> {
  const deadlineAt = driveOpts.deadlineAt;
  const { data: snapshotData } = await supabase.from('ai_runs').select('*').eq('id', runId).maybeSingle();
  if (!snapshotData) return { skipped: true };
  const snapshot = snapshotData as AiRunRow;
  if (TERMINAL_STATUSES.includes(snapshot.status)) {
    return { done: true, ok: snapshot.status === 'succeeded', run: snapshot, status: snapshot.status };
  }
  if (snapshot.lock_epoch !== null && snapshot.lock_epoch !== undefined && Date.now() - Number(snapshot.lock_epoch) < RUN_LOCK_STALE_MS) {
    return { skipped: true };
  }
  const epoch = await claimRun(supabase, snapshot);
  if (epoch === null) return { skipped: true };
  const ctx = makeContext(supabase, snapshot, epoch);
  const status = ctx.run.status;
  try {
    const supplier = await loadSupplierProfile(supabase, ctx.options.supplierId);
    const others = await loadOtherSuppliers(supabase, ctx.options.supplierId);
    const categories = await loadCategories(supabase);
    const store = await loadStoreConfig(supabase);
    const inputs: ResearchInputs = { supplier, others, categories, currency: store.currency, country: store.country };

    // Already researched (crash, timeout or time budget between stages): go to drafting.
    if ((status === 'running' || status === 'queued') && (ctx.run.stage === 'drafting' || (ctx.run.candidates?.length ?? 0) > 0)) {
      if (deadlineAt && Date.now() >= deadlineAt) {
        await saveRun(ctx, { status: 'running', stage: 'drafting' });
        await releaseLock(ctx);
        return { done: false, ok: false, run: ctx.run, status: ctx.run.status };
      }
      await saveRun(ctx, { status: 'running', stage: 'drafting', started_at: ctx.run.started_at ?? nowIso() });
      await runDraftingStage(ctx, inputs, store.defaultMargin);
      return { done: true, ok: ctx.run.status === 'succeeded', run: ctx.run, status: ctx.run.status };
    }

    // Resuming an awaiting agent task: poll it once.
    if (status === 'awaiting_agent' && ctx.run.agent_task_id) {
      const outcome = await pollAgent(ctx);
      if (outcome === 'continue') return { done: false, ok: false, run: ctx.run, status: ctx.run.status };
      if (outcome === 'error') return { done: true, ok: false, run: ctx.run, status: ctx.run.status };
      await saveRun(ctx, { status: 'running', stage: 'drafting', progress: ctx.run.progress });
      if (deadlineAt && Date.now() >= deadlineAt) {
        await releaseLock(ctx);
        return { done: false, ok: false, run: ctx.run, status: ctx.run.status };
      }
      await runDraftingStage(ctx, inputs, store.defaultMargin);
      return { done: true, ok: ctx.run.status === 'succeeded', run: ctx.run, status: ctx.run.status };
    }

    // Fresh research.
    await saveRun(ctx, {
      status: 'running',
      started_at: ctx.run.started_at ?? nowIso(),
      error: null,
      progress: { ...(ctx.run.progress ?? {}), current: null, started: ctx.run.started_at ?? nowIso() },
    });

    const runtimes = await orderedForDomain(await loadProviderRuntime(supabase), 'research');
    const hasManus = runtimes.some((p) => p.protocol === 'manus_agent');
    const hasChat = runtimes.some((p) => p.protocol === 'openai_chat');
    if (!hasManus && !hasChat) {
      await failRun(ctx, ctx.copy.noResearchProvider);
      return { done: true, ok: false, run: ctx.run, status: ctx.run.status };
    }

    const useAgent =
      hasManus &&
      (ctx.options.researchMode === 'agent_manus' ||
        (ctx.options.researchMode === 'auto' && (!hasChat || ctx.options.productType === 'physical_dropship')));
    const fallbackToChat = hasChat && ctx.options.researchMode !== 'agent_manus';

    if (useAgent) {
      const started = await startAgent(ctx, inputs);
      if (started) {
        const outcome = await pollAgent(ctx);
        if (outcome === 'continue') return { done: false, ok: false, run: ctx.run, status: ctx.run.status };
        if (outcome === 'error') return { done: true, ok: false, run: ctx.run, status: ctx.run.status };
        await saveRun(ctx, { status: 'running', stage: 'drafting', progress: ctx.run.progress });
        await runDraftingStage(ctx, inputs, store.defaultMargin);
        return { done: true, ok: ctx.run.status === 'succeeded', run: ctx.run, status: ctx.run.status };
      }
      if (!fallbackToChat) {
        await failRun(ctx, ctx.copy.agentStartFailed);
        return { done: true, ok: false, run: ctx.run, status: ctx.run.status };
      }
      addLog(ctx, 'warn', 'Manus agent could not start — falling back to chat providers.');
    }

    if (!hasChat) {
      await failRun(ctx, ctx.copy.noResearchProvider);
      return { done: true, ok: false, run: ctx.run, status: ctx.run.status };
    }
    addLog(ctx, 'info', ctx.copy.researchChat);
    let candidates: ResearchCandidate[] = [];
    try {
      candidates = await researchWithChat(ctx, inputs, deadlineAt);
    } catch {
      await failRun(ctx, ctx.copy.researchFailed);
      return { done: true, ok: false, run: ctx.run, status: ctx.run.status };
    }
    if (!candidates.length) {
      await failRun(ctx, ctx.copy.noCandidates);
      return { done: true, ok: false, run: ctx.run, status: ctx.run.status };
    }
    addLog(ctx, 'info', ctx.copy.researchDone(candidates.length));
    setCurrent(ctx, 'research', null, null);
    await saveRun(ctx, {
      status: 'running',
      stage: 'drafting',
      candidates: candidates.slice(0, ctx.options.count),
      progress: { ...(ctx.run.progress ?? {}), current: null, research: { candidates: candidates.length } },
    });
    if (deadlineAt && Date.now() >= deadlineAt) {
      // Let the caller/client (or the scheduler) run the drafting stage in a fresh invocation.
      addLog(ctx, 'info', 'Research complete — drafting continues on the next pass.');
      await releaseLock(ctx);
      return { done: false, ok: false, run: ctx.run, status: ctx.run.status };
    }
    await runDraftingStage(ctx, inputs, store.defaultMargin);
    return { done: true, ok: ctx.run.status === 'succeeded', run: ctx.run, status: ctx.run.status };
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : ctx.copy.stoppedUnexpectedly;
    await failRun(ctx, message.slice(0, 400));
    return { done: true, ok: false, run: ctx.run, status: ctx.run.status };
  }
}

/** Creates a queued run row and returns its id. */
export async function createRun(
  supabase: SupabaseClient,
  input: {
    supplierId: string | null;
    categoryId: string | null;
    brief: string;
    options: Partial<RunOptions> & { language?: RunLanguage };
    requestedBy: string | null;
    triggerSource: 'manual' | 'cron';
  },
): Promise<{ id: string } | { error: string }> {
  const options = normalizeOptions({ ...input.options, supplierId: input.supplierId, categoryId: input.categoryId, brief: input.brief });
  const { data, error } = await supabase
    .from('ai_runs')
    .insert({
      kind: 'supplier_research',
      status: 'queued',
      stage: 'research',
      supplier_id: options.supplierId,
      category_id: options.categoryId,
      brief: options.brief,
      options,
      requested_by: input.requestedBy,
      trigger_source: input.triggerSource,
      progress: {},
    })
    .select('id')
    .maybeSingle();
  if (error || !data) return { error: error?.message ?? 'Could not create the AI run.' };
  return { id: String((data as { id: string }).id) };
}

/** Drives every non-terminal run with a free/stale lock (used by the cron scheduler). */
export async function driveActiveRuns(supabase: SupabaseClient, budgetMs = 50_000): Promise<{ advanced: number; pending: number }> {
  const started = Date.now();
  const { data } = await supabase
    .from('ai_runs')
    .select('*')
    .in('status', ['queued', 'running', 'awaiting_agent'])
    .order('created_at', { ascending: true })
    .limit(10);
  let advanced = 0;
  let pending = 0;
  for (const row of (data ?? []) as AiRunRow[]) {
    if (Date.now() - started > budgetMs) { pending += 1; continue; }
    const locked = row.lock_epoch !== null && row.lock_epoch !== undefined && Date.now() - Number(row.lock_epoch) < RUN_LOCK_STALE_MS;
    if (locked) { pending += 1; continue; }
    const result = await driveRun(supabase, row.id);
    if ('skipped' in result) { pending += 1; continue; }
    advanced += 1;
    if (!result.done) pending += 1;
  }
  return { advanced, pending };
}

export const STAGE_LABELS: Record<string, { fr: string; en: string }> = {
  research: { fr: 'Recherche', en: 'Research' },
  drafting: { fr: 'Rédaction', en: 'Drafting' },
  done: { fr: 'Terminé', en: 'Done' },
};

export type { ResearchCandidate, DraftItem };
