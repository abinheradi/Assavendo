'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BellRing, Check, ExternalLink, RefreshCw, RotateCcw } from 'lucide-react';
import { useAdmin } from '../context';
import type { AdminLang } from '../i18n';
import type { OrderRow } from '../types';
import { Alert, Btn, fmtDate } from '../ui';

/**
 * Alertes techniques — le même contenu que l'e-mail, mais dans la console.
 *
 * Un domaine payé non enregistré, un solde revendeur épuisé, une livraison partielle : ces
 * incidents étaient envoyés par e-mail uniquement. Si la boîte n'était pas configurée ou le
 * message noyé, ils passaient inaperçus. Ils apparaissent désormais ici, non lus, avec le
 * message réel du registraire et l'action à faire.
 */

interface AdminAlert {
  id: string;
  severity: 'error' | 'warning' | 'info';
  kind: string;
  title: string;
  body: string;
  fields: Array<[string, string]> | null;
  action: string | null;
  order_id: string | null;
  email_sent: boolean;
  email_error: string | null;
  read_at: string | null;
  created_at: string;
}

export function AlertsPanel({
  lang,
  orders,
  onOpenOrder,
  onChanged,
}: {
  lang: AdminLang;
  orders: OrderRow[];
  onOpenOrder: (orderId: string) => void;
  onChanged: () => void;
}) {
  const { api, toast } = useAdmin();
  const fr = lang === 'fr';
  const [alerts, setAlerts] = useState<AdminAlert[]>([]);
  const [unread, setUnread] = useState(0);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingMigration, setPendingMigration] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api(`/api/admin/alerts?limit=150${onlyUnread ? '&unread=1' : ''}`, 'GET');
      setAlerts(res.alerts ?? []);
      setUnread(Number(res.unread ?? 0));
      if (res.error === 'migration_pending') {
        setPendingMigration(true);
      } else if (res.error) {
        /* Message compréhensible plutôt qu'un code interne : on dit quoi faire. */
        setError(fr
          ? `Le journal des alertes est illisible pour le moment${res.detail ? ` (${res.detail})` : ''}. Réessayez ; si cela persiste, vérifiez les droits de la table admin_alerts.`
          : `The alert log cannot be read right now${res.detail ? ` (${res.detail})` : ''}. Try again; if it persists, check the admin_alerts table privileges.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : (fr ? 'Lecture impossible.' : 'Could not load.'));
    } finally {
      setBusy(false);
    }
  }, [api, fr, onlyUnread]);

  useEffect(() => { void load(); }, [load]);

  const mark = async (id: string, reopen = false) => {
    try {
      await api('/api/admin/alerts', 'PATCH', reopen ? { id, reopen: true } : { id });
      await load();
      onChanged();
    } catch {
      toast('error', fr ? 'Mise à jour impossible.' : 'Could not update.');
    }
  };

  const markAll = async () => {
    try {
      await api('/api/admin/alerts', 'PATCH', { all: true });
      await load();
      onChanged();
      toast('success', fr ? 'Toutes les alertes sont marquées comme lues.' : 'All alerts marked as read.');
    } catch {
      toast('error', fr ? 'Mise à jour impossible.' : 'Could not update.');
    }
  };

  const orderOf = (alert: AdminAlert) => orders.find((o) => o.id === alert.order_id) ?? null;

  const severityLabel = (severity: AdminAlert['severity']) => severity === 'error'
    ? (fr ? 'Bloquant' : 'Blocking')
    : severity === 'warning'
      ? (fr ? 'À surveiller' : 'Watch')
      : (fr ? 'Information' : 'Info');

  return (
    <>
      <div className="adm-head">
        <div>
          <div className="adm-eyebrow">{fr ? 'Supervision' : 'Monitoring'}</div>
          <h1>{fr ? 'Alertes' : 'Alerts'}</h1>
          <p>
            {fr
              ? 'Ce qui a échoué et demande une action : domaine payé non enregistré, solde revendeur épuisé, livraison incomplète. Le message technique réel est conservé ici.'
              : 'What failed and needs action: paid domain not registered, reseller balance empty, partial fulfilment. The real technical message is kept here.'}
          </p>
        </div>
        <div className="adm-head-actions">
          <Btn size="sm" variant="secondary" loading={busy} onClick={() => void load()}>
            <RefreshCw size={15} /> {fr ? 'Rafraîchir' : 'Refresh'}
          </Btn>
          {unread > 0 && (
            <Btn size="sm" variant="secondary" onClick={() => void markAll()}>
              <Check size={15} /> {fr ? 'Tout marquer lu' : 'Mark all read'}
            </Btn>
          )}
        </div>
      </div>

      {pendingMigration && (
        <Alert kind="warn">
          {fr
            ? 'La table des alertes n’existe pas encore sur cette base : appliquez la migration 20261224090000_admin_alerts.sql pour que les incidents apparaissent ici.'
            : 'The alerts table does not exist yet on this database: apply migration 20261224090000_admin_alerts.sql so incidents appear here.'}
        </Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}

      <div className="adm-segment" role="group" aria-label={fr ? 'Filtrer les alertes' : 'Filter alerts'} style={{ marginBottom: 14 }}>
        <button type="button" aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>
          {fr ? 'Toutes' : 'All'}
        </button>
        <button type="button" aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>
          {fr ? `Non lues${unread ? ` (${unread})` : ''}` : `Unread${unread ? ` (${unread})` : ''}`}
        </button>
      </div>

      {alerts.length === 0 && !busy ? (
        <section className="adm-card">
          <div className="adm-card-section" style={{ display: 'grid', gap: 6, justifyItems: 'center', textAlign: 'center', padding: '34px 20px' }}>
            <BellRing size={26} aria-hidden="true" style={{ color: 'var(--adm-ink-3)' }} />
            <strong>{fr ? 'Aucune alerte' : 'No alerts'}</strong>
            <p style={{ color: 'var(--adm-ink-3)', fontSize: 13, maxWidth: 46 + 'ch' }}>
              {fr
                ? 'Un incident technique s’affichera ici dès qu’il se produit — et vous recevrez aussi l’e-mail si ADMIN_ALERT_EMAIL est configuré.'
                : 'A technical incident will show up here as soon as it happens — and you will also get the e-mail if ADMIN_ALERT_EMAIL is set.'}
            </p>
          </div>
        </section>
      ) : (
        <div className="adm-stack">
          {alerts.map((alert) => {
            const order = orderOf(alert);
            const isUnread = !alert.read_at;
            return (
              <article
                key={alert.id}
                className="adm-card"
                style={{ borderLeft: `3px solid ${alert.severity === 'error' ? 'var(--adm-danger)' : alert.severity === 'warning' ? 'var(--adm-warn)' : 'var(--adm-info)'}`, opacity: isUnread ? 1 : 0.72 }}
              >
                <div className="adm-card-section" style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <span className={`chip ${alert.severity === 'error' ? 'chip-danger' : alert.severity === 'warning' ? 'chip-warn' : 'chip-info'}`}>
                      {severityLabel(alert.severity)}
                    </span>
                    {isUnread && <span className="chip chip-brand">{fr ? 'Nouveau' : 'New'}</span>}
                    <strong style={{ fontSize: 14 }}>{alert.title}</strong>
                    <span style={{ marginLeft: 'auto', color: 'var(--adm-ink-3)', fontSize: 12.5 }}>{fmtDate(alert.created_at, lang, true)}</span>
                  </div>

                  {alert.body && <p style={{ color: 'var(--adm-ink-2)', fontSize: 13, overflowWrap: 'anywhere' }}>{alert.body}</p>}

                  {alert.fields && alert.fields.length > 0 && (
                    <div className="adm-table-scroll">
                      <table className="adm-table" style={{ minWidth: 360 }}>
                        <tbody>
                          {alert.fields.map(([label, value], index) => (
                            <tr key={`${alert.id}-${index}`}>
                              <th scope="row" style={{ textAlign: 'left', width: 190, fontWeight: 550, color: 'var(--adm-ink-3)' }}>{label}</th>
                              <td style={{ overflowWrap: 'anywhere' }}>{value}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {alert.action && (
                    <p style={{ background: 'var(--adm-panel-2)', borderRadius: 8, padding: '9px 11px', fontSize: 12.5 }}>
                      <AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--adm-warn)' }} />
                      {alert.action}
                    </p>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    {order && (
                      <Btn size="sm" variant="secondary" onClick={() => onOpenOrder(order.id)}>
                        <ExternalLink size={14} /> {fr ? `Ouvrir ${order.order_number}` : `Open ${order.order_number}`}
                      </Btn>
                    )}
                    {isUnread ? (
                      <Btn size="sm" variant="secondary" onClick={() => void mark(alert.id)}>
                        <Check size={14} /> {fr ? 'Marquer comme lu' : 'Mark as read'}
                      </Btn>
                    ) : (
                      <Btn size="sm" variant="secondary" onClick={() => void mark(alert.id, true)}>
                        <RotateCcw size={14} /> {fr ? 'Rouvrir' : 'Reopen'}
                      </Btn>
                    )}
                    <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--adm-ink-3)' }}>
                      {alert.email_sent
                        ? (fr ? 'E-mail envoyé' : 'E-mail sent')
                        : (fr ? `E-mail non envoyé${alert.email_error ? ` (${alert.email_error})` : ''}` : `E-mail not sent${alert.email_error ? ` (${alert.email_error})` : ''}`)}
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
