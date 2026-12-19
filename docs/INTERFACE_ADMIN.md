# Interface : boutique et administration

Ce document décrit la navigation des écrans longs (boutique et administration) : où se trouve
chaque bloc, comment y aller sans faire défiler une page entière, et comment les données
volumineuses sont présentées.

## 1. Boutique — le mode de livraison est visible avant le paiement

Le choix de livraison ne vit plus seulement à l'étape 3 du paiement :

| Écran | Ce qui s'affiche |
| --- | --- |
| **Fiche produit** (`components/shop/shipping-chooser.tsx`) | Les deux services avec leurs prix réels pour le pays détecté et la quantité choisie. Le mode « fournisseur » interroge le fournisseur pour ce produit (via `preview` de `/api/shipping/options`), l'express applique vos règles au poids. |
| **Panier** | Le même sélecteur, cette fois sur le panier complet : le poids total (quantités comprises) est utilisé pour l'express, et le transporteur choisi apparaît dans le récapitulatif avec son prix. |
| **Tiroir panier** | Rappel du transporteur choisi et de son prix. |
| **Paiement** | La sélection faite plus tôt est pré-remplie ; elle reste obligatoire avant de calculer le prix et de payer. |

La sélection est mémorisée côté client (`av_shipping_choice`) **avec le pays** : changer de pays
efface un choix qui ne correspond plus à la destination.

Le sélecteur de transporteur est une liste déroulante en petite police (nom · délai — prix), avec
les détails du transporteur retenu juste en dessous (poids facturé, prix au kilo, taxes).

## 2. Boutique — modèles d'un produit

`components/shop/product-purchase.tsx` affiche les modèles dans un bloc repliable :

- en-tête compact « Modèles · 31 · 2 choisi(s) » ;
- recherche dès que la liste dépasse dix modèles ;
- liste à défilement interne (hauteur limitée), petite police, une ligne par modèle avec son
  compteur de quantité : plusieurs modèles, tailles ou couleurs dans un seul ajout au panier.

## 3. Administration — menu flottant de blocs

`app/admin/panels/section-nav.tsx` fournit une barre collante sous la barre supérieure : elle
suit le défilement (scroll-spy) et saute au bloc cliqué.

| Écran | Options du menu |
| --- | --- |
| **Aperçu** | Commandes récentes · Checklist de préparation · Pouls opérationnel · Intégration des paiements (avec compteurs et alerte sur la checklist). |
| **Commandes** | Commandes · Diagnostic des paiements. |
| **Produits** | Un bouton par statut (Publié, Brouillon, À vérifier, Suspendu, Archivé) avec le nombre de produits ; le clic ouvre le bloc correspondant. |
| **Automatisation IA** | Fournisseurs · Ordre de recherche · Ordre de rédaction · Nouvelle génération · Exécutions. |

Les corps de blocs volumineux (commandes récentes) défilent à l'intérieur du bloc : un long
historique ne repousse plus les autres blocs hors de l'écran.

## 4. Administration — catalogue groupé par statut

`app/admin/panels/product-blocks.tsx` remplace la table unique par **cinq blocs**, un par statut
(`draft`, `pending_review`, `published`, `suspended`, `archived`) :

- l'en-tête affiche le statut, le nombre de produits et ce que ce statut signifie ;
- le bloc s'ouvre au clic, ou automatiquement quand une recherche est en cours ;
- chaque ligne garde les actions « Modifier » et « Catalogue ».

## 5. Ajouter un écran à menus

1. Donner un `id` à chaque bloc et la classe `adm-anchor-target`.
2. Poser `<SectionNav items={[{ id, label, hint? }]} />` après l'en-tête de page.
3. Si le bloc doit s'ouvrir au clic, passer `onSelect` (`ProductStatusBlocks` s'en sert déjà).
