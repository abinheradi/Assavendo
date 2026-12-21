'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound, RefreshCw } from 'lucide-react';
import { useAdmin } from '../context';
import type { AdminLang } from '../i18n';
import { Alert, Btn } from '../ui';

interface EnvRow {
  key: string;
  label: string;
  group: 'paiement' | 'domaines' | 'e-mail' | 'application' | 'intégrations';
  present: boolean;
  required: boolean;
  detail: string;
}

/**
 * Les réglages d'environnement, à l'écran.
 *
 * Ils étaient documentés, jamais affichés : impossible de savoir depuis l'admin si le webhook
 * Stripe, la boîte d'alertes ou le secret cron étaient réellement configurés. Cet écran ne
 * montre jamais une valeur secrète — seulement présent / absent et ce que cela implique.
 */
export function EnvSettingsPanel({ lang }: { lang: AdminLang }) {
  const { api } = useAdmin();
  const fr = lang === 'fr';
  const [rows, setRows] = useState<EnvRow[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/admin/env/status', 'GET');
      setRows(res.rows ?? []);
      setMissing(res.missingRequired ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : (fr ? 'Lecture impossible.' : 'Could not read.'));
    } finally {
      setBusy(false);
    }
  }, [api, fr]);

  useEffect(() => { void load(); }, [load]);

  const groups: Array<[EnvRow['group'], string]> = [
    ['paiement', fr ? 'Paiement' : 'Payment'],
    ['domaines', fr ? 'Domaines' : 'Domains'],
    ['e-mail', fr ? 'E-mail' : 'E-mail'],
    ['application', fr ? 'Application' : 'Application'],
    ['intégrations', fr ? 'Intégrations' : 'Integrations'],
  ];

  return (
    <section id="set-env" className="adm-card" aria-labelledby="h-env">
      <div className="adm-card-head">
        <div>
          <h2 id="h-env"><KeyRound size={17} style={{ verticalAlign: '-2px', marginRight: 6 }} />{fr ? 'Clés & environnement' : 'Keys & environment'}</h2>
          <p>
            {fr
              ? 'Tout ce qui se configure dans Vercel, et rien d’autre. Aucune valeur secrète n’est affichée : seulement présent ou absent, et ce que cela bloque.'
              : 'Everything configured in Vercel, and nothing else. No secret is displayed: only present or missing, and what it blocks.'}
          </p>
        </div>
        <div className="adm-head-actions">
          <Btn size="sm" variant="secondary" loading={busy} onClick={() => void load()}>
            <RefreshCw size={15} /> {fr ? 'Rafraîchir' : 'Refresh'}
          </Btn>
        </div>
      </div>

      {error && <div className="adm-card-section"><Alert kind="error">{error}</Alert></div>}

      {missing.length > 0 && (
        <div className="adm-card-section">
          <Alert kind="error">
            {fr
              ? `Indispensable et manquant : ${missing.join(', ')}. Tant que ces clés sont absentes, la fonctionnalité correspondante ne peut pas marcher.`
              : `Required and missing: ${missing.join(', ')}. While these are absent, the matching feature cannot work.`}
          </Alert>
        </div>
      )}

      <div className="adm-card-section" style={{ display: 'grid', gap: 18 }}>
        {groups.map(([group, label]) => {
          const groupRows = rows.filter((r) => r.group === group);
          if (!groupRows.length) return null;
          return (
            <div key={group}>
              <div style={{ fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--adm-ink-3)', marginBottom: 6 }}>{label}</div>
              <div style={{ display: 'grid', gap: 4 }}>
                {groupRows.map((row) => (
                  <div key={row.key} style={{ display: 'grid', gridTemplateColumns: '16px minmax(0, 1fr)', gap: 10, alignItems: 'baseline', fontSize: 13, padding: '6px 0', borderBottom: '1px solid var(--adm-line-soft)' }}>
                    <span aria-hidden="true" style={{ color: row.present ? 'var(--adm-success, #1f6b45)' : row.required ? 'var(--adm-danger, #b3261e)' : 'var(--adm-ink-3)', fontWeight: 700 }}>
                      {row.present ? '✓' : row.required ? '×' : '–'}
                    </span>
                    <div>
                      <b>{row.label}</b> <code style={{ fontSize: 11.5, color: 'var(--adm-ink-3)', overflowWrap: 'anywhere' }}>{row.key}</code>
                      <div style={{ color: 'var(--adm-ink-3)', fontSize: 12.5, overflowWrap: 'anywhere' }}>{row.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--adm-ink-3)' }}>
          {fr
            ? 'Modifier une clé se fait dans Vercel › Settings › Environment Variables, puis Redeploy. Un redéploiement est obligatoire : les variables ne sont pas relues à chaud.'
            : 'To change a key: Vercel › Settings › Environment Variables, then Redeploy. A redeploy is mandatory: variables are not re-read live.'}
        </p>
      </div>
    </section>
  );
}
