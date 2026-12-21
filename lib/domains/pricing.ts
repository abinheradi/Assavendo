/**
 * Passage du tarif revendeur au prix de vente.
 *
 * **Marge à zéro = prix du registraire, au centime près.** C'est le mode « voir les vrais prix
 * DNA », utilisé pour un achat d'essai : aucun arrondi, aucun supplément, le client paie
 * exactement ce que DomainNameAPI facture. Aucune règle ne doit s'y ajouter — ni un « + 1 $ »,
 * ni un arrondi au ,90 qui ferait payer 0,90 $ de plus sur chaque extension.
 *
 * Avec une marge positive, le prix est arrondi **au `,90` supérieur** pour que la marge demandée
 * soit tenue sur *toutes* les extensions, sans exception.
 *
 * Le prix ne descend jamais sous le coût : un arrondi ne doit pas conduire à vendre à perte.
 */
export function salePriceMinor(costMajor: number, marginPercent: number): number {
  const cost = Math.max(0, Math.round(Number(costMajor) * 100));
  const margin = Number.isFinite(marginPercent) && marginPercent > 0 ? marginPercent : 0;
  /* Prix brut : on revend au tarif revendeur, sans arrondi ni supplément. */
  if (margin <= 0) return cost;
  const raw = cost * (1 + margin / 100);
  /* Le plus petit prix en ,90 qui atteint la marge demandée : 11,99 $ × 1,25 = 14,99 $ → 15,90 $. */
  const rounded = Math.ceil((raw + 10) / 100) * 100 - 10;
  return Math.max(rounded, cost);
}

/* -------------------------------------------------------------------------- */
/* Ce qu'il reste vraiment après encaissement                                  */
/* -------------------------------------------------------------------------- */

/* Frais Stripe standard carte internationale : 2,9 % + 0,30 $. Ils se paient sur le prix de
   vente, pas sur la marge — c'est pourquoi une marge fixe de 1 $ disparaissait sur un .io à 46 $.
   Ces deux valeurs sont des constantes, pas des réglages : elles viennent du contrat Stripe et
   non d'une décision commerciale. Les surcharges éventuelles (conversion de devise, 3-D Secure)
   ne sont pas devinées ici ; l'écran admin les rappelle dans son libellé. */
export const PAYMENT_FEE_PERCENT = 2.9;
export const PAYMENT_FEE_FIXED_MINOR = 30;

/** Marge nette en centimes : prix encaissé − coût revendeur − frais d'encaissement. */
export function netMarginMinor(priceMinor: number, costMinor: number): number {
  const fee = Math.round(priceMinor * (PAYMENT_FEE_PERCENT / 100)) + PAYMENT_FEE_FIXED_MINOR;
  return priceMinor - costMinor - fee;
}

/** Prix plancher qui laisse au moins `targetMinor` de marge nette, frais compris. */
export function breakEvenPriceMinor(costMinor: number, targetMinor = 100): number {
  const needed = (costMinor + PAYMENT_FEE_FIXED_MINOR + targetMinor) / (1 - PAYMENT_FEE_PERCENT / 100);
  return Math.ceil(needed / 10) * 10 - 1;
}
