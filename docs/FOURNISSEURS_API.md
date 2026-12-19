# Import fournisseur par API officielle (AliExpress / CJ Dropshipping)

L'IA de recherche travaille sur des informations publiques : elle ne peut pas garantir
le prix, les photos ou les caractéristiques d'une annonce. Pour un import **exact**, la
console admin dispose d'un importeur qui interroge **l'API officielle du fournisseur** et
reprend les données telles quelles (aucun scraping, aucune invention).

Chemin dans la console : **IA & automatisation → « Importer fournisseur »**, ou
`POST /api/admin/suppliers/import`.

```
POST /api/admin/suppliers/import   { "url": "https://www.aliexpress.com/item/1005006…html" }
  → { product: { title, images[], priceMinor, variants[], specs[], moq, stock, … } }

POST /api/admin/suppliers/import   { "url": "…", "createDraft": true, "supplierId": "…" }
  → crée (ou rafraîchit) un produit en statut « Brouillon », masqué en boutique.
```

Un même produit fournisseur n'est jamais dupliqué : le brouillon est retrouvé via
`products.metadata->>'supplier_product_id'` et simplement mis à jour.

## 1. AliExpress Open Platform

1. Créez une application sur <https://open.aliexpress.com> (type *Dropshipper*).
2. Récupérez l'`App Key` et l'`App Secret`.
3. Autorisez la boutique (OAuth) pour obtenir un `access_token` de longue durée
   (l'endpoint utilisé est `aliexpress.ds.product.get`).
4. Ajoutez les variables d'environnement dans Vercel (Production) :

| Variable | Exemple | Rôle |
| --- | --- | --- |
| `ALIEXPRESS_APP_KEY` | `512345` | identifiant de l'application |
| `ALIEXPRESS_APP_SECRET` | `abc123…` | secret de signature (MD5) |
| `ALIEXPRESS_ACCESS_TOKEN` | `uuid…` | jeton OAuth de la boutique |
| `ALIEXPRESS_SHIP_TO` | `TZ` | pays de livraison utilisé pour les frais/délais (optionnel) |

> L'endpoint DS renvoie le titre réel, `ae_multimedia_info_dto.image_urls` (galerie
> complète), les SKU avec leur prix et leur stock, et `ae_item_properties` (caractéristiques).

## 2. CJ Dropshipping (API v2)

1. Dans CJ, ouvrez **My CJ → API** et générez une clé API.
2. Variables d'environnement :

| Variable | Rôle |
| --- | --- |
| `CJ_API_EMAIL` | e-mail du compte CJ |
| `CJ_API_KEY` | clé API générée |

L'importeur s'authentifie sur `/authentication/getAccessToken`, puis lit
`/product/query?pid=…&features=enable_video` : nom, `bigImage`, `productImageSet`, `sellPrice`,
`variants` (SKU, **vid**, prix `variantSellPrice`, stock `inventories`) et description.

Deux pièges de l'API ont déjà cassé un import réel, ils sont traités dans le code :

- la liste des variantes s'appelle **`variants`**, pas `variantList` : avec la mauvaise clé le
  produit arrivait sans variante, sans prix et sans `vid` ;
- `productVideo` ne contient que des **identifiants** : les URLs lisibles viennent de
  `POST /product/queryVideosByProductId { productId }` (`videoUrl`, `coverURL`, `isFree`).
  Seules les vidéos **gratuites ou achetées** sont importées (6 au maximum) ; les vidéos
  payantes sont comptées dans `metadata.supplier_diagnostics.paid_videos_skipped`.

Ces URLs de vidéo CJ exigent un en-tête `Referer` : la boutique les diffuse donc via
`/api/media/video?src=…`, qui ajoute l'en-tête et relaie les requêtes partielles (`Range`).

## 3. Comportement en cas de problème

- Fournisseur non reconnu → message explicite (seuls AliExpress et CJ sont branchés).
- Clés absentes → l'écran indique **les variables exactes** à ajouter, le reste de l'admin continue de fonctionner.
- Refus de l'API → le message brut du fournisseur est affiché (aucun échec silencieux).

## 4. Après l'import

Le produit est créé en **Brouillon**, `visible = false`, sans prix de vente calculé :
vérifiez le prix (le coût fournisseur est conservé dans `metadata.supplier_*`), la marge,
la catégorie et le fournisseur d'expédition, puis publiez-le depuis **Produits**.

### Ce que l'import écrit désormais sur la fiche produit

| Colonne | Source fournisseur |
| --- | --- |
| `weight_grams` | CJ `productWeight` / `variantWeight` (g) ; AliExpress `gross_weight` ou bloc « Weight » de la fiche |
| `length_mm` `width_mm` `height_mm` | CJ `variantLength/Width/Height` (mm) ; sinon « Package Size: 167*77*66(mm) » de la fiche |
| `origin_country` | pays des entrepôts CJ (`variants[].inventories[].countryCode`) |
| `hs_code` | CJ `entryCode` |
| `supplier_sku` / `supplier_url` | `productSku` / lien de la fiche (jamais affichés en boutique) |
| `processing_days` | `deliveryCycle` CJ (« 3-5 » → 3) ou délai AliExpress |
| `warranty_months` | uniquement si la fiche fournisseur l'écrit (« Warranty: 12 months ») |
| `specs` | lignes de la fiche fournisseur (« Material », « Package Size »…), publiées en **Fiche technique** |
| `metadata.supplier_shipping_origins` | tous les entrepôts capables d'expédier (liste de pays) |
| `metadata.supplier_logistics` | classe logistique (COMMON, BATTERY…) utile au transporteur |
| `metadata.supplier_material`, `supplier_packing`, `supplier_customs_name` | matière, emballage, nom douanier |

Les **variantes** du fournisseur sont créées comme vraies variantes du produit (SKU, nom, `vid`
dans `attributes.supplier_vid`) : la fiche offre alors les couleurs/tailles réellement stockées,
et la commande fournisseur retrouve chaque option. Leur prix reste hérité du produit tant
qu'aucun prix spécifique n'est saisi.

**Noms de modèles** (`lib/suppliers/variant-label.ts`) : CJ nomme une variante avec le nom du
produit suivi du modèle (« *Titre complet* White M »). L'import retire ce préfixe, lit les clés
structurées (`Color:Red;Size:M`), traduit les dimensions (`long=225,width=185,height=75` →
`225 × 185 × 75 mm`) et ne stocke que le modèle (`White M`). Un ré-import corrige les anciennes
variantes tant que leur nom est resté un simple copier-coller du titre (une étiquette modifiée à
la main n'est jamais écrasée). La fiche produit affiche une **ligne par modèle avec sa quantité** :
le client peut commander plusieurs modèles, tailles ou couleurs dans le même ajout au panier, et
chaque modèle devient une ligne de panier distincte.

### Livraison : une règle par fournisseur

Le checkout refuse une ligne physique dont le fournisseur n'a **aucune** règle de livraison
active. Un import crée donc automatiquement une règle pour le fournisseur concerné en recopiant
la règle « monde entier » existante (aucun tarif inventé), et le signale dans le message de
confirmation. La fiche produit affiche ensuite les **délais et frais par destination** réels.

### Deux modes de livraison au paiement

Le checkout propose deux services, et le choix est enregistré sur la commande
(`orders.metadata.shipping_method`, `shipping_carrier`) :

| Mode | Tarifs | Délais | Commande fournisseur |
| --- | --- | --- | --- |
| **Fournisseur (défaut)** | `logistic/freightCalculate` pour le pays du client : nom réel du transporteur, prix, taxes annoncées | `logisticAging` du transporteur | automatique **si l'interrupteur est activé** et si le crédit couvre marchandise + transport |
| **Express** | vos règles `shipping_zones`, **facturées au poids** : forfait + prix par kilo entamé | `min/max_delivery_days` de la règle | toujours manuelle (transporteur tiers) |

`POST /api/shipping/options` (panier courant) renvoie les deux listes avec leur prix en devise de
base, le délai, et pour chaque transporteur fournisseur la mention « automatique » ou « à valider
à la main ». Les tarifs sont recalculés à chaque changement de pays et à chaque modification du
panier.

**L'express est facturé sur le poids réel du colis** (`lib/shipping/rates.ts`) :

```
poids = Σ (poids unitaire du produit × quantité du panier)      // le même produit ×2 pèse deux fois
étapes = max(1, ceil(poids / billing_step_grams))               // 1000 g = par kilo entamé
prix   = amount_minor + étapes × price_per_kg_minor             // amount_minor = forfait fixe
```

Le poids, le nombre d'étapes et le prix au kilo sont affichés au client sous le transporteur
express ; la fiche produit annonce le prix d'une unité dans le tableau par destination. Les règles
express listées sont celles des fournisseurs **manuels** (sans API de commande) : elles
s'appliquent à tous les produits, quel que soit leur fournisseur ; une règle par pays gagne sur
la règle « monde entier ».

Les colonnes sont créées par la migration `20261219170000_shipping_per_kg_and_auto_orders.sql` :

| Colonne | Rôle |
| --- | --- |
| `shipping_zones.amount_minor` | forfait fixe de la règle (devise de base) |
| `shipping_zones.price_per_kg_minor` | prix par kilo entamé (`0` = tarif forfaitaire) |
| `shipping_zones.billing_step_grams` | tranche de facturation (1000 = par kilo) |
| `suppliers.auto_order_enabled` | interrupteur « passer les commandes automatiquement » |

Le client **doit choisir** un mode (et un transporteur) avant de calculer le prix : sans choix
explicite, le bouton « Préparer le devis » et le paiement restent bloqués.

Ce choix est visible **dès la fiche produit** et **dans le panier** (voir `docs/INTERFACE_ADMIN.md`) :
le sélecteur interroge les mêmes transporteurs, pour le pays détecté, et mémorise la sélection
(avec son prix) jusqu'au paiement. Sur la fiche produit, l'appel `POST /api/shipping/options`
utilise `preview: { productId, variantId, quantity }` pour chiffrer un produit qui n'est pas encore
dans le panier ; le panier, lui, chiffre le poids total (quantités comprises).

**Interrupteur d'automatisation** : *Réglages → Fournisseurs → Modifier → « Passer les commandes
automatiquement »* (`suppliers.auto_order_enabled`, désactivé par défaut). Tant qu'il est éteint,
le checkout annonce « Commande transmise à la main » et le webhook ne crée rien chez CJ.

**Commande automatique** (`lib/suppliers/auto-order.ts`, déclenchée par le webhook Stripe après
paiement) — cinq garde-fous :

1. uniquement si le client a choisi un transporteur **du fournisseur** ;
2. uniquement si **l'interrupteur du fournisseur est activé** ; sinon tâche `manual_required`
   (`automation_disabled`) et événement de commande ;
3. uniquement si l'API du fournisseur est configurée (`CJ_API_EMAIL`, `CJ_API_KEY`) ;
4. uniquement si le **solde couvre** la marchandise + le transport ; sinon **aucune commande n'est
   créée chez CJ** — une tâche `fulfillment_jobs` (`manual_required`) et un événement de commande
   expliquent le motif, à vous de la passer à la main ;
5. jamais deux fois : une tâche déjà `placed` pour cette commande arrête le traitement.

### Le client ne doit pas voir d'où vient le produit

### Rien du fournisseur ne doit être lisible par le client

Le bloc « Source vérifiée : CJ Dropshipping · https://… » qui terminait chaque description a été
supprimé : il invitait l'acheteur à commander moins cher à la source. Sont également retirés des
textes publics les liens vers `cjdropshipping`/`aliexpress`, les noms de ces plateformes et les
SKU fournisseur (`CJYD373829907GT`). La traçabilité reste dans `products.metadata`
(`supplier_source_url`, `supplier_imported_at`) et dans la fiche admin.

Les **pays d'origine** viennent des endpoints de stock : `/product/query` ne renvoie aucun
inventaire (`inventories` toujours vide), donc `lib/suppliers/cj.ts` interroge
`/product/stock/getInventoryByPid` (repli `/product/stock/queryByVid` sur quatre variantes) et
récolte chaque entrepôt (`countryCode`). La fiche produit affiche tous les points de départ
possibles, et le premier sert de pays d'expédition pour les devis transport.

Les **médias** suivent la même règle : une photo encore hébergée chez le fournisseur est servie par
`/api/media/image?id=…`, une vidéo par `/api/media/video?id=…`. La référence est opaque
(base64url, `lib/media/ref.ts`) : ouvrir l'image ou la vidéo dans un nouvel onglet ne révèle plus
l'adresse de la boutique source. Les deux routes vérifient une liste blanche d'hôtes
(`lib/media/public-image.ts`, `lib/media/playback.ts`), donc elles ne peuvent pas servir de relais
ouvert. À terme, le cron d'ingestion copie ces fichiers dans notre bucket `product-media` et
l'URL devient la nôtre : le proxy n'est qu'un filet de sécurité pour les médias non rapatriés.

## 5. Commandes fournisseur : automatique *ou* manuel

La fiche commande de l'admin (**Commandes → ouvrir une commande**) affiche désormais
l'adresse de livraison complète, avec un bouton **« Copier l'adresse complète »** (format prêt
à coller dans le formulaire CJ/AliExpress, téléphone, e-mail et référence de commande inclus).

Sous l'adresse, le bloc **« Commande fournisseur »** interroge CJ avant toute dépense :

| Étape | Endpoint CJ | Ce qui est vérifié |
| --- | --- | --- |
| solde | `GET /shopping/pay/getBalance` | montant disponible en USD |
| références | `GET /product/variant/query?variantSku=…` | `vid` des lignes qui n'en ont pas |
| transport | `POST /logistic/freightCalculate` | transporteurs et prix pour l'adresse réelle |
| commande | `POST /shopping/order/createOrderV2` | `payType` 3 (sans payer) ou 2 (solde) |
| paiement | `POST /shopping/pay/payBalance` | uniquement sur demande explicite |

Règles appliquées :

- **aucune** commande n'est envoyée si un champ d'adresse manque, si aucun transporteur ne
  dessert la destination, ou si une ligne n'a pas de référence fournisseur ;
- le bouton **« Commander et payer avec le solde »** est bloqué quand le solde ne couvre pas
  au moins le transport — on peut alors créer la commande sans la payer et la régler dans CJ ;
- chaque commande envoyée crée un `fulfillment_jobs` (`submitted`, `supplier_order_ref` = id CJ)
  et un événement dans la chronologie de la commande ;
- le number de commande CJ est notre `orders.order_number` : un renvoi ne crée pas de doublon ;
- **la méthode manuelle reste intacte** : rien n'est envoyé tant que l'opérateur ne clique pas.

Variables d'environnement : `CJ_API_EMAIL`, `CJ_API_KEY` (déjà utilisées par l'import).
