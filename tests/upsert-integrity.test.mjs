/**
 * `upsert(..., { onConflict: 'colonne' })` n'écrit rien si la base n'a pas de contrainte
 * d'unicité sur cette colonne : PostgreSQL refuse l'ordre et — si l'erreur n'est pas vérifiée —
 * la ligne disparaît en silence. C'est exactement ce qui est arrivé à `domain_registrations` :
 * l'upsert sur `domain_name` échouait, la table restait vide, et le suivi de domaine n'existait
 * plus pour personne.
 *
 * La liste ci-dessous a été vérifiée contre la base de production (pg_constraint / pg_indexes)
 * le 21/12/2026. Toute nouvelle cible d'upsert doit être vérifiée puis ajoutée ici.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const VERIFIED = new Map([
  ['id', 'clé primaire (profiles, products, stripe_events)'],
  ['key', 'store_settings pkey'],
  ['order_item_id,file_id', 'download_grants_order_item_file_key (index unique)'],
  ['stripe_payment_method_id', 'payment_methods_stripe_payment_method_id_key'],
  ['order_id,supplier_id', 'fulfillment_jobs_order_id_supplier_id_key'],
  ['domain_name', 'domain_registrations_domain_name_key'],
  ['registration_id,term_end', 'domain_renewals_registration_id_term_end_key'],
  ['base_currency,quote_currency,captured_at', 'exchange_rates pkey'],
]);

const ROOTS = ['app', 'lib'];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (full.endsWith('.ts') || full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const files = ROOTS.flatMap((root) => walk(new URL(`../${root}`, import.meta.url).pathname));

test('chaque cible d’upsert a une contrainte d’unicité vérifiée', () => {
  const problems = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/onConflict:\s*'([^']+)'/g)) {
      const target = match[1];
      if (!VERIFIED.has(target)) {
        problems.push(`${file} → onConflict '${target}'`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('les cibles vérifiées restent référencées quelque part', () => {
  /* Une entrée obsolète est un piège : elle laisse croire qu'une contrainte existe alors que
     plus aucun code n'écrit dessus. On signale les entrées devenues inutiles. */
  const used = new Set();
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/onConflict:\s*'([^']+)'/g)) used.add(match[1]);
  }
  for (const target of VERIFIED.keys()) {
    assert.ok(used.has(target), `entrée obsolète dans VERIFIED : ${target}`);
  }
});
