# DomainNameAPI (DNA) — configuration de l'accès revendeur

Panneau revendeur : `https://m.domainnameapi.com` (ou `https://dm.apiname.com` selon le compte).
Documentation officielle : `https://cdn.domainnameapi.com/docs/`.

L'API ne sert à **rien** tant que deux choses ne sont pas faites dans le panneau : ajouter
l'adresse IP sortante du serveur à la liste blanche, puis générer/recevoir la clé. Aucune
requête n'est acceptée avant, même avec une clé valide.

## 1. Ce que la boutique utilise aujourd'hui

| Fonction | État | Où |
| --- | --- | --- |
| Le client saisit son domaine | fait | fiche produit, ligne du panier, commande |
| Vérification de disponibilité en direct | fait, **service en option** | bouton sur la fiche produit, via la passerelle Render |
| Inscription du domaine chez DNA | **manuelle** | bloc « Domaines à enregistrer » dans la commande (admin) |
| Renouvellement | manuel | à automatiser plus tard |

Le site ne parle jamais directement à DNA : il appelle la **passerelle** (`services/dna-gateway`,
déployée sur Render), qui détient la clé et sort avec une adresse IP que DNA accepte. Sans
passerelle configurée, le bouton de vérification ne s'affiche pas et rien ne change : le tunnel de
commande ne dépend d'aucun service externe.

## 2. Étape 2 du panneau : « Configure API access »

1. **Activez la 2FA.** Le panneau l'exige pour modifier la liste blanche des IP.
2. **Ouvrez `Developer › API & Access`** (le bouton « API & Access » de votre tableau de bord).
3. **Ajoutez l'adresse IP sortante** : bouton **Add secure IP**, champ **Server IP address**,
   puis votre code 2FA.
   - Ce n'est pas l'IP sur laquelle le site répond, mais celle **d'où partent** les requêtes.
   - Formats acceptés (10 entrées maximum) : `203.0.113.10`, `2001:db8::10`, ou une plage
     `203.0.113.0/24` (IPv4 : /16 le plus large, IPv6 : /48).
   - Vous ne connaissez pas l'adresse ? Lancez la commande de test ci-dessous : en cas de refus,
     la réponse contient `clientIp`, qui est exactement l'adresse à ajouter.
4. **Récupérez les identifiants** : bouton **Send information via email**. Le panneau n'affiche
   jamais la clé : il l'envoie à l'adresse enregistrée du compte. Le message contient le
   **Reseller ID** (numérique) et la **clé API**, avec une clé distincte pour la production et
   pour l'environnement de test.
5. **Rechargez le solde** (`My Account › Deposit`) : les inscriptions réelles sont prélevées dessus.
   L'environnement de test ne coûte rien et ne crée rien.

> ⚠️ Votre tableau de bord affiche « 1 domain waiting for registrant email verification ».
> Tant que l'e-mail du contact registrant n'est pas cliqué, le domaine peut être suspendu.
> À traiter dans `Contact profiles`.

## 3. Tester sans rien acheter

```bash
DNA_RESELLER_ID=12345 DNA_API_KEY=la_cle node scripts/dna-check.mjs monprojet.com --test
DNA_RESELLER_ID=12345 DNA_API_KEY=la_cle node scripts/dna-check.mjs --balance
```

- `--test` interroge `https://ote.domainresellerapi.com` (gratuit, simulations).
- Sans le drapeau, l'appel part vers `https://api.domainresellerapi.com` (production).
- `--balance` affiche le solde du compte : c'est le test le plus rapide pour valider à la fois
  la clé et l'adresse IP.

Le script est en lecture seule : il ne réserve, n'inscrit et ne paie rien.

## 4. La passerelle Render (plan gratuit)

### Pourquoi une passerelle

DNA refuse toute requête dont l'adresse IP sortante n'est pas dans sa liste blanche. Vercel n'a pas
d'adresse sortante fixe. Render, si : chaque service expose ses plages CIDR de sortie, et la liste
blanche DNA accepte justement les plages (`/16` maximum, 10 entrées).

| Solution | Coût | Verdict |
| --- | --- | --- |
| Vercel → DNA directement | 0 € | Impossible : pas d'IP fixe. |
| **Render gratuit, plages de sortie whitelistées** | **0 €** | **Retenu.** Le service s'endort, voir plus bas. |
| Render Starter | ~7 $/mois | Supprime l'attente au réveil, pas nécessaire aujourd'hui. |
| Render IP dédiées | 100 $/mois par jeu de 3 IP | Hors sujet. |

Contrepartie assumée : les plages Render sont partagées avec d'autres clients Render. Si la clé DNA
fuitait, elle resterait inutilisable en dehors de ces plages — c'est le rôle de la liste blanche —
mais elle serait utilisable depuis n'importe quel service Render de la même région. D'où la règle :
clé uniquement dans les variables Render, jamais dans le site.

### Ce que le plan gratuit implique

| Point | Gratuit | Conséquence |
| --- | --- | --- |
| Ressources | 0,1 CPU / 512 Mo | Largement suffisant : la passerelle ne fait que relayer du JSON. |
| Endormissement | Après **15 minutes** sans trafic | La première vérification attend le réveil. |
| Réveil | **~1 minute** | Le site affiche « le service se réveille » au bout de 4 secondes, et laisse jusqu'à 50 s à l'appel. |
| Heures | **750 h/mois** pour tout l'espace de travail | Un service maintenu éveillé 24/7 en consomme ~744 : ça tient, mais un seul. |
| Bande passante | 5 Go/mois | Des réponses de quelques centaines d'octets : sans objet. |

Rien à payer, donc. Deux façons de vivre avec l'endormissement :

1. **Ne rien faire** : la vérification reste possible, elle est juste lente la première fois après
   un quart d'heure de calme. Acceptable pour un bouton facultatif.
2. **Maintenir le service éveillé** (recommandé) : un surveillant gratuit (cron-job.org,
   UptimeRobot, Better Stack) appelle `https://votre-service.onrender.com/health` toutes les
   10 minutes. Le service ne s'endort plus, la vérification répond en une seconde. `/health`
   n'expose aucune donnée sensible, c'est sans risque.

### Vérifier les réglages du service

Sur Render, ouvrir le service créé, puis **Settings** :

| Réglage | Valeur attendue |
| --- | --- |
| **Branch** / **Branche** | `arena/39f9e7eb-assavendo` tant que la PR #85 n'est pas fusionnée, `main` ensuite |
| **Root Directory** / **Répertoire racine** | `services/dna-gateway` — **avec** `services/` |
| **Build Command** | `npm install --omit=dev` (aucune dépendance : instantané) |
| **Start Command** | `node server.mjs` |
| **Health Check Path** | `/health` |
| **Instance Type** | `Free` |
| **Region** | Francfort (ou la plus proche) |

Les deux réglages qui font échouer un déploiement :

| Message dans le journal | Cause | Correction |
| --- | --- | --- |
| `Le répertoire root "dna-gateway" n'existe pas` | *Root Directory* sans le préfixe | mettre `services/dna-gateway` |
| `Check out commit ... dans la branche principale` alors que la passerelle est dans une PR | service branché sur `main` | choisir la branche de la PR, ou fusionner la PR d'abord |
| le journal parle de Next.js | *Root Directory* vide | mettre `services/dna-gateway` |

Après correction : **Manual Deploy → Deploy latest commit**.

> Le `render.yaml` du dépôt décrit la même configuration (`plan: free`) : il sert si vous recréez le
> service un jour via *New › Blueprint*.

> Le `render.yaml` du dépôt décrit désormais la même chose (`plan: free`) : il sert si vous recréez
> le service un jour via *New › Blueprint*.

### Variables d'environnement

**Environment** sur Render, trois variables :

| Variable | Valeur |
| --- | --- |
| `DNA_RESELLER_ID` | Reseller ID numérique, reçu par e-mail depuis le panneau DNA |
| `DNA_API_KEY` | la clé API du même e-mail (celle de production) |
| `GATEWAY_TOKEN` | un secret long que **vous** inventez : bouton **Generate** dans Render, puis copiez la valeur |

`DNA_API_BASE` est facultatif (vide = production). Enregistrer : Render redéploie automatiquement.

### Autoriser l'adresse de Render chez DNA

1. Render : ouvrir le service → **Connect** → onglet **Outbound** → la liste des plages CIDR.
2. Panneau DNA : `Developer › API & Access` → **Add secure IP** → une entrée par plage
   (par exemple `216.24.57.0/24`), avec le code 2FA. 10 entrées maximum.
3. Tester depuis la passerelle, pas depuis votre machine :

   ```bash
   curl https://votre-service.onrender.com/health
   # {"ok":true,"dnaConfigured":true,"tokenConfigured":true,"register":false}

   curl -X POST https://votre-service.onrender.com/v1/domains/search \
     -H "Authorization: Bearer $GATEWAY_TOKEN" \
     -H 'Content-Type: application/json' \
     -d '{"domainName":"monprojet.com"}'
   # {"domainName":"monprojet.com","status":"AVAILABLE",...}
   ```

   Si DNA refuse l'adresse, la réponse contient `clientIp` : c'est l'adresse exacte à ajouter.

### Brancher le site (Vercel)

Les deux valeurs suivantes, puis **redéployer** (les variables ne sont lues qu'au démarrage) :

```bash
DNA_GATEWAY_URL=https://votre-service.onrender.com
DNA_GATEWAY_TOKEN=le_GATEWAY_TOKEN_copied_depuis_Render
DNA_MARGIN_PERCENT=40
```

Sans préfixe `NEXT_PUBLIC_` : rien de tout cela ne doit atteindre le navigateur. Le bouton
« Vérifier la disponibilité » s'affiche sur la fiche produit dès que ces deux valeurs existent ;
sans elles, il disparaît et le reste de la boutique fonctionne normalement.

`DNA_MARGIN_PERCENT` ne sert qu'à la console admin : « Prix des extensions », dans la fiche du
produit *nom de domaine*, affiche le coût revendeur et le prix de vente qui en découle, et
n'écrit qu'après validation.

### Ce que la passerelle fait et ne fait pas

- `GET /health` : état, sans donnée sensible.
- `POST /v1/domains/search` : disponibilité (`AVAILABLE`, `NOTAVAILABLE`, `UNSUPPORTEDTLD`,
  `INVALIDDOMAINNAME`) et deux drapeaux utiles (nom premium, pièces justificatives demandées).
  Le **prix revendeur n'est pas renvoyé** : il ne doit pas fuiter dans le navigateur.
- `GET /v1/balance` : solde du compte, pour vérifier l'accès en une commande.
- **Aucune inscription.** L'inscription débite le solde et exige contacts, serveurs de noms et
  parfois des pièces : elle sera ajoutée quand ces décisions seront prises (§7).

Chaque vérification coûte 1 point de quota DNA. La passerelle sérialise les appels (DNA limite à
2 par seconde), le site met les réponses en cache 10 minutes et limite à 12 vérifications par
minute et par visiteur.

## 4 bis. Confirmer l'e-mail du registrant

DNA envoie un e-mail de vérification au contact **registrant** ; tant qu'il n'est pas confirmé, le
registre peut suspendre le domaine. C'est le voyant « domains waiting for registrant email
verification » du tableau de bord.

1. `Contact profiles` dans le panneau → ouvrir le contact utilisé comme registrant.
2. Vérifier que l'adresse est **une boîte que vous relevez vraiment** (`domaines@assavendo.store`
   plutôt qu'une adresse personnelle ou jetable : c'est l'adresse de contact officielle du domaine,
   publiée au WHOIS quand la protection n'est pas active).
3. Cliquer **Resend verification** (ou l'équivalent du panneau) : DNA renvoie le lien.
4. Relever la boîte, y compris les indésirables, et cliquer le lien. Le lien expire : s'il est
   périmé, recommencer l'étape 3.
5. Revenir sur le tableau de bord : l'alerte doit disparaître. Si l'adresse était erronée, corriger
   le contact **avant** de renvoyer la vérification.

Côté API, l'état de vérification se lit avec `GET /api/v1/contacts/verification/check` et se relance
avec `POST /api/v1/contacts/verification/request` : utile quand l'inscription sera automatisée.

## 5. Règles de sécurité

- La clé API ne sort **jamais** du serveur : pas de `NEXT_PUBLIC_`, pas de valeur en base, pas de
  clé collée dans une conversation, un ticket ou un commit. `.env.local` et les variables Vercel
  uniquement.
- Une clé par environnement : OT&E pour les tests, production pour la vraie vie. Envoyer une clé
  de test à l'API de production renvoie `401` même si la clé est correcte.
- En cas de fuite : rotation de la clé dans `Developer › API & Access`, puis mise à jour de la
  variable Vercel.
- Une inscription est **payante et définitive** : aucun essai à l'aveugle sur la production.

## 6. Variables d'environnement

Sur **Render** (passerelle, service `dna-gateway`) :

```bash
DNA_RESELLER_ID=            # Reseller ID numérique, reçu par e-mail
DNA_API_KEY=                # clé de l'environnement appelé (production ou test)
DNA_API_BASE=               # vide = production ; https://ote.domainresellerapi.com/api/v1 = test
GATEWAY_TOKEN=              # généré par Render, partagé avec le site
```

Sur **Vercel** (site) :

```bash
DNA_GATEWAY_URL=            # https://dna-gateway-xxxx.onrender.com
DNA_GATEWAY_TOKEN=          # même valeur que GATEWAY_TOKEN
DNA_MARGIN_PERCENT=40       # marge appliquée au tarif revendeur (facultatif, 40 % par défaut)
```

Sur un poste de travail, pour le script de test : `DNA_RESELLER_ID`, `DNA_API_KEY`,
`DNA_API_BASE` (les trois, en local seulement).

## 7. Feuille de route de l'inscription automatique

Le transport (passerelle à IP whitelistée) et la vérification de disponibilité sont en place. Reste
l'inscription proprement dite. Fait : ✅ adresse fixe et clé (passerelle Render), ✅ disponibilité
(bouton sur la fiche produit, cache 10 minutes).
Reste à faire, dans l'ordre :

1. **Contacts registrant** : DNA exige quatre rôles (registrant, administrateur, technique, facturation).
   Ils se créent une fois (`POST /contacts`) puis se réutilisent par code de handle. L'e-mail du
   registrant doit être vérifié, sinon le domaine peut être suspendu.
2. **Serveurs de noms** : `ns1`/`ns2` par défaut à figer, ou ceux de l'hébergement vendu.
3. **Champs propres à certaines extensions** : `.fr` (contact de type association, code NIC),
   `.eu`, `.africa`… La liste est dans la page TLD de la documentation DNA et dans
   `GET /api/v1/products/tlds`.
4. **Prix** : comparer notre prix de vente au prix revendeur du moment (`domains/search` renvoie le
   prix, `products/tlds` donne la grille). Aujourd'hui les prix sont figés dans la migration.
5. **Idempotence** : une ligne de commande = une inscription maximum. La référence DNA doit être
   stockée sur `order_items.supplier_order_ref` avant tout renvoi, et le solde vérifié avant l'appel.
6. **Échec** : domaine pris, fonds insuffisants, extension refusée → commande à rembourser ou à
   traiter à la main ; l'admin doit voir le motif renvoyé par l'API.
7. **Journalisation** : garder `X-Correlation-ID` et `traceId` de chaque opération payante pour le
   support DNA.

Le point 5 est le plus important : sans lui, un double clic ou un webhook rejoué inscrit deux
domaines payants.
