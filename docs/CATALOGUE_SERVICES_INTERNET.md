# Catalogue « services Internet » (source : dépôt Assaheb)

Ce document décrit comment le catalogue de `assavendo/assaheb` (noms de domaine, hébergement
web, certificats SSL) a été intégré dans la boutique Assavendo, ce qui a été décidé, et ce qui
reste à trancher.

Assaheb n'expose aucun dump SQL : ses données vivent en constantes dans `src/main.jsx`. Seule la
**grille tarifaire et les libellés** ont donc été repris ; le reste de son code (Edge Functions
DNA/PSP dépendantes de secrets) n'a pas été réutilisé.

## 0. Ce qui est en vente aujourd'hui

| Offre | État | Pourquoi |
| --- | --- | --- |
| `nom-de-domaine` (8 extensions) | **publié** | Livrable avec le compte revendeur DomainNameAPI. |
| 3 hébergements web | **brouillon**, catégorie inactive | Aucun fournisseur branché : les caractéristiques et les prix venaient du catalogue Assaheb, pas d'un contrat d'hébergement. |
| 3 certificats SSL | **brouillon**, catégorie inactive | DNA vend des certificats, mais aucune procédure de commande (CSR, validation, remise du certificat) n'est en place. |

Règle retenue : **on ne publie que ce qu'on peut livrer**. Un produit payé que personne ne peut
honorer coûte plus cher qu'une catégorie vide.

Pour remettre une famille en vente : brancher le fournisseur (ou la procédure manuelle), puis

```sql
update public.categories set active = true where slug in ('services-internet-hebergement', 'services-internet-ssl');
update public.products set status = 'published', visible = true
 where slug in ('hebergement-web-essentiel', 'hebergement-web-business', 'hebergement-web-performance',
                'certificat-ssl-dv', 'certificat-ssl-ov', 'certificat-ssl-wildcard');
```

La migration `20261220121000_catalog_internet_services.sql` porte désormais cet état : la relancer
ne republie pas ces six offres.

## 1. Correspondance des champs

| Assaheb (front) | Assavendo | Remarque |
| --- | --- | --- |
| Produit « domaine », « hébergement », « SSL » | `products` (une ligne par offre) | Pas de table parallèle : même modèle que le reste de la boutique. |
| Extensions (`.fr`, `.com`, …) avec prix | `product_variants` du produit `nom-de-domaine` | Une extension = une variante (`price_override_minor`). Le prix d'enregistrement et le prix de renouvellement sont dans `attributes`. |
| Catégories de la page d'accueil | `categories` : `services-internet` + `services-internet-domaines`, `-hebergement`, `-ssl` | La catégorie porte `attribute_schema`, donc les champs affichés en fiche produit. |
| Libellés FR/EN en dur | `title_fr/en`, `short_description_fr/en`, `description_fr/en`, `specs` | `specs` alimente le tableau « Détails » (aucune modification de l'UI nécessaire). |
| Saisie du nom de domaine dans le tunnel Assaheb | `products.customer_input_kind` + `cart_items.customer_input` + `order_items.customer_input` | Nouveau champ générique (voir §2). |
| Facturation annuelle de l'hébergement | `unit_label = 'month'`, `min_order_quantity = 12` | 12 mois minimum, prix affiché par mois. |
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

Les prix Assaheb sont en euros. Les produits ont malgré tout été enregistrés en **USD**, devise de
base de la boutique, avec conversion au taux du 2026-12-18 (1,07139) arrondie au ,90 supérieur :

| Offre | Prix source (EUR) | Prix boutique (USD) |
| --- | --- | --- |
| Domaine `.fr` | 9,90 / renouv. 12,90 | 10,90 / renouv. 13,90 |
| Domaine `.com` | 14,90 / renouv. 18,90 | 16,90 / renouv. 20,90 |
| Hébergement Essentiel / Business / Performance | 8,90 / 16,90 / 32,90 par mois | 5,90 / 10,90 / 21,90 par mois |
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
- `supabase/migrations/20261220121000_catalog_internet_services.sql` — catégories et 7 produits
  (1 domaine + 8 variantes TLD, 3 hébergements, 3 SSL). Idempotente : `on conflict (slug) do update`,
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
