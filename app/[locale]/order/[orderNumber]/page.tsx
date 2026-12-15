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
  items: Array<{ title: string; quantity: number; totalMinor: number | null; type: string | null; currency: string | null }>;
  events: Array<{ type: string; message: string | null; created_at: string }>;
  downloads: Array<{ token: string; title: string; expiresAt: string | null; maxDownloads: number | null; downloadCount: number }>;
  shipments: Array<{ status: string; tracking_number: string | null; tracking_url: string | null }>;
}

export default function OrderPage() {
  const store = useStore();
  const locale = store.locale;
  const [data, setData] = useState<SessionOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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
  return (
    <div className="container">
      <div className="order-hero">
        <span className="badge badge-success" style={{ alignSelf: 'flex-start' }}><CheckCircle2 size={13} /> {paid ? 'Paiement confirmé' : 'Commande enregistrée'}</span>
        <h1 className="display">{paid ? 'Merci pour votre commande.' : 'Commande enregistrée.'}</h1>
        <p className="lede">
          Numéro <strong>{data.order.orderNumber}</strong> · {data.order.email ? `Confirmation envoyée à ${data.order.email}` : ''}
        </p>
        {!paid && (
          <div className="alert alert-info" style={{ maxWidth: 620 }}>
            <Clock size={17} />
            <span>La confirmation du paiement arrive dans quelques instants. Cette page se met à jour automatiquement.</span>
          </div>
        )}
      </div>

      <div className="order-grid">
        <div>
          <section className="panel">
            <h2>Articles</h2>
            <div className="table-wrap">
              <table className="data-table">
                <tbody>
                  {data.items.map((item, i) => (
                    <tr key={i}>
                      <td><strong>{item.title}</strong></td>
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

          <section className="panel">
            <h2><Download size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> Téléchargements</h2>
            {data.downloads.length === 0 ? (
              <p className="muted">Les téléchargements apparaissent ici dès que le paiement est confirmé.</p>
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
        </div>

        <aside>
          <section className="panel">
            <h2>Statut</h2>
            <dl className="kv">
              <dt>Commande</dt><dd>{data.order.status}</dd>
              <dt>Paiement</dt><dd>{data.order.paymentStatus}</dd>
              <dt>Préparation</dt><dd>{data.order.fulfillmentStatus}</dd>
              <dt>Date</dt><dd>{formatDate(data.order.createdAt, locale, true)}</dd>
            </dl>
          </section>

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
                      <strong>{e.type}</strong>
                      {e.message && <div>{e.message}</div>}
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
