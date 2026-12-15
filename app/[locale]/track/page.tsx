'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Search, Truck } from 'lucide-react';
import { useStore } from '../../../components/shop/store-provider';
import { formatMinor, formatDate } from '../../../lib/format';

interface TrackData {
  order: {
    id: string;
    order_number: string;
    status: string;
    payment_status: string;
    fulfillment_status: string;
    currency: string;
    total_minor: number;
    created_at: string;
    shipping_country: string | null;
  };
  items: Array<{ title: string; quantity: number; total_minor: number | null; type: string | null }>;
  events: Array<{ type: string; message: string | null; created_at: string }>;
  shipments: Array<{ status: string; tracking_number: string | null; tracking_url: string | null }>;
  downloads: Array<{ token: string; title: string; expires_at: string | null }>;
}

export default function TrackPage() {
  const store = useStore();
  const locale = store.locale;
  const [orderNumber, setOrderNumber] = useState('');
  const [email, setEmail] = useState('');
  const [data, setData] = useState<TrackData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setData(null);
    try {
      const res = await fetch('/api/orders/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber, email, locale }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(String(body.error || 'Error'));
      } else {
        setData(body.order as TrackData);
      }
    } catch {
      setError(locale === 'fr' ? 'Connexion impossible.' : 'Connection failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container">
      <div className="page-head">
        <p className="eyebrow">Suivi</p>
        <h1 className="display">{locale === 'fr' ? 'Suivi de commande' : 'Order tracking'}</h1>
        <p className="lede">{locale === 'fr' ? 'Renseignez votre numéro de commande et l’adresse e-mail utilisée au paiement.' : 'Enter your order number and the email used at checkout.'}</p>
      </div>
      <div className="cart-layout">
        <form className="panel" onSubmit={submit}>
          <div className="field">
            <label htmlFor="tr-number">Numéro de commande</label>
            <input id="tr-number" className="input" placeholder="AV-20261215-00001" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value.toUpperCase())} required />
          </div>
          <div className="field">
            <label htmlFor="tr-email">Adresse e-mail</label>
            <input id="tr-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <button className="btn btn-primary" disabled={busy}>{busy ? '…' : <><Search size={16} /> {locale === 'fr' ? 'Suivre ma commande' : 'Track my order'}</>}</button>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
        </form>

        <aside>
          {data && (
            <section className="panel">
              <h2>{data.order.order_number}</h2>
              <dl className="kv">
                <dt>Paiement</dt><dd>{data.order.payment_status}</dd>
                <dt>Statut</dt><dd>{data.order.status}</dd>
                <dt>Préparation</dt><dd>{data.order.fulfillment_status}</dd>
                <dt>Total</dt><dd>{formatMinor(data.order.total_minor, data.order.currency, locale)}</dd>
                <dt>Date</dt><dd>{formatDate(data.order.created_at, locale, true)}</dd>
              </dl>
              {data.items.length > 0 && (
                <div className="table-wrap">
                  <table className="data-table">
                    <tbody>
                      {data.items.map((i, idx) => (
                        <tr key={idx}><td>{i.title}</td><td>× {i.quantity}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {data.downloads.length > 0 && (
                <div>
                  <strong>Téléchargements</strong>
                  {data.downloads.map((d) => (
                    <div key={d.token} className="download-row">
                      <span>{d.title}</span>
                      <a className="btn btn-sm btn-primary" href={`/api/download/${d.token}?locale=${locale}`}>Télécharger</a>
                    </div>
                  ))}
                </div>
              )}
              {data.shipments.length > 0 && (
                <div>
                  <strong><Truck size={15} style={{ display: 'inline', verticalAlign: '-2px' }} /> Expéditions</strong>
                  {data.shipments.map((s, i) => (
                    <div key={i} className="download-row">
                      <span>{s.status}{s.tracking_number ? ` · ${s.tracking_number}` : ''}</span>
                      {s.tracking_url && <a className="btn btn-sm btn-outline" href={s.tracking_url} target="_blank" rel="noopener noreferrer">Suivre</a>}
                    </div>
                  ))}
                </div>
              )}
              <Link href={`/${locale}`} className="btn btn-ghost btn-sm">Accueil</Link>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
