import { notFound } from 'next/navigation';

/**
 * Any address inside a locale that matches no real page. Without this catch-all, Next falls
 * back to the root 404 outside the locale layout, which loses the store chrome and the
 * translated copy. Handing it to `notFound()` renders `app/[locale]/not-found.tsx` instead.
 *
 * The locale layout reads cookies, so the route is rendered per request: a statically
 * generated fallback would answer before the request context exists.
 */
export const dynamic = 'force-dynamic';

export default function LocaleCatchAll() {
  notFound();
}
