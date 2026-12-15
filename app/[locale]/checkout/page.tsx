'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Clock, Lock, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useStore } from '../../../components/shop/store-provider';
import { createTranslator, issueMessage } from '../../../lib/i18n';
import { formatMinor, formatCountdown, countryName } from '../../../lib/format';
import { SHOP_COUNTRIES } from '../../../lib/commerce/options';

interface QuoteState {
  id: string;
  expiresAt: string;
  currency: string;
  baseCurrency: string;
  display: { subtotalMinor: number; discountMinor: number; shippingMinor: number; taxMinor: number; totalMinor: number };
  appliedCoupon: { code: string; kind: string; label: string } | null;
}

interface AddressForm {
  full_name: string;
  company: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postal_code: string;
  country: string;
  phone: string;
}

const EMPTY_ADDRESS: AddressForm = { full_name: '', company: '', line1: '', line2: '', city: '', region: '', postal_code: '', country: '', phone: '' };

export default function CheckoutPage() {
  const store = useStore();
  const pricing = store.pricing;
  const [locale, setLocale] = useState<'fr' | 'en'>('fr');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [shipping, setShipping] = useState<AddressForm>(EMPTY_ADDRESS);
  const [billing, setBilling] = useState<AddressForm>(EMPTY_ADDRESS);
  const [sameBilling, setSameBilling] = useState(true);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [quote, setQuote] = useState<QuoteState | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteIssues, setQuoteIssues] = useState<Array<{ code: string; params?: Record<string, string | number> }>>([]);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [stepTimer, setStepTimer] = useState(0);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setStepTimer(1);
    const timer = setTimeout(() => setStepTimer(2), 600);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const hasPhysical = Boolean(pricing?.lines.some((l) => l.physical));
  const blockingErrors = pricing?.issues.filter((i) => i.severity === 'error') ?? [];
  const canQuote = Boolean(pricing && pricing.lines.length > 0 && blockingErrors.length === 0);

  const quoteExpired = quote ? new Date(quote.expiresAt).getTime() <= now : false;
  const quoteRemaining = quote ? new Date(quote.expiresAt).getTime() - now : 0;

  // The quote is invalidated when the cart, currency, country or coupon changes.
  const cartSignature = useMemo(() => {
    if (!pricing) return '';
    return JSON.stringify({
      lines: pricing.lines.map((l) => [l.key, l.quantity]),
      country: pricing.countryCode,
      currency: pricing.currency,
      coupon: pricing.appliedCoupon?.code ?? null,
      total: pricing.totalMinor,
    });
  }, [pricing]);
  useEffect(() => {
    if (quote) {
      setQuote(null);
      setPayError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartSignature]);

  useEffect(() => {
    if (quote && quoteExpired) {
      setPayError(null);
      setQuoteError(null);
    }
  }, [quote, quoteExpired]);

  // Prefill shipping country from cart context.
  useEffect(() => {
    if (pricing?.countryCode && !shipping.country) {
      setShipping((s) => ({ ...s, country: pricing.countryCode ?? '' }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pricing?.countryCode]);

  const requestQuote = async () => {
    setQuoteBusy(true);
    setQuoteError(null);
    setQuoteIssues([]);
    setPayError(null);
    try {
      const res = await fetch('/api/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale }),
      });
      const data = await res.json();
      if (!res.ok) {
        setQuoteError(String(data.error || 'Error'));
        if (Array.isArray(data.issues)) setQuoteIssues(data.issues);
        return;
      }
      setQuote(data.quote as QuoteState);
      await store.refreshCart();
    } catch {
      setQuoteError(locale === 'fr' ? 'Connexion impossible.' : 'Connection failed.');
    } finally {
      setQuoteBusy(false);
    }
  };

  const addressValid = (a: AddressForm) => Boolean(a.full_name.trim() && a.line1.trim() && a.city.trim() && /^[A-Z]{2}$/.test(a.country));

  const handlePay = async () => {
    setPayError(null);
    if (!quote) {
      setPayError(locale === 'fr' ? 'Confirmez d’abord les prix.' : 'Confirm prices first.');
      return;
    }
    if (!email.match(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/)) {
      setPayError(locale === 'fr' ? 'Renseignez une adresse e-mail valide.' : 'Enter a valid email address.');
      emailRef.current?.focus();
      return;
    }
    if (hasPhysical && !addressValid(shipping)) {
      setPayError(locale === 'fr' ? 'Complétez l’adresse de livraison (nom, adresse, ville, pays).' : 'Complete the shipping address (name, address, city, country).');
      return;
    }
    if (hasPhysical && !sameBilling && !addressValid(billing)) {
      setPayError(locale === 'fr' ? 'Complétez l’adresse de facturation.' : 'Complete the billing address.');
      return;
    }
    if (!acceptTerms) {
      setPayError(locale === 'fr' ? 'Veuillez accepter les conditions générales de vente.' : 'Please accept the terms of sale.');
      return;
    }
    if (quoteExpired) {
      setPayError(locale === 'fr' ? 'Le devis a expiré. Recalculez les prix.' : 'The quote has expired. Recalculate prices.');
      return;
    }
    setPayBusy(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-checkout-idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          quoteId: quote.id,
          email,
          name,
          locale,
          acceptTerms: true,
          ...(hasPhysical
            ? {
                shippingAddress: { ...shipping, full_name: shipping.full_name || name },
                billingAddress: sameBilling ? undefined : billing,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        setPayError(String(data.error || 'Error'));
        if (data.code === 'quote_expired' || data.code === 'country_mismatch') setQuote(null);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setPayError(locale === 'fr' ? 'Connexion impossible. Votre panier est conservé.' : 'Connection failed. Your cart is kept.');
    } finally {
      setPayBusy(false);
    }
  };

  const currency = quote?.currency || pricing?.currency || store.currency;

  if (!pricing) {
    return (
      <div className="container">
        <div className="page-head"><h1 className="display">Checkout</h1></div>
        <div className="skeleton" style={{ height: 320, marginBottom: 64 }} />
      </div>
    );
  }

  if (pricing.lines.length === 0) {
    return (
      <div className="container">
        <div className="page-head"><h1 className="display">Checkout</h1></div>
        <div className="empty-state" style={{ marginBottom: 64 }}>
          <h2 className="display" style={{ fontSize: '1.5rem' }}>Votre panier est vide</h2>
          <Link href={`/${locale}/shop`} className="btn btn-primary">Boutique</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="page-head">
        <p className="eyebrow">{store.currency} · {pricing.fxAvailable ? `${pricing.appliedRate.toFixed(4)}` : 'FX'}</p>
        <h1 className="display">Checkout</h1>
        <Link href={`/${locale}/cart`} className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><ArrowLeft size={15} /> Retour au panier</Link>
      </div>

      <div className="checkout-layout">
        <div>
          {blockingErrors.length > 0 && (
            <div className="alert alert-error" style={{ marginBottom: 16 }}>
              <TriangleAlert size={17} />
              <div>{blockingErrors.map((i, idx) => <div key={idx}>{issueMessage(locale, i.code, i.params)}</div>)}</div>
            </div>
          )}

          <section className="checkout-section">
            <h2><span className="step-num">1</span> Coordonnées</h2>
            <div className="form-grid">
              <div className="field span-2">
                <label htmlFor="co-email">Adresse e-mail *</label>
                <input id="co-email" ref={emailRef} className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="vous@exemple.com" />
              </div>
              <div className="field span-2">
                <label htmlFor="co-name">Nom complet</label>
                <input id="co-name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            </div>
          </section>

          {hasPhysical && (
            <section className="checkout-section">
              <h2><span className="step-num">2</span> Adresse de livraison</h2>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="sh-name">Nom complet *</label>
                  <input id="sh-name" className="input" autoComplete="shipping name" value={shipping.full_name} onChange={(e) => setShipping({ ...shipping, full_name: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-company">Société</label>
                  <input id="sh-company" className="input" autoComplete="organization" value={shipping.company} onChange={(e) => setShipping({ ...shipping, company: e.target.value })} />
                </div>
                <div className="field span-2">
                  <label htmlFor="sh-line1">Adresse *</label>
                  <input id="sh-line1" className="input" autoComplete="shipping address-line1" value={shipping.line1} onChange={(e) => setShipping({ ...shipping, line1: e.target.value })} />
                </div>
                <div className="field span-2">
                  <label htmlFor="sh-line2">Complément</label>
                  <input id="sh-line2" className="input" autoComplete="shipping address-line2" value={shipping.line2} onChange={(e) => setShipping({ ...shipping, line2: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-city">Ville *</label>
                  <input id="sh-city" className="input" autoComplete="shipping address-level2" value={shipping.city} onChange={(e) => setShipping({ ...shipping, city: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-postal">Code postal</label>
                  <input id="sh-postal" className="input" autoComplete="shipping postal-code" value={shipping.postal_code} onChange={(e) => setShipping({ ...shipping, postal_code: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-region">Région / État</label>
                  <input id="sh-region" className="input" autoComplete="shipping address-level1" value={shipping.region} onChange={(e) => setShipping({ ...shipping, region: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-country">Pays *</label>
                  <select id="sh-country" className="select" autoComplete="shipping country" value={shipping.country} onChange={(e) => setShipping({ ...shipping, country: e.target.value })}>
                    <option value="">—</option>
                    {SHOP_COUNTRIES.map((code) => <option key={code} value={code}>{countryName(code, locale)}</option>)}
                  </select>
                </div>
                <div className="field span-2">
                  <label htmlFor="sh-phone">Téléphone</label>
                  <input id="sh-phone" className="input" type="tel" autoComplete="shipping tel" value={shipping.phone} onChange={(e) => setShipping({ ...shipping, phone: e.target.value })} />
                </div>
              </div>
              <label className="checkbox-row">
                <input type="checkbox" checked={sameBilling} onChange={(e) => setSameBilling(e.target.checked)} />
                <span>Adresse de facturation identique à l’adresse de livraison</span>
              </label>
              {!sameBilling && (
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="bi-name">Nom complet *</label>
                    <input id="bi-name" className="input" value={billing.full_name} onChange={(e) => setBilling({ ...billing, full_name: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="bi-line1">Adresse *</label>
                    <input id="bi-line1" className="input" value={billing.line1} onChange={(e) => setBilling({ ...billing, line1: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="bi-city">Ville *</label>
                    <input id="bi-city" className="input" value={billing.city} onChange={(e) => setBilling({ ...billing, city: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="bi-country">Pays *</label>
                    <select id="bi-country" className="select" value={billing.country} onChange={(e) => setBilling({ ...billing, country: e.target.value })}>
                      <option value="">—</option>
                      {SHOP_COUNTRIES.map((code) => <option key={code} value={code}>{countryName(code, locale)}</option>)}
                    </select>
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="checkout-section">
            <h2><span className="step-num">{hasPhysical ? '3' : '2'}</span> Prix et conditions</h2>
            <p className="muted" style={{ fontSize: '0.88rem' }}>{locale === 'fr' ? 'Vos prix sont recalculés côté serveur puis figés pendant 15 minutes dans un devis horodaté.' : 'Prices are recomputed server-side and locked for 15 minutes in a timestamped quote.'}</p>
            {!quote && (
              <button className="btn btn-outline" onClick={requestQuote} disabled={quoteBusy || !canQuote}>
                {quoteBusy ? <><span className="spinner" /> …</> : <><Lock size={15} /> Confirmer les prix</>}
              </button>
            )}
            {quote && !quoteExpired && (
              <div className="quote-banner">
                <span>Prix garantis jusqu’à <strong>{new Date(quote.expiresAt).toLocaleTimeString(locale === 'fr' ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong></span>
                <span className="quote-countdown"><Clock size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{formatCountdown(quoteRemaining)}</span>
              </div>
            )}
            {quote && quoteExpired && (
              <div className="alert alert-warning">
                <div>
                  Le devis a expiré. <button className="text-btn" onClick={requestQuote}>Recalculer les prix</button>
                </div>
              </div>
            )}
            {quoteError && (
              <div className="alert alert-error" role="alert">
                <div>
                  {quoteError}
                  {quoteIssues.map((i, idx) => <div key={idx}>{issueMessage(locale, i.code, i.params)}</div>)}
                </div>
              </div>
            )}
            <label className="checkbox-row">
              <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} />
              <span>
                {locale === 'fr' ? 'J’accepte les ' : 'I accept the '}
                <Link href={`/${locale}/legal/terms`} style={{ textDecoration: 'underline' }}>{locale === 'fr' ? 'conditions générales de vente' : 'terms of sale'}</Link>
                {locale === 'fr'
                  ? ' et, pour les produits numériques, je demande leur livraison immédiate et reconnais perdre mon droit de rétractation sur ces contenus une fois le téléchargement commencé.'
                  : ' and, for digital products, I request immediate delivery and acknowledge that I lose my right to cancel these items once downloading begins.'}
              </span>
            </label>
          </section>

          {payError && <div className="alert alert-error" role="alert" style={{ marginTop: 14 }}>{payError}</div>}
        </div>

        <aside className="summary-card">
          <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Récapitulatif</h2>
          {pricing.lines.map((line) => (
            <div key={line.key} className="summary-row" style={{ alignItems: 'flex-start' }}>
              <span style={{ fontSize: '0.86rem' }}>
                {line.title}
                {line.variantName ? ` (${line.variantName})` : ''} × {line.quantity}
              </span>
              <strong style={{ whiteSpace: 'nowrap', fontSize: '0.86rem' }}>{formatMinor(line.lineTotalMinor, line.currency, locale)}</strong>
            </div>
          ))}
          <div className="summary-row" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <span>Sous-total</span>
            <strong>{formatMinor((quote ?? pricing).display.subtotalMinor, currency, locale)}</strong>
          </div>
          {(quote ?? pricing).display.discountMinor > 0 && (
            <div className="summary-row discount">
              <span>Remise</span>
              <strong>−{formatMinor((quote ?? pricing).display.discountMinor, currency, locale)}</strong>
            </div>
          )}
          <div className="summary-row">
            <span>Livraison</span>
            <span>{formatMinor((quote ?? pricing).display.shippingMinor, currency, locale)}</span>
          </div>
          <div className="summary-row">
            <span>Taxes</span>
            <span className="summary-note" style={{ margin: 0 }}>Calculées par le prestataire de paiement si activé</span>
          </div>
          <div className="summary-row total">
            <span>Total</span>
            <strong>{formatMinor((quote ?? pricing).display.totalMinor, currency, locale)}</strong>
          </div>

          <button className="btn btn-primary btn-block btn-lg" onClick={handlePay} disabled={payBusy || !quote || quoteExpired}>
            {payBusy ? <><span className="spinner" /> Redirection…</> : <>Payer maintenant <ArrowRight size={17} /></>}
          </button>
          <p className="summary-note">
            <ShieldCheck size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
            Paiement sécurisé par Stripe. Aucune donnée bancaire ne transite par la boutique.
          </p>
        </aside>
      </div>
    </div>
  );
}
