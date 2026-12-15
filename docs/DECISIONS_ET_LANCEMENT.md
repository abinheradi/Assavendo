# Assavendo — Décisions validées et conditions de lancement

Date : 15 décembre 2026. Complète `docs/ECARTS_CAHIER_DES_CHARGES.md` (référence : cahier des charges v1.1, §1.3).

## Décisions validées par l'exploitant

| Sujet (cahier §1.3) | Décision |
|---|---|
| Pays d'immatriculation | Royaume-Uni |
| Devise comptable de base | USD |
| Modèle commercial | Entité unique (la boutique encaisse et achète auprès des fournisseurs ; pas de marketplace ni de reversement vendeur) |
| Portée du lancement | International ciblé — les pays réellement desservis sont définis par les zones de livraison actives et les frais/délais saisis dans le back-office |

Ces valeurs sont enregistrées dans `store_settings` (`store_country = GB`, `base_currency = USD`, `business_model = single_entity`, `launch_scope = international`, `quote_country_hint = GB`) et exposées par `av_public_settings()`.

## Informations encore attendues de l'exploitant

1. **Identité légale complète** (à saisir dans Administration → Réglages → « Store operator ») : raison sociale, numéro Companies House, siège social, numéro de TVA le cas échéant, e-mail de contact public. Sans ces informations, les pages légales affichent une mention « à publier » et le lancement au Royaume-Uni n'est pas conforme (Companies Act 2006 / E-Commerce Regulations 2002).
2. **Stripe** : la clé secrète et le secret du webhook ne sont pas configurés dans Vercel (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`). Le checkout renvoie actuellement `503 payment_not_configured`. Les clés Stripe doivent provenir du compte Stripe de l'entité britannique.
3. **Catalogue réel** : produits, variantes, paliers, fichiers numériques, fournisseurs et zones de livraison (aucune donnée pour l'instant).
4. **Politiques commerciales** : frais et seuils de livraison offerte, règles de marge/prix plancher par catégorie, politique de remboursement par type de produit, pays exclus.
5. **Prestations web** : niveau de personnalisation (prix fixe, devis, forfait, acompte par jalons).

## Conséquences réglementaires et techniques des décisions

### Royaume-Uni (entité + clients britanniques)
- **Droit de rétractation** : le vendeur de contenu numérique doit obtenir le consentement exprès du consommateur avant la livraison immédiate. C'est fait : une case dédiée est affichée au checkout (libellé FR/EN mis à jour), le webhook Stripe ne délivre les fichiers qu'après paiement, et l'acceptation est horodatée dans `order_events` (`checkout_consent`) ainsi que dans `orders.metadata`.
- **Pages légales** : CGV, confidentialité, livraison et retours incluent les références au Consumer Rights Act 2015, aux Consumer Contracts Regulations 2013 (annulation 14 jours produits physiques, perte du droit de rétractation sur contenu numérique téléchargé selon l'art. 37) et au UK GDPR / ICO.
- **TVA britannique** : les ventes au Royaume-Uni sont taxable dès qu'elles ont lieu au UK. La collecte et l'affichage TTC/HTC restent à paramétrer (§3.6) — non bloquant pour un catalogue USD affiché HT, mais nécessaire avant les ventes au Royaume-Uni.

### International
- Les prix sont convertis depuis la devise comptable USD par le moteur FX (source open.er-api.com, marge FX configurable, taux figé dans le devis et la commande).
- Les pays desservis pour le physique sont exactement ceux couverts par une zone de livraison active ; un pays non desservi est signalé et bloque le checkout.
- Les taxes locales (UE, États-Unis, etc.) ne sont pas calculées automatiquement : le mode fiscal reste `manual_review_required`. Stripe Tax peut être activé via `STRIPE_TAX_ENABLED=true` une fois la décision fiscale prise avec un professionnel.

## Ordre recommandé pour la mise en service

1. Saisir l'identité légale et l'e-mail de contact dans le back-office (Réglages).
2. Configurer Stripe (clés + webhook signé) dans Vercel.
3. Créer le catalogue (produits, variantes, paliers, fichiers), au moins un fournisseur actif, des zones de livraison et les frais.
4. Publier des produits (statut `published`, `visible = true`).
5. Tester un paiement de bout en bout sur le domaine de production (site URL Supabase Auth à mettre à jour, e-mails de confirmation).
6. Compléter les emails transactionnels et factures (P0 restants — voir `ECARTS_CAHIER_DES_CHARGES.md`).
