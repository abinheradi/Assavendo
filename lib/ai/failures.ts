/* Classification of provider failures: decides whether the router should cool a provider
   down, mark its credit as exhausted (until reset), or skip it only for this request. */

import type { AiFailure, AiFailureKind } from './types';

const INSUFFICIENT_QUOTA_RE =
  /insufficient[_ ]quota|insufficient[_ ]balance|insufficient[_ ]credits?|exceeded your current quota|out of credits|credit balance|no credits|billing (hard|not|is|limit)|payment required|requires? (a )?paid|paid plan|upgrade to|top up|add (more )?credits|balance is (too low|insufficient|zero|0)|quota (has been )?(exceeded|exhausted)/i;
const MODEL_RE =
  /(model|deployment).{0,24}(not found|does not exist|invalid|unsupported|unavailable|deprecated|decommissioned)|not a valid model|invalid model|unknown model|model_not_found|has been deprecated/i;
const AUTH_RE = /api[_ ]?key|unauthorized|unauthenticated|authentication|invalid key|forbidden|permission_denied|permission denied|not allowed to access/i;
const RATE_RE = /rate[_ -]?limit|too many requests|requests? per|tokens? per|try again in|retry (after|in)|slow down|resource[_ ]exhausted/i;
/* Daily / free-tier quota exhausted: retry only after the reset window (not a short burst limit). */
const QUOTA_WINDOW_RE = /(free[- ]models?[- ]per[- ]day|requests? per day|per[- ]day|daily (limit|quota)|\(RPD\)|RPD\b|per day\b)/i;
/* Short-term (per-minute / per-second) limits: a plain cooldown is enough. */
const SHORT_WINDOW_RE = /(per minute|per-minute|\(RPM\)|\bRPM\b|per second|per-second|\bRPS\b|\bTPM\b|tokens per minute)/i;

function parseHeaderRetryAfter(headers: Headers | null): number | undefined {
  if (!headers) return undefined;
  const candidates: number[] = [];
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) candidates.push(Math.min(Math.ceil(seconds), 86_400));
    else {
      const date = new Date(retryAfter);
      if (!Number.isNaN(date.getTime())) {
        const diff = Math.ceil((date.getTime() - Date.now()) / 1000);
        if (diff > 0) candidates.push(Math.min(diff, 86_400));
      }
    }
  }
  // Several rate-limit buckets can be exposed (Groq: requests + tokens); the longest wait is
  // the moment the provider is fully usable again.
  const resets = ['x-ratelimit-reset', 'x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens']
    .map((name) => headers.get(name))
    .filter((v): v is string => Boolean(v && v.trim()));
  for (const reset of resets) {
    const seconds = parseDurationSeconds(reset);
    if (seconds !== undefined) candidates.push(Math.max(1, Math.min(Math.ceil(seconds), 86_400)));
  }
  return candidates.length ? Math.max(...candidates) : undefined;
}

/** Parses "45s", "500ms", "2h", "1m30s", "1h2m3s" (Groq's x-ratelimit-reset-* format) into seconds. */
function parseDurationSeconds(value: string): number | undefined {
  const text = value.trim().toLowerCase();
  if (!text) return undefined;
  let total = 0;
  let matched = false;
  const re = /(\d+(?:\.\d+)?)\s*(ms|h|m|s)/g;
  let m: RegExpExecArray | null;
  let consumed = 0;
  while ((m = re.exec(text)) !== null) {
    consumed += m[0].length;
    const n = Number(m[1]);
    if (!Number.isFinite(n)) continue;
    matched = true;
    if (m[2] === 'ms') total += n / 1000;
    else if (m[2] === 's') total += n;
    else if (m[2] === 'm') total += n * 60;
    else total += n * 3600;
  }
  // Reject strings with leftover characters that are not pure duration expressions.
  if (!matched || consumed === 0) return undefined;
  return total > 0 ? total : undefined;
}

function parseRetryAfter(headers: Headers | null, message: string): number | undefined {
  const headerValue = parseHeaderRetryAfter(headers);
  if (headerValue !== undefined) return headerValue;
  const inMessage = /(?:try again|retry) (?:in|after) (\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec(?:onds?)?|m|min(?:utes?)?|h|hours?|days?)/i.exec(message);
  if (inMessage) {
    const n = Number(inMessage[1]);
    const unit = inMessage[2].toLowerCase();
    const factor = unit.startsWith('ms') || unit.startsWith('milli') ? 0.001
      : unit.startsWith('s') ? 1
        : unit.startsWith('m') ? 60
          : unit.startsWith('h') ? 3600
            : 86_400;
    return Math.max(1, Math.min(Math.ceil(n * factor), 86_400));
  }
  if (/\bper day\b|\bdaily\b|\bper-day\b/i.test(message)) return 6 * 3600;
  if (/\bper hour\b|\bhourly\b/i.test(message)) return 3600;
  if (/\bper minute\b|\bper-minute\b/i.test(message)) return 90;
  return undefined;
}

function geminiError(json: unknown): { message: string; code: string } | null {
  if (!json || typeof json !== 'object') return null;
  const arr = (json as Record<string, unknown>).error;
  if (Array.isArray(arr) && arr.length && typeof arr[0] === 'object') {
    const first = arr[0] as Record<string, unknown>;
    const status = typeof first.status === 'string' ? first.status : '';
    const message = typeof first.message === 'string' ? first.message : '';
    if (!message && !status) return null;
    const code = /RESOURCE_EXHAUSTED/i.test(status) ? 'resource_exhausted' : /PERMISSION|UNAUTH|FORBIDDEN/i.test(status) ? 'permission_denied' : /INVALID_ARGUMENT/i.test(status) ? 'invalid_argument' : /NOT_FOUND/i.test(status) ? 'not_found' : status.toLowerCase();
    return { message: message || status, code };
  }
  return null;
}

function retryDelayMs(json: unknown): number | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const arr = (json as Record<string, unknown>).error;
  if (!Array.isArray(arr)) return undefined;
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const details = (entry as Record<string, unknown>).details;
    if (!Array.isArray(details)) continue;
    for (const d of details) {
      if (!d || typeof d !== 'object') continue;
      const obj = d as Record<string, unknown>;
      const type = String(obj['@type'] ?? '');
      if (/RetryInfo/i.test(type) && typeof obj.retryDelay === 'string') {
        const m = /^(\d+(?:\.\d+)?)s$/.exec(obj.retryDelay.trim());
        if (m) return Math.max(1, Math.min(Math.ceil(Number(m[1])), 86_400));
      }
    }
  }
  return undefined;
}

function extractErrorMessage(rawBody: string, json: unknown): string {
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    const gem = geminiError(json);
    if (gem) return gem.message;
    const err = obj.error;
    if (typeof err === 'string') return err;
    if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      const msg = e.message ?? e.detail ?? e.code ?? e.type;
      if (typeof msg === 'string') return msg;
      if (msg !== undefined) return JSON.stringify(msg).slice(0, 300);
    }
    if (typeof obj.message === 'string') return obj.message;
    if (typeof obj.detail === 'string') return obj.detail;
  }
  const text = rawBody.replace(/\s+/g, ' ').trim();
  return text.slice(0, 300) || 'Provider returned an error.';
}

function extractErrorCode(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const gem = geminiError(json);
  if (gem) return gem.code;
  const obj = json as Record<string, unknown>;
  const err = obj.error;
  if (err && typeof err === 'object') {
    const e = err as Record<string, unknown>;
    return String(e.code ?? e.type ?? e.status ?? '').toLowerCase();
  }
  if (typeof err === 'string') return err.toLowerCase();
  return String(obj.code ?? obj.error_code ?? '').toLowerCase();
}

/**
 * Normalises an HTTP failure from any supported provider. Semantics shared by
 * OpenAI-compatible APIs, Google, Together, Groq, OpenRouter and Manus:
 * 401/403 → invalid key, 402 → no credits, 429 → quota/credits or rate limit
 * (the body distinguishes the two), 404/400 model errors → wrong model name.
 */
export function classifyHttpFailure(status: number, rawBody: string, headers: Headers | null, providerLabel: string): AiFailure {
  let json: unknown = null;
  try {
    json = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    json = null;
  }
  const message = extractErrorMessage(rawBody, json);
  const code = extractErrorCode(json);
  // Prefer the total wait when the provider exposes several buckets (Groq: x-ratelimit-reset-requests/tokens).
  let retryAfterSec = parseHeaderRetryAfter(headers);
  const bodyRetry = parseRetryAfter(null, message);
  if (bodyRetry !== undefined && (retryAfterSec === undefined || bodyRetry > retryAfterSec)) retryAfterSec = bodyRetry;
  if (retryAfterSec === undefined) retryAfterSec = retryDelayMs(json);

  const creditLike =
    INSUFFICIENT_QUOTA_RE.test(message) ||
    ['insufficient_quota', 'billing_hard_limit_reached', 'billing_not_active', 'invalid_balance', 'insufficient_credits', 'insufficient_balance'].includes(code);
  const modelLike = MODEL_RE.test(message) || code === 'model_not_found' || code === 'invalid_model' || code === 'deployment_not_found';
  const authLike = AUTH_RE.test(message) || ['unauthenticated', 'permission_denied', 'invalid_api_key', 'invalid_api_key_error', 'forbidden'].includes(code);
  const rateLike = RATE_RE.test(message) || code === 'rate_limited' || code === 'rate_limit_exceeded' || code === 'too_many_requests';

  const quotaWindow = QUOTA_WINDOW_RE.test(message) || code === 'resource_exhausted' || status === 429;
  const shortWindow = SHORT_WINDOW_RE.test(message);

  let kind: AiFailureKind;
  if (status === 402) kind = 'credits';
  else if (creditLike) kind = retryAfterSec && retryAfterSec <= 900 ? 'rate_limit' : 'credits';
  else if (status === 429 || rateLike) kind = 'rate_limit';
  else if (modelLike) kind = 'model';
  else if (status === 401 || status === 403 || authLike) kind = 'auth';
  else if (status === 400 || status === 404 || status === 422) kind = 'request';
  else if (status >= 500) kind = 'transient';
  else kind = 'request';

  let effectiveRetry = retryAfterSec;
  if (kind === 'rate_limit' && !effectiveRetry) effectiveRetry = 120;
  // A 429 whose body names a daily quota with no reset header/instruction is not a short
  // burst limit: cool the provider for a quota window instead of hammering it every 2 minutes.
  if (kind === 'rate_limit' && !retryAfterSec && quotaWindow && !shortWindow) {
    effectiveRetry = /free[- ]models?[- ]per[- ]day|free-tier|free tier|daily|per[- ]day|RPD/i.test(message) ? 6 * 3600 : 3600;
  }

  return { kind, status, message: `${providerLabel}: ${message}`, retryAfterSec: effectiveRetry };
}

export function classifyTimeout(providerLabel: string): AiFailure {
  return { kind: 'transient', message: `${providerLabel}: request timed out.` };
}

export function classifyNetworkError(providerLabel: string, detail: string): AiFailure {
  return { kind: 'transient', message: `${providerLabel}: network error (${detail.slice(0, 120)}).` };
}

/**
 * Converts a provider failure into the persisted state change on the provider row.
 * - auth / credits → exhausted (needs top-up, new key or a timer when the provider said when)
 * - rate_limit / transient / model → cooldown (auto-retry after the delay)
 * - request / parse → no state change (do not penalise the provider)
 */
export function planFailureState(failure: AiFailure, now = Date.now()): {
  status?: 'cooldown' | 'exhausted' | 'error';
  cooldown_until?: string | null;
  status_detail?: string;
} {
  const iso = (ms: number) => new Date(now + ms).toISOString();
  switch (failure.kind) {
    case 'auth':
      return { status: 'exhausted', cooldown_until: null, status_detail: 'API key rejected or not permitted — replace the key.' };
    case 'credits':
      return {
        status: 'exhausted',
        cooldown_until: failure.retryAfterSec ? iso(failure.retryAfterSec * 1000) : null,
        status_detail: failure.retryAfterSec
          ? 'Quota reached — automatic retry after the reset window.'
          : 'Out of credits or quota exhausted — top up or replace the key, then retry.',
      };
    case 'rate_limit':
      return {
        status: 'cooldown',
        cooldown_until: iso((failure.retryAfterSec ?? 120) * 1000),
        status_detail: 'Rate-limited — cooling down, will be picked again automatically.',
      };
    case 'model':
      return { status: 'cooldown', cooldown_until: iso(10 * 60 * 1000), status_detail: 'Model unavailable on this account — check the model name.' };
    case 'config':
      return { status: 'error', cooldown_until: null, status_detail: 'Configuration incomplete.' };
    case 'transient':
      return { status: 'cooldown', cooldown_until: iso(90 * 1000), status_detail: 'Temporary provider error — cooling down.' };
    case 'request':
    case 'parse':
    default:
      return {};
  }
}
