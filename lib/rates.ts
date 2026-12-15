import { createAdminClient, isSupabaseConfigured } from './supabase/admin';

export interface FxResult {
  rate: number;
  rateAt: string | null;
  source: string;
}

const MAX_STALE_HOURS = 72;

async function readStoredRate(from: string, to: string): Promise<FxResult | null> {
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const sb = createAdminClient();
    const { data } = await sb
      .from('exchange_rates')
      .select('rate,captured_at,provider')
      .eq('base_currency', from)
      .eq('quote_currency', to)
      .order('captured_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    const captured = new Date(data.captured_at);
    const ageHours = (Date.now() - captured.getTime()) / 3_600_000;
    if (!Number.isFinite(ageHours) || ageHours > MAX_STALE_HOURS) return null;
    return { rate: Number(data.rate), rateAt: data.captured_at, source: `${data.provider} (cached)` };
  } catch {
    return null;
  }
}

async function storeRate(from: string, to: string, rate: number, provider: string, capturedAt: string | null): Promise<void> {
  if (!isSupabaseConfigured() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const sb = createAdminClient();
    const at = capturedAt && !Number.isNaN(Date.parse(capturedAt)) ? new Date(capturedAt).toISOString() : new Date().toISOString();
    await sb.from('exchange_rates').upsert(
      { base_currency: from, quote_currency: to, rate, provider, captured_at: at },
      { onConflict: 'base_currency,quote_currency,captured_at' },
    );
  } catch {
    // Snapshot persistence is best-effort; a pricing response must never fail because of it.
  }
}

async function fetchProvider(from: string, to: string): Promise<FxResult> {
  const response = await fetch(`https://open.er-api.com/v6/latest/${from}`, {
    next: { revalidate: 43200 },
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Exchange-rate provider unavailable');
  const body = await response.json();
  const rate = Number(body?.rates?.[to]);
  if (body?.result !== 'success' || !Number.isFinite(rate) || rate <= 0) throw new Error('Exchange-rate pair is unavailable');
  const rateAt = typeof body.time_last_update_utc === 'string' ? body.time_last_update_utc : new Date().toISOString();
  await storeRate(from, to, rate, 'ExchangeRate-API', rateAt);
  return { rate, rateAt, source: 'ExchangeRate-API' };
}

/**
 * Returns the FX rate converting one major unit of `base` into `target`.
 * Order: same currency -> provider (cached snapshot persisted) -> last stored valid rate (<=72h).
 */
export async function getFxRate(base: string, target: string): Promise<FxResult> {
  const from = base.toUpperCase();
  const to = target.toUpperCase();
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) throw new Error('Unsupported currency pair');
  if (from === to) return { rate: 1, rateAt: new Date().toISOString(), source: 'same-currency' };
  try {
    return await fetchProvider(from, to);
  } catch (providerError) {
    const stored = await readStoredRate(from, to);
    if (stored) return stored;
    throw providerError;
  }
}
