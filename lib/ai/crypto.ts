/* Server-only symmetric encryption for AI provider API keys (AES-256-GCM).
   Key material is derived from AI_KEYS_SECRET, falling back to the service-role
   key when the dedicated secret is absent (both are server-only secrets). */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const PREFIX = 'v1.';

function deriveKey(): Buffer | null {
  const secret = process.env.AI_KEYS_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!secret) return null;
  return createHash('sha256').update(`assavendo-ai-provider-keys:${secret}`).digest();
}

export function canEncrypt(): boolean {
  return deriveKey() !== null;
}

export function encryptSecret(plain: string): string | null {
  const key = deriveKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, body]).toString('base64');
}

export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored || !stored.startsWith(PREFIX)) return null;
  const key = deriveKey();
  if (!key) return null;
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const body = raw.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function maskSecret(plain: string): string {
  const value = plain.trim();
  if (value.length <= 6) return value.slice(0, 2) + '…';
  if (value.length <= 12) return `${value.slice(0, 3)}…${value.slice(-2)}`;
  return `${value.slice(0, 5)}…${value.slice(-4)}`;
}

/** Stable non-reversible fingerprint used to detect that a provider key was replaced. */
export function keyFingerprint(key: string | null | undefined): string | null {
  if (!key) return null;
  return createHash('sha256').update(`assavendo-key-fp:${key}`).digest('hex').slice(0, 32);
}

const SAFE_ENV_RE = /^[A-Z][A-Z0-9_]{2,63}$/;

export function cleanEnvName(value: unknown): string | null {
  const s = String(value ?? '').trim().toUpperCase();
  return SAFE_ENV_RE.test(s) ? s : null;
}
