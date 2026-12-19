'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, Truck } from 'lucide-react';
import { useStore } from './store-provider';
import { carrierLabel, type ShipCarrier, type ShipOptions } from '../../lib/shipping/types';

/**
 * « Mode de livraison » — the two services the shop really offers, priced for the destination.
 *
 * Shown on the product page (quoting a single product that is not in the cart yet) and in the
 * cart (quoting the cart itself). The choice is remembered across pages and pre-selected at
 * checkout, so the buyer never has to make the same decision twice.
 *
 * Long lists stay readable: the carriers live in a native select (small type) and the details of
 * the chosen one are printed underneath.
 */
export function ShippingChooser({
  preview,
  title,
  compact = false,
}: {
  /** Quote one product instead of the cart: `{ productId, variantId?, quantity? }`. */
  preview?: { productId: string; variantId?: string | null; quantity?: number } | null;
  title?: string;
  compact?: boolean;
}) {
  const store = useStore();
  const locale = store.locale === 'en' ? 'en' : 'fr';
  const fr = locale === 'fr';
  const [options, setOptions] = useState<ShipOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(false);
  const [nonce, setNonce] = useState(0);

  const country = store.country ?? store.pricing?.countryCode ?? '';
  const signature = useMemo(() => {
    if (preview) return `p:${preview.productId}:${preview.variantId ?? ''}:${preview.quantity ?? 1}`;
    const lines = store.pricing?.lines.map((line) => `${line.key}:${line.quantity}`).join('|') ?? '';
    return `c:${lines}`;
  }, [preview, store.pricing?.lines]);

  useEffect(() => {
    if (!country) {
      setOptions(null);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setFailure(false);

    const quote = async () => {
      try {
        const res = await fetch('/api/shipping/options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            locale,
            country,
            ...(preview
              ? { preview: { productId: preview.productId, variantId: preview.variantId ?? null, quantity: preview.quantity ?? 1 } }
              : {}),
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data?.options) {
          setFailure(true);
          setOptions(null);
          return;
        }
        setOptions(data.options as ShipOptions);
      } catch {
        if (!cancelled) {
          setFailure(true);
          setOptions(null);
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    };

    /* A preview follows the quantity picker: wait until the buyer stops clicking before quoting
       the supplier (every quote is a real API call). */
    const timer = setTimeout(() => { void quote(); }, preview ? 450 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country, locale, signature, nonce]);

  const suppliers = options?.supplier.carriers ?? [];
  const express = options?.express.carriers ?? [];

  /* The remembered choice wins, as long as that carrier still serves this destination. */
  const remembered = store.shippingChoice;
  const method: 'supplier' | 'express' = useMemo(() => {
    if (remembered?.method === 'express' && express.length) return 'express';
    if (remembered?.method === 'supplier' && suppliers.length) return 'supplier';
    if (options?.method === 'express' && express.length) return 'express';
    return suppliers.length ? 'supplier' : 'express';
  }, [remembered, options?.method, suppliers.length, express.length]);

  const carriers = method === 'supplier' ? suppliers : express;
  const selected = useMemo(() => {
    if (remembered && remembered.method === method) {
      const match = carriers.find((carrier) => carrier.name === remembered.carrier);
      if (match) return match;
    }
    return carriers[0] ?? null;
  }, [remembered, method, carriers]);

  /* Persist the effective choice so the checkout opens on the same service. */
  const commit = useCallback((nextMethod: 'supplier' | 'express', carrier: ShipCarrier | null) => {
    if (!carrier) return;
    store.setShippingChoice({
      method: nextMethod,
      carrier: carrier.name,
      priceMinor: carrier.priceMinor,
      currency: carrier.currency,
      minDays: carrier.minDays,
      maxDays: carrier.maxDays,
    });
  }, [store]);

  useEffect(() => {
    if (!selected) return;
    if (remembered?.method === method && remembered.carrier === selected.name) return;
    commit(method, selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.name, method]);

  const pickMethod = (next: 'supplier' | 'express') => {
    const list = next === 'supplier' ? suppliers : express;
    if (!list.length) return;
    commit(next, list[0]);
  };

  const pickCarrier = (name: string) => {
    const carrier = carriers.find((entry) => entry.name === name);
    if (carrier) commit(method, carrier);
  };

  const detail = (carrier: ShipCarrier | null) => {
    if (!carrier) return null;
    const parts: string[] = [];
    if (carrier.minDays !== null && carrier.maxDays !== null) {
      parts.push(fr ? `${carrier.minDays}–${carrier.maxDays} jours ouvrés` : `${carrier.minDays}–${carrier.maxDays} business days`);
    } else if (carrier.aging) {
      parts.push(carrier.aging);
    }
    if (typeof carrier.weightGrams === 'number' && carrier.weightGrams > 0 && carrier.perKgMinor) {
      const kg = carrier.weightGrams / 1000;
      const weight = carrier.weightGrams >= 1000
        ? `${kg.toFixed(kg >= 10 ? 1 : 2).replace(/\.?0+$/, '').replace('.', fr ? ',' : '.')} kg`
        : `${carrier.weightGrams} g`;
      const steps = Math.max(1, Math.ceil(carrier.weightGrams / (carrier.stepGrams || 1000)));
      parts.push(`${fr ? 'colis' : 'parcel'} ${weight} · ${steps} × ${store.formatPrice(carrier.perKgMinor, carrier.currency)}/${(carrier.stepGrams || 1000) === 1000 ? 'kg' : 'step'}`);
    }
    if (typeof carrier.taxesMinor === 'number' && carrier.taxesMinor > 0) {
      parts.push(fr ? `taxes locales ${store.formatPrice(carrier.taxesMinor, carrier.currency)}` : `local taxes ${store.formatPrice(carrier.taxesMinor, carrier.currency)}`);
    }
    if (carrier.note) parts.push(carrier.note);
    return parts.join(' · ');
  };

  const headTitle = title ?? (fr ? 'Mode de livraison' : 'Delivery method');

  if (!country) {
    return (
      <div className={`ship-chooser${compact ? ' is-compact' : ''}`}>
        <div className="ship-chooser-head">
          <Truck size={15} aria-hidden="true" />
          <b>{headTitle}</b>
        </div>
        <p className="ship-hint">
          {fr
            ? 'Choisissez votre pays de livraison pour voir les transporteurs réels et leurs tarifs.'
            : 'Choose your delivery country to see the real carriers and their rates.'}
        </p>
      </div>
    );
  }

  return (
    <div className={`ship-chooser${compact ? ' is-compact' : ''}`}>
      <div className="ship-chooser-head">
        <Truck size={15} aria-hidden="true" />
        <b>{headTitle}</b>
        <span className="ship-country">{country}</span>
        {busy && <Loader2 size={13} className="spin" aria-hidden="true" />}
      </div>

      {failure && (
        <div className="ship-hint ship-hint-warn" role="status">
          <span>{fr ? 'Transporteurs indisponibles pour cette destination.' : 'Carriers unavailable for this destination.'}</span>
          <button type="button" className="text-btn" onClick={() => setNonce((value) => value + 1)}>
            <RefreshCw size={12} aria-hidden="true" /> {fr ? 'Réessayer' : 'Try again'}
          </button>
        </div>
      )}

      {!failure && (
        <>
          <div className="ship-methods" role="radiogroup" aria-label={headTitle}>
            <button
              type="button"
              role="radio"
              aria-checked={method === 'supplier'}
              className={`ship-method${method === 'supplier' ? ' is-on' : ''}`}
              disabled={!suppliers.length}
              onClick={() => pickMethod('supplier')}
            >
              <b>{fr ? 'Fournisseur' : 'Supplier'}</b>
              <small>
                {suppliers.length
                  ? `${fr ? 'dès' : 'from'} ${store.formatPrice(Math.min(...suppliers.map((c) => c.priceMinor)), suppliers[0].currency)}`
                  : (options?.supplier.reason ?? (fr ? 'indisponible' : 'unavailable'))}
              </small>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={method === 'express'}
              className={`ship-method${method === 'express' ? ' is-on' : ''}`}
              disabled={!express.length}
              onClick={() => pickMethod('express')}
            >
              <b>{fr ? 'Express' : 'Express'}</b>
              <small>
                {express.length
                  ? `${fr ? 'dès' : 'from'} ${store.formatPrice(Math.min(...express.map((c) => c.priceMinor)), express[0].currency)}`
                  : (options?.express.reason ?? (fr ? 'indisponible' : 'unavailable'))}
              </small>
            </button>
          </div>

          {carriers.length > 0 && (
            <div className="ship-carrier-pick">
              <label className="sr-only" htmlFor={`ship-select-${method}`}>{fr ? 'Transporteur' : 'Carrier'}</label>
              <select
                id={`ship-select-${method}`}
                className="select select-sm ship-select"
                value={selected?.name ?? ''}
                onChange={(event) => pickCarrier(event.target.value)}
              >
                {carriers.map((carrier) => (
                  <option key={carrier.name} value={carrier.name}>
                    {carrierLabel(carrier, locale)} — {store.formatPrice(carrier.priceMinor, carrier.currency)}
                  </option>
                ))}
              </select>
              {selected && <span className="ship-price">{store.formatPrice(selected.priceMinor, selected.currency)}</span>}
            </div>
          )}

          {selected && detail(selected) && <p className="ship-hint">{detail(selected)}</p>}

          {!carriers.length && (
            <p className="ship-hint">
              {method === 'supplier'
                ? (options?.supplier.reason ?? (fr ? 'Aucun transporteur fournisseur pour ce pays.' : 'No supplier carrier for this country.'))
                : (options?.express.reason ?? (fr ? 'Aucun tarif express pour ce pays.' : 'No express rate for this country.'))}
            </p>
          )}
        </>
      )}
    </div>
  );
}
