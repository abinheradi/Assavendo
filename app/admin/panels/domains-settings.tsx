'use client';

import { useCallback, useEffect, useState } from 'react';
import { Globe2, RefreshCw } from 'lucide-react';
import { useAdmin } from '../context';
import type { AdminLang } from '../i18n';
import { Alert, Btn, Switch } from '../ui';
import type { SettingsState } from '../types';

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

export function DomainsSettingsPanel({ lang, settings, dirtyKeys, onChange }: {
  lang: AdminLang;
  settings: SettingsState;
  dirtyKeys: Array<keyof SettingsState>;
  onChange: (patch: Partial<SettingsState>) => void;
}) {
  const { api, toast } = useAdmin();
  const dirty = (key: keyof SettingsState) => dirtyKeys.includes(key);
  const fr = lang === 'fr';
  const [status, setStatus] = useState<StripeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [grid, setGrid] = useState<{ currency: string; marginPercent?: number; rows: Array<{ tld: string; available: boolean; costRegisterMinor: number | null; currentMinor: number | null; proposedMinor: number | null; netMinor: number | null; needsDocuments: boolean; featured: boolean }>; renewals: Array<{ domain: string; status: string | null; expiresAt: string | null; days: number | null; renewalMode: string | null; customer: string | null }> } | null>(null);
  const [gridError, setGridError] = useState('');
  const [diag, setDiag] = useState<null | {
    gateway: { configured: boolean; urlPresent: boolean; tokenPresent: boolean };
    paid: { reachable: boolean; register: boolean | null; dnaConfigured: boolean | null; tokenConfigured: boolean | null; error: string | null };
    probe: string;
    elapsedMs: number;
    catalogue: { ok: boolean; status: number | null; error: string | null; accountSuspended: boolean; total: number | null; received: number };
    single: { status: string | null; httpStatus: number | null; error: string | null; message: string | null };
    bulk: { ok: boolean; status: string | null; httpStatus: number | null; error: string | null; message: string | null };
    verdict: string;
  }>(null);
  const [diagBusy, setDiagBusy] = useState(false);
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

  const loadGrid = useCallback(async () => {
    setGridError('');
    try {
      const res = await api('/api/admin/domains/prices', 'GET');
      setGrid({ currency: res.currency, marginPercent: res.marginPercent, rows: res.rows ?? [], renewals: res.renewals ?? [] });
    } catch (e) {
      setGridError(e instanceof Error ? e.message : (fr ? 'Grille indisponible.' : 'Grid unavailable.'));
    }
  }, [api, fr]);

  useEffect(() => {
    void check();
    void loadGrid();
  }, [check, loadGrid]);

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

  const diagnose = async () => {
    setDiagBusy(true);
    setError('');
    try {
      setDiag(await api('/api/admin/domains/diagnostics', 'GET'));
    } catch (e) {
      setError(e instanceof Error ? e.message : (fr ? 'Diagnostic impossible.' : 'Diagnostic failed.'));
    } finally {
      setDiagBusy(false);
    }
  };

  const row = (ok: boolean, label: string, detail: string) => (
    <div key={label} className="adm-check-row">
      <span aria-hidden="true" style={{ color: ok ? 'var(--adm-ok)' : 'var(--adm-danger)', fontWeight: 700 }}>
        {ok ? '✓' : '×'}
      </span>
      <span className="adm-check-label">{label}</span>
      <span className="adm-check-detail">{detail}</span>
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
          <Btn size="sm" variant="secondary" loading={diagBusy} onClick={() => void diagnose()}>
            {fr ? 'Diagnostic du registraire' : 'Registrar diagnostic'}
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
            {syncInfo.detail ? `, ${syncInfo.detail}` : ''}
          </Alert>
        </div>
      )}

      {diag && (
        <div className="adm-card-section" style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          <h3 style={{ fontSize: 13, margin: '0 0 4px' }}>{fr ? 'Diagnostic du registraire' : 'Registrar diagnostic'}</h3>
          {row(diag.gateway.urlPresent, fr ? 'Passerelle configurée' : 'Gateway configured',
            diag.gateway.urlPresent && diag.gateway.tokenPresent
              ? (fr ? 'adresse et jeton présents' : 'address and token present')
              : (fr ? 'DNA_GATEWAY_URL ou DNA_GATEWAY_TOKEN manquant' : 'DNA_GATEWAY_URL or DNA_GATEWAY_TOKEN missing'))}
          {row(diag.catalogue.ok, fr ? 'Catalogue (prix)' : 'Catalogue (prices)',
            diag.catalogue.ok
              ? (fr ? `${diag.catalogue.received} extension(s) reçues sur ${diag.catalogue.total ?? '—'}` : `${diag.catalogue.received} extension(s) received of ${diag.catalogue.total ?? '—'}`)
              : (fr ? `HTTP ${diag.catalogue.status ?? '—'} · ${diag.catalogue.error ?? 'sans motif'}${diag.catalogue.accountSuspended ? ' · compte suspendu' : ''}` : `HTTP ${diag.catalogue.status ?? '—'} · ${diag.catalogue.error ?? 'no reason'}${diag.catalogue.accountSuspended ? ' · account suspended' : ''}`))}
          {row(diag.bulk.ok, fr ? 'Vérification groupée (recherche du site)' : 'Bulk check (site search)',
            diag.bulk.ok
              ? (fr ? `répond : ${diag.bulk.status ?? 'sans statut'} pour ${diag.probe}` : `answers: ${diag.bulk.status ?? 'no status'} for ${diag.probe}`)
              : (fr ? `HTTP ${diag.bulk.httpStatus ?? '—'} · ${diag.bulk.error ?? 'sans motif'}${diag.bulk.message ? ` · ${diag.bulk.message}` : ''}` : `HTTP ${diag.bulk.httpStatus ?? '—'} · ${diag.bulk.error ?? 'no reason'}${diag.bulk.message ? ` · ${diag.bulk.message}` : ''}`))}
          {/* Ce que la passerelle fera d'un vrai paiement : enregistrer, ou refuser. */}
          {row(diag.paid.register === true, fr ? 'Enregistrement réel armé' : 'Real registration armed',
            diag.paid.register === true
              ? (fr ? 'la passerelle accepte d’enregistrer et de débiter le solde revendeur' : 'the gateway accepts registration and charges the reseller balance')
              : diag.paid.register === false
                ? (fr ? 'la passerelle refuse encore les opérations payantes : une commande payée échouerait. Armez ALLOW_PAID=1 sur le service, puis relancez ce diagnostic.' : 'the gateway still refuses paid operations: a paid order would fail. Set ALLOW_PAID=1 on the service, then re-run this diagnostic.')
                : (fr ? `état illisible (${diag.paid.error ?? 'passerelle injoignable'})` : `state unreadable (${diag.paid.error ?? 'gateway unreachable'})`))}
          {row(diag.single.status !== null && diag.single.status !== 'unknown', fr ? 'Vérification d’un seul nom (bouton « Vérifier »)' : 'Single-name check (“Check” button)',
            diag.single.status && diag.single.status !== 'unknown'
              ? (fr ? `répond : ${diag.single.status}` : `answers: ${diag.single.status}`)
              : (fr ? `HTTP ${diag.single.httpStatus ?? '—'} · ${diag.single.error ?? 'sans motif'}${diag.single.message ? ` · ${diag.single.message}` : ''}` : `HTTP ${diag.single.httpStatus ?? '—'} · ${diag.single.error ?? 'no reason'}${diag.single.message ? ` · ${diag.single.message}` : ''}`))}
          <Alert kind={diag.verdict === 'ok' ? 'success' : 'error'}>
            {diag.verdict === 'ok'
              ? (fr ? `Le registraire répond (${diag.elapsedMs} ms) : la recherche et l’achat fonctionnent.` : `The registrar answers (${diag.elapsedMs} ms): search and checkout work.`)
              : (fr
                  ? 'Aucun des deux chemins de vérification ne répond : la recherche affiche « À vérifier » et l’achat est fermé. Copiez la ligne en échec ci-dessus et transmettez-la au fournisseur.'
                  : 'Neither verification path answers: the search shows “To check” and checkout is closed. Copy the failing line above and send it to the provider.')}
          </Alert>
        </div>
      )}

      <div className="adm-card-section">
        <h3 style={{ fontSize: 13, margin: '0 0 8px' }}>{fr ? 'Grille des extensions' : 'Extension grid'}</h3>
        {/* Marge à zéro : c'est le mode « tester un vrai achat au prix DNA ». Il perd les frais
            d'encaissement à chaque vente — on le dit, sans le bloquer. */}
        {Number(settings.domain_margin_percent) === 0 && (
          <Alert kind="warn">
            {fr
              ? 'Marge à 0 % : les extensions sont vendues au prix brut DNA, au centime près. Chaque vente perd les frais Stripe (2,9 % + 0,30 $) et Stripe Tax s’il est activé. Mode à réserver aux tests d’achat réel ; remettez 25 % ensuite.'
              : 'Margin at 0%: extensions sell at the raw DNA price, to the cent. Each sale loses the Stripe fees (2.9% + $0.30) and Stripe Tax if enabled. Keep this mode for real-purchase tests; set it back to 25% afterwards.'}
          </Alert>
        )}
        {gridError && <Alert kind="warn">{gridError}</Alert>}
        {grid && (
          <>
            <div className="adm-table-scroll" style={{ maxHeight: 260, overflowY: 'auto' }}>
              <table className="adm-table" style={{ width: '100%', fontSize: 12.5, minWidth: 420 }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>{fr ? 'Extension' : 'Extension'}</th>
                    <th style={{ textAlign: 'right' }}>{fr ? 'Prix de vente' : 'Selling price'}</th>
                    <th style={{ textAlign: 'right' }}>{fr ? 'Coût' : 'Cost'}</th>
                    <th style={{ textAlign: 'right' }}>{fr ? 'Marge nette' : 'Net margin'}</th>
                    <th style={{ textAlign: 'left' }}>{fr ? 'État' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody>
                  {grid.rows.map((row) => (
                    <tr key={row.tld}>
                      <td>{row.tld}{row.featured ? ' ★' : ''}</td>
                      <td style={{ textAlign: 'right' }}>{row.currentMinor != null ? `${(row.currentMinor / 100).toFixed(2)} ${grid.currency}` : (row.proposedMinor != null ? `${(row.proposedMinor / 100).toFixed(2)} ${grid.currency}` : '—')}</td>
                      <td style={{ textAlign: 'right', color: 'var(--adm-ink-3)' }}>{row.costRegisterMinor != null ? `${(row.costRegisterMinor / 100).toFixed(2)}` : '—'}</td>
                      <td style={{ textAlign: 'right', color: (row.netMinor ?? 0) <= 0 ? 'var(--adm-danger, #b3261e)' : 'var(--adm-ok, #1f6b45)', fontVariantNumeric: 'tabular-nums' }}>
                        {row.netMinor == null ? '—' : `${(row.netMinor / 100).toFixed(2)}`}
                      </td>
                      <td style={{ color: 'var(--adm-ink-3)' }}>
                        {!row.available
                          ? (fr ? 'à revérifier' : 'to recheck')
                          : row.needsDocuments
                            ? (fr ? 'documents requis' : 'documents required')
                            : (fr ? 'vendable' : 'sellable')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--adm-ink-3)' }}>
              {fr
                ? `${grid.rows.length} extension(s) dans la grille, marge ${grid.marginPercent ?? 25} % sur le tarif revendeur. « Marge nette » = prix de vente − coût − frais Stripe (2,9 % + 0,30 $). Une valeur en rouge signale une vente à perte.`
                : `${grid.rows.length} extension(s) in the grid, ${grid.marginPercent ?? 25}% margin on the reseller price. “Net margin” = selling price − cost − Stripe fees (2.9% + $0.30). A red value flags a loss-making sale.`}
            </p>
          </>
        )}
      </div>

      {grid && grid.renewals.length > 0 && (
        <div className="adm-card-section">
          <h3 style={{ fontSize: 13, margin: '0 0 8px' }}>{fr ? 'Domaines vendus, échéances' : 'Sold domains, expiry'}</h3>
          <div className="adm-table-scroll" style={{ maxHeight: 220, overflowY: 'auto' }}>
            <table className="adm-table" style={{ width: '100%', fontSize: 12.5, minWidth: 420 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>{fr ? 'Domaine' : 'Domain'}</th>
                  <th style={{ textAlign: 'left' }}>{fr ? 'Client' : 'Customer'}</th>
                  <th style={{ textAlign: 'right' }}>{fr ? 'Échéance' : 'Expiry'}</th>
                  <th style={{ textAlign: 'left' }}>{fr ? 'Renouvellement' : 'Renewal'}</th>
                </tr>
              </thead>
              <tbody>
                {grid.renewals.map((row) => (
                  <tr key={row.domain}>
                    <td>{row.domain}</td>
                    <td style={{ color: 'var(--adm-ink-3)' }}>{row.customer ?? '—'}</td>
                    <td style={{ textAlign: 'right', color: row.days != null && row.days <= 14 ? 'var(--adm-danger, #b3261e)' : undefined }}>
                      {row.expiresAt ? `${new Date(row.expiresAt).toLocaleDateString(fr ? 'fr-FR' : 'en-GB')}${row.days != null ? ` · ${row.days} j` : ''}` : '—'}
                    </td>
                    <td style={{ color: 'var(--adm-ink-3)' }}>{row.renewalMode ?? (fr ? 'défaut' : 'default')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="adm-card-section" style={{ display: 'grid', gap: 2 }}>
        {([
          ['domain_nameservers', fr ? 'Serveurs de noms' : 'Name servers',
            fr ? 'Deux au minimum, séparés par une virgule. Appliqués à chaque nouvel enregistrement.' : 'At least two, comma separated. Applied to every new registration.',
            <input key="ns" className="input" aria-label="nameservers" value={settings.domain_nameservers}
              onChange={(e) => onChange({ domain_nameservers: e.target.value })} placeholder="tr.apiname.com,eu.apiname.com" />],
          ['domain_default_period', fr ? 'Durée par défaut' : 'Default term',
            fr ? 'Nombre d’années facturées à l’enregistrement (1 à 10).' : 'Years billed at registration (1 to 10).',
            <input key="period" className="input" type="number" min={1} max={10} aria-label="default period" value={settings.domain_default_period}
              onChange={(e) => onChange({ domain_default_period: e.target.value })} />],
          ['domain_margin_percent', fr ? 'Marge sur les extensions (%)' : 'Domain margin (%)',
            fr
              ? 'Appliquée au tarif revendeur à chaque synchronisation. 0 = prix brut DNA, au centime près : le client paie exactement le tarif revendeur (à réserver aux tests d’achat). À 25 %, un .com à 11,99 $ de coût se vend 15,90 $ — arrondi au ,90 supérieur — et laisse 3,15 $ net après les frais Stripe (2,9 % + 0,30 $).'
              : 'Applied to the reseller price on each sync. 0 = raw DNA price, to the cent: the customer pays exactly the reseller rate (best kept for purchase tests). At 25%, a .com costing $11.99 sells for $15.90 — rounded up to the next .90 — and leaves $3.15 net after Stripe fees (2.9% + $0.30).',
            <input key="margin" className="input" type="number" min={0} max={200} step={1} aria-label="domain margin percent" value={settings.domain_margin_percent}
              onChange={(e) => onChange({ domain_margin_percent: e.target.value })} />],
          ['domain_renewal_horizon_days', fr ? 'Fenêtre de renouvellement' : 'Renewal window',
            fr ? 'Nombre de jours avant échéance où le rappel part et où le débit peut être tenté (3 à 60).' : 'Days before expiry when reminders go out and charges may be attempted (3 to 60).',
            <input key="horizon" className="input" type="number" min={3} max={60} aria-label="renewal window" value={settings.domain_renewal_horizon_days}
              onChange={(e) => onChange({ domain_renewal_horizon_days: e.target.value })} />],
        ] as Array<[keyof SettingsState, string, string, React.ReactNode]>).map(([key, label, help, control]) => (
          <div key={key} className="adm-inline-row">
            <div>
              <b style={{ fontSize: 13 }}>{label} {dirty(key) && <span style={{ color: 'var(--adm-danger, #b3261e)', fontSize: 11 }}>●</span>}</b>
              <div style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>{help}</div>
            </div>
            {control}
          </div>
        ))}
        {([
          ['domain_lock_after_register', fr ? 'Verrouiller après enregistrement' : 'Lock after registration',
            fr ? 'Empêche un transfert non autorisé. Se déverrouille depuis le compte client.' : 'Blocks unauthorised transfers. Unlocked from the customer account.'],
          ['domain_privacy_after_register', fr ? 'Confidentialité WHOIS après enregistrement' : 'WHOIS privacy after registration',
            fr ? 'Masque les coordonnées du titulaire. Certaines extensions la refusent : ce n’est pas une erreur.' : 'Masks registrant details. Some extensions refuse it: that is not an error.'],
        ] as Array<[keyof SettingsState, string, string]>).map(([key, label, help]) => (
          <div key={key} className="adm-inline-row">
            <div>
              <b style={{ fontSize: 13 }}>{label} {dirty(key) && <span style={{ color: 'var(--adm-danger, #b3261e)', fontSize: 11 }}>●</span>}</b>
              <div style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>{help}</div>
            </div>
            <Switch
              checked={Boolean(settings[key])}
              onChange={(value) => onChange({ [key]: value } as Partial<SettingsState>)}
              label={Boolean(settings[key]) ? (fr ? 'Activé' : 'On') : (fr ? 'Désactivé' : 'Off')}
              ariaLabel={label}
            />
          </div>
        ))}
        <p style={{ margin: '10px 0 0', fontSize: 12.5, color: 'var(--adm-ink-3)' }}>
          {fr
            ? 'Ces réglages sont enregistrés avec le bouton « Enregistrer » de la page, comme les autres.'
            : 'These settings are saved with the page’s “Save” button, like the others.'}
        </p>
      </div>

      {status && (
        <div className="adm-card-section" style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          {/* La question qui compte avant de vendre un domaine : ce paiement en crée-t-il un ?
              Répondue ici, en clair, sans jargon Stripe. */}
          {row(
            status.key.valid && status.key.mode === 'live',
            fr ? 'Vente de domaines' : 'Domain sales',
            status.key.mode === 'live'
              ? (fr
                ? 'active : un paiement enregistre le domaine dans la seconde et le client le retrouve dans « Mes domaines ».'
                : 'live: a payment registers the domain within seconds and the customer finds it under “My domains”.')
              : status.key.mode === 'test'
                ? (fr
                  ? 'mode TEST : une commande est payée pour de faux, aucun domaine réel n’est créé. La commande apparaît dans Alertes, marquée « commande de test ». Passez la clé Stripe en live pour vendre réellement.'
                  : 'TEST mode: an order is paid with test money, no real domain is created. The order shows in Alerts marked “test order”. Switch the Stripe key to live to sell for real.')
                : (fr ? 'inactive : la clé Stripe manque, aucun paiement de domaine ne peut aboutir.' : 'inactive: the Stripe key is missing, no domain payment can complete.'),
          )}
          {row(
            status.key.valid && status.key.mode === 'live',
            fr ? 'Clé secrète' : 'Secret key',
            status.key.error
              ? status.key.error
              : status.key.mode === 'live'
                ? (fr ? 'live : les vrais paiements sont encaissés' : 'live : real payments are collected')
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
              ? (fr ? 'ouvrable, le client gère sa carte' : 'available, the customer manages their card')
              : status.portal.error === 'customer_from_other_mode'
                ? (fr ? 'client Stripe créé avec l’autre clé (test ↔ live) : il est recréé tout seul au prochain paiement ou à la première ouverture par le client' : 'Stripe customer created with the other key (test ↔ live): it is recreated automatically on the next payment or when the customer first opens it')
              : status.portal.error === 'portal_not_configured'
                ? (fr ? 'pas encore activé dans Stripe : ouvrez Stripe › Paramètres › Facturation › Portail client, puis « Enregistrer ». Une seule fois.' : 'not enabled in Stripe yet: open Stripe › Settings › Billing › Customer portal, then “Save”. One-time step.')
              : status.portal.error === 'no_customer_yet'
                ? (fr ? 'pas encore de client enregistré' : 'no customer yet')
                : (fr ? `non ouvrable : ${status.portal.error ?? 'configuration incomplète'}` : `unavailable: ${status.portal.error ?? 'incomplete setup'}`),
          )}
          {row(
            status.renewal.autopilot,
            fr ? 'Débits automatiques' : 'Automatic charges',
            status.renewal.autopilot
              ? (fr ? 'RENEWALS_AUTOPILOT=1, les renouvellements sont débités' : 'RENEWALS_AUTOPILOT=1, renewals are charged')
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
