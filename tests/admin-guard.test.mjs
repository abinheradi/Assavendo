/**
 * Toutes les routes d'administration partagent le même contrat : session valide, rôle admin,
 * second facteur vérifié. Ce contrat était recopié à la main dans chaque fichier — et une route
 * (`env/status`) avait perdu la vérification MFA sans que rien ne le signale. Ce test lit les
 * fichiers de route et refuse toute divergence.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('../app/api/admin', import.meta.url).pathname;

/** Routes qui, par nature, doivent répondre avant la vérification du second facteur. */
const EXEMPT = new Set(['session/route.ts', 'logout/route.ts']);

function routeFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...routeFiles(full));
    else if (entry === 'route.ts') out.push(full);
  }
  return out;
}

const files = routeFiles(ROOT);

test('l’arborescence admin contient bien des routes', () => {
  assert.ok(files.length >= 30, `routes trouvées : ${files.length}`);
});

test('chaque route admin vérifie session, rôle et second facteur', () => {
  const problems = [];
  for (const file of files) {
    const relative = file.slice(ROOT.length + 1);
    const source = readFileSync(file, 'utf8');
    if (EXEMPT.has(relative)) continue;
    /* Deux formes acceptées : le garde partagé des routes IA, ou le contrôle local qui doit
       alors nommer le second facteur. Toute autre forme est une divergence. */
    const usesSharedGuard = source.includes("guardAdmin") && source.includes("lib/ai/guard");
    const inlineCheck = source.includes('getAdminContext') && source.includes('aal2');
    if (!usesSharedGuard && !inlineCheck) {
      problems.push(`${relative} : garde admin incomplet (session + rôle + second facteur)`);
    }
  }
  assert.deepEqual(problems, []);
});

test('les exceptions déclarées existent réellement', () => {
  for (const entry of EXEMPT) {
    assert.ok(files.some((f) => f.endsWith(entry)), `exception fantôme : ${entry}`);
  }
});
