# Catalogue « services Internet » (source : dépôt Assaheb)

Ce document décrit comment le catalogue de `assavendo/assaheb` (noms de domaine, hébergement
web, certificats SSL) a été intégré dans la boutique Assavendo, ce qui a été décidé, et ce qui
reste à trancher. Depuis le 20 décembre 2026, seule la vente de **noms de domaine** subsiste :
l'hébergement a été **supprimé** du catalogue, les certificats SSL restent en brouillon.

Assaheb n'expose aucun dump SQL : ses données vivent en constantes dans `src/main.jsx`. Seule la
**grille tarifaire et les libellés** ont donc été repris ; le reste de son code (Edge Functions
DNA/PSP dépendantes de secrets) n'a pas été réutilisé.

## 0. Ce qui est en vente aujourd'hui

| Offre | État | Pourquoi |
| --- | --- | --- |
| `nom-de-domaine` (8 extensions) | **publié** | Livrable avec le compte revendeur DomainNameAPI. |
| 3 hébergements web | **supprimés** (produits et catégorie) | Aucun fournisseur : les caractéristiques et les prix venaient du catalogue Assaheb, pas d'un contrat d'hébergement. Rien ne permettait de livrer. |
| 3 certificats SSL | **brouillon**, catégorie inactive | DNA vend des certificats, mais aucune procédure de commande (CSR, validation, remise du certificat) n'est en place. |

Règle retenue : **on ne publie que ce qu'on peut livrer**. Un produit payé que personne ne peut
honorer coûte plus cher qu'une catégorie vide.

Pour remettre les SSL en vente : brancher la procédure (CSR, validation, remise du certificat), puis

```sql
update public.categories set active = true where slug = 'services-internet-ssl';
update public.products set status = 'published', visible = true
 where slug in ('certificat-ssl-dv', 'certificat-ssl-ov', 'certificat-ssl-wildcard');
```

L'hébergement, lui, n'existe plus en base : le remettre en vente demande d'abord un fournisseur,
puis un nouveau produit (la migration ne le recrée pas).

La migration `20261220121000_catalog_internet_services.sql` porte désormais cet état : la relancer
ne republie ni les SSL ni un hébergement.

## 0 bis. Les prix viennent du tarif revendeur, pas d'une conversion

Les premiers prix USD avaient été obtenus en convertissant les euros d'Assaheb (taux 1,07139).
C'était une invention comptable : le coût réel d'un domaine est celui que DNA facture au
revendeur. La console admin (fiche du produit « nom de domaine » → **Prix des extensions**) lit
maintenant `GET /v1/products/tlds` sur la passerelle, affiche coût revendeur / prix actuel / prix
proposé, et n'écrit qu'après validation.

- Prix de vente = coût revendeur × (1 + `DNA_MARGIN_PERCENT` / 100), arrondi au ,90 supérieur,
  jamais moins de 1,00 au-dessus du coût (`lib/domains/pricing.ts`).
- Le prix de renouvellement suit la même règle et est stocké dans `product_variants.attributes.renewal_minor`.
- Le coût et la date du calcul sont conservés (`cost_register_minor`, `cost_renew_minor`, `priced_at`)
  pour pouvoir expliquer un prix six mois plus tard.
- Le prix d'appel du produit devient l'extension la moins chère.
- La grille DNA est gratuite et hors quota ; la passerelle la garde une heure en mémoire.

Exemple, marge 40 %, `.com` : coût 11,40 USD → vente **15,90**, renouvellement 12,90 → **18,90**.

## 1. Correspondance des champs

| Assaheb (front) | Assavendo | Remarque |
| --- | --- | --- |
| Produit « domaine », « SSL » | `products` (une ligne par offre) | Pas de table parallèle : même modèle que le reste de la boutique. |
| Extensions (`.fr`, `.com`, …) avec prix | `product_variants` du produit `nom-de-domaine` | Une extension = une variante (`price_override_minor`). Le prix d'enregistrement et le prix de renouvellement sont dans `attributes`. |
| Catégories de la page d'accueil | `categories` : `services-internet` + `services-internet-domaines`, `-hebergement`, `-ssl` | La catégorie porte `attribute_schema`, donc les champs affichés en fiche produit. |
| Libellés FR/EN en dur | `title_fr/en`, `short_description_fr/en`, `description_fr/en`, `specs` | `specs` alimente le tableau « Détails » (aucune modification de l'UI nécessaire). |
| Saisie du nom de domaine dans le tunnel Assaheb | `products.customer_input_kind` + `cart_items.customer_input` + `order_items.customer_input` | Nouveau champ générique (voir §2). |
| Pas de fournisseur déclaré | `metadata.provisioning = "manual"` | La fourniture est humaine : commande visible dans l'admin avec la valeur demandée. |

## 2. Le champ « nom de domaine »

Un service qui ne peut pas être livré sans une information du client ne pouvait pas être vendu
correctement : la ligne de panier n'avait aucun endroit pour la porter.

- `products.customer_input_kind` ∈ `domain` | `text` | `null`, avec libellé et aide bilingues.
- `cart_items.customer_input` : la valeur est **normalisée en base** (`av_normalize_customer_input`) :
  minuscules, suppression du schéma `https://`, du `www.` initial, du chemin et du point final ;
  un domaine invalide est refusé (`invalid_domain_name`), et une valeur absente sur un produit qui
  en exige une est refusée (`customer_input_required`).
- La clé de ligne devient `product_id:variant_id:md5(valeur)` : deux domaines différents = deux
  lignes ; le même domaine deux fois = une ligne dont la quantité augmente.
- `av_cart_set_input` permet de corriger la valeur depuis la page panier. Si la correction aboutit
  à une ligne déjà présente, les quantités fusionnent au lieu d'échouer sur la contrainte unique.
- La valeur suit la commande : `order_items.customer_input`, le `snapshot`, la ligne Stripe, l'e-mail
  de confirmation, la page de commande, le détail admin et la fiche de préparation fournisseur.
- Le champ est configurable dans l'admin (fiche produit → « Champ demandé au client »).

Le texte libre (`text`) conserve sa casse et ses espaces : seul un domaine est réécrit en forme
canonique.

## 3. Prix : écart assumé EUR → USD

*(Historique : remplacé par le §0 bis.)* Les prix Assaheb sont en euros. Les produits ont malgré tout été enregistrés en **USD**, devise de
base de la boutique, avec conversion au taux du 2026-12-18 (1,07139) arrondie au ,90 supérieur :

| Offre | Prix source (EUR) | Prix boutique (USD) |
| --- | --- | --- |
| Domaine `.fr` | 9,90 / renouv. 12,90 | 10,90 / renouv. 13,90 |
| Domaine `.com` | 14,90 / renouv. 18,90 | 16,90 / renouv. 20,90 |
| SSL DV / OV / Wildcard | 20,90 / 64,90 / 107,90 par an | 20,90 / 64,90 / 107,90 par an |

Raison : `priceCart` refuse un panier mêlant plusieurs devises de base (`mixed_base_currencies`,
sévérité `error`), ce qui bloque le panier et le paiement. Mélanger un produit en EUR et le reste du
catalogue en USD aurait donc rendu la boutique inutilisable dès qu'un article physique et un domaine
étaient commandés ensemble.

Les montants d'origine sont **conservés** dans `products.metadata` (`eur_price_minor`,
`eur_renewal_minor`, `billing_months`) et `product_variants.attributes` (`register_eur_minor`,
`renewal_eur_minor`) : repasser en EUR ne demande qu'une mise à jour de `base_price_minor` et
`base_currency` le jour où toute la boutique sera en euros.

## 4. Migrations

- `supabase/migrations/20261220120000_customer_input.sql` — colonnes, normalisation, panier.
- `supabase/migrations/20261220121000_catalog_internet_services.sql` — catégories et 4 produits
  (1 domaine + 8 variantes TLD, 3 SSL). Idempotente : `on conflict (slug) do update`,
  variantes supprimées puis réinsérées.

## 5. Décisions restantes

1. **Devise** : afficher la grille en EUR (conversion globale de la boutique à prévoir), ou garder
   l'USD avec un libellé « prix indicatif » ?
2. **Renouvellement** : automatique (prélèvement) ou relance manuelle ? Aucun mécanisme de
   renouvellement n'existe aujourd'hui.
3. **Disponibilité des domaines** : aucune vérification WHOIS/registraire n'est branchée ; la fiche
   produit annonce une vérification manuelle sous un jour ouvré et un remboursement si le domaine
   est pris.
4. **Fourniture** : `provisioning = "manual"` ; reste à choisir le registraire et l'automatisation.
5. **TVA** : `tax_mode` de la boutique inchangé ; les services Internet sont vendus comme les autres
   lignes.
