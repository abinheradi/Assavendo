# Gérer les DNS des domaines vendus : choisir et obtenir un fournisseur

Aujourd'hui, Assavendo enregistre les domaines chez le registraire partenaire (DNA), mais ne
possède pas la « zone DNS » : le client peut changer ses serveurs de noms, pas créer un
enregistrement A, un MX ou un enregistrement de vérification. Pour que le client crée lui-même ses
enregistrements depuis son compte, il faut un fournisseur DNS dont nous contrôlons les zones — et
dont l'API accepte nos appels.

Ce guide explique comment en obtenir un, ce qu'il faut me transmettre, et ce que l'intégration
livrée attend exactement.

---

## 1. Comprendre ce qu'on achète (et ce qu'on n'achète pas)

| Élément | Qui le fait | Ce qu'il faut |
|---|---|---|
| Enregistrement du nom (`assavendo.com`) | le registraire partenaire | déjà en place |
| **Zone DNS** (`A`, `AAAA`, `CNAME`, `MX`, `TXT`, `CAA`) | **le fournisseur DNS** — c'est le sujet | un compte + une clé d'API |
| Serveurs de noms visibles chez le registre (`ns1…`, `ns2…`) | nous, via le registraire | on les pointe vers le fournisseur DNS |

Autrement dit : on ne change pas de registraire. On ajoute un service DNS, et on fait pointer les
domaines que nous vendons vers ses serveurs de noms. Le client, lui, ne voit rien de tout cela : il
voit « Gérer mes DNS » dans son compte.

**Ce qu'il faut absolument chez le fournisseur :**

1. une **API HTTP** documentée pour créer/modifier/supprimer des zones et des enregistrements ;
2. une **clé d'API restreinte** (idéalement : droits limités à la zone DNS, pas au compte entier) ;
3. la possibilité de créer des zones **par programme** (une zone par domaine vendu) ;
4. un plan gratuit ou très bon marché : le coût doit rester négligeable devant le prix d'un domaine.

---

## 2. Cloudflare — la recommandation (gratuit, API solide)

Cloudflare est le choix le plus simple : plan gratuit, aucune limite de zones, API stable, jetons
d'API restreignables, et les serveurs de noms sont fournis automatiquement avec la zone.

### Étape 1 — créer le compte

1. Aller sur **https://dash.cloudflare.com/sign-up**.
2. Adresse e-mail : utilisez une adresse de société (pas une adresse personnelle), par exemple
   `technique@assavendo.store`.
3. Mot de passe fort + activez la double authentification (Profil › Authentification à deux facteurs).
4. Plan : **Free**. Ne prenez aucun abonnement payant, rien n'est nécessaire pour ce projet.

### Étape 2 — récupérer l'identifiant de compte

1. Une fois connecté, l'URL contient déjà l'identifiant : `dash.cloudflare.com/<identifiant>`.
2. Sinon : **Manage Account › Account ID** (colonne de droite), ou `Plan › Account ID`.
3. Notez cette valeur, elle ressemble à `1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d`.

Elle n'est pas secrète, mais elle évite les erreurs quand un compte gère plusieurs projets.

### Étape 3 — créer un jeton d'API restreint

C'est l'étape la plus importante : on ne donne **jamais** la clé globale du compte.

1. **Mon profil › Jetons d'API** (`dash.cloudflare.com/profile/api-tokens`).
2. **Créer un jeton › Créer un jeton personnalisé** (et non « Modifier la zone DNS » qui donne trop
   de droits sur une seule zone choisie à l'avance).
3. Nom : `Assavendo - gestion DNS client`.
4. **Autorisations** — trois lignes, rien de plus :
   - `Zone` › `DNS` › **Modifier** ;
   - `Zone` › `Zone` › **Lire** (nécessaire pour retrouver la zone d'un domaine) ;
   - `Zone` › `Zone` › **Modifier** (nécessaire pour créer la zone d'un domaine vendu).
5. **Ressources de zone** : `Inclure` › `Toutes les zones` — sinon les nouvelles zones ne seront pas
   accessibles au jeton.
6. **Restrictions de compte** (facultatif mais recommandé) : `Inclure` › votre compte.
7. **Créer le jeton**, puis **copier la valeur affichée** : Cloudflare ne la montre qu'une seule fois.
   Elle ressemble à `Xk3f…` (une quarantaine de caractères).

> Alternative encore plus stricte : créer le jeton avec `Zone › DNS › Modifier` + `Zone › Zone › Lire`
> seulement, et créer les zones à la main dans l'interface avant chaque vente. C'est plus sûr mais
> cela ajoute une manipulation manuelle par domaine — à éviter si vous vendez souvent.

### Étape 4 — me transmettre les deux valeurs

Dans Vercel : **Projet `assavendo` › Settings › Environment Variables**, ajoutez pour
**Production** (et Preview si vous testez en preview) :

| Nom | Valeur | Type |
|---|---|---|
| `DNS_PROVIDER_TOKEN` | le jeton copié à l'étape 3 | Secret / Sensitive |
| `DNS_ACCOUNT_ID` | l'identifiant de l'étape 2 | Plain |

Puis **Redeploy** (Deployments › … › Redeploy) pour que la nouvelle valeur soit prise en compte.
C'est tout : je n'ai pas besoin de la valeur du jeton dans la conversation, et il ne faut pas me
l'envoyer. Le site la lit directement.

Ensuite, dans l'admin : **Réglages › Domaines › Gestion DNS**, choisissez le fournisseur
(« Cloudflare ») et cliquez sur **Tester la connexion**. Le bouton affiche soit le nombre de zones
visibles, soit l'erreur exacte (jeton absent, droits insuffisants, identifiant faux).

### Étape 5 — amorcer les domaines déjà vendus

Dans l'admin, *Réglages › Gestion DNS* liste maintenant **chaque domaine enregistré** avec son état :
« sans zone » ou « zone DNS ». Pour un domaine déjà vendu :

1. **Créer la zone** — un clic crée la zone chez le fournisseur et affiche ses serveurs de noms ;
2. **Déléguer les serveurs de noms** — un clic les pose chez le registraire (propagation de quelques
   minutes à 24 h).

Les domaines vendus **après** le branchement n'ont rien à faire : leur zone est créée au moment de
l'enregistrement, et ils naissent directement sur nos serveurs de noms.

### Étape 6 — vérifier côté domaine

1. Le client ouvre **Mon compte › Domaines › Gérer les DNS**.
2. Il clique sur **Activer la gestion DNS** : la zone est créée chez Cloudflare, et les serveurs de
   noms du domaine sont mis à jour chez le registraire (les anciens sont remplacés).
3. La propagation prend de quelques minutes à 24 h. L'écran affiche « propagation en cours » tant que
   les serveurs de noms du registre ne répondent pas encore ceux du fournisseur.
4. Ensuite, chaque ajout ou suppression d'enregistrement est appliqué en direct.

---

## 3. Les autres fournisseurs, si vous préférez

| Fournisseur | Prix | API | Remarques |
|---|---|---|---|
| **Cloudflare** | gratuit | REST simple, jetons restreints | recommandé : zones illimitées, NS fournis |
| **Bunny DNS** | ~1 $/mois par zone (ou forfait) | REST, clé par compte | très rapide, mais facturé **par zone** |
| **Hetzner DNS** | gratuit (compte Hetzner) | REST, jeton par projet | bonne option si vous avez déjà un serveur Hetzner |
| **deSEC** | gratuit, open source | REST, jeton par domaine | hébergé en Europe, mais création de zone manuelle par domaine |
| **AWS Route 53** | 0,50 $/zone/mois + requêtes | API AWS (signature complexe) | puissant, mais lourd à intégrer et facturé à la requête |
| **OVH / Gandi** | inclus avec le domaine | API propre à chacun | utile seulement si les domaines y sont enregistrés |

Règle de décision : si vous vendez plus de deux ou trois domaines par mois, prenez **Cloudflare**
(gratuit, création de zone par API). Si vous voulez rester chez un hébergeur européen, **Hetzner
DNS** est le meilleur compromis.

Le code est écrit derrière une interface (`lib/dns/provider.ts`), donc changer de fournisseur ne
demande qu'un adaptateur : l'écran client et les routes ne bougent pas.

---

## 4. Ce que fait l'intégration livrée (et ce qu'elle ne fait pas)

**Fait :**

- zone créée automatiquement pour chaque domaine vendu, sur demande du client ;
- mise à jour des serveurs de noms chez le registraire vers ceux de la zone ;
- création, modification et suppression des enregistrements `A`, `AAAA`, `CNAME`, `MX`, `TXT`,
  `CAA` — avec validation (nom d'hôte, adresse IP, priorité MX, longueur TXT) et messages en
  français et en anglais, sans aucun jargon du fournisseur ;
- état réel relu chez le fournisseur après chaque opération : l'écran ne coche jamais une case
  « parce qu'on l'a demandé » ;
- en cas d'erreur du fournisseur : message neutre au client, détail réel dans les journaux et alerte
  à l'exploitant (même règle que pour le registraire) ;
- si aucun fournisseur n'est configuré, les demandes sont **enregistrées et mises en file** : le
  client voit « en attente d'application », l'exploitant les applique et marque la ligne comme
  appliquée dans l'admin.

**Ne fait pas (volontairement) :**

- DNSSEC (clé par domaine, à faire plus tard) ;
- enregistrements `NS` et `SOA` de la zone racine : ils appartiennent au fournisseur ;
- hébergement de la zone si le client garde ses propres serveurs de noms : dans ce cas, il doit
  activer la gestion Assavendo (un bouton, expliqué à l'écran) ou créer ses enregistrements chez son
  hébergeur — l'aide affiche alors les valeurs à recopier.

---

## 5. Récapitulatif — vos étapes

1. Créer un compte Cloudflare (gratuit) avec une adresse de société + double authentification.
2. Relever l'**Account ID**.
3. Créer un **jeton d'API** avec `Zone › DNS › Modifier`, `Zone › Zone › Lire`,
   `Zone › Zone › Modifier`, portée « toutes les zones ». Copier le jeton une seule fois.
4. Dans Vercel : ajouter `DNS_PROVIDER_TOKEN` et `DNS_ACCOUNT_ID`, puis redéployer.
5. Dans l'admin : Réglages › Domaines › Gestion DNS → fournisseur « Cloudflare » → **Tester la
   connexion**.
6. Dans l'admin : *Réglages › Gestion DNS* → **Créer la zone** du domaine concerné, puis
   **Déléguer les serveurs de noms**.
