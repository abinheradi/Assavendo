# Assavendo — commerce storefront

A responsive bilingual (FR/EN) commerce storefront built with Next.js, ready for Vercel. The current UI is a polished, interactive prototype; payment, catalog persistence, inventory, and fulfillment require the environment setup and integration work below before accepting real orders.

## Run locally

```bash
npm install
npm run dev
```

## Production integrations

Configure these secrets in Vercel (never commit real credentials):

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — public Supabase project config (enable RLS on every customer-facing table).
- `SUPABASE_SERVICE_ROLE_KEY` — server-only; never prefix with `NEXT_PUBLIC_`.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` — Stripe Checkout and signed webhook processing.
- `APP_URL` — canonical HTTPS storefront URL.
- `EXCHANGE_RATE_API_KEY` — trusted FX provider; store dated rate snapshots and show rate timestamp.

The connected Supabase project has received three tracked migrations: commerce schema with RLS, Stripe event/order-item idempotency, and customer profiles/catalog categories/store defaults. The project is in `eu-central-1`; database, Auth, REST and Storage health checks returned healthy. All ten public tables currently have RLS enabled. The project still uses `http://localhost:3000` as its Auth site URL; set that to the real production domain and add only the exact approved callback URLs after Vercel is linked. Email confirmation is enabled. Restrict admin operations to server-side authorization using verified Supabase Auth claims and explicit role checks. Never expose service-role keys in browser code. The initial base currency default is USD; confirm or change this before taking live sales.

### Before launch

1. Replace demo product data and image URLs with a reviewed, licensed catalog and optimized assets.
2. Implement server-created Stripe Checkout Sessions (never trust client prices), idempotent signed webhooks, payment/refund state transitions, tax and shipping rules, and customer receipts.
3. Add server-side Supabase access and row-level security policies; protect admin routes with MFA, role checks, rate limits, audit logs and recovery procedures.
4. Integrate a vetted dropshipping supplier API, product/stock sync, shipping zones, tracking, returns, supplier SLA monitoring and reconciliation. Do not promise delivery until sourcing and shipping serviceability are confirmed.
5. Add a reputable exchange-rate provider, cache rates with timestamps, keep accounting in a single base currency, and use Stripe-supported settlement currencies. FX display is not implemented in this prototype.
6. Configure domain, HTTPS, consent/privacy notices, cookie handling, transactional email, tax/legal policies, accessibility review and monitoring. Test webhooks and fulfillment in sandbox before production.

## Deployment

The Vercel project `assavendo` is now connected to the GitHub repository `abinheradi/Assavendo` and configured for Next.js builds. Supabase URL and publishable key are set in Vercel for Preview, Production, and Development. The active Arena branch has been pushed and its Vercel preview deployment is queued/building; production remains on `main`. No custom domain has been attached. After a production domain is chosen, update Supabase Auth's site URL and exact redirect allowlist to match it. Stripe is not connected in this session, so checkout/webhook code is implemented but cannot be activated until Stripe keys and a signed webhook endpoint are configured. Keep local `.env.local` untracked.
