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
