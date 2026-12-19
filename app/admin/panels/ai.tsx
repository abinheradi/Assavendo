'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, Bot, BrainCircuit, ChevronUp, Coins, ExternalLink, FlaskConical,
  ListChecks, Loader2, Play, Plus, Power, RefreshCcw, RotateCcw, Save, Sparkles, Square,
  PackageCheck, TriangleAlert, Trash2, Wand2, Zap,
} from 'lucide-react';
import type { AdminLang } from '../i18n';
import { useAdmin } from '../context';
import { Alert, Btn, Chip, Empty, Modal, fmtDate } from '../ui';
import { statusLabel } from '../labels';
import { SupplierImportModal } from './supplier-import';
import { AI_TEXT, type AiTextKey } from './ai-i18n';
import { SectionNav } from './section-nav';

/* -------------------------------------------------------------------------- */
/* Local types (mirror the API responses)                                     */
/* -------------------------------------------------------------------------- */

interface SafeProvider {
  id: string;
  name: string;
  preset: string;
  protocol: 'openai_chat' | 'manus_agent';
  base_url: string;
  model: string;
  domains: string[];
  priority: number;
  enabled: boolean;
  status: 'ready' | 'cooldown' | 'exhausted' | 'error' | 'untested' | 'disabled' | 'needs_key';
  status_detail: string | null;
  retryable: boolean;
  cooldown_until: string | null;
  last_used_at: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  last_latency_ms: number | null;
  credits_remaining: number | null;
  success_count: number;
  fail_count: number;
  requests_count: number;
  tokens_used: number;
  cost_usd: number;
  has_key: boolean;
  key_source: 'stored' | 'env' | null;
  key_env: string | null;
  key_hint: string | null;
  config: Record<string, unknown>;
  created_at: string;
}

interface Candidate {
  title: string;
  summary?: string;
  source_url?: string | null;
  image_url?: string | null;
  supplier_sku?: string | null;
  cost_price?: number | null;
  currency?: string | null;
  moq?: number | null;
  lead_time_days?: number | null;
  specs?: string;
  category_slug?: string | null;
}

interface TrailEntry {
  at: string;
  stage: string;
  domain: string;
  provider_id: string | null;
  provider: string;
  model: string;
  outcome: 'success' | 'failed' | 'skipped';
  kind?: string;
  error?: string;
  ms?: number;
}

interface LogEntry {
  at: string;
  level: string;
  message: string;
}

interface Run {
  id: string;
  status: string;
  stage: string;
  supplier_id: string | null;
  category_id: string | null;
  brief: string;
  options: {
    count: number;
    productType: string;
    marginPercent: number;
    researchMode: string;
    draftMode: string;
    audit?: boolean;
    language: string;
    supplierId: string | null;
    categoryId: string | null;
    brief: string;
  };
  progress: Record<string, any>;
  candidates: Candidate[];
  result_summary: string | null;
  error: string | null;
  trigger_source: string;
  provider_id: string | null;
  draft_provider_id: string | null;
  agent_task_url: string | null;
  trail: TrailEntry[];
  log: LogEntry[];
  drafts_created: number;
  requests?: number;
  tokens_in?: number;
  tokens_out?: number;
  cost_usd?: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

interface Preset {
  id: string;
  label: string;
  protocol: string;
  base_url: string;
  default_model: string;
  suggested_models?: string[];
  domains: string[];
  env_names: string[];
  key_hint: string;
  docs: string;
  note: string;
}

interface Meta {
  presets: Preset[];
  suppliers: Array<{ id: string; name: string; status: string }>;
  categories: Array<{ id: string; slug: string; name_en: string; name_fr: string; active: boolean; parent_id?: string | null }>;
  store: { currency: string; country: string; defaultMargin: number };
  encryptionReady: boolean;
  cronConfigured: boolean;
}

interface Overview {
  providers: SafeProvider[];
  runs: Run[];
  stats?: { runs: number; requests: number; tokens: number; cost_usd: number; drafts: number; succeeded: number; failed: number };
  order: { research: Array<{ id: string; name: string; model: string; protocol: string; status: string; priority: number }>; drafting: Array<{ id: string; name: string; model: string; protocol: string; status: string; priority: number }> };
  meta: Meta;
}

interface ProviderForm {
  id: string;
  preset: string;
  protocol: string;
  name: string;
  base_url: string;
  model: string;
  domains: string[];
  priority: string;
  enabled: boolean;
  api_key: string;
  api_key_env: string;
  has_stored_key: boolean;
  remove_key: boolean;
  key_hint: string | null;
  check_credits: 'auto' | 'yes' | 'no';
  max_tokens: string;
  reasoning_effort: string;
}

/**
 * Live budget indicator for an autonomous agent task: the merchant must see how
 * long the agent has been working and when it will stop, instead of a vague
 * "working…" that can last twenty minutes.
 */
function AgentBudget({ startedAt, lang }: { startedAt: string | null; lang: AdminLang }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const start = startedAt ? new Date(startedAt).getTime() : NaN;
  if (Number.isNaN(start)) return null;
  const cap = 300;
  const elapsed = Math.max(0, Math.floor((now - start) / 1000));
  const mm = Math.floor(elapsed / 60);
  const ss = elapsed % 60;
  const left = Math.max(0, cap - elapsed);
  const over = elapsed >= cap;
  const label = lang === 'fr'
    ? `${mm} min ${String(ss).padStart(2, '0')} s / 5 min max${over ? ' — repli en cours' : ` · ${Math.ceil(left / 60)} min restantes`}`
    : `${mm}m ${String(ss).padStart(2, '0')}s / 5 min max${over ? ' — falling back' : ` · ${Math.ceil(left / 60)} min left`}`;
  return (
    <Chip tone={over ? 'warn' : elapsed > cap * 0.75 ? 'warn' : 'muted'}>
      {label}
    </Chip>
  );
}

const ACTIVE_STATUSES = ['queued', 'running', 'awaiting_agent'];
const PRODUCT_TYPES = ['physical_dropship', 'digital_download', 'digital_license', 'digital_subscription', 'web_service', 'bundle'];

const STATUS_TONE: Record<string, 'ok' | 'warn' | 'danger' | 'muted' | 'info' | 'brand'> = {
  ready: 'ok',
  cooldown: 'warn',
  exhausted: 'danger',
  error: 'danger',
  untested: 'info',
  disabled: 'muted',
  needs_key: 'warn',
};

function blankProvider(presets: Preset[]): ProviderForm {
  const preset = presets[0] ?? null;
  return {
    id: '',
    preset: preset?.id ?? 'openrouter',
    protocol: preset?.protocol ?? 'openai_chat',
    name: '',
    base_url: preset?.base_url ?? '',
    model: preset?.default_model ?? '',
    domains: preset?.domains ?? ['research', 'drafting'],
    priority: '100',
    enabled: true,
    api_key: '',
    api_key_env: '',
    has_stored_key: false,
    remove_key: false,
    key_hint: null,
    check_credits: 'auto',
    max_tokens: '',
    reasoning_effort: '',
  };
}

function providerToForm(p: SafeProvider): ProviderForm {
  return {
    id: p.id,
    preset: p.preset,
    protocol: p.protocol,
    name: p.name,
    base_url: p.base_url,
    model: p.model,
    domains: [...p.domains],
    priority: String(p.priority),
    enabled: p.enabled,
    api_key: '',
    api_key_env: p.key_env && p.key_source === 'env' ? p.key_env : (p.key_env || ''),
    has_stored_key: p.key_source === 'stored',
    remove_key: false,
    key_hint: p.key_hint,
    check_credits: p.config?.check_credits === true ? 'yes' : p.config?.check_credits === false ? 'no' : 'auto',
    max_tokens: p.config?.max_tokens ? String(p.config.max_tokens) : '',
    reasoning_effort: typeof p.config?.reasoning_effort === 'string' ? p.config.reasoning_effort : '',
  };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function safeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw, window.location.origin);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function AiPanel({ lang, onOpenProducts, openSupplierImport, onSupplierImportOpened }: {
  lang: AdminLang;
  onOpenProducts: () => void;
  /** Opened from the suppliers screen, where the import belongs to the supplier workflow. */
  openSupplierImport?: boolean;
  onSupplierImportOpened?: () => void;
}) {
  const fr = lang === 'fr';
  const s = AI_TEXT[lang];
  const { api, toast, confirm } = useAdmin();

  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [providerForm, setProviderForm] = useState<ProviderForm | null>(null);
  const [savingProvider, setSavingProvider] = useState(false);
  const [testingId, setTestingId] = useState('');
  const [detailRun, setDetailRun] = useState<Run | null>(null);
  const [supplierImportOpen, setSupplierImportOpen] = useState(Boolean(openSupplierImport));

  useEffect(() => {
    if (!openSupplierImport) return;
    setSupplierImportOpen(true);
    onSupplierImportOpened?.();
  }, [openSupplierImport, onSupplierImportOpened]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pollingRunId, setPollingRunId] = useState('');
  const [cancellingRunId, setCancellingRunId] = useState('');
  const [runAudit, setRunAudit] = useState(false);
  const [modelsBusy, setModelsBusy] = useState(false);
  const [modelOptions, setModelOptions] = useState<string[]>([]);

  /* New run form */
  const [runSupplier, setRunSupplier] = useState('');
  const [runCategory, setRunCategory] = useState('');
  const [runCount, setRunCount] = useState('5');
  const [runProductType, setRunProductType] = useState('physical_dropship');
  const [runMargin, setRunMargin] = useState('');
  const [runLanguage, setRunLanguage] = useState<'fr' | 'en'>(fr ? 'fr' : 'en');
  const [runResearchMode, setRunResearchMode] = useState<'auto' | 'chat' | 'agent_manus'>('auto');
  const [runDraftMode, setRunDraftMode] = useState<'ai' | 'raw'>('ai');
  const [runBrief, setRunBrief] = useState('');

  const uiText = (key: AiTextKey) => s[key];
  const pollBusy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const r = await fetch('/api/admin/ai', { cache: 'no-store' });
      const b = await res_json(r);
      if (!r.ok) throw new Error(errorMessage(b?.error, fr ? 'Impossible de charger l’automatisation IA.' : 'Could not load AI automation.'));
      if (!mounted.current) return;
      setData(b as Overview);
      setLoadError('');
    } catch (error) {
      if (!mounted.current) return;
      if (!silent) setLoadError(errorMessage(error, fr ? 'Impossible de charger l’automatisation IA.' : 'Could not load AI automation.'));
    } finally {
      if (mounted.current && !silent) setLoading(false);
    }
  }, [fr]);

  useEffect(() => { void load(); }, [load]);

  /* Defaults once meta is known */
  const marginDefault = data?.meta.store.defaultMargin ?? 0;
  useEffect(() => {
    if (!runMargin && data) setRunMargin(String(marginDefault || 30));
  }, [data, marginDefault, runMargin]);

  const activeRuns = useMemo(() => (data?.runs ?? []).filter((r) => ACTIVE_STATUSES.includes(r.status)), [data]);

  /* Silent refresh while a run is active. */
  useEffect(() => {
    if (!activeRuns.length) return;
    const timer = setInterval(() => { void load(true); if (detailRun) void loadRunDetail(detailRun.id, true); }, 7000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRuns.length, detailRun?.id, load]);

  /* While this tab is open, drive active runs one step forward every 6 s (agent polls,
     deferred drafting passes, long chat calls cut by the server time budget). */
  const advanceIdx = useRef(0);
  useEffect(() => {
    if (!activeRuns.length) return;
    const timer = setInterval(() => { void advanceNextActive(); }, 6000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRuns.map((r) => r.id).join(',')]);

  async function advanceNextActive() {
    if (pollBusy.current || document.visibilityState === 'hidden') return;
    const list = activeRuns;
    if (!list.length) return;
    const target = list[advanceIdx.current % list.length];
    advanceIdx.current += 1;
    pollBusy.current = true;
    try {
      const res = await api('/api/admin/ai/runs', 'PATCH', { id: target.id, action: 'advance' });
      if (res?.run && detailRun && detailRun.id === target.id) setDetailRun(res.run as Run);
      await load(true);
    } catch {
      /* transient - next tick retries */
    } finally {
      pollBusy.current = false;
    }
  }

  async function loadRunDetail(id: string, silent = false) {
    if (!silent) setDetailLoading(true);
    try {
      const r = await fetch(`/api/admin/ai?run=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const b = await res_json(r);
      if (!r.ok) throw new Error(errorMessage(b?.error, fr ? 'Exécution introuvable.' : 'Run not found.'));
      if (mounted.current) setDetailRun(b.run as Run);
    } catch (error) {
      if (!silent) toast('error', errorMessage(error, fr ? 'Exécution introuvable.' : 'Run not found.'));
    } finally {
      if (mounted.current && !silent) setDetailLoading(false);
    }
  }

  /* ------------------------------ Providers ------------------------------ */

  function openAddProvider() {
    setModelOptions([]);
    setProviderForm(blankProvider(data?.meta.presets ?? []));
  }

  function onPickPreset(presetId: string) {
    if (!providerForm) return;
    const preset = (data?.meta.presets ?? []).find((p) => p.id === presetId);
    if (!preset) return;
    setProviderForm({
      ...providerForm,
      preset: preset.id,
      protocol: preset.protocol,
      base_url: preset.base_url,
      model: preset.default_model,
      domains: preset.protocol === 'manus_agent' ? ['research'] : [...preset.domains],
      api_key_env: providerForm.id ? providerForm.api_key_env : '',
      name: providerForm.name || (providerForm.id ? providerForm.name : ''),
    });
  }

  function toggleDomain(domain: string) {
    if (!providerForm) return;
    const has = providerForm.domains.includes(domain);
    const next = has ? providerForm.domains.filter((d) => d !== domain) : [...providerForm.domains, domain];
    setProviderForm({ ...providerForm, domains: next });
  }

  async function listModels() {
    if (!providerForm?.id) return;
    setModelsBusy(true);
    try {
      const res = await api('/api/admin/ai/providers/test', 'POST', { id: providerForm.id, kind: 'models' });
      const models: string[] = Array.isArray(res?.models) ? res.models : [];
      setModelOptions(models);
      toast(models.length ? 'success' : 'info', models.length ? `${uiText('modelsPicked')} (${models.length})` : uiText('modelsFail'));
    } catch (error) {
      toast('error', errorMessage(error, uiText('modelsFail')));
    } finally {
      setModelsBusy(false);
    }
  }

  async function saveProvider() {
    if (!providerForm) return;
    const body: Record<string, unknown> = {
      preset: providerForm.preset,
      name: providerForm.name.trim(),
      base_url: providerForm.base_url.trim(),
      model: providerForm.model.trim(),
      domains: providerForm.domains,
      priority: Number(providerForm.priority),
      enabled: providerForm.enabled,
      config: {
        ...(providerForm.check_credits === 'yes' ? { check_credits: true } : providerForm.check_credits === 'no' ? { check_credits: false } : {}),
        ...(providerForm.max_tokens.trim() && Number(providerForm.max_tokens) > 0 ? { max_tokens: Number(providerForm.max_tokens) } : {}),
        ...(providerForm.reasoning_effort ? { reasoning_effort: providerForm.reasoning_effort } : {}),
      },
    };
    if (providerForm.api_key_env.trim()) body.api_key_env = providerForm.api_key_env.trim();
    if (providerForm.remove_key) body.api_key = '';
    else if (providerForm.api_key.trim()) body.api_key = providerForm.api_key.trim();
    setSavingProvider(true);
    try {
      if (providerForm.id) {
        await api('/api/admin/ai/providers', 'PATCH', { id: providerForm.id, ...body });
      } else {
        await api('/api/admin/ai/providers', 'POST', body);
      }
      toast('success', uiText('savedOk'));
      setProviderForm(null);
      await load(true);
    } catch (error) {
      toast('error', errorMessage(error, uiText('saveFail')));
    } finally {
      setSavingProvider(false);
    }
  }

  async function testProvider(p: SafeProvider) {
    setTestingId(p.id);
    try {
      const res = await api('/api/admin/ai/providers/test', 'POST', { id: p.id });
      if (res?.result?.ok) toast('success', `${uiText('testOk')} ${res.result.detail || ''}`.trim());
      else toast('error', res?.result?.error || uiText('testFail'));
      if (data && Array.isArray(res?.providers)) setData({ ...data, providers: res.providers as SafeProvider[] });
      else await load(true);
    } catch (error) {
      toast('error', errorMessage(error, uiText('testFail')));
    } finally {
      setTestingId('');
    }
  }

  async function toggleProvider(p: SafeProvider) {
    try {
      const res = await api('/api/admin/ai/providers', 'PATCH', { id: p.id, enabled: !p.enabled });
      if (data && Array.isArray(res?.providers)) setData({ ...data, providers: res.providers as SafeProvider[] });
      else await load(true);
    } catch (error) {
      toast('error', errorMessage(error, uiText('saveFail')));
    }
  }

  async function resetProvider(p: SafeProvider) {
    const ok = await confirm({
      title: uiText('actionResetTitle'),
      message: uiText('actionResetMessage'),
      confirmLabel: uiText('actionReset'),
    });
    if (!ok) return;
    try {
      const res = await api('/api/admin/ai/providers', 'PATCH', { id: p.id, reset: true });
      if (data && Array.isArray(res?.providers)) setData({ ...data, providers: res.providers as SafeProvider[] });
      toast('success', uiText('resetOk'));
    } catch (error) {
      toast('error', errorMessage(error, uiText('saveFail')));
    }
  }

  async function deleteProvider(p: SafeProvider) {
    const ok = await confirm({
      title: uiText('actionDeleteTitle'),
      message: uiText('actionDeleteMessage'),
      confirmLabel: uiText('actionDelete'),
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api('/api/admin/ai/providers', 'DELETE', { id: p.id });
      if (data && Array.isArray(res?.providers)) setData({ ...data, providers: res.providers as SafeProvider[] });
      toast('success', uiText('deleteOk'));
    } catch (error) {
      toast('error', errorMessage(error, uiText('deleteFail')));
    }
  }

  /* -------------------------------- Runs --------------------------------- */

  async function startRun() {
    const brief = runBrief.trim();
    if (!brief && !runSupplier) {
      toast('error', uiText('runErrorBrief'));
      return;
    }
    setStarting(true);
    try {
      const res = await api('/api/admin/ai/runs', 'POST', {
        supplierId: runSupplier || null,
        categoryId: runCategory || null,
        brief,
        count: Number(runCount) || 5,
        productType: runProductType,
        marginPercent: runMargin === '' ? undefined : Number(runMargin),
        language: runLanguage,
        researchMode: runResearchMode,
        draftMode: runDraftMode,
        audit: runAudit,
      });
      toast('success', uiText('runStarted'));
      if (res?.run) setDetailRun(res.run as Run);
      setRunBrief('');
      await load(true);
    } catch (error) {
      toast('error', errorMessage(error, uiText('runStartFail')));
    } finally {
      setStarting(false);
    }
  }

  async function clearRunHistory() {
    const ok = await confirm({
      title: uiText('clearHistoryTitle'),
      message: uiText('clearHistoryMessage'),
      confirmLabel: uiText('clearHistory'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api('/api/admin/ai/runs', 'DELETE');
      if (detailRun && !ACTIVE_STATUSES.includes(detailRun.status)) setDetailRun(null);
      toast('success', uiText('clearHistoryDone'));
      await load(true);
    } catch (error) {
      toast('error', errorMessage(error, uiText('clearHistoryFail')));
    }
  }

  async function pollRun(run: Run) {
    setPollingRunId(run.id);
    try {
      const res = await api('/api/admin/ai/runs', 'PATCH', { id: run.id, action: 'advance' });
      if (res?.run) setDetailRun(res.run as Run);
      await load(true);
    } catch (error) {
      toast('error', errorMessage(error, uiText('runStartFail')));
    } finally {
      setPollingRunId('');
    }
  }

  async function cancelRun(run: Run) {
    const ok = await confirm({
      title: uiText('cancelTitle'),
      message: uiText('cancelMessage'),
      confirmLabel: uiText('runCancel'),
      danger: true,
    });
    if (!ok) return;
    setCancellingRunId(run.id);
    try {
      const res = await api('/api/admin/ai/runs', 'PATCH', { id: run.id, action: 'cancel' });
      toast('success', uiText('cancelOk'));
      if (res?.run) setDetailRun(res.run as Run);
      await load(true);
    } catch (error) {
      toast('error', errorMessage(error, uiText('runStartFail')));
    } finally {
      setCancellingRunId('');
    }
  }

  /* ------------------------------ Derived -------------------------------- */

  const providers = data?.providers ?? [];
  const runs = data?.runs ?? [];
  const readyProviders = providers.filter((p) => p.status === 'ready');
  const failovers = runs.reduce((sum, r) => sum + (r.trail ?? []).filter((t) => t.outcome === 'failed').length, 0);
  const draftsCreated = runs.reduce((sum, r) => sum + (r.drafts_created || 0), 0);
  const usageTotals = data?.stats
    ? { requests: data.stats.requests, tokens: data.stats.tokens, cost: data.stats.cost_usd }
    : runs.reduce(
        (acc, r) => {
          acc.requests += Number(r.requests ?? 0) || 0;
          acc.tokens += (Number(r.tokens_in ?? 0) || 0) + (Number(r.tokens_out ?? 0) || 0);
          acc.cost += Number(r.cost_usd ?? 0) || 0;
          return acc;
        },
        { requests: 0, tokens: 0, cost: 0 },
      );
  const activeCount = activeRuns.length;
  const hasUsableProvider = providers.some((p) => p.enabled && p.has_key && p.status !== 'exhausted' && p.status !== 'error');
  const supplierName = (id: string | null) => data?.meta.suppliers.find((x) => x.id === id)?.name ?? null;
  const selectedPreset = providerForm ? (data?.meta.presets ?? []).find((p) => p.id === providerForm.preset) ?? null : null;
  const runStatusLabel = (status: string) => {
    const map: Record<string, string> = {
      queued: uiText('runStatusQueued'),
      running: uiText('runStatusRunning'),
      awaiting_agent: uiText('runStatusAwaiting'),
      succeeded: uiText('runStatusSucceeded'),
      partial: uiText('runStatusPartial'),
      failed: uiText('runStatusFailed'),
      cancelled: uiText('runStatusCancelled'),
    };
    return map[status] ?? status;
  };
  const stageLabel = (stage: string) => {
    if (stage === 'research') return uiText('stageResearch');
    if (stage === 'drafting') return uiText('stageDrafting');
    return uiText('stageDone');
  };
  const providerStatusLabel = (status: string) => {
    const map: Record<string, string> = {
      ready: uiText('statusReady'),
      cooldown: uiText('statusCooldown'),
      exhausted: uiText('statusExhausted'),
      error: uiText('statusError'),
      untested: uiText('statusUntested'),
      disabled: uiText('statusDisabled'),
      needs_key: uiText('statusNeedsKey'),
    };
    return map[status] ?? status;
  };
  const domainLabel = (d: string) => (d === 'research' ? uiText('domainResearch') : uiText('domainDrafting'));
  const runStatusTone = (status: string): 'ok' | 'warn' | 'danger' | 'muted' | 'info' => {
    if (status === 'succeeded') return 'ok';
    if (status === 'failed') return 'danger';
    if (status === 'cancelled') return 'muted';
    if (status === 'partial') return 'warn';
    if (status === 'awaiting_agent') return 'info';
    return 'warn';
  };

  return (
    <div className="adm-stack">
      <div className="adm-head">
        <div>
          <div className="adm-eyebrow">{uiText('eyebrow')}</div>
          <h1>{uiText('title')}</h1>
          <p>{uiText('lede')}</p>
        </div>
        <div className="adm-head-actions">
          <Btn variant="secondary" icon={<RefreshCcw size={15} aria-hidden="true" />} onClick={() => { void load(); if (detailRun) void loadRunDetail(detailRun.id); }} loading={loading}>
            {uiText('refresh')}
          </Btn>
          <Btn variant="secondary" icon={<PackageCheck size={15} aria-hidden="true" />} onClick={() => setSupplierImportOpen(true)}>
            {fr ? 'Importer AliExpress / CJ' : 'Import AliExpress / CJ'}
          </Btn>
          <Btn variant="accent" icon={<Plus size={16} aria-hidden="true" />} onClick={openAddProvider}>
            {uiText('addProvider')}
          </Btn>
        </div>
      </div>

      <SectionNav
        ariaLabel={fr ? 'Blocs de l’automatisation' : 'Automation blocks'}
        label={fr ? 'Aller à' : 'Jump to'}
        items={[
          { id: 'ai-providers', label: uiText('providersTitle'), hint: providers.length || null },
          { id: 'ai-routing', label: uiText('orderResearch') },
          { id: 'ai-drafting', label: uiText('orderDrafting') },
          { id: 'ai-new-run', label: uiText('runNewTitle') },
          { id: 'ai-runs', label: uiText('runsTitle'), hint: runs.length || null },
        ]}
      />

      {loadError && <Alert kind="error">{loadError}</Alert>}
      {loading && !data && <Alert kind="info">{fr ? 'Chargement…' : 'Loading…'}</Alert>}

      {data && (
        <>
          {!data.meta.cronConfigured && (
            <Alert kind="warn">
              <TriangleAlert size={14} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
              {uiText('cronMissing')}
            </Alert>
          )}
          {data.meta.cronConfigured && (
            <Alert kind="success">{uiText('cronReady')}</Alert>
          )}

          <div className="adm-stats">
            <div className="adm-stat">
              <div className="adm-stat-top"><span>{uiText('statsProviders')}</span><Zap size={16} aria-hidden="true" /></div>
              <strong>{readyProviders.length}<span style={{ fontSize: 15, color: 'var(--adm-ink-3)', fontWeight: 500 }}> / {providers.length}</span></strong>
              <span>{uiText('statsProvidersSub')}</span>
            </div>
            <div className="adm-stat">
              <div className="adm-stat-top"><span>{uiText('statsRuns')}</span><Activity size={16} aria-hidden="true" /></div>
              <strong>{activeCount}</strong>
              <span>{uiText('statsRunsSub')}</span>
            </div>
            <div className="adm-stat">
              <div className="adm-stat-top"><span>{uiText('statsDrafts')}</span><Sparkles size={16} aria-hidden="true" /></div>
              <strong>{draftsCreated}</strong>
              <span>{uiText('statsDraftsSub')}</span>
            </div>
            <div className="adm-stat">
              <div className="adm-stat-top"><span>{uiText('statsFailovers')}</span><RotateCcw size={16} aria-hidden="true" /></div>
              <strong>{failovers}</strong>
              <span>{uiText('statsFailoversSub')}</span>
            </div>
            <div className="adm-stat">
              <div className="adm-stat-top"><span>{uiText('statsUsage')}</span><Coins size={16} aria-hidden="true" /></div>
              <strong>{usageTotals.requests}<span style={{ fontSize: 15, color: 'var(--adm-ink-3)', fontWeight: 500 }}> {uiText('statsUsageLine')}</span></strong>
              <span>
                {usageTotals.tokens.toLocaleString(fr ? 'fr-FR' : 'en-GB')} {uiText('statsUsageTokens')}
                {usageTotals.cost > 0 ? ` · $${usageTotals.cost.toFixed(usageTotals.cost < 0.01 ? 4 : 2)}` : ''}
              </span>
            </div>
          </div>

          {/* ------------------------------ Providers ------------------------------ */}
          <div className="adm-card adm-anchor-target" id="ai-providers">
            <div className="adm-card-head">
              <div>
                <h2>{uiText('providersTitle')}</h2>
                <p>{uiText('providersDesc')}</p>
              </div>
              <div className="adm-head-actions">
                <Btn variant="secondary" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={openAddProvider}>{uiText('addProvider')}</Btn>
              </div>
            </div>
            <div className="adm-card-section" style={{ paddingTop: 12 }}>
              {!providers.length ? (
                <Empty
                  icon={<BrainCircuit size={20} />}
                  title={uiText('noProviders')}
                  text={uiText('noProvidersText')}
                  action={<Btn variant="accent" size="sm" icon={<Plus size={14} aria-hidden="true" />} onClick={openAddProvider}>{uiText('addFirstProvider')}</Btn>}
                />
              ) : (
                <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
                  <table className="adm-table adm-table-compact" style={{ minWidth: 860 }}>
                    <thead>
                      <tr>
                        <th>{uiText('colProvider')}</th>
                        <th>{uiText('colDomains')}</th>
                        <th>{uiText('colPriority')}</th>
                        <th>{uiText('colStatus')}</th>
                        <th>{uiText('colSuccess')}</th>
                        <th><span className="sr-only">{uiText('colActions')}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {providers.map((p) => {
                        const total = p.success_count + p.fail_count;
                        const rate = total ? Math.round((p.success_count / total) * 100) : null;
                        const cooldown = p.cooldown_until ? new Date(p.cooldown_until) : null;
                        const cooling = p.status === 'cooldown' || p.status === 'exhausted';
                        return (
                          <tr key={p.id}>
                            <td>
                              <span className="cell-main">{p.name}</span>
                              <span className="cell-sub">
                                {p.protocol === 'manus_agent' ? `Manus agent · ${p.model || 'standard'}` : p.model}
                                {' · '}
                                {p.key_source === 'stored' ? uiText('keyStored') : p.key_source === 'env' ? `${uiText('keyEnv')} (${p.key_env || 'env'})` : uiText('keyNone')}
                                {p.key_hint ? ` · ${uiText('keyHint')} ${p.key_hint}` : ''}
                                {p.last_latency_ms ? ` · ${p.last_latency_ms} ms ${uiText('lastLatency')}` : ''}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                {p.domains.map((d) => <span key={d} className="adm-mini-tag">{domainLabel(d)}</span>)}
                                {p.protocol === 'manus_agent' && (
                                  <span className="adm-mini-tag" title={fr ? 'Agent asynchrone : utilisé pour la recherche, jamais pour la rédaction.' : 'Asynchronous agent: used for research, never for drafting.'}>
                                    {fr ? 'agent · recherche seule' : 'agent · research only'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="cell-num">{p.priority}</td>
                            <td>
                              <Chip tone={STATUS_TONE[p.status] ?? 'muted'}>{providerStatusLabel(p.status)}</Chip>
                              {p.status_detail && <span className="cell-sub" style={{ maxWidth: 230, whiteSpace: 'normal' }}>{p.status_detail}</span>}
                              {cooling && cooldown && !Number.isNaN(cooldown.getTime()) && (
                                <span className="cell-sub">{uiText('cooldownUntil')} {fmtDate(cooldown.toISOString(), lang, true)}</span>
                              )}
                              {p.status === 'ready' && p.credits_remaining !== null && (
                                <span className="cell-sub">{p.credits_remaining} {uiText('creditsLeft')}</span>
                              )}
                              {(p.cost_usd > 0 || p.tokens_used > 0) && (
                                <span className="cell-sub">
                                  {p.cost_usd > 0 ? `$${p.cost_usd.toFixed(p.cost_usd < 0.01 ? 4 : 2)} · ` : ''}{p.tokens_used.toLocaleString(fr ? 'fr-FR' : 'en-GB')} {uiText('statsUsageTokens')} · {p.requests_count} {uiText('runRequests').toLowerCase()}
                                </span>
                              )}
                              {!p.enabled && <span className="cell-sub">{uiText('statusDisabled')}</span>}
                            </td>
                            <td>
                              {rate === null ? '—' : (
                                <span>
                                  {rate}% <span style={{ color: 'var(--adm-ink-3)', fontSize: 12 }}>({p.success_count}/{total})</span>
                                </span>
                              )}
                            </td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" disabled={testingId === p.id} onClick={() => void testProvider(p)}>
                                  {testingId === p.id ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <FlaskConical size={13} aria-hidden="true" />}
                                  {testingId === p.id ? uiText('testInProgress') : uiText('actionTest')}
                                </button>
                                <button type="button" className="adm-link-btn" onClick={() => { setModelOptions([]); setProviderForm(providerToForm(p)); }}>{uiText('actionEdit')}</button>
                                <button type="button" className="adm-link-btn" onClick={() => void toggleProvider(p)}>
                                  <Power size={13} aria-hidden="true" /> {p.enabled ? (fr ? 'Désactiver' : 'Disable') : (fr ? 'Activer' : 'Enable')}
                                </button>
                                {p.retryable || p.status === 'error' ? (
                                  <button type="button" className="adm-link-btn" onClick={() => void resetProvider(p)}>{uiText('actionReset')}</button>
                                ) : null}
                                <button type="button" className="adm-link-btn danger" onClick={() => void deleteProvider(p)}>{uiText('actionDelete')}</button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {!providers.length && (
                <div style={{ marginTop: 12 }}>
                  <Alert kind="info">{uiText('freeNotice')}</Alert>
                </div>
              )}
            </div>
          </div>

          {/* ------------------------------ Failover order ------------------------------ */}
          <div className="adm-grid-2">
            <div className="adm-card adm-anchor-target" id="ai-routing">
              <div className="adm-card-head">
                <div>
                  <h2>{uiText('orderResearch')}</h2>
                  <p>{uiText('orderDesc')}</p>
                </div>
                <ListChecks size={18} aria-hidden="true" style={{ color: 'var(--adm-ink-3)' }} />
              </div>
              <div className="adm-card-section">
                {!data.order.research.length ? <span style={{ color: 'var(--adm-ink-3)', fontSize: 13 }}>{uiText('orderEmpty')}</span> : (
                  <ol className="adm-kv" style={{ paddingLeft: 18, listStyle: 'decimal' }}>
                    {data.order.research.map((p) => (
                      <li key={p.id} style={{ padding: '2px 0' }}>
                        <b>{p.name}</b> <span style={{ color: 'var(--adm-ink-3)' }}>· {p.protocol === 'manus_agent' ? 'Manus agent' : p.model} · {providerStatusLabel(p.status)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
            <div className="adm-card adm-anchor-target" id="ai-drafting">
              <div className="adm-card-head">
                <div>
                  <h2>{uiText('orderDrafting')}</h2>
                  <p>{uiText('orderDesc')}</p>
                </div>
                <Wand2 size={18} aria-hidden="true" style={{ color: 'var(--adm-ink-3)' }} />
              </div>
              <div className="adm-card-section">
                {!data.order.drafting.length ? <span style={{ color: 'var(--adm-ink-3)', fontSize: 13 }}>{uiText('orderEmpty')}</span> : (
                  <ol className="adm-kv" style={{ paddingLeft: 18, listStyle: 'decimal' }}>
                    {data.order.drafting.map((p) => (
                      <li key={p.id} style={{ padding: '2px 0' }}>
                        <b>{p.name}</b> <span style={{ color: 'var(--adm-ink-3)' }}>· {p.model} · {providerStatusLabel(p.status)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          </div>

          {/* ------------------------------ New run ------------------------------ */}
          <div className="adm-card adm-anchor-target" id="ai-new-run">
            <div className="adm-card-head">
              <div>
                <h2>{uiText('runNewTitle')}</h2>
                <p>{uiText('runNewDesc')}</p>
              </div>
              <Bot size={18} aria-hidden="true" style={{ color: 'var(--adm-ink-3)' }} />
            </div>
            <div className="adm-card-section">
              {!hasUsableProvider && (
                <div style={{ marginBottom: 12 }}>
                  <Alert kind="warn">{uiText('needProviderHint')}</Alert>
                </div>
              )}
              <div className="adm-form-grid" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label htmlFor="ai-supplier">{uiText('fieldSupplier')}</label>
                  <select id="ai-supplier" className="select" value={runSupplier} onChange={(e) => setRunSupplier(e.target.value)}>
                    <option value="">{uiText('fieldSupplierAny')}</option>
                    {data.meta.suppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>{sup.name}{sup.status !== 'active' ? ` (${statusLabel(sup.status, lang)})` : ''}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ai-category">{uiText('fieldCategory')}</label>
                  <select id="ai-category" className="select" value={runCategory} onChange={(e) => setRunCategory(e.target.value)}>
                    <option value="">{uiText('fieldCategoryAuto')}</option>
                    {data.meta.categories.filter((c) => c.active).map((cat) => {
                      const parent = cat.parent_id ? data.meta.categories.find((p) => p.id === cat.parent_id) : undefined;
                      const grand = parent?.parent_id ? data.meta.categories.find((p) => p.id === parent.parent_id) : undefined;
                      const indent = cat.parent_id ? (grand ? '\u00a0\u00a0\u00a0\u00a0└ ' : '\u00a0\u00a0└ ') : '';
                      const name = fr ? cat.name_fr : cat.name_en;
                      return <option key={cat.id} value={cat.id}>{`${indent}${name} (${cat.slug})`}</option>;
                    })}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ai-count">{uiText('fieldCount')}</label>
                  <input id="ai-count" className="input" type="number" min={1} max={10} step={1} value={runCount} onChange={(e) => setRunCount(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="ai-type">{uiText('fieldProductType')}</label>
                  <select id="ai-type" className="select" value={runProductType} onChange={(e) => setRunProductType(e.target.value)}>
                    {PRODUCT_TYPES.map((t) => <option key={t} value={t}>{statusLabel(t, lang)}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ai-margin">{uiText('fieldMargin')}</label>
                  <input id="ai-margin" className="input" type="number" min={0} max={90} step={1} value={runMargin} onChange={(e) => setRunMargin(e.target.value)} />
                  <span className="hint">{uiText('fieldMarginHint')}</span>
                </div>
                <div className="field">
                  <label htmlFor="ai-lang">{uiText('fieldLanguage')}</label>
                  <select id="ai-lang" className="select" value={runLanguage} onChange={(e) => setRunLanguage(e.target.value === 'en' ? 'en' : 'fr')}>
                    <option value="fr">Français</option>
                    <option value="en">English</option>
                  </select>
                  <span className="hint">{uiText('fieldLanguageHint')}</span>
                </div>
                <div className="field">
                  <label htmlFor="ai-research-mode">{uiText('fieldResearchMode')}</label>
                  <select id="ai-research-mode" className="select" value={runResearchMode} onChange={(e) => setRunResearchMode(e.target.value as 'auto' | 'chat' | 'agent_manus')}>
                    <option value="auto">{uiText('fieldResearchModeAuto')}</option>
                    <option value="chat">{uiText('fieldResearchModeChat')}</option>
                    <option value="agent_manus">{uiText('fieldResearchModeAgent')}</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ai-draft-mode">{uiText('fieldDraftMode')}</label>
                  <select id="ai-draft-mode" className="select" value={runDraftMode} onChange={(e) => setRunDraftMode(e.target.value === 'raw' ? 'raw' : 'ai')}>
                    <option value="ai">{uiText('fieldDraftModeAi')}</option>
                    <option value="raw">{uiText('fieldDraftModeRaw')}</option>
                  </select>
                </div>
                <div className="field">
                  <label className="adm-check" style={{ alignItems: 'flex-start', marginTop: 4 }}>
                    <input
                      type="checkbox"
                      checked={runAudit}
                      disabled={runDraftMode === 'raw'}
                      onChange={(e) => setRunAudit(e.target.checked)}
                    />
                    <span>
                      {uiText('fieldAudit')}
                      <span className="hint" style={{ display: 'block' }}>{uiText('fieldAuditHint')}</span>
                    </span>
                  </label>
                </div>
              </div>
              <div className="field" style={{ marginBottom: 8 }}>
                <label htmlFor="ai-brief">{uiText('fieldBrief')}</label>
                <textarea
                  id="ai-brief"
                  className="textarea"
                  rows={3}
                  maxLength={2000}
                  placeholder={uiText('fieldBriefPlaceholder')}
                  value={runBrief}
                  onChange={(e) => setRunBrief(e.target.value)}
                />
                <span className="hint">{uiText('fieldBriefHint')}</span>
                <span className="hint" style={{ color: 'var(--adm-warn)' }}>{uiText('sourceCaution')}</span>
              </div>
              <p className="modal-note" style={{ marginBottom: 12 }}>{uiText('supplierRequiredHint')}</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <Btn variant="accent" icon={<Play size={15} aria-hidden="true" />} loading={starting} disabled={!hasUsableProvider} onClick={() => void startRun()}>
                  {starting ? uiText('starting') : uiText('startRun')}
                </Btn>
                {!data.meta.suppliers.length && (
                  <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>
                    {fr ? 'Astuce : ajoutez vos fournisseurs dans l’onglet Fournisseurs pour cibler un catalogue précis.' : 'Tip: add your suppliers in the Suppliers tab to target a specific catalogue.'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* ------------------------------ Runs ------------------------------ */}
          <div className="adm-card adm-anchor-target" id="ai-runs">
            <div className="adm-card-head">
              <div>
                <h2>{uiText('runsTitle')}</h2>
                <p>{uiText('runsDesc')}</p>
              </div>
              <div className="adm-head-actions">
                {draftsCreated > 0 && <Btn variant="secondary" size="sm" icon={<ChevronUp size={14} aria-hidden="true" />} onClick={onOpenProducts}>{uiText('viewProducts')}</Btn>}
                {runs.some((run) => !ACTIVE_STATUSES.includes(run.status)) && <Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} onClick={() => void clearRunHistory()}>{uiText('clearHistory')}</Btn>}
              </div>
            </div>
            <div className="adm-card-section" style={{ paddingTop: 12 }}>
              {!runs.length ? (
                <Empty icon={<Bot size={20} />} title={uiText('noRuns')} text={uiText('noRunsText')} />
              ) : (
                <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
                  <table className="adm-table adm-table-compact" style={{ minWidth: 820 }}>
                    <thead>
                      <tr>
                        <th>{uiText('runDate')}</th>
                        <th>{uiText('runSupplier')}</th>
                        <th>{uiText('runStage')}</th>
                        <th>{uiText('runStatus')}</th>
                        <th>{uiText('runDrafts')}</th>
                        <th><span className="sr-only">{uiText('colActions')}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run) => {
                        const live = ACTIVE_STATUSES.includes(run.status);
                        const current = run.progress?.current as { stage?: string; provider?: string; model?: string | null } | null | undefined;
                        return (
                          <tr key={run.id}>
                            <td>
                              <span className="cell-main">{fmtDate(run.created_at, lang, true)}</span>
                              <span className="cell-sub">{run.brief ? run.brief.slice(0, 70) + (run.brief.length > 70 ? '…' : '') : (fr ? 'Sans brief' : 'No brief')}</span>
                            </td>
                            <td>
                              {run.supplier_id ? (supplierName(run.supplier_id) || (fr ? 'Fournisseur' : 'Supplier')) : uiText('runAnySupplier')}
                              <span className="cell-sub">{statusLabel(run.options?.productType ?? '', lang)} · ×{run.options?.count ?? '—'}</span>
                            </td>
                            <td>
                              {stageLabel(run.stage)}
                              {live && current?.provider && <span className="cell-sub">{current.provider}{current.model ? ` · ${current.model}` : ''}</span>}
                            </td>
                            <td>
                              <Chip tone={runStatusTone(run.status)}>{runStatusLabel(run.status)}</Chip>
                              {run.status === 'awaiting_agent' && run.progress?.agent_status && (
                                <span className="cell-sub">{fr ? 'Agent : ' : 'Agent: '}{String(run.progress.agent_status)}</span>
                              )}
                              {run.error && <span className="cell-sub" style={{ maxWidth: 240, whiteSpace: 'normal', color: 'var(--adm-danger)' }}>{run.error.slice(0, 140)}</span>}
                            </td>
                            <td className="cell-num">{run.drafts_created || '—'}</td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="adm-link-btn" onClick={() => { void loadRunDetail(run.id); }}>{uiText('runDetail')}</button>
                                {ACTIVE_STATUSES.includes(run.status) && (
                                  <button type="button" className="adm-link-btn" disabled={pollingRunId === run.id} onClick={() => void pollRun(run)}>
                                    {pollingRunId === run.id ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <RefreshCcw size={13} aria-hidden="true" />}
                                    {run.status === 'awaiting_agent' ? uiText('pollNow') : uiText('runResume')}
                                  </button>
                                )}
                                {live && (
                                  <button type="button" className="adm-link-btn danger" disabled={cancellingRunId === run.id} onClick={() => void cancelRun(run)}>
                                    <Square size={12} aria-hidden="true" /> {uiText('runCancel')}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* ------------------------------ Provider modal ------------------------------ */}
      {providerForm && (
        <Modal
          eyebrow={uiText('providersTitle')}
          title={providerForm.id ? uiText('modalEditTitle') : uiText('modalAddTitle')}
          desc={uiText('modalDesc')}
          onClose={() => setProviderForm(null)}
          size="lg"
          footer={
            <>
              <Btn variant="secondary" onClick={() => setProviderForm(null)}>{fr ? 'Annuler' : 'Cancel'}</Btn>
              <Btn
                variant="primary"
                icon={<Save size={15} aria-hidden="true" />}
                loading={savingProvider}
                disabled={!providerForm.name.trim() || !providerForm.base_url.trim() || !providerForm.domains.length || (!providerForm.id && !providerForm.api_key.trim() && !providerForm.api_key_env.trim() && !data?.meta.encryptionReady)}
                onClick={() => void saveProvider()}
              >
                {savingProvider ? uiText('saving') : uiText('saveProvider')}
              </Btn>
            </>
          }
        >
          <div style={{ display: 'grid', gap: 14 }}>
            {!providerForm.id && (
              <div className="field">
                <label htmlFor="ai-pf-preset">{uiText('fieldPreset')}</label>
                <select id="ai-pf-preset" className="select" value={providerForm.preset} onChange={(e) => onPickPreset(e.target.value)}>
                  {(data?.meta.presets ?? []).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
                {selectedPreset && (
                  <span className="hint">
                    {selectedPreset.note}
                    {selectedPreset.docs ? <> · <b>{uiText('presetNote')}:</b> {selectedPreset.docs}</> : null}
                  </span>
                )}
              </div>
            )}
            <div className="adm-form-grid">
              <div className="field">
                <label htmlFor="ai-pf-name">{uiText('fieldName')}</label>
                <input id="ai-pf-name" className="input" maxLength={80} placeholder={selectedPreset?.label ?? 'OpenRouter'} value={providerForm.name} onChange={(e) => setProviderForm({ ...providerForm, name: e.target.value })} />
                <span className="hint">{uiText('fieldNameHint')}</span>
              </div>
              <div className="field">
                <label htmlFor="ai-pf-priority">{uiText('fieldPriority')}</label>
                <input id="ai-pf-priority" className="input" type="number" min={0} max={1000} step={1} value={providerForm.priority} onChange={(e) => setProviderForm({ ...providerForm, priority: e.target.value })} />
                <span className="hint">{uiText('fieldPriorityHint')}</span>
              </div>
              <div className="field">
                <label htmlFor="ai-pf-url">{uiText('fieldBaseUrl')}</label>
                <input id="ai-pf-url" className="input" placeholder="https://openrouter.ai/api/v1" value={providerForm.base_url} onChange={(e) => setProviderForm({ ...providerForm, base_url: e.target.value })} />
                <span className="hint">{uiText('fieldBaseUrlHint')}</span>
              </div>
              <div className="field">
                <label htmlFor="ai-pf-model">{uiText('fieldModel')}</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input id="ai-pf-model" className="input" list="ai-model-options" placeholder={selectedPreset?.default_model || 'model-id'} value={providerForm.model} onChange={(e) => setProviderForm({ ...providerForm, model: e.target.value })} />
                  {providerForm.id && providerForm.protocol !== 'manus_agent' && (
                    <Btn variant="secondary" size="sm" loading={modelsBusy} disabled={!providerForm.has_stored_key} onClick={() => void listModels()}>
                      {modelsBusy ? uiText('modelsLoading') : uiText('modelsList')}
                    </Btn>
                  )}
                </div>
                <datalist id="ai-model-options">
                  {Array.from(new Set([...(modelOptions ?? []), ...(selectedPreset?.suggested_models ?? [])])).map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
                <span className="hint">
                  {uiText('fieldModelHint')}
                  {(selectedPreset?.suggested_models ?? []).length > 0 && (
                    <> · <b>{uiText('presetDefaultModel')}:</b> {(selectedPreset?.suggested_models ?? []).slice(0, 3).join(', ')}</>
                  )}
                </span>
              </div>
            </div>

            <div className="field">
              <span className="field-label">{uiText('fieldDomains')}</span>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                <label className="adm-check" style={{ alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={providerForm.domains.includes('research')}
                    onChange={() => toggleDomain('research')}
                  />
                  <span>{uiText('fieldDomainResearch')}</span>
                </label>
                <label className="adm-check" style={{ alignItems: 'center', opacity: providerForm.preset === 'manus' ? 0.5 : 1 }}>
                  <input
                    type="checkbox"
                    disabled={providerForm.preset === 'manus'}
                    checked={providerForm.domains.includes('drafting')}
                    onChange={() => toggleDomain('drafting')}
                  />
                  <span>{uiText('fieldDomainDrafting')}{providerForm.preset === 'manus' ? (fr ? ' — agent : recherche uniquement' : ' — agent: research only') : ''}</span>
                </label>
              </div>
            </div>

            <div className="field">
              <label htmlFor="ai-pf-key">{uiText('fieldKey')}</label>
              <input
                id="ai-pf-key"
                className="input"
                type="password"
                autoComplete="new-password"
                placeholder={providerForm.has_stored_key ? '••••••••••••' : (selectedPreset?.key_hint || 'sk-…')}
                value={providerForm.api_key}
                disabled={!data?.meta.encryptionReady || providerForm.remove_key}
                onChange={(e) => setProviderForm({ ...providerForm, api_key: e.target.value })}
              />
              <span className="hint">
                {providerForm.has_stored_key ? uiText('fieldKeyHintStored') : uiText('fieldKeyHintNew')}
                {providerForm.has_stored_key && providerForm.key_hint ? ` (${uiText('savedKeyHidden')}: ${providerForm.key_hint})` : ''}
              </span>
              {!data?.meta.encryptionReady && <span className="err">{uiText('encryptionMissing')}</span>}
              {providerForm.has_stored_key && (
                <label className="adm-check" style={{ alignItems: 'center', marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={providerForm.remove_key}
                    onChange={(e) => setProviderForm({ ...providerForm, remove_key: e.target.checked, api_key: '' })}
                  />
                  <span>{uiText('fieldKeyRemove')}</span>
                </label>
              )}
            </div>

            <div className="field">
              <label htmlFor="ai-pf-env">{uiText('fieldKeyEnv')}</label>
              <input
                id="ai-pf-env"
                className="input"
                placeholder={selectedPreset?.env_names?.[0] || 'AI_PROVIDER_API_KEY'}
                value={providerForm.api_key_env}
                onChange={(e) => setProviderForm({ ...providerForm, api_key_env: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') })}
              />
              <span className="hint">{uiText('fieldKeyEnvHint')}</span>
            </div>

            <label className="adm-check" style={{ alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={providerForm.enabled}
                onChange={(e) => setProviderForm({ ...providerForm, enabled: e.target.checked })}
              />
              <span>{uiText('fieldEnabled')}</span>
            </label>

            <details className="adm-details">
              <summary>{uiText('fieldAdvanced')}</summary>
              <div className="adm-form-grid" style={{ marginTop: 10 }}>
                <div className="field">
                  <label htmlFor="ai-pf-credits">{uiText('fieldCheckCredits')}</label>
                  <select id="ai-pf-credits" className="select" value={providerForm.check_credits} onChange={(e) => setProviderForm({ ...providerForm, check_credits: e.target.value === 'yes' ? 'yes' : e.target.value === 'no' ? 'no' : 'auto' })}>
                    <option value="auto">{uiText('optAuto')}</option>
                    <option value="yes">{uiText('optYes')}</option>
                    <option value="no">{uiText('optNo')}</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ai-pf-maxtok">{uiText('fieldMaxTokens')}</label>
                  <input id="ai-pf-maxtok" className="input" type="number" min={64} max={32000} step={64} placeholder="1600" value={providerForm.max_tokens} onChange={(e) => setProviderForm({ ...providerForm, max_tokens: e.target.value })} />
                  <span className="hint">{uiText('fieldMaxTokensHint')}</span>
                </div>
                {providerForm.protocol !== 'manus_agent' && (
                  <div className="field">
                    <label htmlFor="ai-pf-effort">{uiText('fieldReasoningEffort')}</label>
                    <select id="ai-pf-effort" className="select" value={providerForm.reasoning_effort} onChange={(e) => setProviderForm({ ...providerForm, reasoning_effort: e.target.value })}>
                      <option value="">{uiText('optDefault')}</option>
                      <option value="low">low</option>
                      <option value="medium">medium</option>
                      <option value="high">high</option>
                    </select>
                  </div>
                )}
              </div>
            </details>

            <p className="modal-note">
              {fr
                ? 'Le fournisseur passe en « Non testé » dès qu’une clé est enregistrée. Cliquez sur « Tester » pour vérifier la clé et le modèle ; après un test réussi, il passe en « Prêt » et entre dans la rotation.'
                : 'A provider becomes “Untested” as soon as a key is stored. Click “Test” to verify the key and model; after a successful test it turns “Ready” and joins the rotation.'}
            </p>
          </div>
        </Modal>
      )}

      {/* ------------------------------ Run detail modal ------------------------------ */}
      {(detailRun || detailLoading) && (
        <Modal
          eyebrow={uiText('runsTitle')}
          title={detailRun ? runStatusLabel(detailRun.status) : (fr ? 'Chargement…' : 'Loading…')}
          desc={detailRun ? `${stageLabel(detailRun.stage)} · ${fmtDate(detailRun.created_at, lang, true)}` : undefined}
          onClose={() => setDetailRun(null)}
          size="lg"
          footer={
            detailRun ? (
              <>
                <div className="left">
                  {detailRun.agent_task_url && (
                    <a className="adm-link-btn" href={safeHref(detailRun.agent_task_url) ?? undefined} target="_blank" rel="noreferrer">
                      <ExternalLink size={14} aria-hidden="true" /> {uiText('runOpenAgent')}
                    </a>
                  )}
                  {detailRun.drafts_created > 0 && (
                    <button type="button" className="adm-link-btn" onClick={() => { setDetailRun(null); onOpenProducts(); }}>
                      {uiText('viewProducts')}
                    </button>
                  )}
                </div>
                {ACTIVE_STATUSES.includes(detailRun.status) && (
                  <Btn variant="primary" icon={<RefreshCcw size={14} aria-hidden="true" />} loading={pollingRunId === detailRun.id} onClick={() => void pollRun(detailRun)}>
                    {detailRun.status === 'awaiting_agent' ? uiText('pollNow') : uiText('runResume')}
                  </Btn>
                )}
                {ACTIVE_STATUSES.includes(detailRun.status) && (
                  <Btn variant="danger" icon={<Square size={13} aria-hidden="true" />} loading={cancellingRunId === detailRun.id} onClick={() => void cancelRun(detailRun)}>
                    {uiText('runCancel')}
                  </Btn>
                )}
                <Btn variant="secondary" onClick={() => setDetailRun(null)}>{uiText('close')}</Btn>
              </>
            ) : (
              <Btn variant="secondary" onClick={() => setDetailRun(null)}>{uiText('close')}</Btn>
            )
          }
        >
          {detailLoading && !detailRun ? (
            <div style={{ display: 'grid', placeItems: 'center', padding: 30 }}><Loader2 className="spin" size={22} /></div>
          ) : detailRun ? (
            <div style={{ display: 'grid', gap: 16 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <Chip tone={runStatusTone(detailRun.status)}>{runStatusLabel(detailRun.status)}</Chip>
                <Chip tone="info">{stageLabel(detailRun.stage)}</Chip>
                <Chip tone="muted">{detailRun.trigger_source === 'cron' ? (fr ? 'Planificateur' : 'Scheduler') : (fr ? 'Manuel' : 'Manual')}</Chip>
                {detailRun.progress?.current?.provider && (
                  <Chip tone="brand">
                    <Loader2 size={12} className="spin" aria-hidden="true" />
                    {detailRun.progress.current.provider}{detailRun.progress.current.model ? ` · ${detailRun.progress.current.model}` : ''}
                  </Chip>
                )}
                {ACTIVE_STATUSES.includes(detailRun.status) && (
                  <AgentBudget startedAt={detailRun.started_at ?? detailRun.created_at} lang={lang} />
                )}
                {detailRun.progress?.agent_credits_used != null && (
                  <Chip tone="muted">{fr ? 'Crédits agent' : 'Agent credits'} · {String(detailRun.progress.agent_credits_used)}</Chip>
                )}
              </div>

              {detailRun.status === 'awaiting_agent' && (
                <Alert kind="info">{uiText('waitingHint')}</Alert>
              )}
              {detailRun.error && <Alert kind="error">{detailRun.error}</Alert>}
              {detailRun.result_summary && <Alert kind="success">{detailRun.result_summary}</Alert>}

              <dl className="adm-kv">
                <dt>{uiText('fieldSupplier')}</dt>
                <dd>{detailRun.supplier_id ? (supplierName(detailRun.supplier_id) || detailRun.supplier_id) : uiText('runAnySupplier')}</dd>
                <dt>{uiText('fieldBrief')}</dt>
                <dd>{detailRun.brief || '—'}</dd>
                <dt>{uiText('runMode')}</dt>
                <dd>
                  {detailRun.options?.researchMode === 'chat' ? uiText('fieldResearchModeChat') : detailRun.options?.researchMode === 'agent_manus' ? uiText('fieldResearchModeAgent') : uiText('fieldResearchModeAuto')}
                  {' · '}
                  {detailRun.options?.draftMode === 'raw' ? uiText('fieldDraftModeRaw') : uiText('fieldDraftModeAi')}
                  {' · '}
                  {statusLabel(detailRun.options?.productType ?? '', lang)}
                  {' · ×'}{detailRun.options?.count ?? '—'}
                </dd>
                <dt>{uiText('runDraftsCreated')}</dt>
                <dd>{detailRun.drafts_created || 0}</dd>
                <dt>{uiText('runRequests')}</dt>
                <dd>{detailRun.requests ?? 0}</dd>
                <dt>{uiText('tokIn')} / {uiText('tokOut')}</dt>
                <dd>{(detailRun.tokens_in ?? 0).toLocaleString(fr ? 'fr-FR' : 'en-GB')} / {(detailRun.tokens_out ?? 0).toLocaleString(fr ? 'fr-FR' : 'en-GB')}</dd>
                {detailRun.cost_usd !== undefined && detailRun.cost_usd !== null && detailRun.cost_usd > 0 && (
                  <>
                    <dt>{uiText('runCost')}</dt>
                    <dd>${Number(detailRun.cost_usd).toFixed(Number(detailRun.cost_usd) < 0.01 ? 4 : 2)}</dd>
                  </>
                )}
                {detailRun.started_at && (
                  <>
                    <dt>{uiText('runDate')}</dt>
                    <dd>{fmtDate(detailRun.started_at, lang, true)}{detailRun.finished_at ? ` → ${fmtDate(detailRun.finished_at, lang, true)}` : ''}</dd>
                  </>
                )}
              </dl>

              {detailRun.candidates?.length > 0 && (
                <div>
                  <div className="adm-section-title"><h3>{uiText('runCandidates')} ({detailRun.candidates.length})</h3></div>
                  <div className="adm-stack" style={{ gap: 8 }}>
                    {detailRun.candidates.map((c, i) => (
                      <div key={`${c.title}-${i}`} style={{ border: '1px solid var(--adm-line)', borderRadius: 8, padding: '10px 12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                          <b>{c.title}</b>
                          <span style={{ fontSize: 12, color: 'var(--adm-ink-3)', whiteSpace: 'nowrap' }}>
                            {c.cost_price !== null && c.cost_price !== undefined ? `${c.cost_price} ${c.currency || ''}` : (fr ? 'coût n.c.' : 'cost n/a')}
                            {c.moq ? ` · MOQ ${c.moq}` : ''}
                          </span>
                        </div>
                        {c.summary && <p style={{ fontSize: 12.5, color: 'var(--adm-ink-2)', margin: '4px 0 0' }}>{c.summary.slice(0, 260)}</p>}
                        <div style={{ display: 'flex', gap: 10, marginTop: 4, flexWrap: 'wrap', fontSize: 12 }}>
                          {c.source_url && safeHref(c.source_url) && <a className="adm-link-btn" href={safeHref(c.source_url) as string} target="_blank" rel="noreferrer"><ExternalLink size={12} aria-hidden="true" /> {fr ? 'Page source' : 'Source page'}</a>}
                          {c.supplier_sku && <span style={{ color: 'var(--adm-ink-3)' }}>SKU {c.supplier_sku}</span>}
                          {c.category_slug && <span style={{ color: 'var(--adm-ink-3)' }}>{c.category_slug}</span>}
                          {c.lead_time_days ? <span style={{ color: 'var(--adm-ink-3)' }}>{c.lead_time_days} {fr ? 'j' : 'd'}</span> : null}
                        </div>
                      </div>
                    ))}
                    {(detailRun.progress?.research?.candidates ?? 0) > detailRun.candidates.length && (
                      <span style={{ fontSize: 12, color: 'var(--adm-ink-3)' }}>
                        +{detailRun.progress.research.candidates - detailRun.candidates.length} {uiText('candidatesMore')}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {detailRun.trail?.length > 0 && (
                <div>
                  <div className="adm-section-title"><h3>{uiText('runTrail')} ({detailRun.trail.length})</h3></div>
                  <div className="adm-stack" style={{ gap: 4 }}>
                    {detailRun.trail.map((t, i) => (
                      <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 12.5, flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--adm-ink-3)', whiteSpace: 'nowrap' }}>{fmtDate(t.at, lang, true)}</span>
                        <Chip tone={t.outcome === 'success' ? 'ok' : t.outcome === 'failed' ? 'danger' : 'muted'}>
                          {t.outcome === 'success' ? uiText('outcomeSuccess') : t.outcome === 'failed' ? uiText('outcomeFailed') : uiText('outcomeSkipped')}
                        </Chip>
                        <span><b>{t.provider}</b>{t.model ? ` · ${t.model}` : ''}</span>
                        <span style={{ color: 'var(--adm-ink-3)' }}>{domainLabel(t.domain)}{t.stage === 'drafting' ? ` · ${uiText('stageDrafting')}` : ''}</span>
                        {t.kind && <span style={{ color: 'var(--adm-danger)' }}>{t.kind}</span>}
                        {t.ms ? <span style={{ color: 'var(--adm-ink-3)' }}>{t.ms} ms</span> : null}
                        {t.error && <span style={{ color: 'var(--adm-danger)', flexBasis: '100%' }}>{t.error}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {detailRun.log?.length > 0 && (
                <div>
                  <div className="adm-section-title"><h3>{uiText('runLog')}</h3></div>
                  <div style={{ display: 'grid', gap: 3, maxHeight: 220, overflow: 'auto', fontSize: 12.5 }}>
                    {detailRun.log.map((l, i) => (
                      <div key={i} style={{ display: 'flex', gap: 8 }}>
                        <span style={{ color: 'var(--adm-ink-3)', whiteSpace: 'nowrap' }}>{fmtDate(l.at, lang, true)}</span>
                        <span style={{ color: l.level === 'error' ? 'var(--adm-danger)' : l.level === 'warn' ? 'var(--adm-warn)' : 'var(--adm-ink-2)' }}>{l.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {detailRun.options?.supplierId && !detailRun.supplier_id && (
                <Alert kind="warn">{fr ? 'Le fournisseur choisi a été supprimé ; les brouillons ne sont plus liés.' : 'The chosen supplier was deleted; drafts are no longer linked to it.'}</Alert>
              )}
            </div>
          ) : null}
        </Modal>
      )}

      {supplierImportOpen && (
        <SupplierImportModal
          lang={lang}
          suppliers={(data?.meta.suppliers ?? []) as never}
          onClose={() => setSupplierImportOpen(false)}
          onCreated={() => { void load(); onOpenProducts(); }}
        />
      )}
    </div>
  );
}

/** Reads a JSON body without throwing on HTML error pages (e.g. a 502 from the proxy). */
async function res_json(r: Response): Promise<any> {
  try {
    return await r.json();
  } catch {
    return null;
  }
}
