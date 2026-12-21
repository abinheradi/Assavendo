'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, Download, Package, Truck } from 'lucide-react';
import { useStore } from '../../../../components/shop/store-provider';
import { formatMinor, formatDate } from '../../../../lib/format';

interface SessionOrder {
  order: {
    orderNumber: string;
    status: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    currency: string;
    totalMinor: number;
    createdAt: string;
    email: string | null;
  };
  items: Array<{ title: string; quantity: number; totalMinor: number | null; type: string | null; currency: string | null; customerInput?: string | null }>;
  events: Array<{ type: string; created_at: string }>;
  issue?: { kind: string; domain: string | null; status: string; resolvable: boolean } | null;
  downloads: Array<{ token: string; title: string; expiresAt: string | null; maxDownloads: number | null; downloadCount: number }>;
  shipments: Array<{ status: string; tracking_number: string | null; tracking_url: string | null }>;
  sessionStatus?: string | null;
}

const STATUS_LABELS: Record<string, { fr: string; en: string }> = {
  pending: { fr: 'en attente', en: 'pending' },
  paid: { fr: 'payé', en: 'paid' },
  processing: { fr: 'en préparation', en: 'processing' },
  shipped: { fr: 'expédiée', en: 'shipped' },
  delivered: { fr: 'livrée', en: 'delivered' },
  cancelled: { fr: 'annulée', en: 'cancelled' },
  refunded: { fr: 'remboursée', en: 'refunded' },
  partially_refunded: { fr: 'partiellement remboursée', en: 'partially refunded' },
  failed: { fr: 'échoué', en: 'failed' },
  unfulfilled: { fr: 'à préparer', en: 'unfulfilled' },
  fulfilled: { fr: 'préparée', en: 'fulfilled' },
};

/* Le journal est traduit, jamais recopié : un client lit « Paiement confirmé », pas
   « Payment confirmed by Stripe webhook » ni un message du registraire. */
const EVENT_COPY: Record<string, { fr: string; en: string }> = {
  created: { fr: 'Commande créée, en attente du paiement.', en: 'Order created, awaiting payment.' },
  checkout_consent: { fr: 'Conditions de vente acceptées.', en: 'Terms of sale accepted.' },
  paid: { fr: 'Paiement confirmé.', en: 'Payment confirmed.' },
  payment_received: { fr: 'Paiement reçu.', en: 'Payment received.' },
  email_sent: { fr: 'Confirmation envoyée par e-mail.', en: 'Confirmation e-mail sent.' },
  email_skipped: { fr: 'Confirmation par e-mail non envoyée : service e-mail non configuré.', en: 'Confirmation e-mail not sent: e-mail service not configured.' },
  domain_registered: { fr: 'Nom de domaine enregistré à votre nom.', en: 'Domain name registered in your name.' },
  domain_registration_pending: { fr: 'Enregistrement du domaine en cours.', en: 'Domain registration in progress.' },
  domain_registration_failed: { fr: 'Vérification technique en cours sur votre commande.', en: 'A technical check is running on your order.' },
  customer_resolution_requested: { fr: 'Votre demande a été transmise à notre équipe.', en: 'Your request reached our team.' },
  refunded: { fr: 'Remboursement effectué.', en: 'Refund issued.' },
  cancelled: { fr: 'Commande annulée.', en: 'Order cancelled.' },
};

export default function OrderPage() {
  const store = useStore();
  const locale = store.locale;
  const [data, setData] = useState<SessionOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [resolving, setResolving] = useState(false);
  const [resolved, setResolved] = useState(false);

  const sessionId = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('session_id') || '';
  }, []);

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    const load = async () => {
      if (!sessionId) {
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(`/api/orders/session?session_id=${encodeURIComponent(sessionId)}`, { cache: 'no-store' });
        const body = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          if (attempts < 5) { attempts += 1; setTimeout(load, 2000); return; }
          setError(body.error || 'Unavailable');
          setLoading(false);
          return;
        }
        setData(body as SessionOrder);
        setLoading(false);
        // Keep polling while the webhook has not yet marked the order paid.
        if (body.sessionStatus === 'paid' && body.order?.paymentStatus !== 'paid' && attempts < 10) {
          attempts += 1;
          setTimeout(load, 2500);
        }
        if (body.sessionStatus !== 'paid' && attempts < 10) {
          attempts += 1;
          setTimeout(load, 3000);
        }
      } catch {
        if (attempts < 5) { attempts += 1; setTimeout(load, 2500); return; }
        setError('Network error');
        setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [sessionId]);

  if (loading) {
    return (
      <div className="container">
        <div className="order-hero"><h1 className="display">Chargement…</h1></div>
        <div className="skeleton" style={{ height: 260, marginBottom: 64 }} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="container">
        <div className="order-hero">
          <h1 className="display">Commande introuvable</h1>
          <p className="lede">Retrouvez votre commande avec votre numéro et votre e-mail dans le suivi.</p>
          <Link href={`/${locale}/track`} className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>Suivi de commande <ArrowRight size={16} /></Link>
        </div>
      </div>
    );
  }

  const paid = data.order.paymentStatus === 'paid';
  const locale_ = locale as 'fr' | 'en';
  const label = (value: string) => STATUS_LABELS[value]?.[locale_] ?? value;
  const hasDigital = data.items.some((item) => String(item.type ?? '').startsWith('digital'));
  /* Livraison : uniquement s'il y a vraiment quelque chose à livrer. Un domaine ou un fichier
     n'a pas de colis — afficher « nous préparons votre colis » sur une commande de domaine était
     une promesse fausse. */
  const hasPhysical = data.items.some((item) => String(item.type ?? '') === 'physical');
  const showDelivery = hasPhysical && data.shipments.length === 0;
  const eventCopy = (type: string) => EVENT_COPY[type]?.[locale_] ?? null;
  const issue = data.issue && data.issue.resolvable && !resolved ? data.issue : null;

  const requestResolution = async () => {
    setResolving(true);
    try {
      const res = await fetch('/api/orders/session/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sessionId }),
      });
      if (res.ok) setResolved(true);
    } catch {
      /* silencieux : le client ne doit pas voir une erreur réseau s'ajouter à la sienne */
    } finally {
      setResolving(false);
    }
  };
  /* Never claim an e-mail was sent unless the order history says it was. */
  const emailEvent = data.events.find((e) => e.type === 'email_sent' || e.type === 'email_skipped');
  const emailClaim = emailEvent?.type === 'email_sent'
    ? (data.order.email ? (locale_ === 'fr' ? `Confirmation envoyée à ${data.order.email}` : `Confirmation sent to ${data.order.email}`) : '')
    : emailEvent?.type === 'email_skipped'
      ? (locale_ === 'fr' ? 'Confirmation par e-mail non envoyée : service e-mail non configuré.' : 'Confirmation e-mail not sent: e-mail service is not configured.')
      : '';
  return (
    <div className="container">
      <div className="order-hero">
        <span className="badge badge-success" style={{ alignSelf: 'flex-start' }}><CheckCircle2 size={13} /> {paid ? 'Paiement confirmé' : 'Commande enregistrée'}</span>
        <h1 className="display">{paid ? 'Merci pour votre commande.' : 'Commande enregistrée.'}</h1>
        <p className="lede">
          {locale_ === 'fr' ? 'Numéro' : 'Number'} <strong>{data.order.orderNumber}</strong>{emailClaim ? ` · ${emailClaim}` : ''}
        </p>
        {!paid && data.sessionStatus === 'paid' && (
          <div className="alert alert-info" style={{ maxWidth: 620 }}>
            <Clock size={17} />
            <span>
              {locale_ === 'fr'
                ? 'Paiement reçu. Nous finalisons l’enregistrement de la commande — actualisez dans quelques secondes.'
                : 'Payment received. We are finalising the order record — refresh in a few seconds.'}
            </span>
          </div>
        )}
        {!paid && data.sessionStatus !== 'paid' && (
          <div className="alert alert-info" style={{ maxWidth: 620 }}>
            <Clock size={17} />
            <span>
              {locale_ === 'fr'
                ? 'En attente de la confirmation du paiement par le prestataire. Cette page se met à jour automatiquement.'
                : 'Waiting for the payment provider to confirm. This page updates automatically.'}
            </span>
          </div>
        )}
      </div>

      {issue && (
        <div className="alert alert-warning" style={{ maxWidth: 720, marginBottom: 24, alignItems: 'flex-start' }}>
          <span>
            {locale_ === 'fr'
              ? 'Une vérification technique est nécessaire sur votre commande. Vous n’avez rien à refaire : notre équipe est prévenue et s’en occupe.'
              : 'A technical check is needed on your order. You have nothing to redo: our team has been notified and is handling it.'}
          </span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void requestResolution()} disabled={resolving} style={{ marginLeft: 'auto' }}>
            {resolving
              ? (locale_ === 'fr' ? 'Envoi…' : 'Sending…')
              : (locale_ === 'fr' ? 'Résoudre ce problème' : 'Resolve this issue')}
          </button>
        </div>
      )}
      {resolved && (
        <div className="alert alert-info" style={{ maxWidth: 720, marginBottom: 24 }}>
          {locale_ === 'fr'
            ? 'C’est transmis. Notre équipe débloque votre commande et vous écrit dès que c’est réglé.'
            : 'Sent. Our team is unblocking your order and will write to you once resolved.'}
        </div>
      )}

      <div className="order-grid">
        <div>
          <section className="panel">
            <h2>Articles</h2>
            <div className="table-wrap">
              <table className="data-table">
                <tbody>
                  {data.items.map((item, i) => (
                    <tr key={i}>
                      <td>
                        <strong>{item.title}</strong>
                        {item.customerInput && (
                          <div className="muted" style={{ fontSize: '0.82rem' }}>{item.customerInput}</div>
                        )}
                      </td>
                      <td>× {item.quantity}</td>
                      <td style={{ textAlign: 'right' }}>{formatMinor(item.totalMinor ?? 0, item.currency || data.order.currency, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="summary-row total">
              <span>Total</span>
              <strong>{formatMinor(data.order.totalMinor, data.order.currency, locale)}</strong>
            </div>
          </section>

          {hasDigital && (
          <section className="panel">
            <h2><Download size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> Téléchargements</h2>
            {data.downloads.length === 0 ? (
              <p className="muted">{locale_ === 'fr' ? 'Les téléchargements apparaissent ici dès que le paiement est confirmé.' : 'Downloads appear here as soon as the payment is confirmed.'}</p>
            ) : (
              data.downloads.map((d) => (
                <div key={d.token} className="download-row">
                  <div>
                    <strong>{d.title}</strong>
                    <div className="download-meta">
                      {d.expiresAt ? `Valable jusqu’au ${formatDate(d.expiresAt, locale)} · ` : ''}
                      {d.maxDownloads !== null ? `${Math.max(0, d.maxDownloads - d.downloadCount)} téléchargement(s) restant(s)` : 'Téléchargements illimités'}
                    </div>
                  </div>
                  <a className="btn btn-sm btn-primary" href={`/api/download/${d.token}?locale=${locale}`}>Télécharger</a>
                </div>
              ))
            )}
          </section>
          )}
        </div>

        <aside>
          <section className="panel">
            <h2>Statut</h2>
            <dl className="kv">
              <dt>{locale_ === 'fr' ? 'Commande' : 'Order'}</dt><dd>{label(data.order.status)}</dd>
              <dt>{locale_ === 'fr' ? 'Paiement' : 'Payment'}</dt><dd>{label(data.order.paymentStatus)}</dd>
              {hasPhysical && (<><dt>{locale_ === 'fr' ? 'Préparation' : 'Fulfilment'}</dt><dd>{label(data.order.fulfillmentStatus)}</dd></>)}
              <dt>Date</dt><dd>{formatDate(data.order.createdAt, locale, true)}</dd>
            </dl>
          </section>

          {showDelivery && (
            <section className="panel">
              <h2><Package size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> {locale_ === 'fr' ? 'Livraison' : 'Delivery'}</h2>
              <p className="muted">
                {paid
                  ? (locale_ === 'fr' ? 'Nous préparons votre colis. Vous recevrez le numéro de suivi dès l’expédition.' : 'We are preparing your parcel. You will receive the tracking number once it ships.')
                  : (locale_ === 'fr' ? 'La préparation démarre dès la confirmation du paiement.' : 'Preparation starts once the payment is confirmed.')}
              </p>
            </section>
          )}

          {data.shipments.length > 0 && (
            <section className="panel">
              <h2><Truck size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> Expéditions</h2>
              {data.shipments.map((s, i) => (
                <div key={i} className="download-row">
                  <div>
                    <strong>{s.status}</strong>
                    {s.tracking_number && <div className="download-meta">Suivi : {s.tracking_number}</div>}
                  </div>
                  {s.tracking_url && <a className="btn btn-sm btn-outline" href={s.tracking_url} target="_blank" rel="noopener noreferrer">Suivre</a>}
                </div>
              ))}
            </section>
          )}

          {data.events.length > 0 && (
            <section className="panel">
              <h2>Historique</h2>
              <div className="timeline">
                {data.events.map((e, i) => (
                  <div key={i} className="timeline-item">
                    <span className="timeline-dot" />
                    <div className="timeline-body">
                      <strong>{eventCopy(e.type) ?? ''}</strong>
                      <time>{formatDate(e.created_at, locale, true)}</time>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="panel">
            <Link href={`/${locale}/shop`} className="btn btn-outline btn-block">Continuer mes achats</Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
