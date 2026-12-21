/**
 * Reconnaître un client Stripe qui n'existe pas dans le mode courant.
 *
 * Un identifiant `cus_…` créé avec la clé de test n'existe pas pour la clé live (et
 * inversement). Garder un tel identifiant faisait échouer **tout** le parcours : « Le paiement
 * sécurisé n'a pas pu démarrer » au moment de payer, « Portail client non ouvrable » dans
 * l'admin, avec un message Stripe que le client ne peut pas comprendre.
 *
 * On ne confond pas cette absence avec une panne : seule une réponse explicite de Stripe
 * (« No such customer », code `resource_missing`) autorise à remplacer le compte.
 */
export function isMissingStripeCustomer(error: unknown): boolean {
  if (!error) return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'resource_missing') return true;
  const message = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : '';
  return /no such customer/i.test(message);
}
