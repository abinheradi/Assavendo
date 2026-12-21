'use client';

import { useCallback, useEffect, useState } from 'react';
import { Globe2, RefreshCw } from 'lucide-react';
import { useAdmin } from '../context';
import type { AdminLang } from '../i18n';
import { Alert, Btn } from '../ui';

/**
 * Réglages des noms de domaine, là où l'on cherche : dans les réglages du site.
 *
 * Le propriétaire ne doit pas deviner que la grille des extensions se règle dans la fiche d'un
 * produit. Tout ce qui concerne les domaines — prix, catalogue, carte du renouvellement,
 * échéances — se lit et s'actionne depuis cet écran.
 */

interface StripeStatus {
  ok: boolean;
  key: { present: boolean; mode: string; valid: boolean; error: string | null };
  publishable: { present: boolean; mode: string };
  webhook: { secretConfigured: boolean; expectedUrl: string | null; found: boolean; missingEvents: string[]; error: string | null; lastEvent: { type: string; receivedAt: string } | null };
  portal: { configured: boolean; error: string | null };
  renewal: { autopilot: boolean; customers?: number; cards?: number; registeredDomains?: number; autoRenewDomains?: number; dueSoon?: number };
}

export function DomainsSettingsPanel({ lang }: { lang: AdminLang }) {
  const { api, toast } = useAdmin();
  const fr = lang === 'fr';
  const [status, setStatus] = useState<StripeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [syncInfo, setSyncInfo] = useState<{ ok?: boolean; detail?: string | null; activeVariants?: number | null; catalogueTotal?: number | null; catalogueReturned?: number; excludedNoPrice?: number; excludedNoYear?: number; excludedUnsupported?: number } | null>(null);

  const check = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setStatus(await api('/api/admin/stripe/status', 'GET'));
    } catch (e) {
      setError(e instanceof Error ? e.message : (fr ? 'Diagnostic indisponible.' : 'Check unavailable.'));
    } finally {
      setBusy(false);
    }
  }, [api, fr]);

  useEffect(() => {
    void check();
  }, [check]);

  const sync = async () => {
    setSyncing(true);
    setError('');
    try {
      const res = await api('/api/admin/domains/prices?sync=1', 'GET');
      setSyncInfo(res.forced ?? null);
      toast('success', fr
        ? `Catalogue synchronisé : ${res.forced?.activeVariants ?? 0} extension(s) vendables.`
        : `Catalogue synced: ${res.forced?.activeVariants ?? 0} sellable extension(s).`);
      await check();
    } catch (e) {
      setError(e instanceof Error ? e.message : (fr ? 'Synchronisation impossible.' : 'Sync failed.'));
    } finally {
      setSyncing(false);
    }
  };

  const row = (ok: boolean, label: string, detail: string) => (
    <div key={label} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
      <span aria-hidden="true" style={{ color: ok ? 'var(--adm-success, #1f6b45)' : 'var(--adm-danger, #b3261e)', fontWeight: 700 }}>
        {ok ? '✓' : '×'}
      </span>
      <span style={{ fontWeight: 600, minWidth: 200 }}>{label}</span>
      <span style={{ color: 'var(--adm-ink-3)' }}>{detail}</span>
    </div>
  );

  return (
    <section id="set-domains" className="adm-card" aria-labelledby="h-domains">
      <div className="adm-card-head">
        <div>
          <h2 id="h-domains"><Globe2 size={17} style={{ verticalAlign: '-2px', marginRight: 6 }} />{fr ? 'Noms de domaine' : 'Domain names'}</h2>
          <p>
            {fr
              ? 'Grille des extensions, encaissement et renouvellement. Le prix de vente vient de la liste revendeur : rien n’est saisi à la main ici.'
              : 'Extension grid, payment and renewal. Selling prices come from the reseller list: nothing is typed by hand here.'}
          </p>
        </div>
        <div className="adm-head-actions">
          <Btn size="sm" variant="secondary" loading={syncing} onClick={() => void sync()}>
            <RefreshCw size={15} /> {fr ? 'Synchroniser les extensions' : 'Sync extensions'}
          </Btn>
          <Btn size="sm" variant="secondary" loading={busy} onClick={() => void check()}>
            {fr ? 'Revérifier Stripe' : 'Recheck Stripe'}
          </Btn>
        </div>
      </div>

      {error && <div className="adm-card-section"><Alert kind="error">{error}</Alert></div>}

      {syncInfo && (
        <div className="adm-card-section">
          <Alert kind={syncInfo.ok === false ? 'error' : 'success'}>
            {fr
              ? `${syncInfo.catalogueTotal ?? '—'} extensions annoncées · ${syncInfo.catalogueReturned ?? '—'} reçues · ${syncInfo.activeVariants ?? 0} vendables en base.`
              : `${syncInfo.catalogueTotal ?? '—'} announced · ${syncInfo.catalogueReturned ?? '—'} received · ${syncInfo.activeVariants ?? 0} sellable.`}
            {(() => {
              const noPrice = syncInfo.excludedNoPrice ?? 0;
              const noYear = syncInfo.excludedNoYear ?? 0;
              const unsupported = syncInfo.excludedUnsupported ?? 0;
              if (!noPrice && !noYear && !unsupported) return null;
              return fr
                ? ` Écartées : ${noPrice} sans prix, ${noYear} sans inscription d’un an, ${unsupported} non prises en charge.`
                : ` Excluded: ${noPrice} no price, ${noYear} no one-year term, ${unsupported} unsupported.`;
            })()}
            {syncInfo.detail ? ` — ${syncInfo.detail}` : ''}
          </Alert>
        </div>
      )}

      {status && (
        <div className="adm-card-section" style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          {row(
            status.key.valid && status.key.mode === 'live',
            fr ? 'Clé secrète' : 'Secret key',
            status.key.error
              ? status.key.error
              : status.key.mode === 'live'
                ? (fr ? 'live — les vrais paiements sont encaissés' : 'live — real payments are collected')
                : status.key.mode === 'test'
                  ? (fr ? 'clé de TEST : aucun mandat réel n’est enregistré' : 'TEST key: no real mandate stored')
                  : (fr ? 'absente' : 'missing'),
          )}
          {row(
            status.publishable.present && status.publishable.mode === status.key.mode,
            fr ? 'Clé publiable' : 'Publishable key',
            status.publishable.present
              ? (fr ? `mode ${status.publishable.mode} (doit être ${status.key.mode})` : `mode ${status.publishable.mode} (must be ${status.key.mode})`)
              : (fr ? 'absente' : 'missing'),
          )}
          {row(
            status.webhook.secretConfigured && status.webhook.found && status.webhook.missingEvents.length === 0,
            fr ? 'Webhook' : 'Webhook',
            !status.webhook.secretConfigured
              ? (fr ? 'STRIPE_WEBHOOK_SECRET absente' : 'STRIPE_WEBHOOK_SECRET missing')
              : !status.webhook.found
                ? (fr ? `aucun point d’entrée sur ${status.webhook.expectedUrl ?? '/api/stripe/webhook'}` : `no endpoint on ${status.webhook.expectedUrl ?? '/api/stripe/webhook'}`)
                : status.webhook.missingEvents.length
                  ? (fr ? `événements manquants : ${status.webhook.missingEvents.join(', ')}` : `missing events: ${status.webhook.missingEvents.join(', ')}`)
                  : (fr ? 'tous les événements attendus sont cochés' : 'all expected events enabled'),
          )}
          {row(
            Boolean(status.webhook.lastEvent),
            fr ? 'Dernier événement reçu' : 'Last event received',
            status.webhook.lastEvent
              ? `${status.webhook.lastEvent.type} · ${new Date(status.webhook.lastEvent.receivedAt).toLocaleString(fr ? 'fr-FR' : 'en-GB')}`
              : (fr ? 'aucun pour le moment' : 'none yet'),
          )}
          {row(
            status.portal.configured,
            fr ? 'Portail client' : 'Customer portal',
            status.portal.configured
              ? (fr ? 'ouvrable — le client gère sa carte' : 'available — the customer manages their card')
              : status.portal.error === 'no_customer_yet'
                ? (fr ? 'pas encore de client enregistré' : 'no customer yet')
                : (fr ? `non ouvrable : ${status.portal.error ?? 'configuration incomplète'}` : `unavailable: ${status.portal.error ?? 'incomplete setup'}`),
          )}
          {row(
            status.renewal.autopilot,
            fr ? 'Débits automatiques' : 'Automatic charges',
            status.renewal.autopilot
              ? (fr ? 'RENEWALS_AUTOPILOT=1 — les renouvellements sont débités' : 'RENEWALS_AUTOPILOT=1 — renewals are charged')
              : (fr ? 'RENEWALS_AUTOPILOT absent : constat seulement, aucun débit' : 'RENEWALS_AUTOPILOT missing: observation only'),
          )}
          <div style={{ color: 'var(--adm-ink-3)', marginTop: 4 }}>
            {fr
              ? `${status.renewal.registeredDomains ?? 0} domaine(s) enregistré(s) · ${status.renewal.autoRenewDomains ?? 0} en renouvellement automatique (${status.renewal.dueSoon ?? 0} sous 14 jours) · ${status.renewal.cards ?? 0} carte(s) enregistrée(s).`
              : `${status.renewal.registeredDomains ?? 0} registered domain(s) · ${status.renewal.autoRenewDomains ?? 0} on automatic renewal (${status.renewal.dueSoon ?? 0} within 14 days) · ${status.renewal.cards ?? 0} saved card(s).`}
          </div>
          <div style={{ color: 'var(--adm-ink-3)' }}>
            {fr
              ? 'La grille détaillée (prix par extension, sélection de la recherche) reste dans Produits › « nom de domaine ».'
              : 'The detailed grid (price per extension, search selection) stays under Products › “domain name”.'}
          </div>
        </div>
      )}
    </section>
  );
}
