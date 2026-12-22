/**
 * Secrets acceptés pour vérifier une signature de webhook Stripe.
 *
 * Un secret de signature est propre à un endpoint : quand deux endpoints live coexistent
 * (ancienne URL Vercel et domaine canonique), le même corps est signé avec l'un ou l'autre.
 * `STRIPE_WEBHOOK_SECRET` accepte donc plusieurs secrets séparés par une virgule. Un secret vide,
 * un doublon ou une espace de trop ne doivent pas casser la vérification.
 */
export function parseWebhookSecrets(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const value of raw.split(',')) {
    const secret = value.trim();
    if (secret) seen.add(secret);
  }
  return Array.from(seen);
}
