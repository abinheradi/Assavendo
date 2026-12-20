# DomainNameAPI (DNA) — configuration de l'accès revendeur

Panneau revendeur : `https://m.domainnameapi.com` (ou `https://dm.apiname.com` selon le compte).
Documentation officielle : `https://cdn.domainnameapi.com/docs/`.

L'API ne sert à **rien** tant que deux choses ne sont pas faites dans le panneau : ajouter
l'adresse IP sortante du serveur à la liste blanche, puis générer/recevoir la clé. Aucune
requête n'est acceptée avant, même avec une clé valide.

## 1. Ce que la boutique utilise aujourd'hui

**Décision prise le 2026-12-20 : aucun appel à l'API depuis le site pour l'instant.** Le site
tourne sur Vercel, qui ne garantit pas d'adresse IP sortante fixe, alors que la liste blanche DNA
en exige une. L'inscription reste donc **manuelle**, sans rien configurer de plus.

Concrètement, le produit « Nom de domaine » enregistre le domaine saisi par le client
(`cart_items.customer_input` → `order_items.customer_input`) et la commande affiche, dans l'admin,
un bloc **« Domaines à enregistrer »** : le domaine en clair, son extension, le montant payé, un
bouton pour le copier et un lien vers le panneau DNA. Vous enregistrez le domaine à la main, puis
vous passez la commande en « traitée ».

**Objectif retenu : l'inscription automatique.** Elle suppose un accès API depuis une adresse fixe
(voir §4, option B) ; la feuille de route est au §7.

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

## 4. Le point bloquant côté hébergement : l'adresse IP

La liste blanche DNA demande une adresse **fixe**. Or le site tourne sur Vercel, dont les
fonctions n'ont pas d'IP sortante garantie. Trois options :

| Option | Coût | Effet |
| --- | --- | --- |
| **A. Pas d'appel API depuis le site** ✅ *retenue aujourd'hui* | 0 € | La vérification et l'inscription restent faites à la main dans le panneau. Le tunnel de commande fonctionne déjà. |
| **B. Passerelle à IP fixe** (petit VPS : Hetzner, Contabo, Scaleway…) — *cible pour l'inscription automatique* | ~4 €/mois | Le site appelle la passerelle, qui seule détient la clé DNA et sort avec l'IP whitelistée. Seule option propre pour une vérification en direct et une inscription automatique. |
| **C. Whitelister une plage cloud** (`/16` AWS par exemple) | 0 € | Déconseillé : toute la plage peut utiliser la clé si elle fuit. |

Rien ne presse : l'option A est déjà en place et honnête (la fiche produit annonce une
vérification sous un jour ouvré). L'option B devient nécessaire le jour où l'inscription
automatique est mise en service.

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

```bash
DNA_RESELLER_ID=            # Reseller ID numérique, reçu par e-mail
DNA_API_KEY=                # clé de l'environnement appelé (production ou test)
DNA_API_BASE=               # vide = production ; https://ote.domainresellerapi.com/api/v1 = test
```

## 7. Feuille de route de l'inscription automatique

Rien à écrire avant que le transport (option B) existe, mais voici ce qu'il faudra, dans l'ordre :

1. **Adresse fixe + clé** : passerelle qui détient `DNA_API_KEY`, IP ajoutée à la liste blanche.
2. **Contacts registrant** : DNA exige quatre rôles (registrant, administrateur, technique, facturation).
   Ils se créent une fois (`POST /contacts`) puis se réutilisent par code de handle. L'e-mail du
   registrant doit être vérifié, sinon le domaine peut être suspendu.
3. **Serveurs de noms** : `ns1`/`ns2` par défaut à figer, ou ceux de l'hébergement vendu.
4. **Champs propres à certaines extensions** : `.fr` (contact de type association, code NIC),
   `.eu`, `.africa`… La liste est dans la page TLD de la documentation DNA et dans
   `GET /api/v1/products/tlds`.
5. **Prix** : comparer notre prix de vente au prix revendeur du moment (`domains/search` renvoie le
   prix, `products/tlds` donne la grille). Aujourd'hui les prix sont figés dans la migration.
6. **Idempotence** : une ligne de commande = une inscription maximum. La référence DNA doit être
   stockée sur `order_items.supplier_order_ref` avant tout renvoi, et le solde vérifié avant l'appel.
7. **Échec** : domaine pris, fonds insuffisants, extension refusée → commande à rembourser ou à
   traiter à la main ; l'admin doit voir le motif renvoyé par l'API.
8. **Journalisation** : garder `X-Correlation-ID` et `traceId` de chaque opération payante pour le
   support DNA.

Le point 6 est le plus important : sans lui, un double clic ou un webhook rejoué inscrit deux
domaines payants.
