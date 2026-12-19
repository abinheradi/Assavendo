/**
 * Shape of `POST /api/shipping/options`, shared by the server module and the client components.
 *
 * Kept free of any server import so the storefront can type the payload without pulling Supabase
 * (or the supplier API) into the browser bundle.
 */

export interface ShipCarrier {
  /** Carrier name for the supplier API, or the shipping-rule name for express. */
  name: string;
  priceMinor: number;
  currency: string;
  minDays: number | null;
  maxDays: number | null;
  aging: string | null;
  /** True when this carrier can be booked without a human. */
  auto: boolean;
  note: string | null;
  /** Supplier carriers: local taxes the supplier announces on delivery. */
  taxesMinor?: number | null;
  /** Express rules: parcel weight and the rate that produced the price. */
  weightGrams?: number | null;
  baseMinor?: number;
  perKgMinor?: number;
  stepGrams?: number;
}

export interface ShipOptions {
  country: string | null;
  method: 'supplier' | 'express';
  supplier: {
    available: boolean;
    automated: boolean;
    autoEnabled: boolean;
    balance: number | null;
    currency: string;
    carriers: ShipCarrier[];
    reason: string | null;
  };
  express: {
    available: boolean;
    carriers: ShipCarrier[];
    reason: string | null;
  };
}

export interface ShippingChoice {
  method: 'supplier' | 'express';
  carrier: string;
  /** Quoted price, base currency minor units — what the cart total previews. */
  priceMinor?: number;
  currency?: string;
  minDays?: number | null;
  maxDays?: number | null;
}

/** One carrier selected from a list; the checkout stores it as the order's shipping method. */
export function carrierLabel(carrier: ShipCarrier, locale: 'fr' | 'en'): string {
  const days = carrier.minDays !== null && carrier.maxDays !== null
    ? (locale === 'fr' ? `${carrier.minDays}–${carrier.maxDays} j` : `${carrier.minDays}–${carrier.maxDays} d`)
    : carrier.aging ?? '';
  return days ? `${carrier.name} · ${days}` : carrier.name;
}
