/**
 * Passage du tarif revendeur au prix de vente.
 *
 * Le coût vient de DomainNameAPI, la Boutique le revend avec une marge en pourcentage, et le prix
 * est arrondi **au `,90` supérieur** : la marge demandée est donc tenue sur *toutes* les
 * extensions, sans exception. Il n'y a plus de « coût + 1 $ » — cette règle laissait un .shop à
 * 2,99 $ pour 1,99 $ de coût, soit 1 $ de marge pour 25 % annoncés.
 *
 * Le prix ne descend jamais sous le coût : un arrondi ne doit pas conduire à vendre à perte.
 */
export function salePriceMinor(costMajor: number, marginPercent: number): number {
  const cost = Math.max(0, Math.round(Number(costMajor) * 100));
  const margin = Number.isFinite(marginPercent) && marginPercent > 0 ? marginPercent : 0;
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
