import { currencyExponent } from './money';

export function formatMinor(minor: number | string | null | undefined, currency: string, locale: string = 'fr'): string {
  const value = Number(minor ?? 0);
  const code = (currency || 'USD').trim().toUpperCase();
  if (!Number.isFinite(value)) return '—';
  try {
    const exp = currencyExponent(code);
    return new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: exp,
      maximumFractionDigits: exp,
    }).format(value / 10 ** exp);
  } catch {
    return `${(value / 100).toFixed(2)} ${code}`;
  }
}

export function formatDate(value: string | null | undefined, locale: string = 'fr', withTime = false): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
}

export function formatQuantity(qty: number | string, locale: string = 'fr'): string {
  const value = Number(qty);
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale === 'fr' ? 'fr-FR' : 'en-US', { maximumFractionDigits: 3 }).format(value);
}

export function formatCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return '0:00';
  const totalSeconds = Math.floor(msRemaining / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function countryName(code: string, locale: string = 'fr'): string {
  try {
    return new Intl.DisplayNames([locale === 'fr' ? 'fr' : 'en'], { type: 'region' }).of(code.toUpperCase()) || code;
  } catch {
    return code;
  }
}

export function currencyName(code: string, locale: string = 'fr'): string {
  try {
    return new Intl.DisplayNames([locale === 'fr' ? 'fr' : 'en'], { type: 'currency' }).of(code.toUpperCase()) || code;
  } catch {
    return code;
  }
}
