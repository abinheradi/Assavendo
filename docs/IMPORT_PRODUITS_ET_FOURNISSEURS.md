# Import de produits et réglages multi-fournisseurs

## 1. Ce que produit une analyse IA

Un cycle (`/admin` → Automatisation IA) enchaîne : recherche → rédaction → relecture → création des brouillons.

Depuis la migration `20261218120000_product_supplier_settings.sql`, chaque brouillon est **complet par construction** :

| Donnée | Source |
| --- | --- |
| Images (jusqu'à 8) | `image_urls` du candidat **+ lecture de la page source** (`lib/ai/medias.ts`) |
| Vidéos (jusqu'à 4) | balises `<video>` / `<source>` et liens `.mp4`/`.webm` de la page source |
| Description longue FR + EN | rédaction IA ; à défaut, reconstruction déterministe (`buildDescription`) |
| Poids, dimensions, garantie, origine, MOQ, conditionnement, HS, code-barres | `lib/ai/specs.ts` (lecture des paramètres du fournisseur, FR/EN/NL) |
| Délai de préparation | `lead_time_days` du candidat, sinon réglage du fournisseur |
| Marge | marge du fournisseur, sinon réglage boutique |

Les paramètres sont lus même quand la rédaction IA échoue : les valeurs viennent du texte de la fiche, pas du modèle.

## 2. Porte de publication

`lib/commerce/product-quality.ts` est utilisé à deux endroits :

1. **Serveur** — `POST`/`PATCH /api/admin/products` refusent `status = 'published'` si la fiche est vide :
   description longue FR ou EN < 40 mots, aucune image, ou poids absent pour un produit physique (HTTP 400 + liste des champs).
2. **Admin** — le formulaire produit affiche la même liste en direct (bloquante ou indicative) avant l'enregistrement.

Champs bloquants : description EN vide/courte, description FR vide/courte, aucune image, poids manquant (physique).
Champs indicatifs : titre FR identique à l'EN, description FR copiée de l'EN, dimensions incomplètes, MOQ manquant.

## 3. Réglages par fournisseur

`suppliers` porte désormais les réglages de chaque source (onglet Fournisseurs → Modifier) :

- **Intégration** : `adapter` (`manual`, `cj`, `aliexpress`, `feed`, `api`), `auth_type`, `api_base_url`, `feed_url`, `api_key_ref`, `api_secret_ref`, `column_mapping` (champ interne → colonne du flux) ;
- **Tarification** : `currency` (devise de facturation), `default_margin_percent` ;
- **Logistique** : `warehouse_country`, `handling_days`, `sla_days`, `default_moq`, `default_pack_size`, `payment_terms`, `returns_policy` ;
- **Synchronisation** : `sync_enabled`, `sync_interval_minutes`, `last_sync_at` ;
- `notes` pour les consignes internes.

Ces valeurs sont utilisées : la marge du fournisseur remplace la marge boutique pour ses brouillons, et son MOQ / conditionnement / délai / pays d'expédition complètent les valeurs absentes de la fiche.

**Secrets** : seuls les *noms* de variables d'environnement sont stockés (`CJ_API_KEY`, `CJ_API_SECRET`…), jamais les valeurs.

## 4. Colonnes produit ajoutées

`length_mm`, `width_mm`, `height_mm`, `hs_code`, `barcode`, `origin_country`, `condition`, `warranty_months`, `processing_days`, `video_urls` (jsonb), `specs` (jsonb), `supplier_sku`, `supplier_url`.

Elles sont éditables dans le formulaire produit (onglets Logistique / Médias) et visibles côté boutique : `gallery` et `video_urls` alimentent la galerie de la page produit (les vidéos sont lues avec un lecteur natif).

## 5. Vérifications après déploiement

1. Lancer une analyse IA sur une fiche marketplace (plusieurs images) et vérifier en base : `gallery` > 0, `video_urls` si la fiche en contient, `weight_grams` non nul, `description_fr` ≠ `description_en`.
2. Tenter de publier un brouillon incomplet depuis l'admin : l'enregistrement doit être refusé avec la liste des champs manquants.
3. Modifier un fournisseur (marge, MOQ, devise) puis relancer une analyse : les nouveaux brouillons reprennent ces réglages.
