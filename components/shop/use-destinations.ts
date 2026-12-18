'use client';

import { useEffect, useState } from 'react';
import { SHOP_COUNTRIES } from '../../lib/commerce/options';
import { countryName } from '../../lib/format';

/**
 * Countries a customer can pick: the store's shortlist first (keeps the familiar order), then
 * every destination the active shipping rules accept — and the full ISO table as soon as one
 * rule is worldwide ("ALL" typed in the admin). Never narrower than the shortlist, so digital
 * orders keep working while physical destinations grow.
 */
export function useDestinationCountries(locale: string): string[] {
  const [countries, setCountries] = useState<string[]>([...SHOP_COUNTRIES]);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/shipping/countries', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { countries?: unknown } | null) => {
        if (cancelled || !data || !Array.isArray(data.countries)) return;
        const extra = (data.countries as string[])
          .map((code) => String(code).trim().toUpperCase())
          .filter((code) => /^[A-Z]{2}$/.test(code));
        const merged: string[] = [...SHOP_COUNTRIES];
        for (const code of extra) if (!merged.includes(code)) merged.push(code);
        const shortlist: readonly string[] = SHOP_COUNTRIES;
        merged.sort((a, b) => {
          const ia = shortlist.indexOf(a);
          const ib = shortlist.indexOf(b);
          if (ia !== -1 && ib !== -1) return ia - ib;
          if (ia !== -1) return -1;
          if (ib !== -1) return 1;
          return countryName(a, locale).localeCompare(countryName(b, locale));
        });
        setCountries(merged);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [locale]);
  return countries;
}
