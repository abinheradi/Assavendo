import { notFound } from 'next/navigation';

/**
 * Any address inside a locale that matches no real page. Without this catch-all, Next falls
 * back to the root 404 outside the locale layout, which loses the store chrome and the
 * translated copy. Handing it to `notFound()` renders `app/[locale]/not-found.tsx` instead.
 */
export default function LocaleCatchAll() {
  notFound();
}
