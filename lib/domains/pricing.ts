/**
 * Passage du tarif revendeur au prix de vente.
 *
 * Le coût vient de DomainNameAPI, la Boutique le revend avec une marge, arrondi au ,90
 * supérieur (la convention des autres prix du catalogue). On garde toujours au moins 1,00
 * au-dessus du coût : un arrondi ne doit jamais conduire à vendre à perte.
 */
export function salePriceMinor(costMajor: number, marginPercent: number): number {
  const cost = Math.round(costMajor * 100);
  const withMargin = Math.round(cost * (1 + marginPercent / 100));
  const rounded = Math.ceil((withMargin + 1) / 100) * 100 - 10;
  return Math.max(rounded, cost + 100);
}
