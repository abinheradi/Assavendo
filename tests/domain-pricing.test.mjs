/**
 * Marge sur les extensions : le prix de vente doit laisser de l'argent après les frais.
 *
 * Constat de départ : la grille était vendue « coût revendeur + 1 $ ». Les frais d'encaissement
 * étant proportionnels au prix, la marge devenait négative au-delà d'environ 24 $ de prix — un
 * .io à 45,99 $ perdait 0,63 $ à chaque vente. Ces tests verrouillent la règle actuelle : 25 % de
 * marge sur le coût, arrondi au ,90, et jamais une vente à perte.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  salePriceMinor,
  netMarginMinor,
  breakEvenPriceMinor,
  PAYMENT_FEE_FIXED_MINOR,
} from '../lib/domains/pricing.ts';
import { resolveMargin } from '../lib/domains/settings.ts';

test('25 % de marge : le prix suit le coût et arrondit au ,90', () => {
  assert.equal(salePriceMinor(11.99, 25), 1490);   // .com  : 11,99 → 14,90
  assert.equal(salePriceMinor(9.99, 25), 1290);    // .org  : 9,99  → 12,90
  assert.equal(salePriceMinor(44.99, 25), 5690);   // .io   : 44,99 → 56,90
});

test('le plancher « coût + 1 $ » protège les extensions à moins d’un dollar de coût', () => {
  /* 25 % de 0,99 $ ferait 1,23 $ : la règle garde coût + 1 $, jamais un prix inférieur au coût. */
  assert.equal(salePriceMinor(0.99, 25), 199);
  assert.ok(salePriceMinor(0, 0) >= 100, 'un coût nul ne produit jamais un prix nul');
});

test('marge nette : frais d’encaissement déduits, aucune vente à perte à 25 %', () => {
  const costs = [9.99, 11.99, 13.99, 16.79, 19.49, 25.9, 44.99, 71.44];
  for (const cost of costs) {
    const price = salePriceMinor(cost, 25);
    const net = netMarginMinor(price, Math.round(cost * 100));
    assert.ok(net > 0, `coût ${cost} : marge nette ${net} centimes`);
  }
  /* Le cas qui perdait de l'argent avant la correction. */
  assert.equal(netMarginMinor(4599, 4499), -63);
  assert.ok(netMarginMinor(salePriceMinor(44.99, 25), 4499) > 900);
});

test('prix de rentabilité : couvre le coût, les frais et la marge visée', () => {
  const cost = 1199;
  const floor = breakEvenPriceMinor(cost, 100);
  assert.ok(netMarginMinor(floor, cost) >= 100, 'au moins 1 $ de marge nette au prix plancher');
  assert.equal(floor % 10, 9, 'les prix de la boutique finissent par 9');
  /* Un centime de moins suffirait-il à passer sous la cible ? Non : le plancher est serré. */
  assert.ok(
    netMarginMinor(floor, cost) < 100 + PAYMENT_FEE_FIXED_MINOR,
    'le plancher n’ajoute pas de marge inutile',
  );
});

test('marge lue dans les réglages, puis dans l’environnement, puis 25 %', () => {
  assert.equal(resolveMargin(25), 25);
  assert.equal(resolveMargin('40'), 40);
  assert.equal(resolveMargin(0), 0, 'zéro est une valeur choisie, pas une absence');
  const previous = process.env.DNA_MARGIN_PERCENT;
  process.env.DNA_MARGIN_PERCENT = '30';
  try {
    assert.equal(resolveMargin(null), 30);
    assert.equal(resolveMargin(undefined), 30);
  } finally {
    if (previous === undefined) delete process.env.DNA_MARGIN_PERCENT;
    else process.env.DNA_MARGIN_PERCENT = previous;
  }
  assert.equal(resolveMargin(null), 25, 'sans réglage ni variable : 25 %');
});
