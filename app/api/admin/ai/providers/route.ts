import { NextRequest, NextResponse } from 'next/server';
import { badRequest, guardAdmin, UUID_RE } from '../../../../../lib/ai/guard';
import { cleanEnvName, encryptSecret, canEncrypt, maskSecret, keyFingerprint } from '../../../../../lib/ai/crypto';
import { getPreset, envForPreset, PROVIDER_PRESETS, protocolForPreset } from '../../../../../lib/ai/presets';
import { loadSafeProviders, PROVIDER_COLUMNS, resetProviderState } from '../../../../../lib/ai/registry';
import { AI_DOMAINS } from '../../../../../lib/ai/types';

export const dynamic = 'force-dynamic';

const PRESET_IDS = new Set(PROVIDER_PRESETS.map((p) => p.id));

function cleanUrl(value: unknown): string | null {
  const s = String(value ?? '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (s.length > 300) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) return null;
    if (u.username || u.password) return null;
    return u.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function cleanModel(value: unknown): string | null {
  const s = String(value ?? '').trim();
  if (s.length > 160) return null;
  if (s && !/^[A-Za-z0-9._:/@+-]+$/.test(s)) return null;
  return s;
}

function cleanDomains(value: unknown, protocol: string): string[] | null {
  if (!Array.isArray(value)) return null;
  const list = Array.from(new Set(value.filter((x): x is string => typeof x === 'string' && (AI_DOMAINS as string[]).includes(x))));
  if (!list.length) return null;
  if (protocol === 'manus_agent') {
    // Manus is an autonomous web agent: research only.
    return list.includes('research') ? ['research'] : null;
  }
  return list;
}

function cleanName(value: unknown): string | null {
  const s = String(value ?? '').trim();
  if (s.length < 1 || s.length > 80) return null;
  return s;
}

/** Whitelists the settings the automation actually reads, so free-form input cannot corrupt them. */
function cleanConfig(value: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  const raw = value as Record<string, unknown>;
  if (raw.check_credits === true || raw.check_credits === false) out.check_credits = raw.check_credits;
  const maxTokens = Number(raw.max_tokens);
  if (Number.isFinite(maxTokens) && maxTokens >= 64) out.max_tokens = Math.min(32000, Math.floor(maxTokens));
  const effort = String(raw.reasoning_effort ?? '').toLowerCase();
  if (['low', 'medium', 'high', 'minimal'].includes(effort)) out.reasoning_effort = effort;
  return out;
}

export async function POST(request: NextRequest) {
  const { c, r } = await guardAdmin();
  if (r) return r;
  try {
    const b = (await request.json()) as Record<string, unknown>;
    const presetId = String(b.preset ?? 'custom');
    if (!PRESET_IDS.has(presetId)) return badRequest('Unknown provider preset.');
    const preset = getPreset(presetId);
    const name = cleanName(b.name);
    if (!name) return badRequest('Enter a provider name (1 to 80 characters).');
    const protocol = preset.protocol;
    const baseUrl = cleanUrl(b.base_url ?? preset.base_url);
    if (baseUrl === null) return badRequest('Base URL must be a valid https:// address (http:// is only accepted for localhost).');
    if (!baseUrl) return badRequest('Enter the API base URL.');
    const model = cleanModel(b.model ?? preset.default_model);
    if (model === null) return badRequest('Model name contains invalid characters.');
    if (protocol === 'openai_chat' && !model) return badRequest('Enter the model name to call.');
    const domains = cleanDomains(b.domains ?? preset.domains, protocol);
    if (!domains) return badRequest(protocol === 'manus_agent' ? 'Manus providers can only serve the research domain.' : 'Choose at least one task domain (research, drafting).');
    const priorityRaw = Number(b.priority ?? 100);
    if (!Number.isFinite(priorityRaw) || priorityRaw < 0 || priorityRaw > 1000) return badRequest('Priority must be between 0 and 1000.');
    const enabled = b.enabled !== false;

    let apiKeyEnv: string | null = null;
    if (b.api_key_env !== undefined && b.api_key_env !== null && String(b.api_key_env).trim() !== '') {
      apiKeyEnv = cleanEnvName(b.api_key_env);
      if (!apiKeyEnv) return badRequest('Env variable name must be uppercase letters, digits and underscores (e.g. OPENROUTER_API_KEY).');
    } else if (preset.env_names.length) {
      apiKeyEnv = envForPreset(preset, name);
    }

    let apiKeyEnc: string | null = null;
    let apiKeyHint: string | null = null;
    let apiKeyFingerprint: string | null = null;
    const rawKey = typeof b.api_key === 'string' ? b.api_key.trim() : '';
    if (rawKey) {
      if (rawKey.length < 8 || rawKey.length > 400 || /\s/.test(rawKey)) return badRequest('That API key does not look valid.');
      if (!canEncrypt()) return badRequest('Server encryption is not configured (SUPABASE_SERVICE_ROLE_KEY missing).');
      apiKeyEnc = encryptSecret(rawKey);
      if (!apiKeyEnc) return badRequest('Could not encrypt the API key.');
      apiKeyHint = maskSecret(rawKey);
      apiKeyFingerprint = keyFingerprint(rawKey);
    }

    const config = cleanConfig(b.config);

    const { data, error } = await c.supabase
      .from('ai_providers')
      .insert({
        name,
        preset: preset.id,
        protocol,
        base_url: baseUrl,
        model: model || preset.default_model || '',
        api_key_env: apiKeyEnv,
        api_key_enc: apiKeyEnc,
        api_key_hint: apiKeyHint,
        key_fingerprint: apiKeyFingerprint,
        domains,
        priority: Math.round(priorityRaw),
        enabled,
        config,
      })
      .select(PROVIDER_COLUMNS)
      .single();
    if (error) {
      console.error('AI provider insert failed', error.message);
      return NextResponse.json({ error: 'Could not save the provider.' }, { status: 400 });
    }
    const providers = await loadSafeProviders(c.supabase);
    const created = providers.find((p) => p.id === (data as { id: string }).id) ?? null;
    return NextResponse.json({ provider: created, providers }, { status: 201 });
  } catch (error) {
    console.error('AI provider create failed', error instanceof Error ? error.message : 'unknown');
    return badRequest('Invalid request body.');
  }
}

export async function PATCH(request: NextRequest) {
  const { c, r } = await guardAdmin();
  if (r) return r;
  try {
    const b = (await request.json()) as Record<string, unknown>;
    const id = String(b.id ?? '');
    if (!UUID_RE.test(id)) return badRequest('Invalid provider id.');
    const { data: current, error: currentError } = await c.supabase
      .from('ai_providers')
      .select('id,protocol,preset,name,domains,base_url,model,api_key_env,priority,enabled,config')
      .eq('id', id)
      .maybeSingle();
    if (currentError || !current) return NextResponse.json({ error: 'Provider not found.' }, { status: 404 });
    const row = current as Record<string, unknown>;
    const patch: Record<string, unknown> = {};

    if (b.name !== undefined) {
      const name = cleanName(b.name);
      if (!name) return badRequest('Enter a provider name (1 to 80 characters).');
      patch.name = name;
    }
    if (b.base_url !== undefined) {
      const baseUrl = cleanUrl(b.base_url);
      if (baseUrl === null || !baseUrl) return badRequest('Base URL must be a valid https:// address (http:// is only accepted for localhost).');
      if (row.protocol === 'manus_agent' && !/^https:\/\//i.test(baseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(baseUrl)) {
        return badRequest('Manus base URL must use https.');
      }
      patch.base_url = baseUrl;
    }
    if (b.model !== undefined) {
      const model = cleanModel(b.model);
      if (model === null) return badRequest('Model name contains invalid characters.');
      if (row.protocol === 'openai_chat' && !model) return badRequest('Enter the model name to call.');
      patch.model = model;
    }
    if (b.domains !== undefined) {
      const domains = cleanDomains(b.domains, String(row.protocol));
      if (!domains) return badRequest(row.protocol === 'manus_agent' ? 'Manus providers can only serve the research domain.' : 'Choose at least one task domain (research, drafting).');
      patch.domains = domains;
    }
    if (b.priority !== undefined) {
      const p = Number(b.priority);
      if (!Number.isFinite(p) || p < 0 || p > 1000) return badRequest('Priority must be between 0 and 1000.');
      patch.priority = Math.round(p);
    }
    if (b.enabled !== undefined) patch.enabled = b.enabled === true;
    if (b.api_key_env !== undefined) {
      if (b.api_key_env === null || String(b.api_key_env).trim() === '') patch.api_key_env = null;
      else {
        const envName = cleanEnvName(b.api_key_env);
        if (!envName) return badRequest('Env variable name must be uppercase letters, digits and underscores.');
        patch.api_key_env = envName;
      }
    }
    if (b.config !== undefined) {
      if (b.config && typeof b.config === 'object' && !Array.isArray(b.config)) {
        // Merge with the stored settings so a partial update (e.g. only check_credits)
        // never wipes max_tokens / reasoning_effort saved earlier.
        const previous = (row.config && typeof row.config === 'object' ? row.config : {}) as Record<string, unknown>;
        patch.config = cleanConfig({ ...previous, ...(b.config as Record<string, unknown>) });
      }
    }
    if (b.api_key !== undefined) {
      const rawKey = typeof b.api_key === 'string' ? b.api_key.trim() : '';
      if (rawKey === '') {
        // Explicitly remove the stored key (fall back to env var if any).
        patch.api_key_enc = null;
        patch.api_key_hint = null;
        patch.key_fingerprint = null;
        patch.status = 'untested';
        patch.status_detail = null;
        patch.cooldown_until = null;
        patch.last_error = null;
      } else {
        if (rawKey.length < 8 || rawKey.length > 400 || /\s/.test(rawKey)) return badRequest('That API key does not look valid.');
        if (!canEncrypt()) return badRequest('Server encryption is not configured.');
        const enc = encryptSecret(rawKey);
        if (!enc) return badRequest('Could not encrypt the API key.');
        patch.api_key_enc = enc;
        patch.api_key_hint = maskSecret(rawKey);
        patch.key_fingerprint = keyFingerprint(rawKey);
        patch.status = 'untested';
        patch.status_detail = null;
        patch.cooldown_until = null;
        patch.last_error = null;
        patch.credits_remaining = null;
      }
    }

    const { error } = await c.supabase.from('ai_providers').update(patch).eq('id', id);
    if (error) {
      console.error('AI provider update failed', error.message);
      return NextResponse.json({ error: 'Could not update the provider.' }, { status: 400 });
    }
    if (b.reset === true) await resetProviderState(c.supabase, id);
    const providers = await loadSafeProviders(c.supabase);
    return NextResponse.json({ provider: providers.find((p) => p.id === id) ?? null, providers });
  } catch (error) {
    console.error('AI provider update failed', error instanceof Error ? error.message : 'unknown');
    return badRequest('Invalid request body.');
  }
}

export async function DELETE(request: NextRequest) {
  const { c, r } = await guardAdmin();
  if (r) return r;
  try {
    const b = (await request.json()) as Record<string, unknown>;
    const id = String(b.id ?? '');
    if (!UUID_RE.test(id)) return badRequest('Invalid provider id.');
    const { error } = await c.supabase.from('ai_providers').delete().eq('id', id);
    if (error) return NextResponse.json({ error: 'Could not delete the provider.' }, { status: 400 });
    const providers = await loadSafeProviders(c.supabase);
    return NextResponse.json({ ok: true, providers });
  } catch {
    return badRequest('Invalid request body.');
  }
}
