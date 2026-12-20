# dna-gateway

Passerelle entre la boutique et l'API DomainNameAPI. Elle existe pour une seule raison :
DNA n'accepte que les requêtes venues d'une adresse IP déclarée, et Vercel n'a pas d'adresse
sortante fixe. Render en expose une (ou une plage), que l'on déclare chez DNA.

Node pur, aucune dépendance, aucun état en mémoire au-delà du cache de débit.

## Déploiement Render

| Réglage | Valeur |
| --- | --- |
| Branch | branche qui contient ce dossier (`main` une fois la PR fusionnée) |
| **Root Directory** | `services/dna-gateway` |
| Build Command | `npm install --omit=dev` |
| Start Command | `node server.mjs` |
| Health Check Path | `/health` |
| Instance Type | Free (s'endort après 15 min ; voir la doc) |

Le message `Le répertoire root "dna-gateway" n'existe pas` signifie que le préfixe `services/` a été
oublié. Voir `docs/FOURNISSEUR_DOMAINNAMEAPI.md`.

## Variables

| Variable | Rôle |
| --- | --- |
| `DNA_RESELLER_ID` | Reseller ID numérique (e-mail « Send information via email ») |
| `DNA_API_KEY` | clé API de l'environnement appelé |
| `GATEWAY_TOKEN` | jeton partagé avec le site ; `Authorization: Bearer …` obligatoire |
| `DNA_API_BASE` | facultatif : vide = production, `https://ote.domainresellerapi.com/api/v1` = test |
| `DNA_TIMEOUT_MS` | facultatif : délai maximum par appel DNA (12 000 par défaut) |
| `ALLOW_PAID` | `1` pour armer les opérations payantes. Fermé par défaut : sans cette variable, `/v1/domains/register` répond 403 |

## Routes

| Méthode | Chemin | Effet |
| --- | --- | --- |
| GET | `/health` | état du service, aucune donnée sensible, pas de jeton requis |
| POST | `/v1/domains/search` | `{"domainName":"monprojet.com"}` → disponibilité |
| POST | `/v1/domains/bulk-search` | `{"domainNames":["a.com","a.fr"]}` (1 à 30) → disponibilité de chaque nom |
| GET | `/v1/balance` | solde du compte revendeur |
| GET | `/v1/products/tlds?currency=USD` | grille revendeur par extension (coût 1 an enregistrement + renouvellement), cache mémoire 1 h |
| GET | `/v1/domains/info?domainName=` | état, expiration, mode de renouvellement, serveurs de noms (l'authCode n'est pas relayé) |
| POST | `/v1/domains/register` | **inscription réelle** : `{confirm:true, domainName, period, nameServers, contacts}` — débitte le solde |

`/v1/products/tlds` ne renvoie que le nécessaire pour fixer un prix de vente : nom de
l'extension, prix d'enregistrement et de renouvellement pour un an, périodes vendables et drapeaux
« justificatif / trustee ». L'appel est gratuit chez DNA et hors quota ; la passerelle le garde une
heure en mémoire.

L'inscription est la seule route qui dépense. Elle est **armée explicitement** (`ALLOW_PAID=1`)
et **confirmée à chaque appel** (`confirm: true`), parce qu'une inscription ne se dédouble pas et
qu'elle débitte le solde : une variable oubliée ne doit pas pouvoir enregistrer un domaine.
Aucune route ne renouvelle, ne transfère ni ne restaure encore.

## Local

```bash
DNA_RESELLER_ID=12345 DNA_API_KEY=cle GATEWAY_TOKEN=jeton PORT=8787 node server.mjs
curl http://127.0.0.1:8787/health
curl -X POST http://127.0.0.1:8787/v1/domains/search \
  -H "Authorization: Bearer jeton" -H 'Content-Type: application/json' \
  -d '{"domainName":"monprojet.com"}'
```
