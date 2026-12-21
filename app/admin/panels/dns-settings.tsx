'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CloudCog, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { useAdmin } from '../context';
import type { AdminLang } from '../i18n';
import { Alert, Btn } from '../ui';

/**
 * Console DNS : brancher le fournisseur, tester la connexion, vider la file d'attente.
 *
 * Le jeton d'API ne se saisit pas ici : il vit dans l'environnement (`DNS_PROVIDER_TOKEN`), comme
 * les clés Stripe ou le jeton du registraire. Cet écran dit seulement s'il est présent, s'il
 * fonctionne, et ce qui attend une application manuelle.
 */

interface DnsRecordRow {
  id: string;
  domain: string;
  type: string;
  host: string;
  fqdn: string;
  content: string;
  ttl: number;
  priority: number | null;
  status: string;
  error: string | null;
  provider: string | null;
  createdAt: string;
}

interface DnsState {
  provider: 'none' | 'cloudflare';
  ready: boolean;
  problem: 'not_selected' | 'missing_token' | 'missing_account' | null;
  tokenPresent: boolean;
  accountPresent: boolean;
  zones: Array<{ domain_name: string; provider: string; nameservers: string[]; status: string; activated_at: string | null }>;
  domains: Array<{ domain: string; state: string; nameservers: string[]; hasZone: boolean }>;
  records: DnsRecordRow[];
}

const LABELS = {
  title: { fr: 'Gestion DNS', en: 'DNS management' },
  help: {
    fr: 'Les domaines vendus peuvent être administrés par le client (A, AAAA, CNAME, MX, TXT, CAA) si un fournisseur DNS est branché. Le jeton se met dans l’environnement, jamais ici.',
    en: 'Sold domains can be managed by the customer (A, AAAA, CNAME, MX, TXT, CAA) once a DNS provider is connected. The token lives in the environment, never here.',
  },
  provider: { fr: 'Fournisseur', en: 'Provider' },
  test: { fr: 'Tester la connexion', en: 'Test the connection' },
  testing: { fr: 'Test…', en: 'Testing…' },
  reload: { fr: 'Rafraîchir', en: 'Refresh' },
  ready: { fr: 'Connexion au fournisseur opérationnelle', en: 'Provider connection is working' },
  notReady: { fr: 'Fournisseur non opérationnel : les demandes attendent ci-dessous', en: 'Provider not operational: requests wait below' },
  zones: { fr: 'Zones déléguées', en: 'Delegated zones' },
  noZones: { fr: 'Aucune zone pour l’instant.', en: 'No zone yet.' },
  queue: { fr: 'Demandes à appliquer', en: 'Requests to apply' },
  noQueue: { fr: 'Aucune demande en attente.', en: 'No pending request.' },
  apply: { fr: 'Marquer appliqué', en: 'Mark as applied' },
  reject: { fr: 'Refuser', en: 'Reject' },
  loadFailed: { fr: 'Impossible de charger l’état DNS.', en: 'DNS state could not be loaded.' },
  domainsTitle: { fr: 'Domaines vendus', en: 'Sold domains' },
  createZone: { fr: 'Créer la zone', en: 'Create zone' },
  delegate: { fr: 'Déléguer les serveurs de noms', en: 'Delegate name servers' },
  noDomains: { fr: 'Aucun domaine enregistré pour l’instant.', en: 'No registered domain yet.' },
  zoneReady: { fr: 'Zone prête. Déléguez les serveurs de noms pour l’activer.', en: 'Zone ready. Delegate the name servers to activate it.' },
  delegated: { fr: 'Serveurs de noms posés chez le registraire.', en: 'Name servers set at the registrar.' },
} as const;

type Key = keyof typeof LABELS;

export function DnsSettingsPanel({ lang }: { lang: AdminLang }) {
  const { api, toast } = useAdmin();
  const fr = lang === 'fr';
  const t = (key: Key) => LABELS[key][lang];

  const [state, setState] = useState<DnsState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [test, setTest] = useState<{ ok: boolean; zones?: number; detail?: string; problem?: string | null } | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setState(await api('/api/admin/dns', 'GET'));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('loadFailed'));
    }
  }, [api, lang]);

  useEffect(() => { void load(); }, [load]);

  async function changeProvider(provider: string) {
    setBusy('provider');
    try {
      await api('/api/admin/dns', 'POST', { action: 'set-provider', provider });
      toast('success', fr ? 'Fournisseur enregistré.' : 'Provider saved.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy('');
    }
  }

  async function runTest() {
    setBusy('test');
    setTest(null);
    try {
      const result = await api('/api/admin/dns', 'POST', { action: 'test' });
      setTest(result);
      if (result?.ok) toast('success', fr ? 'Connexion vérifiée.' : 'Connection verified.');
    } catch (e) {
      setTest({ ok: false, detail: e instanceof Error ? e.message : 'Error' });
    } finally {
      setBusy('');
    }
  }

  async function zoneAction(action: 'create-zone' | 'delegate', domain: string) {
    setBusy(`${action}:${domain}`);
    try {
      const result = await api('/api/admin/dns', 'POST', { action, domain });
      toast('success', action === 'create-zone' ? t('zoneReady') : t('delegated'));
      if (result?.nameservers && action === 'create-zone') {
        /* Rien à faire de plus ici : la liste se recharge et le bouton « Déléguer » apparaît. */
      }
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy('');
    }
  }

  async function act(action: 'mark-applied' | 'reject', record: DnsRecordRow) {
    setBusy(record.id);
    try {
      await api('/api/admin/dns', 'POST', { action, id: record.id });
      toast('success', fr ? 'Demande mise à jour.' : 'Request updated.');
      await load();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy('');
    }
  }

  const queue = (state?.records ?? []).filter((record) => record.status !== 'active');

  return (
    <section id="set-dns" className="adm-card" aria-labelledby="h-dns">
      <div className="adm-card-head">
        <div>
          <h2 id="h-dns"><CloudCog size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />{t('title')}</h2>
          <p style={{ color: 'var(--adm-ink-3)' }}>{t('help')}</p>
        </div>
        <Btn variant="ghost" onClick={() => void load()} disabled={busy !== ''}>
          <RefreshCw size={14} /> {t('reload')}
        </Btn>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {state && (
        <>
          <div className="adm-setting-row">
            <div className="adm-setting-info">
              <b>{t('provider')}</b>
              <span>{state.tokenPresent ? 'DNS_PROVIDER_TOKEN ✓' : 'DNS_PROVIDER_TOKEN ✗'} · {state.accountPresent ? 'DNS_ACCOUNT_ID ✓' : 'DNS_ACCOUNT_ID ✗'}</span>
            </div>
            <div className="adm-setting-control" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select
                className="input"
                style={{ minWidth: 180 }}
                value={state.provider}
                disabled={busy === 'provider'}
                onChange={(e) => void changeProvider(e.target.value)}
                aria-label={t('provider')}
              >
                <option value="none">{fr ? 'Aucun (application manuelle)' : 'None (manual)'}</option>
                <option value="cloudflare">Cloudflare</option>
              </select>
              <Btn variant="secondary" onClick={() => void runTest()} disabled={busy === 'test' || state.provider === 'none'}>
                {busy === 'test' ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} {busy === 'test' ? t('testing') : t('test')}
              </Btn>
            </div>
          </div>

          <Alert kind={state.ready ? 'success' : 'warn'}>
            {state.ready ? <><CheckCircle2 size={14} style={{ verticalAlign: '-2px' }} /> {t('ready')}</> : <><XCircle size={14} style={{ verticalAlign: '-2px' }} /> {t('notReady')}</>}
          </Alert>

          {test && (
            <Alert kind={test.ok ? 'success' : 'error'}>
              {test.ok
                ? (fr
                  ? `Jeton valide — ${test.zones ?? 0} zone(s) visible(s)${(test as { account?: boolean }).account === false ? '. Attention : l’identifiant de compte ne répond pas, la création de zone échouera.' : ', compte accessible.'}`
                  : `Token valid — ${test.zones ?? 0} zone(s) visible${(test as { account?: boolean }).account === false ? '. Warning: the account ID does not answer, zone creation will fail.' : ', account reachable.'}`)
                : (test.detail || test.problem || (fr ? 'Échec du test.' : 'Test failed.'))}
            </Alert>
          )}

          <h3 className="adm-card-subtitle">{t('domainsTitle')}</h3>
          {state.domains.length === 0 ? (
            <p style={{ color: 'var(--adm-ink-3)' }}>{t('noDomains')}</p>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>{fr ? 'Domaine' : 'Domain'}</th>
                    <th>{fr ? 'État' : 'State'}</th>
                    <th>{fr ? 'Serveurs de noms' : 'Name servers'}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {state.domains.map((domain) => (
                    <tr key={domain.domain}>
                      <td>{domain.domain}</td>
                      <td>
                        <span className={`badge ${domain.hasZone ? 'badge-success' : 'badge-warning'}`}>
                          {domain.hasZone ? (fr ? 'zone DNS' : 'DNS zone') : (fr ? 'sans zone' : 'no zone')}
                        </span>
                      </td>
                      <td style={{ maxWidth: 260, overflowWrap: 'anywhere', fontSize: '0.8rem' }}>
                        {(domain.nameservers.length ? domain.nameservers : ['—']).join(', ')}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {!domain.hasZone && (
                          <Btn
                            variant="secondary"
                            onClick={() => void zoneAction('create-zone', domain.domain)}
                            disabled={!state.ready || busy === `create-zone:${domain.domain}`}
                          >
                            {t('createZone')}
                          </Btn>
                        )}
                        {domain.hasZone && (
                          <Btn
                            variant="ghost"
                            onClick={() => void zoneAction('delegate', domain.domain)}
                            disabled={busy === `delegate:${domain.domain}`}
                          >
                            {t('delegate')}
                          </Btn>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="adm-card-subtitle">{t('zones')}</h3>
          {state.zones.length === 0 ? (
            <p style={{ color: 'var(--adm-ink-3)' }}>{t('noZones')}</p>
          ) : (
            <ul style={{ display: 'grid', gap: 8, margin: '10px 0 0', paddingLeft: 18 }}>
              {state.zones.map((zone) => (
                <li key={zone.domain_name}>
                  <b>{zone.domain_name}</b>
                  <span style={{ color: 'var(--adm-ink-3)' }}> · {zone.provider} · {zone.status === 'active' ? (fr ? 'déléguée' : 'delegated') : (fr ? 'en cours' : 'pending')}</span>
                  {zone.nameservers.length > 0 && (
                    <div style={{ color: 'var(--adm-ink-3)', fontSize: '0.78rem' }}>{zone.nameservers.join(', ')}</div>
                  )}
                </li>
              ))}
            </ul>
          )}

          <h3 className="adm-card-subtitle">{t('queue')}</h3>
          {queue.length === 0 ? (
            <p style={{ color: 'var(--adm-ink-3)' }}>{t('noQueue')}</p>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>{fr ? 'Domaine' : 'Domain'}</th>
                    <th>{fr ? 'Enregistrement' : 'Record'}</th>
                    <th>{fr ? 'Valeur' : 'Value'}</th>
                    <th>{fr ? 'État' : 'State'}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {queue.map((record) => (
                    <tr key={record.id}>
                      <td>{record.domain}</td>
                      <td>{record.type} · {record.fqdn}{record.priority !== null ? ` · ${record.priority}` : ''}</td>
                      <td style={{ maxWidth: 260, overflowWrap: 'anywhere' }}>{record.content}</td>
                      <td>
                        <span className={`badge ${record.status === 'error' ? 'badge-danger' : 'badge-warning'}`}>
                          {record.status === 'error' ? (fr ? 'refusé' : 'rejected') : (fr ? 'en attente' : 'pending')}
                        </span>
                        {record.error && <div style={{ color: 'var(--adm-ink-3)', fontSize: '0.72rem' }}>{record.error.slice(0, 120)}</div>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <Btn variant="secondary" onClick={() => void act('mark-applied', record)} disabled={busy === record.id}>
                          {t('apply')}
                        </Btn>{' '}
                        <Btn variant="ghost" onClick={() => void act('reject', record)} disabled={busy === record.id}>
                          {t('reject')}
                        </Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
