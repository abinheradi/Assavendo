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

## 6. Paliers de prix et variantes

Une fiche marketplace affiche presque toujours un tarif dégressif et des options (couleur, taille).
Ils sont désormais importés avec le brouillon :

- **Paliers** — `candidate.price_tiers` (lu par le modèle) ou, à défaut, `extractPriceTiers()`
  qui relit la fiche (« 1-39 units: 12.20 EUR », « à partir de 40 pièces : 11,11 € »,
  « 40+ pcs $9.90 »). Les prix sont convertis dans la devise de la boutique puis écrits
  dans `product_price_tiers`.
- **Variantes** — `candidate.variants` → `product_variants`, avec libellé français
  (Noir, Blanc, Argent…) et SKU dérivé du SKU fournisseur.

**Garde-fous** (`buildTierRows`) : un palier n'est conservé que s'il démarre au-delà du MOQ,
qu'il est **moins cher** que le prix unitaire et qu'il reste **au-dessus de 50 %** de ce prix,
et que la suite est strictement décroissante. Sinon la fiche est ignorée : mieux vaut aucun
palier qu'un prix de vente erroné.

## 7. Synchronisation des flux fournisseurs

Le worker est `lib/sourcing/sync.ts`, appelé par deux chemins :

| Chemin | Déclenchement |
| --- | --- |
| `GET /api/cron/suppliers` | Vercel Cron **quotidien** (`0 5 * * *`, `CRON_SECRET`) — le plan Hobby refuse les crons infra-journaliers ; jusqu'à 8 fournisseurs par passage dans un budget de 40 s |
| `POST /api/admin/suppliers/sync` | Bouton **Synchroniser** de l'onglet Fournisseurs (admin + MFA) |

Sont synchronisés les fournisseurs `sync_enabled = true` dont `feed_url` est renseignée et dont
`last_sync_at` dépasse `sync_interval_minutes`. Formats acceptés : **CSV** (`,` `;` tabulation),
**JSON** (`[{…}]` ou `{products|items|data|results: […]}`), **XML** (`<item>`/`<product>`, y compris
préfixes `g:`). Sans `column_mapping`, les colonnes courantes sont détectées automatiquement
(`sku`, `name`, `price`, `stock`, `weight`, `image_url`, `ean`, `hs_code`…).

Comportement :

1. rattachement des lignes aux produits par `supplier_sku` (puis `sku`) ;
2. mise à jour du coût (converti devise fournisseur → devise boutique), du stock si le produit suit
   son inventaire, du poids et des médias **uniquement s'ils manquent** ;
3. prix recalculé **seulement** pour les produits en `cost_plus_margin` — un prix manuel reste
   celui du marchand ;
4. les lignes inconnues deviennent des **brouillons** (`source: feed_sync`, 50 max par passage),
   jamais des produits publiés ;
5. `suppliers.last_sync_at` est mis à jour et un résumé est écrit dans `audit_log`
   (`action = supplier.feed_sync`).

Exemple de mapping CSV :

```
sku: item_code
title: product_name
cost_price: price_eur
stock: qty
weight_grams: weight_kg
image_url: image_link
```

## 8. Conversion des poids à la synchronisation

Les flux mélangent grammes et kilos. `mapRecord()` normalise : `0.294`, `1,2 kg` et `294` donnent
respectivement 294 g, 1200 g et 294 g.

## 9. Adaptation au vocabulaire de chaque source

Un même paramètre ne s'appelle pas pareil partout : *net weight* / *Poids net* / *Gewicht* /
*Peso netto* ; *Dimension* / *Size* / *Abmessungen* / *Afmetingen*. L'import lit désormais la
fiche avec **les mots de la source**, pas seulement avec un dictionnaire fixe.

### Côté fournisseur — `suppliers.parameter_mapping`

Réglable dans l'onglet Fournisseurs, champ *Vocabulaire des paramètres de cette source* :

```
weight_grams: Peso netto | Gewicht
dimensions: Abmessungen | Size
origin_country: Herkunftsland | Country of origin
warranty_months: Garanzia
moq: Quantità minima
pack_size: Taglia pacco
hs_code: Codice doganale
barcode: EAN
```

Les libellés déclarés passent **avant** le vocabulaire intégré (FR/EN/DE/NL/IT/ES), qui reste
le repli. Vérifié : sans mapping, une fiche italienne perdait poids, garantie, MOQ, lot et code
douanier ; avec mapping, les huit champs sont lus.

Champs reconnus : `weight_grams`, `dimensions`, `origin_country`, `warranty_months`, `moq`,
`pack_size`, `hs_code`, `barcode` (constante `MAPPABLE_FIELDS` dans `lib/ai/specs.ts`).

### Côté produit — paramètres conservés et complétables

L'onglet **Logistique** de la fiche produit affiche désormais les *Paramètres du fournisseur*
(`products.specs`, un « nom : valeur » par ligne) : tous les paramètres de la source sont
conservés, quel que soit le fournisseur, et restent modifiables. Le bouton **Remplir les
champs vides** relit ce texte et complète poids, dimensions, origine, garantie, HS, code-barres,
MOQ et conditionnement — sans jamais écraser une valeur déjà saisie.

C'est ce même extracteur qui alimente l'import IA (`assembleDraftRow`), donc un produit importé
arrive avec ses paramètres déjà répartis entre les champs canoniques **et** le texte d'origine.

## 10. « Tous les pays » — le mot ALL

Dans **Zone de livraison → Pays de destination** (et dans **Fournisseur → Régions desservies**), écrire
`ALL` — ou `MONDE`, `WORLD`, `GLOBAL`, `*` — sélectionne **tous les pays**. Un bouton
**Tous les pays** fait la même chose en un clic.

Ce qui change :

- le jeton `ALL` est stocké tel quel (1 valeur, pas 249 codes) : les pays ajoutés à l'ISO plus tard
  sont couverts automatiquement ;
- si `ALL` figure dans une liste (`FR, ALL`), c'est `ALL` qui gagne ;
- `lib/commerce/regions.ts` expose `normalizeCountryCodes`, `isWorldwide`, `zoneCoversCountry`,
  `expandCountryCodes`, `describeCountries` — utilisés par l'API admin, le calcul de livraison
  (`lib/commerce/store.ts`) et les écrans (`Tous les pays` au lieu de la liste) ;
- le tunnel de commande accepte alors **toute** destination : `/api/shipping/countries` renvoie la
  table ISO complète (249 codes) et les sélecteurs du panier / du paiement s'élargissent en
  conséquence — jamais plus étroits qu'avant, donc aucune régression pour les boutiques à zones
  limitées ni pour les produits numériques.

### Priorité des règles : le pays nommé gagne

`pickZoneForCountry` (dans `lib/commerce/regions.ts`) choisit le tarif appliqué :

1. si une zone **cite explicitement** le pays, c'est elle qui gagne ;
2. sinon, la zone `ALL` sert de **repli** ;
3. deux zones explicites pour le même pays = ambiguïté, le paiement refuse (config à corriger).

Exemple en production : `Tanzania $3`, `Kenya $8`, `Rwanda $10`, `Uganda $9` restent en place, et
une zone `ALL $9 (5–15 j)` couvre le reste du monde. Un client au Nigeria paie 9 $, un client en
Tanzanie paie toujours 3 $, et aucun pays n'est refusé.

### Sélecteur de pays avec recherche

Un menu natif à 249 entrées est inutilisable : `components/shop/country-picker.tsx` fournit une
combobox (recherche par nom ou par code ISO, accents ignorés, navigation clavier ↑ ↓ Entrée
Échap, rôles ARIA `combobox`/`listbox`). Elle remplace les menus déroulants du **panier** et du
**paiement** (adresse de livraison et de facturation).
