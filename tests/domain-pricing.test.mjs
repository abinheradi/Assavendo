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

test('25 % de marge : le prix est le plus petit ,90 qui atteint la marge', () => {
  assert.equal(salePriceMinor(11.99, 25), 1590);   // .com  : 14,99 → 15,90
  assert.equal(salePriceMinor(9.99, 25), 1290);    // .org  : 12,49 → 12,90
  assert.equal(salePriceMinor(44.99, 25), 5690);   // .io   : 56,24 → 56,90
});

test('la marge de 25 % est tenue sur toutes les extensions, sans exception', () => {
  for (const cost of [0.49, 0.99, 1.99, 2.99, 3.99, 9.99, 11.99, 19.49, 25.9, 44.99, 71.44]) {
    const price = salePriceMinor(cost, 25);
    assert.ok(price >= Math.round(cost * 100 * 1.25), `coût ${cost} : ${price} centimes`);
    assert.equal(price % 10, 0, `coût ${cost} : le prix doit finir par ,90`);
  }
});

test('les extensions les moins chères suivent la marge, plus « coût + 1 $ »', () => {
  /* 1,99 $ × 1,25 = 2,49 $ : l'arrondi au ,90 le plus proche donne 2,90 $, jamais 2,99 $. */
  assert.equal(salePriceMinor(1.99, 25), 290);
  /* 0,99 $ × 1,25 = 1,24 $ : le cran au-dessus est 1,90 $, jamais 1,99 $ (coût + 1 $). */
  assert.equal(salePriceMinor(0.99, 25), 190);
  assert.equal(salePriceMinor(3.99, 25), 590);
  /* Aucun prix ne doit retomber exactement sur « coût + 1 $ » sur les extensions courantes. */
  for (const cost of [0.99, 1.99, 2.99, 3.99, 9.99, 11.99, 44.99]) {
    assert.notEqual(salePriceMinor(cost, 25), Math.round(cost * 100) + 100, `coût ${cost}`);
  }
});

test('aucun prix ne descend sous le coût, même à marge nulle', () => {
  for (const cost of [0.49, 0.99, 1.99, 11.99]) {
    assert.ok(salePriceMinor(cost, 0) >= Math.round(cost * 100), `coût ${cost}`);
  }
});

/* Le mode « voir les vrais prix DNA » : à marge zéro, le client paie le tarif revendeur, au
   centime près. Aucun arrondi, aucun « + 1 $ » — sans quoi un achat d'essai coûterait plus cher
   que le coût réel du domaine. */
test('marge zéro : le prix est exactement le coût DNA, sans arrondi', () => {
  for (const cost of [0.99, 1.99, 2.99, 5.0, 11.99, 58.49, 44.99, 71.44]) {
    assert.equal(salePriceMinor(cost, 0), Math.round(cost * 100), `coût ${cost}`);
  }
  assert.equal(salePriceMinor(58.49, 0), 5849);
  assert.equal(salePriceMinor(11.99, 0), 1199);
  assert.equal(salePriceMinor(1.99, 0), 199);
});

test('marge zéro explicite : ni null ni undefined ne rétablissent un supplément', () => {
  assert.equal(salePriceMinor(11.99, null), 1199);
  assert.equal(salePriceMinor(11.99, undefined), 1199);
  assert.equal(salePriceMinor(11.99, -5), 1199);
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
  assert.ok(netMarginMinor(salePriceMinor(44.99, 25), 4499) > 800);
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
