'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Download, Globe2, Search, Truck } from 'lucide-react';
import { useStore } from '../../../components/shop/store-provider';
import { formatMinor, formatDate } from '../../../lib/format';
import {
  fulfillmentStatusLabel,
  orderStatusLabel,
  paymentStatusLabel,
  publicEventLabel,
  publicEvents,
} from '../../../lib/orders/labels';
import type { Locale } from '../../../lib/i18n';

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
  events: Array<{ type: string; created_at: string }>;
  domains: Array<{ domain: string; state: string; expires_at: string | null; resolvable: boolean }>;
  shipments: Array<{ status: string; tracking_number: string | null; tracking_url: string | null }>;
  downloads: Array<{ token: string; title: string; expires_at: string | null }>;
}

const COPY = {
  fr: {
    eyebrow: 'Suivi',
    title: 'Suivi de commande',
    lede: 'Renseignez votre numéro de commande et l’adresse e-mail utilisée au paiement.',
    orderNumber: 'Numéro de commande',
    email: 'Adresse e-mail',
    submit: 'Suivre ma commande',
    payment: 'Paiement',
    status: 'Statut',
    fulfilment: 'Préparation',
    total: 'Total',
    date: 'Date',
    items: 'Articles',
    history: 'Historique',
    downloads: 'Téléchargements',
    download: 'Télécharger',
    domains: 'Domaines',
    domainRegistered: 'Enregistré',
    domainPending: 'En cours d’enregistrement',
    domainFailed: 'Vérification en cours — notre équipe est prévenue et vous écrit.',
    resolve: 'Suivre la résolution',
    shipments: 'Expéditions',
    track: 'Suivre',
    home: 'Accueil',
    account: 'Retrouver toutes mes commandes',
    notFound: 'Aucune commande ne correspond à ces informations.',
  },
  en: {
    eyebrow: 'Tracking',
    title: 'Order tracking',
    lede: 'Enter your order number and the e-mail address used at checkout.',
    orderNumber: 'Order number',
    email: 'E-mail address',
    submit: 'Track my order',
    payment: 'Payment',
    status: 'Status',
    fulfilment: 'Fulfilment',
    total: 'Total',
    date: 'Date',
    items: 'Items',
    history: 'History',
    downloads: 'Downloads',
    download: 'Download',
    domains: 'Domains',
    domainRegistered: 'Registered',
    domainPending: 'Registration in progress',
    domainFailed: 'A technical check is running — our team has been notified and will e-mail you.',
    resolve: 'Follow the resolution',
    shipments: 'Shipments',
    track: 'Track',
    home: 'Home',
    account: 'See all my orders',
    notFound: 'No order matches these details.',
  },
} as const;

export default function TrackPage() {
  const store = useStore();
  const locale = store.locale as Locale;
  const t = COPY[locale];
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
        setError(res.status === 404 ? t.notFound : String(body.error || (locale === 'fr' ? 'Recherche impossible.' : 'Lookup failed.')));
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
        <p className="eyebrow">{t.eyebrow}</p>
        <h1 className="display">{t.title}</h1>
        <p className="lede">{t.lede}</p>
      </div>
      <div className="cart-layout">
        <form className="panel" onSubmit={submit}>
          <div className="field">
            <label htmlFor="tr-number">{t.orderNumber}</label>
            <input id="tr-number" className="input" placeholder="AV-20261215-00001" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value.toUpperCase())} required />
          </div>
          <div className="field">
            <label htmlFor="tr-email">{t.email}</label>
            <input id="tr-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <button className="btn btn-primary" disabled={busy}>{busy ? '…' : <><Search size={16} /> {t.submit}</>}</button>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
        </form>

        <aside>
          {data && (
            <section className="panel">
              <h2>{data.order.order_number}</h2>
              <dl className="kv">
                <dt>{t.payment}</dt><dd>{paymentStatusLabel(data.order.payment_status, locale)}</dd>
                <dt>{t.status}</dt><dd>{orderStatusLabel(data.order.status, locale)}</dd>
                <dt>{t.fulfilment}</dt><dd>{fulfillmentStatusLabel(data.order.fulfillment_status, locale)}</dd>
                <dt>{t.total}</dt><dd>{formatMinor(data.order.total_minor, data.order.currency, locale)}</dd>
                <dt>{t.date}</dt><dd>{formatDate(data.order.created_at, locale, true)}</dd>
              </dl>

              {data.items.length > 0 && (
                <>
                  <h3 style={{ fontSize: '0.95rem', marginTop: 14 }}>{t.items}</h3>
                  <div className="table-wrap">
                    <table className="data-table">
                      <tbody>
                        {data.items.map((i, idx) => (
                          <tr key={idx}><td>{i.title}</td><td>× {i.quantity}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {/* Un domaine payé doit se voir sur le suivi : c'est la ligne que le client
                  cherche en premier, et un domaine en échec ne doit pas rester invisible. */}
              {(data.domains ?? []).length > 0 && (
                <>
                  <h3 style={{ fontSize: '0.95rem', marginTop: 14 }}>
                    <Globe2 size={15} style={{ display: 'inline', verticalAlign: '-2px' }} /> {t.domains}
                  </h3>
                  {data.domains.map((d) => (
                    <div key={d.domain} className="download-row">
                      <span>
                        <strong>{d.domain}</strong>
                        <br />
                        <span className="muted" style={{ fontSize: '0.82rem' }}>
                          {d.state === 'registered'
                            ? `${t.domainRegistered}${d.expires_at ? ` · ${formatDate(d.expires_at, locale)}` : ''}`
                            : d.state === 'failed' ? t.domainFailed : t.domainPending}
                        </span>
                      </span>
                      {d.resolvable && (
                        <Link className="btn btn-sm btn-outline" href={`/${locale}/contact`}>{t.resolve}</Link>
                      )}
                    </div>
                  ))}
                </>
              )}

              {data.downloads.length > 0 && (
                <>
                  <h3 style={{ fontSize: '0.95rem', marginTop: 14 }}>
                    <Download size={15} style={{ display: 'inline', verticalAlign: '-2px' }} /> {t.downloads}
                  </h3>
                  {data.downloads.map((d) => (
                    <div key={d.token} className="download-row">
                      <span>{d.title}</span>
                      <a className="btn btn-sm btn-primary" href={`/api/download/${d.token}?locale=${locale}`}>{t.download}</a>
                    </div>
                  ))}
                </>
              )}

              {data.shipments.length > 0 && (
                <>
                  <h3 style={{ fontSize: '0.95rem', marginTop: 14 }}>
                    <Truck size={15} style={{ display: 'inline', verticalAlign: '-2px' }} /> {t.shipments}
                  </h3>
                  {data.shipments.map((s, i) => (
                    <div key={i} className="download-row">
                      <span>{s.status}{s.tracking_number ? ` · ${s.tracking_number}` : ''}</span>
                      {s.tracking_url && <a className="btn btn-sm btn-outline" href={s.tracking_url} target="_blank" rel="noopener noreferrer">{t.track}</a>}
                    </div>
                  ))}
                </>
              )}

              {/* Le journal est filtré et traduit : aucun message interne, aucune donnée
                  d'infrastructure. La page de suivi est accessible au client ; le client
                  doit y lire une histoire, pas un journal technique. */}
              {publicEvents(data.events ?? []).length > 0 && (
                <>
                  <h3 style={{ fontSize: '0.95rem', marginTop: 14 }}>{t.history}</h3>
                  <div className="timeline">
                    {publicEvents(data.events ?? []).map((event, index) => (
                      <div key={index} className="timeline-item">
                        <span className="timeline-dot" />
                        <div className="timeline-body">
                          <strong>{publicEventLabel(event.type, locale) ?? ''}</strong>
                          <time>{formatDate(event.created_at, locale, true)}</time>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
                <Link href={`/${locale}`} className="btn btn-ghost btn-sm">{t.home}</Link>
                <Link href={`/${locale}/account`} className="btn btn-ghost btn-sm">{t.account}</Link>
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
