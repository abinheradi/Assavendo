/**
 * Contacts DomainNameAPI.
 *
 * DNA exige quatre rôles (Registrant, Admin, Tech, Billing) et refuse un domaine dont les
 * contacts ne tiennent pas la route. Le plus fréquent : un pays mal orthographié, un
 * `phoneCountryCode` avec un `+`, ou un `state` vide alors que l'extension en demande un.
 * On applique donc les règles de DNA **avant** l'appel : une erreur ici coûte une phrase
 * claire à l'écran, une erreur chez DNA coûte un domaine payé mais pas créé.
 *
 * Source : https://www.domainnameapi.com/docs/contacts/
 */
import { ISO_COUNTRIES } from '../commerce/iso-countries';

export interface RegistrantInput {
  fullName: string;
  company?: string | null;
  email: string;
  address: string;
  address2?: string | null;
  city: string;
  state?: string | null;
  postalCode: string;
  /** ISO 3166-1 alpha-2, insensible à la casse à l'entrée. */
  country: string;
  phoneCountryCode: string;
  phone: string;
}

export interface DnaContact {
  contactType: 'Registrant' | 'Admin' | 'Tech' | 'Billing';
  firstName: string;
  lastName: string;
  companyName: string;
  eMail: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phoneCountryCode: string;
  phone: string;
}

export type ContactProblem = 'name' | 'email' | 'address' | 'city' | 'state' | 'postalCode' | 'country' | 'phone';

const COUNTRY_SET = new Set(ISO_COUNTRIES);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Ne garde que ce que le registre accepte : lettres, espaces et ponctuation courante. */
function letters(value: unknown): string {
  return String(value ?? '')
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ .,'&-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function line(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9 .,:/#()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function digits(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}

export interface ContactResult {
  ok: boolean;
  contacts: DnaContact[];
  problem?: ContactProblem;
}

/**
 * Un seul contact, dupliqué sur les quatre rôles : c'est ce que font la plupart des
 * revendeurs, et DNA remplit les rôles manquants à partir du premier contact envoyé.
 */
export function buildDnaContacts(input: RegistrantInput): ContactResult {
  const words = letters(input.fullName).split(' ').filter(Boolean);
  const firstName = words[0] ?? '';
  const lastName = words.slice(1).join(' ');
  if (firstName.length < 2 || lastName.length < 2) return { ok: false, contacts: [], problem: 'name' };

  const email = String(input.email ?? '').trim().toLowerCase().slice(0, 256);
  if (!EMAIL_RE.test(email)) return { ok: false, contacts: [], problem: 'email' };

  const address = line([input.address, input.address2].filter(Boolean).join(' '), 256);
  if (address.length < 4) return { ok: false, contacts: [], problem: 'address' };

  const city = line(input.city, 80);
  if (city.length < 2) return { ok: false, contacts: [], problem: 'city' };

  /* DNA refuse un `state` vide et conseille de répéter la ville quand le pays n'a pas
     d'États fédérés — cas de la Tanzanie et de la France. */
  const state = line(input.state || '', 80) || city;
  if (state.length < 2) return { ok: false, contacts: [], problem: 'state' };

  const postalCode = line(input.postalCode, 15);
  if (postalCode.length < 2) return { ok: false, contacts: [], problem: 'postalCode' };

  const country = String(input.country ?? '').trim().toUpperCase();
  if (!COUNTRY_SET.has(country)) return { ok: false, contacts: [], problem: 'country' };

  const phoneCountryCode = digits(input.phoneCountryCode).slice(0, 3);
  const phone = digits(input.phone).slice(0, 16);
  if (phoneCountryCode.length < 1 || phone.length < 5) return { ok: false, contacts: [], problem: 'phone' };

  const base: Omit<DnaContact, 'contactType'> = {
    firstName,
    lastName,
    companyName: line(input.company || '', 256),
    eMail: email,
    address,
    city,
    state,
    postalCode,
    country,
    phoneCountryCode,
    phone,
  };

  return {
    ok: true,
    contacts: [
      { contactType: 'Registrant', ...base },
      { contactType: 'Admin', ...base },
      { contactType: 'Tech', ...base },
      { contactType: 'Billing', ...base },
    ],
  };
}

/** Lit un registrant déjà enregistré (orders.metadata.registrant) sans faire confiance à sa forme. */
export function registrantFromMetadata(raw: unknown): RegistrantInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const text = (key: string) => (typeof value[key] === 'string' ? (value[key] as string) : '');
  const registrant: RegistrantInput = {
    fullName: text('fullName'),
    company: text('company'),
    email: text('email'),
    address: text('address'),
    address2: text('address2'),
    city: text('city'),
    state: text('state'),
    postalCode: text('postalCode'),
    country: text('country'),
    phoneCountryCode: text('phoneCountryCode'),
    phone: text('phone'),
  };
  return buildDnaContacts(registrant).ok ? registrant : null;
}
