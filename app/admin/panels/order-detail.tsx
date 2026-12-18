'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { formatMoney } from '../../../lib/money';
import { useAdmin } from '../context';
import type { AdminLang } from '../i18n';
import { statusLabel } from '../labels';
import { FULFILLMENT_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES, statusChipClass, type OrderRow, type Row } from '../types';
import { Alert, Btn, Chip, Empty, Modal, fmtDate } from '../ui';

interface Detail {
  order: Row;
  items: Row[];
  events: Row[];
  payments: Row[];
  jobs: Row[];
  downloads: Row[];
}

function money(value: unknown, currency: string) {
  return formatMoney(Number(value ?? 0), currency || 'USD');
}

export function OrderDetailModal({
  lang,
  order,
  onClose,
  onUpdated,
}: {
  lang: AdminLang;
  order: OrderRow;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const fr = lang === 'fr';
  const { api, toast, confirm } = useAdmin();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(order.status);
  const [fulfillmentStatus, setFulfillmentStatus] = useState(order.fulfillment_status);
  const [paymentStatus, setPaymentStatus] = useState(order.payment_status);
  const [notes, setNotes] = useState('');
  const [sendingLinks, setSendingLinks] = useState(false);
  const [notesLoaded, setNotesLoaded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api(`/api/admin/orders/detail?id=${order.id}`, 'GET');
      setDetail(res);
      setStatus(res.order.status);
      setFulfillmentStatus(res.order.fulfillment_status);
      setPaymentStatus(res.order.payment_status);
      setNotes(res.order.notes || '');
      setNotesLoaded(true);
      if (res.order.notes === null) setNotes('');
    } catch (e) {
      setError(e instanceof Error ? e.message : (fr ? 'Impossible de charger les détails de la commande.' : 'Could not load order details.'));
    } finally {
      setLoading(false);
    }
  }, [api, order.id, fr]);

  useEffect(() => { void load(); }, [load]);

  const currency = detail?.order.base_currency || order.base_currency;
  const displayCurrency = detail?.order.display_currency || order.display_currency || currency;

  async function apply(changes: Record<string, unknown>, message: string) {
    setBusy(true);
    try {
      await api('/api/admin/orders', 'PATCH', { id: order.id, ...changes });
      toast('success', message);
      await load();
      onUpdated();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Impossible de mettre à jour la commande.' : 'Could not update order.'));
    } finally {
      setBusy(false);
    }
  }

  async function markPaid() {
    const ok = await confirm({
      title: fr ? 'Marquer cette commande comme payée ?' : 'Mark this order as paid?',
      message: fr
        ? 'Ne faites cela que pour des paiements que vous avez vérifiés hors du webhook automatique (par exemple un virement bancaire). La modification est enregistrée dans le journal d’audit.'
        : 'Only do this for payments you have verified outside the automatic webhook (for example a bank transfer). The change is recorded in the audit log.',
      confirmLabel: fr ? 'Marquer comme payée' : 'Mark as paid',
      danger: true,
    });
    if (!ok) return;
    await apply({ paymentStatus: 'paid' }, fr ? 'Statut de paiement mis à jour.' : 'Payment status updated.');
  }

  /** Resends the delivery e-mail; missing grants (file added after the sale) are created first. */
  async function sendDownloadLinks() {
    setSendingLinks(true);
    try {
      const res = await api('/api/admin/orders/downloads', 'POST', { id: order.id });
      toast('success', fr
        ? `Liens envoyés à ${res.to} (${res.links} fichier(s)).`
        : `Links sent to ${res.to} (${res.links} file(s)).`);
      await load();
      onUpdated();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Envoi impossible.' : 'Could not send.'));
    } finally {
      setSendingLinks(false);
    }
  }

  const dirty = detail
    ? status !== detail.order.status || fulfillmentStatus !== detail.order.fulfillment_status || paymentStatus !== detail.order.payment_status || notes !== (detail.order.notes || '')
    : false;

  async function saveAll() {
    const changes: Record<string, unknown> = {};
    if (detail && status !== detail.order.status) changes.status = status;
    if (detail && fulfillmentStatus !== detail.order.fulfillment_status) changes.fulfillmentStatus = fulfillmentStatus;
    if (detail && paymentStatus !== detail.order.payment_status) {
      if (paymentStatus === 'paid' && detail.order.payment_status !== 'paid') {
        const ok = await confirm({
          title: fr ? 'Marquer cette commande comme payée ?' : 'Mark this order as paid?',
          message: fr
            ? 'Ne faites cela que pour des paiements que vous avez vérifiés hors du webhook automatique. La modification est enregistrée dans le journal d’audit.'
            : 'Only do this for payments you have verified outside the automatic webhook. The change is recorded in the audit log.',
          confirmLabel: fr ? 'Marquer comme payée' : 'Mark as paid',
          danger: true,
        });
        if (!ok) { setPaymentStatus(detail.order.payment_status); return; }
      }
      changes.paymentStatus = paymentStatus;
    }
    if (detail && notes !== (detail.order.notes || '')) changes.notes = notes;
    if (!Object.keys(changes).length) return;
    await apply(changes, fr ? 'Commande mise à jour.' : 'Order updated.');
  }

  return (
    <Modal
      eyebrow={fr ? 'Détail de la commande' : 'Order detail'}
      title={order.order_number || `#${order.id.slice(0, 8).toUpperCase()}`}
      desc={`${fmtDate(order.created_at, lang, true)} · ${order.customer_email || (fr ? 'Invité' : 'Guest')}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <div className="left">
            <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>{dirty ? (fr ? 'Modifications non enregistrées' : 'Unsaved changes') : (fr ? 'Toutes les modifications sont enregistrées' : 'All changes saved')}</span>
          </div>
          <Btn variant="secondary" onClick={onClose}>{fr ? 'Fermer' : 'Close'}</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} disabled={!dirty} onClick={() => void saveAll()}>
            {busy ? (fr ? 'Enregistrement…' : 'Saving…') : (fr ? 'Enregistrer' : 'Save changes')}
          </Btn>
        </>
      }
    >
      {error && <Alert kind="error">{error}</Alert>}
      {loading && !detail && <p style={{ color: 'var(--adm-ink-3)', fontSize: 13 }}>{fr ? 'Chargement de la commande…' : 'Loading order…'}</p>}
      {detail && (
        <>
          <div className="adm-stats" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 16 }}>
            <div className="adm-stat" style={{ boxShadow: 'none' }}>
              <div className="adm-stat-top">{fr ? 'Total de la commande' : 'Order total'}</div>
              <strong style={{ fontSize: 23 }}>{money(detail.order.total_minor, currency)}</strong>
              <span>{detail.order.display_total_minor != null && displayCurrency !== currency ? (fr ? `Affiché en ${money(detail.order.display_total_minor, displayCurrency)}` : `Displayed as ${money(detail.order.display_total_minor, displayCurrency)}`) : (fr ? 'Devise comptable' : 'Accounting currency')}</span>
            </div>
            <div className="adm-stat" style={{ boxShadow: 'none' }}>
              <div className="adm-stat-top">{fr ? 'Livraison' : 'Shipping'}</div>
              <strong style={{ fontSize: 23 }}>{money(detail.order.shipping_total_minor, currency)}</strong>
              <span>{detail.order.shipping_country || (fr ? 'Aucune expédition physique' : 'No physical shipment')}</span>
            </div>
            <div className="adm-stat" style={{ boxShadow: 'none' }}>
              <div className="adm-stat-top">{fr ? 'Remise' : 'Discount'}</div>
              <strong style={{ fontSize: 23 }}>{money(detail.order.discount_minor, currency)}</strong>
              <span>{detail.order.coupon_code || (Number(detail.order.refunded_minor) > 0 ? (fr ? `${money(detail.order.refunded_minor, currency)} remboursés` : `${money(detail.order.refunded_minor, currency)} refunded`) : (fr ? 'Aucun coupon' : 'No coupon'))}</span>
            </div>
          </div>

          <div className="adm-section-title"><h3>{fr ? 'Articles' : 'Line items'}</h3></div>
          {detail.items.length ? (
            <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
              <table className="adm-table adm-table-compact" style={{ minWidth: 560 }}>
                <thead><tr><th>{fr ? 'Article' : 'Item'}</th><th className="cell-num">{fr ? 'Qté' : 'Qty'}</th><th className="cell-num">{fr ? 'Unité' : 'Unit'}</th><th className="cell-num">{fr ? 'Total' : 'Total'}</th></tr></thead>
                <tbody>
                  {detail.items.map((it) => (
                    <tr key={it.id}>
                      <td>
                        <span className="cell-main">{it.title_snapshot || it.sku || (fr ? 'Article' : 'Item')}</span>
                        <span className="cell-sub">{it.variant_name ? `${it.variant_name} · ` : ''}{statusLabel(it.product_type, lang)}{it.sku ? ` · ${it.sku}` : ''}{it.supplier_order_ref ? ` · ${fr ? 'réf' : 'ref'} ${it.supplier_order_ref}` : ''}</span>
                      </td>
                      <td className="cell-num">{String(it.quantity)}</td>
                      <td className="cell-num">{money(it.unit_price_minor, it.currency || currency)}</td>
                      <td className="cell-num">{money(it.line_total_minor, it.currency || currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={<RefreshCw size={18} />} title={fr ? 'Aucun article enregistré' : 'No line items recorded'} />
          )}

          {detail.order.payment_status === 'paid' && detail.items.some((it) => String(it.product_type ?? '').startsWith('digital')) && (
            <>
              <div className="adm-section-title"><h3>{fr ? 'Téléchargements numériques' : 'Digital downloads'}</h3></div>
              {detail.downloads.length > 0 ? (
                <div className="adm-table-wrap" style={{ boxShadow: 'none', marginBottom: 10 }}>
                  <table className="adm-table adm-table-compact" style={{ minWidth: 520 }}>
                    <thead><tr><th>{fr ? 'Fichier' : 'File'}</th><th>{fr ? 'Utilisés' : 'Used'}</th><th>{fr ? 'Expire' : 'Expires'}</th><th>{fr ? 'État' : 'State'}</th></tr></thead>
                    <tbody>
                      {detail.downloads.map((d) => {
                        const revoked = Boolean(d.revoked_at);
                        const expired = d.expires_at && new Date(String(d.expires_at)).getTime() <= Date.now();
                        const exhausted = d.max_downloads != null && Number(d.download_count ?? 0) >= Number(d.max_downloads);
                        const state = revoked ? (fr ? 'révoqué' : 'revoked') : expired ? (fr ? 'expiré' : 'expired') : exhausted ? (fr ? 'quota atteint' : 'quota reached') : (fr ? 'actif' : 'active');
                        return (
                          <tr key={String(d.id)}>
                            <td>{String(d.title ?? '—')}</td>
                            <td>{Number(d.download_count ?? 0)}{d.max_downloads != null ? ` / ${Number(d.max_downloads)}` : ` ${fr ? '(illimité)' : '(unlimited)'}`}</td>
                            <td>{d.expires_at ? fmtDate(String(d.expires_at), lang) : (fr ? 'sans limite' : 'no expiry')}</td>
                            <td><Chip tone={state === 'active' ? 'ok' : state === 'quota atteint' || state === 'quota reached' ? 'warn' : 'muted'}>{state}</Chip></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="modal-note" style={{ marginTop: 0 }}>{fr
                  ? 'Aucun lien pour l’instant : aucun fichier actif n’était attaché au moment du paiement. Ajoutez le fichier dans la fiche produit, puis envoyez les liens.'
                  : 'No link yet: no active file was attached when the payment landed. Attach the file on the product page, then send the links.'}</p>
              )}
              <div style={{ marginBottom: 12 }}>
                <Btn variant="secondary" size="sm" loading={sendingLinks} disabled={!detail.order.customer_email} onClick={() => void sendDownloadLinks()}>
                  {detail.downloads.length ? (fr ? 'Renvoyer les liens par e-mail' : 'Resend the links by e-mail') : (fr ? 'Créer les liens et les envoyer' : 'Create the links and send them')}
                </Btn>
              </div>
            </>
          )}

          <div className="adm-section-title"><h3>{fr ? 'Statuts & notes' : 'Statuses & notes'}</h3></div>
          <div className="adm-form-grid-3">
            <div className="field">
              <label htmlFor="od-status">{fr ? 'Statut de commande' : 'Order status'}</label>
              <select id="od-status" className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                {ORDER_STATUSES.filter((s) => s !== 'paid' || paymentStatus === 'paid' || detail.order.payment_status === 'paid').map((s) => <option key={s} value={s}>{statusLabel(s, lang)}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="od-fulfil">{fr ? 'Préparation' : 'Fulfilment'}</label>
              <select id="od-fulfil" className="select" value={fulfillmentStatus} onChange={(e) => setFulfillmentStatus(e.target.value)}>
                {FULFILLMENT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, lang)}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="od-pay">{fr ? 'Paiement' : 'Payment'}</label>
              <select id="od-pay" className="select" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
                {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, lang)}</option>)}
              </select>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="od-notes">{fr ? 'Notes internes (visibles uniquement par vous)' : 'Internal notes (not shown to the customer)'}</label>
              <textarea id="od-notes" className="textarea" rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          {detail.order.payment_status !== 'paid' && (
            <div style={{ marginTop: 10 }}>
              <Btn variant="secondary" size="sm" onClick={() => void markPaid()} disabled={busy}>{fr ? 'Marquer comme payée manuellement' : 'Mark as paid manually'}</Btn>
            </div>
          )}

          {detail.payments.length > 0 && (
            <>
              <div className="adm-section-title"><h3>{fr ? 'Paiements' : 'Payments'}</h3></div>
              <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
                <table className="adm-table adm-table-compact" style={{ minWidth: 480 }}>
                  <thead><tr><th>{fr ? 'Fournisseur' : 'Provider'}</th><th>{fr ? 'Référence' : 'Reference'}</th><th className="cell-num">{fr ? 'Montant' : 'Amount'}</th><th>{fr ? 'Statut' : 'Status'}</th><th>{fr ? 'Date' : 'Date'}</th></tr></thead>
                  <tbody>
                    {detail.payments.map((p) => (
                      <tr key={p.id}>
                        <td>{statusLabel(p.provider, lang)} · {statusLabel(p.kind, lang)}</td>
                        <td><code style={{ fontSize: 11.5 }}>{p.provider_ref || '—'}</code></td>
                        <td className="cell-num">{money(p.amount_minor, p.currency)}</td>
                        <td><Chip tone={statusChipClass(p.status) as any}>{statusLabel(p.status, lang)}</Chip></td>
                        <td>{fmtDate(p.created_at, lang, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {detail.jobs.length > 0 && (
            <>
              <div className="adm-section-title"><h3>{fr ? 'Tâches de préparation fournisseur' : 'Supplier fulfilment jobs'}</h3></div>
              <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
                <table className="adm-table adm-table-compact" style={{ minWidth: 480 }}>
                  <thead><tr><th>{fr ? 'Fournisseur' : 'Supplier'}</th><th>{fr ? 'Statut' : 'Status'}</th><th>{fr ? 'Suivi' : 'Tracking'}</th><th>{fr ? 'Référence' : 'Reference'}</th></tr></thead>
                  <tbody>
                    {detail.jobs.map((j) => (
                      <tr key={j.id}>
                        <td>{j.suppliers?.name || (fr ? 'Fournisseur' : 'Supplier')}</td>
                        <td><Chip tone={statusChipClass(j.status) as any}>{statusLabel(j.status, lang)}</Chip></td>
                        <td>{j.tracking_url ? <a href={j.tracking_url} target="_blank" rel="noreferrer" className="adm-link-btn">{j.tracking_number || (fr ? 'Suivre' : 'Track')}</a> : j.tracking_number || '—'}</td>
                        <td>{j.supplier_order_ref || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="adm-section-title"><h3>{fr ? 'Chronologie' : 'Timeline'}</h3></div>
          {detail.events.length ? (
            <div className="adm-order-timeline">
              {detail.events.map((e) => (
                <div key={e.id} className={`adm-timeline-item${['paid', 'order_created', 'refunded'].includes(e.type) ? ' key' : ''}`}>
                  <b>{statusLabel(e.type, lang)}</b>
                  {e.message && <p>{e.message}</p>}
                  <time dateTime={e.created_at}>{fmtDate(e.created_at, lang, true)}</time>
                </div>
              ))}
            </div>
          ) : (
            <Empty icon={<RefreshCw size={18} />} title={fr ? 'Aucun événement pour l’instant' : 'No events yet'} text={fr ? 'Les changements de statut et les livraisons de webhook seront listés ici.' : 'Status changes and webhook deliveries will be listed here.'} />
          )}

          <div className="adm-kv-list" style={{ marginTop: 14 }}>
            <span><b>{fr ? 'ID de commande' : 'Order ID'}</b><code>{detail.order.id}</code></span>
            {detail.order.shipping_country && <span><b>{fr ? 'Livré à' : 'Ship to'}</b>{detail.order.shipping_country}</span>}
            {detail.order.locale && <span><b>Locale</b>{String(detail.order.locale).toUpperCase()}</span>}
            {detail.order.fx_rate && <span><b>{fr ? 'Taux de change' : 'FX rate'}</b>{String(detail.order.fx_rate)}</span>}
          </div>
          {notesLoaded && !dirty && null}
        </>
      )}
    </Modal>
  );
}
