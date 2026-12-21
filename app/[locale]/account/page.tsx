'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createBrowserClient } from '@supabase/ssr';
import { Download, Globe2, LogOut, Package, ShoppingBag } from 'lucide-react';
import { useStore } from '../../../components/shop/store-provider';
import { formatMinor, formatDate } from '../../../lib/format';
import DomainsPanel from './domains-panel';

interface AccountOrder {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  fulfillment_status: string;
  display_currency: string | null;
  base_currency: string;
  display_total_minor: number | null;
  total_minor: number;
  created_at: string;
  items?: Array<{ title: string; quantity: number; totalMinor: number; currency: string; type: string | null; domain: string | null }>;
}

interface AccountDownload {
  token: string;
  title: string;
  expires_at: string | null;
  max_downloads: number | null;
  download_count: number;
  order_id: string;
  created_at: string;
}

export default function AccountPage() {
  const store = useStore();
  const locale = store.locale;
  const supabase = useMemo(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return url && key ? createBrowserClient(url, key) : null;
  }, []);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [orders, setOrders] = useState<AccountOrder[]>([]);
  const [downloads, setDownloads] = useState<AccountDownload[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  /* Un menu, pas une page fourre-tout : le client choisit sa rubrique et n'a pas à faire
     défiler des blocs qu'il ne cherchait pas. */
  const [tab, setTab] = useState<'overview' | 'orders' | 'domains' | 'downloads'>('overview');
  const [openOrder, setOpenOrder] = useState<string | null>(null);

  const loadAccount = useCallback(async () => {
    setLoadingData(true);
    try {
      const res = await fetch('/api/account/orders', { cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      setOrders(Array.isArray(body.orders) ? body.orders : []);
      setDownloads(Array.isArray(body.downloads) ? body.downloads : []);
    } catch {
      // ignore
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setError('Supabase n’est pas configuré.');
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (user) {
        setUserEmail(user.email || '');
        void loadAccount();
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      if (user) {
        setUserEmail(user.email || '');
        void loadAccount();
      } else {
        setUserEmail(null);
        setOrders([]);
        setDownloads([]);
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [supabase, loadAccount]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signin') {
        const { error: signError } = await supabase.auth.signInWithPassword({ email, password });
        if (signError) throw signError;
        setPassword('');
      } else {
        const emailRedirectTo = `${window.location.origin}/${locale}/account`;
        const { data, error: signUpError } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo } });
        if (signUpError) throw signUpError;
        if (data.session) {
          setPassword('');
        } else {
          setNotice(locale === 'fr'
            ? 'Compte créé. Vérifiez votre boîte e-mail pour confirmer votre adresse, puis connectez-vous.'
            : 'Account created. Check your inbox to confirm your address, then sign in.');
          setMode('signin');
        }
      }
      await store.refreshCart();
    } catch (err) {
      setError(err instanceof Error ? err.message : (locale === 'fr' ? 'Connexion impossible.' : 'Sign-in failed.'));
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await supabase?.auth.signOut();
    setUserEmail(null);
    setOrders([]);
    setDownloads([]);
  };

  if (!userEmail) {
    return (
      <div className="auth-wrap">
        <div className="page-head" style={{ paddingTop: 0 }}>
          <p className="eyebrow">{locale === 'fr' ? 'Espace client' : 'Customer area'}</p>
          <h1 className="display" style={{ fontSize: '2.2rem' }}>{locale === 'fr' ? 'Mon compte' : 'My account'}</h1>
          <p className="muted" style={{ fontSize: '0.92rem' }}>
            {locale === 'fr' ? 'Retrouvez vos commandes, téléchargements et adresses.' : 'Find your orders, downloads and addresses.'}
          </p>
        </div>
        <div className="auth-tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'signin'} onClick={() => { setMode('signin'); setError(null); setNotice(null); }}>
            {locale === 'fr' ? 'Se connecter' : 'Sign in'}
          </button>
          <button role="tab" aria-selected={mode === 'signup'} onClick={() => { setMode('signup'); setError(null); setNotice(null); }}>
            {locale === 'fr' ? 'Créer un compte' : 'Create account'}
          </button>
        </div>
        <form className="panel" onSubmit={submit}>
          <div className="field">
            <label htmlFor="acc-email">{locale === 'fr' ? 'Adresse e-mail' : 'Email address'}</label>
            <input id="acc-email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="acc-password">{locale === 'fr' ? 'Mot de passe' : 'Password'}</label>
            <input id="acc-password" className="input" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? '…' : mode === 'signin' ? (locale === 'fr' ? 'Se connecter' : 'Sign in') : (locale === 'fr' ? 'Créer mon compte' : 'Create my account')}
          </button>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {notice && <div className="alert alert-success">{notice}</div>}
        </form>
        <p className="field-hint" style={{ marginTop: 14 }}>
          {locale === 'fr' ? 'Vous pouvez aussi suivre une commande sans compte via le ' : 'You can also track an order without an account via '}
          <Link href={`/${locale}/track`} style={{ textDecoration: 'underline' }}>{locale === 'fr' ? 'suivi de commande' : 'order tracking'}</Link>.
        </p>
      </div>
    );
  }

  const labels = locale === 'fr'
    ? {
        area: 'Espace client', title: 'Mon compte',
        overview: 'Vue d’ensemble', orders: 'Mes commandes', domains: 'Mes domaines', downloads: 'Mes téléchargements',
        signout: 'Se déconnecter', nOrders: 'commande(s)', nDomains: 'domaine(s) acheté(s)', nDownloads: 'téléchargement(s) disponible(s)',
        recent: 'Dernières commandes', seeAll: 'Tout voir', empty: 'Aucune commande pour le moment.',
        order: 'Commande', date: 'Date', payment: 'Paiement', total: 'Total', status: 'État',
        detail: 'Détail de la commande', items: 'Articles', details: 'Détails', close: 'Fermer',
        item: 'Article', qty: 'Qté', lineTotal: 'Montant', domain: 'Domaine',
        paid: 'Payée', pending: 'En attente', refunded: 'Remboursée', failed: 'Échouée',
        fulfilled: 'Livrée', processing: 'En préparation', shipped: 'Expédiée', delivered: 'Livrée', cancelled: 'Annulée',
        download: 'Télécharger', noDownloads: 'Aucun téléchargement disponible.',
        continueShopping: 'Continuer mes achats', help: 'Une question sur une commande ? Écrivez-nous, nous répondons sous un jour ouvré.',
        contact: 'Nous écrire', managed: 'Votre domaine se gère depuis « Mes domaines » : DNS, verrou, carte de renouvellement.',
        goDomains: 'Voir mes domaines',
      }
    : {
        area: 'Customer area', title: 'My account',
        overview: 'Overview', orders: 'My orders', domains: 'My domains', downloads: 'My downloads',
        signout: 'Sign out', nOrders: 'order(s)', nDomains: 'domain(s) purchased', nDownloads: 'download(s) available',
        recent: 'Latest orders', seeAll: 'See all', empty: 'No orders yet.',
        order: 'Order', date: 'Date', payment: 'Payment', total: 'Total', status: 'Status',
        detail: 'Order details', items: 'Items', details: 'Details', close: 'Close',
        item: 'Item', qty: 'Qty', lineTotal: 'Amount', domain: 'Domain',
        paid: 'Paid', pending: 'Pending', refunded: 'Refunded', failed: 'Failed',
        fulfilled: 'Fulfilled', processing: 'Processing', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled',
        download: 'Download', noDownloads: 'No downloads available.',
        continueShopping: 'Continue shopping', help: 'A question about an order? Write to us, we answer within one business day.',
        contact: 'Contact us', managed: 'Your domain is managed from “My domains”: DNS, lock, renewal card.',
        goDomains: 'View my domains',
      };

  const stateLabel = (value: string) => {
    const map: Record<string, string> = {
      paid: labels.paid, pending: labels.pending, refunded: labels.refunded, failed: labels.failed,
      fulfilled: labels.fulfilled, processing: labels.processing, shipped: labels.shipped,
      delivered: labels.delivered, cancelled: labels.cancelled,
    };
    return map[value] ?? value;
  };

  const total = formatMinor;

  const ordersTable = (rows: AccountOrder[], compact = false) => (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr><th>{labels.order}</th><th>{labels.date}</th><th>{labels.payment}</th><th>{labels.total}</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((o) => {
            const isOpen = openOrder === o.id;
            return (
              <Fragment key={o.id}>
                <tr style={{ cursor: 'pointer' }} onClick={() => setOpenOrder(isOpen ? null : o.id)}>
                  <td><strong>{o.order_number}</strong></td>
                  <td>{formatDate(o.created_at, locale)}</td>
                  <td>
                    <span className={`badge ${o.payment_status === 'paid' ? 'badge-success' : o.payment_status === 'pending' ? 'badge-warning' : 'badge-danger'}`}>
                      {stateLabel(o.payment_status)}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>{total(o.display_total_minor ?? o.total_minor, o.display_currency || o.base_currency, locale)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="text-btn" aria-expanded={isOpen} onClick={(e) => { e.stopPropagation(); setOpenOrder(isOpen ? null : o.id); }}>
                      {isOpen ? labels.close : labels.details}
                    </button>
                  </td>
                </tr>
                {isOpen && !compact && (
                  <tr>
                    <td colSpan={5} style={{ background: 'var(--bg-subtle)' }}>
                      <div style={{ padding: '10px 4px' }}>
                        <p style={{ margin: '0 0 8px', fontWeight: 600, fontSize: '0.9rem' }}>{labels.detail} — {o.order_number}</p>
                        {o.items && o.items.length > 0 ? (
                          <table className="data-table" style={{ background: 'transparent' }}>
                            <thead>
                              <tr><th>{labels.item}</th><th>{labels.qty}</th><th style={{ textAlign: 'right' }}>{labels.lineTotal}</th></tr>
                            </thead>
                            <tbody>
                              {o.items.map((item, index) => (
                                <tr key={`${o.id}-${index}`}>
                                  <td>
                                    {item.title}
                                    {item.domain ? <div className="download-meta">{labels.domain} : {item.domain}</div> : null}
                                  </td>
                                  <td>{item.quantity}</td>
                                  <td style={{ textAlign: 'right' }}>{total(item.totalMinor, o.display_currency || o.base_currency, locale)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>{labels.empty}</p>
                        )}
                        <p className="muted" style={{ margin: '10px 0 0', fontSize: '0.82rem' }}>
                          {labels.status} : <span className={`badge ${o.fulfillment_status === 'fulfilled' || o.fulfillment_status === 'delivered' ? 'badge-success' : 'badge-warning'}`}>{stateLabel(o.fulfillment_status)}</span>
                        </p>
                        {o.items?.some((item) => item.domain) ? (
                          <p style={{ margin: '10px 0 0', fontSize: '0.82rem' }}>
                            {labels.managed}{' '}
                            <button className="text-btn" onClick={() => { setOpenOrder(null); setTab('domains'); }}>{labels.goDomains}</button>
                          </p>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="container">
      <div className="page-head">
        <p className="eyebrow">{labels.area}</p>
        <h1 className="display" style={{ fontSize: '2.2rem' }}>{labels.title}</h1>
        <p className="muted">{userEmail}</p>
      </div>

      <div className="account-shell">
        <nav className="account-menu" aria-label={locale === 'fr' ? 'Rubriques du compte' : 'Account sections'}>
          {([
            ['overview', labels.overview],
            ['orders', labels.orders],
            ['domains', labels.domains],
            ['downloads', labels.downloads],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="account-menu-item"
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
          <button type="button" className="account-menu-item account-menu-signout" onClick={signOut}>
            <LogOut size={15} /> {labels.signout}
          </button>
        </nav>

        <div className="account-content">
          {tab === 'overview' && (
            <>
              <section className="panel">
                <h2>{labels.overview}</h2>
                {loadingData ? (
                  <div className="skeleton skeleton-line" />
                ) : (
                  <div className="account-stats">
                    <button type="button" className="account-stat" onClick={() => setTab('orders')}>
                      <strong>{orders.length}</strong>
                      <span>{labels.nOrders}</span>
                    </button>
                    <button type="button" className="account-stat" onClick={() => setTab('downloads')}>
                      <strong>{downloads.length}</strong>
                      <span>{labels.nDownloads}</span>
                    </button>
                    <button type="button" className="account-stat" onClick={() => setTab('domains')}>
                      <Globe2 size={16} />
                      <span>{labels.domains}</span>
                    </button>
                  </div>
                )}
              </section>
              <section className="panel">
                <h2><ShoppingBag size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> {labels.recent}</h2>
                {loadingData ? (
                  <div className="skeleton skeleton-line" />
                ) : orders.length === 0 ? (
                  <p className="muted">{labels.empty}</p>
                ) : (
                  <>
                    {ordersTable(orders.slice(0, 3), true)}
                    {orders.length > 3 && (
                      <button className="text-btn" style={{ marginTop: 10 }} onClick={() => setTab('orders')}>{labels.seeAll}</button>
                    )}
                  </>
                )}
              </section>
            </>
          )}

          {tab === 'orders' && (
            <section className="panel">
              <h2><ShoppingBag size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> {labels.orders}</h2>
              {loadingData ? (
                <div className="skeleton skeleton-line" />
              ) : orders.length === 0 ? (
                <p className="muted">{labels.empty}</p>
              ) : (
                ordersTable(orders)
              )}
            </section>
          )}

          {tab === 'domains' && <DomainsPanel locale={locale === 'en' ? 'en' : 'fr'} />}

          {tab === 'downloads' && (
            <section className="panel">
              <h2><Download size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> {labels.downloads}</h2>
              {downloads.length === 0 ? (
                <p className="muted">{labels.noDownloads}</p>
              ) : (
                downloads.map((d) => (
                  <div key={d.token} className="download-row">
                    <div>
                      <strong>{d.title}</strong>
                      <div className="download-meta">
                        {d.expires_at ? `${locale === 'fr' ? 'Valable jusqu’au' : 'Valid until'} ${formatDate(d.expires_at, locale)} · ` : ''}
                        {d.max_downloads !== null ? `${Math.max(0, d.max_downloads - d.download_count)} ${locale === 'fr' ? 'restants' : 'left'}` : (locale === 'fr' ? 'Illimité' : 'Unlimited')}
                      </div>
                    </div>
                    <a className="btn btn-sm btn-primary" href={`/api/download/${d.token}?locale=${locale}`}>{labels.download}</a>
                  </div>
                ))
              )}
            </section>
          )}

          <section className="panel">
            <p className="muted" style={{ margin: '0 0 12px', fontSize: '0.86rem' }}>{labels.help}</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Link href={`/${locale}/contact`} className="btn btn-outline btn-sm">{labels.contact}</Link>
              <Link href={`/${locale}/shop`} className="btn btn-outline btn-sm"><Package size={15} /> {labels.continueShopping}</Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
