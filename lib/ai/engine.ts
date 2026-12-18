/* Orchestration engine for AI runs (supplier research → product drafts).
   A run is persisted in ai_runs and advanced step by step so it can resume after a
   Vercel function timeout:
     1. research — OpenAI-compatible chat providers (failover across all keys) or an
        autonomous Manus agent task (polled across scheduler passes with the same
        provider that created it).
     2. drafting — bilingual copy from a drafting provider, then one product row per
        candidate inserted with status='draft' (linked to the supplier).
   Every provider call goes through the failover router. Server-only. */

import { ingestProductImages } from '../media/ingest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getFxRate } from '../rates';
import { extractJsonObject } from './json';
import {
  assembleDraftRow,
  buildTierRows,
  buildVariantRows,
  computeDraftPrice,
  DRAFT_INSERT_FIELDS,
  toMinor,
  uniqueSku,
  uniqueSlug,
} from './drafts';
import { enrichCandidateMedia } from './medias';
import { importSupplierProduct } from '../suppliers';
import { ensureCategory } from '../commerce/category-tree';
import { extractPriceTiers } from './specs';
import {
  buildAuditMessages,
  buildDraftMessages,
  buildManusResearchPrompt,
  buildResearchMessages,
  fallbackDrafts,
  normalizeAuditResult,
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
  /** Optional second-provider review pass on the drafts before rows are created. */
  audit: boolean;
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
  audit: false,
  language: 'fr',
  supplierId: null,
  categoryId: null,
  brief: '',
};

export const PRODUCT_TYPE_OPTIONS = ['physical_dropship', 'digital_download', 'digital_license', 'digital_subscription', 'web_service', 'bundle'];
export const RUN_LOCK_STALE_MS = 150_000;

const MAX_RESEARCH_BATCHES = 4;
const MAX_DRAFT_ROUNDS = 3;
/* The asynchronous agent is useful, but it must stay predictable: a 5 minute cap
   keeps the run bounded in time and cost, and the run then falls back to a chat
   provider instead of polling for twenty minutes with no visible end. */
const AGENT_POLL_TIMEOUT_S = 5 * 60;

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
  mediaEnriched: (images: number, videos: number) => string;
  catalogExtras: (tiers: number, variants: number) => string;
  imagesCopied: (count: number) => string;
  imagesCopyFailed: (title: string) => string;
  draftingSkipped: string;
  draftingFailedAll: string;
  draftingFallback: string;
  draftCreated: (title: string) => string;
  draftFailed: (title: string, message: string) => string;
  summary: (n: number) => string;
  noDraftCreated: string;
  stoppedUnexpectedly: string;
  auditSkipped: string;
  auditDone: (n: number, changes: number) => string;
  auditFailed: string;
  deadlineDeferred: string;
  researchTimeBudget: string;
  badJson: (provider: string) => string;
  researchNote: (provider: string, note: string) => string;
  agentPollFailed: (message: string) => string;
  agentNote: (note: string) => string;
  agentStructuredFailed: (message: string) => string;
  agentWorking: (polls: number) => string;
  agentStatus: (status: string, waitType: string | null) => string;
  agentAskedQuestion: (question: string) => string;
  agentTimeoutFallback: string;
  agentWaitingFallback: string;
  agentWaitingNoChat: string;
  badDraft: (provider: string) => string;
  noUsableDraft: (provider: string) => string;
  agentFallback: string;
  researchCompleteNextPass: string;
  retryWithAnotherProvider: string;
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
    agentTimeout: 'L’agent Manus n’a pas terminé dans le délai de 5 minutes.',
    agentNudge: 'L’agent attendait une réponse — demande envoyée pour qu’il termine avec les produits trouvés.',
    agentWaiting: 'L’agent attend une action à confirmer : ouvrez la tâche dans Manus pour la valider (aucune action externe n’est approuvée automatiquement).',
    agentStarted: 'Tâche de recherche autonome Manus démarrée.',
    agentFinished: 'Recherche Manus terminée',
    researchChat: 'Recherche via les fournisseurs de chat.',
    researchDone: (n) => `Recherche : ${n} produit(s) trouvé(s). Préparation des brouillons.`,
    mediaEnriched: (images, videos) => `Médias de la fiche source : ${images} image(s) et ${videos} vidéo(s) enregistrée(s).`,
    catalogExtras: (tiers, variants) => `Paramètres commerciaux : ${tiers} palier(s) de prix et ${variants} variante(s) importés.`,
    imagesCopied: (count) => `${count} image(s) copiée(s) dans le stockage de la boutique.`,
    imagesCopyFailed: (title) => `${title} : la copie des images a échoué, l'image du fournisseur reste utilisée.`,
    draftingSkipped: 'Rédaction ignorée (mode brut) : les brouillons sont construits directement depuis la recherche.',
    draftingFailedAll: 'La rédaction a échoué sur tous les fournisseurs — contenu construit depuis la recherche.',
    draftingFallback: 'Aucun fournisseur n’a produit de texte exploitable — contenu construit depuis la recherche.',
    draftCreated: (title) => `Brouillon créé : ${title}`,
    draftFailed: (title, message) => `Impossible de créer le brouillon « ${title} » : ${message}`,
    summary: (n) => `${n} brouillon(s) de produit préparé(s), à relire dans Produits.`,
    noDraftCreated: 'Aucun brouillon n’a pu être créé.',
    stoppedUnexpectedly: 'L’exécution IA s’est arrêtée de façon inattendue.',
    auditSkipped: 'Relecture qualité ignorée : aucun autre fournisseur de rédaction disponible.',
    auditDone: (n, changes) => `Relecture qualité : ${n} brouillon(s) vérifié(s)${changes ? `, ${changes} correction(s)` : ', aucune correction nécessaire'}.`,
    auditFailed: 'La relecture qualité a échoué — les brouillons sont enregistrés tels quels.',
    deadlineDeferred: 'Budget de temps atteint — la suite est reprise au prochain passage.',
    researchTimeBudget: 'Budget de temps atteint pendant la recherche — reprise au prochain passage.',
    badJson: (provider) => `Réponse de ${provider} : JSON invalide — nouvel essai avec un autre fournisseur.`,
    researchNote: (provider, note) => `Note de recherche (${provider}) : ${note}`,
    agentPollFailed: (message) => `Échec de l’interrogation de l’agent (nouvel essai prévu) : ${message}`,
    agentNote: (note) => `Note de l’agent : ${note}`,
    agentStructuredFailed: (message) => `Sortie structurée de l’agent invalide : ${message}`,
    agentWorking: (polls) => `L’agent travaille… (point de suivi ${polls})`,
    agentStatus: (status, waitType) => `Statut de l’agent : ${status}${waitType ? ` — en attente de ${waitType}` : ''}.`,
    agentAskedQuestion: (question) => `L’agent a posé une question au lieu de livrer la recherche : « ${question} ». La recherche continue sans lui.`,
    agentTimeoutFallback: 'Délai de 5 minutes dépassé pour l’agent : la recherche continue avec un fournisseur de chat.',
    agentWaitingFallback: 'L’agent attendait une intervention humaine : la recherche continue avec un fournisseur de chat.',
    agentWaitingNoChat: 'L’agent attendait une intervention humaine et aucun fournisseur de chat n’est disponible pour prendre la suite.',
    badDraft: (provider) => `Réponse de rédaction de ${provider} : JSON invalide — nouvel essai avec un autre fournisseur.`,
    noUsableDraft: (provider) => `Réponse de rédaction de ${provider} : aucun texte exploitable — nouvel essai avec un autre fournisseur.`,
    agentFallback: 'L’agent Manus n’a pas pu démarrer — bascule vers les fournisseurs de chat.',
    researchCompleteNextPass: 'Recherche terminée — la rédaction continue au prochain passage.',
    retryWithAnotherProvider: 'nouvel essai avec un autre fournisseur.',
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
    mediaEnriched: (images, videos) => `Source listing media: ${images} image(s) and ${videos} video(s) collected.`,
    catalogExtras: (tiers, variants) => `Commercial settings: ${tiers} price tier(s) and ${variants} variant(s) imported.`,
    imagesCopied: (count) => `${count} image(s) copied into the store storage.`,
    imagesCopyFailed: (title) => `${title}: copying the images failed, the supplier image is still in use.`,
    draftingSkipped: 'Drafting skipped (raw mode): drafts are built straight from the research.',
    draftingFailedAll: 'Drafting failed on every provider — content built from the research.',
    draftingFallback: 'No provider produced usable copy — content built from the research.',
    draftCreated: (title) => `Draft created: ${title}`,
    draftFailed: (title, message) => `Could not create draft “${title}”: ${message}`,
    summary: (n) => `${n} product draft(s) prepared, ready for review in Products.`,
    noDraftCreated: 'No draft product could be created.',
    stoppedUnexpectedly: 'The AI run stopped unexpectedly.',
    auditSkipped: 'Quality review skipped: no other drafting provider is available.',
    auditDone: (n, changes) => `Quality review: ${n} draft(s) checked${changes ? `, ${changes} fix(es)` : ', nothing to fix'}.`,
    auditFailed: 'The quality review failed — drafts are saved as prepared.',
    deadlineDeferred: 'Time budget reached — the run continues on the next pass.',
    researchTimeBudget: 'Time budget reached mid-research — continuing with the next pass.',
    badJson: (provider) => `Research reply from ${provider} was not valid JSON — trying another provider.`,
    researchNote: (provider, note) => `Research note (${provider}): ${note}`,
    agentPollFailed: (message) => `Agent poll failed (will retry): ${message}`,
    agentNote: (note) => `Agent note: ${note}`,
    agentStructuredFailed: (message) => `Agent structured output failed: ${message}`,
    agentWorking: (polls) => `Agent working… (poll ${polls})`,
    agentStatus: (status, waitType) => `Agent status: ${status}${waitType ? ` — waiting for ${waitType}` : ''}.`,
    agentAskedQuestion: (question) => `The agent asked a question instead of returning the research: “${question}”. Research continues without it.`,
    agentTimeoutFallback: 'The 5 minute agent budget ran out: research continues with a chat provider.',
    agentWaitingFallback: 'The agent was waiting for a human: research continues with a chat provider.',
    agentWaitingNoChat: 'The agent was waiting for a human and no chat provider is available to continue.',
    badDraft: (provider) => `Drafting reply from ${provider} was not valid JSON — trying another provider.`,
    noUsableDraft: (provider) => `Drafting reply from ${provider} contained no usable draft — trying another provider.`,
    agentFallback: 'Manus agent could not start — falling back to chat providers.',
    researchCompleteNextPass: 'Research complete — drafting continues on the next pass.',
    retryWithAnotherProvider: 'trying another provider.',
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
    audit: b.audit === true,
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
  usage: { requests: number; tokensIn: number; tokensOut: number; costUsd: number };
  currentProvider: { stage: 'research' | 'drafting'; providerId: string | null; model: string | null };
  createdAtMs: number;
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
  const usagePatch = {
    requests: ctx.usage.requests,
    tokens_in: ctx.usage.tokensIn,
    tokens_out: ctx.usage.tokensOut,
    cost_usd: Math.round(ctx.usage.costUsd * 1e6) / 1e6,
  };
  const { data, error } = await ctx.supabase
    .from('ai_runs')
    .update({ ...patch, ...usagePatch, trail: ctx.trail, log: ctx.log, lock_epoch: ctx.epoch })
    .eq('id', ctx.runId)
    .eq('lock_epoch', ctx.epoch)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error('AI run save failed', error.message);
    return false;
  }
  if (!data) return false;
  ctx.run = { ...ctx.run, ...(patch as Partial<AiRunRow>), ...(usagePatch as Partial<AiRunRow>), trail: ctx.trail, log: ctx.log };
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
    usage: {
      requests: Number(run.requests ?? 0) || 0,
      tokensIn: Number(run.tokens_in ?? 0) || 0,
      tokensOut: Number(run.tokens_out ?? 0) || 0,
      costUsd: Number(run.cost_usd ?? 0) || 0,
    },
    currentProvider: { stage: 'research', providerId: null, model: null },
    createdAtMs: run.created_at ? new Date(run.created_at).getTime() || Date.now() : Date.now(),
  };
}

/** Accumulates token usage reported by adapters for the active run (cost when the provider returns it). */
function addUsage(ctx: RunContext, usage: { prompt?: number; completion?: number; costUsd?: number } | undefined): void {
  if (!usage) return;
  const prompt = Number(usage.prompt ?? 0) || 0;
  const completion = Number(usage.completion ?? 0) || 0;
  ctx.usage.requests += 1;
  ctx.usage.tokensIn += prompt;
  ctx.usage.tokensOut += completion;
  if (typeof usage.costUsd === 'number' && Number.isFinite(usage.costUsd) && usage.costUsd > 0) ctx.usage.costUsd += usage.costUsd;
}

/** Single point of provider-call bookkeeping: usage counters, trail already pushed by the router. */
async function recordAttempt(ctx: RunContext, attempt: RouterAttempt, entry: TrailEntry): Promise<void> {
  if (attempt.usage) addUsage(ctx, attempt.usage);
  else if (attempt.outcome === 'failed') ctx.usage.requests += 1;
  const stage = entry.stage;
  setCurrent(ctx, stage, attempt.provider, attempt.model || null);
  if (stage === 'research') {
    await saveRun(ctx, { provider_id: attempt.providerId, progress: ctx.run.progress });
  } else {
    await saveRun(ctx, { draft_provider_id: attempt.providerId, progress: ctx.run.progress });
  }
}

/* -------------------------------------------------------------------------- */
/* Lookups                                                                    */
/* -------------------------------------------------------------------------- */

async function firstActiveSupplierId(supabase: SupabaseClient): Promise<string | null> {
  const { data } = await supabase.from('suppliers').select('id').eq('status', 'active').order('name').limit(1);
  const row = (data ?? [])[0] as { id?: string } | undefined;
  return row?.id ?? null;
}

async function loadSupplierProfile(supabase: SupabaseClient, supplierId: string | null): Promise<SupplierProfile | null> {
  if (!supplierId) return null;
  const { data } = await supabase
    .from('suppliers')
    .select('id,name,shipping_regions,sla_days,contact_email,adapter,currency,default_margin_percent,default_moq,default_pack_size,warehouse_country,handling_days,parameter_mapping')
    .eq('id', supplierId)
    .maybeSingle();
  if (!data) return null;
  return toSupplierProfile(data as Record<string, unknown>);
}

/** Numeric or null, tolerating Postgres numeric strings. */
function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toSupplierProfile(row: Record<string, unknown>): SupplierProfile {
  return {
    id: String(row.id),
    name: String(row.name ?? 'Supplier'),
    regions: Array.isArray(row.shipping_regions) ? (row.shipping_regions as unknown[]).filter((x): x is string => typeof x === 'string') : [],
    sla_days: numOrNull(row.sla_days),
    adapter: typeof row.adapter === 'string' ? row.adapter : null,
    currency: typeof row.currency === 'string' ? row.currency : null,
    default_margin_percent: numOrNull(row.default_margin_percent),
    default_moq: numOrNull(row.default_moq),
    default_pack_size: numOrNull(row.default_pack_size),
    warehouse_country: typeof row.warehouse_country === 'string' ? row.warehouse_country : null,
    handling_days: numOrNull(row.handling_days),
    parameter_mapping: parameterMapping(row.parameter_mapping),
  };
}

/** suppliers.parameter_mapping → { field: string[] }, tolerant to strings and junk. */
function parameterMapping(value: unknown): Record<string, string[]> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Record<string, string[]> = {};
  for (const [field, raw] of Object.entries(value as Record<string, unknown>)) {
    const labels = (Array.isArray(raw) ? raw : typeof raw === 'string' ? String(raw).split('|') : [])
      .map((label) => String(label ?? '').trim())
      .filter(Boolean)
      .slice(0, 12);
    if (labels.length) out[field] = labels;
  }
  return Object.keys(out).length ? out : null;
}

async function loadOtherSuppliers(supabase: SupabaseClient, excludeId: string | null): Promise<SupplierProfile[]> {
  const { data } = await supabase.from('suppliers').select('id,name,shipping_regions,sla_days,status').in('status', ['active', 'pending']).limit(30);
  return ((data ?? []) as Array<Record<string, unknown>>)
    .filter((s) => s.id !== excludeId)
    .map(toSupplierProfile);
}

async function loadCategories(supabase: SupabaseClient): Promise<CategoryOption[]> {
  const { data } = await supabase.from('categories').select('id,slug,name_en,name_fr,product_type,unit_label').eq('active', true).order('sort_order').limit(300);
  return ((data ?? []) as Array<Record<string, unknown>>).map((c) => ({
    id: String(c.id),
    slug: String(c.slug),
    name_en: String(c.name_en),
    name_fr: String(c.name_fr),
    product_type: c.product_type ? String(c.product_type) : null,
    unit_label: c.unit_label ? String(c.unit_label) : null,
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

/** Reads each source page once so every image and video it shows reaches the draft. */
async function enrichCandidatesMedia(ctx: RunContext, candidates: ResearchCandidate[]): Promise<ResearchCandidate[]> {
  const targets = candidates.filter((c) => c.source_url && /^https?:\/\//i.test(c.source_url)).slice(0, 5);
  if (!targets.length) return candidates;
  const enriched = await Promise.all(targets.map((c) => enrichCandidateMedia(c)));
  const byUrl = new Map(enriched.map((c) => [c.source_url, c]));
  const scraped = candidates.map((c) => byUrl.get(c.source_url) ?? c);

  /* A supplier page hides most of its gallery behind scripts; the supplier API knows the whole
     record. When the scrape came back thin, the API fills in the missing photos and videos. */
  const merged = await Promise.all(scraped.map(async (c) => {
    const source = c.source_url ?? '';
    if (!/cjdropshipping\.|aliexpress\./i.test(source)) return c;
    if ((c.image_urls?.length ?? 0) >= 10 && (c.video_urls?.length ?? 0) > 0) return c;
    try {
      const record = await importSupplierProduct(source);
      const images = Array.from(new Set([...(c.image_urls ?? []), ...record.images])).slice(0, 20);
      const videos = Array.from(new Set([...(c.video_urls ?? []), ...record.videos])).slice(0, 6);
      /* Whatever the research missed — price, currency, supplier SKU, category — comes from the
         supplier record itself, so the draft is complete instead of half-filled. */
      const supplierPrice = record.priceMinor !== null ? record.priceMinor / 100 : null;
      return {
        ...c,
        image_url: c.image_url ?? record.images[0] ?? null,
        image_urls: images,
        video_urls: videos,
        cost_price: c.cost_price ?? supplierPrice,
        currency: c.currency ?? record.currency,
        supplier_sku: c.supplier_sku ?? record.variants[0]?.sku ?? record.externalId,
        supplier_categories: Array.from(new Set([...(c.supplier_categories ?? []), ...record.categoryHints])).slice(0, 6),
      };
    } catch {
      return c;
    }
  }));

  const images = merged.reduce((sum, c) => sum + (c.image_urls?.length ?? 0), 0);
  const videos = merged.reduce((sum, c) => sum + (c.video_urls?.length ?? 0), 0);
  addLog(ctx, 'info', ctx.copy.mediaEnriched(images, videos));
  return merged;
}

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
      addLog(ctx, 'info', ctx.copy.researchTimeBudget);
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
        maxTokens: 3200,
        temperature: parseRound === 0 ? 0.4 : 0.1,
        trail,
        exclude: parseRound === 0 ? undefined : Array.from(attempted),
        onAttempt: async (attempt: RouterAttempt, entry) => {
          attempted.add(attempt.providerId);
          await recordAttempt(ctx, attempt, entry);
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
        addLog(ctx, 'warn', ctx.copy.badJson(result.providerName || 'provider'));
        continue;
      }
      parsedOnce = true;
      const normalized = normalizeResearchResult(parsed, remaining);
      if (normalized.summary) {
        addLog(ctx, 'info', ctx.copy.researchNote(result.providerName || 'provider', normalized.summary.slice(0, 300)));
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
    onAttempt: async (attempt: RouterAttempt, entry) => {
      await recordAttempt(ctx, attempt, entry);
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
  // Measure from the task creation, but never let a lingering row block the provider forever.
  const startedAt = run.started_at ? new Date(run.started_at).getTime() : ctx.createdAtMs;
  const timedOut = Date.now() - startedAt > AGENT_POLL_TIMEOUT_S * 1000 && Date.now() - ctx.createdAtMs > AGENT_POLL_TIMEOUT_S * 1000;

  const result = await pollAgentTask(supabase, run.provider_id, run.agent_task_id);
  if (!result.ok) {
    if (timedOut) {
      await failRun(ctx, `${ctx.copy.agentTimeout} ${result.failure.message}`.trim());
      return 'error';
    }
    addLog(ctx, 'warn', ctx.copy.agentPollFailed(result.failure.message));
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
    if (parsed.summary) addLog(ctx, 'info', ctx.copy.agentNote(parsed.summary.slice(0, 400)));
    if (!parsed.candidates.length) {
      if (info.structuredOk === false && info.structuredError) {
        addLog(ctx, 'warn', ctx.copy.agentStructuredFailed(info.structuredError));
      }
      await failRun(ctx, ctx.copy.agentNoCandidates);
      return 'error';
    }
    const merged = await enrichCandidatesMedia(
      ctx,
      dedupeCandidates(run.candidates ?? [], parsed.candidates).slice(0, ctx.options.count),
    );
    addLog(ctx, 'info', `${ctx.copy.agentFinished}: ${merged.length} ${ctx.options.language === 'fr' ? 'produit(s)' : 'candidate(s)'}.`);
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

  /* The agent is blocked on a human (it asked a question or wants an action
     confirmed). Answering it ourselves produced loops of repeated questions, so
     the run gives up on the agent and continues with a chat provider instead. */
  const blockedOnHuman = info.status === 'waiting';
  const overBudget = timedOut;

  if (overBudget || blockedOnHuman) {
    const question = (info.lastMessage ?? '').trim();
    if (question) addLog(ctx, 'info', ctx.copy.agentAskedQuestion(question.slice(0, 400)));
    const chat = await loadProviderRuntime(supabase).then((p) => orderedForDomain(p, 'research')).then((p) => p.some((x) => x.protocol === 'openai_chat'));
    if (!chat) {
      await failRun(ctx, overBudget ? ctx.copy.agentTimeout : ctx.copy.agentWaitingNoChat);
      return 'error';
    }
    addLog(ctx, 'warn', overBudget ? ctx.copy.agentTimeoutFallback : ctx.copy.agentWaitingFallback);
    await saveRun(ctx, {
      status: 'running',
      stage: 'research',
      agent_task_id: null,
      progress: {
        ...progress,
        agent_polls: polls,
        agent_status: info.status,
        agent_abandoned: true,
        agent_abandoned_reason: overBudget ? 'timeout' : 'waiting_for_human',
      },
    });
    await releaseLock(ctx);
    return 'continue';
  }

  addLog(ctx, 'info', info.status === 'running'
    ? ctx.copy.agentWorking(polls)
    : ctx.copy.agentStatus(info.status, info.waitType));
  setCurrent(ctx, 'research', run.agent_task_id ? 'Manus agent' : null, null);
  await saveRun(ctx, {
    status: 'awaiting_agent',
    agent_task_url: info.taskUrl ?? run.agent_task_url,
    progress: {
      ...progress,
      agent_polls: polls,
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

interface DraftStageOutcome {
  /** Number of product rows created. */
  created: number;
  /** Candidates not processed yet (time budget hit) — the stage will resume. */
  remaining: number;
  /** Candidate index where the next pass resumes. */
  nextIndex: number;
  /** Draft items validated so far (persisted so a later pass does not re-pay for copywriting). */
  drafts: DraftItem[];
  /** Whether the copywriting pass already ran. */
  drafted: boolean;
  /** Whether the optional quality-review pass already ran. */
  audited: boolean;
  /** Provider whose copy was used. */
  providerId: string | null;
}

function loadDraftProgress(run: AiRunRow): Partial<DraftStageOutcome> {
  const progress = (run.progress && typeof run.progress === 'object' ? run.progress : {}) as Record<string, unknown>;
  const d = (progress.drafting && typeof progress.drafting === 'object' ? progress.drafting : {}) as Record<string, unknown>;
  return {
    nextIndex: Number.isFinite(Number(d.next_index)) ? Math.max(0, Math.floor(Number(d.next_index))) : 0,
    drafts: Array.isArray(d.drafts) ? (d.drafts as DraftItem[]) : [],
    drafted: d.drafted === true,
    audited: d.audited === true,
    providerId: typeof d.provider_id === 'string' ? d.provider_id : null,
  };
}

function draftsProgressPatch(ctx: RunContext, outcome: DraftStageOutcome): Record<string, unknown> {
  const progress = { ...(ctx.run.progress ?? {}) } as Record<string, unknown>;
  progress.current = ctx.run.progress?.current ?? null;
  progress.drafting = {
    created: outcome.created,
    next_index: outcome.nextIndex,
    drafted: outcome.drafted,
    audited: outcome.audited,
    provider_id: outcome.providerId,
    drafts: outcome.drafts,
  };
  return progress;
}

/**
 * Drafting + draft product creation. Copywriting and the optional review pass happen once;
 * row creation resumes from progress.drafting.next_index when the function time budget runs out.
 */
async function draftAndCreateProducts(
  ctx: RunContext,
  inputs: ResearchInputs,
  defaultMargin: number,
  state: { created: number; outcome: DraftStageOutcome },
  deadlineAt?: number,
): Promise<void> {
  const { supabase, options, trail } = ctx;
  const candidates = ctx.run.candidates ?? [];
  if (!candidates.length) return;
  const state0 = state.outcome;
  const overBudget = () => Boolean(deadlineAt && Date.now() >= deadlineAt);

  /* ---- 1. Copywriting (once per run) ---- */
  if (!state0.drafted) {
    if (options.draftMode === 'raw') {
      state0.drafts = fallbackDrafts(candidates);
      state0.drafted = true;
      addLog(ctx, 'info', ctx.copy.draftingSkipped);
    } else {
      const attempted = new Set<string>();
      for (let round = 0; round < MAX_DRAFT_ROUNDS && !state0.drafts.length; round++) {
        if (overBudget()) {
          // Leave drafted=false: a later invocation retries the copywriting pass.
          addLog(ctx, 'info', ctx.copy.deadlineDeferred);
          return;
        }
        /* Reasoning models spend part of the budget thinking: a 900-token ceiling made
           the JSON reply truncate and be rejected as invalid on every provider. */
        const budget = Math.min(5000, Math.max(1800, 900 * candidates.length + 800));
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
            onAttempt: async (attempt: RouterAttempt, entry) => {
              attempted.add(attempt.providerId);
              await recordAttempt(ctx, attempt, entry);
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
          addLog(ctx, 'warn', ctx.copy.badDraft(result.providerName || 'provider'));
          continue;
        }
        const normalized = normalizeDraftResult(parsed, candidates);
        if (!normalized.some((d) => d.title_en && d.description_en)) {
          addLog(ctx, 'warn', ctx.copy.noUsableDraft(result.providerName || 'provider'));
          continue;
        }
        state0.drafts = normalized;
        state0.providerId = result.providerId ?? null;
        state0.drafted = true;
      }
      if (!state0.drafted) {
        state0.drafts = fallbackDrafts(candidates);
        state0.drafted = true;
        addLog(ctx, 'warn', ctx.copy.draftingFallback);
      }
    }
  }
  state0.drafts = state0.drafts.map((d, i) => ({ ...d, index: i + 1 }));

  /* ---- 2. Quality review by a different provider (optional, once per run) ---- */
  if (options.audit && !state0.audited && options.draftMode !== 'raw') {
    if (overBudget()) {
      addLog(ctx, 'info', ctx.copy.deadlineDeferred);
      await saveRun(ctx, { progress: draftsProgressPatch(ctx, state0), draft_provider_id: state0.providerId ?? ctx.run.draft_provider_id });
      return;
    }
    const runtimes = await loadProviderRuntime(supabase);
    const alternatives = orderedForDomain(runtimes, 'drafting')
      .filter((p) => p.protocol === 'openai_chat')
      .filter((p) => !state0.providerId || p.id !== state0.providerId);
    if (!alternatives.length) {
      state0.audited = true;
      addLog(ctx, 'info', ctx.copy.auditSkipped);
    } else {
      const attempted = new Set<string>();
      let applied = false;
      for (let round = 0; round < 2 && !applied; round++) {
        if (overBudget()) {
          addLog(ctx, 'info', ctx.copy.deadlineDeferred);
          await saveRun(ctx, { progress: draftsProgressPatch(ctx, state0), draft_provider_id: state0.providerId ?? ctx.run.draft_provider_id });
          return;
        }
        const items = candidates.map((candidate, i) => ({ candidate, draft: state0.drafts[i] ?? fallbackDrafts([candidate])[0] }));
        const result = await runChatAcrossProviders(
          supabase,
          'drafting',
          buildAuditMessages(items, { currency: inputs.currency, categories: inputs.categories }),
          {
            stage: 'drafting',
            jsonMode: true,
            maxTokens: Math.min(5000, Math.max(1800, 600 * candidates.length + 900)),
            temperature: 0.1,
            trail,
            exclude: Array.from(new Set([...(state0.providerId ? [state0.providerId] : []), ...Array.from(attempted)])),
            onAttempt: async (attempt: RouterAttempt, entry) => {
              attempted.add(attempt.providerId);
              await recordAttempt(ctx, attempt, entry);
            },
          },
        );
        if (!result.ok) {
          addLog(ctx, 'warn', ctx.copy.auditFailed);
          break;
        }
        const parsed = extractJsonObject(result.content ?? '');
        const audited = normalizeAuditResult(parsed, state0.drafts);
        if (!audited) {
          addLog(ctx, 'warn', ctx.copy.badDraft(result.providerName || 'provider'));
          continue;
        }
        state0.drafts = audited.drafts.map(({ raw: _raw, ...d }) => ({ ...d, index: d.index, unit_label: d.unit_label }));
        applied = true;
        state0.audited = true;
        addLog(ctx, 'info', ctx.copy.auditDone(state0.drafts.length, audited.changes.length));
      }
      if (!state0.audited) {
        // Do not loop forever on a failing reviewer: mark done and keep the original copy.
        state0.audited = true;
      }
    }
  }

  /* ---- 3. Draft product rows ---- */
  const categoryMap = new Map<string, string>();
  for (const c of inputs.categories) {
    categoryMap.set(c.slug, c.id);
    categoryMap.set(c.id, c.id);
  }
  const defaultCategoryId = options.categoryId && inputs.categories.some((c) => c.id === options.categoryId) ? options.categoryId : null;
  const byIndex = new Map<number, DraftItem>();
  for (const d of state0.drafts) byIndex.set(d.index, d);

  let i = Math.min(state0.nextIndex, candidates.length);
  for (; i < candidates.length; i++) {
    if (overBudget()) {
      addLog(ctx, 'info', ctx.copy.deadlineDeferred);
      break;
    }
    const candidate = candidates[i];
    const draft = byIndex.get(i + 1) ?? fallbackDrafts([candidate])[0];

    let candidateCurrency = (candidate.currency || inputs.currency).toUpperCase();
    if (!/^[A-Z]{3}$/.test(candidateCurrency)) candidateCurrency = inputs.currency;
    let costMinor = toMinor(candidate.cost_price, candidateCurrency);
    let fxRate = 1;
    if (costMinor !== null && candidateCurrency !== inputs.currency) {
      try {
        const fx = await getFxRate(candidateCurrency, inputs.currency);
        if (fx.rate > 0) {
          fxRate = fx.rate;
          costMinor = Math.round(costMinor * fx.rate);
        }
      } catch {
        costMinor = null;
      }
    }
    const effectiveMargin = options.marginPercent > 0 ? options.marginPercent : defaultMargin;
    const basePriceMinor = computeDraftPrice(costMinor, draft.suggested_price, inputs.currency, options.marginPercent, defaultMargin);

    /* The run's own category choice wins; otherwise the supplier's category is mapped onto the
       shop's tree (and created when it is genuinely missing). */
    const categoryHints = [
      candidate.category_slug ?? '',
      ...(candidate.supplier_categories ?? []),
      draft.category_slug ?? '',
    ].filter((hint) => hint && hint.length > 1);
    let resolvedCategoryId = draft.category_slug ? categoryMap.get(draft.category_slug) ?? null : null;
    if (!resolvedCategoryId && categoryHints.length) {
      const decision = await ensureCategory(supabase, categoryHints, options.productType);
      resolvedCategoryId = decision.categoryId;
      if (decision.created) addLog(ctx, 'info', `Catégorie créée : ${decision.name} (sous ${decision.parentName}).`);
    }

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
      category_id: resolvedCategoryId,
      image_url: draft.image_url ?? candidate.image_url ?? null,
      /* Every image the source page displayed (main image excluded — it is image_url). */
      gallery: (candidate.image_urls ?? []).filter((u) => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u)),
      /* Every video the source page displayed (mp4/webm). */
      video_urls: (candidate.video_urls ?? []).filter((u) => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u)),
      suggested_price: draft.suggested_price,
    };
    /* The category knows what it sells: a PDF is a download even when the run was started
       with the generic physical default. The category role therefore wins. */
    const draftCategory = content.category_id
      ? inputs.categories.find((c) => c.id === content.category_id) ?? null
      : null;
    const draftProductType = draftCategory?.product_type || options.productType;
    if (!content.unit_label || content.unit_label === 'unit') {
      if (draftCategory?.unit_label) content.unit_label = draftCategory.unit_label;
    }

    let row = assembleDraftRow(
      content,
      {
        supplierId: inputs.supplier?.id ?? options.supplierId ?? null,
        supplierName: inputs.supplier?.name ?? '',
        supplierSku: candidate.supplier_sku ?? null,
        costMinor,
        currency: inputs.currency,
        productType: draftProductType,
        marginPercent: effectiveMargin,
        categoryMap,
        defaultCategoryId,
        campaignTag: 'ai-sourcing',
        sourceListing: {
          title: candidate.title,
          summary: candidate.summary,
          source_url: candidate.source_url,
          image_url: candidate.image_url,
          image_urls: candidate.image_urls ?? [],
          video_urls: candidate.video_urls ?? [],
          supplier_sku: candidate.supplier_sku,
          cost_price: candidate.cost_price,
          currency: candidate.currency,
          moq: candidate.moq,
          lead_time_days: candidate.lead_time_days,
          specs: candidate.specs,
          category_slug: candidate.category_slug,
        },
        specMapping: inputs.supplier?.parameter_mapping ?? undefined,
        supplierDefaults: {
          moq: inputs.supplier?.default_moq ?? null,
          packSize: inputs.supplier?.default_pack_size ?? null,
          processingDays: inputs.supplier?.handling_days ?? inputs.supplier?.sla_days ?? null,
          warehouseCountry: inputs.supplier?.warehouse_country ?? null,
        },
      },
      slug,
      sku,
      basePriceMinor,
    );

    let inserted = false;
    for (let attempt = 0; attempt < 3 && !inserted; attempt++) {
      const payload: Record<string, unknown> = {};
      for (const field of DRAFT_INSERT_FIELDS) payload[field] = (row as unknown as Record<string, unknown>)[field];
      const { data: created, error } = await supabase.from('products').insert(payload).select('id').maybeSingle();
      if (!error) {
        inserted = true;
        state.created += 1;
        state0.created = state.created;
        addLog(ctx, 'info', ctx.copy.draftCreated(row.title_en));
        const issues = qualityReport(row);
        if (issues.length) addLog(ctx, 'warn', `${row.title_en}: ${issues.join(' ')}`);
        const createdId = (created as { id?: string } | null)?.id;
        if (createdId) {
          const extras = await attachCatalogExtras(supabase, createdId, candidate, {
            unitPriceMinor: basePriceMinor,
            fxRate,
            currency: inputs.currency,
            minOrderQuantity: Number(row.min_order_quantity) || 1,
            supplierSku: candidate.supplier_sku,
          });
          if (extras.tiers || extras.variants) {
            addLog(ctx, 'info', ctx.copy.catalogExtras(extras.tiers, extras.variants));
          }
          /* Copy the supplier photos into our storage right away: a hotlinked marketplace
             image breaks the listing the day the supplier renames the file. */
          try {
            const moved = await ingestProductImages(supabase, createdId);
            if (moved.moved > 0) addLog(ctx, 'info', ctx.copy.imagesCopied(moved.moved));
          } catch {
            addLog(ctx, 'warn', ctx.copy.imagesCopyFailed(row.title_en));
          }
        }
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
    if (!inserted) addLog(ctx, 'warn', ctx.copy.draftFailed(row.title_en, 'insert rejected'));
    // Advance the cursor past this candidate whether the insert succeeded (or was already created
    // in a previous pass — duplicate slug retry) so a retry never loops on the same index.
    state0.nextIndex = i + 1;
  }
  state0.nextIndex = Math.max(state0.nextIndex, i);
}

/**
 * Stores the volume price ladder and the supplier options of a freshly created draft.
 * Both are best-effort: a failure here must never invalidate the product that was created.
 */
async function attachCatalogExtras(
  supabase: SupabaseClient,
  productId: string,
  candidate: ResearchCandidate,
  opts: { unitPriceMinor: number; fxRate: number; currency: string; minOrderQuantity: number; supplierSku: string | null },
): Promise<{ tiers: number; variants: number }> {
  let tiers = 0;
  let variants = 0;
  try {
    const declared = candidate.price_tiers ?? [];
    const parsed = declared.length ? [] : extractPriceTiers(candidate.specs, candidate.summary);
    const tierRows = buildTierRows(declared.length ? declared : parsed, {
      unitPriceMinor: opts.unitPriceMinor,
      fxRate: opts.fxRate,
      currency: opts.currency,
      minOrderQuantity: opts.minOrderQuantity,
    });
    if (tierRows.length) {
      const { error } = await supabase.from('product_price_tiers').insert(
        tierRows.map((tier) => ({ ...tier, product_id: productId })),
      );
      if (!error) tiers = tierRows.length;
    }
  } catch {
    // tiers stay empty
  }
  try {
    const variantRows = buildVariantRows(candidate.variants, opts.supplierSku);
    if (variantRows.length) {
      const { error } = await supabase.from('product_variants').insert(
        variantRows.map((variant) => ({ ...variant, product_id: productId, active: true })),
      );
      if (!error) variants = variantRows.length;
    }
  } catch {
    // variants stay empty
  }
  return { tiers, variants };
}

/** Simple deterministic QA flags shown in the run log (not blocking the draft creation). */
function qualityReport(row: {
  base_price_minor: number;
  cost_price_minor: number | null;
  title_en: string;
  title_fr: string;
  description_en: string;
  description_fr: string;
  tags: string[];
  image_url: string | null;
  gallery: string[];
  weight_grams: number | null;
}): string[] {
  const issues: string[] = [];
  if (row.base_price_minor <= 0) issues.push('Prix manquant (coût et prix suggéré absents).');
  if (row.cost_price_minor !== null && row.base_price_minor > 0 && row.base_price_minor <= row.cost_price_minor) issues.push('Prix inférieur ou égal au coût.');
  if (row.title_fr && row.title_fr === row.title_en) issues.push('Titre français identique à l’anglais.');
  if (!row.tags.length) issues.push('Aucune étiquette.');
  if (!row.image_url) issues.push('Aucune image.');
  /* Empty copy used to slip through: `row.description_fr` is falsy for '' and the check was skipped. */
  if (!row.description_en.trim()) issues.push('Description anglaise vide.');
  else if (row.description_en.trim().length < 240) issues.push('Description anglaise très courte.');
  if (!row.description_fr.trim()) issues.push('Description française vide.');
  else if (row.description_fr.trim().length < 240) issues.push('Description française très courte.');
  if (!row.gallery.length) issues.push('Galerie vide (une seule image importée).');
  if (row.weight_grams === null) issues.push('Poids manquant (paramètre fournisseur non lu).');
  return issues;
}

async function runDraftingStage(ctx: RunContext, inputs: ResearchInputs, storeDefaultMargin: number, deadlineAt?: number): Promise<{ done: boolean }> {
  /* Per-source margin wins over the store default (multi-supplier settings). */
  const supplierMargin = inputs.supplier?.default_margin_percent;
  const defaultMargin = supplierMargin !== null && supplierMargin !== undefined && supplierMargin > 0 ? supplierMargin : storeDefaultMargin;
  if (!ctx.run.candidates?.length) {
    await failRun(ctx, ctx.copy.noCandidates);
    return { done: true };
  }
  const restored = loadDraftProgress(ctx.run);
  const storedCreated = Number(((ctx.run.progress?.drafting ?? {}) as { created?: number }).created ?? 0);
  const baselineCreated = Number.isFinite(storedCreated) && storedCreated > 0 ? storedCreated : Number(ctx.run.drafts_created ?? 0) || 0;
  const outcome: DraftStageOutcome = {
    created: baselineCreated,
    remaining: 0,
    nextIndex: restored.nextIndex ?? 0,
    drafts: restored.drafts ?? [],
    drafted: restored.drafted ?? false,
    audited: restored.audited ?? false,
    providerId: restored.providerId ?? (ctx.run.draft_provider_id ?? null),
  };
  const state = { created: outcome.created, outcome };
  await draftAndCreateProducts(ctx, inputs, defaultMargin, state, deadlineAt);
  outcome.created = state.created;

  const total = ctx.run.candidates.length;
  const finished = outcome.nextIndex >= total;
  const progress = draftsProgressPatch(ctx, outcome);
  progress.current = null;
  progress.drafting = { ...(progress.drafting as Record<string, unknown>), created: outcome.created, next_index: outcome.nextIndex, drafted: outcome.drafted, audited: outcome.audited, provider_id: outcome.providerId, drafts: undefined };

  if (!finished) {
    // Time budget hit mid-creation: persist the cursor and resume on the next pass.
    await saveRun(ctx, {
      status: 'running',
      stage: 'drafting',
      drafts_created: outcome.created,
      draft_provider_id: outcome.providerId ?? ctx.run.draft_provider_id,
      progress,
    });
    await releaseLock(ctx);
    return { done: false };
  }

  const ok = outcome.created > 0;
  const message = ok ? ctx.copy.summary(outcome.created) : ctx.copy.noDraftCreated;
  if (!ok) addLog(ctx, 'error', message);
  setCurrent(ctx, 'done', null, null);
  progress.current = null;
  await saveRun(ctx, {
    status: ok ? 'succeeded' : 'partial',
    stage: 'done',
    drafts_created: outcome.created,
    draft_provider_id: outcome.providerId ?? ctx.run.draft_provider_id,
    result_summary: ok ? message : null,
    error: ok ? null : message,
    finished_at: nowIso(),
    progress,
  });
  await releaseLock(ctx);
  return { done: true };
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

async function driveClaimed(ctx: RunContext, deadlineAt?: number): Promise<DriveResult> {
  const { supabase } = ctx;
  const status = ctx.run.status;
  const finish = (done: boolean): DriveResult => ({ done, ok: ctx.run.status === 'succeeded', run: ctx.run, status: ctx.run.status });
  const outOfTime = () => Boolean(deadlineAt && Date.now() >= deadlineAt);
  try {
    /* A physical product cannot be published without a supplier, so a run started without one
       falls back to the first active supplier instead of producing unpublishable drafts. */
    const supplier = await loadSupplierProfile(supabase, ctx.options.supplierId)
      ?? await loadSupplierProfile(supabase, await firstActiveSupplierId(supabase));
    const others = await loadOtherSuppliers(supabase, ctx.options.supplierId);
    const categories = await loadCategories(supabase);
    const store = await loadStoreConfig(supabase);
    const inputs: ResearchInputs = { supplier, others, categories, currency: store.currency, country: store.country };

    /* ---- Resuming an awaiting Manus agent task: poll it once. ---- */
    if (status === 'awaiting_agent' && ctx.run.agent_task_id) {
      const outcome = await pollAgent(ctx);
      if (outcome === 'continue') return finish(false);
      if (outcome === 'error') return finish(true);
      await saveRun(ctx, { status: 'running', stage: 'drafting', progress: { ...(ctx.run.progress ?? {}), current: null } });
      const drafted = await runDraftingStage(ctx, inputs, store.defaultMargin, deadlineAt);
      return finish(drafted.done);
    }

    /* ---- Drafting / draft creation (fresh or resumed after a crash or time budget). ---- */
    const activeStatus = status === 'running' || status === 'queued';
    if (activeStatus && (ctx.run.stage === 'drafting' || (ctx.run.candidates?.length ?? 0) > 0)) {
      if (ctx.run.stage !== 'drafting') {
        await saveRun(ctx, { status: 'running', stage: 'drafting', started_at: ctx.run.started_at ?? nowIso() });
      }
      const drafted = await runDraftingStage(ctx, inputs, store.defaultMargin, deadlineAt);
      return finish(drafted.done);
    }

    /* ---- Fresh research. ---- */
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
      return finish(true);
    }

    const useAgent =
      hasManus &&
      (ctx.run.progress as Record<string, unknown> | null)?.agent_abandoned !== true &&
      (ctx.options.researchMode === 'agent_manus' ||
        (ctx.options.researchMode === 'auto' && (!hasChat || ctx.options.productType === 'physical_dropship')));
    const fallbackToChat = hasChat && ctx.options.researchMode !== 'agent_manus';

    if (useAgent) {
      const started = await startAgent(ctx, inputs);
      if (started) {
        const outcome = await pollAgent(ctx);
        if (outcome === 'continue') return finish(false);
        if (outcome === 'error') return finish(true);
        await saveRun(ctx, { status: 'running', stage: 'drafting', progress: { ...(ctx.run.progress ?? {}), current: null } });
        const drafted = await runDraftingStage(ctx, inputs, store.defaultMargin, deadlineAt);
        return finish(drafted.done);
      }
      if (!fallbackToChat) {
        await failRun(ctx, ctx.copy.agentStartFailed);
        return finish(true);
      }
      addLog(ctx, 'warn', ctx.copy.agentFallback);
    }

    if (!hasChat) {
      await failRun(ctx, ctx.copy.noResearchProvider);
      return finish(true);
    }
    addLog(ctx, 'info', ctx.copy.researchChat);
    ctx.currentProvider = { stage: 'research', providerId: null, model: null };
    let candidates: ResearchCandidate[] = [];
    try {
      candidates = await researchWithChat(ctx, inputs, deadlineAt);
    } catch {
      await failRun(ctx, ctx.copy.researchFailed);
      return finish(true);
    }
    if (!candidates.length) {
      await failRun(ctx, ctx.copy.noCandidates);
      return finish(true);
    }
    addLog(ctx, 'info', ctx.copy.researchDone(candidates.length));
    candidates = await enrichCandidatesMedia(ctx, candidates);
    setCurrent(ctx, 'research', null, null);
    await saveRun(ctx, {
      status: 'running',
      stage: 'drafting',
      candidates: candidates.slice(0, ctx.options.count),
      progress: { ...(ctx.run.progress ?? {}), current: null, research: { candidates: candidates.length } },
    });
    if (outOfTime()) {
      // Leave the run resumable in the drafting stage; the scheduler next pass picks it up.
      addLog(ctx, 'info', ctx.copy.researchCompleteNextPass);
      await saveRun(ctx, { progress: ctx.run.progress });
      await releaseLock(ctx);
      return finish(false);
    }
    const drafted = await runDraftingStage(ctx, inputs, store.defaultMargin, deadlineAt);
    return finish(drafted.done);
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : ctx.copy.stoppedUnexpectedly;
    await failRun(ctx, message.slice(0, 400));
    return finish(true);
  }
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
  return driveClaimed(ctx, deadlineAt);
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
    .limit(20);
  // Agent tasks are time-sensitive (their results expire); poll them before heavy chat runs.
  const rows = ((data ?? []) as AiRunRow[]).slice().sort((a, b) => {
    const pa = a.status === 'awaiting_agent' ? 0 : 1;
    const pb = b.status === 'awaiting_agent' ? 0 : 1;
    return pa - pb || a.created_at.localeCompare(b.created_at);
  });
  let advanced = 0;
  let pending = 0;
  for (const row of rows) {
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
