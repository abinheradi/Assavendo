'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, Mail, Package, Phone, RefreshCw, Save, ShieldCheck, Truck, Wallet } from 'lucide-react';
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
  registrations: Row[];
}

/** Quote returned by the supplier-order route: lines, carriers, balance and blockers. */
interface SupplierQuote {
  supplier: { id: string; name: string; adapter: string; warehouseCountry: string | null } | null;
  address: Record<string, string | null>;
  addressText: string;
  contact: { email: string; orderNumber: string };
  items: Array<{
    id: string;
    title: string;
    quantity: number;
    sku: string;
    vid: string | null;
    productUrl: string | null;
    costMinor: number | null;
    resolved: boolean;
    note: string | null;
    customerInput?: string | null;
  }>;
  freight: Array<{ logisticName: string; price: number; aging: string }>;
  balance: { amount: number; currency: string } | null;
  estimated: { itemsMinor: number; freightUsd: number | null; currency: string };
  apiReady: boolean;
  warnings: string[];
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
  /* Chaque domaine est enregistré chez DomainNameAPI depuis ici : l'appel débitte le solde,
     il n'est donc jamais automatique. Le statut renvoyé (Active, WaitingForDocument…) fait foi. */
  const [domainBusy, setDomainBusy] = useState<string | null>(null);
  const [domainError, setDomainError] = useState('');
  const [domainNotice, setDomainNotice] = useState('');
  const [domainNoticeKind, setDomainNoticeKind] = useState<'success' | 'info'>('success');
  const [status, setStatus] = useState(order.status);
  const [fulfillmentStatus, setFulfillmentStatus] = useState(order.fulfillment_status);
  const [paymentStatus, setPaymentStatus] = useState(order.payment_status);
  const [notes, setNotes] = useState('');
  const [sendingLinks, setSendingLinks] = useState(false);
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [quote, setQuote] = useState<SupplierQuote | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [logisticName, setLogisticName] = useState('');
  const [placing, setPlacing] = useState(false);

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

  const registerDomain = useCallback(
    async (itemId: string, domain: string) => {
      const ok = await confirm({
        title: fr ? 'Enregistrer ce domaine ?' : 'Register this domain?',
        message: fr
          ? `${domain} sera inscrit chez DomainNameAPI et le solde revendeur sera débité. Cette action est définitive.`
          : `${domain} will be registered at DomainNameAPI and the reseller balance charged. This cannot be undone.`,
        confirmLabel: fr ? 'Enregistrer' : 'Register',
        danger: true,
      });
      if (!ok) return;
      setDomainBusy(itemId);
      setDomainError('');
      setDomainNotice('');
      try {
        const res = await api('/api/admin/domains/registration', 'POST', { orderId: order.id, orderItemId: itemId });
        /* Commande de test : rien n'est parti chez le registraire. Annoncer « enregistré » serait
           un mensonge — l'écran le dit et n'annonce aucune référence. */
        if (res?.testMode) {
          setDomainNoticeKind('info');
          setDomainNotice(fr
            ? `${domain} : commande payée en mode test Stripe — aucun enregistrement réel, aucun débit du solde revendeur.`
            : `${domain}: paid with the Stripe test key — no real registration, no reseller balance used.`);
          toast('info', fr ? 'Commande de test : rien n’a été envoyé.' : 'Test order: nothing was sent.');
          await load();
          return;
        }
        setDomainNoticeKind('success');
        const suffix = String(res.domainId || '').slice(0, 8);
        setDomainNotice(
          fr
            ? `${domain} enregistré (${res.dnaStatus || 'statut inconnu'})${suffix ? ` · réf. ${suffix}` : ''}.`
            : `${domain} registered (${res.dnaStatus || 'unknown status'})${suffix ? ` · ref. ${suffix}` : ''}.`,
        );
        toast('success', fr ? 'Domaine enregistré.' : 'Domain registered.');
        await load();
      } catch (e) {
        setDomainError(e instanceof Error ? e.message : (fr ? 'Inscription impossible.' : 'Registration failed.'));
      } finally {
        setDomainBusy(null);
      }
    },
    [api, confirm, fr, load, order.id, toast],
  );

  const refreshDomain = useCallback(
    async (itemId: string) => {
      setDomainBusy(itemId);
      setDomainError('');
      try {
        const res = await api('/api/admin/domains/registration', 'PUT', { orderId: order.id, orderItemId: itemId });
        setDomainNotice(`${res.domainName} : ${res.dnaStatus || '—'}${res.remainingDay != null ? ` · ${res.remainingDay} j` : ''}`);
        await load();
      } catch (e) {
        setDomainError(e instanceof Error ? e.message : (fr ? 'Lecture impossible.' : 'Could not read the domain.'));
      } finally {
        setDomainBusy(null);
      }
    },
    [api, fr, load, order.id],
  );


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

  /** Asks CJ for the carriers, the balance and the variant ids of every line. */
  const loadQuote = useCallback(async () => {
    setQuoteLoading(true);
    setQuoteError('');
    try {
      const res = (await api(`/api/admin/orders/supplier-order?id=${order.id}`, 'GET')) as SupplierQuote;
      setQuote(res);
      setLogisticName((current) => current || res?.freight?.[0]?.logisticName || '');
    } catch (e) {
      setQuoteError(e instanceof Error ? e.message : (fr ? 'Devis fournisseur indisponible.' : 'Supplier quote unavailable.'));
    } finally {
      setQuoteLoading(false);
    }
  }, [api, order.id, fr]);

  useEffect(() => {
    if (detail && !quote && !quoteLoading && !quoteError) void loadQuote();
  }, [detail, quote, quoteLoading, quoteError, loadQuote]);

  /** Clipboard write with a fallback for browsers that refuse it outside a user gesture. */
  async function copyValue(label: string, value: string) {
    const text = (value ?? '').trim();
    if (!text) {
      toast('error', fr ? 'Rien à copier sur cette ligne.' : 'Nothing to copy on this line.');
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      toast('success', fr ? `${label} copié.` : `${label} copied.`);
    } catch {
      toast('error', fr ? 'Copie impossible : sélectionnez le texte à la main.' : 'Copy failed: select the text manually.');
    }
  }

  /** Creates the supplier order; the payment is a separate, explicit decision. */
  async function placeSupplierOrder(pay: boolean) {
    if (!quote) return;
    const supplierName = quote.supplier?.name ?? 'CJ Dropshipping';
    const carrier = logisticName || quote.freight[0]?.logisticName || '';
    const ok = await confirm({
      title: pay
        ? (fr ? 'Commander et payer avec le solde ?' : 'Place the order and pay from the balance?')
        : (fr ? 'Créer la commande chez le fournisseur ?' : 'Create the order at the supplier?'),
      message: pay
        ? (fr
          ? `${supplierName} va créer la commande ${quote.contact.orderNumber} et prélever le montant sur votre solde. Transporteur : ${carrier}. Cette action engage votre argent.`
          : `${supplierName} will create order ${quote.contact.orderNumber} and charge your balance. Carrier: ${carrier}. This spends money.`)
        : (fr
          ? `${supplierName} va créer la commande ${quote.contact.orderNumber} sans la payer (transporteur : ${carrier}). Vous pourrez la régler depuis votre compte fournisseur.`
          : `${supplierName} will create order ${quote.contact.orderNumber} unpaid (carrier: ${carrier}). You can settle it from your supplier account.`),
      confirmLabel: pay ? (fr ? 'Commander et payer' : 'Place and pay') : (fr ? 'Commander sans payer' : 'Place without paying'),
      danger: pay,
    });
    if (!ok) return;
    setPlacing(true);
    try {
      const res = await api('/api/admin/orders/supplier-order', 'POST', { id: order.id, pay, logisticName });
      toast('success', fr
        ? `Commande ${res?.placed?.orderNumber ?? ''} créée chez ${supplierName}${res?.placed?.paid ? ' et payée' : ''}.`
        : `Order ${res?.placed?.orderNumber ?? ''} created at ${supplierName}${res?.placed?.paid ? ' and paid' : ''}.`);
      const warnings = Array.isArray(res?.warnings) ? res.warnings : [];
      for (const warning of warnings) toast('error', String(warning));
      await load();
      onUpdated();
      await loadQuote();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : (fr ? 'Commande fournisseur impossible.' : 'Supplier order failed.'));
    } finally {
      setPlacing(false);
    }
  }

  const shippingAddress = (detail?.order.shipping_address ?? detail?.order.billing_address ?? null) as Record<string, string | null> | null;
  const addressCountry = String(shippingAddress?.country ?? detail?.order.shipping_country ?? '').toUpperCase();
  /* Carrier chosen by the buyer: the operator must know whether the supplier order is automatic
     (supplier carrier) or has to be booked by hand (express, third-party). */
  const orderMeta = (detail?.order.metadata ?? {}) as Record<string, unknown>;
  const domainLines = (detail?.items ?? []).filter((it) => typeof it.customer_input === 'string' && it.customer_input);
  /* Commande de service ou de domaine : ni livraison, ni fournisseur, ni adresse d'expédition.
     Un bloc « Livraison 0,00 » sur un domaine laissait croire à une expédition en attente. */
  const hasPhysical = (detail?.items ?? []).some((it) => String(it.product_type ?? '') === 'physical');
  const shipCarrier = typeof orderMeta.shipping_carrier === 'string' ? orderMeta.shipping_carrier : '';
  const shipMethod = orderMeta.shipping_method === 'supplier' ? 'supplier' : orderMeta.shipping_method === 'express' ? 'express' : '';
  const addressBlock = shippingAddress
    ? [
      shippingAddress.full_name,
      shippingAddress.company,
      shippingAddress.line1,
      shippingAddress.line2,
      [shippingAddress.postal_code, shippingAddress.city].filter(Boolean).join(' '),
      shippingAddress.region,
      addressCountry,
      shippingAddress.phone ? `Tél : ${shippingAddress.phone}` : '',
      detail?.order.customer_email ? `E-mail : ${detail.order.customer_email}` : '',
      detail?.order.order_number ? `Réf. commande : ${detail.order.order_number}` : '',
    ].filter((line) => Boolean(line && String(line).trim())).join('\n')
    : '';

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
          <div className="adm-stats" style={{ gridTemplateColumns: `repeat(${hasPhysical ? 3 : 2}, minmax(0, 1fr))`, marginBottom: 16 }}>
            <div className="adm-stat" style={{ boxShadow: 'none' }}>
              <div className="adm-stat-top">{fr ? 'Total de la commande' : 'Order total'}</div>
              <strong style={{ fontSize: 23 }}>{money(detail.order.total_minor, currency)}</strong>
              <span>{detail.order.display_total_minor != null && displayCurrency !== currency ? (fr ? `Affiché en ${money(detail.order.display_total_minor, displayCurrency)}` : `Displayed as ${money(detail.order.display_total_minor, displayCurrency)}`) : (fr ? 'Devise comptable' : 'Accounting currency')}</span>
            </div>
            {hasPhysical && (
              <div className="adm-stat" style={{ boxShadow: 'none' }}>
                <div className="adm-stat-top">{fr ? 'Livraison' : 'Shipping'}</div>
                <strong style={{ fontSize: 23 }}>{money(detail.order.shipping_total_minor, currency)}</strong>
                <span>
                  {detail.order.shipping_country || (fr ? 'Aucune expédition physique' : 'No physical shipment')}
                  {shipCarrier ? ` · ${shipCarrier}` : ''}
                  {shipMethod ? (fr ? (shipMethod === 'supplier' ? ' · fournisseur' : ' · express (manuel)') : (shipMethod === 'supplier' ? ' · supplier' : ' · express (manual)')) : ''}
                </span>
              </div>
            )}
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
                        {it.customer_input ? (
                          <span className="cell-sub" style={{ fontWeight: 600, color: 'var(--adm-brand)' }}>{fr ? 'Demandé : ' : 'Requested: '}{it.customer_input}</span>
                        ) : null}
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

          {domainLines.length > 0 && (
            <div className="adm-card" style={{ marginBottom: 18 }}>
              <div className="adm-card-head">
                <div>
                  <h2>{fr ? 'Domaines à enregistrer' : 'Domains to register'}</h2>
                  <p>
                    {fr
                      ? 'Enregistrement réel chez DomainNameAPI avec les coordonnées du titulaire. Le solde revendeur est débité à chaque inscription : rien ne part sans confirmation.'
                      : 'Real registration at DomainNameAPI with the registrant’s details. The reseller balance is charged on each registration: nothing is sent without confirmation.'}
                  </p>
                </div>
                <a className="btn btn-sm btn-outline" href="https://dm.domainnameapi.com" target="_blank" rel="noreferrer">
                  {fr ? 'Ouvrir le panneau DNA' : 'Open DNA panel'}
                </a>
              </div>
              <div className="adm-card-section">
                {domainError && <Alert kind="error">{domainError}</Alert>}
                {domainNotice && <Alert kind={domainNoticeKind}>{domainNotice}</Alert>}
                {domainLines.map((it) => {
                  const value = String(it.customer_input);
                  const tld = `.${value.split('.').pop() ?? ''}`;
                  const reg = (detail?.registrations ?? []).find((r) => r.order_item_id === it.id) ?? null;
                  const state = String(reg?.state ?? '');
                  const dnaStatus = String(reg?.dna_status ?? '');
                  const pendingAttention = Boolean(reg) && dnaStatus !== 'Active';
                  return (
                    <div key={it.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--adm-line)' }}>
                      <code style={{ fontSize: 13.5, fontWeight: 600 }}>{value}</code>
                      <Chip>{tld}</Chip>
                      {state === 'registered' && <Chip tone="ok">{dnaStatus || (fr ? 'enregistré' : 'registered')}</Chip>}
                      {state === 'failed' && <Chip tone="danger">{fr ? 'échec' : 'failed'}</Chip>}
                      {state === 'pending' && <Chip>{fr ? 'envoi…' : 'sending…'}</Chip>}
                      {state === 'test' && <Chip tone="info">{fr ? 'commande de test' : 'test order'}</Chip>}
                      {reg?.expires_at ? (
                        <span className="cell-sub">{fr ? 'expire le ' : 'expires '}{fmtDate(reg.expires_at)}</span>
                      ) : null}
                      {reg?.error_message ? <span className="cell-sub">{String(reg.error_message)}</span> : null}
                      {pendingAttention && !reg?.error_message ? (
                        <span className="cell-sub">
                          {fr ? 'En attente chez DNA, vérifiez les documents ou l’e-mail de validation.' : 'Waiting at DNA, check documents or the verification e-mail.'}
                        </span>
                      ) : null}
                      <span className="cell-sub" style={{ marginLeft: 'auto' }}>{money(it.line_total_minor, it.currency || currency)}</span>
                      {state === 'registered' ? (
                        <Btn size="sm" variant="secondary" loading={domainBusy === it.id} onClick={() => void refreshDomain(it.id)}>
                          {fr ? 'Rafraîchir' : 'Refresh'}
                        </Btn>
                      ) : state === 'test' ? (
                        <span className="cell-sub" style={{ maxWidth: 280 }}>
                          {fr
                            ? 'Aucun enregistrement réel : la commande a été payée avec la clé Stripe de test. Rien à faire ici.'
                            : 'No real registration: the order was paid with the Stripe test key. Nothing to do here.'}
                        </span>
                      ) : (
                        <Btn
                          size="sm"
                          variant="primary"
                          icon={<ShieldCheck size={13} />}
                          loading={domainBusy === it.id}
                          onClick={() => void registerDomain(it.id, value)}
                        >
                          {fr ? 'Enregistrer chez DNA' : 'Register at DNA'}
                        </Btn>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {hasPhysical && (
            <div className="adm-section-title"><h3>{fr ? 'Adresse de livraison' : 'Shipping address'}</h3></div>
          )}
          {hasPhysical && (shippingAddress ? (
            <div
              style={{
                display: 'flex',
                gap: 18,
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                border: '1px solid var(--adm-line, #e5e7ef)',
                borderRadius: 12,
                padding: 14,
                marginBottom: 12,
              }}
            >
              <address style={{ fontStyle: 'normal', fontSize: 13, lineHeight: 1.6, minWidth: 220 }}>
                <strong style={{ fontSize: 14 }}>{shippingAddress.full_name || (fr ? 'Nom à compléter' : 'Name to complete')}</strong>
                {shippingAddress.company ? <div>{shippingAddress.company}</div> : null}
                <div>{shippingAddress.line1 || (fr ? 'Adresse à compléter' : 'Address to complete')}</div>
                {shippingAddress.line2 ? <div>{shippingAddress.line2}</div> : null}
                <div>{[shippingAddress.postal_code, shippingAddress.city].filter(Boolean).join(' ')}</div>
                <div>{[shippingAddress.region, addressCountry].filter(Boolean).join(' · ')}</div>
                {shippingAddress.phone ? <div>{fr ? 'Tél.' : 'Phone'} : {shippingAddress.phone}</div> : null}
                {detail.order.customer_email ? <div>{detail.order.customer_email}</div> : null}
              </address>
              <div style={{ display: 'grid', gap: 8, minWidth: 250 }}>
                <Btn variant="primary" size="sm" icon={<Copy size={14} aria-hidden="true" />} onClick={() => void copyValue(fr ? 'Adresse complète' : 'Full address', addressBlock)}>
                  {fr ? 'Copier l’adresse complète' : 'Copy the full address'}
                </Btn>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Btn variant="secondary" size="sm" icon={<Phone size={14} aria-hidden="true" />} disabled={!shippingAddress.phone} onClick={() => void copyValue(fr ? 'Téléphone' : 'Phone', String(shippingAddress.phone ?? ''))}>
                    {fr ? 'Téléphone' : 'Phone'}
                  </Btn>
                  <Btn variant="secondary" size="sm" icon={<Mail size={14} aria-hidden="true" />} disabled={!detail.order.customer_email} onClick={() => void copyValue('E-mail', String(detail.order.customer_email ?? ''))}>
                    E-mail
                  </Btn>
                  <Btn variant="secondary" size="sm" icon={<Copy size={14} aria-hidden="true" />} onClick={() => void copyValue(fr ? 'Nom et adresse' : 'Name and address', [shippingAddress.full_name, shippingAddress.line1, shippingAddress.line2, [shippingAddress.postal_code, shippingAddress.city].filter(Boolean).join(' '), shippingAddress.region, addressCountry].filter(Boolean).join('\n'))}>
                    {fr ? 'Adresse seule' : 'Address only'}
                  </Btn>
                </div>
                <span className="modal-note" style={{ margin: 0 }}>
                  {fr
                    ? 'Format prêt à coller dans le formulaire de commande CJ Dropshipping ou AliExpress.'
                    : 'Paste-ready for the CJ Dropshipping or AliExpress order form.'}
                </span>
              </div>
            </div>
          ) : (
            <Alert kind="warn">
              {fr
                ? 'Aucune adresse n’a été enregistrée sur cette commande : le client a payé sans adresse de livraison exploitable. Contactez-le avant d’expédier.'
                : 'No address was stored on this order: the customer paid without a usable shipping address. Contact them before shipping.'}
            </Alert>
          ))}

          {hasPhysical && (
            <div className="adm-section-title"><h3>{fr ? 'Commande fournisseur' : 'Supplier order'}</h3></div>
          )}
          {hasPhysical && quoteLoading && !quote && (
            <p style={{ color: 'var(--adm-ink-3)', fontSize: 13, marginTop: 0 }}>
              {fr ? 'Vérification du solde, des transporteurs et des références CJ…' : 'Checking the balance, carriers and CJ references…'}
            </p>
          )}
          {hasPhysical && quoteError && <Alert kind="error">{quoteError}</Alert>}
          {hasPhysical && quote && (
            <>
              <div className="adm-kv-list" style={{ marginBottom: 10 }}>
                <span>
                  <b>{fr ? 'Fournisseur' : 'Supplier'}</b>
                  {quote.supplier ? `${quote.supplier.name} (${String(quote.supplier.adapter).toUpperCase()})` : (fr ? 'Aucun fournisseur actif' : 'No active supplier')}
                </span>
                <span>
                  <b>{fr ? 'Solde' : 'Balance'}</b>
                  {quote.balance ? money(Math.round(quote.balance.amount * 100), quote.balance.currency) : (fr ? 'indisponible' : 'unavailable')}
                </span>
                <span>
                  <b>{fr ? 'Coût articles' : 'Items cost'}</b>
                  {money(quote.estimated.itemsMinor, quote.estimated.currency)}
                </span>
                <span>
                  <b>{fr ? 'Transport' : 'Freight'}</b>
                  {quote.freight.length
                    ? `${quote.freight[0].logisticName} · ${money(Math.round(quote.freight[0].price * 100), 'USD')}`
                    : (fr ? 'aucun transporteur' : 'no carrier')}
                </span>
              </div>

              {quote.warnings.map((warning) => <Alert key={warning} kind="warn">{warning}</Alert>)}

              <div className="adm-table-wrap" style={{ boxShadow: 'none', marginBottom: 10 }}>
                <table className="adm-table adm-table-compact" style={{ minWidth: 520 }}>
                  <thead>
                    <tr>
                      <th>{fr ? 'Article' : 'Item'}</th>
                      <th>{fr ? 'Référence fournisseur' : 'Supplier reference'}</th>
                      <th className="cell-num">{fr ? 'Qté' : 'Qty'}</th>
                      <th>{fr ? 'État' : 'State'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quote.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <span className="cell-main">{item.title}</span>
                          {item.customerInput ? (
                            <div className="cell-sub" style={{ fontWeight: 600 }}>{item.customerInput}</div>
                          ) : null}
                          {item.productUrl ? (
                            <a href={item.productUrl} target="_blank" rel="noreferrer" className="cell-sub" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                              {fr ? 'Fiche fournisseur' : 'Supplier page'}
                            </a>
                          ) : null}
                        </td>
                        <td>
                          <code style={{ fontSize: 11.5 }}>{item.sku || '—'}</code>
                          {item.vid ? <div className="cell-sub"><code style={{ fontSize: 11 }}>{item.vid}</code></div> : null}
                        </td>
                        <td className="cell-num">{item.quantity}</td>
                        <td>
                          <Chip tone={item.resolved ? (item.vid ? 'ok' : 'warn') : 'danger'}>
                            {item.resolved ? (item.vid ? 'CJ' : (fr ? 'SKU seul' : 'SKU only')) : (fr ? 'introuvable' : 'not found')}
                          </Chip>
                          {item.note ? <div className="cell-sub">{item.note}</div> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {quote.freight.length > 1 && (
                <div className="field" style={{ maxWidth: 380, marginBottom: 10 }}>
                  <label htmlFor="od-logistic">{fr ? 'Transporteur' : 'Carrier'}</label>
                  <select id="od-logistic" className="select" value={logisticName} onChange={(e) => setLogisticName(e.target.value)}>
                    {quote.freight.map((option) => (
                      <option key={option.logisticName} value={option.logisticName}>
                        {`${option.logisticName} · ${money(Math.round(option.price * 100), 'USD')}${option.aging ? ` · ${option.aging}` : ''}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <Btn variant="secondary" size="sm" icon={<Package size={14} aria-hidden="true" />} loading={placing} disabled={!quote.apiReady} onClick={() => void placeSupplierOrder(false)}>
                  {fr ? 'Commander sans payer' : 'Place without paying'}
                </Btn>
                <Btn variant="primary" size="sm" icon={<Wallet size={14} aria-hidden="true" />} loading={placing} disabled={!quote.apiReady || !quote.balance} onClick={() => void placeSupplierOrder(true)}>
                  {fr ? 'Commander et payer avec le solde' : 'Place and pay from the balance'}
                </Btn>
                <Btn variant="ghost" size="sm" icon={<Truck size={14} aria-hidden="true" />} loading={quoteLoading} onClick={() => void loadQuote()}>
                  {fr ? 'Actualiser le devis' : 'Refresh quote'}
                </Btn>
              </div>
              <p className="modal-note" style={{ marginTop: 0 }}>
                {fr
                  ? 'La commande automatique n’est proposée que si un solde et un transporteur existent. La méthode manuelle reste disponible : copiez l’adresse, puis passez la commande vous-même.'
                  : 'Automatic ordering is only offered when a balance and a carrier exist. The manual route stays available: copy the address, then place the order yourself.'}
              </p>
            </>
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
