/**
 * Réglages des domaines, lus en base.
 *
 * Ces valeurs se règlent dans Admin › Réglages › Noms de domaine et sont consommées par
 * l'enregistrement lui-même : c'est le point qui évite un réglage décoratif. Si une ligne manque
 * en base, la valeur de repli est celle du code — jamais un domaine enregistré avec des
 * paramètres vides.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface DomainDefaults {
  nameservers: string[];
  period: number;
  lockAfterRegister: boolean;
  privacyAfterRegister: boolean;
  renewalHorizonDays: number;
  /** Marge appliquée au tarif revendeur, en pourcentage du coût. */
  marginPercent: number;
}

const FALLBACK_NAMESERVERS = ['tr.apiname.com', 'eu.apiname.com'];

/** Priorité : réglage en base → `DNA_MARGIN_PERCENT` → 25 %. */
export function resolveMargin(storedValue: unknown): number {
  const stored = Number(storedValue);
  if (storedValue !== null && storedValue !== undefined && Number.isFinite(stored) && stored >= 0 && stored <= 200) {
    return stored;
  }
  const fromEnv = Number(process.env.DNA_MARGIN_PERCENT);
  if (Number.isFinite(fromEnv) && fromEnv >= 0 && fromEnv <= 200) return fromEnv;
  return 25;
}

export async function loadDomainDefaults(supabase: SupabaseClient): Promise<DomainDefaults> {
  const keys = [
    'domain_nameservers',
    'domain_default_period',
    'domain_lock_after_register',
    'domain_privacy_after_register',
    'domain_renewal_horizon_days',
    'domain_margin_percent',
  ];
  let rows: Array<{ key: string; value: unknown }> = [];
  try {
    const { data } = await supabase.from('store_settings').select('key,value').in('key', keys);
    rows = (data ?? []) as Array<{ key: string; value: unknown }>;
  } catch {
    rows = [];
  }
  const read = (key: string): unknown => rows.find((r) => r.key === key)?.value;
  const text = (key: string, fallback: string) => {
    const value = read(key);
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  };
  const bool = (key: string, fallback: boolean) => {
    const value = read(key);
    if (typeof value === 'boolean') return value;
    if (value === 'true') return true;
    if (value === 'false') return false;
    return fallback;
  };
  const int = (key: string, fallback: number, min: number, max: number) => {
    const n = Number(read(key));
    return Number.isFinite(n) && n >= min && n <= max ? Math.trunc(n) : fallback;
  };

  const configured = text('domain_nameservers', '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  const nameservers = configured.length >= 2
    ? configured
    : (process.env.DNA_NAMESERVERS || '')
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);

  return {
    nameservers: nameservers.length >= 2 ? nameservers : FALLBACK_NAMESERVERS,
    period: int('domain_default_period', 1, 1, 10),
    lockAfterRegister: bool('domain_lock_after_register', true),
    /* Doit rester aligné sur le défaut de l'admin (app/admin/types.ts) : deux défauts différents
       donnaient une case cochée à l'écran pour un comportement contraire côté serveur. */
    privacyAfterRegister: bool('domain_privacy_after_register', true),
    renewalHorizonDays: int('domain_renewal_horizon_days', 14, 3, 60),
    /* 25 % par défaut : sous ce seuil, les frais d'encaissement (2,9 % + 0,30 $) mangent la
       marge sur les extensions chères — 322 des 724 extensions se vendaient à perte avec le
       plancher « coût + 1 $ » qui prévalait avant ce réglage. Le réglage en base gagne ; la
       variable d'environnement ne sert plus que de repli pour une installation neuve. */
    marginPercent: resolveMargin(read('domain_margin_percent')),
  };
}
