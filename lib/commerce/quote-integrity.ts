/**
 * Un devis doit prouver qu'il vient bien de la boutique.
 *
 * Le devis est écrit en base, puis relu au moment de payer : c'est ce second moment qui décide
 * du montant débité. Tant que rien ne distingue un devis calculé par le serveur d'un devis
 * fabriqué, une écriture directe en base (RPC ouverte, erreur de droit, console) suffit à faire
 * payer 1 centime un domaine à 12 $.
 *
 * Deux verrous, complémentaires :
 *  1. la RPC `av_create_quote` n'est exécutable que par le rôle serveur (migration) ;
 *  2. le payload porte une signature HMAC calculée côté serveur, vérifiée au checkout. Même si
 *     une écriture directe restait possible un jour, un devis non signé est refusé.
 *
 * La clé vient de `QUOTE_SIGNING_SECRET` si elle est définie, sinon du secret service-role déjà
 * présent dans l'environnement : aucune variable supplémentaire n'est nécessaire pour que la
 * protection soit active en production comme en préversion.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const VERSION = 1;

function signingKey(): string | null {
  const explicit = (process.env.QUOTE_SIGNING_SECRET ?? '').trim();
  if (explicit) return explicit;
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (service) return `assavendo.quote.v1:${service}`;
  return null;
}

/** JSON stable : l'ordre des clés ne doit pas changer la signature. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export interface QuoteIntegrity {
  v: number;
  sig: string;
}

function computeSignature(payload: Record<string, unknown>): string | null {
  const key = signingKey();
  if (!key) return null;
  const { integrity: _ignored, ...rest } = payload;
  return createHmac('sha256', key).update(canonicalJson(rest)).digest('hex');
}

/** Signe un payload de devis. Renvoie le payload tel qu'il doit être stocké. */
export function signQuotePayload<T extends Record<string, unknown>>(payload: T): T & { integrity?: QuoteIntegrity } {
  const sig = computeSignature(payload);
  if (!sig) return payload;
  return { ...payload, integrity: { v: VERSION, sig } };
}

export type QuoteIntegrityVerdict =
  | { ok: true }
  | { ok: false; reason: 'unkeyed' | 'missing' | 'invalid' };

/**
 * Vérifie la signature d'un payload relu en base.
 *
 * - `unkeyed` : aucun secret disponible (environnement incomplet) — on ne bloque pas la vente
 *   sur une configuration manquante, mais l'absence est signalée à l'appelant.
 * - `missing` : devis créé avant la protection, ou écrit sans passer par la route.
 * - `invalid` : signature présente mais fausse — c'est une tentative de falsification.
 */
export function verifyQuotePayload(payload: unknown): QuoteIntegrityVerdict {
  if (!signingKey()) return { ok: false, reason: 'unkeyed' };
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'missing' };
  const record = payload as Record<string, unknown>;
  const integrity = record.integrity;
  if (!integrity || typeof integrity !== 'object') return { ok: false, reason: 'missing' };
  const { v, sig } = integrity as Partial<QuoteIntegrity>;
  if (typeof sig !== 'string' || !/^[0-9a-f]{64}$/.test(sig) || v !== VERSION) {
    return { ok: false, reason: 'invalid' };
  }
  const expected = computeSignature(record);
  if (!expected) return { ok: false, reason: 'unkeyed' };
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length) return { ok: false, reason: 'invalid' };
  return timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: 'invalid' };
}
