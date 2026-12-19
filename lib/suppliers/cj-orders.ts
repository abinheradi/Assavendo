import { cjAccessToken, cjMissingEnv } from './cj';
import { SupplierImportError } from './types';

/**
 * CJ Dropshipping order API (the "buy for me" side of the account).
 *
 * The import adapter reads products; this module spends money, so every call is explicit and
 * every step keeps its own name: quote the freight, create the order, then pay it from the
 * balance. Nothing is invented — the variant ids, the carrier and the price all come back from
 * CJ before anything is submitted.
 *
 * Endpoints used:
 *   GET  /shopping/pay/getBalance            → balance in USD
 *   GET  /product/variant/query              → vid for a SKU (createOrder accepts sku, freight does not)
 *   POST /logistic/freightCalculate          → available carriers and their price
 *   POST /shopping/order/createOrderV2        → creates the order (payType 3 = do not pay yet)
 *   POST /shopping/pay/payBalance             → pays a created order from the balance
 */

const BASE = 'https://developers.cjdropshipping.com/api2.0/v1';
const TIMEOUT_MS = 25_000;

interface Envelope {
  code?: number | string;
  result?: boolean;
  success?: boolean;
  message?: string;
  data?: unknown;
}

export function cjOrderingMissingEnv(): string[] {
  return cjMissingEnv();
}

export function cjToken(): Promise<string> {
  return cjAccessToken(TIMEOUT_MS);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(source: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function number(source: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = source[key];
    const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[^\d.-]/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        'CJ-Access-Token': token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...((init.headers as Record<string, string> | undefined) ?? {}),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new SupplierImportError('Connexion à CJ Dropshipping impossible.', 'cj_network', 502);
  }
  const payload = (await response.json().catch(() => null)) as Envelope | null;
  const failed = !response.ok || !payload || payload.result === false || payload.success === false;
  if (failed) {
    const message = payload?.message ? String(payload.message) : `CJ a répondu ${response.status}`;
    throw new SupplierImportError(`CJ Dropshipping : ${message}`, `cj_${String(payload?.code ?? response.status)}`, 502);
  }
  return payload?.data as T;
}

/** English country name, which createOrderV2 wants next to the ISO code. */
export function countryName(code: string): string {
  const iso = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) return code.trim();
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    return names.of(iso) ?? iso;
  } catch {
    return iso;
  }
}

export interface CjBalance {
  amount: number;
  currency: string;
}

/** Balance available to pay orders. */
export async function cjGetBalance(token: string): Promise<CjBalance> {
  const data = asRecord(await call<unknown>(token, '/shopping/pay/getBalance', { method: 'GET' }));
  const amount = data ? number(data, 'amount', 'balance', 'availableAmount') : null;
  if (amount === null) throw new SupplierImportError('CJ n’a pas renvoyé de solde exploitable.', 'cj_balance', 502);
  return { amount, currency: 'USD' };
}

export interface CjVariantRef {
  vid: string;
  sku: string;
  name: string;
  price: number | null;
}

/** Resolves the CJ variant id behind a SKU: freight quoting refuses a SKU, orders accept both. */
export async function cjVariantBySku(token: string, sku: string): Promise<CjVariantRef | null> {
  if (!sku) return null;
  const data = await call<unknown>(token, `/product/variant/query?variantSku=${encodeURIComponent(sku)}`, { method: 'GET' });
  const rows = Array.isArray(data) ? data : asRecord(data) ? [data] : [];
  for (const raw of rows) {
    const row = asRecord(raw);
    if (!row) continue;
    const vid = text(row, 'vid', 'variantId');
    if (!vid) continue;
    return {
      vid,
      sku: text(row, 'variantSku', 'sku') || sku,
      name: text(row, 'variantNameEn', 'variantName', 'variantStandard'),
      price: number(row, 'variantSellPrice', 'variantPrice'),
    };
  }
  return null;
}

export interface CjFreightOption {
  logisticName: string;
  /** Freight price in USD, as quoted by the supplier. */
  price: number;
  aging: string;
  /** Local taxes the carrier collects on delivery, when CJ announces them (USD). */
  taxesFee: number | null;
}

/** Carrier options for a parcel, cheapest first. */
export async function cjFreightQuote(
  token: string,
  input: { fromCountry: string; toCountry: string; zip?: string | null; items: Array<{ vid: string; quantity: number }> },
): Promise<CjFreightOption[]> {
  if (!input.items.length) return [];
  const body: Record<string, unknown> = {
    startCountryCode: (input.fromCountry || 'CN').toUpperCase(),
    endCountryCode: input.toCountry.toUpperCase(),
    products: input.items.map((item) => ({ vid: item.vid, quantity: item.quantity })),
  };
  if (input.zip) body.zip = input.zip;
  const data = await call<unknown>(token, '/logistic/freightCalculate', { method: 'POST', body: JSON.stringify(body) });
  const rows = Array.isArray(data) ? data : [];
  const options: CjFreightOption[] = [];
  for (const raw of rows) {
    const row = asRecord(raw);
    if (!row) continue;
    const logisticName = text(row, 'logisticName', 'logisticNameEn');
    const price = number(row, 'logisticPrice', 'totalPostageFee');
    if (!logisticName || price === null) continue;
    const taxes = number(row, 'taxesFee', 'taxFee');
    options.push({ logisticName, price, aging: text(row, 'logisticAging', 'aging'), taxesFee: taxes && taxes > 0 ? taxes : null });
  }
  return options.sort((a, b) => a.price - b.price);
}

export interface CjOrderAddress {
  fullName: string;
  line1: string;
  line2?: string | null;
  city: string;
  region?: string | null;
  postalCode?: string | null;
  countryCode: string;
  phone?: string | null;
  email?: string | null;
}

export interface CjOrderLine {
  vid?: string | null;
  sku: string;
  quantity: number;
}

export interface CjCreatedOrder {
  orderId: string;
  orderNumber: string;
  raw: unknown;
}

/**
 * Creates the order. `pay: false` leaves it unpaid inside CJ (reviewable in the CJ account),
 * `pay: true` lets CJ deduct the amount from the balance in the same request.
 */
export async function cjCreateOrder(
  token: string,
  input: {
    orderNumber: string;
    address: CjOrderAddress;
    items: CjOrderLine[];
    logisticName: string;
    fromCountry: string;
    remark?: string | null;
    pay: boolean;
  },
): Promise<CjCreatedOrder> {
  const body: Record<string, unknown> = {
    orderNumber: input.orderNumber,
    shippingCountryCode: input.address.countryCode.toUpperCase(),
    shippingCountry: countryName(input.address.countryCode),
    shippingCustomerName: input.address.fullName,
    shippingAddress: input.address.line1,
    shippingCity: input.address.city,
    shippingProvince: input.address.region || input.address.city,
    logisticName: input.logisticName,
    fromCountryCode: (input.fromCountry || 'CN').toUpperCase(),
    payType: input.pay ? 2 : 3,
    products: input.items.map((item) => ({
      ...(item.vid ? { vid: item.vid } : {}),
      sku: item.sku,
      quantity: item.quantity,
    })),
  };
  if (input.address.line2) body.shippingAddress2 = input.address.line2;
  if (input.address.postalCode) body.shippingZip = input.address.postalCode;
  if (input.address.phone) body.shippingPhone = input.address.phone;
  if (input.address.email) body.email = input.address.email;
  if (input.remark) body.remark = input.remark.slice(0, 500);

  const data = asRecord(await call<unknown>(token, '/shopping/order/createOrderV2', { method: 'POST', body: JSON.stringify(body) }));
  const orderId = data ? text(data, 'orderId', 'cjOrderId', 'orderNum', 'shipmentOrderId') : '';
  if (!orderId) throw new SupplierImportError('CJ a accepté la demande sans renvoyer d’identifiant de commande.', 'cj_no_order_id', 502);
  return { orderId, orderNumber: data ? text(data, 'orderNumber') || input.orderNumber : input.orderNumber, raw: data };
}

/** Pays an already created order from the CJ balance. "Already paid" is not an error. */
export async function cjPayOrder(token: string, orderId: string): Promise<void> {
  try {
    await call<unknown>(token, '/shopping/pay/payBalance', { method: 'POST', body: JSON.stringify({ orderId }) });
  } catch (error) {
    const code = error instanceof SupplierImportError ? error.code : '';
    /* 7003 / 100210 mean the order is already settled, which is the outcome we wanted. */
    if (code === 'cj_7003' || code === 'cj_100210') return;
    throw error;
  }
}
