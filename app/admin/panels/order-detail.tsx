'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { formatMoney } from '../../../lib/money';
import { useAdmin } from '../context';
import { FULFILLMENT_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES, statusChipClass, titleCase, type OrderRow, type Row } from '../types';
import { Alert, Btn, Chip, Empty, Modal, fmtDate } from '../ui';

interface Detail {
  order: Row;
  items: Row[];
  events: Row[];
  payments: Row[];
  jobs: Row[];
}

function money(value: unknown, currency: string) {
  return formatMoney(Number(value ?? 0), currency || 'USD');
}

export function OrderDetailModal({
  order,
  onClose,
  onUpdated,
}: {
  order: OrderRow;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { api, toast, confirm } = useAdmin();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(order.status);
  const [fulfillmentStatus, setFulfillmentStatus] = useState(order.fulfillment_status);
  const [paymentStatus, setPaymentStatus] = useState(order.payment_status);
  const [notes, setNotes] = useState('');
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
      setError(e instanceof Error ? e.message : 'Could not load order details.');
    } finally {
      setLoading(false);
    }
  }, [api, order.id]);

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
      toast('error', e instanceof Error ? e.message : 'Could not update order.');
    } finally {
      setBusy(false);
    }
  }

  async function markPaid() {
    const ok = await confirm({
      title: 'Mark this order as paid?',
      message: 'Only do this for payments you have verified outside the automatic webhook (for example a bank transfer). The change is recorded in the audit log.',
      confirmLabel: 'Mark as paid',
      danger: true,
    });
    if (!ok) return;
    await apply({ paymentStatus: 'paid' }, 'Payment status updated.');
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
          title: 'Mark this order as paid?',
          message: 'Only do this for payments you have verified outside the automatic webhook. The change is recorded in the audit log.',
          confirmLabel: 'Mark as paid',
          danger: true,
        });
        if (!ok) { setPaymentStatus(detail.order.payment_status); return; }
      }
      changes.paymentStatus = paymentStatus;
    }
    if (detail && notes !== (detail.order.notes || '')) changes.notes = notes;
    if (!Object.keys(changes).length) return;
    await apply(changes, 'Order updated.');
  }

  return (
    <Modal
      eyebrow="Order detail"
      title={order.order_number || `#${order.id.slice(0, 8).toUpperCase()}`}
      desc={`${fmtDate(order.created_at, 'en', true)} · ${order.customer_email || 'Guest'}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <div className="left">
            <span style={{ fontSize: 12.5, color: 'var(--adm-ink-3)' }}>{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
          </div>
          <Btn variant="secondary" onClick={onClose}>Close</Btn>
          <Btn variant="primary" icon={<Save size={15} aria-hidden="true" />} loading={busy} disabled={!dirty} onClick={() => void saveAll()}>
            {busy ? 'Saving…' : 'Save changes'}
          </Btn>
        </>
      }
    >
      {error && <Alert kind="error">{error}</Alert>}
      {loading && !detail && <p style={{ color: 'var(--adm-ink-3)', fontSize: 13 }}>Loading order…</p>}
      {detail && (
        <>
          <div className="adm-stats" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginBottom: 16 }}>
            <div className="adm-stat" style={{ boxShadow: 'none' }}>
              <div className="adm-stat-top">Order total</div>
              <strong style={{ fontSize: 23 }}>{money(detail.order.total_minor, currency)}</strong>
              <span>{detail.order.display_total_minor != null && displayCurrency !== currency ? `Displayed as ${money(detail.order.display_total_minor, displayCurrency)}` : 'Accounting currency'}</span>
            </div>
            <div className="adm-stat" style={{ boxShadow: 'none' }}>
              <div className="adm-stat-top">Shipping</div>
              <strong style={{ fontSize: 23 }}>{money(detail.order.shipping_total_minor, currency)}</strong>
              <span>{detail.order.shipping_country || 'No physical shipment'}</span>
            </div>
            <div className="adm-stat" style={{ boxShadow: 'none' }}>
              <div className="adm-stat-top">Discount</div>
              <strong style={{ fontSize: 23 }}>{money(detail.order.discount_minor, currency)}</strong>
              <span>{detail.order.coupon_code || (Number(detail.order.refunded_minor) > 0 ? `${money(detail.order.refunded_minor, currency)} refunded` : 'No coupon')}</span>
            </div>
          </div>

          <div className="adm-section-title"><h3>Line items</h3></div>
          {detail.items.length ? (
            <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
              <table className="adm-table adm-table-compact" style={{ minWidth: 560 }}>
                <thead><tr><th>Item</th><th className="cell-num">Qty</th><th className="cell-num">Unit</th><th className="cell-num">Total</th></tr></thead>
                <tbody>
                  {detail.items.map((it) => (
                    <tr key={it.id}>
                      <td>
                        <span className="cell-main">{it.title_snapshot || it.sku || 'Item'}</span>
                        <span className="cell-sub">{it.variant_name ? `${it.variant_name} · ` : ''}{titleCase(it.product_type)}{it.sku ? ` · ${it.sku}` : ''}{it.supplier_order_ref ? ` · ref ${it.supplier_order_ref}` : ''}</span>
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
            <Empty icon={<RefreshCw size={18} />} title="No line items recorded" />
          )}

          <div className="adm-section-title"><h3>Statuses & notes</h3></div>
          <div className="adm-form-grid-3">
            <div className="field">
              <label htmlFor="od-status">Order status</label>
              <select id="od-status" className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                {ORDER_STATUSES.filter((s) => s !== 'paid' || paymentStatus === 'paid' || detail.order.payment_status === 'paid').map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="od-fulfil">Fulfilment</label>
              <select id="od-fulfil" className="select" value={fulfillmentStatus} onChange={(e) => setFulfillmentStatus(e.target.value)}>
                {FULFILLMENT_STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="od-pay">Payment</label>
              <select id="od-pay" className="select" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
                {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
              </select>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="od-notes">Internal notes (not shown to the customer)</label>
              <textarea id="od-notes" className="textarea" rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          {detail.order.payment_status !== 'paid' && (
            <div style={{ marginTop: 10 }}>
              <Btn variant="secondary" size="sm" onClick={() => void markPaid()} disabled={busy}>Mark as paid manually</Btn>
            </div>
          )}

          {detail.payments.length > 0 && (
            <>
              <div className="adm-section-title"><h3>Payments</h3></div>
              <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
                <table className="adm-table adm-table-compact" style={{ minWidth: 480 }}>
                  <thead><tr><th>Provider</th><th>Reference</th><th className="cell-num">Amount</th><th>Status</th><th>Date</th></tr></thead>
                  <tbody>
                    {detail.payments.map((p) => (
                      <tr key={p.id}>
                        <td>{titleCase(p.provider)} · {titleCase(p.kind)}</td>
                        <td><code style={{ fontSize: 11.5 }}>{p.provider_ref || '—'}</code></td>
                        <td className="cell-num">{money(p.amount_minor, p.currency)}</td>
                        <td><Chip tone={statusChipClass(p.status) as any}>{titleCase(p.status)}</Chip></td>
                        <td>{fmtDate(p.created_at, 'en', true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {detail.jobs.length > 0 && (
            <>
              <div className="adm-section-title"><h3>Supplier fulfilment jobs</h3></div>
              <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
                <table className="adm-table adm-table-compact" style={{ minWidth: 480 }}>
                  <thead><tr><th>Supplier</th><th>Status</th><th>Tracking</th><th>Reference</th></tr></thead>
                  <tbody>
                    {detail.jobs.map((j) => (
                      <tr key={j.id}>
                        <td>{j.suppliers?.name || 'Supplier'}</td>
                        <td><Chip tone={statusChipClass(j.status) as any}>{titleCase(j.status)}</Chip></td>
                        <td>{j.tracking_url ? <a href={j.tracking_url} target="_blank" rel="noreferrer" className="adm-link-btn">{j.tracking_number || 'Track'}</a> : j.tracking_number || '—'}</td>
                        <td>{j.supplier_order_ref || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <div className="adm-section-title"><h3>Timeline</h3></div>
          {detail.events.length ? (
            <div className="adm-order-timeline">
              {detail.events.map((e) => (
                <div key={e.id} className={`adm-timeline-item${['paid', 'order_created', 'refunded'].includes(e.type) ? ' key' : ''}`}>
                  <b>{titleCase(e.type)}</b>
                  {e.message && <p>{e.message}</p>}
                  <time dateTime={e.created_at}>{fmtDate(e.created_at, 'en', true)}</time>
                </div>
              ))}
            </div>
          ) : (
            <Empty icon={<RefreshCw size={18} />} title="No events yet" text="Status changes and webhook deliveries will be listed here." />
          )}

          <div className="adm-kv-list" style={{ marginTop: 14 }}>
            <span><b>Order ID</b><code>{detail.order.id}</code></span>
            {detail.order.shipping_country && <span><b>Ship to</b>{detail.order.shipping_country}</span>}
            {detail.order.locale && <span><b>Locale</b>{String(detail.order.locale).toUpperCase()}</span>}
            {detail.order.fx_rate && <span><b>FX rate</b>{String(detail.order.fx_rate)}</span>}
          </div>
          {notesLoaded && !dirty && null}
        </>
      )}
    </Modal>
  );
}
