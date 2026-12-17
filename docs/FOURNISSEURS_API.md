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
`/product/query?pid=…` : nom, `bigImage`, `productImageSet`, `variantList`
(SKU, prix, stock) et description.

## 3. Comportement en cas de problème

- Fournisseur non reconnu → message explicite (seuls AliExpress et CJ sont branchés).
- Clés absentes → l'écran indique **les variables exactes** à ajouter, le reste de l'admin continue de fonctionner.
- Refus de l'API → le message brut du fournisseur est affiché (aucun échec silencieux).

## 4. Après l'import

Le produit est créé en **Brouillon**, `visible = false`, sans prix de vente calculé :
vérifiez le prix (le coût fournisseur est conservé dans `metadata.supplier_*`), la marge,
la catégorie et le fournisseur d'expédition, puis publiez-le depuis **Produits**.
