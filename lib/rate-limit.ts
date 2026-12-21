/**
 * Limitation de débit, partagée par les points d'entrée publics.
 *
 * Pourquoi : plusieurs routes publiques coûtent de l'argent ou exposent une ressource rare —
 * une recherche de domaine débitée chez le revendeur, un test de vitesse facturé par Google,
 * une analyse de site qui sort sur Internet, un e-mail de contact. Sans plafond, un script les
 * transforme en facture.
 *
 * Limite assumée : le compteur vit en mémoire de l'instance. Sur Vercel, plusieurs instances
 * coexistent : la limite réelle est donc « par instance ». C'est suffisant pour arrêter un
 * script naïf et un remplissage de formulaire, sans ajouter une dépendance payante. Pour une
 * limite globale stricte, il faudrait un stockage partagé (Redis/Upstash) — voir docs/AUDIT.md.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 5000;

export interface RateLimitOptions {
  /** Nombre d'appels autorisés par fenêtre. */
  max: number;
  /** Durée de la fenêtre, en millisecondes. */
  windowMs: number;
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/** Adresse cliente, telle que la plateforme la transmet. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  const first = forwarded.split(',')[0].trim();
  return first || request.headers.get('x-real-ip') || 'unknown';
}

export function rateLimit(key: string, options: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    /* Purge opportuniste : sans elle, la table grossit indéfiniment sur une instance qui vit. */
    if (buckets.size > MAX_KEYS) {
      buckets.forEach((bucket, k) => {
        if (bucket.resetAt <= now) buckets.delete(k);
      });
    }
    buckets.set(key, { count: 1, resetAt: now + options.windowMs });
    return { ok: true, remaining: options.max - 1, retryAfterSeconds: 0 };
  }

  existing.count += 1;
  const remaining = Math.max(0, options.max - existing.count);
  const retryAfterSeconds = Math.ceil((existing.resetAt - now) / 1000);
  return { ok: existing.count <= options.max, remaining, retryAfterSeconds };
}

/**
 * Applique la limite par adresse et par route. Renvoie une réponse 429 prête à servir si la
 * limite est dépassée, `null` sinon. Le message est destiné au visiteur, pas aux journaux.
 */
export function limitRequest(
  request: Request,
  scope: string,
  options: RateLimitOptions,
  message: { fr: string; en: string },
  locale: 'fr' | 'en' = 'fr',
): Response | null {
  const result = rateLimit(`${scope}:${clientIp(request)}`, options);
  if (result.ok) return null;
  return new Response(
    JSON.stringify({ error: locale === 'fr' ? message.fr : message.en, code: 'rate_limited' }),
    {
      status: 429,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'retry-after': String(Math.max(1, result.retryAfterSeconds)),
      },
    },
  );
}
