/**
 * Limitation de débit, partagée par les points d'entrée publics.
 *
 * Pourquoi : plusieurs routes publiques coûtent de l'argent ou exposent une ressource rare —
 * une recherche de domaine débitée chez le revendeur, un test de vitesse facturé par Google,
 * une analyse de site qui sort sur Internet, un e-mail de contact. Sans plafond, un script les
 * transforme en facture.
 *
 * Deux modes, dans cet ordre :
 *
 *   1. **Partagé** (recommandé en production) — si `UPSTASH_REDIS_REST_URL` et
 *      `UPSTASH_REDIS_REST_TOKEN` sont présents, le compteur vit dans Redis. La limite est alors
 *      globale, identique sur toutes les instances Vercel. Aucune dépendance npm : l'API REST
 *      d'Upstash s'appelle en `fetch`.
 *   2. **Partagé en base** — sans Redis, le compteur vit dans la table `rate_limit_counters`
 *      (RPC `av_rate_limit_hit`, atomique). La limite est globale et survit aux démarrages à
 *      froid : c'est le mode de production actuel.
 *   3. **Local** — sinon, et en repli de panne, le compteur vit en mémoire de l'instance.
 *      Suffisant contre un script naïf, insuffisant contre un script distribué.
 *
 * En cas de panne ou de lenteur du stockage partagé (800 ms), on retombe sur le compteur local :
 * une limite approximative vaut mieux qu'une boutique qui refuse de répondre. La décision est
 * journalisée une fois par instance pour ne pas inonder les logs.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 5000;

 /** Attente maximale du stockage partagé avant de revenir au compteur local. */
const REMOTE_TIMEOUT_MS = 800;

let warnedRemote = false;
let warnedDatabase = false;

/** `RATE_LIMIT_STRICT=1` : les routes marquées `failClosed` refusent quand le comptage partagé tombe. */
function strictMode(): boolean {
  return process.env.RATE_LIMIT_STRICT === '1';
}

export interface RateLimitOptions {
  /** Nombre d'appels autorisés par fenêtre. */
  max: number;
  /** Durée de la fenêtre, en millisecondes. */
  windowMs: number;
  /**
   * Refuser la requête quand **aucun** compteur partagé ne répond, au lieu de se contenter du
   * compteur local. Réservé aux routes qui coûtent de l'argent (registraire, PageSpeed), envoient
   * un e-mail, ou créent un paiement. Sans effet sauf si `RATE_LIMIT_STRICT=1` : par défaut, la
   * disponibilité de la boutique passe avant la protection, et le repli local s'applique.
   */
  failClosed?: boolean;
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Adresse cliente, telle que la plateforme la transmet.
 *
 * `x-vercel-forwarded-for` est posé par la plateforme et ne peut pas être forgé. À défaut,
 * `x-real-ip` puis le **dernier** maillon de `x-forwarded-for` : un client qui envoie son propre
 * en-tête le place en tête de liste, la vraie adresse est ajoutée derrière. Prendre le premier
 * maillon, comme avant, permettait de changer de compteur à chaque requête en forgeant l'en-tête.
 */
export function clientIp(request: Request): string {
  const platform = request.headers.get('x-vercel-forwarded-for') || '';
  if (platform.trim()) return platform.split(',')[0].trim();
  const real = request.headers.get('x-real-ip');
  if (real && real.trim()) return real.trim();
  const forwarded = request.headers.get('x-forwarded-for') || '';
  const parts = forwarded.split(',').map((part) => part.trim()).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : 'unknown';
}

/** Compteur en mémoire de l'instance. */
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

function remoteConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return url && token ? { url, token } : null;
}

/**
 * Compteur partagé : `INCR` puis `PEXPIRE NX` sur le même incrément. Deux appels au lieu d'un,
 * mais aucune dépendance, et un `PEXPIRE NX` qui ne rallonge jamais la fenêtre d'un compteur
 * existant.
 */
async function remoteRateLimit(
  config: { url: string; token: string },
  key: string,
  options: RateLimitOptions,
): Promise<RateLimitResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
  try {
    const res = await fetch(`${config.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['PEXPIRE', key, String(options.windowMs), 'NX'],
        ['PTTL', key],
      ]),
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`redis ${res.status}`);
    const payload = (await res.json()) as Array<{ result?: unknown; error?: string }>;
    const count = Number(payload?.[0]?.result);
    const ttl = Number(payload?.[2]?.result);
    if (!Number.isFinite(count) || count <= 0) throw new Error('redis payload');
    const retryAfterSeconds = Number.isFinite(ttl) && ttl > 0 ? Math.ceil(ttl / 1000) : Math.ceil(options.windowMs / 1000);
    return {
      ok: count <= options.max,
      remaining: Math.max(0, options.max - count),
      retryAfterSeconds: count <= options.max ? 0 : retryAfterSeconds,
    };
  } catch {
    if (!warnedRemote) {
      warnedRemote = true;
      console.warn('Rate limit partagé indisponible : repli sur le compteur local de l’instance.');
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Compteur partagé en base : un seul aller-retour SQL atomique, borné à 800 ms. Il couvre le cas
 * où Upstash n'est pas configuré — c'était le cas en production, donc chaque instance comptait
 * séparément et un script distribué passait la limite sans effort.
 */
async function databaseRateLimit(key: string, options: RateLimitOptions): Promise<RateLimitResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);
  try {
    /* Import paresseux : ce module reste chargeable sans base configurée (tests, build). */
    const { createAdminClient } = await import('./supabase/admin');
    const sb = createAdminClient();
    const { data, error } = await sb
      .rpc('av_rate_limit_hit', {
        p_key: key,
        p_window_ms: options.windowMs,
        p_max: options.max,
      })
      .abortSignal(controller.signal);
    if (error) throw new Error(error.message);
    const row = (Array.isArray(data) ? data[0] : data) as
      | { allowed?: boolean; hits?: number; retry_after_seconds?: number }
      | undefined;
    if (!row || typeof row.allowed !== 'boolean') throw new Error('rate-limit payload');
    const hits = Number(row.hits ?? 0);
    return {
      ok: row.allowed,
      remaining: Math.max(0, options.max - hits),
      retryAfterSeconds: Math.max(1, Number(row.retry_after_seconds ?? Math.ceil(options.windowMs / 1000))),
    };
  } catch {
    if (!warnedDatabase) {
      warnedDatabase = true;
      console.warn('Rate limit partagé en base indisponible : repli sur le compteur local de l’instance.');
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Applique la limite par adresse et par route. Renvoie une réponse 429 prête à servir si la
 * limite est dépassée, `null` sinon. Le message est destiné au visiteur, pas aux journaux.
 *
 * Asynchrone parce que le compteur peut être distant — mais la route n'attend jamais plus de
 * 800 ms, et le repli local garde la protection même sans Redis.
 */
export async function limitRequest(
  request: Request,
  scope: string,
  options: RateLimitOptions,
  message: { fr: string; en: string },
  locale: 'fr' | 'en' = 'fr',
): Promise<Response | null> {
  const key = `rl:${scope}:${clientIp(request)}`;
  const remote = remoteConfig();
  /* Le compteur local tourne dans tous les cas : il sert de repli et protège même quand Redis
     répond, puisque les deux fenêtres sont identiques. */
  const local = rateLimit(key, options);
  /* `degraded` : plus aucun compteur partagé n'a répondu, seule la mémoire de l'instance compte.
     C'est un angle mort réel contre un script distribué — on le journalise avec la portée,
     et les routes coûteuses peuvent exiger mieux quand `RATE_LIMIT_STRICT=1`. */
  let degraded = false;
  if (remote) {
    const shared = await remoteRateLimit(remote, key, options);
    if (shared && !shared.ok) return tooMany(shared, message, locale);
    if (shared) return null;
    degraded = true;
  }
  /* Sans Redis, la base fait le comptage partagé. Si elle ne répond pas non plus, le compteur
     local reste la seule protection : on ne refuse jamais un visiteur pour une panne de comptage
     — sauf si la route est marquée `failClosed` et que le mode strict est activé. */
  if (!remote) {
    const shared = await databaseRateLimit(key, options);
    if (shared && !shared.ok) return tooMany(shared, message, locale);
    if (shared) return null;
    degraded = true;
  }
  if (degraded) {
    console.warn(`Rate limit dégradé sur « ${scope} » : compteur local seulement.`);
    if (options.failClosed && strictMode()) return unavailable(locale);
  }
  if (local.ok) return null;
  return tooMany(local, message, locale);
}

/** Protection partagée indisponible et route critique : on refuse plutôt que de laisser passer. */
function unavailable(locale: 'fr' | 'en'): Response {
  return new Response(
    JSON.stringify({
      error: locale === 'fr'
        ? 'Protection temporairement indisponible : réessayez dans un instant.'
        : 'Protection temporarily unavailable: please retry in a moment.',
      code: 'protection_unavailable',
    }),
    {
      status: 503,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'retry-after': '30',
      },
    },
  );
}

function tooMany(result: RateLimitResult, message: { fr: string; en: string }, locale: 'fr' | 'en'): Response {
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
