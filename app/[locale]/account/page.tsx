'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createBrowserClient } from '@supabase/ssr';
import { Download, LogOut, Package, ShoppingBag } from 'lucide-react';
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

  return (
    <div className="container">
      <div className="page-head">
        <p className="eyebrow">{locale === 'fr' ? 'Espace client' : 'Customer area'}</p>
        <h1 className="display" style={{ fontSize: '2.2rem' }}>{locale === 'fr' ? 'Mon compte' : 'My account'}</h1>
        <p className="muted">{userEmail}</p>
        <button className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={signOut}>
          <LogOut size={15} /> {locale === 'fr' ? 'Se déconnecter' : 'Sign out'}
        </button>
      </div>
      <DomainsPanel locale={locale === 'en' ? 'en' : 'fr'} />
      <div className="order-grid">
        <section className="panel">
          <h2><ShoppingBag size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> {locale === 'fr' ? 'Mes commandes' : 'My orders'}</h2>
          {loadingData ? (
            <div className="skeleton skeleton-line" />
          ) : orders.length === 0 ? (
            <p className="muted">{locale === 'fr' ? 'Aucune commande pour le moment.' : 'No orders yet.'}</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Commande</th><th>Date</th><th>Paiement</th><th>Total</th></tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td><strong>{o.order_number}</strong></td>
                      <td>{formatDate(o.created_at, locale)}</td>
                      <td><span className={`badge ${o.payment_status === 'paid' ? 'badge-success' : o.payment_status === 'pending' ? 'badge-warning' : 'badge-danger'}`}>{o.payment_status}</span></td>
                      <td style={{ textAlign: 'right' }}>{formatMinor(o.display_total_minor ?? o.total_minor, o.display_currency || o.base_currency, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside>
          <section className="panel">
            <h2><Download size={17} style={{ display: 'inline', verticalAlign: '-3px' }} /> {locale === 'fr' ? 'Mes téléchargements' : 'My downloads'}</h2>
            {downloads.length === 0 ? (
              <p className="muted">{locale === 'fr' ? 'Aucun téléchargement disponible.' : 'No downloads available.'}</p>
            ) : (
              downloads.map((d) => (
                <div key={d.token} className="download-row">
                  <div>
                    <strong>{d.title}</strong>
                    <div className="download-meta">
                      {d.expires_at ? `${locale === 'fr' ? 'Valable jusqu’au' : 'Valid until'} ${formatDate(d.expires_at, locale)} · ` : ''}
                      {d.max_downloads !== null ? `${Math.max(0, d.max_downloads - d.download_count)} restants` : 'Illimité'}
                    </div>
                  </div>
                  <a className="btn btn-sm btn-primary" href={`/api/download/${d.token}?locale=${locale}`}>{locale === 'fr' ? 'Télécharger' : 'Download'}</a>
                </div>
              ))
            )}
          </section>
          <section className="panel">
            <Link href={`/${locale}/shop`} className="btn btn-outline btn-block"><Package size={16} /> {locale === 'fr' ? 'Continuer mes achats' : 'Continue shopping'}</Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
