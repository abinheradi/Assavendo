/** Display currencies offered in the storefront selector (Stripe-supported settlement set). */
export const DISPLAY_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'SEK', 'NOK', 'DKK', 'NZD', 'SGD', 'HKD',
  'JPY', 'INR', 'MXN', 'BRL', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'AED', 'SAR', 'ZAR',
  'NGN', 'KES', 'TZS', 'UGX', 'THB', 'MYR', 'IDR', 'PHP', 'VND', 'ILS', 'KRW',
] as const;

/** ISO-3166 alpha-2 countries used in shipping / billing selects. */
export const SHOP_COUNTRIES = [
  'FR', 'BE', 'LU', 'CH', 'DE', 'AT', 'ES', 'IT', 'NL', 'PT', 'IE', 'FI', 'GR', 'CY', 'EE', 'LV', 'LT', 'MT', 'SK', 'SI', 'HR',
  'GB', 'NO', 'SE', 'DK', 'PL', 'CZ', 'HU', 'RO', 'BG', 'IS',
  'US', 'CA', 'MX', 'BR', 'AR', 'CL', 'CO', 'PE',
  'AE', 'SA', 'TR', 'EG', 'MA', 'ZA', 'NG', 'KE', 'TZ', 'UG', 'RW', 'GH',
  'IN', 'PK', 'BD', 'CN', 'HK', 'JP', 'KR', 'SG', 'MY', 'ID', 'PH', 'TH', 'VN', 'AU', 'NZ', 'IL', 'UA', 'RU',
] as const;

export const EU_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);
