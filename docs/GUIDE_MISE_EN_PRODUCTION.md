# Guide de mise en production — Assavendo

Ce guide décrit la mise en ligne de **ce dépôt Next.js**, de Supabase et de Stripe, jusqu'à l'ouverture contrôlée des ventes. Il distingue les réglages réellement présents dans le code des services encore à choisir ou à intégrer. Ce n'est pas un avis juridique, fiscal ou comptable : faites valider les obligations applicables au pays de l'entité et aux pays des clients avant de percevoir des paiements.

> **Domaines visés :** `assavendo.store` et `assavendo.shop`. Le domaine canonique recommandé est `https://assavendo.store`; l'autre domaine doit rediriger vers celui-ci (301), sauf décision différente. Ne configurez `APP_URL` qu'avec le domaine canonique. Le code de checkout compare l'en-tête `Origin` à `APP_URL` : un domaine alternatif utilisé directement peut sinon être refusé.

## 1. Ce que signifie « prêt pour la production »

Le dépôt contient le storefront Next.js, les pages FR/EN, les routes commerce et administration, l'accès Supabase, Stripe Checkout et son webhook signé. La présence d'une intégration dans le code ne signifie pas que le service externe est configuré ou que le processus opérationnel existe.

À traiter avant les premières ventes :

- clés **live** Stripe, webhook live et test complet d'un paiement, remboursement et événement webhook ;
- un catalogue vrai et vérifié, fournisseurs actifs, stock, zones/frais/délais de livraison et capacité à honorer les commandes ;
- coordonnées légales exactes et politiques vérifiées ;
- décision et configuration fiscales, notamment TVA applicable ;
- e-mails transactionnels, factures/numérotation, retours, support et réconciliation comptable. Les e-mails transactionnels et les factures PDF ne sont pas actuellement fournis par ce dépôt ; il faut choisir et intégrer un service/workflow avant de promettre ces fonctions.

Gardez les ventes fermées jusqu'à ce que tous les contrôles de la section 9 soient verts.

## 2. Ordre conseillé des environnements

1. **Supabase production** : projet dédié aux données de production, région choisie selon résidence des données et obligations de l'entreprise. Ne réutilisez pas les identifiants d'un projet de test sans décision explicite.
2. **Vercel Preview** : déploiements de branches/PR avec clés Supabase et Stripe de test. N'y mettez aucune donnée réelle client.
3. **Vercel Production** : branche de production (`main`), variables live, domaines définitifs et migrations contrôlées.
4. **Stripe** : compte au nom de l'entité qui vend. Vérifiez identité, compte bancaire, pays, devise de règlement, moyens de paiement et accès du responsable avant d'activer les clés live.

Utilisez des secrets et données distincts pour Preview et Production. Limitez les personnes ayant accès à Vercel, Supabase, Stripe et au DNS ; activez la MFA sur ces comptes également.

## 3. Variables d'environnement

Dans Vercel → **Project → Settings → Environment Variables**, ajoutez chaque variable aux environnements nécessaires. Les variables `NEXT_PUBLIC_*` sont incorporées au bundle client : elles ne doivent contenir que des valeurs publiables. Toutes les clés secrètes restent sans préfixe public.

### Nécessaires au fonctionnement commerce

| Variable | Environnements | Valeur / rôle |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Preview + Production | URL du projet Supabase correspondant à l'environnement, forme `https://<project-ref>.supabase.co`. Publique. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Preview + Production | Clé publishable/anon du même projet. Publique ; la sécurité des données dépend des politiques RLS, pas du secret de cette clé. |
| `SUPABASE_SERVICE_ROLE_KEY` | Preview + Production | Clé serveur privilégiée du même projet. **Secret absolu**, jamais `NEXT_PUBLIC_`, jamais dans Git ou navigateur. Les webhooks, écritures FX et tâches privilégiées en dépendent. |
| `APP_URL` | Preview + Production | URL de base HTTPS exacte pour checkout, retours Stripe et métadonnées. Production : `https://assavendo.store` (sans slash final si possible). Preview : URL stable de preview autorisée pour les essais. |
| `STRIPE_SECRET_KEY` | Preview + Production | Clé secrète Stripe `sk_test_…` en Preview, `sk_live_…` seulement en Production après validation. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Preview + Production | Clé publique assortie (`pk_test_…` ou `pk_live_…`) au même mode que `STRIPE_SECRET_KEY`. |
| `STRIPE_WEBHOOK_SECRET` | Preview + Production | Secret `whsec_…` donné par **l'endpoint webhook de cet environnement**. Celui-ci diffère entre Stripe CLI, endpoint Preview et endpoint Production. |

### Options du produit / services externes

| Variable | Nécessité | Fonction et consigne |
|---|---|---|
| `CRON_SECRET` | Obligatoire si l'automatisation IA/cron est utilisée | Secret aléatoire fort partagé avec Vercel Cron ; l'endpoint `/api/cron/ai` répond 503 s'il manque et 401 si incorrect. Générer avec `openssl rand -hex 32`. Ne le passez pas dans une URL ; l'appel Vercel Cron emploie `Authorization: Bearer …`. |
| `AI_KEYS_SECRET` | Recommandé si vous configurez des clés de fournisseurs IA depuis l'admin | Clé de chiffrement stable pour les identifiants IA enregistrés dans la base. Générer une valeur aléatoire forte, par ex. `openssl rand -hex 32`. Gardez-la sauvegardée en coffre : la changer peut rendre les clés précédemment chiffrées illisibles. Le code peut se rabattre sur la clé service Supabase, mais une clé distincte réduit le couplage. |
| `STRIPE_TAX_ENABLED` | Facultatif, **laisser absent ou `false` tant que la fiscalité n'est pas validée** | Seule la valeur exacte `true` active `automatic_tax` dans Stripe Checkout. N'activez pas avant d'avoir configuré Stripe Tax, les enregistrements fiscaux, les pays et les règles. Le mode actuel de réglages est `manual_review_required`; activer cette variable ne remplace ni une analyse fiscale ni un examen de `store_settings`. |
| `PAGESPEED_API_KEY` | Facultatif | Clé Google PageSpeed Insights pour les rapports de performance. Le code accepte aussi `GOOGLE_PAGESPEED_API_KEY` (nom historique). Préférez `PAGESPEED_API_KEY`. Sans clé, les outils de diagnostic utilisent le mode dégradé et peuvent se heurter aux quotas publics. |
| `NEXT_PUBLIC_APP_URL` | Facultatif / compatibilité | Fallback lu par l'adaptateur IA après `APP_URL`. Définir `APP_URL` en premier ; ne pas fournir deux valeurs contradictoires. Publique si définie. |

`EXCHANGE_RATE_API_KEY` figure dans l'ancien `.env.example`, mais le code actuel de `lib/rates.ts` utilise `open.er-api.com` sans cette variable. Elle n'est donc pas requise par cette version. Le taux est conservé dans Supabase lorsqu'une clé service est disponible et le dernier taux enregistré n'est réutilisé qu'au plus 72 heures. Prévoyez néanmoins une surveillance de la source de change.

Variables système comme `NODE_ENV` et celles fournies automatiquement par Vercel (`VERCEL_*`) ne doivent pas être inventées ni copiées depuis un autre projet. Ne mettez jamais de valeurs secrètes dans le guide ou dans un ticket. Le fichier `.env.example` ne contient que des exemples ; `.env.local` est ignoré par Git.

## 4. Domaines, DNS, HTTPS et URL canonique

1. Dans Vercel → **Project → Settings → Domains**, ajoutez `assavendo.store`, `www.assavendo.store`, `assavendo.shop` et éventuellement `www.assavendo.shop` selon la politique retenue. Suivez les enregistrements DNS exacts que Vercel affiche ; ne devinez pas les cibles CNAME/A/AAAA.
2. Choisissez un seul hôte canonique. Recommandation : `https://assavendo.store`; redirigez en 301 `www.assavendo.store`, `assavendo.shop` et `www.assavendo.shop` vers l'URL canonique, en conservant chemin et paramètres utiles. N'exposez pas deux boutiques indépendantes sur ces domaines par inadvertance.
3. Vérifiez que Vercel indique les domaines comme **Valid Configuration** et que le certificat TLS est émis. Testez HTTP→HTTPS, variantes www/non-www et redirections dans un navigateur et avec `curl -I`.
4. Définissez `APP_URL=https://www.assavendo.store` dans les variables **Production**, puis redéployez. Le site construit son `metadataBase` depuis cette valeur. La route checkout refuse un `Origin` qui ne correspond pas à `APP_URL` (le domaine employé doit donc être exactement celui de `APP_URL` : Vercel redirige `assavendo.store` vers `www.assavendo.store`, c'est l'hôte `www` qui est servi).
5. Le site utilise les chemins localisés `/fr/...` et `/en/...` (redirection selon cookie/Accept-Language), pas des chemins juridiques « slug » comme `/mentions-legales`. Le DNS seul ne déplace pas la production : vérifiez que les domaines Vercel pointent vers le **bon projet**.
6. Les en-têtes configurés dans `next.config.ts` comprennent HSTS avec `includeSubDomains; preload`. Avant d'ajouter le domaine à une liste HSTS preload, assurez-vous que **tous** ses sous-domaines seront servis en HTTPS de façon permanente.

## 5. Supabase : base, sécurité, Auth et admin

### Base de données et migrations

- Vérifiez le projet/région, le plan, les sauvegardes automatiques, la rétention et la procédure de restauration. Activez un environnement staging séparé.
- Appliquez les migrations de `supabase/migrations/` dans l'ordre lexical (horodatages croissants), une seule fois par environnement, puis vérifiez le journal des migrations, tables/fonctions, triggers et politiques RLS. Ne réexécutez pas manuellement tout le contenu si le projet a déjà des migrations appliquées : certains fichiers attendent un schéma existant. Utilisez le flux contrôlé Supabase CLI (`supabase link` sur le bon projet, `supabase migration list`, revue, puis `supabase db push`) ou la procédure de migration déjà adoptée par l'équipe.
- Comparez la liste des migrations locales et distantes avant tout `db push`; relisez les changements SQL et faites une sauvegarde avant une migration de production. N'utilisez jamais le projet de production pour tester des migrations destructives.
- Vérifiez dans Supabase que les tables exposées ont RLS activée et que les fonctions `SECURITY DEFINER` ont des permissions limitées. La clé anon est publique ; la clé service contourne RLS et ne doit être appelée que côté serveur.
- La migration crée le bucket privé `product-files` et des politiques réservées à l'admin. Confirmez le bucket, les limites de taille et l'accès privé après migration ; ne rendez pas publics les fichiers numériques payants.

### Auth et compte administrateur

- Supabase → **Authentication → URL Configuration** : `Site URL` = `https://assavendo.store`; ajoutez les URL de redirection précises nécessaires aux environnements Preview et Production. Évitez les jokers larges et `localhost` en production.
- Confirmez l'URL de confirmation e-mail, les modèles de mail et le fournisseur SMTP. Pour une production réelle, configurez un SMTP transactionnel vérifié (domaine d'envoi, SPF, DKIM, DMARC) ; les limites SMTP par défaut ne conviennent généralement pas à une boutique.
- Désactivez l'inscription publique si elle n'est pas nécessaire au parcours. Créez le compte propriétaire avec une adresse contrôlée, vérifiez son e-mail, activez un facteur TOTP puis vérifiez qu'il n'a accès à `/admin` qu'après MFA.
- Le rôle admin est dans `public.profiles.role`; il n'est pas accordé par une simple inscription ou par un rôle envoyé du navigateur. Après création du compte, relevez son UUID dans Supabase Auth et attribuez le rôle au seul compte approuvé via une opération SQL contrôlée :

```sql
-- Remplacer par l'UUID vérifié du compte propriétaire, jamais un UUID inventé.
update public.profiles
set role = 'admin'
where id = '<UUID_AUTH_VERIFIE>';
```

- Vérifiez dans l'admin qu'un compte client ordinaire est refusé et qu'un compte admin sans second facteur ne peut ni lire ni modifier les données administratives. Créez une procédure de récupération du facteur MFA qui ne dépend pas du seul compte propriétaire.

### Réglages de la boutique (Administration → Réglages)

Avant publication, vérifier et enregistrer : raison sociale, forme et pays d'immatriculation, numéro d'entreprise, adresse enregistrée, e-mail de contact, TVA si applicable ; pays, devise comptable et langues ; politique de taxes ; état checkout. La devise comptable par défaut est **USD**. Changer la devise dans l'admin convertit les prix, coûts, frais et coupons selon le flux dédié : relisez les montants convertis avant validation et n'effectuez pas l'opération à la légère.

Les pages légales lisent les champs d'identité depuis `store_settings`. Confirmez qu'ils correspondent aux registres officiels et que les dates, délais de réponse, droit de rétractation, remboursements et informations de confidentialité ont été validés pour l'entité réelle.

## 6. Stripe : test, webhook et activation live

1. En mode test Stripe, configurez des clés `sk_test_…` et `pk_test_…` ensemble en Preview. Ne mélangez jamais les clés test/live.
2. Créez un endpoint webhook de test vers `https://<URL_PREVIEW>/api/stripe/webhook` ou utilisez Stripe CLI pour le développement local. Abonnez-le aux événements utilisés par le code :
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.expired`
   - `checkout.session.async_payment_failed`
   - `payment_intent.payment_failed`
   - `charge.refunded`
   - `charge.dispute.created`
3. Copiez le secret de signature propre à cet endpoint dans `STRIPE_WEBHOOK_SECRET`. Un secret Stripe CLI `whsec_…` n'est pas celui du webhook live Vercel.
4. Vérifiez les événements dans Stripe → Developers → Webhooks et les réponses HTTP. Le handler valide la signature, déduplique les événements et traite de façon idempotente les changements d'état. Il renvoie une erreur 500 si le traitement échoue pour permettre les nouvelles tentatives de Stripe.
5. Testez les scénarios : paiement réussi, échec, expiration, carte nécessitant authentification, moyen de paiement différé si activé, double livraison du même webhook, annulation, remboursement partiel/complet et litige. Vérifiez que la commande ne devient payée qu'après événement webhook validé, que le stock est restauré/consommé correctement, que les droits numériques ne sont délivrés qu'après paiement et que le back-office suit l'état.
6. Lorsque les tests et les contrôles fiscaux sont approuvés, créez un endpoint **live** `https://assavendo.store/api/stripe/webhook`, sélectionnez les mêmes événements, mettez le `whsec_` live dans Vercel Production et remplacez les clés par celles du compte live. Redéployez et effectuez un achat réel de faible montant, puis remboursez-le et vérifiez les relevés Stripe et la base.
7. Les paiements en devises d'affichage doivent être prises en charge par le compte Stripe. Confirmez devise de règlement, frais de change, cartes/moyens de paiement autorisés, délais de versement, remboursements et rapprochement. Les prix Stripe sont générés côté serveur depuis le devis verrouillé ; ne modifiez pas les prix depuis le navigateur.
8. N'activez `STRIPE_TAX_ENABLED=true` que si Stripe Tax est activé/configuré dans le compte et les inscriptions fiscales, adresses, catégories et responsabilités ont été revues par le conseiller compétent. Sinon laissez désactivé et ne présentez pas le calcul comme une conformité fiscale automatique.

## 7. Vercel : déploiements et cron

- Confirmez que le projet Vercel est bien celui du dépôt et que le framework détecté est Next.js. Commandes standard : `npm install` / `npm run build`; le lockfile doit être celui livré au dépôt.
- Réglez Production sur la branche `main`; les branches/PR déploient en Preview. N'effectuez pas de test de paiement live dans Preview.
- Ajoutez toutes les variables par environnement et redéployez après leur modification. Vercel ne garantit pas qu'un ancien déploiement adopte de nouvelles valeurs.
- Le `vercel.json` planifie `GET /api/cron/ai` chaque jour à 04:00 UTC. Ce cron sert à faire avancer l'automatisation IA asynchrone : il a besoin de `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` et d'un fournisseur IA correctement configuré. Si l'automatisation IA n'est pas utilisée, le cron peut rester inactif (il répondra 503 sans secret) ou être retiré après décision produit ; il n'est pas nécessaire à un achat Stripe normal.
- Surveillez les limites de durée et d'exécution de votre plan Vercel ; l'endpoint est configuré pour 60 secondes. Configurez alertes de déploiement, erreurs runtime, quotas et facturation.
- Après chaque déploiement production, ouvrez les logs de build et runtime, testez les domaines, les deux langues et les routes critiques. Vérifiez le statut Vercel et pas seulement le succès du build local.

## 8. Données et opérations commerciales indispensables

Dans l'admin, avant toute ouverture :

- importer uniquement des produits réels, descriptions/attributs exacts, prix, images dont les droits sont acquis, disponibilité et statut publié ; retirer tout contenu de démonstration ;
- configurer fournisseurs réellement contractés, contacts, SLA, coûts, inventaire et processus d'arrêt fournisseur ; ne publier aucun produit dont l'approvisionnement ou la livraison n'est pas éprouvé ;
- pour chaque destination physique, créer une zone active, vérifier pays ISO, frais, seuil de livraison gratuite et délais réalistes ; tester un pays desservi et un pays refusé ;
- charger et tester les fichiers numériques dans le bucket privé ; confirmer qu'un client ne peut pas télécharger sans droit valide et que l'URL signée expire ;
- définir codes promo, restrictions, règles de marge, devise d'affichage et politique d'arrondi ; tester les devis expirés et la variation de stock ;
- tester les formulaires de contact, demandes de devis, comptes client, suivi invité, accès admin et journaux d'audit ; limiter/réviser les données personnelles conservées ;
- établir manuellement le traitement des notifications de commande, téléchargement, expédition, retour, remboursement et facture tant que les e-mails/factures automatiques ne sont pas intégrés ; le client doit recevoir les communications légalement et opérationnellement nécessaires.

**Limites explicites de cette version à combler ou accepter avant lancement :** pas d'envoi transactionnel complet ni de factures PDF/numérotation automatique ; mode fiscal par défaut `manual_review_required` ; intégration réelle des fournisseurs et exécution/retours à valider ; les outils de diagnostic exposés par `/api/tools/*` doivent être revus pour quotas/abus avant d'être annoncés comme service garanti. L'automatisation IA est optionnelle et les brouillons qu'elle génère doivent être contrôlés avant publication.

## 9. Recette de pré-lancement (cocher chaque point)

### Sécurité et conformité
- [ ] Domaine canonique unique choisi, domaines secondaires en redirection permanente, HTTPS actif, `APP_URL` cohérent.
- [ ] Aucune clé live dans Preview, aucun secret dans Git, bundle client ou logs ; clé service limitée à serveur.
- [ ] Sauvegarde Supabase restaurable testée ; RLS vérifiée ; MFA pour administrateurs ; comptes de test retirés.
- [ ] Politique de confidentialité/cookies, droits des consommateurs, taxes, TVA, import, remboursements et vente transfrontalière examinés professionnellement.
- [ ] Coordonnées de l'entité et pages FR/EN exactes ; adresse e-mail de support surveillée.

### Parcours client
- [ ] Produits, prix, devise, frais et pays relus sur mobile et desktop ; panier persiste et devis affiche devise/taux/durée.
- [ ] Panier physique, numérique et service testés séparément ; stock insuffisant et destination non desservie correctement bloqués.
- [ ] Checkout test Stripe puis paiement live de contrôle réussi ; consentement légal horodaté ; pages succès/annulation fonctionnent.
- [ ] Webhook signé enregistré une seule fois, retries/idempotence OK ; commandes, stock, remboursements et téléchargements cohérents.
- [ ] Test d'accès client à une commande d'un autre utilisateur refusé ; liens de téléchargement privés et expirables.
- [ ] Messages de confirmation, expédition, support, retours et factures réellement pris en charge (manuellement ou par intégration documentée).

### Exploitation
- [ ] Alertes Vercel, Supabase, Stripe, erreurs webhook, commandes échouées et quotas configurées.
- [ ] Personnes responsables des commandes, support client, fulfillment, remboursements, litiges et incidents désignées.
- [ ] Réconciliation Stripe ↔ commandes ↔ banque et procédure de remboursement testées.
- [ ] Plan de retour arrière : redéploiement Vercel précédent, désactivation checkout/produits, restauration DB validée.
- [ ] Achat réel de contrôle remboursé et documenté ; décision formelle d'ouverture des ventes prise.

## 10. Variables à saisir (résumé sans valeurs secrètes)

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://<projet-production>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<clé-publishable-ou-anon-du-projet>
SUPABASE_SERVICE_ROLE_KEY=<clé-secrète-service-du-même-projet>
APP_URL=https://www.assavendo.store
STRIPE_SECRET_KEY=<sk_live_...>
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=<pk_live_...>
STRIPE_WEBHOOK_SECRET=<whsec_...-endpoint-live>
CRON_SECRET=<secret-aléatoire-fort-si-cron-IA-utilisé>
AI_KEYS_SECRET=<secret-aléatoire-stable-si-clés-IA-stockées-dans-admin>
# STRIPE_TAX_ENABLED=true uniquement après configuration et validation fiscale
# PAGESPEED_API_KEY=<facultatif>
```

Ne copiez pas littéralement les chevrons ni ces exemples dans Vercel. Les trois variables Stripe live doivent provenir du même compte et du même endpoint/environnement. Le fichier `.env.example` à la racine reste le point de départ local, pas une source de secrets de production.
