# Cache, performance et CSP

Ce document explique ce qui est mis en cache sur la boutique, ce qui ne l'est jamais, et pourquoi
certains points d'un audit restent volontairement en l'état.

## 1. La page HTML est maintenant mise en cache

Avant : chaque page de la boutique était rendue à la demande (`private, no-store`), soit ~350 ms
de réponse serveur à chaque visite, et un audit qui signalait « Cache sur la page HTML : absent ».

Maintenant : **le document envoyé au navigateur ne dépend plus du visiteur**. Il ne lit ni cookie
ni en-tête, donc la même page peut être servie à tout le monde depuis le cache.

| Page | Mode | En-tête servi |
| --- | --- | --- |
| `/fr`, `/en` (accueil) | ISR, revalidée toutes les 60 s | `s-maxage=60, stale-while-revalidate` |
| `/fr/shop`, `/en/shop` | ISR 60 s | idem |
| `/fr/product/<slug>` | ISR, généré à la première visite puis revalidé | idem |
| `/fr/cart`, `/fr/checkout`, `/fr/account`, `/fr/order/…` | à la demande | `private, no-store` |
| `/fr/services`, `/fr/contact` | à la demande (ils lisent `?focus=`, `?problem=`) | `private, no-store` |
| `/admin`, `/api/*` | à la demande | — |

Deux mécanismes garantissent qu'un changement dans l'administration ne reste pas invisible :

1. **Toutes les 60 s** (fenêtre des données mises en cache) ;
2. **Immédiatement après une sauvegarde** : `lib/revalidate-store.ts` appelle `revalidatePath('/', 'layout')`
   depuis les routes d'administration (produits, catégories, réglages, zones de livraison).

## 2. Les prix restent justes

Le cache ne fige aucun prix : la page contient les prix **en devise comptable**, et le navigateur
les convertit avec le taux réel (`/api/config`) dès le chargement. C'est déjà lui qui choisit la
devise, le pays et le transporteur.

- La devise, le pays et le mode de livraison vivent dans le navigateur (`components/shop/store-provider.tsx`).
- Le panier, le paiement et les devis passent par `/api/*` : jamais mis en cache.
- La langue est corrigée immédiatement après chargement (`components/shop/html-lang.tsx`) : le
  document mis en cache déclare `fr`, les adresses `/en/…` déclarent `hreflang` en et le `lang`
  est aligné côté client.

### La page 404

`app/[locale]/not-found.tsx` lisait `cookies()` : c'est ce qui rendait **tout** le segment
`[locale]` dynamique. Il est redevenu un composant serveur, sans aucune donnée de requête (les
deux langues y figurent). Conséquence : les 404 s'affichent avec leur contenu et les pages
publiques restent cacha­bles.

Une limite connue : Next sert la page produit inconnue avec un code **200** (l'écran « produit
introuvable » est transmis en flux). La page déclare donc `robots: noindex` pour qu'un mauvais
lien ne soit pas indexé.

## 3. Pourquoi le CSP contient `'unsafe-inline'`

L'audit signale encore la Content-Security-Policy, parce que `script-src` autorise les scripts
en ligne. Ce n'est pas un oubli :

- Next.js injecte son amorçage d'hydratation en ligne ; sans `'unsafe-inline'`, il faut des
  **nonces**, donc un document différent à chaque requête.
- Un nonce par requête rend la page HTML **non cachable** : on retomberait exactement sur le
  défaut « Cache sur la page HTML » corrigé ci-dessus.

La politique actuelle reste utile : elle interdit tout script, style, image ou iframe d'origine
externe (sauf polices Google et les domaines Stripe nécessaires), bloque `object`, `base-uri`,
le cadrage du site (`frame-ancestors 'none'`) et force HTTPS. Choix retenu : cache + CSP
restrictif sur les origines plutôt que nonce sans cache.

## 4. Ce qui reste à faire côté performance

- Le script `polyfills-*.js` que Next place dans `<head>` (`noModule`) est un reste de
  compatibilité navigateurs : il n'est ni `defer` ni `async`, mais les navigateurs modernes
  l'ignorent. Next ne permet pas de le retirer.
- Les pages produit contiennent beaucoup d'images distantes : les dimensions sont désormais
  déclarées (`width`/`height`), ce qui supprime le décalage de mise en page.
