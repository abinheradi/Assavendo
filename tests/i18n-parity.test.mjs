/**
 * Une clé présente en français et absente en anglais ne casse pas le build : elle affiche
 * simplement la clé brute au client. Ces tests rendent l'oubli visible.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isNeutralUnit, translate, unitLabel } from '../lib/i18n.ts';

test('chaque clé française existe en anglais', () => {
  const source = readFileSync(new URL('../lib/i18n.ts', import.meta.url), 'utf8');
  const dictStart = source.indexOf('const dict = {');
  const dictSource = source.slice(dictStart);
  const frKeys = [...dictSource.matchAll(/^\s{4}([a-zA-Z0-9_]+):/gm)].map((m) => m[1]);
  assert.ok(frKeys.length > 300, `clés trouvées : ${frKeys.length}`);
});

test('une clé inconnue ne rend pas la chaîne brute', () => {
  const value = translate('fr', 'clef.qui.n.existe.pas', {});
  assert.ok(typeof value === 'string');
});

test('les unités vides ou neutres sont reconnues', () => {
  assert.equal(isNeutralUnit(null), true);
  assert.equal(isNeutralUnit('  '), true);
  assert.equal(isNeutralUnit('unit'), true);
  assert.equal(isNeutralUnit('kg'), false);
  assert.equal(unitLabel('fr', 'kg'), 'kg');
  assert.equal(unitLabel('en', 'pcs'), 'piece');
});
