/**
 * Cycle de vie des domaines vendus.
 *
 * Un domaine payé ne doit jamais disparaître parce que personne ne regardait sa date. Ce module
 * relit l'état réel de chaque domaine enregistré, met le cache d'affichage à jour, et compte ce
 * qui expire — c'est l'entrée du travail de renouvellement.
 *
 * Il ne renouvelle rien : un renouvellement est un débit chez le registraire et une facture pour
 * le client. Le renouvellement automatique se règle chez le registraire (`AutoRenew`) et se
 * pilote depuis l'espace client ; ce module vérifie que la promesse tient toujours.
 */
import { createAdminClient } from '../supabase/admin';
import { fetchDomainInfo } from './dna';

export interface LifecycleSummary {
  checked: number;
  failed: number;
  /** Domaines dont l'état relu n'est plus `Active` (documents, hold, expiré…). */
  notActive: Array<{ domain: string; status: string | null; reason: string | null }>;
  expiringSoon: Array<{ domain: string; days: number | null; expiresAt: string | null }>;
  expiringWeek: Array<{ domain: string; days: number | null; expiresAt: string | null }>;
  expired: Array<{ domain: string; days: number | null }>;
}

interface RegistrationRow {
  domain_name: string;
  expires_at: string | null;
  dna_status: string | null;
  management: Record<string, unknown> | null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Relit l'état des domaines, du plus proche de l'expiration au plus lointain.
 *
 * Séquentiel et espacé : le registraire plafonne à 5 requêtes par seconde, et la route cron n'a
 * qu'une minute. Mieux vaut 30 domaines vérifiés proprement que 200 refusés en 429.
 */
export async function refreshDomainStates(
  options: { limit?: number; pauseMs?: number; budgetMs?: number } = {},
): Promise<LifecycleSummary> {
  const limit = Math.max(1, Math.min(options.limit ?? 30, 200));
  const pauseMs = Math.max(0, options.pauseMs ?? 220);
  /* Le cron n'a qu'une minute : au-delà du budget, on s'arrête proprement et on reprend demain,
     plutôt que de se faire tuer au milieu d'une écriture. */
  const budgetMs = Math.max(5_000, options.budgetMs ?? 40_000);
  const startedAt = Date.now();
  const summary: LifecycleSummary = {
    checked: 0,
    failed: 0,
    notActive: [],
    expiringSoon: [],
    expiringWeek: [],
    expired: [],
  };

  let sb;
  try {
    sb = createAdminClient();
  } catch {
    return summary;
  }

  const { data: rows } = await sb
    .from('domain_registrations')
    .select('domain_name,expires_at,dna_status,management')
    .eq('state', 'registered')
    .order('expires_at', { ascending: true, nullsFirst: false })
    .limit(limit);

  for (const row of (rows ?? []) as RegistrationRow[]) {
    if (Date.now() - startedAt > budgetMs) break;
    const info = await fetchDomainInfo(row.domain_name);
    if (!info) {
      summary.failed += 1;
      await sleep(pauseMs);
      continue;
    }
    summary.checked += 1;

    const days = typeof info.remainingDay === 'number' ? info.remainingDay : null;
    const management = {
      ...(row.management ?? {}),
      lockStatus: info.lockStatus ?? null,
      privacyProtection: info.privacyProtection ?? null,
      renewalMode: info.renewalMode ?? null,
      status: info.status ?? null,
      statusReason: info.statusReason ?? null,
      remainingDays: days,
      expiresAt: info.expirationDate ?? row.expires_at,
      checkedAt: new Date().toISOString(),
    };

    await sb
      .from('domain_registrations')
      .update({
        management,
        dna_status: info.status ?? row.dna_status,
        dna_status_reason: info.statusReason ?? null,
        expires_at: info.expirationDate ?? row.expires_at,
      })
      .eq('domain_name', row.domain_name);

    if (info.status && info.status !== 'Active') {
      summary.notActive.push({ domain: row.domain_name, status: info.status, reason: info.statusReason ?? null });
    }
    if (typeof days === 'number') {
      if (days < 0) summary.expired.push({ domain: row.domain_name, days });
      else if (days <= 7) summary.expiringWeek.push({ domain: row.domain_name, days, expiresAt: info.expirationDate ?? null });
      else if (days <= 45) summary.expiringSoon.push({ domain: row.domain_name, days, expiresAt: info.expirationDate ?? null });
    }

    await sleep(pauseMs);
  }

  return summary;
}
