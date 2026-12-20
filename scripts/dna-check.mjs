/* Vérifie les accès API DomainNameAPI (DNA) sans rien acheter : lecture seule.
 *
 *   DNA_RESELLER_ID=12345 DNA_API_KEY=xxxx node scripts/dna-check.mjs monprojet.com
 *   DNA_RESELLER_ID=12345 DNA_API_KEY=xxxx node scripts/dna-check.mjs monprojet.com --test
 *   DNA_RESELLER_ID=12345 DNA_API_KEY=xxxx node scripts/dna-check.mjs --balance
 *
 * --test    interroge l'environnement OT&E (ote.domainresellerapi.com) : gratuit, aucune
 *           inscription réelle. Sans le drapeau, l'appel part vers la production.
 * --balance affiche le solde du compte revendeur (permet de valider clé + IP d'un coup).
 *
 * Le résultat le plus utile en cas d'échec est `clientIp` : c'est l'adresse sortante à
 * ajouter dans le panneau (Developer › API & Access › Add secure IP).
 */
const LIVE = 'https://api.domainresellerapi.com/api/v1';
const TEST = 'https://ote.domainresellerapi.com/api/v1';

const args = process.argv.slice(2);
const useTest = args.includes('--test');
const balanceOnly = args.includes('--balance');
const domain = args.find((arg) => !arg.startsWith('--'));

const apiKey = process.env.DNA_API_KEY;
const resellerId = process.env.DNA_RESELLER_ID;
const base = (process.env.DNA_API_BASE || (useTest ? TEST : LIVE)).replace(/\/$/, '');

if (!apiKey || !resellerId) {
  console.error('Il manque DNA_RESELLER_ID et DNA_API_KEY.');
  console.error('Exemple : DNA_RESELLER_ID=12345 DNA_API_KEY=xxxx node scripts/dna-check.mjs monprojet.com --test');
  process.exit(2);
}
if (!balanceOnly && !domain) {
  console.error('Indiquez un nom de domaine, par exemple : node scripts/dna-check.mjs monprojet.com');
  process.exit(2);
}

const headers = {
  'X-API-KEY': apiKey,
  __reseller: String(resellerId),
  'Content-Type': 'application/json',
  Accept: 'application/json',
};

async function call(path, body) {
  const response = await fetch(`${base}${path}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { raw: text.slice(0, 400) };
  }
  return { status: response.status, payload };
}

function explain(status, payload) {
  const error = payload?.error;
  /* Les erreurs de liste blanche mettent le code dans `error` (chaîne) et non `error.code`. */
  if (error === 'IpNotWhitelisted' || error === 'IpWhitelistEmpty') {
    console.error('');
    console.error('→ Adresse refusée par la liste blanche DNA.');
    console.error(`  Adresse sortante détectée : ${payload.clientIp ?? 'inconnue'}`);
    console.error('  Panneau : Developer › API & Access › Add secure IP › Server IP address.');
    console.error('  Puis « Send information via email » pour recevoir Reseller ID et clé.');
    return;
  }
  if (status === 401) {
    console.error('');
    console.error('→ Clé refusée : vérifiez que la clé correspond à l\'environnement appelé');
    console.error(`  (${useTest ? 'OT&E / test' : 'production'}), sans espace parasite au début ou à la fin.`);
    return;
  }
  if (status === 403 || error?.code === 'Forbidden') {
    console.error('→ Accès refusé (403). Le compte est peut-être en attente de validation.');
    return;
  }
  if (status >= 400) {
    console.error('→ Échec :', JSON.stringify(payload).slice(0, 600));
  }
}

try {
  if (balanceOnly) {
    const { status, payload } = await call('/deposit/accounts/me');
    console.log(`Environnement : ${useTest ? 'OT&E (test)' : 'production'}`);
    console.log('Statut HTTP :', status);
    console.log(JSON.stringify(payload, null, 2));
    if (status >= 400) explain(status, payload);
    process.exit(status >= 400 ? 1 : 0);
  }

  const { status, payload } = await call('/domains/search', { domainName: domain });
  console.log(`Environnement : ${useTest ? 'OT&E (test)' : 'production'}`);
  console.log(`Domaine : ${domain}`);
  console.log('Statut HTTP :', status);
  console.log(JSON.stringify(payload, null, 2));
  if (status >= 400) explain(status, payload);
  process.exit(status >= 400 ? 1 : 0);
} catch (error) {
  console.error('Appel impossible (réseau bloqué ?) :', error instanceof Error ? error.message : error);
  process.exit(1);
}
