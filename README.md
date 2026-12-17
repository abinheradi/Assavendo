# Assavendo — boutique e-commerce

Boutique bilingue FR/EN réalisée avec Next.js, Supabase et Vercel. Ce dépôt contient le storefront, les routes commerce, le back-office, Stripe Checkout et son webhook signé. Ces intégrations nécessitent encore une configuration externe et une recette avant toute vente réelle.

## Développement local

```bash
npm install
cp .env.example .env.local
npm run dev
```

Ne mettez jamais de vraies clés dans Git. `.env.local` est ignoré.

## Variables principales

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` : configuration publique Supabase.
- `SUPABASE_SERVICE_ROLE_KEY` : clé serveur privilégiée, secrète.
- `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` : clés Stripe et signature du webhook, assorties au mode test ou live.
- `APP_URL` : URL HTTPS canonique utilisée par le checkout et les métadonnées.
- `CRON_SECRET` : secret de l'endpoint cron IA si cette fonction est activée.
- `AI_KEYS_SECRET` : secret stable recommandé pour chiffrer les clés IA sauvegardées dans l'admin.
- `STRIPE_TAX_ENABLED` : option à activer uniquement après configuration et validation fiscale.
- `PAGESPEED_API_KEY` : facultatif, pour l'outil Google PageSpeed.

Le code actuel consulte `open.er-api.com` directement pour le change ; `EXCHANGE_RATE_API_KEY` de l'ancien modèle n'est pas utilisée.

## Avant toute vente

Le catalogue, les fournisseurs, les zones de livraison, les frais/délais, les règles fiscales, le SMTP/e-mail transactionnel et la facturation nécessitent une configuration et/ou une intégration. Ne considérez pas le projet prêt à accepter des commandes simplement parce qu'il compile ou qu'un déploiement Vercel est vert.

## Guide de mise en production

Le guide détaillé — domaines `assavendo.store` et `assavendo.shop`, variables Vercel, Supabase, Auth/MFA, migrations, Stripe/webhooks, opérations, limites connues et recette de lancement — est dans [`docs/GUIDE_MISE_EN_PRODUCTION.md`](docs/GUIDE_MISE_EN_PRODUCTION.md).

## Déploiement

Le projet cible Vercel avec les migrations Supabase stockées dans `supabase/migrations/`. Déployez les changements via la branche de production configurée dans Vercel ; testez d'abord avec Preview, un projet Supabase séparé et les clés Stripe de test. Le guide détaille la mise en place du domaine canonique, des variables par environnement, des migrations et des vérifications live.
