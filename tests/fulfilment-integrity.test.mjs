/**
 * Garde-fous statiques de la vérification finale du 22 décembre 2026.
 *
 * Ces défauts ne se voient pas dans un test unitaire classique : ils sont dans le **contrat**
 * entre le code et la base. Un statut écrit hors contrainte échoue silencieusement (supabase-js
 * renvoie `error` sans lever), un achat fournisseur peut donc être répété à chaque reprise.
 * Ces tests relisent le code et les migrations pour vérifier que le contrat tient toujours.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (path) => readFileSync(join(root, path), 'utf8');

const migrationsDir = join(root, 'supabase', 'migrations');
const migrations = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .map((name) => ({ name, sql: readFileSync(join(migrationsDir, name), 'utf8') }));
const allSql = migrations.map((m) => m.sql).join('\n');

const autoOrder = read('lib/suppliers/auto-order.ts');
const paidOrder = read('lib/commerce/paid-order.ts');
const orders = read('lib/commerce/orders.ts');
const registration = read('lib/domains/registration.ts');
const store = read('lib/commerce/store.ts');
const storeTypes = read('lib/commerce/types.ts');
const rateLimit = read('lib/rate-limit.ts');

function quotedList(source) {
  return Array.from(source.matchAll(/'([a-z_]+)'/g), (m) => m[1]);
}

test('les statuts écrits par le code existent dans la contrainte SQL', () => {
  const constraint = allSql.match(/fulfillment_jobs_status_check[\s\S]{0,400}?array\[([\s\S]*?)\]\)/);
  assert.ok(constraint, 'contrainte fulfillment_jobs_status_check introuvable dans les migrations');
  const allowed = new Set(quotedList(constraint[1]));

  const union = autoOrder.match(/export type JobStatus =([\s\S]*?);/);
  assert.ok(union, 'type JobStatus introuvable');
  const declared = quotedList(union[1]);
  assert.ok(declared.length >= 4, 'JobStatus doit énumérer les états réellement écrits');

  const missing = declared.filter((status) => !allowed.has(status));
  assert.deepEqual(missing, [], `statuts écrits mais refusés par la base : ${missing.join(', ')}`);

  /* `placed` a été retiré du vocabulaire de la **tâche en base** : il y était refusé et laissait
     la ligne en `pending`, donc une nouvelle tentative repassait la commande. Il reste un statut
     de retour pour l'appelant (résultat de la fonction), ce qui est sans danger. */
  assert.ok(!declared.includes('placed'), 'la tâche ne doit plus être enregistrée avec « placed »');
  assert.ok(
    !/writeJob\([\s\S]{0,200}status:\s*'placed'/.test(autoOrder),
    'aucune écriture de tâche ne doit utiliser « placed »',
  );
});

test('l’achat fournisseur est réclamé avant tout appel externe, et les erreurs sont lues', () => {
  const claim = autoOrder.indexOf("rpc('av_claim_supplier_job'");
  assert.ok(claim > 0, 'av_claim_supplier_job doit être appelée');
  const claimError = autoOrder.slice(claim, claim + 400);
  assert.ok(claimError.includes('claimError'), 'l’erreur de réclamation doit être lue');
  assert.ok(/claimed\s*!==\s*true/.test(autoOrder), 'une tâche non réclamée doit interrompre l’achat');

  for (const external of ['cjToken(', 'cjCreateOrder(', 'cjPayOrder(']) {
    const index = autoOrder.indexOf(external);
    if (index === -1) continue;
    assert.ok(index > claim, `${external} ne doit jamais précéder la réclamation de la tâche`);
  }

  /* La ligne de tâche est mise à jour (elle existe déjà, créée par markOrderPaid) : réinsérer
     violait la clé unique et l'erreur n'était pas lue. */
  assert.ok(autoOrder.includes('noteJobFailure'), 'les échecs d’écriture de tâche doivent être signalés');
  assert.ok(!/async function recordJob/.test(autoOrder), 'recordJob (insert sans contrôle) doit avoir disparu');
});

test('la livraison est protégée par un bail, toujours rendu', () => {
  assert.ok(paidOrder.includes("rpc('av_claim_order_fulfilment'"), 'le bail de livraison doit être pris');
  assert.ok(paidOrder.includes("rpc('av_release_order_fulfilment'"), 'le bail doit être rendu');
  assert.ok(/finally\s*{[\s\S]{0,600}av_release_order_fulfilment/.test(paidOrder), 'la restitution doit être dans un finally');
  assert.ok(paidOrder.includes("p_owner: lease.owner"), 'seul le détenteur doit rendre son bail');
  assert.ok(paidOrder.includes('delivery:'), 'l’issue du bail doit être rapportée à l’appelant');

  for (const fn of ['av_claim_order_fulfilment', 'av_release_order_fulfilment', 'av_claim_supplier_job']) {
    assert.ok(allSql.includes(`function public.${fn}`), `${fn} doit être définie par une migration`);
  }
});

test('le montant encaissé est confronté à la commande avant de la déclarer payée', () => {
  assert.ok(orders.includes('verifyPaidAmount'), 'markOrderPaid doit vérifier le montant');
  assert.ok(orders.includes('payment_amount_mismatch'), 'un écart doit être un événement durable');
  assert.ok(
    /amountMismatch\s*\)\s*{[\s\S]{0,200}delivery: 'amount_mismatch'/.test(paidOrder),
    'un montant incohérent doit empêcher la livraison',
  );
  /* La taxe automatique de Stripe s'ajoute au total : les deux formes sont acceptées. */
  assert.ok(orders.includes('expected + taxedMinor'), 'la taxe ajoutée par Stripe doit être prise en compte');
});

test('la création de panier est plafonnée, la lecture ne l’est pas', () => {
  assert.ok(
    allSql.includes("av_rate_limit_hit('cart:create:global'"),
    'un plafond global de création doit exister',
  );
  const definition = allSql.slice(allSql.lastIndexOf('create or replace function public.av_cart_id'));
  assert.ok(definition.includes('cart_creation_limited'), 'le refus doit être explicite');
  /* Le compteur par jeton reste en place, et l'erreur de quota n'est pas avalée. */
  assert.ok(definition.includes('rate_limited'), 'le quota par jeton doit rester actif');
});

test('une livraison dont l’achat fournisseur échoue n’est pas marquée terminée', () => {
  const fulfilment = read('lib/commerce/fulfilment.ts');
  const defer = fulfilment.indexOf('const deferred');
  assert.ok(defer > 0, 'la décision de différer doit exister');
  const block = fulfilment.slice(defer, defer + 400);
  assert.ok(block.includes("status === 'failed'"), 'un échec fournisseur doit différer la clôture');
  assert.ok(fulfilment.includes('fulfilment_deferred'), 'le report doit laisser une trace');
  /* La clôture vient après la décision : on ne peut pas marquer livré puis se raviser. */
  assert.ok(fulfilment.indexOf('fulfilment_completed_at: completedAt') > defer);
  assert.ok(fulfilment.includes('return summary'), 'le report doit sortir avant la clôture');
});

test('les tentatives fournisseur sont bornées', () => {
  assert.ok(autoOrder.includes('attempts_exhausted'), 'un plafond de tentatives doit exister');
  assert.ok(/attempt_count[\s\S]{0,80}>=\s*5/.test(autoOrder), 'le plafond doit être lisible dans le code');
});

test('la consommation du stock ne peut plus échouer en silence', () => {
  const call = orders.indexOf("rpc('av_commit_order_stock'");
  assert.ok(call > 0, 'av_commit_order_stock doit être appelée');
  const around = orders.slice(call, call + 900);
  assert.ok(around.includes('stockError'), 'l’erreur de consommation du stock doit être lue et traitée');
});

test('l’enregistrement DNA est exclusif', () => {
  assert.ok(/'registering'/.test(registration), 'le code doit poser l’état `registering`');
  assert.ok(
    /domain_registrations_state_check[\s\S]{0,300}'registering'/.test(allSql),
    'la contrainte de state doit autoriser `registering`',
  );
  assert.ok(registration.includes('ignoreDuplicates: true'), 'la création de la ligne ne doit pas réécrire un état en cours');
  assert.ok(/state\.in\.\(pending,failed\)/.test(registration), 'la reprise doit être limitée aux états repris');
  assert.ok(/updated_at\.lt\./.test(registration), 'un bail `registering` doit expirer');
  assert.ok(
    /\.eq\('state', 'registering'\)/.test(registration),
    'les écritures de résultat ne doivent toucher que la ligne réclamée',
  );
});

test('la disponibilité publique ne révèle plus le stock interne', () => {
  assert.ok(store.includes('available_quantity'), 'store doit lire available_quantity');
  assert.ok(!/av\?\.reserved_quantity/.test(store), 'store ne doit plus calculer stock − réservations');
  assert.ok(storeTypes.includes('available_quantity'), 'le type AvailabilityRow doit suivre le contrat');
  assert.ok(
    /returns table \(product_id uuid, available_quantity integer\)/.test(allSql),
    'la fonction doit ne renvoyer que la quantité disponible',
  );
  /* La dernière définition de la fonction (ordre des migrations) doit être la version réduite :
     une version antérieure peut légitimement avoir exposé le stock interne, pas la dernière. */
  const definitions = Array.from(allSql.matchAll(/create (?:or replace )?function public\.av_product_availability\(/g));
  assert.ok(definitions.length > 0, 'la fonction de disponibilité doit être définie par une migration');
  const lastIndex = definitions[definitions.length - 1].index ?? 0;
  const lastSignature = allSql.slice(lastIndex, allSql.indexOf('$$', lastIndex) + 2);
  assert.ok(
    lastSignature.includes('available_quantity'),
    `la dernière définition doit renvoyer available_quantity, trouvé : ${lastSignature.slice(0, 120)}`,
  );
  assert.ok(/p_ids is not null/.test(allSql), 'p_ids null doit rester refusé');
});

test('le débit dégradé est visible et peut être strict sur les routes coûteuses', () => {
  assert.ok(rateLimit.includes('failClosed'), 'limitRequest doit accepter failClosed');
  assert.ok(rateLimit.includes("process.env.RATE_LIMIT_STRICT === '1'"), 'le mode strict doit être piloté par l’environnement');
  assert.ok(/Rate limit dégradé/.test(rateLimit), 'une dégradation doit être journalisée avec sa portée');

  const strictRoutes = [
    'app/api/domains/availability/route.ts',
    'app/api/tools/pagespeed/route.ts',
    'app/api/contact/route.ts',
    'app/api/quote/route.ts',
    'app/api/checkout/route.ts',
  ];
  for (const route of strictRoutes) {
    assert.ok(read(route).includes('failClosed: true'), `${route} doit être marquée failClosed`);
  }
});


test('un échec du paiement CJ après création conserve la référence et bloque la clôture', () => {
  assert.ok(autoOrder.includes("reason: 'supplier_payment_failed'"), 'l’échec du débit CJ doit être explicite');
  assert.ok(
    autoOrder.includes("status: 'manual_required'") && autoOrder.includes("reference: created.orderId"),
    'la tâche doit rester manuelle et conserver la référence CJ',
  );
  assert.ok(autoOrder.includes("['Référence CJ', created.orderId]"), 'l’alerte doit identifier la commande CJ créée');

  const fulfilment = read('lib/commerce/fulfilment.ts');
  assert.ok(fulfilment.includes("supplier?.status === 'manual_required'"), 'une intervention manuelle ne doit pas clôturer la livraison');
  assert.ok(fulfilment.includes('already_manual_required'), 'le cron doit continuer à respecter le blocage manuel');
});

test('la réclamation de livraison exclut une commande déjà terminée et relit après le bail', () => {
  assert.ok(allSql.includes('and o.fulfilment_completed_at is null'), 'la RPC SQL doit refuser les commandes déjà clôturées');
  assert.ok(paidOrder.includes('afterClaimError'), 'le code doit revérifier la commande sous le bail');
  assert.ok(paidOrder.includes('latestError'), 'un refus de bail doit relire l’état final avant de conclure');
  assert.ok(paidOrder.includes("delivery: 'already_complete'"), 'une commande terminée doit être identifiée comme telle');
});
