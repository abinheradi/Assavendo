'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Clock, Lock, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { ShipCarrier, ShipOptions, ShippingChoice } from '../../../lib/shipping/types';
import { useStore } from '../../../components/shop/store-provider';
import { createTranslator, isLocale, issueMessage, type Locale } from '../../../lib/i18n';
import { formatMinor, formatCountdown } from '../../../lib/format';
import { useDestinationCountries } from '../../../components/shop/use-destinations';
import { CountryPicker } from '../../../components/shop/country-picker';
import { ISO_COUNTRIES } from '../../../lib/commerce/iso-countries';

interface QuoteState {
  id: string;
  expiresAt: string;
  currency: string;
  baseCurrency: string;
  display: { subtotalMinor: number; discountMinor: number; shippingMinor: number; taxMinor: number; totalMinor: number };
  appliedCoupon: { code: string; kind: string; label: string } | null;
  shipping?: {
    method: 'supplier' | 'express';
    carrier: string | null;
    priceMinor: number;
    minDays: number | null;
    maxDays: number | null;
    auto: boolean;
    note: string | null;
  } | null;
}

/** Currency exponent (2 for USD, 0 for JPY): the server converts with the same rule. */
function exponentOf(code: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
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

type CheckoutOutcome =
  | { kind: 'redirect'; url: string }
  | { kind: 'error'; message: string; code?: string }
  | { kind: 'network' };

function idempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* older browsers */ }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

/**
 * Starts the Stripe Checkout session. Never throws: network drops, HTML error
 * pages and slow serverless cold starts are all turned into a readable status so
 * the buyer always knows whether they were charged (they never are at this step).
 */
async function startCheckout(payload: Record<string, unknown>, fr: boolean): Promise<CheckoutOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-checkout-idempotency-key': idempotencyKey() },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const raw = await res.text().catch(() => '');
    let data: Record<string, unknown> = {};
    if (raw) {
      try {
        data = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        data = {};
      }
    }
    if (res.ok && typeof data.url === 'string' && data.url) return { kind: 'redirect', url: data.url };
    const serverMessage = typeof data.error === 'string' ? data.error.trim() : '';
    if (serverMessage) {
      return { kind: 'error', message: serverMessage, code: typeof data.code === 'string' ? data.code : undefined };
    }
    /* No JSON body: the platform answered with an HTML error page (crash/timeout). */
    if (res.status >= 500) return { kind: 'network' };
    return {
      kind: 'error',
      message: fr ? `Le serveur a refusé la demande (${res.status}). Réessayez.` : `The server rejected the request (${res.status}). Please retry.`,
    };
  } catch {
    return { kind: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

const EMPTY_ADDRESS: AddressForm = { full_name: '', company: '', line1: '', line2: '', city: '', region: '', postal_code: '', country: '', phone: '' };

/**
 * Coordonnées du titulaire d'un domaine.
 *
 * Le registre (ICANN puis chaque extension) exige l'identité et l'adresse postale du
 * propriétaire, pas seulement un e-mail : sans elles, le domaine ne peut pas être créé.
 * DomainNameAPI refuse d'ailleurs tout contact dont l'adresse, la ville ou le pays manquent.
 */
interface RegistrantForm {
  fullName: string;
  company: string;
  address: string;
  address2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phoneCountryCode: string;
  phone: string;
}

const EMPTY_REGISTRANT: RegistrantForm = {
  fullName: '',
  company: '',
  address: '',
  address2: '',
  city: '',
  state: '',
  postalCode: '',
  country: '',
  phoneCountryCode: '',
  phone: '',
};

export default function CheckoutPage() {
  const store = useStore();
  const pricing = store.pricing;
  const pathname = usePathname();
  const locale: Locale = isLocale(pathname?.split('/')[1]) ? (pathname.split('/')[1] as Locale) : store.locale;
  const t = createTranslator(locale);
  const destinations = useDestinationCountries(locale);
  const fr = locale === 'fr';
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [shipping, setShipping] = useState<AddressForm>(EMPTY_ADDRESS);
  const [billing, setBilling] = useState<AddressForm>(EMPTY_ADDRESS);
  const [sameBilling, setSameBilling] = useState(true);
  const [registrant, setRegistrant] = useState<RegistrantForm>(EMPTY_REGISTRANT);
  const [acceptTerms, setAcceptTerms] = useState(false);
  /* Mandat de renouvellement : le domaine acheté sera renouvelé avec cette carte, et seulement
     avec l'accord explicite du client. */
  const [renewalConsent, setRenewalConsent] = useState(false);
  const [quote, setQuote] = useState<QuoteState | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteIssues, setQuoteIssues] = useState<Array<{ code: string; params?: Record<string, string | number> }>>([]);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [shipOptions, setShipOptions] = useState<ShipOptions | null>(null);
  const [shipMethod, setShipMethod] = useState<'supplier' | 'express'>('supplier');
  const [shipCarrier, setShipCarrier] = useState('');
  const [shipBusy, setShipBusy] = useState(false);
  /* Bumped by « Réessayer »: the carrier lookup is the only network call that can fail here. */
  const [shipNonce, setShipNonce] = useState(0);
  const chosenRef = useRef<ShippingChoice | null>(null);
  chosenRef.current = store.shippingChoice;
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

  const checkoutPaused = store.settings.checkout_status === 'sales_paused';
  const hasPhysical = Boolean(Array.isArray(pricing?.lines) && pricing.lines.some((l) => l.physical));
  /* Le panier contient un nom de domaine : il faut les coordonnées du titulaire. */
  const hasDomain = Boolean(Array.isArray(pricing?.lines) && pricing.lines.some((l) => l.customerInputKind === 'domain'));
  const registrantValid = Boolean(
    registrant.fullName.trim().length >= 3
    && registrant.address.trim().length >= 4
    && registrant.city.trim().length >= 2
    && registrant.postalCode.trim().length >= 2
    && /^[A-Z]{2}$/.test(registrant.country)
    && registrant.phoneCountryCode.replace(/\D/g, '').length >= 1
    && registrant.phone.replace(/\D/g, '').length >= 5,
  );
  const blockingErrors = pricing?.issues.filter((i) => i.severity === 'error') ?? [];
  const canQuote = Boolean(pricing && pricing.lines.length > 0 && blockingErrors.length === 0);
  /* A physical parcel needs an explicit shipping choice: the supplier's carrier or an express one. */
  const shippingChosen = !hasPhysical || Boolean(shipMethod && shipCarrier);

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

  /* Carrier options follow the destination: the supplier quotes per country, and the shop's own
     express rules are the zones the admin configured. */
  useEffect(() => {
    if (!hasPhysical || !shipping.country) return;
    let cancelled = false;
    setShipBusy(true);
    void (async () => {
      try {
        const res = await fetch('/api/shipping/options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locale, country: shipping.country }),
        });
        const data = await res.json();
        if (cancelled || !res.ok) return;
        const options = data.options as ShipOptions;
        setShipOptions(options);
        /* The service picked on the product page or in the cart wins when it still applies. */
        const remembered = chosenRef.current;
        const rememberedList = remembered?.method === 'express' ? options.express.carriers : options.supplier.carriers;
        const rememberedCarrier = remembered && rememberedList.some((carrier) => carrier.name === remembered.carrier)
          ? remembered
          : null;
        if (rememberedCarrier) {
          setShipMethod(rememberedCarrier.method);
          setShipCarrier(rememberedCarrier.carrier);
          return;
        }
        const method = options.method;
        setShipMethod(method);
        setShipCarrier((method === 'supplier' ? options.supplier.carriers[0]?.name : options.express.carriers[0]?.name) ?? '');
      } catch {
        if (!cancelled) setShipOptions(null);
      } finally {
        if (!cancelled) setShipBusy(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipping.country, cartSignature, hasPhysical, locale, shipNonce]);

  /* A different carrier changes the price, so the frozen quote no longer applies. */
  useEffect(() => {
    setQuote(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipMethod, shipCarrier]);

  const requestQuote = async () => {
    setQuoteBusy(true);
    setQuoteError(null);
    setQuoteIssues([]);
    setPayError(null);
    try {
      const res = await fetch('/api/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locale,
          ...(shipping.country ? { country: shipping.country } : {}),
          ...(hasPhysical && shipCarrier ? { shippingMethod: shipMethod, shippingCarrier: shipCarrier } : {}),
        }),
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
      setQuoteError(fr ? 'La connexion au serveur a échoué. Vérifiez votre réseau, puis réessayez : votre panier est conservé.' : 'The connection to the server failed. Check your network, then try again: your cart is kept.');
    } finally {
      setQuoteBusy(false);
    }
  };

  const addressValid = (a: AddressForm) => Boolean(a.full_name.trim() && a.line1.trim() && a.city.trim() && /^[A-Z]{2}$/.test(a.country));

  const handlePay = async () => {
    setPayError(null);
    if (!quote) {
      setPayError(fr ? 'Calculez d’abord le prix final : il fige la devise, la remise et les frais de port.' : 'Calculate the final price first: it locks the currency, the discount and the shipping cost.');
      return;
    }
    if (!email.match(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/)) {
      setPayError(fr ? 'Indiquez une adresse e-mail valide : c’est là que partent le reçu et le suivi de commande.' : 'Enter a valid e-mail address: that is where the receipt and the order updates go.');
      emailRef.current?.focus();
      return;
    }
    if (hasPhysical && !shippingChosen) {
      setPayError(fr
        ? 'Choisissez d’abord un mode de livraison (fournisseur ou express), puis recalculez le prix.'
        : 'Choose a delivery method first (supplier or express), then recalculate the price.');
      return;
    }
    if (hasPhysical && !addressValid(shipping)) {
      setPayError(fr ? 'Complétez l’adresse de livraison (nom, adresse, ville, pays).' : 'Complete the shipping address (name, address, city, country).');
      return;
    }
    if (hasPhysical && !sameBilling && !addressValid(billing)) {
      setPayError(fr ? 'Complétez l’adresse de facturation.' : 'Complete the billing address.');
      return;
    }
    if (hasDomain && !registrantValid) {
      setPayError(fr
        ? 'Complétez les coordonnées du titulaire du domaine (nom complet, adresse, ville, code postal, pays et téléphone) : le registre les exige.'
        : 'Complete the domain holder details (full name, address, city, postal code, country and phone): the registry requires them.');
      return;
    }
    if (!acceptTerms) {
      setPayError(fr ? 'Veuillez accepter les conditions générales de vente.' : 'Please accept the terms of sale.');
      return;
    }
    if (hasDomain && !renewalConsent) {
      setPayError(fr
        ? "Autorisez le renouvellement de votre domaine : sans cela, nous ne pouvons pas conserver votre moyen de paiement et votre domaine risque d'expirer."
        : 'Authorise the renewal of your domain: without it we cannot keep your payment method, and your domain may expire.');
      return;
    }
    if (quoteExpired) {
      setPayError(fr ? 'Ce devis a expiré (validité 15 minutes). Recalculez le prix, puis payez dans la foulée.' : 'This quote has expired (15-minute validity). Recalculate the price, then pay right away.');
      return;
    }
    setPayBusy(true);
    setPayError(null);
    const payload = {
      quoteId: quote.id,
      email,
      name,
      locale,
      acceptTerms: true,
      renewalConsent: hasDomain ? true : undefined,
      ...(hasPhysical
        ? {
            shippingAddress: { ...shipping, full_name: shipping.full_name || name },
            billingAddress: sameBilling ? undefined : billing,
          }
        : {}),
      ...(hasDomain
        ? {
            registrant: {
              ...registrant,
              fullName: registrant.fullName || name,
              state: registrant.state || registrant.city,
              country: registrant.country.toUpperCase(),
            },
          }
        : {}),
    };
    /* One silent retry covers a dropped mobile connection or a slow cold start;
       the server is idempotent thanks to the x-checkout-idempotency-key header. */
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const outcome = await startCheckout(payload, fr);
      if (outcome.kind === 'redirect') {
        window.location.assign(outcome.url);
        return;
      }
      if (outcome.kind === 'error') {
        setPayError(outcome.message);
        /* Un devis non signé ou un pays modifié se règle en recalculant : on efface le devis pour
           que le panier en redemande un, et le client peut payer sans quitter la page. */
        if (outcome.code === 'quote_expired' || outcome.code === 'country_mismatch' || outcome.code === 'quote_untrusted') setQuote(null);
        setPayBusy(false);
        return;
      }
      if (attempt === 0) {
        setPayError(fr ? 'Connexion interrompue, nouvel essai automatique…' : 'Connection dropped, retrying automatically…');
      }
    }
    setPayError(fr
      ? 'Le serveur n’a pas répondu à temps. Votre panier est conservé : réessayez dans un instant.'
      : 'The server did not answer in time. Your cart is kept: please try again in a moment.');
    setPayBusy(false);
  };

  const currency = quote?.currency || pricing?.currency || store.currency;
  /* Line and carrier prices are quoted in their own currency: convert them once, with the same
     rate the server used, so the summary never mixes symbols (a TZS shipping amount printed
     with the dollar sign was the visible symptom). */
  const toDisplay = (amountMinor: number, fromCurrency?: string | null) => {
    const src = String(fromCurrency || pricing?.baseCurrency || currency).toUpperCase();
    const dest = String(currency).toUpperCase();
    const value = Number(amountMinor || 0);
    if (src === dest) return Math.round(value);
    const rate = pricing?.appliedRate || 1;
    return Math.round(value * rate * 10 ** (exponentOf(dest) - exponentOf(src)));
  };
  const money = (amountMinor: number, fromCurrency?: string | null) => formatMinor(toDisplay(amountMinor, fromCurrency), currency, locale);
  /* Before the final quote, the shipping line follows the carrier the buyer actually selected
     (the cart's fallback rule used to freeze at $9 whatever the destination). */
  const carrierPreview = (() => {
    if (!hasPhysical || !shipOptions || !shipCarrier) return null;
    const list = shipMethod === 'supplier' ? shipOptions.supplier.carriers : shipOptions.express.carriers;
    return list.find((carrier) => carrier.name === shipCarrier) ?? null;
  })();
  const shippingShownMinor = quote
    ? quote.display.shippingMinor
    : carrierPreview
      ? toDisplay(carrierPreview.priceMinor, carrierPreview.currency)
      : pricing?.display.shippingMinor ?? 0;
  /* The checkout must not diverge from the cart: the carrier selected here becomes the stored
     choice, with its own quote, so going back shows the same service and the same price. */
  const choiceRef = useRef<ShippingChoice | null>(null);
  choiceRef.current = store.shippingChoice;
  useEffect(() => {
    if (!carrierPreview) return;
    const current = choiceRef.current;
    if (current && current.method === shipMethod && current.carrier === carrierPreview.name && current.priceMinor === carrierPreview.priceMinor) return;
    store.setShippingChoice({
      method: shipMethod,
      carrier: carrierPreview.name,
      priceMinor: carrierPreview.priceMinor,
      currency: carrierPreview.currency,
      minDays: carrierPreview.minDays,
      maxDays: carrierPreview.maxDays,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carrierPreview?.name, carrierPreview?.priceMinor, shipMethod]);

  const shippingLabel = quote?.shipping?.carrier
    ? `${quote.shipping.carrier}${quote.shipping.minDays !== null && quote.shipping.maxDays !== null ? ` · ${quote.shipping.minDays}–${quote.shipping.maxDays} ${fr ? 'j' : 'd'}` : ''}`
    : carrierPreview
      ? `${carrierPreview.name}${carrierPreview.minDays !== null && carrierPreview.maxDays !== null ? ` · ${carrierPreview.minDays}–${carrierPreview.maxDays} ${fr ? 'j' : 'd'}` : ''} · ${fr ? 'estimation' : 'estimate'}`
      : null;
  const totalShownMinor = quote
    ? quote.display.totalMinor
    : pricing
      ? pricing.display.totalMinor - pricing.display.shippingMinor + shippingShownMinor
      : 0;

  if (!pricing) {
    return (
      <div className="container">
        <div className="page-head"><h1 className="display">{t('checkoutTitle')}</h1></div>
        <div className="skeleton" style={{ height: 320, marginBottom: 64 }} />
      </div>
    );
  }

  if (pricing.lines.length === 0) {
    return (
      <div className="container">
        <div className="page-head"><h1 className="display">{t('checkoutTitle')}</h1></div>
        <div className="empty-state" style={{ marginBottom: 64 }}>
          <h2 className="display" style={{ fontSize: '1.5rem' }}>{t('cartEmpty')}</h2>
          <Link href={`/${locale}/shop`} className="btn btn-primary">{fr ? 'Boutique' : 'Shop'}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="page-head">
        <p className="eyebrow">{store.currency} · {pricing.fxAvailable ? `${pricing.appliedRate.toFixed(4)}` : 'FX'}</p>
        <h1 className="display">{t('checkoutTitle')}</h1>
        <Link href={`/${locale}/cart`} className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><ArrowLeft size={15} /> {t('backToCart')}</Link>
      </div>

      <div className="checkout-layout">
        <div>
          {(store.cartBusy || quoteBusy) && (
            <div className="alert alert-info" role="status" aria-live="polite" style={{ marginBottom: 16 }}>
              <span className="spinner" aria-hidden="true" />
              <div>{fr ? 'Mise à jour des prix et des frais de livraison…' : 'Updating prices and shipping…'}</div>
            </div>
          )}
          {blockingErrors.length > 0 && (
            <div className="alert alert-error" style={{ marginBottom: 16 }}>
              <TriangleAlert size={17} />
              <div>{blockingErrors.map((i, idx) => <div key={idx}>{issueMessage(locale, i.code, i.params)}</div>)}</div>
            </div>
          )}

          <section className="checkout-section">
            <h2><span className="step-num">1</span> {t('contactDetails')}</h2>
            <div className="form-grid">
              <div className="field span-2">
                <label htmlFor="co-email">{t('email')} *</label>
                <input id="co-email" ref={emailRef} className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={fr ? 'vous@exemple.com' : 'you@example.com'} />
              </div>
              <div className="field span-2">
                <label htmlFor="co-name">{t('fullName')}</label>
                <input id="co-name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
            </div>
          </section>

          {hasDomain && (
            <section className="checkout-section">
              <h2>{fr ? 'Titulaire du domaine' : 'Domain holder'}</h2>
              <p style={{ marginTop: -4, color: 'var(--ink-3)', fontSize: 13.5 }}>
                {fr
                  ? 'Ces coordonnées sont transmises au registre : elles désignent le propriétaire légal du domaine. Utilisez une adresse e-mail que vous consultez, sinon le domaine sera suspendu.'
                  : 'These details go to the registry: they name the legal owner of the domain. Use an e-mail address you actually read, or the domain will be suspended.'}
              </p>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="rg-name">{t('fullName')} *</label>
                  <input id="rg-name" className="input" autoComplete="name" value={registrant.fullName} onChange={(e) => setRegistrant({ ...registrant, fullName: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="rg-company">{fr ? 'Société (facultatif)' : 'Company (optional)'}</label>
                  <input id="rg-company" className="input" autoComplete="organization" value={registrant.company} onChange={(e) => setRegistrant({ ...registrant, company: e.target.value })} />
                </div>
                <div className="field span-2">
                  <label htmlFor="rg-address">{t('addressLine1')} *</label>
                  <input id="rg-address" className="input" autoComplete="street-address" value={registrant.address} onChange={(e) => setRegistrant({ ...registrant, address: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="rg-city">{t('city')} *</label>
                  <input id="rg-city" className="input" autoComplete="address-level2" value={registrant.city} onChange={(e) => setRegistrant({ ...registrant, city: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="rg-region">{t('region')}</label>
                  <input id="rg-region" className="input" autoComplete="address-level1" value={registrant.state} onChange={(e) => setRegistrant({ ...registrant, state: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="rg-postal">{t('postalCode')} *</label>
                  <input id="rg-postal" className="input" autoComplete="postal-code" value={registrant.postalCode} onChange={(e) => setRegistrant({ ...registrant, postalCode: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="rg-country">{fr ? 'Pays' : 'Country'} *</label>
                  <CountryPicker
                    id="rg-country"
                    countries={[...ISO_COUNTRIES]}
                    locale={locale}
                    placeholder={t('countryChoose')}
                    emptyLabel={fr ? 'Aucun pays trouvé.' : 'No country found.'}
                    value={registrant.country}
                    onChange={(next) => setRegistrant({ ...registrant, country: next })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="rg-cc">{fr ? 'Indicatif téléphonique' : 'Phone country code'} *</label>
                  <input id="rg-cc" className="input" inputMode="numeric" placeholder="255" maxLength={3} value={registrant.phoneCountryCode} onChange={(e) => setRegistrant({ ...registrant, phoneCountryCode: e.target.value.replace(/\D/g, '') })} />
                </div>
                <div className="field">
                  <label htmlFor="rg-phone">{t('phone')} *</label>
                  <input id="rg-phone" className="input" type="tel" autoComplete="tel-national" value={registrant.phone} onChange={(e) => setRegistrant({ ...registrant, phone: e.target.value })} />
                </div>
              </div>
            </section>
          )}

          {hasPhysical && (
            <section className="checkout-section">
              <h2><span className="step-num">2</span> {t('shippingAddress')}</h2>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="sh-name">{t('fullName')} *</label>
                  <input id="sh-name" className="input" autoComplete="shipping name" value={shipping.full_name} onChange={(e) => setShipping({ ...shipping, full_name: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-company">{t('company')}</label>
                  <input id="sh-company" className="input" autoComplete="organization" value={shipping.company} onChange={(e) => setShipping({ ...shipping, company: e.target.value })} />
                </div>
                <div className="field span-2">
                  <label htmlFor="sh-line1">{t('addressLine1')} *</label>
                  <input id="sh-line1" className="input" autoComplete="shipping address-line1" value={shipping.line1} onChange={(e) => setShipping({ ...shipping, line1: e.target.value })} />
                </div>
                <div className="field span-2">
                  <label htmlFor="sh-line2">{t('addressLine2')}</label>
                  <input id="sh-line2" className="input" autoComplete="shipping address-line2" value={shipping.line2} onChange={(e) => setShipping({ ...shipping, line2: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-city">{t('city')} *</label>
                  <input id="sh-city" className="input" autoComplete="shipping address-level2" value={shipping.city} onChange={(e) => setShipping({ ...shipping, city: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-postal">{t('postalCode')}</label>
                  <input id="sh-postal" className="input" autoComplete="shipping postal-code" value={shipping.postal_code} onChange={(e) => setShipping({ ...shipping, postal_code: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-region">{t('region')}</label>
                  <input id="sh-region" className="input" autoComplete="shipping address-level1" value={shipping.region} onChange={(e) => setShipping({ ...shipping, region: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="sh-country">
                    {fr ? 'Pays' : 'Country'} *
                    {store.countryBusy && (
                      <span className="inline-busy" role="status" aria-live="polite">…</span>
                    )}
                  </label>
                  <CountryPicker
                    id="sh-country"
                    countries={destinations}
                    locale={locale}
                    placeholder={t('countryChoose')}
                    emptyLabel={fr ? 'Aucun pays trouvé.' : 'No country found.'}
                    disabled={store.countryBusy}
                    value={shipping.country}
                    onChange={(next) => {
                      /* Shipping cost and taxes depend on this country: apply it to the
                         cart right away instead of asking the buyer to go back to the cart. */
                      setShipping((prev) => ({ ...prev, country: next }));
                      setQuote(null);
                      void store.setCountry(next || null);
                    }}
                  />
                </div>
                <div className="field span-2">
                  <label htmlFor="sh-phone">{t('phone')}</label>
                  <input id="sh-phone" className="input" type="tel" autoComplete="shipping tel" value={shipping.phone} onChange={(e) => setShipping({ ...shipping, phone: e.target.value })} />
                </div>
              </div>
              <label className="checkbox-row">
                <input type="checkbox" checked={sameBilling} onChange={(e) => setSameBilling(e.target.checked)} />
                <span>{t('sameAsShipping')}</span>
              </label>
              {!sameBilling && (
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="bi-name">{t('fullName')} *</label>
                    <input id="bi-name" className="input" value={billing.full_name} onChange={(e) => setBilling({ ...billing, full_name: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="bi-line1">{t('addressLine1')} *</label>
                    <input id="bi-line1" className="input" value={billing.line1} onChange={(e) => setBilling({ ...billing, line1: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="bi-city">{t('city')} *</label>
                    <input id="bi-city" className="input" value={billing.city} onChange={(e) => setBilling({ ...billing, city: e.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor="bi-country">{fr ? 'Pays' : 'Country'} *</label>
                    <CountryPicker
                      id="bi-country"
                      countries={destinations}
                      locale={locale}
                      placeholder={t('countryChoose')}
                      emptyLabel={fr ? 'Aucun pays trouvé.' : 'No country found.'}
                      value={billing.country}
                      onChange={(next) => setBilling({ ...billing, country: next })}
                    />
                  </div>
                </div>
              )}
            </section>
          )}

          {hasPhysical && (
            <section className="checkout-section">
              <h2><span className="step-num">3</span> {fr ? 'Mode de livraison' : 'Delivery method'}</h2>
              <p className="muted" style={{ fontSize: '0.88rem', marginTop: 0 }}>
                {fr
                  ? 'Deux services : le transport du fournisseur (tarifs et délais réels) ou notre express, expédié par un transporteur tiers.'
                  : 'Two services: the supplier’s own shipping (real rates and transit times) or our express, handled by a third-party carrier.'}
              </p>
              {!shipping.country && (
                <div className="field" style={{ maxWidth: 320 }}>
                  <label htmlFor="ship-country">{fr ? 'Pays de livraison' : 'Delivery country'}</label>
                  <CountryPicker
                    id="ship-country"
                    countries={destinations}
                    locale={locale}
                    placeholder={t('countryChoose')}
                    emptyLabel={fr ? 'Aucun pays trouvé.' : 'No country found.'}
                    value={shipping.country}
                    onChange={(next) => setShipping((prev) => ({ ...prev, country: next }))}
                  />
                  <span className="hint">{fr
                    ? 'Les tarifs et délais dépendent de la destination : ils s’actualisent dès que vous changez de pays.'
                    : 'Rates and transit times depend on the destination: they refresh as soon as you change country.'}</span>
                </div>
              )}
              {shipBusy && <p className="muted">{fr ? 'Recherche des transporteurs…' : 'Looking up carriers…'}</p>}
              {!shipBusy && !shipOptions && shipping.country && (
                <div className="alert alert-warning" role="status">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                    <span>{fr
                      ? 'Les transporteurs n’ont pas pu être chargés pour cette destination.'
                      : 'Carriers could not be loaded for this destination.'}</span>
                    <button type="button" className="text-btn" onClick={() => setShipNonce((value) => value + 1)}>
                      {fr ? 'Réessayer' : 'Try again'}
                    </button>
                  </div>
                </div>
              )}
              {!shipBusy && shipOptions && (
                <>
                  <div className="shipping-choice">
                    <label className={`choice-card${shipMethod === 'supplier' ? ' is-selected' : ''}${shipOptions.supplier.available ? '' : ' is-disabled'}`}>
                      <input
                        type="radio"
                        name="ship-method"
                        checked={shipMethod === 'supplier'}
                        disabled={!shipOptions.supplier.available}
                        onChange={() => {
                          setShipMethod('supplier');
                          setShipCarrier(shipOptions.supplier.carriers[0]?.name ?? '');
                        }}
                      />
                      <span>
                        <b>{fr ? 'Fournisseur (défaut)' : 'Supplier (default)'}</b>
                        <small>
                          {shipOptions.supplier.available
                            ? fr ? 'Tarifs et délais réels du fournisseur' : 'Real supplier rates and transit times'
                            : shipOptions.supplier.reason ?? (fr ? 'Indisponible pour cette destination' : 'Unavailable for this destination')}
                        </small>
                        {shipOptions.supplier.available && shipOptions.supplier.carriers.length > 0 && (
                          <small className="ship-from">
                            {fr ? 'dès' : 'from'} {store.formatPrice(
                              Math.min(...shipOptions.supplier.carriers.map((carrier) => carrier.priceMinor)),
                              shipOptions.supplier.carriers[0]?.currency,
                            )}
                          </small>
                        )}
                        {shipOptions.supplier.available && (
                          <small className="muted">
                            {shipOptions.supplier.autoEnabled
                              ? fr ? 'Commande transmise automatiquement quand le crédit le permet' : 'Sent automatically whenever credit allows'
                              : fr ? 'Automatisation désactivée : commande transmise à la main' : 'Automation off: order placed manually'}
                          </small>
                        )}
                      </span>
                    </label>
                    <label className={`choice-card${shipMethod === 'express' ? ' is-selected' : ''}${shipOptions.express.available ? '' : ' is-disabled'}`}>
                      <input
                        type="radio"
                        name="ship-method"
                        checked={shipMethod === 'express'}
                        disabled={!shipOptions.express.available}
                        onChange={() => {
                          setShipMethod('express');
                          setShipCarrier(shipOptions.express.carriers[0]?.name ?? '');
                        }}
                      />
                      <span>
                        <b>{fr ? 'Express (transporteur tiers)' : 'Express (third-party carrier)'}</b>
                        <small>
                          {shipOptions.express.available
                            ? fr ? 'Nos transporteurs, tarif au poids du colis (par kilo), commande traitée à la main' : 'Our carriers, priced on the parcel weight (per kg), handled manually'
                            : shipOptions.express.reason ?? (fr ? 'Aucun tarif express pour ce pays' : 'No express rate for this country')}
                        </small>
                        {shipOptions.express.available && shipOptions.express.carriers.length > 0 && (
                          <small className="ship-from">
                            {fr ? 'dès' : 'from'} {store.formatPrice(
                              Math.min(...shipOptions.express.carriers.map((carrier) => carrier.priceMinor)),
                              shipOptions.express.carriers[0]?.currency,
                            )}
                          </small>
                        )}
                      </span>
                    </label>
                  </div>

                  {(() => {
                    const carriers = shipMethod === 'supplier' ? shipOptions.supplier.carriers : shipOptions.express.carriers;
                    if (!carriers.length) return null;
                    const current = carriers.find((carrier) => carrier.name === shipCarrier) ?? carriers[0];
                    const days = current.minDays !== null && current.maxDays !== null
                      ? (fr ? `${current.minDays}–${current.maxDays} jours ouvrés` : `${current.minDays}–${current.maxDays} business days`)
                      : current.aging;
                    const steps = current.weightGrams && current.perKgMinor
                      ? Math.max(1, Math.ceil(current.weightGrams / (current.stepGrams || 1000)))
                      : null;
                    return (
                      <div className="ship-detail">
                        <label className="sr-only" htmlFor="ship-carrier-select">{fr ? 'Transporteur' : 'Carrier'}</label>
                        <select
                          id="ship-carrier-select"
                          className="select select-sm ship-select"
                          value={current.name}
                          onChange={(event) => setShipCarrier(event.target.value)}
                        >
                          {carriers.map((carrier) => (
                            <option key={carrier.name} value={carrier.name}>
                              {carrier.name}
                              {carrier.minDays !== null && carrier.maxDays !== null ? ` · ${carrier.minDays}–${carrier.maxDays} j` : ''}
                              {', '}
                              {store.formatPrice(carrier.priceMinor, carrier.currency)}
                            </option>
                          ))}
                        </select>
                        <span className="ship-price">{store.formatPrice(current.priceMinor, current.currency)}</span>
                        <p className="ship-hint">
                          {[
                            days,
                            steps && current.weightGrams
                              ? `${fr ? 'colis' : 'parcel'} ${current.weightGrams >= 1000 ? `${(current.weightGrams / 1000).toFixed(2).replace('.', fr ? ',' : '.')} kg` : `${current.weightGrams} g`} · ${steps} × ${store.formatPrice(current.perKgMinor ?? 0, current.currency)}`
                              : null,
                            typeof current.taxesMinor === 'number' && current.taxesMinor > 0
                              ? (fr ? `taxes locales ${store.formatPrice(current.taxesMinor, current.currency)}` : `local taxes ${store.formatPrice(current.taxesMinor, current.currency)}`)
                              : null,
                            current.note,
                          ].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    );
                  })()}
                </>
              )}
            </section>
          )}

          <section className="checkout-section">
            <h2><span className="step-num">{hasPhysical ? '4' : '2'}</span> {fr ? 'Prix et conditions' : 'Price & terms'}</h2>
            <p className="muted" style={{ fontSize: '0.88rem' }}>{t('quoteRequired')}</p>
            {!quote && (
              <button className="btn btn-outline" onClick={requestQuote} disabled={quoteBusy || store.countryBusy || !canQuote || !shippingChosen}>
                {quoteBusy ? <><span className="spinner" /> …</> : <><Lock size={15} /> {t('prepareQuote')}</>}
              </button>
            )}
            {quote && !quoteExpired && (
              <div className="quote-banner">
                <span>{t('quoteValidUntil')} <strong>{new Date(quote.expiresAt).toLocaleTimeString(fr ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong></span>
                <span className="quote-countdown"><Clock size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{formatCountdown(quoteRemaining)}</span>
              </div>
            )}
            {quote && quoteExpired && (
              <div className="alert alert-warning">
                <div>
                  {t('quoteExpired')} <button className="text-btn" onClick={requestQuote}>{t('recalculate')}</button>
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
                {fr ? 'J’accepte les ' : 'I accept the '}
                <Link href={`/${locale}/legal/terms`} style={{ textDecoration: 'underline' }}>{fr ? 'conditions générales de vente' : 'terms of sale'}</Link>
                {fr
                  ? ' et, pour les produits numériques, je demande leur livraison immédiate et reconnais perdre mon droit de rétractation sur ces contenus une fois le téléchargement commencé.'
                  : ' and, for digital products, I request immediate delivery and acknowledge that I lose my right to cancel these items once downloading begins.'}
              </span>
            </label>
            {hasDomain && (
              <label className="checkbox-row" style={{ marginTop: 10 }}>
                <input type="checkbox" checked={renewalConsent} onChange={(e) => setRenewalConsent(e.target.checked)} />
                <span>
                  {fr
                    ? 'J’autorise Assavendo à conserver ce moyen de paiement et à le débiter pour renouveler mon domaine avant son expiration, au tarif en vigueur à ce moment-là. Je peux retirer cette autorisation à tout moment depuis mon compte.'
                    : 'I authorise Assavendo to keep this payment method and charge it to renew my domain before it expires, at the price in force at that time. I can withdraw this authorisation at any time from my account.'}
                </span>
              </label>
            )}
          </section>

          {payError && <div className="alert alert-error" role="alert" style={{ marginTop: 14 }}>{payError}</div>}
        </div>

        <aside className="summary-card">
          <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{t('orderSummary')}</h2>
          {pricing.lines.map((line) => (
            <div key={line.key} className="summary-row" style={{ alignItems: 'flex-start' }}>
              <span style={{ fontSize: '0.86rem' }}>
                {line.title}
                {line.variantName ? ` (${line.variantName})` : ''} × {line.quantity}
                {line.customerInput ? (
                  <span className="muted" style={{ display: 'block', fontSize: '0.8rem' }}>{line.customerInput}</span>
                ) : null}
              </span>
              <strong style={{ whiteSpace: 'nowrap', fontSize: '0.86rem' }}>{money(line.lineTotalMinor, line.currency)}</strong>
            </div>
          ))}
          <div className="summary-row" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <span>{t('subtotal')}</span>
            <strong>{formatMinor((quote ?? pricing).display.subtotalMinor, currency, locale)}</strong>
          </div>
          {(quote ?? pricing).display.discountMinor > 0 && (
            <div className="summary-row discount">
              <span>{t('discount')}</span>
              <strong>−{formatMinor((quote ?? pricing).display.discountMinor, currency, locale)}</strong>
            </div>
          )}
          {(hasPhysical || shippingShownMinor > 0) && (
            <div className="summary-row">
              <span>
                {t('shipping')}
                {shippingLabel && (
                  <small className="summary-note" style={{ display: 'block', margin: 0 }}>
                    {shippingLabel}
                  </small>
                )}
              </span>
              <span>{formatMinor(shippingShownMinor, currency, locale)}</span>
            </div>
          )}
          <div className="summary-row">
            <span>{t('tax')}</span>
            <span className="summary-note" style={{ margin: 0 }}>{hasPhysical ? (fr ? 'Calculées au paiement selon le pays de livraison' : 'Calculated at payment from the delivery country') : (fr ? 'Calculées au paiement' : 'Calculated at payment')}</span>
          </div>
          <div className="summary-row total">
            <span>Total</span>
            <strong>{formatMinor(totalShownMinor, currency, locale)}</strong>
          </div>

          {checkoutPaused && (
            <div className="alert alert-warning" role="status" style={{ marginBottom: 12 }}>
              <TriangleAlert size={16} />
              <div>{fr ? 'Les ventes en ligne sont en pause pour quelques minutes. Votre panier reste intact : rien n’a été débité, et le paiement revient dès la reprise.' : 'Online sales are paused for now. Your cart is kept; payment will be available again shortly.'}</div>
            </div>
          )}
          <button className="btn btn-primary btn-block btn-lg" onClick={handlePay} disabled={payBusy || !quote || quoteExpired || checkoutPaused}>
            {payBusy ? <><span className="spinner" /> {fr ? 'Redirection…' : 'Redirecting…'}</> : <>{t('payNow')} <ArrowRight size={17} /></>}
          </button>
          <p className="summary-note">
            <ShieldCheck size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
            {t('paymentSecureNote')}
          </p>
        </aside>
      </div>
    </div>
  );
}
