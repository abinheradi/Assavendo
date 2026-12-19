/**
 * Where the visitor actually is, for the display currency and the delivery country.
 *
 * Vercel's `x-vercel-ip-country` is only as good as the IP route: mobile carriers and corporate
 * proxies regularly exit in another country, which is how a buyer in Dar es Salaam ended up with
 * euro prices. The browser knows better, so two client-side signals are used first:
 *
 *   1. the IANA time zone (Africa/Dar_es_Salaam → TZ) — the most reliable local hint;
 *   2. the region of the browser language (fr-TZ → TZ), used when the zone is unknown.
 *
 * The server value stays the last fallback. Nothing here is security-sensitive: it only picks a
 * display currency and preselects a delivery country the buyer can always change.
 */

const ZONE_COUNTRY: Record<string, string> = {
  // Africa
  'Africa/Dar_es_Salaam': 'TZ', 'Africa/Nairobi': 'KE', 'Africa/Kampala': 'UG', 'Africa/Kigali': 'RW',
  'Africa/Johannesburg': 'ZA', 'Africa/Lagos': 'NG', 'Africa/Accra': 'GH', 'Africa/Cairo': 'EG',
  'Africa/Casablanca': 'MA', 'Africa/El_Aaiun': 'MA', 'Africa/Addis_Ababa': 'ET', 'Africa/Mogadishu': 'SO',
  'Africa/Khartoum': 'SD', 'Africa/Algiers': 'DZ', 'Africa/Tunis': 'TN', 'Africa/Tripoli': 'LY',
  'Africa/Dakar': 'SN', 'Africa/Abidjan': 'CI', 'Africa/Douala': 'CM', 'Africa/Lusaka': 'ZM',
  'Africa/Harare': 'ZW', 'Africa/Maputo': 'MZ', 'Africa/Porto-Novo': 'BJ', 'Africa/Bujumbura': 'BI',
  'Africa/Kinshasa': 'CD', 'Africa/Brazzaville': 'CG', 'Africa/Libreville': 'GA', 'Africa/Gaborone': 'BW',
  'Africa/Windhoek': 'NA', 'Africa/Maseru': 'LS', 'Africa/Mbabane': 'SZ', 'Indian/Antananarivo': 'MG',
  'Indian/Mauritius': 'MU', 'Africa/Asmara': 'ER', 'Africa/Djibouti': 'DJ',
  // Europe
  'Europe/Paris': 'FR', 'Europe/Berlin': 'DE', 'Europe/Madrid': 'ES', 'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL', 'Europe/Brussels': 'BE', 'Europe/Vienna': 'AT', 'Europe/Dublin': 'IE',
  'Europe/Lisbon': 'PT', 'Atlantic/Madeira': 'PT', 'Europe/Helsinki': 'FI', 'Europe/Athens': 'GR',
  'Europe/Nicosia': 'CY', 'Europe/Tallinn': 'EE', 'Europe/Riga': 'LV', 'Europe/Vilnius': 'LT',
  'Europe/Malta': 'MT', 'Europe/Bratislava': 'SK', 'Europe/Ljubljana': 'SI', 'Europe/Zagreb': 'HR',
  'Europe/London': 'GB', 'Europe/Guernsey': 'GB', 'Europe/Jersey': 'GB', 'Europe/Isle_of_Man': 'GB',
  'Europe/Gibraltar': 'GI', 'Europe/Oslo': 'NO', 'Europe/Stockholm': 'SE', 'Europe/Copenhagen': 'DK',
  'Europe/Warsaw': 'PL', 'Europe/Prague': 'CZ', 'Europe/Budapest': 'HU', 'Europe/Bucharest': 'RO',
  'Europe/Sofia': 'BG', 'Atlantic/Reykjavik': 'IS', 'Europe/Kyiv': 'UA', 'Europe/Kiev': 'UA',
  'Europe/Istanbul': 'TR', 'Europe/Zurich': 'CH', 'Europe/Luxembourg': 'LU', 'Europe/Monaco': 'MC',
  'Europe/Moscow': 'RU', 'Europe/Belgrade': 'RS', 'Europe/Sarajevo': 'BA', 'Europe/Skopje': 'MK',
  'Europe/Podgorica': 'ME', 'Europe/Tirane': 'AL', 'Europe/Chisinau': 'MD',
  // Middle East
  'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW', 'Asia/Bahrain': 'BH',
  'Asia/Muscat': 'OM', 'Asia/Amman': 'JO', 'Asia/Beirut': 'LB', 'Asia/Jerusalem': 'IL', 'Asia/Tel_Aviv': 'IL',
  'Asia/Baghdad': 'IQ', 'Asia/Tehran': 'IR',
  // Asia
  'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Karachi': 'PK', 'Asia/Dhaka': 'BD',
  'Asia/Shanghai': 'CN', 'Asia/Urumqi': 'CN', 'Asia/Hong_Kong': 'HK', 'Asia/Macau': 'MO',
  'Asia/Tokyo': 'JP', 'Asia/Seoul': 'KR', 'Asia/Singapore': 'SG', 'Asia/Kuala_Lumpur': 'MY',
  'Asia/Jakarta': 'ID', 'Asia/Makassar': 'ID', 'Asia/Manila': 'PH', 'Asia/Bangkok': 'TH',
  'Asia/Ho_Chi_Minh': 'VN', 'Asia/Saigon': 'VN', 'Asia/Taipei': 'TW', 'Asia/Yangon': 'MM',
  'Asia/Colombo': 'LK', 'Asia/Kathmandu': 'NP', 'Asia/Kabul': 'AF', 'Asia/Tashkent': 'UZ',
  'Asia/Almaty': 'KZ', 'Asia/Baku': 'AZ', 'Asia/Tbilisi': 'GE', 'Asia/Yerevan': 'AM',
  // Americas
  'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US', 'America/Los_Angeles': 'US',
  'America/Phoenix': 'US', 'America/Anchorage': 'US', 'Pacific/Honolulu': 'US', 'America/Detroit': 'US',
  'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Edmonton': 'CA', 'America/Winnipeg': 'CA',
  'America/Halifax': 'CA', 'America/St_Johns': 'CA', 'America/Mexico_City': 'MX', 'America/Monterrey': 'MX',
  'America/Tijuana': 'MX', 'America/Sao_Paulo': 'BR', 'America/Manaus': 'BR', 'America/Argentina/Buenos_Aires': 'AR',
  'America/Santiago': 'CL', 'America/Bogota': 'CO', 'America/Lima': 'PE', 'America/Caracas': 'VE',
  'America/Panama': 'PA', 'America/Guatemala': 'GT', 'America/Santo_Domingo': 'DO', 'America/Havana': 'CU',
  // Oceania
  'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU', 'Australia/Brisbane': 'AU', 'Australia/Perth': 'AU',
  'Australia/Adelaide': 'AU', 'Australia/Hobart': 'AU', 'Pacific/Auckland': 'NZ', 'Pacific/Fiji': 'FJ',
};

export function countryFromTimeZone(timeZone?: string | null): string | null {
  if (!timeZone) return null;
  const direct = ZONE_COUNTRY[timeZone];
  if (direct) return direct;
  /* Some platforms report a zone with a suffix (…/UTC, Etc/…): retry on the last segment. */
  const tail = timeZone.split('/').pop();
  if (!tail) return null;
  const match = Object.keys(ZONE_COUNTRY).find((key) => key.endsWith(`/${tail}`));
  return match ? ZONE_COUNTRY[match] : null;
}

export function countryFromLanguage(language?: string | null): string | null {
  if (!language) return null;
  const region = language.replace('_', '-').split('-').pop();
  return region && /^[A-Za-z]{2}$/i.test(region) ? region.toUpperCase() : null;
}

/** Best client-side guess of the visitor's country, or null when nothing is usable. */
export function detectCountry(): string | null {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const fromZone = countryFromTimeZone(zone);
    if (fromZone) return fromZone;
    const languages = typeof navigator !== 'undefined' ? [navigator.language, ...(navigator.languages ?? [])] : [];
    for (const language of languages) {
      const fromLanguage = countryFromLanguage(language);
      if (fromLanguage) return fromLanguage;
    }
  } catch {
    /* Intl unavailable: the server-side country stays in charge */
  }
  return null;
}
